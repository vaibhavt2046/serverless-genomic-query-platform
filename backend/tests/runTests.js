import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.js';
import { s3Service } from '../src/s3Service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.resolve(__dirname, '../../docs');

async function postJson(baseUrl, route, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { httpStatus: res.status, data };
}

function escapeCsv(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function runSuite() {
  await s3Service.initializeBucketAndSeeds();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const results = [];

  try {
    // T1: Normal query
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        gene: 'BRCA1',
        clinical_significance: 'Pathogenic',
      });
      assert.equal(httpStatus, 200);
      assert.equal(data.status, 'SUCCESS');
      assert.ok(data.matchedCount > 0, 'Expected > 0 BRCA1 Pathogenic variants');
      assert.equal(data.scannedCount, 300);
      results.push({
        testId: 'T1',
        scenario: 'Normal Query (BRCA1 Pathogenic)',
        category: 'Normal',
        expectedOutcome: 'HTTP 200 | SUCCESS | matchedCount > 0',
        actualOutcome: `HTTP ${httpStatus} | ${data.status} | matched=${data.matchedCount}/${data.scannedCount}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T2: Normal query with filter expression
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        query_expression: 'gene=TP53 AND af<=0.10',
      });
      assert.equal(httpStatus, 200);
      assert.equal(data.status, 'SUCCESS');
      assert.ok(data.results.every((r) => r.gene === 'TP53' && r.allele_frequency <= 0.1));
      results.push({
        testId: 'T2',
        scenario: 'Expression Query (gene=TP53 AND af<=0.10)',
        category: 'Normal',
        expectedOutcome: 'HTTP 200 | SUCCESS | all rows TP53 & AF<=0.10',
        actualOutcome: `HTTP ${httpStatus} | ${data.status} | matched=${data.matchedCount}/${data.scannedCount}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T3: Valid query with NO matching records
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        gene: 'BRCA1',
        chromosome: 'chr1',
      });
      assert.equal(httpStatus, 200);
      assert.equal(data.status, 'NO_MATCHES');
      assert.equal(data.matchedCount, 0);
      assert.equal(data.scannedCount, 300);
      results.push({
        testId: 'T3',
        scenario: 'Valid Query, No Matching Records (BRCA1 on chr1)',
        category: 'Required Boundary',
        expectedOutcome: 'HTTP 200 | NO_MATCHES | matched=0, scanned=300',
        actualOutcome: `HTTP ${httpStatus} | ${data.status} | matched=${data.matchedCount}/${data.scannedCount}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T4: Invalid query (bad chromosome + malformed expression)
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        chromosome: 'chr99',
        query_expression: 'unknown_col===bad',
      });
      assert.equal(httpStatus, 400);
      assert.equal(data.status, 'INVALID_QUERY');
      assert.equal(data.error_code, 'INVALID_QUERY_ERROR');
      assert.equal(data.scannedCount, 0);
      results.push({
        testId: 'T4',
        scenario: 'Invalid Query (chr99 + malformed syntax)',
        category: 'Required Failure/Validation',
        expectedOutcome: 'HTTP 400 | INVALID_QUERY_ERROR | scanned=0',
        actualOutcome: `HTTP ${httpStatus} | ${data.error_code} | ${data.message}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T5: Invalid AF bounds (min_af > max_af)
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        min_af: '0.8',
        max_af: '0.2',
      });
      assert.equal(httpStatus, 400);
      assert.equal(data.status, 'INVALID_QUERY');
      assert.equal(data.error_code, 'INVALID_QUERY_ERROR');
      results.push({
        testId: 'T5',
        scenario: 'Invalid Range Query (min_af=0.8 > max_af=0.2)',
        category: 'Validation',
        expectedOutcome: 'HTTP 400 | INVALID_QUERY_ERROR',
        actualOutcome: `HTTP ${httpStatus} | ${data.error_code} | ${data.message}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T6: Failure test — missing S3 key
    {
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'missing_dataset_404.csv',
        gene: 'TP53',
      });
      assert.equal(httpStatus, 404);
      assert.equal(data.status, 'CLOUD_ERROR');
      assert.equal(data.error_code, 'S3_NO_SUCH_KEY');
      results.push({
        testId: 'T6',
        scenario: 'S3 Failure (Missing CSV Object Key)',
        category: 'Cloud Failure',
        expectedOutcome: 'HTTP 404 | S3_NO_SUCH_KEY',
        actualOutcome: `HTTP ${httpStatus} | ${data.error_code} | ${data.message}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T7: Failure test — simulated S3 outage (503)
    {
      await postJson(baseUrl, '/api/faults/s3-outage', { enabled: true });
      const { httpStatus, data } = await postJson(baseUrl, '/api/query', {
        datasetKey: 'pan_cancer_synthetic_300.csv',
        gene: 'BRCA1',
      });
      await postJson(baseUrl, '/api/faults/s3-outage', { enabled: false });
      assert.equal(httpStatus, 503);
      assert.equal(data.status, 'CLOUD_ERROR');
      assert.equal(data.error_code, 'S3_SERVICE_UNAVAILABLE');
      results.push({
        testId: 'T7',
        scenario: 'Simulated S3 Outage Fault Injection',
        category: 'Cloud Failure',
        expectedOutcome: 'HTTP 503 | S3_SERVICE_UNAVAILABLE',
        actualOutcome: `HTTP ${httpStatus} | ${data.error_code} | ${data.message}`,
        executionTimeMs: data.executionTimeMs,
        passed: true,
      });
    }

    // T8: Generate synthetic dataset & query it
    {
      const gen = await postJson(baseUrl, '/api/datasets/generate', {
        rowCount: 120,
        focusGene: 'KRAS',
        seed: 99,
        filename: 'kras_generated_test.csv',
      });
      assert.equal(gen.httpStatus, 201);
      const q = await postJson(baseUrl, '/api/query', {
        datasetKey: 'kras_generated_test.csv',
        gene: 'KRAS',
      });
      assert.equal(q.httpStatus, 200);
      assert.equal(q.data.scannedCount, 120);
      assert.equal(q.data.matchedCount, 120);
      results.push({
        testId: 'T8',
        scenario: 'Generate 120-Row KRAS CSV -> S3 PutObject -> Query',
        category: 'End-to-End S3 + Lambda',
        expectedOutcome: 'HTTP 201 upload -> HTTP 200 matched=120/120',
        actualOutcome: `HTTP ${gen.httpStatus} upload -> HTTP ${q.httpStatus} matched=${q.data.matchedCount}/${q.data.scannedCount}`,
        executionTimeMs: q.data.executionTimeMs,
        passed: true,
      });
    }

    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(
      path.join(docsDir, 'test_results.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          storageProvider: s3Service.activeProvider,
          totalTests: results.length,
          passedTests: results.filter((r) => r.passed).length,
          results,
        },
        null,
        2
      )
    );

    const csvHeader = [
      'testId',
      'scenario',
      'category',
      'expectedOutcome',
      'actualOutcome',
      'executionTimeMs',
      'passed',
    ].join(',');
    const csvRows = results.map((r) =>
      [
        r.testId,
        r.scenario,
        r.category,
        r.expectedOutcome,
        r.actualOutcome,
        r.executionTimeMs,
        r.passed,
      ]
        .map(escapeCsv)
        .join(',')
    );
    await fs.writeFile(path.join(docsDir, 'test_results.csv'), [csvHeader, ...csvRows].join('\n'));

    await fs.writeFile(
      path.join(docsDir, 'aws_api_call_evidence.json'),
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          provider: s3Service.activeProvider,
          logs: s3Service.apiLogs,
        },
        null,
        2
      )
    );

    console.table(
      results.map(({ testId, scenario, expectedOutcome, actualOutcome, executionTimeMs, passed }) => ({
        testId,
        scenario,
        expectedOutcome,
        actualOutcome: actualOutcome.slice(0, 58),
        ms: executionTimeMs,
        passed,
      }))
    );
    console.log(`\nAll ${results.length}/${results.length} tests PASSED.`);
  } finally {
    server.close();
  }
}

runSuite().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
