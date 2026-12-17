#!/usr/bin/env bash
# One-time setup: Workload Identity Federation so GitHub Actions can deploy the
# agent worker to Cloud Run WITHOUT a long-lived service-account key.
#
# Run this once locally (needs an account with Owner/IAM admin on the project):
#   bash .github/setup-wif.sh
#
# At the end it prints the two values to paste into the GitHub repo as
# Actions *Variables* (Settings > Secrets and variables > Actions > Variables):
#   GCP_WIF_PROVIDER  and  GCP_DEPLOY_SA
set -euo pipefail

PROJECT_ID="lisa-councilgpt"
GITHUB_REPO="councilgpt/lisa"        # owner/repo allowed to deploy
POOL="github-pool"
PROVIDER="github-provider"
SA_NAME="gh-deployer"

SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

echo "Project: $PROJECT_ID ($PROJECT_NUMBER)"

# --- Enable required APIs -----------------------------------------------------
gcloud services enable \
  iamcredentials.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  --project "$PROJECT_ID"

# --- Deployer service account -------------------------------------------------
gcloud iam service-accounts create "$SA_NAME" \
  --project "$PROJECT_ID" \
  --display-name "GitHub Actions deployer (agent-worker)" \
  2>/dev/null || echo "SA $SA_EMAIL already exists, continuing."

# Roles needed for `gcloud run deploy --source` (build + push + deploy + act-as runtime SA).
for ROLE in \
  roles/run.admin \
  roles/cloudbuild.builds.editor \
  roles/artifactregistry.admin \
  roles/storage.admin \
  roles/iam.serviceAccountUser \
  roles/logging.viewer ; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member "serviceAccount:${SA_EMAIL}" \
    --role "$ROLE" \
    --condition=None >/dev/null
done

# --- Workload Identity pool + GitHub OIDC provider ----------------------------
gcloud iam workload-identity-pools create "$POOL" \
  --project "$PROJECT_ID" --location global \
  --display-name "GitHub Actions pool" \
  2>/dev/null || echo "Pool $POOL already exists, continuing."

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --project "$PROJECT_ID" --location global \
  --workload-identity-pool "$POOL" \
  --display-name "GitHub OIDC" \
  --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_owner=assertion.repository_owner" \
  --attribute-condition "assertion.repository=='${GITHUB_REPO}'" \
  2>/dev/null || echo "Provider $PROVIDER already exists, continuing."

# --- Let only this repo impersonate the deployer SA ---------------------------
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
  --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${GITHUB_REPO}" >/dev/null

PROVIDER_RESOURCE="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"

cat <<EOF

============================================================
 Done. Add these as GitHub Actions *Variables* (not secrets):
   Settings > Secrets and variables > Actions > Variables tab

   GCP_WIF_PROVIDER = ${PROVIDER_RESOURCE}
   GCP_DEPLOY_SA    = ${SA_EMAIL}

 Or with the gh CLI:
   gh variable set GCP_WIF_PROVIDER --body "${PROVIDER_RESOURCE}"
   gh variable set GCP_DEPLOY_SA    --body "${SA_EMAIL}"
============================================================
EOF
