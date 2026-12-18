#!/usr/bin/env bash
# Prepare a customer's own Google Cloud project for a Nyaya Setu Type 3 VM.
#
# Run this once, in the customer's project, signed in as someone who can grant
# IAM there (Project Owner, or a role with resourcemanager.projects.setIamPolicy
# plus iam.roles.create). It creates one service account, one impersonation
# grant for the worker and six project-wide roles, including project IAM writes.
# Use only in an approved dedicated project. --update-roles never writes bindings.
#   ./setup-customer-project.sh --project medha-law-prod
#   ./setup-customer-project.sh --project medha-law-prod --zone asia-south1-b --dry-run
#
# Idempotent: running it again changes nothing that already matches.
set -euo pipefail

PROJECT=''
REGION='asia-south1'
ZONE=''
DEPLOYER_ID='ns-deployer'
WORKER='ns-type3-worker@main-i59jif.iam.gserviceaccount.com'
DRY_RUN=0
UPDATE_ROLES=0
ASSUME_YES=0

usage() {
  cat <<'USAGE'
Usage: setup-customer-project.sh --project PROJECT [options]

  --project ID        the customer's GCP project ID (required)
  --region REGION     region to authorise (default asia-south1)
  --zone ZONE         zone to authorise (default <region>-a)
  --deployer ID       service account ID to create (default ns-deployer)
  --worker EMAIL      Nyaya Setu worker identity to grant impersonation to
  --update-roles      add missing permissions only, leave bindings and other resources alone
  --dry-run           print every change, make none
  --yes               do not ask for confirmation
  -h, --help          this text

Placement is checked by the application. Fresh IAM grants are project-wide.
The console must be told the same region and zone.
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="${2:-}"; shift 2 ;;
    --region) REGION="${2:-}"; shift 2 ;;
    --zone) ZONE="${2:-}"; shift 2 ;;
    --deployer) DEPLOYER_ID="${2:-}"; shift 2 ;;
    --worker) WORKER="${2:-}"; shift 2 ;;
    --update-roles) UPDATE_ROLES=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

run() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '  would run: gcloud %s\n' "$*"
    return 0
  fi
  gcloud "$@"
}

[ -n "$PROJECT" ] || { usage >&2; die '--project is required'; }
case "$PROJECT" in
  your-project-id|your-customer-project-id|customer-project-id|project-id) die "use the real customer project ID" ;;
  main-i59jif) die "that is the Nyaya Setu project; customer-owned deployments must use the customer's own project" ;;
esac
printf '%s' "$PROJECT" | grep -Eq '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' \
  || die "not a GCP project ID: '$PROJECT'"
printf '%s' "$REGION" | grep -Eq '^[a-z]{2,}(-[a-z]+)+[0-9]$' || die "not a GCP region: '$REGION'"
[ -n "$ZONE" ] || ZONE="$REGION-a"
printf '%s' "$ZONE" | grep -Eq '^[a-z]{2,}(-[a-z]+)+[0-9]-[a-z]$' || die "not a GCP zone: '$ZONE'"
case "$ZONE" in "$REGION"-*) ;; *) die "zone $ZONE is not in region $REGION" ;; esac
printf '%s' "$DEPLOYER_ID" | grep -Eq '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' || die "not a service account ID: '$DEPLOYER_ID'"
printf '%s' "$WORKER" | grep -Eq '^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$' \
  || die "not a service account email: '$WORKER'"

DEPLOYER_EMAIL="$DEPLOYER_ID@$PROJECT.iam.gserviceaccount.com"
WORKER_MEMBER="serviceAccount:$WORKER"
DEPLOYER_MEMBER="serviceAccount:$DEPLOYER_EMAIL"
# The verifier reads this line from the service account description and refuses a
# deployment in any other region or zone.
DESCRIPTION="Nyaya Setu deployment identity (authorised region $REGION, zone $ZONE)"

command -v gcloud >/dev/null 2>&1 || die 'gcloud is not installed'
ACTIVE_ACCOUNT="$(gcloud config get-value account 2>/dev/null | tr -d '\r')"
[ -n "$ACTIVE_ACCOUNT" ] && [ "$ACTIVE_ACCOUNT" != '(unset)' ] || die 'gcloud is not signed in; run: gcloud auth login'

say "Project:        $PROJECT"
say "Region / zone:  $REGION / $ZONE"
say "Deployment SA:  $DEPLOYER_EMAIL"
say "Nyaya Setu SA:  $WORKER"
say "Signed in as:   $ACTIVE_ACCOUNT"
[ "$DRY_RUN" -eq 1 ] && say 'DRY RUN: no changes will be made.'

STATE="$(gcloud projects describe "$PROJECT" --format='value(lifecycleState)' 2>/dev/null || true)"
[ "$STATE" = 'ACTIVE' ] || die "project $PROJECT is not readable and ACTIVE (got '${STATE:-nothing}'); check the ID and your access"

BILLING="$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)' 2>/dev/null || echo unknown)"
if [ "$BILLING" != 'True' ] && [ "$BILLING" != 'true' ]; then
  say ''
  say "WARNING: billing looks ${BILLING:-unknown} on $PROJECT. The VM cannot start without a billing account."
fi

if [ "$ASSUME_YES" -ne 1 ] && [ "$DRY_RUN" -ne 1 ]; then
  printf '\nType the project ID to continue: '
  read -r CONFIRM
  [ "$CONFIRM" = "$PROJECT" ] || die 'aborted'
fi

# Custom roles, mirroring scripts/bootstrap-type3.ps1 but scoped to this project
# with project-wide access. Storage is absent on purpose: Terraform state stays in the Nyaya
# Setu bucket and is read with the worker's own identity, so the customer's
# project gets no storage role at all.
role_permissions() {
  case "$1" in
    nsCustomerServices)
      echo 'serviceusage.services.get,serviceusage.services.enable,serviceusage.services.list,resourcemanager.projects.get' ;;
    nsCustomerSecrets)
      echo 'secretmanager.secrets.create,secretmanager.secrets.get,secretmanager.secrets.delete,secretmanager.secrets.getIamPolicy,secretmanager.secrets.setIamPolicy' ;;
    nsCustomerServiceAccounts)
      echo 'iam.serviceAccounts.create,iam.serviceAccounts.get,iam.serviceAccounts.delete,iam.serviceAccounts.actAs' ;;
    nsCustomerCompute)
      echo 'compute.instances.create,compute.instances.get,compute.instances.getGuestAttributes,compute.instances.delete,compute.instances.setLabels,compute.networks.updatePolicy,compute.instances.setMetadata,compute.instances.setServiceAccount,compute.instances.setTags,compute.disks.create,compute.disks.get,compute.disks.delete,compute.disks.use,compute.firewalls.create,compute.firewalls.get,compute.firewalls.update,compute.firewalls.delete,compute.networks.get,compute.networks.use,compute.networks.useExternalIp,compute.subnetworks.get,compute.subnetworks.use,compute.subnetworks.useExternalIp' ;;
    nsCustomerComputeLookup)
      echo 'compute.projects.get,compute.firewalls.list,compute.zones.get,compute.machineTypes.get,compute.images.get,compute.zoneOperations.get,compute.globalOperations.get' ;;
    nsCustomerIamBindings)
      echo 'resourcemanager.projects.getIamPolicy,resourcemanager.projects.setIamPolicy' ;;
    *) return 1 ;;
  esac
}

role_title() {
  case "$1" in
    nsCustomerServices) echo 'Nyaya Setu customer deployment: service usage' ;;
    nsCustomerSecrets) echo 'Nyaya Setu customer deployment: firm secret lifecycle' ;;
    nsCustomerServiceAccounts) echo 'Nyaya Setu customer deployment: firm VM service accounts' ;;
    nsCustomerCompute) echo 'Nyaya Setu customer deployment: firm compute' ;;
    nsCustomerComputeLookup) echo 'Nyaya Setu customer deployment: compute lookups' ;;
    nsCustomerIamBindings) echo 'Nyaya Setu customer deployment: firm VM Vertex AI role' ;;
  esac
}

step 'Review role permissions and current bindings'
ROLES=(nsCustomerServices nsCustomerSecrets nsCustomerServiceAccounts nsCustomerCompute nsCustomerComputeLookup nsCustomerIamBindings)
declare -A MISSING ABSENT BOUND
ERRFILE="$(mktemp)"
trap 'rm -f -- "$ERRFILE"' EXIT
DRIFT=0
if [ "$UPDATE_ROLES" = 0 ]; then
  run services enable iam.googleapis.com cloudresourcemanager.googleapis.com --project="$PROJECT" --quiet
fi
POLICY="$(gcloud projects get-iam-policy "$PROJECT" --format=json)" || die 'Cannot inspect customer project bindings'
for ROLE in "${ROLES[@]}"; do
  SCOPE="$(python3 -c '
import json,sys
matches=[b for b in json.load(sys.stdin).get("bindings",[]) if b["role"]==sys.argv[1] and sys.argv[2] in b.get("members",[])]
print(" | ".join(b.get("condition",{}).get("expression","project-wide") for b in matches) or "unbound")
' "projects/$PROJECT/roles/$ROLE" "$DEPLOYER_MEMBER" <<<"$POLICY")"
  say "$ROLE binding scope: $SCOPE"
  if [ "$ROLE" = nsCustomerCompute ] && [ "$SCOPE" != project-wide ] && [ "$SCOPE" != unbound ]; then
    say "Conditional compute grant detected. Verify effective access on the default VPC, subnet, firewalls, disks and ns- VM before retrying."
  fi
  if [ "$SCOPE" != unbound ]; then BOUND[$ROLE]=1; fi
  if INFO="$(gcloud iam roles describe "$ROLE" --project="$PROJECT" --format=json --quiet 2>"$ERRFILE")"; then
    GAP="$(python3 -c '
import json,sys
role=json.load(sys.stdin)
if role.get("deleted") or role.get("stage")=="DISABLED": sys.exit("Disabled or deleted role")
print(",".join(sorted(set(sys.argv[1].split(","))-set(role.get("includedPermissions",[])))))
' "$(role_permissions "$ROLE")" <<<"$INFO")" || die "Cannot inspect $ROLE"
    if [ -n "$GAP" ]; then
      MISSING[$ROLE]="$GAP"
      DRIFT=1
      say "$ROLE missing permissions: $GAP"
      say "Proposed: gcloud iam roles update $ROLE --project=$PROJECT --add-permissions=$GAP"
    fi
  elif grep -Eq 'NOT_FOUND|does not exist' "$ERRFILE"; then
    ABSENT[$ROLE]=1
    say "$ROLE absent"
    [ "$UPDATE_ROLES" = 0 ] || die "Use normal setup to create missing roles"
  else
    die "Unable to inspect $ROLE (check iam.roles.get and API access)"
  fi
done
if [ "$UPDATE_ROLES" = 1 ]; then
  say "Review scopes. Permission additions affect every principal bound to these roles. Unbound roles grant no access."
  if [ "$DRY_RUN" = 0 ] && [ "$ASSUME_YES" = 0 ] && [ "$DRIFT" = 1 ]; then
    read -r -p 'Type UPDATE to apply just the missing permissions: ' ACCEPT
    [ "$ACCEPT" = UPDATE ] || die 'aborted'
  fi
  for ROLE in "${ROLES[@]}"; do
    [ -n "${MISSING[$ROLE]:-}" ] || continue
    run iam roles update "$ROLE" --project="$PROJECT" --add-permissions="${MISSING[$ROLE]}" --quiet
  done
  say 'Role review complete. Existing IAM bindings were preserved.'
  exit 0
fi
[ "$DRIFT" = 0 ] || die 'Review --update-roles --dry-run before using --update-roles'
step '1. Enable the APIs the deployment uses'
APIS='compute.googleapis.com secretmanager.googleapis.com iam.googleapis.com iamcredentials.googleapis.com serviceusage.googleapis.com cloudresourcemanager.googleapis.com'
run services enable $APIS --project="$PROJECT" --quiet

step '2. Create the deployment service account'
if gcloud iam service-accounts describe "$DEPLOYER_EMAIL" --project="$PROJECT" >/dev/null 2>&1; then
  say "  $DEPLOYER_EMAIL already exists"
  EXISTING="$(gcloud iam service-accounts describe "$DEPLOYER_EMAIL" --project="$PROJECT" --format='value(description)')"
  [ "$EXISTING" = "$DESCRIPTION" ] || die "Review existing deployer description and placement."
else
  run iam service-accounts create "$DEPLOYER_ID" \
    --project="$PROJECT" \
    --display-name='Nyaya Setu deployment' \
    --description="$DESCRIPTION" \
    --quiet
fi


step '3. Create missing custom roles'
for ROLE in "${ROLES[@]}"; do
  [ "${ABSENT[$ROLE]:-0}" = 1 ] || continue
  run iam roles create "$ROLE" --project="$PROJECT" --title="$(role_title "$ROLE")" \
    --description='Nyaya Setu dedicated project deployment' --permissions="$(role_permissions "$ROLE")" --stage=GA --quiet
done

binding() { # role condition title
  local role="$1" cond="$2" title="$3"
  if [ "${BOUND[$role]:-0}" = 1 ]; then
    say "Preserving existing $role binding"
    return
  fi
  if [ -n "$cond" ]; then
    run projects add-iam-policy-binding "$PROJECT" \
      --member="$DEPLOYER_MEMBER" \
      --role="projects/$PROJECT/roles/$role" \
      --condition="expression=$cond,title=$title" \
      --quiet
  else
    run projects add-iam-policy-binding "$PROJECT" \
      --member="$DEPLOYER_MEMBER" \
      --role="projects/$PROJECT/roles/$role" \
      --condition=None --quiet
  fi
}

step '4. Grant project-scoped custom roles (dedicated customer project only)'
say 'WARNING: deployment identity can change project IAM and manage compute, secrets and service accounts in this project.'
binding nsCustomerServices '' 'Nyaya Setu services'
binding nsCustomerSecrets '' 'Nyaya Setu firm base.env secrets only'
binding nsCustomerServiceAccounts '' 'Nyaya Setu firm VM service accounts only'
binding nsCustomerCompute '' 'Nyaya Setu firm compute in the authorised zone only'
binding nsCustomerComputeLookup '' 'Nyaya Setu compute lookups in the authorised zone only'
# Needed to give each firm's own VM identity roles/aiplatform.user. The
# dedicated project boundary is important because this grants project IAM
# authority: a compromised deployment identity could grant itself broader
# roles. Read the trust note in docs/TYPE3-CUSTOMER-OWNED-GCP.md before you
# accept it, and remove this one binding if you would rather grant the VM role
# yourself after each deployment.
binding nsCustomerIamBindings '' 'Nyaya Setu firm VM Vertex AI role in this project'

step '5. Let the Nyaya Setu worker impersonate this one account'
GRANTED=0
if [ -n "${EXISTING:-}" ]; then
  GRANTED="$(gcloud iam service-accounts get-iam-policy "$DEPLOYER_EMAIL" --project="$PROJECT" --format=json |
    python3 -c 'import json,sys
print(int(any(b.get("role")=="roles/iam.serviceAccountTokenCreator" and sys.argv[1] in b.get("members",[]) for b in json.load(sys.stdin).get("bindings",[]))))' "$WORKER_MEMBER")"
fi
if [ "$GRANTED" = 1 ]; then
  say 'Preserving the existing impersonation binding and its conditions.'
else
run iam service-accounts add-iam-policy-binding "$DEPLOYER_EMAIL" \
  --project="$PROJECT" \
  --member="$WORKER_MEMBER" \
  --role='roles/iam.serviceAccountTokenCreator' \
  --condition=None --quiet

fi

step 'Done'
say ''
say 'Paste these into the Nyaya Setu console, on the customer-owned GCP form:'
say ''
say "  Project ID:        $PROJECT"
say "  Service account:   $DEPLOYER_EMAIL"
say "  Region:            $REGION"
say "  Zone:              $ZONE"
say ''
say 'Then press "Verify GCP access". IAM changes can take a minute or two to apply.'
say 'No key file was created. Nyaya Setu mints short-lived tokens for the account above, and nothing else.'
