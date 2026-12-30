#!/usr/bin/env bash
# Run from the corrected checkout. No Terraform apply, cloud secret writes or VM replacements.
set -euo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")"
source ./lib.sh
export NS_HOME
[[ $EUID == 0 && $NS_DIR == "$NS_HOME/src/deploy/nyayasetu" ]] || die "Run as root in the installed checkout"
unset NS_MAIL_ROOT NS_MAIL_KEY NS_MAIL_FIRM NS_MAIL_URL NS_MAIL_PB_IMAGE
case ${1:-} in
  console)
    file="$NS_HOME/console/.env"
    pb=ns-console-pb
    project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' ns-console-terraform-worker)
    [[ -n $project && $project != '<no value>' ]] || die "Cannot identify worker project"
    worker=(docker compose -p "$project" --env-file "$file" -f terraform-worker/compose.yml)
    compose=(docker compose -p ns-console -f console.compose.yml --env-file "$NS_HOME/base.env" --env-file "$file")
    ;;
  firm)
    sub=${2:?supply the existing AWS firm subdomain}
    [[ $sub =~ ^[a-z][a-z0-9-]{1,30}[a-z0-9]$ && -f $NS_HOME/.aws-wif ]] || die "Expected a dedicated AWS VM"
    file=$(firm_env "$sub")
    pb="ns-$sub-pb"
    compose=(docker compose -p "ns-$sub" -f firm.compose.yml -f firm.aws-wif.compose.yml --env-file "$NS_HOME/base.env" --env-file "$file")
    # Only accept the narrow, VM-bound payload emitted by export-mail.mjs.
    mapfile -t lines
    [[ ${#lines[@]} == 4 && ${lines[0]} == "DOMAIN=$(env_get "$file" DOMAIN)" &&
        ${lines[1]} =~ ^NS_MAIL_URL=https://[a-z0-9.-]+/api/ns-aws-mail$ &&
        ${lines[2]} =~ ^NS_MAIL_FIRM=[a-z0-9]{15}$ && ${lines[3]} =~ ^NS_MAIL_KEY=[0-9a-f]{64}$ ]] || die "Wrong firm or invalid transfer"
    ;;
  *) die "Usage: mail-rollout.sh console | firm SUB < private-transfer" ;;
esac
[[ -s $file && -s $NS_HOME/base.env ]] || die "Missing installed environment"
[[ $(docker inspect -f '{{.State.Health.Status}}' "$pb") == healthy ]] || die "Existing PocketBase is not healthy"
[[ $(docker exec "$pb" /pb/pocketbase --version) == *0.40.4* ]] || die "Check installed PocketBase compatibility"
stamp=$(date -u +%Y%m%d%H%M%S)
backup="$file.pre-mail-$stamp"
install -m 600 "$file" "$backup"
echo "Protected environment backup at $backup"
tag="nyayasetu-pocketbase:mail-$stamp"
base="nyayasetu-pocketbase:before-mail-$stamp"
docker tag "$(docker inspect -f '{{.Image}}' "$pb")" "$base"
docker build -t "$tag" -f - "$NS_SRC/infra/v5/pocketbase/pb_hooks" <<BUILD
FROM $base
COPY aws_mail.js aws_mail.pb.js mail.pb.js os_mail.pb.js /pb/pb_hooks/
BUILD
tmp=$(mktemp "$file.mail.XXXXXX")
trap 'rm -f "$tmp"' EXIT
# Only managed names are replaced. Never evaluate or print the environment.
grep -vE '^(NS_MAIL_PB_IMAGE|NS_MAIL_URL|NS_MAIL_FIRM|NS_MAIL_KEY)=' "$file" > "$tmp"
printf '\nNS_MAIL_PB_IMAGE=%s\n' "$tag" >> "$tmp"
if [[ $1 == console ]]; then
  if ! grep -q '^NS_MAIL_ROOT=' "$file"; then
    printf 'NS_MAIL_ROOT=%s\n' "$(openssl rand -hex 32)" >> "$tmp"
  fi
  bash terraform-worker/check-config.sh "$tmp" --aws "$NS_HOME/base.env"
  docker tag "$(docker inspect -f '{{.Image}}' ns-console-terraform-worker)" "nyayasetu-terraform-worker:before-mail-$stamp"
  "${worker[@]}" build terraform-worker
else
  printf '%s\n' "${lines[@]:1}" >> "$tmp"
fi
chown --reference="$file" "$tmp"
mv "$tmp" "$file"
"${compose[@]}" up -d --no-deps --wait --wait-timeout 360 pocketbase
if [[ $1 == console ]]; then
  "${worker[@]}" up -d --no-deps --wait --wait-timeout 180 terraform-worker
  docker exec ns-console-terraform-worker node --input-type=module -e '
    import {mailSettings} from "./aws-mail.mjs";
    mailSettings("a".repeat(15));
    const r = await fetch("https://"+process.env.NS_MAIL_DOMAIN+"/api/ns-aws-mail",{
      method:"POST",headers:{"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(15000)});
    if (r.status !== 400) throw Error("Check mail router HTTP "+r.status);
  '
fi
echo "Mail components healthy. Test one consenting inbox separately."
