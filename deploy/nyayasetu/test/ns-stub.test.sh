#!/usr/bin/env bash
# ns with stub docker and aws commands (any machine): failures must stop it,
# secrets must not leak into firm containers, arguments must stay inside firms/.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

setup() {
  T="$(mktemp -d)"; export NS_HOME="$T/home"; mkdir -p "$NS_HOME/firms/acme" "$T/bin"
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

exit $fail
