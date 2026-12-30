// Inputs come from GcpOnboardingRequest. Keep this block self-contained for
// customer Cloud Shell, with no repository checkout or worker IAM privileges.
export function iapSetupCommand(project: string, zone: string, sub: string) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
      !/^[a-z]{2,}(?:-[a-z]+)+[0-9]-[a-z]$/.test(zone) ||
      !/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(sub)) {
    throw new Error('Invalid IAP target');
  }
  return `bash <<'NYAYASETU_IAP'
set -euo pipefail
project='${project}'
zone='${zone}'
vm='ns-${sub}'
member="serviceAccount:ns-deployer@$project.iam.gserviceaccount.com"
role='roles/iap.tunnelResourceAccessor'
expr='destination.port == 22'
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
id=$(gcloud compute instances describe "$vm" --project="$project" --zone="$zone" --format='value(id)')
[[ "$number" =~ ^[0-9]+$ && "$id" =~ ^[0-9]+$ ]] || exit 1
gcloud services enable iap.googleapis.com --project="$project"
url="https://iap.googleapis.com/v1/projects/$number/iap_tunnel/zones/$zone/instances/$id"
token=$(gcloud auth print-access-token)
post() {
  curl -fsS --header @<(echo "Authorization: Bearer $token") -H 'Content-Type: application/json' --data-binary @- "$url:$1"
}
read_policy() {
  post getIamPolicy <<< '{"options":{"requestedPolicyVersion":3}}'
}
granted() {
  jq -e --arg m "$member" --arg r "$role" --arg e "$expr" '
    any(.bindings[]?; .role == $r and (.members | index($m) != null)
      and .condition.expression == $e)' >/dev/null
}
policy=$(read_policy)
if ! granted <<< "$policy"; then
  change=$(jq -e --arg m "$member" --arg r "$role" --arg e "$expr" '
    if (.etag | type) != "string" or .etag == "" then error("Missing IAM etag")
    else .version = 3 | .bindings += [{
      role:$r, members:[$m],
      condition:{title:"NyayaSetu-SSH", expression:$e}
    }] | {policy:.} end' <<< "$policy")
  post setIamPolicy <<< "$change" >/dev/null
fi
read_policy | granted || { echo "IAP verification failed"; exit 1; }
echo "Verified IAP SSH grant for $member on $vm in $project/$zone"
NYAYASETU_IAP`;
}
