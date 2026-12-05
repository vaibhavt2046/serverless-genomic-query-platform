import crypto from 'node:crypto';
import { config } from './config.js';
import { s3Service } from './s3Service.js';

/**
 * Simulated On-Demand Serverless Query Function (AWS Lambda Equivalent).
 * Explicitly labelled as [SIMULATED LOCAL LAMBDA] — models ephemeral per-request
 * execution, cold/warm start timing, and S3 CSV streaming filter.
 */

let hasWarmContainer = false;
let invocationCount = 0;

function compareNumeric(actual, op, expected) {
  switch (op) {
    case '=':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '<':
      return actual < expected;
    case '<=':
      return actual <= expected;
    case '>':
      return actual > expected;
    case '>=':
      return actual >= expected;
    default:
      return false;
  }
}

function compareString(actual, op, expected) {
  if (op === '=') return actual === expected;
  if (op === '!=') return actual !== expected;
  return false;
}

function parseCsvLines(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',');
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = cols[j] !== undefined ? cols[j].trim() : '';
    }
    row.position = Number(row.position);
    row.allele_frequency = Number(row.allele_frequency);
    row.quality_score = Number(row.quality_score);
    rows.push(row);
  }
  return rows;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function invokeGenomicQueryLambda(validatedQuery, options = {}) {
  const { forceColdStart = false, simulateTimeout = false } = options;
  const start = performance.now();
  const requestId = `sim-req-${crypto.randomUUID().slice(0, 12)}`;
  invocationCount += 1;

  const isColdStart = forceColdStart || !hasWarmContainer;
  hasWarmContainer = true;

  // Model realistic ephemeral cold-start initialization latency when cold
  if (isColdStart) {
    await sleep(140);
  }

  if (simulateTimeout) {
    await sleep(60);
    const elapsedMs = Number((performance.now() - start).toFixed(2));
    const err = new Error(
      `Simulated Lambda Timeout (504): Function execution exceeded configured timeout during S3 scan (requestId=${requestId}).`
    );
    err.statusCode = 504;
    err.code = 'LAMBDA_TIMEOUT_SIMULATED';
    err.requestId = requestId;
    err.executionTimeMs = elapsedMs;
    throw err;
  }

  // Fetch CSV object from Floci S3 or Clearly Labelled Local S3 Simulation
  const { bodyText, sizeBytes, provider } = await s3Service.getObject(
    config.bucketName,
    validatedQuery.datasetKey
  );

  const records = parseCsvLines(bodyText);
  const matches = [];

  for (const row of records) {
    if (validatedQuery.gene && row.gene.toUpperCase() !== validatedQuery.gene) continue;
    if (validatedQuery.chromosome && row.chromosome !== validatedQuery.chromosome) continue;
    if (
      validatedQuery.clinical_significance &&
      row.clinical_significance !== validatedQuery.clinical_significance
    ) {
      continue;
    }
    if (validatedQuery.min_af !== null && row.allele_frequency < validatedQuery.min_af) continue;
    if (validatedQuery.max_af !== null && row.allele_frequency > validatedQuery.max_af) continue;
    if (validatedQuery.min_quality !== null && row.quality_score < validatedQuery.min_quality) {
      continue;
    }

    let expressionMatch = true;
    for (const clause of validatedQuery.expressionClauses) {
      if (clause.field === 'allele_frequency' || clause.field === 'quality_score') {
        if (!compareNumeric(row[clause.field], clause.op, clause.value)) {
          expressionMatch = false;
          break;
        }
      } else {
        const val = String(row[clause.field] || '').toUpperCase();
        const target =
          clause.field === 'gene' || clause.field === 'sample_cohort'
            ? clause.value.toUpperCase()
            : String(row[clause.field] || '');
        const actual =
          clause.field === 'gene' || clause.field === 'sample_cohort' ? val : String(row[clause.field] || '');
        if (!compareString(actual, clause.op, clause.field === 'gene' || clause.field === 'sample_cohort' ? target : clause.value)) {
          expressionMatch = false;
          break;
        }
      }
    }
    if (!expressionMatch) continue;

    matches.push(row);
  }

  const executionTimeMs = Number((performance.now() - start).toFixed(2));
  const status = matches.length > 0 ? 'SUCCESS' : 'NO_MATCHES';

  // Aggregate clinical significance breakdown for visualization
  const significanceSummary = {};
  for (const row of matches) {
    significanceSummary[row.clinical_significance] =
      (significanceSummary[row.clinical_significance] || 0) + 1;
  }

  return {
    status,
    requestId,
    lambdaRuntime: 'SIMULATED_LOCAL_LAMBDA (Node.js ephemeral worker; Python ref: lambda/query_genomics.py)',
    invocationType: isColdStart ? 'COLD_START' : 'WARM_START',
    invocationNumber: invocationCount,
    storageProvider: provider,
    bucket: config.bucketName,
    datasetKey: validatedQuery.datasetKey,
    s3BytesRead: sizeBytes,
    scannedCount: records.length,
    matchedCount: matches.length,
    executionTimeMs,
    significanceSummary,
    results: matches.slice(0, 250),
    truncated: matches.length > 250,
  };
}

export function resetLambdaWarmState() {
  hasWarmContainer = false;
}

export function getLambdaStats() {
  return {
    hasWarmContainer,
    invocationCount,
    runtimeLabel: 'SIMULATED_LOCAL_LAMBDA',
  };
}
