#!/usr/bin/env bash
# The web app's production environment on Vercel (T-32). From the repository root, after `vercel
# link` to a project whose Root Directory is apps/web:
#   deploy/vercel-env.sh https://<services host>   # the makers are <host>/maker-a and <host>/maker-b
# (deploy/vm/deploy.sh prints that host). Values go from .env and .keys straight to Vercel, secrets
# marked sensitive; nothing is printed.
set -euo pipefail
cd "$(dirname "$0")/.."
services="${1:?usage: deploy/vercel-env.sh https://<services host>}"
set -a; source .env; set +a

put() {
  local out
  if out=$(printf '%s' "$2" | vercel env add "$1" production --force ${3:+--sensitive} 2>&1); then
    echo "  $1"
  else
    echo "  $1 FAILED: $(printf '%s' "$out" | tail -3)" >&2
    return 1
  fi
}
put NEXT_PUBLIC_SOLANA_CLUSTER devnet
# Browsers call this RPC: a public URL, never SOLANA_RPC_URL, which may carry a provider key.
put NEXT_PUBLIC_SOLANA_RPC_URL "${NEXT_PUBLIC_SOLANA_RPC_URL:-https://api.devnet.solana.com}"
# With a provider URL in SOLANA_RPC_URL, browsers read through the site's /api/rpc relay, which
# holds that URL server-side; the public devnet RPC throttles a busy browser within minutes.
if [ -n "${SOLANA_RPC_URL:-}" ] && [ "$SOLANA_RPC_URL" != "https://api.devnet.solana.com" ]; then
  put SOLANA_RPC_URL "$SOLANA_RPC_URL" sensitive
  put NEXT_PUBLIC_RPC_RELAY true
fi
put NEXT_PUBLIC_KISS_PROGRAM_ID "$KISS_PROGRAM_ID"
put NEXT_PUBLIC_USDC_MINT "$USDC_MINT"
put NEXT_PUBLIC_MAKER_URLS "${services%/}/maker-a,${services%/}/maker-b"
put MAINNET_RPC_URL "$MAINNET_RPC_URL"
put WEB_TRUST_PROXY true
put PYTH_API_KEY "$PYTH_API_KEY" sensitive
put FAUCET_KEYPAIR "$(cat .keys/faucet.json)" sensitive
put FAUCET_USDC 100
put FAUCET_SOL 0.02
# pnpm exactly as package.json pins it (11.24.0).
put ENABLE_EXPERIMENTAL_COREPACK 1
