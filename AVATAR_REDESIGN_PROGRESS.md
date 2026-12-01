# ECHO Avatar Redesign Progress

This records the first local-avatar milestone. It is not a claim that the full master implementation prompt or production readiness is complete.

## Completed

- Made `/meeting` and Avatar Studio default to ECHO's local path. HeyGen LiveAvatar and Tavus session controls are behind Advanced Settings and still require an explicit session start.
- Added three original, procedural Three.js starter styles: Daniel, Emily, and Alex. They use no external avatar model weights and are clearly lightweight/stylized, not photorealistic.
- Added an additive PostgreSQL migration for `Echo.local_avatar_id`; changing the local appearance updates only that field and leaves ECHO personality and knowledge unchanged.
- Added an explicit `engine: "local"` chat path. It calls only `AI_LOCAL_FALLBACK_URL` and returns an error if that local-compatible model endpoint is unavailable; it never falls through to the configured external AI provider.
- Kept local conversation input typed-only. Local speech is generated with eSpeak-NG; the avatar preview reacts to output audio volume. The local path does not request microphone access or start a remote avatar session.
- Preserved existing provider catalogues, stored provider IDs, custom GLB import/generation, and the LiveAvatar/Tavus implementations.
- Updated `AVATAR_PROVIDER` defaults and status reporting to `local`.

## Verification

- Full backend test suite: **86 passed**.
- Next.js production build: passed, including type checking and page generation. Existing Autoprefixer compatibility warnings remain in unrelated stylesheets.
- Runtime API health: HTTP 200; frontend route responds and application containers are running.
- Database migration `0016_local_avatar_choice` is at Alembic head; existing ECHO records were not reset.
- Ran the local `ai.reply` path against the configured Ollama-compatible endpoint with approved owner knowledge; it answered with the supplied fact. This test did not call the external AI provider.
- eSpeak-NG produced a valid mono WAV file.
- Provider registry tests confirm local is nonbillable and LiveAvatar/Tavus remain enabled/configured as optional billable providers in the test configuration.
- LiveAvatar and Tavus credentials were independently verified with read-only provider API calls: both returned HTTP 200 for authenticated credit/catalog access.
- No LiveAvatar or Tavus live conversation, photo likeness, face creation, voice creation, or paid session was started. Premium session operations were not exercised; provider sessions can incur charges.
- A Tavus `test_mode: true` conversation creation probe (documented by Tavus as non-billable) returned HTTP 402: the account is out of conversational credits. No live conversation was created. API key/PAL/faces authenticate, but account credit is a separate requirement for starting the premium service.
- Updated the meeting UI to show the provider's actual session-start error in its status line instead of only the generic “Avatar session could not be started” message.
- The local Ollama-compatible endpoint returned the test reply "Ready". The local eSpeak-NG implementation returned an 86,224-byte RIFF/WAV response in the container-level endpoint check.
- Fixed LiveAvatar image creation's multipart resolution handling: string form values `720` and `1080` are accepted, while unsupported `480` is rejected. Regression tests exercise the endpoint without making provider calls.
- Strengthened the ECHO context instructions to favor direct, clear answers and state uncertainty rather than guessing. The Avatar Creator now explains that selecting saves a preference but does not start a session, and distinguishes FULL question-answering from LITE lip-sync.
- Targeted LiveAvatar tests: **19 passed**. Backend and frontend images rebuilt; no premium provider session was started.

## Hardware and renderer assessment

- CPU: Intel Core i5-7200U, 2 cores / 4 threads.
- Memory: 7.1 GiB total; 2.4 GiB available and 3.9/4 GiB swap used at inspection.
- GPU: Intel Kaby Lake-U GT2 / HD Graphics 620. No NVIDIA GPU, `nvidia-smi`, or CUDA compiler was available. Docker reported only standard `runc` runtimes, not an NVIDIA runtime.
- Disk: 33 GiB free at inspection. Network bandwidth was not measured.
- The browser 3D preview is the practical local option for this machine. Photorealistic renderer FPS, startup time, synchronization, GPU memory, concurrency, and operating cost were not measured; no photorealistic models were installed.

### Photorealistic options reviewed, not integrated

- [LiveTalking](https://github.com/lipku/LiveTalking): repository code is Apache-2.0 and documents WebRTC streaming. Its English README recommends RTX 3060+ for Wav2Lip and RTX 3080 Ti+ for MuseTalk, and says real-time performance requires at least 25 FPS. Its README also says published videos developed with the project must include its watermark/logo. The repo license does not establish the terms for separately downloaded weights or all dependencies.
- [MuseTalk](https://github.com/TMElyralab/MuseTalk): code is MIT; its README says trained models may be used commercially, but third-party model licenses still apply. The README cites 30+ FPS on a Tesla V100 and about five minutes to generate an 8-second clip on an RTX 3050 Ti Laptop GPU. Its internet-collected test data is for non-commercial research. This machine cannot run or benchmark that inference path.
- [NVIDIA Audio2Face-3D](https://github.com/NVIDIA/Audio2Face-3D): the SDK source is MIT, but model weights use the NVIDIA Open Model License; the NIM distribution has separate NVIDIA software/product terms. The documentation identifies NVIDIA GPU/TensorRT targets, and some companion models/data have additional restrictions. No weights or SDK were installed.

These are preliminary feasibility findings, not a legal review or deployment approval. Any future integration must assess the exact model weights, dependencies, datasets, and commercial terms separately.

## Partially complete / blocked

- The local interaction is typed, not speech-recognition-driven. The prior broken local microphone was not reintroduced. Local mouth movement is audio-volume-driven, not phoneme-synchronized.
- The three starter characters are original stylized prototypes, not finished licensed photorealistic assets.
- LiveAvatar and Tavus remain in the code and settings, but actual provider streaming workflows were not run in this milestone. Do not claim both providers' live sessions were reverified.
- Manual visual interaction with the authenticated studio was not possible because the available browser session redirected to sign-in.
- No PR was opened: the checkout was already on `main`, one commit ahead and 16 behind `origin/main`, with extensive staged/unstaged/untracked work. Isolating these changes without including unrelated work needs a clean branch/worktree review.

## Still missing from the broader master prompt

- Authenticated end-to-end UI test for selecting an avatar, refreshing, and confirming persistence.
- Separately authorized LiveAvatar sandbox and Tavus session tests; no paid production session should be started without explicit approval.
- Speech recognition for the local path, if desired, with consent and a reliable self-hosted implementation.
- A GPU-hosted photorealistic renderer prototype and measured latency/FPS, GPU memory, CPU, synchronization, concurrency, and operating cost.
- Further navigation reduction, broader ECHO Brain/representation-permission audit, embedding and meeting workflows, and their acceptance tests.
- A clean review branch and pull request. No production-readiness claim is made.
