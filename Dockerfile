FROM node:24-alpine AS base

# --- Dependencies ---
FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts --no-audit

# --- Build ---
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG BUILD_MODE=production
ARG VITE_PUBKY_ACCOUNTS_AUTHORIZATION_URL
RUN npm test && npm run build -- --mode "$BUILD_MODE"

# --- Production ---
FROM nginxinc/nginx-unprivileged:stable-alpine-slim AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /app

EXPOSE 3000
