import { useEffect, useState, useCallback } from 'react';
import { MetricsBar } from './components/MetricsBar.jsx';
import { QueryBuilder } from './components/QueryBuilder.jsx';
import { SignificanceChart } from './components/SignificanceChart.jsx';
import { ResultsTable } from './components/ResultsTable.jsx';
import { AwsAuditLog } from './components/AwsAuditLog.jsx';

const INITIAL_FORM = {
  datasetKey: 'pan_cancer_synthetic_300.csv',
  gene: 'BRCA1',
  chromosome: '',
  clinical_significance: 'Pathogenic',
  min_af: '',
  max_af: '',
  min_quality: '',
  query_expression: '',
  forceColdStart: false,
  simulateTimeout: false,
};

export default function App() {
  const [health, setHealth] = useState(null);
  const [datasets, setDatasets] = useState([]);
  const [awsLogs, setAwsLogs] = useState([]);
  const [form, setForm] = useState(INITIAL_FORM);
  const [genConfig, setGenConfig] = useState({ rowCount: 400, focusGene: '' });
  const [faults, setFaults] = useState({
    s3Outage: false,
    simulateTimeout: false,
    forceColdStart: false,
  });
  const [queryResponse, setQueryResponse] = useState(null);
  const [httpStatus, setHttpStatus] = useState(null);
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadSystemState = useCallback(async () => {
    try {
      const [hRes, dRes, lRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/datasets'),
        fetch('/api/aws-logs'),
      ]);
      const hData = await hRes.json();
      setHealth(hData);
      setFaults((prev) => ({
        ...prev,
        s3Outage: Boolean(hData?.cloud?.simulatedOutage),
      }));

      if (dRes.ok) {
        const dData = await dRes.json();
        setDatasets(dData.datasets || []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        setAwsLogs(lData.logs || []);
      }
    } catch (err) {
      setToast({ type: 'error', text: `Failed to reach backend API: ${err.message}` });
    }
  }, []);

  useEffect(() => {
    loadSystemState();
  }, [loadSystemState]);

  const refreshLogs = async () => {
    const res = await fetch('/api/aws-logs');
    if (res.ok) {
      const data = await res.json();
      setAwsLogs(data.logs || []);
    }
  };

  const executeQuery = async (overrideForm = null) => {
    const payload = overrideForm || form;
    setLoading(true);
    setToast(null);
    try {
      const res = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      setHttpStatus(res.status);
      setQueryResponse(data);
      await refreshLogs();
    } catch (err) {
      setHttpStatus(500);
      setQueryResponse({
        status: 'CLOUD_ERROR',
        error_code: 'NETWORK_ERROR',
        message: err.message,
        results: [],
      });
    } finally {
      setLoading(false);
    }
  };

  const handleFieldChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (field === 'simulateTimeout' || field === 'forceColdStart') {
      setFaults((prev) => ({ ...prev, [field]: value }));
    }
  };

  const handleApplyPreset = async (preset) => {
    const base = {
      datasetKey: datasets[0]?.key || 'pan_cancer_synthetic_300.csv',
      gene: '',
      chromosome: '',
      clinical_significance: '',
      min_af: '',
      max_af: '',
      min_quality: '',
      query_expression: '',
      forceColdStart: faults.forceColdStart,
      simulateTimeout: faults.simulateTimeout,
    };

    let nextForm = base;
    if (preset === 'normal') {
      nextForm = {
        ...base,
        gene: 'BRCA1',
        clinical_significance: 'Pathogenic',
      };
    } else if (preset === 'no-match') {
      nextForm = {
        ...base,
        gene: 'BRCA1',
        chromosome: 'chr1', // BRCA1 resides on chr17, so valid syntax -> 0 matches
      };
    } else if (preset === 'invalid') {
      nextForm = {
        ...base,
        gene: 'BRCA1',
        chromosome: 'chr99',
        query_expression: 'unknown_col===bad',
      };
    } else if (preset === 'missing-key') {
      nextForm = {
        ...base,
        datasetKey: 'non_existent_genomic_file.csv',
        gene: 'TP53',
      };
    }

    setForm(nextForm);
    await executeQuery(nextForm);
  };

  const handleGenerateDataset = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/datasets/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rowCount: Number(genConfig.rowCount) || 250,
          focusGene: genConfig.focusGene,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast({ type: 'success', text: `${data.message} (${data.dataset.key})` });
        setForm((prev) => ({ ...prev, datasetKey: data.dataset.key }));
        await loadSystemState();
      } else {
        setToast({ type: 'error', text: data.message || 'Dataset generation failed.' });
        await refreshLogs();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleToggleS3Outage = async (enabled) => {
    setFaults((prev) => ({ ...prev, s3Outage: enabled }));
    const res = await fetch('/api/faults/s3-outage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json();
    setToast({ type: enabled ? 'warn' : 'success', text: data.message });
    await loadSystemState();
  };

  const handleResetColdStart = async () => {
    const res = await fetch('/api/faults/reset-cold-start', { method: 'POST' });
    const data = await res.json();
    setToast({ type: 'info', text: data.message });
  };

  const handleReconnectFloci = async () => {
    const res = await fetch('/api/cloud/reconnect', { method: 'POST' });
    const data = await res.json();
    setToast({ type: 'info', text: data.message });
    await loadSystemState();
  };

  const cloud = health?.cloud;
  const isSim = cloud?.isSimulated !== false;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <div className="eyebrow">SC3436 Case 2 &bull; Serverless Genomics Prototype</div>
          <h1>Serverless Genomic Data Query Platform</h1>
        </div>

        <div className="status-pills">
          <div className={`cloud-badge ${isSim ? 'badge-sim' : 'badge-floci'}`}>
            <span className="dot" />
            {isSim
              ? 'LOCAL S3 SIMULATION (Floci :4566 offline)'
              : `FLOCI AWS S3 (${cloud?.endpointUrl})`}
          </div>
          <div className="cloud-badge badge-lambda">
            [SIMULATED LOCAL LAMBDA]
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReconnectFloci}>
            Re-check Floci :4566
          </button>
        </div>
      </header>

      <div className="notice-strip">
        <strong>Synthetic Data &amp; Simulation Notice:</strong> All genomic CSV datasets are 100%
        synthetic and non-clinical. On-demand Lambda execution is simulated locally; S3 uses Floci
        via <code>@aws-sdk/client-s3</code> when running or clearly labelled local simulation otherwise.
      </div>

      {toast && (
        <div className={`toast toast-${toast.type}`}>
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)}>
            &times;
          </button>
        </div>
      )}

      <main className="main-layout">
        <QueryBuilder
          datasets={datasets}
          form={form}
          onChange={handleFieldChange}
          onRunQuery={() => executeQuery()}
          onApplyPreset={handleApplyPreset}
          onGenerateDataset={handleGenerateDataset}
          genConfig={genConfig}
          onGenConfigChange={(k, v) => setGenConfig((prev) => ({ ...prev, [k]: v }))}
          faults={faults}
          onToggleS3Outage={handleToggleS3Outage}
          onResetColdStart={handleResetColdStart}
          loading={loading}
        />

        <section className="workspace">
          {queryResponse && (
            <div className={`outcome-banner outcome-${queryResponse.status}`}>
              <div className="outcome-title-row">
                <span className="outcome-badge">
                  HTTP {httpStatus} &bull; {queryResponse.status}
                </span>
                {queryResponse.requestId && (
                  <span className="mono muted">RequestId: {queryResponse.requestId}</span>
                )}
              </div>
              <p className="outcome-message">
                {queryResponse.status === 'SUCCESS' &&
                  `Query succeeded: found ${queryResponse.matchedCount} matching variants out of ${queryResponse.scannedCount} scanned synthetic records in ${queryResponse.executionTimeMs} ms.`}
                {queryResponse.status === 'NO_MATCHES' &&
                  `Valid query executed cleanly — 0 matching variants found out of ${queryResponse.scannedCount} scanned synthetic records (${queryResponse.executionTimeMs} ms). Distinct from an invalid query error.`}
                {queryResponse.status === 'INVALID_QUERY' &&
                  `Query Rejected (${queryResponse.error_code}${
                    queryResponse.field ? ` on '${queryResponse.field}'` : ''
                  }): ${queryResponse.message}`}
                {(queryResponse.status === 'CLOUD_ERROR' ||
                  queryResponse.status === 'LAMBDA_TIMEOUT') &&
                  `Cloud / Execution Failure (${queryResponse.error_code}): ${queryResponse.message}`}
              </p>
            </div>
          )}

          <MetricsBar queryResponse={queryResponse} />

          <SignificanceChart summary={queryResponse?.significanceSummary} />

          <ResultsTable
            results={queryResponse?.results || []}
            truncated={Boolean(queryResponse?.truncated)}
            totalMatched={queryResponse?.matchedCount || 0}
          />

          <AwsAuditLog logs={awsLogs} onRefresh={refreshLogs} />
        </section>
      </main>
    </div>
  );
}
