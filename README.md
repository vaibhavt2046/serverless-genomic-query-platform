# Serverless Genomic Data Query Platform (SC3436 — Case 2)

A working local cloud-computing prototype for **Case 2: Serverless Genomic Data Query Platform**. Researchers can upload/select synthetic genomic variant CSV datasets in S3 and run on-demand serverless queries from an interactive React dashboard, observing execution latency, matched genomic records, validation errors, failure handling, and local AWS S3 API call logs.

> **Synthetic Data & Simulation Notice:** All genomic CSV datasets are **100% synthetic and non-clinical**. No real patient data or paid AWS resources are used. Simulated components are explicitly labelled in both code and UI (`[SIMULATED LOCAL S3]` and `[SIMULATED LOCAL LAMBDA]`).

---

## Architecture

```text
+----------------------------------+       HTTP / JSON       +---------------------------------------+
|  Interactive React Dashboard     | <=====================> |  Express API Gateway (:4000)          |
|  - Dataset selector & generator  |                         |  - Query validation (400 on invalid)  |
|  - Query builder & test presets  |                         |  - Fault injection controls           |
|  - Results table & chart         |                         |  - AWS SDK API call audit logger      |
|  - AWS API Call Evidence Log     |                         +-------------------+-------------------+
+----------------------------------+                                             |
                                                                                 v
                                                             +---------------------------------------+
                                                             |  On-Demand Serverless Query Function  |
                                                             |  [SIMULATED LOCAL LAMBDA]             |
                                                             |  - Cold/Warm start latency tracking   |
                                                             |  - Ephemeral CSV row filter           |
                                                             +-------------------+-------------------+
                                                                                 |
                                                   @aws-sdk/client-s3 (endpoint: localhost:4566, dummy creds)
                                                                                 |
                                                             +-------------------+-------------------+
                                                             |  S3 Object Storage Layer              |
                                                             |  1) Floci S3 (:4566) when running     |
                                                             |  2) [SIMULATED LOCAL S3] fallback     |
                                                             |  Bucket: genomic-datasets-synthetic   |
                                                             +---------------------------------------+
```

See [docs/architecture.md](docs/architecture.md) for the Mermaid component diagram and [PROMPT.md](PROMPT.md) for the original technical prompt.

---

## Project Structure

```text
serverless-genomic-query-platform/
├── README.md
├── PROMPT.md                       # Original technical AI prompt
├── docker-compose.yml              # Floci local AWS emulator (:4566)
├── .env.example                    # Local endpoint & dummy AWS credentials
├── .gitignore                      # Excludes node_modules, .env, build artifacts
├── lambda/
│   └── query_genomics.py           # Reference Python AWS Lambda handler (for Floci container Lambda)
├── docs/
│   ├── architecture.md             # Mermaid + ASCII architecture diagrams
│   ├── test_results.json           # Automated test suite results (JSON)
│   ├── test_results.csv            # Automated test suite results (CSV)
│   └── aws_api_call_evidence.json  # Captured local AWS S3 API call logs
├── backend/
│   ├── package.json
│   ├── src/
│   │   ├── config.js               # Endpoint, dummy credentials, storage mode
│   │   ├── syntheticData.js        # Deterministic synthetic genomic CSV generator
│   │   ├── s3Service.js            # @aws-sdk/client-s3 + clearly labelled local S3 simulation fallback
│   │   ├── queryValidator.js       # Strict query validation (INVALID_QUERY_ERROR)
│   │   ├── lambdaSimulator.js      # On-demand serverless query simulator (cold/warm start, CSV filter)
│   │   └── server.js               # Express REST API + fault injection endpoints
│   └── tests/
│       └── runTests.js             # Automated normal, boundary, invalid, and failure test runner
└── frontend/
    ├── package.json
    ├── vite.config.js              # Dev proxy /api -> http://localhost:4000
    └── src/
        ├── App.jsx
        ├── App.css
        └── components/
            ├── MetricsBar.jsx
            ├── QueryBuilder.jsx
            ├── ResultsTable.jsx
            ├── SignificanceChart.jsx
            └── AwsAuditLog.jsx
```

---

## Setup & Run Instructions

### 1. Optional: Start Floci Local AWS Emulator (Recommended when Docker is available)
```bash
docker compose up -d
```
Floci listens on `http://localhost:4566` using dummy credentials (`AWS_ACCESS_KEY_ID=test`, `AWS_SECRET_ACCESS_KEY=test`, `AWS_DEFAULT_REGION=us-east-1`).

> **Fallback Behavior:** If Docker/Floci is not running on port `4566`, the backend automatically activates its clearly labelled **`SIMULATED_LOCAL_S3`** fallback store and displays `LOCAL S3 SIMULATION (Floci :4566 offline)` in the dashboard header. Click **Re-check Floci :4566** in the UI at any time after starting Floci.

### 2. Install & Start Backend (`http://localhost:4000`)
```bash
cd backend
npm install
npm start
```

### 3. Install & Start React Frontend (`http://localhost:5173`)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Simulation Assumptions (Explicitly Labelled)
1. **Local S3 Fallback (`SIMULATED_LOCAL_S3`)**: In environments without Docker/Floci running on `:4566`, `backend/src/s3Service.js` mirrors S3 bucket/object semantics (`CreateBucket`, `PutObject`, `ListObjectsV2`, `GetObject`, `NoSuchKey` 404, and simulated `503` outage) in memory and labels every audit entry `SIMULATED_LOCAL_S3` (`local-sim://s3-emulator`) rather than production AWS S3.
2. **On-Demand Serverless Function (`SIMULATED_LOCAL_LAMBDA`)**: `backend/src/lambdaSimulator.js` simulates ephemeral AWS Lambda invocations inside the Node.js backend, tracking cold-start (`+140 ms` simulated init delay) vs warm-start state, request IDs, and timeout faults (`504`). A 1:1 Python handler for Floci container-backed Lambda is provided in `lambda/query_genomics.py`.
3. **Synthetic Datasets**: Variant IDs (`SYN-*`), base-pair positions, allele frequencies (`0.0002`–`0.4502`), quality scores, and cohort labels (`SYNTH-COHORT-A/B/C`) are generated deterministically by `backend/src/syntheticData.js` and carry zero clinical validity.

---

## Automated Test Results (Expected vs Actual)

Run the automated test suite:
```bash
cd backend
npm test
```

Latest recorded run (`8/8 PASSED`, exported to `docs/test_results.json` and `docs/test_results.csv`):

| ID | Scenario | Expected Outcome | Actual Outcome | Runtime (ms) | Status |
|---|---|---|---|---:|---|
| T1 | Normal Query (`BRCA1` + `Pathogenic`) | HTTP `200` \| `SUCCESS` \| `matchedCount > 0` | HTTP `200` \| `SUCCESS` \| `matched=6/300` | `144.20` | PASS |
| T2 | Expression Query (`gene=TP53 AND af<=0.10`) | HTTP `200` \| `SUCCESS` \| all rows match | HTTP `200` \| `SUCCESS` \| `matched=17/300` | `1.17` | PASS |
| T3 | **Required:** Valid Query, No Matches (`BRCA1` on `chr1`) | HTTP `200` \| `NO_MATCHES` \| `matched=0, scanned=300` | HTTP `200` \| `NO_MATCHES` \| `matched=0/300` | `0.59` | PASS |
| T4 | **Required:** Invalid Query (`chr99` + malformed syntax) | HTTP `400` \| `INVALID_QUERY_ERROR` \| `scanned=0` | HTTP `400` \| `INVALID_QUERY_ERROR` \| `Invalid chromosome 'chr99'` | `0.09` | PASS |
| T5 | Invalid AF Range (`min_af=0.8 > max_af=0.2`) | HTTP `400` \| `INVALID_QUERY_ERROR` | HTTP `400` \| `INVALID_QUERY_ERROR` \| `min_af (0.8) cannot be greater than max_af (0.2).` | `0.03` | PASS |
| T6 | S3 Failure (Missing CSV Key) | HTTP `404` \| `S3_NO_SUCH_KEY` | HTTP `404` \| `S3_NO_SUCH_KEY` \| `Dataset 'missing_dataset_404.csv' not found` | `0.18` | PASS |
| T7 | Simulated S3 Outage Fault Injection | HTTP `503` \| `S3_SERVICE_UNAVAILABLE` | HTTP `503` \| `S3_SERVICE_UNAVAILABLE` \| `connection refused by fault-injection` | `0.19` | PASS |
| T8 | Generate 120-Row `KRAS` CSV -> S3 `PutObject` -> Query | HTTP `201` upload -> HTTP `200` `matched=120/120` | HTTP `201` upload -> HTTP `200` `matched=120/120` | `0.44` | PASS |

---

## Code Explanation (Selected Block for Viva / Evaluation)

### `backend/src/queryValidator.js` & `backend/src/lambdaSimulator.js`
1. **Two-stage separation of validation vs execution:**
   - Before touching S3 or spinning up the simulated Lambda worker, `validateGenomicQuery()` in `backend/src/queryValidator.js` checks `datasetKey`, chromosome format (`chr1`–`chr22`, `chrX`, `chrY`), gene symbol regex, `clinical_significance` enum, numeric bounds (`0 <= min_af <= max_af <= 1`, `0 <= min_quality <= 100`), and parses `AND`-joined clauses in `query_expression`.
   - Any violation throws an error with `statusCode = 400` and `code = 'INVALID_QUERY_ERROR'`, so `POST /api/query` returns `INVALID_QUERY` with `scannedCount: 0` without wasting serverless compute or S3 bandwidth.
2. **Distinguishing Valid No-Match vs Invalid Query:**
   - When validation passes, `invokeGenomicQueryLambda()` fetches the CSV object from S3 (`s3Service.getObject`), parses the CSV rows, and applies all structured + expression filters.
   - If `matches.length === 0`, it returns HTTP `200` with `status: 'NO_MATCHES'`, `matchedCount: 0`, and `scannedCount: N` (300), allowing the React `outcome-banner` to render an amber informational banner distinct from red `400 INVALID_QUERY` errors.

### Live Evaluation Modification Ideas
If asked to make a small live change during evaluation, you can easily:
- Add a **Cohort filter dropdown** (`SYNTH-COHORT-A/B/C`) by passing `sample_cohort` from `QueryBuilder.jsx` -> `validateGenomicQuery()` -> `invokeGenomicQueryLambda()`.
- Change the simulated Lambda cold-start latency (`140 ms` in `backend/src/lambdaSimulator.js`) or cap displayed rows (`250` -> `50`).

---

## Submission Packaging Checklist
Before creating `PRN_Name.zip` or pushing to GitHub:
- Exclude `node_modules/` and any `.env` files (already covered in `.gitignore`).
- Include: source code (`backend/`, `frontend/`, `lambda/`), `PROMPT.md`, `README.md`, `docker-compose.yml`, `docs/architecture.md`, `docs/test_results.csv`, `docs/test_results.json`, `docs/aws_api_call_evidence.json`, and screenshots captured from `http://localhost:5173` showing Normal, No-Match, Invalid Query, and S3 Failure states.
