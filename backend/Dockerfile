# Stage 1: Install production dependencies
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund


# Stage 2: Minimal non-root runtime image
FROM node:20-alpine AS runtime

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -S -g 1001 ledgerguard && \
    adduser -S -u 1001 -G ledgerguard ledgerguard

WORKDIR /app

COPY --from=builder --chown=ledgerguard:ledgerguard /app/node_modules ./node_modules
COPY --chown=ledgerguard:ledgerguard package.json ./
COPY --chown=ledgerguard:ledgerguard src ./src

# Dedicated mount point for runtime read-only RSA keys
RUN mkdir -p /app/keys && chown -R ledgerguard:ledgerguard /app/keys

USER ledgerguard

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "src/server.js"]
