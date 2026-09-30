#!/usr/bin/env bash
# Deploys makers A and B and the keeper to a VM with Docker and a system Caddy (ADR 0016).
# From the repository root:
#   SSH_KEY=~/.ssh/<key> deploy/vm/deploy.sh ubuntu@<ip> [hostname]
# The hostname defaults to <ip with dashes>.sslip.io, which resolves to the VM with no DNS setup;
# Caddy gets its certificate. It ships only committed files (git archive), then each service's
# settings and key, piped over SSH into mode-600 env files; nothing secret is printed.
set -euo pipefail
cd "$(dirname "$0")/../.."
target="${1:?usage: deploy/vm/deploy.sh user@host [hostname]}"
ip="${target#*@}"
host="${2:-${ip//./-}.sslip.io}"
remote() { ssh ${SSH_KEY:+-i "$SSH_KEY"} -o BatchMode=yes "$target" "$@"; }
set -a; source .env; set +a

echo "▸ code (the committed tree at $(git rev-parse --short HEAD))"
remote 'mkdir -p ~/kiss'
git archive --format=tar HEAD | remote 'tar -x -C ~/kiss'

echo "▸ settings and keys"
shared="KISS_PROGRAM_ID=$KISS_PROGRAM_ID
USDC_MINT=$USDC_MINT
SOLANA_RPC_URL=$SOLANA_RPC_URL
MAINNET_RPC_URL=$MAINNET_RPC_URL
PYTH_API_KEY=$PYTH_API_KEY
PYTH_HERMES_URL=$PYTH_HERMES_URL"
maker="MAKER_TRUST_PROXY=true
MAKER_ALLOWED_ORIGINS=*
MAKER_MIN_DISTANCE_BPS=${MAKER_MIN_DISTANCE_BPS:-5}
MAKER_MAX_PAYOUT_USDC=${MAKER_MAX_PAYOUT_USDC:-1000}"
put() { remote "umask 077; cat > ~/kiss/deploy/vm/$1.env"; }
printf '%s\n%s\nMAKER_KEYPAIR=%s\n' "$shared" "$maker" "$(cat .keys/maker-a.json)" | put maker-a
printf '%s\n%s\nMAKER_KEYPAIR=%s\n' "$shared" "$maker" "$(cat .keys/maker-b.json)" | put maker-b
printf '%s\nKEEPER_KEYPAIR=%s\n' "$shared" "$(cat .keys/keeper.json)" | put keeper

echo "▸ build and start (docker compose)"
remote 'cd ~/kiss && sudo docker compose -f deploy/vm/compose.yml up -d --build 2>&1 | tail -5'

echo "▸ Caddy: https://$host"
block="
# Kiss makers and keeper (deploy/vm/deploy.sh)
$host {
	handle_path /maker-a/* {
		reverse_proxy 127.0.0.1:18787
	}
	handle_path /maker-b/* {
		reverse_proxy 127.0.0.1:18788
	}
	handle_path /keeper/* {
		reverse_proxy 127.0.0.1:18790
	}
	respond 404
}"
remote "set -e
if sudo grep -q '^$host {' /etc/caddy/Caddyfile; then echo '  site block already present'; exit 0; fi
backup=/etc/caddy/Caddyfile.bak-kiss-\$(date +%Y%m%d%H%M%S)
sudo cp /etc/caddy/Caddyfile \"\$backup\"
printf '%s\n' '$block' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
if sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  sudo systemctl reload caddy && echo '  added and reloaded; backup at '\$backup
else
  sudo cp \"\$backup\" /etc/caddy/Caddyfile && echo '  the new config did not validate: restored, nothing reloaded' && exit 1
fi"

echo "▸ health, from outside"
for svc in maker-a maker-b keeper; do
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' "https://$host/$svc/health" || true)
    [ "$code" = 200 ] && break
    sleep 2
  done
  echo "  https://$host/$svc/health → $code"
done
echo "Makers for the web app: https://$host/maker-a,https://$host/maker-b"
