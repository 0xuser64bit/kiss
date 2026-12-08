# The makers and the keeper, one image. Node 24 runs their TypeScript directly: no build.
#   docker build -t kiss-services .
#   docker run --env-file <env> kiss-services node apps/maker/src/main.ts   (or apps/keeper/src/main.ts)
# Keys arrive as environment secrets holding the JSON array (MAKER_KEYPAIR, KEEPER_KEYPAIR), never
# in the image; .dockerignore keeps .keys/ and .env out of the build context.
# Pinned by the multi-arch manifest digest (SECURITY.md S24): the tag can move, the digest cannot,
# so a rebuilt image cannot silently pick up a different base. Resolves per platform (amd64/arm64).
FROM node:24.21.0-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
WORKDIR /app
RUN npm install -g pnpm@11.24.0

# Every workspace manifest, so the frozen lockfile matches; then only what the services need.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/pricing/package.json packages/pricing/
COPY packages/jupiter/package.json packages/jupiter/
COPY apps/maker/package.json apps/maker/
COPY apps/keeper/package.json apps/keeper/
COPY apps/web/package.json apps/web/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile --prod --filter "@kiss/maker..." --filter "@kiss/keeper..."

COPY packages/sdk/src packages/sdk/src
COPY packages/pricing/src packages/pricing/src
COPY apps/maker/src apps/maker/src
COPY apps/keeper/src apps/keeper/src

# Docker initializes a fresh named keeper volume from this writable nonroot directory.
RUN mkdir -p /app/.state/keeper && chown -R node:node /app/.state && chmod 700 /app/.state/keeper

ENV NODE_ENV=production
USER node
CMD ["node", "apps/maker/src/main.ts"]
