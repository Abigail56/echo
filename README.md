# ECHO — Studio + World (integrated development release)

ECHO is a Next.js Pages Router + FastAPI + PostgreSQL application combining a **personal AI representative studio** and a **consent-based social foundation**.

## Visual identity

The Studio, ECHO World, avatar preview, and public landing page share a cinematic visual system: near-black `#050507`, secondary `#0D0B14`, surface `#151020`, electric magenta `#F000D4`, royal purple `#7928FF`, electric blue `#2563EB`, and white/lavender text. Space Grotesk is used for display typography and Geist for interface text.

The original fibre-optic line artwork lives at `frontend/public/echo-fiber-trails.svg`; portrait photography is served by [Unsplash under its license](https://unsplash.com/license). ECHO profiles without their own portrait use a name-derived monogram rather than a fabricated human likeness or glowing orb.

## What actually works

- Email/password accounts, Argon2 hashes, HTTP-only cookie sessions, logout
- ECHO identity creator, customization, public profiles, and three original stylized browser-3D starter avatars with per-ECHO saved selection
- HeyGen LiveAvatar API authentication/status checks, dynamic public/account avatar catalogue, six configured avatar slots, saved per-user selection, and FULL/LITE session creation
- Official `@heygen/liveavatar-web-sdk` FULL-mode video/session client; LITE video room and provider WebSocket audio path with 24 kHz mono PCM conversion and documented chunk buffering
- Explicit per-session consent before sending an ECHO persona/public knowledge to a reusable LiveAvatar context; private knowledge requires a separate opt-in and consent scope is persisted
- Optional consent-gated Avatar SDK Cloud API integration for generating and loading a user's rigged GLB avatar; independent from LiveAvatar credentials
- Private and public chat; an explicit local-only conversation mode uses the configured OpenAI-compatible local endpoint (`AI_LOCAL_FALLBACK_URL`) without contacting the external `AI_API_KEY` provider
- Owner-managed memories with private/public visibility, deletion, and AI chat context
- Local Kokoro neural speech synthesis and optional offline voice input using Vosk; typed questions remain available
- World discovery, community creation/joining, text posts, connection requests, consent-based AI introductions
- Intro transcript templates (not independent autonomous agents)
- Free-plan chat usage counter and a billing overview (NO live payment collection)
- PostgreSQL Alembic migrations, Docker Compose, starter tests

## Not yet implemented

Room camera capture and peer-to-peer video controls are implemented, but end-to-end video has not been verified with two devices in this environment. LiveAvatar photo-avatar creation is currently an Alpha image API, not video/webcam-recording upload. Tavus face/voice training is available only through the provider's public-HTTPS-media URL APIs and has not been live-tested here. A native OS virtual camera, autonomous Google Meet/Zoom/Teams attendance, ECHO World distribution of personal models, autonomous agent negotiations, push notifications, moderation queues, payment processing, GDPR-grade data export/deletion workflows, production monitoring, and production security audit are not claimed as finished.

## Quick start (Ubuntu, Docker)

```bash
cp .env.example .env
python3 -c 'import secrets; print(secrets.token_urlsafe(48))'
# Paste generated secret as JWT_SECRET_KEY in root .env
# Set LIVEAVATAR_API_KEY in .env to enable provider-backed video sessions.
# LIVEAVATAR_SANDBOX=true allows only HeyGen's Wayne sandbox avatar.
# Set it to false to use the six configured/production avatars (provider credits apply).
# Optional: set AI_API_KEY and AI_MODEL for ECHO's own AI endpoints.
docker compose up --build -d
docker compose ps
```

Open **http://localhost:3000**. API docs: **http://localhost:8001/docs**. DB is on localhost:5435.

To inspect logs: `docker compose logs -f backend`.

To let users on your tailnet access ECHO over private HTTPS, follow the
[Tailscale setup](docs/TAILSCALE.md).

### ECHO World meeting rooms

Room owners can create a room invite link from `/world/rooms`. Invites are
high-entropy bearer links: anyone who has the link can join, and creating a
replacement link revokes the previous one. The invite is kept in the URL
fragment and is sent only during the room WebSocket join. Share links privately.

The current deployment is Tailscale-only, so invitees must be able to reach the
tailnet hostname. For a future custom domain, use HTTPS and set `FRONTEND_URL`
to the exact public origin and `NEXT_PUBLIC_API_URL` to the reachable HTTPS API
URL when building the frontend. The reverse proxy must support WebSocket
upgrades; keep the database and backend private. A custom domain does not by
itself make the app production-ready: complete the public-deployment security
checklist below before opening it to the internet.

Room voice and optional live camera are peer-to-peer. The camera is off by
default; the browser requests camera permission only after a participant turns
it on. Audio/video are sent directly between room participants and are not
recorded or stored by ECHO. This mesh is intended for small groups of about
2–4 people, uses a public STUN server, and may fail on networks that require a
TURN relay. It is not a virtual camera or a Google Meet/Zoom/Teams bot.
ECHO's voice agent is host-controlled, speaks only after the host asks it, and uses the selected ECHO's profile and public
knowledge; private memories are not sent to the meeting agent. The AI
note-taker is separate from audio recording: every connected attendee must
explicitly opt in before speech recognition starts. Browser speech-recognition
services may process audio outside ECHO. Every attendee must also start
recognition on their own device. Transcript text passes through ECHO in memory
and is sent to the configured AI provider only when the host saves notes; ECHO
stores the summary for the host and does not retain raw audio or transcript.
Speech recognition is browser-dependent, and the feature is unavailable when
the browser does not support it.

Room chat also supports speech-to-text messages and short playable voice
messages. Voice clips are relayed through ECHO in memory and are not saved.
Browser speech recognition may process audio through the browser's speech
service; recognized text is shared with the room. Translation is optional and
requires each speaker and each recipient to opt in. When enabled, recognized
text is sent to the configured AI provider for translation into each recipient's
selected language. Translated text can be read aloud with the browser's
speech-synthesis feature; translated audio is not stored. Browser support and
available speech voices vary.

### Password reset email

Forgot-password links are sent only when SMTP is configured on the backend. Set
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM` in the
root `.env`; use `SMTP_USE_SSL=true` for implicit TLS (typically port 465), or
leave it false for STARTTLS (typically port 587). Keep credentials out of
source control. `FRONTEND_URL` must be the exact HTTPS URL users open so reset
links return to the correct app. Reset tokens are single-use, expire after 30
minutes, and are stored only as hashes.

## LiveAvatar provider setup and verified scope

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

The Kokoro ONNX runtime is MIT-licensed and its Kokoro-82M model weights are Apache-2.0. The model card notes CC BY training data from [Koniwa](https://github.com/koniwa/koniwa) and [SIWIS](https://datashare.ed.ac.uk/handle/10283/2353). The Vosk small English model is Apache-2.0. See the [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) and [Vosk model list](https://alphacephei.com/vosk/models) for model details and attribution.

The local studio does not delete or overwrite existing custom GLB models or provider avatar IDs. Photo/GLB setup and premium session controls remain under advanced settings. Merely viewing provider settings does not start a session; HeyGen LiveAvatar and Tavus remain manually selected premium services. `/api/v1/avatar/catalog` continues to report their capabilities separately from the local browser renderer. ECHO uses the Tavus REST API directly from FastAPI; Copilot MCP is optional developer tooling, not an application runtime dependency.

### Optional Tavus provider setup

The backend needs `TAVUS_API_KEY`, `TAVUS_PAL_ID`, and `TAVUS_ENABLED=true`. Set them only in the root `.env`; do not use frontend `NEXT_PUBLIC_*` variables for secrets. The eight optional `TAVUS_AVATAR_1_ID`/`TAVUS_AVATAR_1_NAME` through `TAVUS_AVATAR_8_ID`/`TAVUS_AVATAR_8_NAME` pairs prioritize your configured, provider-ready faces in the library. Docker Compose passes these values only to the backend. Restart with `docker compose up --build -d backend` after configuring them.

The workspace `.mcp.json` is only for Copilot agent tool discovery. It uses the portable `mcpServers` format and references `${TAVUS_API_KEY}` without storing the key. Copilot's local or remote agent host must have that environment variable itself; the backend's `.env` loading does not automatically populate the Copilot process. If its MCP tools are missing, check the selected Copilot harness, server output, and successful `initialize`/`tools/list` requests. The app does not depend on MCP.

Check `GET /api/v1/avatar/providers/status` for PAL access before attempting a call. A valid API key alone does not establish that the account has an accessible PAL, that a face is available, or that streaming works. In `/meeting`, choose Tavus and start a session to join its Daily-backed WebRTC room. The microphone is requested before joining, and transport quality and video readiness are shown from actual WebRTC state. Tavus Full Pipeline is AI-operated and uses the provider's configured voice; use LiveAvatar LITE when preserving the speaker's original microphone voice is required. Firefox may omit some transport statistics. No external Google Meet/Zoom/Teams system-camera bridge is supplied by the Tavus SDK.

Avatar Studio offers Tavus face and voice training using publicly reachable HTTPS URLs. The user must separately host the authorized image/video/audio media; ECHO does not upload those files to a media host. Face creation requires consent and provider-side training; image-trained faces require a supported stock voice name or an ECHO-owned Tavus voice ID, while video-trained faces use audio from the video. Voice creation also requires rights consent. The interface polls and displays provider training status and errors. Provider permissions, model availability, identity verification, and plan restrictions still apply. Creating a face or voice does not guarantee that the PAL can use it; selection and a completed provider conversation are required to test that.

## Migration and existing data

The backend Docker entrypoint runs `alembic upgrade head` (see backend/Dockerfile). Migration `0009_liveavatar_consent` adds provider context references and persisted photo/persona consent metadata; `0016_local_avatar_choice` adds a non-destructive local-avatar selection column to ECHO identities. Keep your existing Docker volume when upgrading. Back up the database before applying migrations.

## Safety and privacy boundaries

Only explicitly public memories are included in public chat. Private chat requires ownership. AI identity disclosure is shown in UI. Introductions require recipient approval and share public taglines only. Tavus offers consent-gated custom voice training from a publicly hosted audio URL, but it has not been live-tested here and is not represented as the user's original voice passthrough. This is a **development build**: before deployment, add strong CSRF protection, durable rate limiting, email verification, password resets, moderation/reporting, secure secret storage, backup/restore, and operational monitoring. Do not deploy it as-is for public paid usage.

## Development

Frontend: `cd frontend && npm install && npm run dev`

Backend: `cd backend && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && uvicorn app.main:app --reload` (requires local Postgres and backend environment variables).

Tests: `cd backend && pytest -q`.

## Project roadmap

1. Identity and permission hardening, data export/deletion
2. Verify Avatar SDK Cloud API generation, consent, deletion, and model delivery end-to-end
3. Map generated visemes to facial blendshapes and share authorized avatar models in ECHO World
4. Agent protocols with scoped grants, audit logs and revocation
5. Social moderation and privacy controls
6. Payment provider integration and verified webhooks
7. Scale testing, observability, accessibility, production readiness


## Immersive additions
- `/avatar-lab`: 3D procedural human and speech animation demo.
- `/meeting`: browser avatar video stream demo; not a video-conference bot.
- `/world/rooms`: invited ECHO World rooms with peer voice and optional
  peer-to-peer camera video, speech-to-text and playable voice chat, opt-in
  per-attendee translation, a host-directed ECHO voice agent, and consent-gated
  AI meeting summaries. This is not a Google Meet/Zoom/Teams bot or a
  provider-backed live-video avatar.
- `/world/inbox`: approved AI-to-AI dialogue; requires AI_API_KEY for model replies.

Read `IMPLEMENTATION_STATUS.md` for exact limitations and production checklist.

## Security update
See [Start Here](docs/START_HERE.md), [Feature Status](docs/FEATURE_STATUS.md), and [Security Hardening](docs/SECURITY_HARDENING.md). This engineering release is not certified for public production deployment.
