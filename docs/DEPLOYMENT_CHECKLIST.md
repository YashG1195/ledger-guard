# Production Deployment Checklist

Use this checklist before deploying LedgerGuard to staging or production.

## 1. Environment Secrets & Configuration

Never bake `.env` files or private keys into Docker images (`backend/.dockerignore` excludes them). Inject variables via your orchestrator (Kubernetes Secrets, AWS Secrets Manager, ECS Task Definition, or Vault):

- [ ] `NODE_ENV=production`
- [ ] `PORT=3000` (or platform-assigned port)
- [ ] `MONGO_BASE_URI`: Must target a MongoDB replica set (`mongodb://...?replicaSet=rs0`) so `session.withTransaction()` is supported.
- [ ] `REDIS_URL`: TLS-enabled (`rediss://...`) with authentication password in production (`rediss://:password@host:6380`).
- [ ] `CORS_ORIGIN`: Restrict to exact allowed frontend origin(s) instead of `*`.
- [ ] `LOG_LEVEL`: Set to `info` (or `warn` under high load). Avoid `debug`/`trace` in production.
- [ ] `TENANT_CONNECTION_MAX_POOL_SIZE` and `TENANT_CONNECTION_IDLE_TIMEOUT_MINUTES`: Tuned to avoid exhausting MongoDB `maxIncomingConnections`.
- [ ] `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX`: Configured per-tenant request allowance (defaults: `60000` ms, `100` reqs).

## 2. RSA Key Generation & Read-Only Key Mounting

- [ ] Generate a dedicated production 2048-bit (or 4096-bit) RSA key pair outside the build pipeline:
  ```bash
  npm run keys:generate --prefix backend
  ```
- [ ] Verify private key permissions on host/secret store are `0600` (`chmod 600 private.pem`), owned by UID `1001` (`ledgerguard`) or readable only by the container user.
- [ ] Mount keys **read-only** at runtime (`./backend/keys:/app/keys:ro` in `docker-compose.yml`, or Kubernetes Secret volume mounted with `readOnly: true` and `defaultMode: 0400`).
- [ ] Set `JWT_PRIVATE_KEY_PATH` and `JWT_PUBLIC_KEY_PATH` to the mounted container paths (`/app/keys/private.pem`, `/app/keys/public.pem`).
- [ ] Verify tenant-submitted signing keys are public PEMs only and validated at `POST /api/v1/crypto/public-key` (>= 2048-bit RSA).

## 3. Container Hardening

- [ ] Confirm container runs as non-root user (`docker exec ledgerguard-api id` reports `uid=1001(ledgerguard)`).
- [ ] Confirm multi-stage image does not contain `devDependencies`, `tests/`, or `scripts/`.
- [ ] Configure orchestrator memory/CPU limits and read-only root filesystem where applicable (noting `/tmp` only if needed).

## 4. Observability, Health & Rate Limiting Verification

- [ ] Hit `GET /health` and confirm HTTP `200` with `checks.redis.status === "up"` and `checks.mongo.status === "up"`.
- [ ] Verify `503` degraded status triggers orchestrator readiness alerts if Redis or MongoDB is unreachable.
- [ ] Verify `X-Trace-Id` / `X-Request-Id` response headers match structured Pino log `traceId` across gateway, tenant DB, Redis lock, transaction, and HTTP response entries.
- [ ] Inspect sample JSON logs to verify sensitive fields (`token`, `authorization`, `signature`, `privateKey`, `privateKeyPem`, `email`, `amount`) output `[REDACTED]`.
- [ ] Confirm per-tenant rate limiting returns HTTP `429` (`RATE_LIMITED`) only for the exceeding `orgId` without throttling other tenants.
