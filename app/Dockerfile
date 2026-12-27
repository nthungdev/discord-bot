# syntax=docker/dockerfile:1

# Reference: https://pnpm.io/docker

ARG NODE_VERSION=22

################################################################################
FROM node:${NODE_VERSION}-slim AS pnpm-base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app

################################################################################
FROM pnpm-base AS prod-deps

COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile

################################################################################
FROM pnpm-base AS build

COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

COPY . .

# Ensure mock credentials and config exist for TypeScript compilation if missing
RUN if [ ! -f /app/service-account.json ]; then cp /app/service-account.example.json /app/service-account.json; fi \
    && if [ ! -f /app/config.json ]; then cp /app/config.example.json /app/config.json; fi

RUN pnpm run build

################################################################################
FROM node:${NODE_VERSION}-slim AS runtime

# Install curl, ca-certificates, and Google Antigravity CLI (agy) without duplicating the binary
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    && curl -fsSL https://antigravity.google/cli/install.sh | bash \
    && if [ -f /root/.local/bin/agy ]; then mv /root/.local/bin/agy /usr/local/bin/agy; fi \
    && chmod 755 /usr/local/bin/agy \
    && rm -rf /root/.local/bin \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Verify agy installation
RUN /usr/local/bin/agy --version

WORKDIR /app
ENV NODE_ENV=production

COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=build /app/build /app/build
COPY package.json ./

EXPOSE 3001
CMD [ "node", "build/src/main.js" ]
