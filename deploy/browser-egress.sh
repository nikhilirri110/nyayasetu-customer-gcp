#!/usr/bin/env bash
# Firewall for Lisa's browser (launch review: security H8). The browser's own
# address guard (browser/src/guard.ts) resolves names and refuses private
# addresses, but Chrome resolves again by itself, so a DNS-rebinding name can
# still slip through. This is the fence underneath: packets from the browser
# network to private, loopback, link-local (cloud metadata) or carrier-grade
# NAT addresses are dropped by the host, whatever name was used.
#
# Allowed on the browser network: replies, and connections TO the browser's
# port (the engine and Traefik reach it on 8795). Everything else that starts
# on that network and heads for a private range is dropped, so the browser
# cannot open the engine (8787), Traefik or the host.
#
#   sudo bash deploy/browser-egress.sh          # show the rules (changes nothing)
#   sudo bash deploy/browser-egress.sh --apply  # install them (idempotent)
#   sudo bash deploy/browser-egress.sh --remove
#
# US site only (where the browser runs). Rules live in Docker's DOCKER-USER
# chain, which Docker leaves alone; a reboot clears them, so add an @reboot
# root crontab line (docs/v5/OPS.md). Check afterwards that the engine is
# NOT reachable from the browser:
#   docker exec councilgpt-browser-1 node -e "fetch('http://engine:8787/healthz').then(()=>console.log('REACHABLE: rules not working'),()=>console.log('blocked'))"
set -euo pipefail
MODE="${1:-}"
NET="${BROWSER_NET:-councilgpt-browsernet}"
PORT="${BROWSER_PORT:-8795}"
TAG="councilgpt-browser-egress"
PRIVATE="10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8,169.254.0.0/16,100.64.0.0/10,0.0.0.0/8,224.0.0.0/4"

[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
SUBNET=$(docker network inspect "$NET" -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' | awk '{print $1}')
[ -n "$SUBNET" ] || { echo "network $NET not found (is the browser deployed?)" >&2; exit 1; }

RULES=(
  "-s $SUBNET -m conntrack --ctstate ESTABLISHED,RELATED -m comment --comment $TAG -j RETURN"
  "-s $SUBNET -d $SUBNET -p tcp --dport $PORT -m comment --comment $TAG -j RETURN"
  "-s $SUBNET -d $PRIVATE -m comment --comment $TAG -j DROP"
)

remove() {
  # Delete every rule carrying our comment (by line number, from the bottom).
  iptables -L DOCKER-USER --line-numbers -n | awk -v t="$TAG" '$0 ~ t {print $1}' | sort -rn | while read -r n; do iptables -D DOCKER-USER "$n"; done
}

case "$MODE" in
  --apply)
    remove
    # Insert in reverse so they end up in order at the top of the chain.
    for (( i=${#RULES[@]}-1; i>=0; i-- )); do iptables -I DOCKER-USER 1 ${RULES[$i]}; done
    echo "installed for $NET ($SUBNET):"; iptables -L DOCKER-USER -n | grep "$TAG"
    # Bridged container-to-container traffic is filtered only with br_netfilter on.
    if [ "$(sysctl -n net.bridge.bridge-nf-call-iptables 2>/dev/null || echo 0)" != 1 ]; then
      echo "WARNING: net.bridge.bridge-nf-call-iptables is not 1: traffic between containers skips these rules (modprobe br_netfilter; sysctl -w net.bridge.bridge-nf-call-iptables=1)"
    fi
    ;;
  --remove) remove; echo "removed" ;;
  *) echo "would install in DOCKER-USER for $NET ($SUBNET):"; for r in "${RULES[@]}"; do echo "  iptables -I DOCKER-USER $r"; done; echo "(add --apply)";;
esac
