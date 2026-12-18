#!/usr/bin/env bash
# Google Cloud Shell, signed in as a customer administrator with Policy Troubleshooter access.
# Read-only. No token, policy body or secret payload is printed.
set -euo pipefail
project="${1:?Provide the customer project ID}"
slug="${2:?Provide the firm slug}"
zone="${3:-asia-south1-a}"
[[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ && "$project" != main-i59jif ]] || exit 2
[[ "$slug" =~ ^[a-z][a-z0-9-]{1,30}[a-z0-9]$ && "$slug" != *--* ]] || exit 2
[[ "$zone" =~ ^[a-z]+-[a-z]+[0-9]+-[a-z]$ ]] || exit 2
deployer="ns-deployer@$project.iam.gserviceaccount.com"
compute="//compute.googleapis.com/projects/$project"
failed=0
check() {
  local resource=$1 permission=$2 type=$3 result
  printf '%s on %s: ' "$permission" "$resource"
  if result="$(gcloud policy-intelligence troubleshoot-policy iam "$resource" \
      --project="$project" --principal-email="$deployer" --permission="$permission" \
      --resource-name="${resource#//compute.googleapis.com/}" --resource-service=compute.googleapis.com \
      --resource-type="compute.googleapis.com/$type" --format='value(access)')"; then
    printf '%s\n' "${result:-UNKNOWN}"
    [ "$result" = GRANTED ] || failed=1
  else
    echo 'Could not evaluate. Check Policy Troubleshooter API access and resource existence.'
    failed=1
  fi
}
check "$compute/global/networks/default" compute.networks.updatePolicy Network
for op in get create delete setLabels setMetadata setTags setServiceAccount getGuestAttributes; do
  check "$compute/zones/$zone/instances/ns-$slug" "compute.instances.$op" Instance
done
for op in get create delete use; do
  check "$compute/zones/$zone/disks/ns-$slug" "compute.disks.$op" Disk
done
for rule in web ssh-iap; do
  for op in get create update delete; do
    check "$compute/global/firewalls/$slug-$rule" "compute.firewalls.$op" Firewall
  done
done
for op in get use useExternalIp; do
  check "$compute/regions/${zone%-*}/subnetworks/default" "compute.subnetworks.$op" Subnetwork
done
echo 'A hypothetical resource check is advisory. Unknown results require administrator review.'
exit "$failed"
