# Technical AI Prompt — Serverless Genomic Data Query Platform

## Context & Role
Act as a full-stack cloud engineering assistant building a minimum-scope working local prototype for **Case 2: Serverless Genomic Data Query Platform** (SC3436 Cloud Computing activity).

## Requirements
1. **Architecture & Cloud Services**:
   - Store synthetic genomic variant CSV datasets in an emulated AWS **S3** bucket (`genomic-datasets-synthetic`) using **Floci** (`http://localhost:4566`) via the official AWS SDK (`@aws-sdk/client-s3`) with dummy credentials (`AWS_ACCESS_KEY_ID=test`, `AWS_SECRET_ACCESS_KEY=test`, `AWS_DEFAULT_REGION=us-east-1`, `forcePathStyle: true`).
   - Provide a clearly labelled **Local Simulation fallback** if Floci/Docker is unavailable in the local environment, logging every cloud API call (`CreateBucket`, `PutObject`, `ListObjectsV2`, `GetObject`) with mode indicators (`FLOCI_S3` vs `SIMULATED_LOCAL_S3`).
   - Implement an on-demand serverless query function (`SIMULATED_LOCAL_LAMBDA`) that fetches the requested CSV object from S3 per invocation, parses and filters genomic records on demand, and returns matched records, scanned row counts, and execution latency (`ms`), plus simulated cold-start vs warm-start state. Also include a reference Python AWS Lambda handler (`lambda/query_genomics.py`).

2. **Data Flow & Synthetic Dataset**:
   - Generate 100% synthetic, non-clinical genomic CSV files containing: `variant_id`, `chromosome`, `position`, `gene`, `ref_allele`, `alt_allele`, `allele_frequency`, `clinical_significance`, `quality_score`, `sample_cohort`.
   - Flow: `React Dashboard` -> `POST /api/query` -> `Backend Query Validator` -> `Simulated On-Demand Lambda` -> `AWS SDK S3 GetObject (Floci :4566 or Local Sim)` -> `Filter CSV Rows` -> `Return JSON + Execution Time + AWS API Call Log`.

3. **Constraints**:
   - Minimum scope only; no paid AWS services, no real patient/clinical data, no secrets, no `node_modules` in submission.
   - Clearly label all simulated components (local S3 fallback, simulated Lambda cold/warm execution, fault injection) as simulated rather than production AWS functionality.

4. **Expected Test Results**:
   - **Test 1 (Normal Query)**: Valid filter (e.g., `gene=BRCA1`, `clinical_significance=Pathogenic`) returns HTTP `200`, `status: "SUCCESS"`, matching variants > 0, and measured execution time.
   - **Test 2 (Valid Query, No Matching Records)**: Valid syntax and field values that match zero rows (e.g., `gene=BRCA1` with `chromosome=chr1`) returns HTTP `200`, `status: "NO_MATCHES"`, `matched_count: 0`, `scanned_count > 0`, and a distinct informational UI state.
   - **Test 3 (Invalid Query)**: Malformed query expression, invalid chromosome (`chr99`), or out-of-bounds allele frequency (`min_af > max_af` or `min_af = -1`) is rejected with HTTP `400`, `status: "INVALID_QUERY"`, `error_code: "INVALID_QUERY_ERROR"`, zero records scanned, and a distinct error UI state.
   - **Test 4 (Cloud/Storage Failure)**: Querying a non-existent S3 key (`404 NoSuchKey`) or toggling simulated S3 outage (`503 Service Unavailable`) surfaces a clear failure state in the dashboard and AWS API log.
