export function AwsAuditLog({ logs, onRefresh }) {
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3>Local AWS S3 API Call Evidence Log</h3>
          <span className="muted">
            Live audit of AWS SDK S3 operations (Floci :4566 or clearly labelled Local Simulation)
          </span>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onRefresh}>
          Refresh Logs
        </button>
      </div>

      <div className="table-scroll log-scroll">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Operation</th>
              <th>Provider Mode</th>
              <th>Endpoint</th>
              <th>Bucket / Key</th>
              <th>Status</th>
              <th>Latency</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={8} className="empty-cell">
                  No S3 API calls recorded yet.
                </td>
              </tr>
            ) : (
              logs.map((entry) => (
                <tr key={entry.id}>
                  <td className="mono">{entry.timestamp.slice(11, 19)}</td>
                  <td className="mono">
                    <strong>{entry.operation}</strong>
                  </td>
                  <td>
                    <span
                      className={`provider-pill ${
                        entry.provider === 'FLOCI_S3' ? 'pill-floci' : 'pill-sim'
                      }`}
                    >
                      {entry.provider}
                    </span>
                  </td>
                  <td className="mono">{entry.endpoint}</td>
                  <td className="mono">
                    {entry.bucket}
                    {entry.key ? `/${entry.key}` : ''}
                  </td>
                  <td>
                    <span className={entry.statusCode >= 400 ? 'status-err' : 'status-ok'}>
                      {entry.statusCode}
                    </span>
                  </td>
                  <td className="mono">{entry.durationMs} ms</td>
                  <td className="note-cell">{entry.note}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
