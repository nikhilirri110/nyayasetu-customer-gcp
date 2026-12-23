#!/usr/bin/env bash
# Run once as the operator in Google Cloud Shell. Use a dedicated AI project.
set -euo pipefail
: "${AI_PROJECT:?Set AI_PROJECT to the operator project for Vertex AI}"
: "${WORKER_EMAIL:?Set WORKER_EMAIL to the console VM service account}"
[[ "$AI_PROJECT" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]
[[ "$WORKER_EMAIL" =~ ^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$ ]]
PROJECT_NUMBER=$(gcloud projects describe "$AI_PROJECT" --format='value(projectNumber)')
WORKER_PROJECT=${WORKER_EMAIL#*@}
WORKER_PROJECT=${WORKER_PROJECT%.iam.gserviceaccount.com}
SUBJECT=$(gcloud iam service-accounts describe "$WORKER_EMAIL" --project="$WORKER_PROJECT" --format='value(uniqueId)')
[[ "$SUBJECT" =~ ^[0-9]{15,25}$ ]]
POOL=ns-managed-aws
RESOURCE="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL"
SA="ns-aws-runtime@$AI_PROJECT.iam.gserviceaccount.com"

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com aiplatform.googleapis.com --project="$AI_PROJECT"

if ! gcloud iam workload-identity-pools describe "$POOL" --project="$AI_PROJECT" --location=global >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$POOL" --project="$AI_PROJECT" --location=global --display-name="NyayaSetu managed AWS"
fi
if ! gcloud iam service-accounts describe "$SA" --project="$AI_PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create ns-aws-runtime --project="$AI_PROJECT" --display-name="NyayaSetu Vertex runtime"
fi

ensure_role() {
  local id="$1" permissions="$2"
  if ! gcloud iam roles describe "$id" --project="$AI_PROJECT" >/dev/null 2>&1; then
    gcloud iam roles create "$id" --title="$id" --project="$AI_PROJECT" --stage=GA --permissions="$permissions"
  else
    local current
    current=$(gcloud iam roles describe "$id" --project="$AI_PROJECT" --format=json | python3 -c 'import json,sys; print(",".join(sorted(json.load(sys.stdin)["includedPermissions"])))')
    test "$current" = "$(tr ',' '\n' <<< "$permissions" | sort | paste -sd,)" || { echo "Review existing role $id before continuing"; exit 1; }
  fi
}

ensure_role nsVertexPredict 'aiplatform.endpoints.predict'
ensure_role nsFederationManager 'iam.workloadIdentityPools.get,iam.workloadIdentityPoolProviders.create,iam.workloadIdentityPoolProviders.get,iam.workloadIdentityPoolProviders.delete'

gcloud projects add-iam-policy-binding "$AI_PROJECT" --role="projects/$AI_PROJECT/roles/nsVertexPredict" \
  --member="serviceAccount:$SA" --condition=None --quiet >/dev/null
gcloud projects add-iam-policy-binding "$AI_PROJECT" --role="projects/$AI_PROJECT/roles/nsFederationManager" \
  --member="serviceAccount:$WORKER_EMAIL" \
  --condition="title=NyayaSetuDedicatedPool,expression=resource.name == '$RESOURCE' || resource.name.startsWith('$RESOURCE/providers/')" --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$AI_PROJECT" \
  --member="principalSet://iam.googleapis.com/$RESOURCE/attribute.runtime/nyayasetu" \
  --role=roles/iam.workloadIdentityUser --condition=None --quiet >/dev/null

printf '\nAdd these values to the console .env before rolling out the console and worker:\n'
printf 'TYPE3_AWS_AI_POOL=%s\nTYPE3_AWS_AI_EMAIL=%s\nTYPE3_AWS_GOOGLE_SUBJECT=%s\n' "$RESOURCE" "$SA" "$SUBJECT"
