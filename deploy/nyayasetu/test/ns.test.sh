#!/usr/bin/env bash
# Nyaya Setu provisioning checks.
#   bash deploy/nyayasetu/test/ns.test.sh           pure checks (any machine)
#   bash deploy/nyayasetu/test/ns.test.sh --docker <version>
#                                                   full drill on the server: provisions,
#                                                   re-attaches and destroys the scratch firm "nstest"
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

# shellcheck source=../lib.sh
export NS_HOME="$(mktemp -d)"; source "$HERE/lib.sh"

for s in Medha a www console x--y -x medhaslaw- 'a b' 'medhas_law' "$(printf 'a%.0s' {1..40})"; do
  if (validate_sub "$s" >/dev/null 2>&1); then bad "accepted bad subdomain '$s'"; else ok "refused '$s'"; fi
done
for s in medhaslaw demo nstest reddy-associates; do
  if (validate_sub "$s" >/dev/null 2>&1); then ok "accepted '$s'"; else bad "refused good subdomain '$s'"; fi
done
mkdir -p "$NS_HOME/firms/taken"
if (validate_sub taken >/dev/null 2>&1); then bad "accepted a subdomain already in use"; else ok "refused one already in use"; fi

sec="$(gen_secret)"; [ "${#sec}" -ge 48 ] && ok "secret is ${#sec} characters" || bad "short secret"

# Provisioner signatures (node, same algorithm as lib/os/console.ts).
if command -v node >/dev/null; then node "$HERE/provisioner/sign.check.mjs" >/dev/null && ok "provisioner signatures" || bad "provisioner signatures"; else ok "provisioner signatures (no node here: checked in the provisioner)"; fi

bash "$HERE/test/ns-stub.test.sh" && ok "ns with stub docker and aws" || bad "ns with stub docker and aws"

if [ "${1:-}" = "--docker" ]; then
  V="${2:?version}"
  export NS_HOME=/opt/nyayasetu
  NS=/opt/nyayasetu/src/deploy/nyayasetu/ns
  "$NS" provision nstest "$V" >/tmp/nstest.json && ok "provisioned nstest" || bad "provision nstest"
  code=$(curl -sk -o /dev/null -w '%{http_code}' --resolve nstest.nyayasetu.councilgpt.com:443:127.0.0.1 https://nstest.nyayasetu.councilgpt.com/api/version)
  [ "$code" = 200 ] && ok "nstest answers through Traefik" || bad "nstest answered $code"
  docker network disconnect ns-nstest-edge councilgpt-traefik-1 && "$NS" attach >/dev/null
  code=$(curl -sk -o /dev/null -w '%{http_code}' --resolve nstest.nyayasetu.councilgpt.com:443:127.0.0.1 https://nstest.nyayasetu.councilgpt.com/api/version)
  [ "$code" = 200 ] && ok "attach brings nstest back" || bad "after attach nstest answered $code"
  "$NS" destroy nstest >/dev/null
  left=$(docker ps -a --format '{{.Names}}' | grep -c '^ns-nstest' || true)
  nets=$(docker network ls --format '{{.Name}}' | grep -c '^ns-nstest' || true)
  vols=$(docker volume ls --format '{{.Name}}' | grep -c '^ns-nstest' || true)
  [ "$left$nets$vols" = 000 ] && ok "destroy left nothing" || bad "destroy left $left containers, $nets networks, $vols volumes"
fi
exit $fail
