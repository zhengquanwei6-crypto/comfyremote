# syntax=docker/dockerfile:1.7
# Multi-stage build for the ComfyRemote NestJS API.
# Monorepo (pnpm workspaces): packages/shared must build before apps/api.
# Uses node-linker=hoisted to match the repo's .npmrc.

ARG NODE_VERSION=20-alpine

# ---------- deps ---------------------------------------------------------
# Install the full dependency tree. This layer is cached until package.json
# / pnpm-lock.yaml change.
FROM node:${NODE_VERSION} AS deps
RUN apk add --no-cache openssl libc6-compat \
 && corepack enable \
 && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile

# ---------- build --------------------------------------------------------
# Compile packages/shared → dist, generate Prisma Client, compile API.
FROM deps AS build
WORKDIR /app

COPY packages/shared packages/shared
# Belt-and-braces: strip any stale incremental-build cache that snuck in via
# the build context, so tsc always emits from scratch.
RUN rm -f packages/shared/tsconfig.tsbuildinfo packages/shared/dist/tsconfig.tsbuildinfo \
 && pnpm --filter @comfyremote/shared build \
 && mkdir -p node_modules/@comfyremote \
 && ln -sfn ../../packages/shared node_modules/@comfyremote/shared

COPY apps/api apps/api
RUN cd apps/api && pnpm exec prisma generate
RUN pnpm --filter @comfyremote/api build

# ---------- runtime ------------------------------------------------------
# Slim runtime image: carries compiled dist + node_modules (incl. Prisma
# client + engine). Entry runs `prisma migrate deploy` then boots Nest.
FROM node:${NODE_VERSION} AS runtime
RUN apk add --no-cache openssl libc6-compat tini curl
WORKDIR /app

ENV NODE_ENV=production

COPY --from=build /app/node_modules              node_modules
COPY --from=build /app/package.json              package.json
COPY --from=build /app/pnpm-workspace.yaml       pnpm-workspace.yaml
COPY --from=build /app/.npmrc                    .npmrc
COPY --from=build /app/packages/shared/package.json packages/shared/package.json
COPY --from=build /app/packages/shared/dist      packages/shared/dist
COPY --from=build /app/apps/api/package.json     apps/api/package.json
COPY --from=build /app/apps/api/dist             apps/api/dist
COPY --from=build /app/apps/api/prisma           apps/api/prisma

EXPOSE 4000

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy --schema=apps/api/prisma/schema.prisma && node apps/api/dist/main.js"]
