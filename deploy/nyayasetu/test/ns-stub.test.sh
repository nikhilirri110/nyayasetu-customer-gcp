#!/usr/bin/env bash
# ns with stub docker and aws commands (any machine): failures must stop it,
# secrets must not leak into firm containers, arguments must stay inside firms/.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

# Ephemeral test key only. Never read a real host credential.
fixture="$(node -e '
const {privateKey}=require("node:crypto").generateKeyPairSync("rsa",{modulusLength:2048});
console.log(JSON.stringify({type:"service_account",client_email:"test@example.invalid",private_key:privateKey.export({type:"pkcs8",format:"pem"})}));
')" || exit 1

setup() {
  T="$(mktemp -d)"; export NS_HOME="$T/home"; mkdir -p "$NS_HOME/firms/acme" "$T/bin"
  mkdir "$NS_HOME/secrets"
  printf '%s' "$fixture" >"$NS_HOME/secrets/gcp.json"
  printf 'BACKUP_S3_BUCKET=bkt\nBACKUP_S3_REGION=ap-south-1\nBACKUP_S3_ACCESS_KEY=AKIA_BACKUP\nBACKUP_S3_SECRET=s3cret\n' >"$NS_HOME/base.env"
  printf 'SUB=acme\nNS_VERSION=v1\nNS_FIRM_ID=rec1\nPB_ADMIN_EMAIL=a@b\n' >"$NS_HOME/firms/acme/.env"
  printf 'v2\nv1\n' >"$NS_HOME/versions"
  export STUB_LOG="$T/log"; : >"$STUB_LOG"
  # docker: logs each call with the AWS key it can see; fails when $T/docker-fail names a word in the call.
  cat >"$T/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "docker $* AWS=${AWS_ACCESS_KEY_ID:-}" >>"$STUB_LOG"
if [ -f "$(dirname "$STUB_LOG")/docker-fail" ] && grep -qw -- "$(cat "$(dirname "$STUB_LOG")/docker-fail")" <<<"$*"; then exit 1; fi
case "$1 ${2:-}" in
  "inspect -f") echo healthy ;;
  "compose -p")
    if [ "${3:-}" = ns-truncated ]; then
      cp "$NS_HOME/firms/truncated/.env" "$NS_HOME/before"
      : >"$NS_HOME/firms/truncated/.env"
    fi ;;
  "exec -i") cat >/dev/null ;;
esac
exit 0
EOF
  cat >"$T/bin/aws" <<'EOF'
#!/usr/bin/env bash
echo "aws $* AWS=${AWS_ACCESS_KEY_ID:-}" >>"$STUB_LOG"
[ -f "$(dirname "$STUB_LOG")/aws-fail" ] && exit 1
[ "$2" = ls ] && echo "2026-11-08 10:00:00 10 x.zip"
exit 0
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$T/bin/curl"
  chmod +x "$T/bin/"*
  export PATH="$T/bin:$PATH"
}
NS="$HERE/ns"

setup
if "$NS" backup acme manual >/dev/null 2>&1; then :; fi
grep -q "AWS=AKIA_BACKUP" <(grep '^aws' "$STUB_LOG") && ok "backup gives aws the backup key" || bad "aws never got the backup key"
setup; touch "$T/aws-fail"
if "$NS" backup acme manual >/dev/null 2>&1; then bad "a failed upload counted as a backup"; else ok "a failed upload fails the backup"; fi
grep -q LAST_BACKUP "$NS_HOME/firms/acme/.env" && bad "LAST_BACKUP written after a failed backup" || ok "no LAST_BACKUP after a failed backup"
setup; echo create >"$T/docker-fail"
if "$NS" backup all nightly >/dev/null 2>&1; then bad "backup all hid a failed firm"; else ok "backup all reports a failed firm"; fi

setup; touch "$T/aws-fail"
if "$NS" upgrade acme v2 >/dev/null 2>&1; then bad "upgraded without a backup"; else ok "no upgrade without a backup"; fi
grep -q '^NS_VERSION=v1$' "$NS_HOME/firms/acme/.env" && ok "version unchanged when the backup failed" || bad "version changed although the backup failed"

setup
"$NS" upgrade acme v2 >/dev/null 2>&1 || true
leak=$(grep '^docker compose' "$STUB_LOG" | grep -c 'AWS=AKIA_BACKUP' || true)
[ "$leak" = 0 ] && ok "the backup key never reaches docker compose" || bad "docker compose saw the backup key ($leak calls)"
grep -q '^PREVIOUS_VERSION=v1$' "$NS_HOME/firms/acme/.env" && ok "upgrade remembers the previous version" || bad "previous version not recorded"

setup
if "$NS" upgrade acme v1 >/dev/null 2>&1; then bad "upgraded to the version already running"; else ok "refuses an upgrade to the running version"; fi

for a in ../src ../firms/acme . / acme/../../x 'a b'; do
  setup
  for c in destroy backup restore suspend resume rollback upgrade; do
    if "$NS" "$c" "$a" x >/dev/null 2>&1; then bad "$c accepted '$a'"; fi
  done
  [ -d "$NS_HOME/firms/acme" ] || bad "'$a' removed a firm"
done
ok "every command refuses a firm name that is not a plain subdomain"

setup
if "$NS" destroy acme --only-if other >/dev/null 2>&1; then bad "destroy --only-if removed a firm it did not provision"; else ok "destroy --only-if refuses another record's firm"; fi
[ -d "$NS_HOME/firms/acme" ] && ok "that firm is still there" || bad "that firm was removed"
setup
"$NS" destroy acme --only-if rec1 >/dev/null 2>&1 && [ ! -d "$NS_HOME/firms/acme" ] && ok "destroy --only-if removes its own record's firm" || bad "destroy --only-if refused its own firm"

# Console form provisions a new shared firm with a PocketBase record ID.
setup
printf '#!/bin/sh\necho 200\n' >"$T/bin/curl"
printf '#!/bin/sh\necho header\necho disk 0 0 99999999\n' >"$T/bin/df"
chmod +x "$T/bin/df"
rec=abcdefghijklmno
f="$NS_HOME/firms/demo/.env"
key="$NS_HOME/secrets/gcp.json"
for kind in missing directory empty malformed invalid_key; do
  rm -f "$key"
  case "$kind" in
    directory) mkdir "$key" ;;
    empty) : >"$key" ;;
    malformed) echo 'PRIVATE_TEST_MARKER' >"$key" ;;
    invalid_key) echo '{"type":"service_account","client_email":"test@example.invalid","private_key":"BEGIN PRIVATE KEY PRIVATE_TEST_MARKER"}' >"$key" ;;
  esac
  if "$NS" provision demo v2 "$rec" >"$T/out" 2>"$T/err" ||
     [ -e "$NS_HOME/firms/demo" ] || [ -s "$STUB_LOG" ] ||
     grep -q PRIVATE_TEST_MARKER "$T/out" "$T/err"; then
    bad "unsafe handling of $kind Google key"
  else ok "rejects $kind Google key before provisioning"; fi
  if [ "$kind" = directory ]; then rmdir "$key"; fi
done
for marker in .gcp-adc .aws-wif .aws-customer; do
  touch "$NS_HOME/$marker"
  "$NS" check-google >/dev/null 2>&1 && ok "skips shared key for $marker" || bad "$marker requires shared key"
  rm "$NS_HOME/$marker"
done
printf '%s' "$fixture" >"$key"
if "$NS" provision demo v2 "$rec" >"$T/out" 2>"$T/err" &&
   [ "$(stat -c %a "$f")" = 600 ] && grep -qx "NS_FIRM_ID=$rec" "$f" &&
   grep -qx 'NS_VERSION=v2' "$f" && grep -q '^NS_CONSOLE_KEY=.' "$f" &&
   ! grep -q 'BACKUP_S3' "$f"; then ok 'form writes private firm env'; else bad 'form provisioning'; fi
if "$NS" provision truncated v2 "$rec" >"$T/out" 2>"$T/err" &&
   cmp -s "$NS_HOME/before" "$NS_HOME/firms/truncated/.env"; then ok 'restores exact env after startup truncation'; else bad 'lost env at startup'; fi
cp "$f" "$T/original"
if "$NS" provision demo v2 "$rec" >/dev/null 2>&1 || ! cmp -s "$f" "$T/original"; then bad 'duplicate provision overwrote credentials'; else ok 'preserves existing credentials'; fi
if command -v node >/dev/null; then
  cat >"$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
[ "$*" = "inspect --type container ns-demo-app" ] || exit 1
node -e '
const lines = require("fs").readFileSync(process.argv[1], "utf8").trim().split("\n");
const env = lines.map(l => l.replace(/^PB_ADMIN_/, "OS_PB_ADMIN_").replace(/^NS_VERSION=/, "GIT_COMMIT=").replace(/^DOMAIN=/, "APP_URL=https://")).filter(l => !/^NS_(HOME|FIRM_ID)=/.test(l));
env.push("NS_ROLE=instance", "UNRELATED=private");
console.log(JSON.stringify([{State:{Running:true},Config:{Labels:{"com.docker.compose.project":"ns-demo","com.docker.compose.service":"app"},Env:env}}]));
' "$(dirname "$STUB_LOG")/original"
STUB
  if "$NS" recover-env demo "$rec" >/dev/null 2>&1; then bad 'recovery overwrote valid file'; else ok 'recovery refuses populated file'; fi
  : >"$f"
  if "$NS" recover-env demo "$rec" >"$T/out" 2>&1 && cmp -s "$f" "$T/original" &&
     [ "$(stat -c %a "$f")" = 600 ] && ! grep -q 'KEY=' "$T/out"; then ok 'recovers original keys and version only'; else bad 'recover empty env'; fi
  : >"$f"; sed -i '/^ENGINE_KEY=/d' "$T/original"
  if "$NS" recover-env demo "$rec" >/dev/null 2>&1 || [ -s "$f" ]; then bad 'partial credentials published'; else ok 'incomplete recovery rejected'; fi
fi
setup
rm "$NS_HOME/secrets/gcp.json"
mkdir "$NS_HOME/console"
runtime=voice-runtime@test-project.iam.gserviceaccount.com
echo "$runtime" >"$NS_HOME/.shared-gcp-adc"
printf '#!/bin/sh\ncase "$*" in *metadata*|*computeMetadata*) echo "$TEST_IDENTITY";; *) echo 200;; esac\n' >"$T/bin/curl"
printf '#!/bin/sh\necho header\necho disk 0 0 99999999\n' >"$T/bin/df"
chmod +x "$T/bin/df"
export TEST_IDENTITY=wrong@test-project.iam.gserviceaccount.com
if "$NS" provision demo v2 "$rec" >/dev/null 2>&1 || [ -d "$NS_HOME/firms/demo" ]; then bad 'wrong ADC identity allowed'; else ok 'ADC mismatch fails before provisioning'; fi
export TEST_IDENTITY="$runtime"
echo "TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL=$runtime" >"$NS_HOME/console/.env"
if "$NS" check-google >/dev/null 2>&1; then bad 'worker ADC allowed'; else ok 'rejects configured worker'; fi
echo "TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL=worker@test-project.iam.gserviceaccount.com" >"$NS_HOME/console/.env"
if "$NS" provision demo v2 "$rec" >/dev/null 2>&1 && grep -q 'firm.type3.compose.yml' "$STUB_LOG" && [ ! -e "$NS_HOME/secrets/gcp.json" ]; then ok 'shared ADC provisions without key file'; else bad 'shared ADC provisioning'; fi
if "$NS" refresh-google demo >/dev/null 2>&1 && grep -q 'firm.type3.compose.yml.*--force-recreate engine voice app' "$STUB_LOG"; then ok 'refresh only Google consumers'; else bad 'refresh ADC'; fi
touch "$NS_HOME/.aws-wif"
: >"$STUB_LOG"
if "$NS" resume demo >/dev/null 2>&1 && grep -q firm.aws-wif "$STUB_LOG" && ! grep -q firm.type3 "$STUB_LOG"; then ok 'AWS overlay takes priority'; else bad 'AWS priority'; fi
exit $fail
