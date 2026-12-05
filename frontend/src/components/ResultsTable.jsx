function exportToCsv(rows) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => r[h]).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'genomic_query_results.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function ResultsTable({ results, truncated, totalMatched }) {
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3>Query Results</h3>
          <span className="muted">
            {results.length > 0
              ? `Showing ${results.length} of ${totalMatched} matched synthetic variants${
                  truncated ? ' (capped at 250)' : ''
                }`
              : 'No matching rows to display'}
          </span>
        </div>
        {results.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => exportToCsv(results)}
          >
            Export Filtered CSV
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <div className="empty-state">
          No genomic records matched the current query or no query has returned rows yet.
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Variant ID</th>
                <th>Chr</th>
                <th>Position</th>
                <th>Gene</th>
                <th>Ref &rarr; Alt</th>
                <th>Allele Freq</th>
                <th>Significance</th>
                <th>Quality</th>
                <th>Cohort</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row) => (
                <tr key={row.variant_id}>
                  <td className="mono">{row.variant_id}</td>
                  <td className="mono">{row.chromosome}</td>
                  <td className="mono">{row.position.toLocaleString()}</td>
                  <td>
                    <strong>{row.gene}</strong>
                  </td>
                  <td className="mono">
                    {row.ref_allele} &rarr; {row.alt_allele}
                  </td>
                  <td className="mono">{row.allele_frequency.toFixed(4)}</td>
                  <td>
                    <span className={`sig-pill sig-${row.clinical_significance}`}>
                      {row.clinical_significance}
                    </span>
                  </td>
                  <td className="mono">{row.quality_score.toFixed(1)}</td>
                  <td className="mono">{row.sample_cohort}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
