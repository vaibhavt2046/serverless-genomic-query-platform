/**
 * Deterministic synthetic genomic variant CSV generator.
 * All data generated here is 100% synthetic and non-clinical.
 */

const GENE_CATALOG = [
  { gene: 'BRCA1', chromosome: 'chr17', basePos: 43044295 },
  { gene: 'BRCA2', chromosome: 'chr13', basePos: 32315086 },
  { gene: 'TP53', chromosome: 'chr17', basePos: 7661779 },
  { gene: 'EGFR', chromosome: 'chr7', basePos: 55019017 },
  { gene: 'KRAS', chromosome: 'chr12', basePos: 25205246 },
  { gene: 'PIK3CA', chromosome: 'chr3', basePos: 179148114 },
  { gene: 'BRAF', chromosome: 'chr7', basePos: 140719327 },
  { gene: 'ALK', chromosome: 'chr2', basePos: 29192774 },
  { gene: 'PTEN', chromosome: 'chr10', basePos: 87863113 },
  { gene: 'MLH1', chromosome: 'chr3', basePos: 36993350 },
];

const ALLELES = ['A', 'C', 'G', 'T'];
const SIGNIFICANCE_LEVELS = [
  'Pathogenic',
  'Likely_Pathogenic',
  'Uncertain_Significance',
  'Likely_Benign',
  'Benign',
];
const COHORTS = ['SYNTH-COHORT-A', 'SYNTH-COHORT-B', 'SYNTH-COHORT-C'];

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function generateSyntheticGenomicCsv({
  rowCount = 300,
  seed = 42,
  focusGene = null,
  datasetTag = 'PAN-CANCER',
} = {}) {
  const rand = createSeededRandom(seed);
  const pool = focusGene
    ? GENE_CATALOG.filter((g) => g.gene.toUpperCase() === focusGene.toUpperCase())
    : GENE_CATALOG;
  const activeGenes = pool.length > 0 ? pool : GENE_CATALOG;

  const headers = [
    'variant_id',
    'chromosome',
    'position',
    'gene',
    'ref_allele',
    'alt_allele',
    'allele_frequency',
    'clinical_significance',
    'quality_score',
    'sample_cohort',
  ];

  const rows = [headers.join(',')];

  for (let i = 1; i <= rowCount; i++) {
    const entry = activeGenes[Math.floor(rand() * activeGenes.length)];
    const position = entry.basePos + Math.floor(rand() * 85000);
    const refIdx = Math.floor(rand() * ALLELES.length);
    const altIdx = (refIdx + 1 + Math.floor(rand() * 3)) % ALLELES.length;

    // Keep allele frequency strictly < 0.50 so queries like min_af=0.95 reliably test valid zero-match
    const af = Number((0.0002 + Math.pow(rand(), 2) * 0.45).toFixed(4));
    const sigIdx = Math.floor(rand() * SIGNIFICANCE_LEVELS.length);
    const quality = Number((25 + rand() * 74.9).toFixed(1));
    const cohort = COHORTS[Math.floor(rand() * COHORTS.length)];
    const variantId = `SYN-${datasetTag}-${String(i).padStart(4, '0')}`;

    rows.push(
      [
        variantId,
        entry.chromosome,
        position,
        entry.gene,
        ALLELES[refIdx],
        ALLELES[altIdx],
        af,
        SIGNIFICANCE_LEVELS[sigIdx],
        quality,
        cohort,
      ].join(',')
    );
  }

  return rows.join('\n');
}

export function getSeedDatasets() {
  return [
    {
      key: 'pan_cancer_synthetic_300.csv',
      description: '300 synthetic pan-cancer panel variants across 10 genes (non-clinical)',
      content: generateSyntheticGenomicCsv({ rowCount: 300, seed: 2026, datasetTag: 'PAN' }),
    },
    {
      key: 'chr17_brca1_tp53_cohort.csv',
      description: '200 synthetic chr17 BRCA1/TP53 cohort variants (non-clinical)',
      content: generateSyntheticGenomicCsv({
        rowCount: 200,
        seed: 1717,
        focusGene: 'BRCA1',
        datasetTag: 'CHR17',
      }),
    },
    {
      key: 'chr7_egfr_panel_150.csv',
      description: '150 synthetic chr7 EGFR panel variants (non-clinical)',
      content: generateSyntheticGenomicCsv({
        rowCount: 150,
        seed: 707,
        focusGene: 'EGFR',
        datasetTag: 'EGFR',
      }),
    },
  ];
}
