import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import crypto from 'node:crypto';
import { config } from './config.js';
import { getSeedDatasets } from './syntheticData.js';

const MAX_LOG_ENTRIES = 100;

class GenomicS3Service {
  constructor() {
    this.client = new S3Client({
      endpoint: config.awsEndpointUrl,
      region: config.awsRegion,
      credentials: {
        accessKeyId: config.awsAccessKeyId,
        secretAccessKey: config.awsSecretAccessKey,
      },
      forcePathStyle: true,
    });

    this.activeProvider = 'SIMULATED_LOCAL_S3'; // 'FLOCI_S3' | 'SIMULATED_LOCAL_S3'
    this.flociReachable = false;
    this.lastProbeError = null;
    this.simulatedOutage = false;
    this.apiLogs = [];

    // In-memory local simulation store (used only when Floci is unavailable or mode='local-sim')
    this.simBuckets = new Map();
  }

  recordApiCall({ operation, bucket, key = null, statusCode, durationMs, bytes = 0, note = '' }) {
    const entry = {
      id: crypto.randomUUID().slice(0, 8),
      timestamp: new Date().toISOString(),
      service: 'Amazon S3',
      operation,
      provider: this.activeProvider,
      endpoint: this.activeProvider === 'FLOCI_S3' ? config.awsEndpointUrl : 'local-sim://s3-emulator',
      bucket,
      key,
      statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      bytes,
      note,
    };
    this.apiLogs.unshift(entry);
    if (this.apiLogs.length > MAX_LOG_ENTRIES) {
      this.apiLogs.pop();
    }
    return entry;
  }

  async detectFloci() {
    if (config.storageMode === 'local-sim') {
      this.flociReachable = false;
      this.activeProvider = 'SIMULATED_LOCAL_S3';
      this.lastProbeError = 'Forced local-sim mode via STORAGE_MODE=local-sim';
      return false;
    }

    const start = performance.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1200);
      await fetch(`${config.awsEndpointUrl}/_floci/health`, { signal: controller.signal }).catch(
        async () => {
          // Even if /_floci/health isn't present on some versions, try S3 HeadBucket via SDK
          await this.client.send(new HeadBucketCommand({ Bucket: config.bucketName }));
        }
      );
      clearTimeout(timer);
      this.flociReachable = true;
      this.activeProvider = 'FLOCI_S3';
      this.lastProbeError = null;
      this.recordApiCall({
        operation: 'ProbeFlociEndpoint',
        bucket: config.bucketName,
        statusCode: 200,
        durationMs: performance.now() - start,
        note: `Connected to Floci AWS Emulator at ${config.awsEndpointUrl}`,
      });
      return true;
    } catch (err) {
      this.flociReachable = false;
      this.lastProbeError = err?.message || 'Floci endpoint unreachable on :4566';
      if (config.storageMode === 'floci') {
        this.activeProvider = 'FLOCI_S3';
        throw new Error(`STORAGE_MODE=floci required, but Floci unreachable: ${this.lastProbeError}`);
      }
      this.activeProvider = 'SIMULATED_LOCAL_S3';
      return false;
    }
  }

  async initializeBucketAndSeeds() {
    await this.detectFloci();
    await this.ensureBucket(config.bucketName);

    const existing = await this.listDatasets(config.bucketName);
    if (existing.length === 0) {
      for (const seed of getSeedDatasets()) {
        await this.putObject(config.bucketName, seed.key, seed.content);
      }
    }
  }

  assertNotOutage(operation, bucket, key = null) {
    if (this.simulatedOutage) {
      const err = new Error(
        'Simulated S3 Service Unavailable (503): S3 endpoint connection refused by fault-injection control.'
      );
      err.statusCode = 503;
      err.code = 'S3_SERVICE_UNAVAILABLE';
      this.recordApiCall({
        operation,
        bucket,
        key,
        statusCode: 503,
        durationMs: 2.1,
        note: 'FAULT INJECTION: Simulated S3 outage triggered',
      });
      throw err;
    }
  }

  async ensureBucket(bucket = config.bucketName) {
    this.assertNotOutage('CreateBucket', bucket);
    const start = performance.now();

    if (this.activeProvider === 'FLOCI_S3') {
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: bucket }));
        this.recordApiCall({
          operation: 'HeadBucket',
          bucket,
          statusCode: 200,
          durationMs: performance.now() - start,
          note: 'Bucket already exists in Floci S3',
        });
      } catch {
        await this.client.send(new CreateBucketCommand({ Bucket: bucket }));
        this.recordApiCall({
          operation: 'CreateBucket',
          bucket,
          statusCode: 200,
          durationMs: performance.now() - start,
          note: 'Created bucket via AWS SDK CreateBucketCommand in Floci',
        });
      }
      return;
    }

    if (!this.simBuckets.has(bucket)) {
      this.simBuckets.set(bucket, new Map());
      this.recordApiCall({
        operation: 'CreateBucket',
        bucket,
        statusCode: 200,
        durationMs: performance.now() - start,
        note: '[SIMULATED LOCAL S3] Created simulated S3 bucket',
      });
    }
  }

  async putObject(bucket, key, bodyText) {
    this.assertNotOutage('PutObject', bucket, key);
    const start = performance.now();
    const bytes = Buffer.byteLength(bodyText, 'utf-8');

    if (this.activeProvider === 'FLOCI_S3') {
      await this.client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: bodyText,
          ContentType: 'text/csv',
        })
      );
      this.recordApiCall({
        operation: 'PutObject',
        bucket,
        key,
        statusCode: 200,
        durationMs: performance.now() - start,
        bytes,
        note: 'Uploaded synthetic CSV via AWS SDK PutObjectCommand to Floci',
      });
      return { bucket, key, sizeBytes: bytes, provider: this.activeProvider };
    }

    if (!this.simBuckets.has(bucket)) {
      this.simBuckets.set(bucket, new Map());
    }
    this.simBuckets.get(bucket).set(key, {
      key,
      body: bodyText,
      sizeBytes: bytes,
      lastModified: new Date().toISOString(),
    });
    this.recordApiCall({
      operation: 'PutObject',
      bucket,
      key,
      statusCode: 200,
      durationMs: performance.now() - start,
      bytes,
      note: '[SIMULATED LOCAL S3] Stored synthetic CSV object in simulated bucket',
    });
    return { bucket, key, sizeBytes: bytes, provider: this.activeProvider };
  }

  async listDatasets(bucket = config.bucketName) {
    this.assertNotOutage('ListObjectsV2', bucket);
    const start = performance.now();

    if (this.activeProvider === 'FLOCI_S3') {
      const response = await this.client.send(new ListObjectsV2Command({ Bucket: bucket }));
      const items = (response.Contents || []).map((obj) => ({
        key: obj.Key,
        sizeBytes: obj.Size || 0,
        lastModified: obj.LastModified ? new Date(obj.LastModified).toISOString() : new Date().toISOString(),
      }));
      this.recordApiCall({
        operation: 'ListObjectsV2',
        bucket,
        statusCode: 200,
        durationMs: performance.now() - start,
        note: `Listed ${items.length} objects via AWS SDK ListObjectsV2Command`,
      });
      return items;
    }

    const bucketMap = this.simBuckets.get(bucket) || new Map();
    const items = Array.from(bucketMap.values()).map((obj) => ({
      key: obj.key,
      sizeBytes: obj.sizeBytes,
      lastModified: obj.lastModified,
    }));
    this.recordApiCall({
      operation: 'ListObjectsV2',
      bucket,
      statusCode: 200,
      durationMs: performance.now() - start,
      note: `[SIMULATED LOCAL S3] Listed ${items.length} objects`,
    });
    return items;
  }

  async getObject(bucket, key) {
    this.assertNotOutage('GetObject', bucket, key);
    const start = performance.now();

    if (this.activeProvider === 'FLOCI_S3') {
      try {
        const response = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const bodyText = await response.Body.transformToString('utf-8');
        const bytes = Buffer.byteLength(bodyText, 'utf-8');
        this.recordApiCall({
          operation: 'GetObject',
          bucket,
          key,
          statusCode: 200,
          durationMs: performance.now() - start,
          bytes,
          note: 'Fetched CSV stream via AWS SDK GetObjectCommand from Floci',
        });
        return { bodyText, sizeBytes: bytes, provider: this.activeProvider };
      } catch (err) {
        const statusCode = err?.$metadata?.httpStatusCode || 404;
        this.recordApiCall({
          operation: 'GetObject',
          bucket,
          key,
          statusCode,
          durationMs: performance.now() - start,
          note: `S3 GetObject failed: ${err.name || err.message}`,
        });
        const wrapped = new Error(`S3 NoSuchKey: Dataset '${key}' was not found in bucket '${bucket}'.`);
        wrapped.statusCode = statusCode === 404 ? 404 : 502;
        wrapped.code = 'S3_NO_SUCH_KEY';
        throw wrapped;
      }
    }

    const bucketMap = this.simBuckets.get(bucket);
    const record = bucketMap ? bucketMap.get(key) : null;
    if (!record) {
      this.recordApiCall({
        operation: 'GetObject',
        bucket,
        key,
        statusCode: 404,
        durationMs: performance.now() - start,
        note: `[SIMULATED LOCAL S3] NoSuchKey: '${key}' not found in bucket '${bucket}'`,
      });
      const err = new Error(`S3 NoSuchKey: Dataset '${key}' was not found in bucket '${bucket}'.`);
      err.statusCode = 404;
      err.code = 'S3_NO_SUCH_KEY';
      throw err;
    }

    this.recordApiCall({
      operation: 'GetObject',
      bucket,
      key,
      statusCode: 200,
      durationMs: performance.now() - start,
      bytes: record.sizeBytes,
      note: '[SIMULATED LOCAL S3] Read synthetic CSV object for on-demand Lambda',
    });
    return { bodyText: record.body, sizeBytes: record.sizeBytes, provider: this.activeProvider };
  }

  getStatus() {
    return {
      activeProvider: this.activeProvider,
      isSimulated: this.activeProvider !== 'FLOCI_S3',
      flociReachable: this.flociReachable,
      endpointUrl: config.awsEndpointUrl,
      region: config.awsRegion,
      bucketName: config.bucketName,
      simulatedOutage: this.simulatedOutage,
      lastProbeError: this.lastProbeError,
    };
  }
}

export const s3Service = new GenomicS3Service();
