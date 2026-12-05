const ORDER = [
  'Pathogenic',
  'Likely_Pathogenic',
  'Uncertain_Significance',
  'Likely_Benign',
  'Benign',
];

const BAR_COLORS = {
  Pathogenic: '#ef4444',
  Likely_Pathogenic: '#f97316',
  Uncertain_Significance: '#eab308',
  Likely_Benign: '#38bdf8',
  Benign: '#10b981',
};

export function SignificanceChart({ summary }) {
  if (!summary || Object.keys(summary).length === 0) {
    return null;
  }

  const maxCount = Math.max(...Object.values(summary), 1);

  return (
    <div className="card">
      <div className="card-header">
        <h3>Matched Variant Clinical Significance Breakdown</h3>
        <span className="muted">Synthetic cohort counts</span>
      </div>
      <div className="bar-list">
        {ORDER.filter((key) => summary[key] > 0).map((key) => {
          const count = summary[key];
          const pct = Math.round((count / maxCount) * 100);
          return (
            <div key={key} className="bar-row">
              <span className="bar-label">{key.replace('_', ' ')}</span>
              <div className="bar-track">
                <div
                  className="bar-fill"
                  style={{ width: `${pct}%`, backgroundColor: BAR_COLORS[key] }}
                />
              </div>
              <span className="bar-count">{count}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
