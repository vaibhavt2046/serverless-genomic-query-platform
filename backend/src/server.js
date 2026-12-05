import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { s3Service } from './s3Service.js';
import { generateSyntheticGenomicCsv } from './syntheticData.js';
import { validateGenomicQuery } from './queryValidator.js';
import {
  invokeGenomicQueryLambda,
  resetLambdaWarmState,
  getLambdaStats,
} from './lambdaSimulator.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'OK',
      service: 'Serverless Genomic Data Query Platform API',
      syntheticDataNotice: 'All datasets and queries operate strictly on synthetic non-clinical data.',
      cloud: s3Service.getStatus(),
      lambda: getLambdaStats(),
    });
  });

  app.get('/api/datasets', async (req, res) => {
    try {
      const datasets = await s3Service.listDatasets(config.bucketName);
      res.json({
        bucket: config.bucketName,
        provider: s3Service.activeProvider,
        datasets,
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({
        status: 'CLOUD_ERROR',
        error_code: err.code || 'S3_LIST_FAILED',
        message: err.message,
      });
    }
  });

  app.post('/api/datasets/generate', async (req, res) => {
    try {
      const rowCountRaw = Number(req.body?.rowCount ?? 250);
      const rowCount = Number.isFinite(rowCountRaw)
        ? Math.min(Math.max(Math.floor(rowCountRaw), 10), 5000)
        : 250;
      const focusGene = typeof req.body?.focusGene === 'string' ? req.body.focusGene.trim() : '';
      const seed = Number(req.body?.seed ?? Math.floor(Date.now() % 100000));
      const safeName =
        typeof req.body?.filename === 'string' && req.body.filename.trim()
          ? req.body.filename.trim().replace(/[^a-zA-Z0-9_.-]/g, '_')
          : `synthetic_${focusGene ? focusGene.toLowerCase() : 'panel'}_${rowCount}_${seed}.csv`;
      const key = safeName.endsWith('.csv') ? safeName : `${safeName}.csv`;

      const csvContent = generateSyntheticGenomicCsv({
        rowCount,
        seed,
        focusGene: focusGene || null,
        datasetTag: 'GEN',
      });

      const uploaded = await s3Service.putObject(config.bucketName, key, csvContent);
      res.status(201).json({
        status: 'CREATED',
        message: `Generated ${rowCount} synthetic genomic rows and uploaded to S3.`,
        dataset: uploaded,
        rowCount,
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({
        status: 'CLOUD_ERROR',
        error_code: err.code || 'S3_UPLOAD_FAILED',
        message: err.message,
      });
    }
  });

  app.post('/api/query', async (req, res) => {
    const start = performance.now();
    try {
      const validated = validateGenomicQuery(req.body || {});
      const result = await invokeGenomicQueryLambda(validated, {
        forceColdStart: Boolean(req.body?.forceColdStart),
        simulateTimeout: Boolean(req.body?.simulateTimeout),
      });
      res.status(200).json(result);
    } catch (err) {
      const elapsedMs = Number((performance.now() - start).toFixed(2));
      const statusCode = err.statusCode || 500;
      const errorStatus =
        err.code === 'INVALID_QUERY_ERROR'
          ? 'INVALID_QUERY'
          : err.code === 'LAMBDA_TIMEOUT_SIMULATED'
            ? 'LAMBDA_TIMEOUT'
            : 'CLOUD_ERROR';

      res.status(statusCode).json({
        status: errorStatus,
        error_code: err.code || 'QUERY_EXECUTION_ERROR',
        field: err.field || null,
        message: err.message,
        scannedCount: 0,
        matchedCount: 0,
        executionTimeMs: err.executionTimeMs || elapsedMs,
        requestId: err.requestId || null,
        storageProvider: s3Service.activeProvider,
        results: [],
      });
    }
  });

  app.post('/api/faults/s3-outage', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    s3Service.simulatedOutage = enabled;
    res.json({
      simulatedOutage: s3Service.simulatedOutage,
      message: enabled
        ? 'Fault injection ENABLED: S3 requests will fail with 503 Service Unavailable.'
        : 'Fault injection DISABLED: S3 requests restored.',
    });
  });

  app.post('/api/faults/reset-cold-start', (req, res) => {
    resetLambdaWarmState();
    res.json({
      message: 'Lambda warm state cleared. Next invocation will simulate a COLD_START.',
      lambda: getLambdaStats(),
    });
  });

  app.post('/api/cloud/reconnect', async (req, res) => {
    try {
      await s3Service.initializeBucketAndSeeds();
      res.json({
        message:
          s3Service.activeProvider === 'FLOCI_S3'
            ? `Connected to Floci AWS Emulator at ${config.awsEndpointUrl}`
            : 'Floci not detected on :4566; running in clearly labelled Local S3 Simulation mode.',
        cloud: s3Service.getStatus(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'CLOUD_ERROR',
        message: err.message,
        cloud: s3Service.getStatus(),
      });
    }
  });

  app.get('/api/aws-logs', (req, res) => {
    res.json({
      provider: s3Service.activeProvider,
      endpointUrl: config.awsEndpointUrl,
      logs: s3Service.apiLogs,
    });
  });

  return app;
}

// Start server only when executed directly
const isDirectRun =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const app = createApp();
  s3Service
    .initializeBucketAndSeeds()
    .then(() => {
      app.listen(config.port, () => {
        console.log(
          `[Backend] Genomic Query API listening on http://localhost:${config.port} | S3 Mode: ${s3Service.activeProvider}`
        );
      });
    })
    .catch((err) => {
      console.error('[Backend] Startup error:', err);
      process.exit(1);
    });
}
