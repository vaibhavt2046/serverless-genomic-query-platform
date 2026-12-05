"""
Reference AWS Lambda Python Handler for Floci Container-Backed Lambda Execution.

Note: In environments without Docker/Floci Lambda containers, the Node.js backend
executes an equivalent on-demand serverless simulator (backend/src/lambdaSimulator.js)
clearly labelled [SIMULATED LOCAL LAMBDA]. When running Floci with Docker socket
mounted, this Python function can be packaged and deployed directly to Floci Lambda.
"""

import csv
import io
import json
import os
import re
import time
import boto3

VALID_CHROMOSOMES = {f"chr{i}" for i in range(1, 23)} | {"chrX", "chrY"}
VALID_SIGNIFICANCE = {
    "Pathogenic",
    "Likely_Pathogenic",
    "Uncertain_Significance",
    "Likely_Benign",
    "Benign",
}


def get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ.get("AWS_ENDPOINT_URL", "http://localhost:4566"),
        region_name=os.environ.get("AWS_DEFAULT_REGION", "us-east-1"),
        aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "test"),
        aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "test"),
    )


def validate_query(params):
    gene = (params.get("gene") or "").strip()
    chromosome = (params.get("chromosome") or "").strip()
    significance = (params.get("clinical_significance") or "").strip()
    min_af = params.get("min_af")
    max_af = params.get("max_af")

    if gene and not re.match(r"^[A-Za-z0-9_-]{2,20}$", gene):
        return f"Invalid gene symbol '{gene}'. Expected alphanumeric symbol (2-20 chars)."
    if chromosome and chromosome not in VALID_CHROMOSOMES:
        return f"Invalid chromosome '{chromosome}'. Expected chr1-chr22, chrX, or chrY."
    if significance and significance not in VALID_SIGNIFICANCE:
        return f"Invalid clinical_significance '{significance}'."
    if min_af is not None and (float(min_af) < 0 or float(min_af) > 1):
        return "min_af must be between 0.0 and 1.0."
    if max_af is not None and (float(max_af) < 0 or float(max_af) > 1):
        return "max_af must be between 0.0 and 1.0."
    if min_af is not None and max_af is not None and float(min_af) > float(max_af):
        return "min_af cannot exceed max_af."
    return None


def lambda_handler(event, context=None):
    start = time.perf_counter()
    bucket = event.get("bucket", os.environ.get("S3_BUCKET_NAME", "genomic-datasets-synthetic"))
    key = event.get("datasetKey", "")

    if not key:
        return {
            "statusCode": 400,
            "body": json.dumps({"status": "INVALID_QUERY", "error": "datasetKey is required"}),
        }

    validation_error = validate_query(event)
    if validation_error:
        return {
            "statusCode": 400,
            "body": json.dumps({"status": "INVALID_QUERY", "error": validation_error}),
        }

    s3 = get_s3_client()
    obj = s3.get_object(Bucket=bucket, Key=key)
    csv_text = obj["Body"].read().decode("utf-8")

    reader = csv.DictReader(io.StringIO(csv_text))
    scanned = 0
    matches = []

    gene_filter = (event.get("gene") or "").strip().upper()
    chrom_filter = (event.get("chromosome") or "").strip()
    sig_filter = (event.get("clinical_significance") or "").strip()
    min_af = float(event["min_af"]) if event.get("min_af") not in (None, "") else None
    max_af = float(event["max_af"]) if event.get("max_af") not in (None, "") else None
    min_qual = float(event["min_quality"]) if event.get("min_quality") not in (None, "") else None

    for row in reader:
        scanned += 1
        af = float(row["allele_frequency"])
        qual = float(row["quality_score"])

        if gene_filter and row["gene"].upper() != gene_filter:
            continue
        if chrom_filter and row["chromosome"] != chrom_filter:
            continue
        if sig_filter and row["clinical_significance"] != sig_filter:
            continue
        if min_af is not None and af < min_af:
            continue
        if max_af is not None and af > max_af:
            continue
        if min_qual is not None and qual < min_qual:
            continue
        matches.append(row)

    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    status = "SUCCESS" if matches else "NO_MATCHES"

    return {
        "statusCode": 200,
        "body": json.dumps(
            {
                "status": status,
                "scanned_count": scanned,
                "matched_count": len(matches),
                "execution_time_ms": elapsed_ms,
                "results": matches[:200],
            }
        ),
    }
