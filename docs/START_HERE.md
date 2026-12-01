# Start here — ECHO Personal AI

ECHO is a development release. It is not production-certified; do not expose it publicly or use it for paid services.

## Run locally

1. Install Docker Engine and the Docker Compose plugin.
2. Copy `.env.example` to `.env` and set a unique, random `JWT_SECRET_KEY`.
3. Configure `AI_API_KEY` if you want provider-backed AI responses. Keep all secrets in the backend environment.
4. Run `docker compose up --build`.
5. Open `http://localhost:3000`. The API health endpoint is `http://localhost:8001/api/v1/health`.

The active workspace is focused on private chat, ECHO Brain, and representative settings. Tasks, a separate file workspace, and external integrations are not implemented. Existing avatar/provider and ECHO World code, configuration, and database records are retained, but those interfaces are not part of the active navigation.

## Verify changes

- Backend: `cd backend && JWT_SECRET_KEY=ci-test-secret pytest -q`
- Frontend tests: `cd frontend && npm test`
- Frontend build: `cd frontend && npm run build`
- Browser tests: `cd frontend && npm run test:e2e`

Keep the existing PostgreSQL volume when upgrading. Back up the database before applying migrations. For private tailnet access, follow [TAILSCALE.md](./TAILSCALE.md); do not enable public exposure without a separate security review.

See [FEATURE_STATUS.md](./FEATURE_STATUS.md), [SECURITY_HARDENING.md](./SECURITY_HARDENING.md), and [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) for limitations.
