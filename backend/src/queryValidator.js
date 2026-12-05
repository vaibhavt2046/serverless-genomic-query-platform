/**
 * Strict validation for genomic data queries.
 * Ensures invalid queries are rejected cleanly with HTTP 400 and structured errors,
 * clearly distinct from valid queries that return zero matching rows.
 */

export const VALID_CHROMOSOMES = new Set([
  ...Array.from({ length: 22 }, (_, idx) => `chr${idx + 1}`),
  'chrX',
  'chrY',
]);

export const VALID_CLINICAL_SIGNIFICANCE = new Set([
  'Pathogenic',
  'Likely_Pathogenic',
  'Uncertain_Significance',
  'Likely_Benign',
  'Benign',
]);

const GENE_REGEX = /^[A-Za-z0-9_-]{2,20}$/;
const EXPRESSION_CLAUSE_REGEX =
  /^\s*(gene|chromosome|chr|clinical_significance|significance|af|allele_frequency|qual|quality_score|cohort|sample_cohort)\s*(=|!=|<=|>=|<|>)\s*([^\s]+)\s*$/i;

function makeValidationError(field, message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'INVALID_QUERY_ERROR';
  err.field = field;
  return err;
}

function normalizeNumber(val, fieldName) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw makeValidationError(fieldName, `Field '${fieldName}' must be a valid finite number.`);
  }
  return num;
}

function parseQueryExpression(expression) {
  if (!expression || !expression.trim()) return [];

  // Reject suspicious characters or unsupported SQL clauses
  if (/[;'"\\]|\b(DROP|DELETE|INSERT|UPDATE|UNION|SELECT)\b/i.test(expression)) {
    throw makeValidationError(
      'query_expression',
      'Malformed or unsupported expression syntax. Use simple predicates joined by AND (e.g., gene=BRCA1 AND af<=0.1).'
    );
  }

  const rawClauses = expression.split(/\bAND\b/i);
  const parsedClauses = [];

  for (const raw of rawClauses) {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw makeValidationError(
        'query_expression',
        'Empty predicate found near AND operator in query_expression.'
      );
    }

    const match = trimmed.match(EXPRESSION_CLAUSE_REGEX);
    if (!match) {
      throw makeValidationError(
        'query_expression',
        `Invalid predicate '${trimmed}'. Supported fields: gene, chromosome, clinical_significance, af, qual, cohort with operators =, !=, <, <=, >, >=.`
      );
    }

    const [, rawField, op, rawValue] = match;
    const field = rawField.toLowerCase();

    if (field === 'chromosome' || field === 'chr') {
      if (op !== '=' && op !== '!=') {
        throw makeValidationError('query_expression', `Operator '${op}' is not supported for chromosome.`);
      }
      if (!VALID_CHROMOSOMES.has(rawValue)) {
        throw makeValidationError(
          'query_expression',
          `Invalid chromosome '${rawValue}' in expression. Expected chr1-chr22, chrX, or chrY.`
        );
      }
      parsedClauses.push({ field: 'chromosome', op, value: rawValue });
    } else if (field === 'gene') {
      if (op !== '=' && op !== '!=') {
        throw makeValidationError('query_expression', `Operator '${op}' is not supported for gene.`);
      }
      if (!GENE_REGEX.test(rawValue)) {
        throw makeValidationError('query_expression', `Invalid gene symbol '${rawValue}'.`);
      }
      parsedClauses.push({ field: 'gene', op, value: rawValue.toUpperCase() });
    } else if (field === 'clinical_significance' || field === 'significance') {
      if (op !== '=' && op !== '!=') {
        throw makeValidationError(
          'query_expression',
          `Operator '${op}' is not supported for clinical_significance.`
        );
      }
      if (!VALID_CLINICAL_SIGNIFICANCE.has(rawValue)) {
        throw makeValidationError(
          'query_expression',
          `Invalid clinical_significance '${rawValue}'. Allowed: ${Array.from(VALID_CLINICAL_SIGNIFICANCE).join(', ')}.`
        );
      }
      parsedClauses.push({ field: 'clinical_significance', op, value: rawValue });
    } else if (field === 'af' || field === 'allele_frequency') {
      const num = normalizeNumber(rawValue, 'af');
      if (num < 0 || num > 1) {
        throw makeValidationError('query_expression', 'Allele frequency (af) must be between 0.0 and 1.0.');
      }
      parsedClauses.push({ field: 'allele_frequency', op, value: num });
    } else if (field === 'qual' || field === 'quality_score') {
      const num = normalizeNumber(rawValue, 'qual');
      if (num < 0 || num > 100) {
        throw makeValidationError('query_expression', 'Quality score (qual) must be between 0 and 100.');
      }
      parsedClauses.push({ field: 'quality_score', op, value: num });
    } else if (field === 'cohort' || field === 'sample_cohort') {
      if (op !== '=' && op !== '!=') {
        throw makeValidationError('query_expression', `Operator '${op}' is not supported for cohort.`);
      }
      parsedClauses.push({ field: 'sample_cohort', op, value: rawValue.toUpperCase() });
    }
  }

  return parsedClauses;
}

export function validateGenomicQuery(payload = {}) {
  const datasetKey = typeof payload.datasetKey === 'string' ? payload.datasetKey.trim() : '';
  if (!datasetKey) {
    throw makeValidationError('datasetKey', 'datasetKey is required to select an S3 CSV dataset.');
  }

  const gene = typeof payload.gene === 'string' ? payload.gene.trim() : '';
  if (gene && !GENE_REGEX.test(gene)) {
    throw makeValidationError(
      'gene',
      `Invalid gene symbol '${gene}'. Expected 2-20 alphanumeric characters (e.g., BRCA1, TP53).`
    );
  }

  const chromosome = typeof payload.chromosome === 'string' ? payload.chromosome.trim() : '';
  if (chromosome && !VALID_CHROMOSOMES.has(chromosome)) {
    throw makeValidationError(
      'chromosome',
      `Invalid chromosome '${chromosome}'. Must be chr1 through chr22, chrX, or chrY.`
    );
  }

  const clinicalSignificance =
    typeof payload.clinical_significance === 'string' ? payload.clinical_significance.trim() : '';
  if (clinicalSignificance && !VALID_CLINICAL_SIGNIFICANCE.has(clinicalSignificance)) {
    throw makeValidationError(
      'clinical_significance',
      `Invalid clinical_significance '${clinicalSignificance}'. Allowed values: ${Array.from(
        VALID_CLINICAL_SIGNIFICANCE
      ).join(', ')}.`
    );
  }

  const minAf = normalizeNumber(payload.min_af, 'min_af');
  const maxAf = normalizeNumber(payload.max_af, 'max_af');
  if (minAf !== null && (minAf < 0 || minAf > 1)) {
    throw makeValidationError('min_af', 'min_af must be between 0.0 and 1.0.');
  }
  if (maxAf !== null && (maxAf < 0 || maxAf > 1)) {
    throw makeValidationError('max_af', 'max_af must be between 0.0 and 1.0.');
  }
  if (minAf !== null && maxAf !== null && minAf > maxAf) {
    throw makeValidationError('min_af', `min_af (${minAf}) cannot be greater than max_af (${maxAf}).`);
  }

  const minQuality = normalizeNumber(payload.min_quality, 'min_quality');
  if (minQuality !== null && (minQuality < 0 || minQuality > 100)) {
    throw makeValidationError('min_quality', 'min_quality must be between 0 and 100.');
  }

  const expressionClauses = parseQueryExpression(payload.query_expression || '');

  return {
    datasetKey,
    gene: gene ? gene.toUpperCase() : '',
    chromosome,
    clinical_significance: clinicalSignificance,
    min_af: minAf,
    max_af: maxAf,
    min_quality: minQuality,
    expressionClauses,
    query_expression: (payload.query_expression || '').trim(),
  };
}
