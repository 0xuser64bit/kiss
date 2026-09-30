#!/usr/bin/env bash
# Hosts makers A and B and the keeper on Fly.io (T-32). From the repository root, once logged in
# (`fly auth login`):
#   deploy/fly/deploy.sh [prefix]     # apps <prefix>-maker-a, <prefix>-maker-b, <prefix>-keeper
# Fly app names are global: if "kiss" is taken, pass another prefix. Keys and the Pyth key go from
# .keys/ and .env straight into Fly secrets; nothing is printed or built into the image.
set -euo pipefail
cd "$(dirname "$0")/../.."
prefix="${1:-kiss}"
set -a; source .env; set +a

for svc in maker-a maker-b keeper; do
  app="$prefix-$svc"
  if ! fly status -a "$app" >/dev/null 2>&1; then
    fly apps create "$app" || { echo "Couldn't create $app (name taken?): try deploy/fly/deploy.sh <another prefix>"; exit 1; }
  fi
  if [ "$svc" = keeper ]; then
    fly secrets set -a "$app" --stage KEEPER_KEYPAIR="$(cat .keys/keeper.json)" \
      PYTH_API_KEY="$PYTH_API_KEY" SOLANA_RPC_URL="$SOLANA_RPC_URL" >/dev/null
  else
    fly secrets set -a "$app" --stage MAKER_KEYPAIR="$(cat ".keys/$svc.json")" \
      PYTH_API_KEY="$PYTH_API_KEY" SOLANA_RPC_URL="$SOLANA_RPC_URL" >/dev/null
  fi
  # One machine each: two keepers would race every proof, and one maker per key is enough.
  fly deploy . -c "deploy/fly/$svc.toml" -a "$app" --dockerfile Dockerfile --remote-only --ha=false
done

for svc in maker-a maker-b keeper; do
  printf '%-9s https://%s-%s.fly.dev/health  ' "$svc" "$prefix" "$svc"
  curl -s -o /dev/null -w '%{http_code}\n' "https://$prefix-$svc.fly.dev/health" || echo unreachable
done
echo "Next: deploy/vercel-env.sh $prefix, then vercel --prod (README, Host it)."
