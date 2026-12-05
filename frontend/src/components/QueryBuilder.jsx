export function QueryBuilder({
  datasets,
  form,
  onChange,
  onRunQuery,
  onApplyPreset,
  onGenerateDataset,
  genConfig,
  onGenConfigChange,
  faults,
  onToggleS3Outage,
  onResetColdStart,
  loading,
}) {
  return (
    <aside className="control-panel">
      <section className="panel-section">
        <div className="section-header">
          <h2>1. S3 Synthetic Dataset</h2>
          <span className="tag">S3 Bucket</span>
        </div>

        <label className="field-label">
          Active CSV Object in S3
          <select
            value={form.datasetKey}
            onChange={(e) => onChange('datasetKey', e.target.value)}
          >
            {datasets.map((d) => (
              <option key={d.key} value={d.key}>
                {d.key} ({(d.sizeBytes / 1024).toFixed(1)} KB)
              </option>
            ))}
            {form.datasetKey && !datasets.some((d) => d.key === form.datasetKey) && (
              <option value={form.datasetKey}>{form.datasetKey} (Missing / Test Key)</option>
            )}
          </select>
        </label>

        <div className="generator-box">
          <div className="generator-title">Generate &amp; Upload New Synthetic CSV</div>
          <div className="two-col">
            <label className="field-label">
              Rows
              <input
                type="number"
                min="10"
                max="5000"
                value={genConfig.rowCount}
                onChange={(e) => onGenConfigChange('rowCount', e.target.value)}
              />
            </label>
            <label className="field-label">
              Focus Gene (opt)
              <select
                value={genConfig.focusGene}
                onChange={(e) => onGenConfigChange('focusGene', e.target.value)}
              >
                <option value="">All 10 Genes</option>
                <option value="BRCA1">BRCA1</option>
                <option value="BRCA2">BRCA2</option>
                <option value="TP53">TP53</option>
                <option value="EGFR">EGFR</option>
                <option value="KRAS">KRAS</option>
                <option value="BRAF">BRAF</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            className="btn btn-secondary full-width"
            disabled={loading}
            onClick={onGenerateDataset}
          >
            + Generate &amp; PutObject to S3
          </button>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2>2. Genomic Query Parameters</h2>
          <span className="tag">On-Demand Filter</span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRunQuery();
          }}
        >
          <div className="two-col">
            <label className="field-label">
              Gene Symbol
              <input
                type="text"
                placeholder="e.g. BRCA1, TP53"
                value={form.gene}
                onChange={(e) => onChange('gene', e.target.value)}
              />
            </label>

            <label className="field-label">
              Chromosome
              <input
                type="text"
                placeholder="e.g. chr17"
                value={form.chromosome}
                onChange={(e) => onChange('chromosome', e.target.value)}
              />
            </label>
          </div>

          <label className="field-label">
            Clinical Significance
            <select
              value={form.clinical_significance}
              onChange={(e) => onChange('clinical_significance', e.target.value)}
            >
              <option value="">Any Classification</option>
              <option value="Pathogenic">Pathogenic</option>
              <option value="Likely_Pathogenic">Likely_Pathogenic</option>
              <option value="Uncertain_Significance">Uncertain_Significance</option>
              <option value="Likely_Benign">Likely_Benign</option>
              <option value="Benign">Benign</option>
            </select>
          </label>

          <div className="three-col">
            <label className="field-label">
              Min AF
              <input
                type="text"
                placeholder="0.00"
                value={form.min_af}
                onChange={(e) => onChange('min_af', e.target.value)}
              />
            </label>
            <label className="field-label">
              Max AF
              <input
                type="text"
                placeholder="0.50"
                value={form.max_af}
                onChange={(e) => onChange('max_af', e.target.value)}
              />
            </label>
            <label className="field-label">
              Min Quality
              <input
                type="text"
                placeholder="50"
                value={form.min_quality}
                onChange={(e) => onChange('min_quality', e.target.value)}
              />
            </label>
          </div>

          <label className="field-label">
            Filter Expression (optional)
            <input
              type="text"
              placeholder="e.g. gene=BRCA1 AND af<=0.10"
              value={form.query_expression}
              onChange={(e) => onChange('query_expression', e.target.value)}
            />
          </label>

          <button type="submit" className="btn btn-primary full-width" disabled={loading}>
            {loading ? 'Executing Serverless Query...' : 'Run Serverless Query'}
          </button>
        </form>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2>3. Required Test Presets</h2>
          <span className="tag">Case 2 Cases</span>
        </div>
        <div className="preset-grid">
          <button
            type="button"
            className="btn btn-preset preset-success"
            onClick={() => onApplyPreset('normal')}
          >
            Normal: BRCA1 Pathogenic
          </button>
          <button
            type="button"
            className="btn btn-preset preset-warn"
            onClick={() => onApplyPreset('no-match')}
          >
            Valid, No Matches (chr1 + BRCA1)
          </button>
          <button
            type="button"
            className="btn btn-preset preset-danger"
            onClick={() => onApplyPreset('invalid')}
          >
            Invalid Query (chr99 / bad syntax)
          </button>
          <button
            type="button"
            className="btn btn-preset preset-danger"
            onClick={() => onApplyPreset('missing-key')}
          >
            S3 Failure (Missing CSV Key 404)
          </button>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2>4. Fault Injection Controls</h2>
          <span className="tag tag-sim">Simulated</span>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={faults.s3Outage}
            onChange={(e) => onToggleS3Outage(e.target.checked)}
          />
          <span>Simulate S3 Outage (503 Service Unavailable)</span>
        </label>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={faults.simulateTimeout}
            onChange={(e) => onChange('simulateTimeout', e.target.checked)}
          />
          <span>Simulate Lambda Timeout (504)</span>
        </label>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={faults.forceColdStart}
            onChange={(e) => onChange('forceColdStart', e.target.checked)}
          />
          <span>Force Lambda Cold Start (+140ms init)</span>
        </label>

        <button
          type="button"
          className="btn btn-secondary full-width"
          onClick={onResetColdStart}
        >
          Reset Warm Container State
        </button>
      </section>
    </aside>
  );
}
