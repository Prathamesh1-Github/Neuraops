# NeuraOps API — multi-stage build.
#   docker build -t neuraops-api Backend                    # runtime image (default target)
#   docker build -t neuraops-migrate --target migrate Backend  # prepares the database (`npm run db:setup`) and exits
# Debian slim, not Alpine: argon2 and the Prisma engine ship prebuilt binaries for glibc.

FROM node:22-bookworm-slim AS base
# The Prisma query engine needs OpenSSL, which the slim image leaves out.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs `prisma generate` (no database needed).
RUN npm ci

FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

# Creates or updates collections, indexes and validators, then exits. Run it before starting a new API version.
FROM deps AS migrate
ENV NODE_ENV=production
COPY tsconfig.json ./
COPY src ./src
CMD ["npm", "run", "db:setup"]

FROM base AS runtime
ENV NODE_ENV=production PORT=3000
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main"]
