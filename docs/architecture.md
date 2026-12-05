# System Architecture — Serverless Genomic Data Query Platform

## Component Diagram

```mermaid
flowchart LR
    U["Researcher Browser<br/>(React + Vite Dashboard)"] -->|HTTP POST /api/query<br/>GET /api/datasets<br/>POST /api/datasets/generate| API["Node.js Express Backend<br/>(:4000)"]

    API --> VAL["Query Validator<br/>(Syntax, Chromosome, AF, Quality)"]
    VAL -->|Invalid Query<br/>400 INVALID_QUERY_ERROR| API

    VAL -->|Valid Query| LAM["On-Demand Query Function<br/>(Simulated Local Lambda<br/>or Floci Python Lambda)"]
    LAM -->|"@aws-sdk/client-s3<br/>GetObject / PutObject / ListObjectsV2<br/>Endpoint: http://localhost:4566<br/>Creds: test / test"| S3MODE{"Cloud Endpoint<br/>Reachable?"}

    S3MODE -->|Yes: Floci Active| FLOCI["Floci Local AWS Emulator<br/>(:4566 S3 Bucket:<br/>genomic-datasets-synthetic)"]
    S3MODE -->|No: Fallback Mode| SIM["Clearly Labelled Local S3 Simulation<br/>(In-Memory + Local CSV Store)"]

    FLOCI -->|CSV Stream| LAM
    SIM -->|CSV Stream| LAM
    LAM -->|Filtered Variants +<br/>Execution Time ms +<br/>AWS API Call Log| API
    API --> U
```

## ASCII Overview (Submission-Friendly)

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
