export function MetricsBar({ queryResponse }) {
  const execMs = queryResponse ? `${queryResponse.executionTimeMs ?? 0} ms` : '—';
  const scanned = queryResponse ? queryResponse.scannedCount ?? 0 : '—';
  const matched = queryResponse ? queryResponse.matchedCount ?? 0 : '—';
  const invType = queryResponse?.invocationType || 'IDLE';
  const bytesRead = queryResponse?.s3BytesRead
    ? `${(queryResponse.s3BytesRead / 1024).toFixed(1)} KB`
    : '—';

  return (
    <div className="metrics-grid">
      <div className="metric-card">
        <span className="metric-label">Execution Time</span>
        <strong className="metric-value accent-cyan">{execMs}</strong>
        <span className="metric-sub">On-demand function runtime</span>
      </div>
      <div className="metric-card">
        <span className="metric-label">Records Scanned</span>
        <strong className="metric-value">{scanned}</strong>
        <span className="metric-sub">From S3 CSV stream</span>
      </div>
      <div className="metric-card">
        <span className="metric-label">Matched Variants</span>
        <strong className="metric-value accent-emerald">{matched}</strong>
        <span className="metric-sub">Filtered output rows</span>
      </div>
      <div className="metric-card">
        <span className="metric-label">Lambda Lifecycle</span>
        <strong className={`metric-value ${invType === 'COLD_START' ? 'accent-amber' : ''}`}>
          {invType}
        </strong>
        <span className="metric-sub">[SIMULATED LOCAL LAMBDA]</span>
      </div>
      <div className="metric-card">
        <span className="metric-label">S3 Payload Read</span>
        <strong className="metric-value">{bytesRead}</strong>
        <span className="metric-sub">{queryResponse?.storageProvider || 'S3'}</span>
      </div>
    </div>
  );
}
