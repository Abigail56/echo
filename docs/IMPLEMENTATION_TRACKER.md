# ECHO personal assistant redesign tracker

Last updated: 2026-12-01. “Verified” means checked by a passing test or recorded manual observation; it does not imply production readiness. Avatar/provider and World work below is historical and is not part of the active product redesign.

## Redesign status

| Area | Status | Current evidence and remaining work |
|---|---|---|
| Shared shell and Dashboard | Implemented; review pending | Responsive navigation, theme, dashboard actions, real profile/task/history data, and honest unavailable states are implemented. |
| Private Chat | Implemented; live acceptance pending | Existing private AI backend, voice, saved history, and knowledge retrieval are preserved; mocked Playwright covers message handoff and response rendering. |
| ECHO Brain | Implemented; owner review pending | Memory categories, visibility, editing, search, and existing document-knowledge workflows are present; backend category tests and mocked browser save/search pass. |
| Tasks | Implemented | Owner-scoped CRUD API, database model, migrations, UI, account export, and backend/browser tests are present. Reminders are not supported. |
| Workspace | Implemented with disclosed limits | Document knowledge import/review uses existing APIs. Email, Calendar, Connected Apps, source-file preview, and full-text source-file search are unavailable. |
| My Representative | Implemented with disclosed limits | Profile configuration and public preview use existing APIs. Inquiry management and approvals are unavailable. |
| Settings and Notifications | Implemented with disclosed limits | Account export, password-reset request, and theme preference are available; account deletion and notification workflows are not. |
| Responsive/accessibility | Partial | Browser tests check overflow at 390, 768, and 1280 px and keyboard drawer dismissal/focus return. A full WCAG/axe audit and owner review remain. |
| Validation | Passed locally | Backend: 108 tests; frontend unit: 8; mocked Playwright: 9; Next production build and Alembic head check pass. Live sign-in/provider behavior and migration against a disposable PostgreSQL instance were not tested. |
| Release | Not deployed | Changes are on a dedicated redesign branch for review. No merge or deployment has been performed. |

## Remaining acceptance work

- Verify sign-in, session expiry, and real AI chat against a configured backend in an owner-approved environment.
- Apply the new Alembic migrations to a disposable PostgreSQL database and verify the upgraded schema.
- Complete accessibility review across keyboard, screen reader, and contrast criteria; automated overflow/focus checks are not a full audit.
- Obtain owner review of representative profile permissions and the redesigned navigation before release.

## Historical platform phase notes

## Historical Phase 1 stabilization checklist

The checklist below is retained from the earlier avatar-platform work; its test counts are not current. See the redesign status above for current validation.
- [x] Normalize nested API errors and preserve HTTP status in Avatar Studio.
- [x] Clarify webcam capture, keep preview local until explicit submission, and clean up camera tracks.
- [x] Fix muted LiveAvatar LITE audio and add focused frontend regressions.
- [x] Add mocked Live Studio browser coverage for mode separation.
- [x] Require an allowlisted `Origin` for cookie-authenticated writes; cover missing and untrusted origins.
- [x] Allow the existing avatar-preference `PUT` route through CORS and pass additional origins through Compose.
- [x] Route unexpected FULL-mode disconnects through shared session cleanup; a real provider disconnect remains unverified.
- [x] Local checks: backend 72 passed, frontend 7 passed, Playwright 2 passed, production build passed, Compose config passed, and `git diff --check` passed.
- [ ] Verify authenticated camera/microphone playback and provider sessions with owner-approved hardware/accounts.

## Historical avatar-platform feature audit

| Area | Status | Evidence and remaining verification |
|---|---|---|
| Accounts and persistent ECHO profiles | Partial | Email/password sessions and owner-scoped profiles exist. Re-run create/save/logout/login acceptance before claiming persistence verified. |
| Avatar creation and library | Partial | Provider selection, still-image training, webcam-frame capture, and local GLB import exist. Live training and camera hardware are unverified. |
| Live conversations and media | Partial | FULL/LITE/Tavus and ECHO speech paths exist. Real media connectivity and audible output remain provider/device-dependent. |
| AI and knowledge | Partial | Chat, approved memories, document retrieval, and source display exist. Quality and public/private isolation need wider regression tests. |
| Website embedding | Not implemented | No complete configurable widget or public-only embed workflow was found. |
| Meeting presence | Partial | Provider browser sessions exist; no native virtual-camera device or automatic platform attendance. |
| ECHO-to-ECHO | Partial | Consent-based introductions exist; autonomous dialogue is not complete. |
| ECHO World | Partial | Communities and rooms exist; process-local presence is not multi-worker safe. |
| Commercial readiness | Partial | Usage display exists; payments and production plan enforcement are absent. |
| Privacy and security | Partial | Cookie auth, ownership checks, consent, rate limiting, and WebSocket origin checks exist. Account export/deletion and formal security review remain. |
| Deployment and operations | Partial | Docker Compose, PostgreSQL, Redis, Tailscale, and health endpoints exist. Backup/restore, monitoring, and restart recovery are unverified. |
| Automated testing | Partial | Backend pytest, frontend unit tests, and mocked Playwright tests exist. No live provider session or physical media verification is claimed. |

## Earlier hardware/provider subsystem audit (2026-11-25)

The following inventory is retained from the prior focused audit. It is not a completion claim for the master prompt's Phase 1.

## Earlier subsystem phase status

| Phase | Status | Verified baseline and remaining work |
|---|---|---|
| 1. Repository and hardware audit | Implemented and verified | Existing Next.js Pages Router, FastAPI, SQLModel, PostgreSQL, Redis, Docker Compose, WebRTC/WebSockets, and React Three Fiber were inspected. Host: Ubuntu 26.04, Intel i5-7200U (2 cores/4 threads), Intel HD 620, 7.1 GiB RAM (1.5 GiB available at inspection), camera devices `/dev/video0` and `/dev/video1`, and one ALSA capture device. No loaded `v4l2loopback` module or `obs` executable was found. |
| 2. Existing providers and unified discovery | In progress | Existing Tavus REST, Tavus Daily/WebRTC, LiveAvatar FULL/LITE, and provider-specific status/catalog/session paths are present. A shared descriptor registry reports local, Tavus, and LiveAvatar capabilities; local is explicitly not a managed conversation. A full provider adapter contract and migration of all provider operations to it remain. |
| 3. Independent local avatar engine | In progress | Browser-side Three.js/React Three Fiber renderer, starter skinned GLB, private GLB import, and simple speech-activity/mouth animation exist. No facial landmark tracking, natural eye/blink animation, audio-driven visemes, local speech stack, or lightweight/high-quality mode selection is verified. |
| 4. Speak as ECHO | In progress | LiveAvatar LITE streams original microphone PCM to its provider session. This is not a local avatar/audio pipeline and does not provide an OS camera device. Local rendering, camera-source switching, and synchronized local audio/video output remain. |
| 5. Linux virtual camera | Not implemented | No V4L2 loopback module was active and OBS was not installed at audit time. Native bridge, frame publishing, device monitoring, controls, packaging, and installation/troubleshooting guidance remain. |
| 6. External meeting compatibility | Not implemented | No Google Meet, Zoom, Teams, Webex, or Discord camera selection was tested. Do not claim compatibility. |
| 7. Personalized digital humans | In progress | Consent-gated Avatar SDK/LiveAvatar image flows, Tavus HTTPS-media training routes, and private GLB import exist. Ownership verification, robust deletion/retention, local training, and complete provider lifecycle tests remain. |
| 8. Let ECHO Speak | In progress | Existing LiveAvatar FULL and Tavus PAL conversations provide managed cloud conversation paths; optional OpenAI-compatible text chat exists. Local Ollama, dedicated STT/VAD/TTS, local turn management, and human-takeover workflow remain. |
| 9. Autonomous meeting attendance | Not implemented | No ECHO meeting scheduler/orchestrator or verified platform-native bot workflow exists. The Tavus PAL has no conferencing layer in the inspected configuration; configuring it would change an existing external resource and was not performed. |
| 10. ECHO World | In progress | Authenticated shared rooms and WebSocket messages exist. Multi-party media SFU, spatial audio, durable history, moderation and verified scale limits remain. |
| 11. Production hardening and verification | In progress | At the time of this 2026-11-25 audit, targeted provider tests passed (11/11), the backend suite had one Avatar SDK fixture failure, and the frontend had no test script. These are historical results; see the current Phase 1 checklist above for updated validation. Provider/WebRTC/hardware, performance, billing and operational readiness remain. |

## Earlier requirement classifications

| Classification | Current scope |
|---|---|
| Implemented and verified | Tavus MCP read-only health check; existing PAL read; account face/voice reads; deployment and capability reads; existing local 3D renderer and GLB import code; targeted backend provider tests; frontend production build/type check. |
| Implemented but not end-to-end verified | Tavus and LiveAvatar session/media paths; provider catalog and profile flows; consent-gated training; local 3D rendering on this host; ECHO World real-time rooms. |
| In progress | Unified provider abstraction beyond the current descriptor registry; independent local media/AI engine; Speak as ECHO; privacy lifecycle and broad integration tests. |
| Requires external credentials | Tavus and LiveAvatar APIs, optional cloud AI, Avatar SDK generation. Secrets remain backend-side. |
| Requires paid subscription or explicit cost review | Provider-generated live Tavus/LiveAvatar sessions, applicable training/usage, cloud inference, and any paid hosted real-time infrastructure. No billable call was started during this audit. |
| Requires additional hardware or host integration | Reliable local real-time inference beyond lightweight rendering; Linux virtual camera requires a native host component and V4L2/OBS setup; performance depends on CPU, memory, graphics drivers and available devices. |
| Unsupported or unverified | ECHO-managed external meeting bot for Google Meet/Zoom/Teams/Webex/Discord; autonomous attendance or bypasses; OS virtual-camera exposure from a browser-only page. |
| Not implemented | Production billing, local Whisper/Ollama/Piper pipeline, full facial tracking and viseme lip-sync, native desktop bridge, deployment automation, SFU-based spatial rooms, production monitoring and tested cross-platform camera support. |

## Tavus read-only verification

- Tavus MCP health check: configured and authenticated; downstream Tavus API read probe passed.
- Existing PAL `pd98b219b091`: **ECHO Digital Human**, full pipeline, Tavus-hosted LLM model `tavus-gpt-sol`, layers `conversational_flow`, `llm`, and `tts`; default face Emily. No PAL settings were changed.
- The default face is completed and plan-available; its default voice is `destiny`, completed. Tavus face/voice catalogs were readable.
- Existing deployments for this PAL: none returned. Existing conversations returned by the account listing were ended; no new conversation was started.
- Read-only capabilities show Memory, Web Search, and Perception attached; Magic Canvas and Slide Presenter are not attached.
- The PAL configuration returned no conferencing layer or conferencing identity. No meeting configuration was written and no meeting was joined.
- Official deployment paths documented by Tavus include hosted room links, SDK `conversation_url`, Embed, and Widget. ECHO has not verified a deployment or live stream for this PAL.

## Next actions

1. Complete physical camera/microphone and LiveAvatar/Tavus acceptance only with owner-approved hardware/accounts; do not mark it complete without observing it.
2. Obtain owner review of Phase 1 before proceeding. Do not merge or deploy without explicit approval.
3. After Phase 1 approval, start the next master-prompt phase and update this tracker with evidence, costs, and remaining acceptance checks.
