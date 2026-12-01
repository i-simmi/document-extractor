# syntax=docker/dockerfile:1

# Shared base: Node 24 with pnpm from the packageManager field in package.json.
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app

# Install every workspace dependency once, from the lockfile, so the build stage can compile.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version ./
COPY packages/schemas/package.json packages/schemas/
COPY packages/extract/package.json packages/extract/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# Build the web app. Its dist folder is served by the API from the same origin.
FROM deps AS build
COPY . .
RUN pnpm --filter @doc-extractor/web build

# Production dependencies only, for the runtime image.
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version ./
COPY packages/schemas/package.json packages/schemas/
COPY packages/extract/package.json packages/extract/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --prod --filter @doc-extractor/api...

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8789 \
    DATA_DIR=/app/data \
    WEB_DIST_DIR=/app/apps/web/dist
WORKDIR /app/apps/api

RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /app/data && chown app:app /app/data

COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/packages/schemas/node_modules /app/packages/schemas/node_modules
COPY --from=prod-deps /app/packages/extract/node_modules /app/packages/extract/node_modules
COPY --from=prod-deps /app/apps/api/node_modules /app/apps/api/node_modules
COPY --from=build /app/packages/schemas/package.json /app/packages/schemas/package.json
COPY --from=build /app/packages/schemas/src /app/packages/schemas/src
COPY --from=build /app/packages/extract/package.json /app/packages/extract/package.json
COPY --from=build /app/packages/extract/src /app/packages/extract/src
COPY --from=build /app/apps/api/package.json /app/apps/api/package.json
COPY --from=build /app/apps/api/src /app/apps/api/src
COPY --from=build /app/apps/web/dist /app/apps/web/dist

USER app
EXPOSE 8789
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O - http://127.0.0.1:8789/api/health || exit 1

# tsx runs the TypeScript sources directly; it is a runtime dependency of the API package.
CMD ["node_modules/.bin/tsx", "src/server.ts"]
