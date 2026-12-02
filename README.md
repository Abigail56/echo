# ECHO — Personal AI

ECHO is a Next.js Pages Router + FastAPI + PostgreSQL application for private AI conversations grounded in knowledge the account owner controls.

## Active experience

- Email/password accounts with HTTP-only cookie sessions.
- A chat-first responsive workspace, with Dashboard as a secondary overview.
- Owner-scoped, saved chat conversations with independent histories, document and knowledge context, and source references.
- Owner-managed memories with categories and explicit private/public visibility.
- Persistent owner-scoped task create, edit, complete, and delete workflows.
- Review-before-create natural-language task proposals in private chat; task records are saved only after confirmation.
- Document import and knowledge review; extracted sections are retained, not original file uploads.
- Representative profile configuration, public profile previews, and account settings.
- A personal identity and personality that are independent of avatar providers.
- Docker Compose, PostgreSQL migrations, and backend/frontend tests.

Avatar, meeting, and ECHO World implementations, provider configuration, and database records are retained for historical compatibility. `/avatar-lab`, `/meeting`, and `/world/*` redirect to the Dashboard; they are not part of the active product experience.

## Known limitations

- Email, calendar, and connected-app integrations are unavailable; no connected services or events are fabricated.
- Task reminders, notifications, approvals, and representative inquiry management do not have working backend workflows.
- Stop-generation, document preview, and full-text search of original uploaded files are not supported.
- Chat task proposals support explicit create/remind phrasing with optional today/tomorrow dates; reminder notifications are not scheduled.
- Account deletion, payment processing, production monitoring, and a formal production security review remain outstanding.
- This development release is not ready for public paid usage.

## Quick start (Ubuntu, Docker)

```bash
cp .env.example .env
python3 -c 'import secrets; print(secrets.token_urlsafe(48))'
# Paste generated secret as JWT_SECRET_KEY in root .env
# Optional: set AI_API_KEY and AI_MODEL for ECHO's own AI endpoints.
docker compose up --build -d
docker compose ps
```

Open **http://localhost:3000**. API docs: **http://localhost:8001/docs**. DB is on localhost:5435.

To inspect logs: `docker compose logs -f backend`.

To let users on your tailnet access ECHO over private HTTPS, follow the
[Tailscale setup](docs/TAILSCALE.md).

`FRONTEND_URL` is the primary browser origin. Add any additional frontend origins as a comma-separated list in `FRONTEND_ORIGINS` (for example, the HTTPS Tailscale hostname); do not include paths. Docker Compose passes both settings to the API. Cookie-authenticated write requests require an allowlisted `Origin`, and the room WebSocket checks its origin separately.

### Retired avatar and World routes

The legacy `/avatar-lab`, `/meeting`, and `/world/*` pages are not active workflows
and redirect to `/dashboard`. Their source code, historical records, and provider
configuration are retained; they are not required to run the personal assistant.
Do not treat the legacy provider setup notes below as current user instructions.

### Password reset email

Forgot-password links are sent only when SMTP is configured on the backend. Set
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM` in the
root `.env`; use `SMTP_USE_SSL=true` for implicit TLS (typically port 465), or
leave it false for STARTTLS (typically port 587). Keep credentials out of
source control. `FRONTEND_URL` must be the exact HTTPS URL users open so reset
links return to the correct app. Reset tokens are single-use, expire after 30
minutes, and are stored only as hashes.

## Legacy avatar/provider implementation (inactive)

This section documents retained implementation only. The product no longer depends on avatars, provider sessions, or 3D rendering, and its legacy routes are redirected. Existing records and secrets are not modified by the redesign. Re-enabling any legacy provider UI would require a separate review of consent, billing, security, and end-to-end behavior.

ECHO Local 3D is the default Studio engine. HeyGen LiveAvatar remains an optional premium provider, with the official SDK installed for the Next.js Pages Router client; its API key remains exclusively in the FastAPI backend. Existing six-slot settings are `LIVEAVATAR_AVATAR_1_ID` through `_6_ID`, with matching `_VOICE_ID` and `_MODEL` variables. They are passed through Docker Compose and are not exposed by provider status responses.

1. Create a LiveAvatar API key in the [LiveAvatar developer portal](https://app.liveavatar.com/developers).
2. Keep the existing root `.env` and set `LIVEAVATAR_API_KEY` there. Do not put it in `NEXT_PUBLIC_*` variables or source control. The six avatar/voice/model groups can be configured independently.
3. Use `LIVEAVATAR_SANDBOX=true` only with the documented Wayne avatar (`dd73ea75-1218-4ef3-92ce-606d5f7fbc0a`); Sandbox sessions are short and limited to about one minute. To use the six configured avatars, deliberately set `LIVEAVATAR_SANDBOX=false`. Production sessions use provider credits (FULL: 2/minute; LITE: 1/minute).
4. Apply/restart with `docker compose up --build -d`. The backend runs Alembic migrations on startup. `/api/v1/avatar/providers/status` reports authentication and provider access without returning credentials; the Avatar Studio fetches the provider catalogue and saves a user's selected avatar in PostgreSQL.
5. In `/meeting`, FULL mode uses LiveAvatar's managed speech-recognition/LLM/TTS pipeline. It is AI-operated and uses the configured provider voice. Selecting an ECHO persona is optional and requires an explicit consent checkbox; private knowledge has a separate consent checkbox. Authorized persona/context IDs and the scope/timestamp of each session consent are stored in PostgreSQL. Do not share sensitive information without reviewing the provider's retention terms.
6. LITE mode passes the user's selected microphone audio to LiveAvatar as 24 kHz mono PCM for provider-driven video animation. It preserves the user's voice but does not transcribe, understand, or answer the speaker; it is not an autonomous conversation pipeline. The backend applies a five-session-creation-per-minute user rate limit, validates session ownership, tracks session state/consent, and exposes provider usage/credits.

Avatar Studio retrieves public/account avatars, previews provider-supplied thumbnails/video where available, and offers an Alpha image-avatar creation pathway with explicit likeness consent. The documented API does not provide a video-recording-to-avatar endpoint; webcam capture currently submits a still frame. Some account tiers restrict image training and 1080p output. Direct voice cloning is not a LiveAvatar raw-recording API.

The browser displays real provider video only after a provider session starts; build success and authentication checks do not prove video delivery. A browser page cannot create a selectable Ubuntu OS camera device: OBS/v4l2loopback or another host media bridge is still required. ECHO does not autonomously join Meet, Zoom, or Teams.

Avatar SDK remains optional for ECHO World 3D models and requires its own `AVATAR_SDK_CLIENT_ID` and `AVATAR_SDK_CLIENT_SECRET`; it is not required for video avatars. Tavus remains optional via `TAVUS_API_KEY` and `TAVUS_PAL_ID`.

### Local avatar engine

`/meeting` and Avatar Studio default to the local path. Daniel, Emily, and Alex are original stylized Three.js characters built from procedural geometry; the selected `local_avatar_id` is stored on the ECHO identity, independently of its personality and knowledge. The renderer is lightweight 3D, not photorealistic video.

Local chat requests explicitly select the `local` engine. The backend sends them only to `AI_LOCAL_FALLBACK_URL` using `AI_LOCAL_FALLBACK_MODEL`; it does not attempt `AI_API_KEY` or silently fall back to a remote model. Configure an Ollama-compatible endpoint reachable from the backend. If it is unavailable or unset, the request returns an explicit service error.

The local studio offers Kokoro's CPU neural voices and optional English voice input through a small Vosk model. Recordings begin only after clicking **Ask by voice**, are limited to 30 seconds, are transcribed on the ECHO backend, and are not stored; the transcript is inserted into the editable text field and is not sent until the user submits it. Browser microphone permission is required; browsers generally require localhost or HTTPS. Typing remains available if recording or transcription is unavailable. The first backend image build downloads the pinned Kokoro (114 MB model plus 28 MB voice data) and Vosk (40 MB model) assets; Vosk uses about 300 MB of memory at runtime. Speech then runs locally without an external speech API. Local compute, network, and ECHO's monthly chat quota may still apply; this path avoids HeyGen/Tavus streaming credits, not all operating costs.

Private Chat's **Read reply** uses Kokoro's local neural speech by default, with selectable US English Heart, Bella, Michael, and UK English Emma voices. Public guest chat uses the browser's speech synthesis because it does not have an authenticated account for local speech.

The Kokoro ONNX runtime is MIT-licensed and its Kokoro-82M model weights are Apache-2.0. The model card notes CC BY training data from [Koniwa](https://github.com/koniwa/koniwa) and [SIWIS](https://datashare.ed.ac.uk/handle/10283/2353). The Vosk small English model is Apache-2.0. See the [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) and [Vosk model list](https://alphacephei.com/vosk/models) for model details and attribution.

The local studio does not delete or overwrite existing custom GLB models or provider avatar IDs. Photo/GLB setup and premium session controls remain under advanced settings. Merely viewing provider settings does not start a session; HeyGen LiveAvatar and Tavus remain manually selected premium services. `/api/v1/avatar/catalog` continues to report their capabilities separately from the local browser renderer. ECHO uses the Tavus REST API directly from FastAPI; Copilot MCP is optional developer tooling, not an application runtime dependency.

### Optional Tavus provider setup

The backend needs `TAVUS_API_KEY`, `TAVUS_PAL_ID`, and `TAVUS_ENABLED=true`. Set them only in the root `.env`; do not use frontend `NEXT_PUBLIC_*` variables for secrets. The eight optional `TAVUS_AVATAR_1_ID`/`TAVUS_AVATAR_1_NAME` through `TAVUS_AVATAR_8_ID`/`TAVUS_AVATAR_8_NAME` pairs prioritize your configured, provider-ready faces in the library. Docker Compose passes these values only to the backend. Restart with `docker compose up --build -d backend` after configuring them.

The workspace `.mcp.json` is only for Copilot agent tool discovery. It uses the portable `mcpServers` format and references `${TAVUS_API_KEY}` without storing the key. Copilot's local or remote agent host must have that environment variable itself; the backend's `.env` loading does not automatically populate the Copilot process. If its MCP tools are missing, check the selected Copilot harness, server output, and successful `initialize`/`tools/list` requests. The app does not depend on MCP.

Check `GET /api/v1/avatar/providers/status` for PAL access before attempting a call. A valid API key alone does not establish that the account has an accessible PAL, that a face is available, or that streaming works. In `/meeting`, choose Tavus and start a session to join its Daily-backed WebRTC room. The microphone is requested before joining, and transport quality and video readiness are shown from actual WebRTC state. Tavus Full Pipeline is AI-operated and uses the provider's configured voice; use LiveAvatar LITE when preserving the speaker's original microphone voice is required. Firefox may omit some transport statistics. No external Google Meet/Zoom/Teams system-camera bridge is supplied by the Tavus SDK.

Avatar Studio offers Tavus face and voice training using publicly reachable HTTPS URLs. The user must separately host the authorized image/video/audio media; ECHO does not upload those files to a media host. Face creation requires consent and provider-side training; image-trained faces require a supported stock voice name or an ECHO-owned Tavus voice ID, while video-trained faces use audio from the video. Voice creation also requires rights consent. The interface polls and displays provider training status and errors. Provider permissions, model availability, identity verification, and plan restrictions still apply. Creating a face or voice does not guarantee that the PAL can use it; selection and a completed provider conversation are required to test that.

## Migration and existing data

The backend Docker entrypoint runs `alembic upgrade head` (see backend/Dockerfile). Migration `0017_memory_categories` adds categories to saved knowledge, and `0018_tasks` creates the owner-scoped task table. Earlier migrations also retain avatar/provider records, including migration `0009_liveavatar_consent` and `0016_local_avatar_choice`. Keep your existing Docker volume when upgrading and back up the database before applying migrations.

## Safety and privacy boundaries

Only explicitly public memories are included in public representative responses. Private chat requires ownership, and public pages disclose that ECHO is an AI. This is a **development build**: before public paid use, complete a formal security review, verify CSRF protections across all browser write paths, and implement production-grade secret management, account deletion, moderation/reporting, backup/restore, and operational monitoring. Do not deploy it as-is for public paid usage.

## Development

Frontend: `cd frontend && npm ci && npm run dev`

Backend: `cd backend && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && uvicorn app.main:app --reload` (requires local Postgres and backend environment variables).

Backend tests: `cd backend && JWT_SECRET_KEY=ci-test-secret pytest -q`

Frontend tests/build: `cd frontend && npm test && npm run build`

For mocked browser workflows, run `cd frontend && npx playwright install chromium && npm run test:e2e`. Provider calls and physical media remain unmocked acceptance checks.

## Project roadmap

The current 11-phase plan, audit findings, and acceptance checks are maintained in the [implementation tracker](docs/IMPLEMENTATION_TRACKER.md).


## Security update
See [Start Here](docs/START_HERE.md), [Feature Status](docs/FEATURE_STATUS.md), and [Security Hardening](docs/SECURITY_HARDENING.md). This engineering release is not certified for public production deployment.
