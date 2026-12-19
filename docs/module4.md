# Module 4 · Local biometric verification

## What failed

The AI process could load the weights, but the supplied `AI/face/calibration/liveness_v1.json` explicitly says uncalibrated, has no dataset and has empty thresholds. The manifest has no usable labeled sessions. The old browser stopped at readiness. The subsequent local preview path sent no server challenge video, so a selfie could never produce a comparison. The backend required a calibrated liveness pass and a verified frame. The old pipeline could also finish screening before camera capture. A zero risk index and an outstanding identity check can coexist. Restarting the camera cannot fix missing calibration.

## Why one turn could abort v2

A frame at sharpness 19.8 after 17 clear samples ended the entire session before the motion and PAD results were aggregated. The preview used a different resolution than the recording. In v3 the camera preflight requires two clear samples at capture resolution. Each of the three prompts now lasts two seconds. Recording targets 3.5 Mbps to reduce compression blur.

The sharpness requirement stays at 20. A blurry sample cannot contribute to a hold, an embedding or passive evidence. It must still have one face with a valid pose and unobstructed landmarks. At least 30 clear samples overall, eight per prompt, 75% usable coverage per prompt and no gap longer than 450 ms between clear samples are required. Abrupt pose jumps, sustained blur, ambiguous faces and lost continuity still block comparison. The matcher averages up to eight frontal Buffalo S vectors selected by sharpness and pose independently of the claimed identity. No v2 profile can authorize v3 decisions.

## Running the demo

1. Open [Scanner](http://localhost:5173/scanner) in Chrome or Brave, sign in and refresh to load the updated app. Stop any screen sharing before displaying personal records. Use a consented demo document. Existing document storage settings still apply, including any configured cloud storage.
2. Upload a clear, front-facing document with one visible portrait. Choose the correct category. Resolve any earlier document findings first. After Modules 1–3 pass, select **Open Live Camera**.
3. Read the consent screen. Choose **Request manual review** to continue without a camera or **I consent · Open camera** to enable preflight and preview. Grant browser permission. The server checks the stored document version, then evaluates sampled previews. Center one face with even light and keep the eyes and mouth visible.
4. Choose **Record and verify**. Start facing forward. Turn about 15–20 degrees in the indicated direction and briefly hold, then follow the opposite prompt. Keep the camera stationary. There are three timed prompts in six seconds. Progress measures recording time. Server inference determines completion.
5. Read the reason, quality, passive signal, motion, continuity and frame count in Module 4. A valid research run can show a **provisional cosine**. Human review remains mandatory. An unsuccessful check gives a reason without a fabricated similarity. Retry verification on the same document, or retry screening alone if saving the verdict failed.
6. Check the same version in Vault and the outcome in Reports. An old manual record remains historical. It cannot be rescored without a new capture. An independent document finding may still block screening.

## Install and run

This checkout already has the local models. For a fresh development checkout, use the existing project MySQL, auth, storage and frontend setup from the [README](../README.md). No new runtime package or migration is needed for this feature. The examples assume Python 3.12, Node 24, npm and a local development database. The existing backend startup runs migrations and its seed routine. Use an isolated database for tests.

```sh
npm --prefix frontend ci
npm --prefix backend ci
cd AI
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
mkdir -p face/models
curl -fL https://github.com/yakhyo/face-anti-spoofing/releases/download/weights/MiniFASNetV2.onnx -o face/models/MiniFASNetV2.onnx
# Only needed if the tracked landmark task is absent
test -f face/models/face_landmarker.task || curl -fL https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task -o face/models/face_landmarker.task
.venv/bin/python -c "from insightface.app import FaceAnalysis; FaceAnalysis(name='buffalo_s', providers=['CPUExecutionProvider'])"
.venv/bin/python -c "from face.session import readiness; print(readiness())"
.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
```

Use separate terminals from the repository root for each server.

```sh
AI_SERVICE_URL=http://127.0.0.1:8000 NODE_ENV=development npm --prefix backend run dev
npm --prefix frontend run dev -- --port 5173 --strictPort
curl -fsS http://127.0.0.1:8000/api/v1/face/liveness/readiness
```

No additional secrets are required. Restart the corresponding server after a configuration change. FastAPI validates SHA-256 against `AI/face/calibration/engine_v3.json` for MiniFASNet, the landmark task, and `~/.insightface/models/buffalo_s/{det_500m,w600k_mbf}.onnx`. It warms the models on startup, reuses them per worker and reports missing or incompatible assets. Keep the AI service private on loopback. The Node API provides authentication. Browser-origin rejection on the two internal inference routes is an additional filter, not service authentication.

| Variable | Service | Behavior |
|---|---|---|
| AI_SERVICE_URL | Node | Defaults to http://localhost:8000. Use the IPv4 URL above for a loopback-only server. |
| NODE_ENV | Node | Development and test accept research sessions. Production blocks uncalibrated sessions. |
| DOCSHIELD_LIVENESS_MODEL | Python | Optional absolute override for the pinned MiniFASNet ONNX file. |
| DOCSHIELD_LIVENESS_CALIBRATION | Python | Optional absolute path to a complete versioned profile. Missing, malformed or incompatible overrides disable the service for verification. |
| BIOMETRIC_REPLAY_MINUTES | Node | Replay digest window, default 10 minutes, range 10–1440. |
| BIOMETRIC_STORE_DETAILS | Node | Default stores measured quality and numeric results with the scan. Set to false to omit these measurements from new stored and returned records. Outcome, reason, model, timings and audit context remain. Existing records follow the application's document retention policy. |

## Evidence and models

* SCRFD detects faces. MediaPipe Face Landmarker supplies pose and landmarks. The live gate checks face count, margins, size, lighting, blur, eye and mouth contrast, orientation and centering. Obstruction detection is heuristic. A PDF uses page one.
* The [MiniFASNetV2 ONNX distribution](https://github.com/yakhyo/face-anti-spoofing) uses an Apache-2.0 repository. The [reference implementation](https://github.com/yakhyo/face-anti-spoofing/blob/main/onnx_inference.py) uses an 80×80 BGR crop at 2.7× scale, float inputs and class 1 for live. Its class prediction supplies no validated DocShield cutoff. The [upstream Silent Face evaluation](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/blob/master/README_EN.md) reports 97.8% TPR at 0.00001 FPR for its open-source APK. This cannot establish performance of this ONNX export or webcam pipeline.
* The local research profile requires the 90th percentile of 1 minus the live-class softmax score below 0.5, a centered start within 12°, turns at least 10° from baseline and continuity cosine at least 0.35 against the first and previous face. These are experimental filters. Persistent screen borders and static faces veto comparison. Validated profiles additionally gate glare, periodicity, flat color and texture. Each stage needs three consecutive qualifying samples. The service rejects large pose jumps, gaps and incomplete recordings.
* [InsightFace](https://github.com/deepinsight/insightface/tree/master/python-package) supplies the existing buffalo_s ArcFace embeddings. Its code is MIT and its provided pretrained weights are restricted to non-commercial research. Confirm model rights for any other use. Aligned 112×112 crops yield normalized 512-dimensional vectors. A normalized average of qualifying frontal vectors is compared with exactly one document portrait after all gates. Cosine ranges from −1 to 1. Higher means greater vector similarity. It has no universal identity probability or match threshold. No enrollment or identity search occurs.
* The shipped engine has no calibrated match or mismatch thresholds. Use subject-disjoint training, calibration and held-out evaluation with representative cameras, lighting, demographics, genuine pairs, impostor pairs and attack media. Fit the decision bands and PAD limits against defined error targets, freeze the engine and evaluate on held-out subjects. A future profile must retain the pinned model settings, an independent version, dataset reference, engine `docshield-video-v3`, status `calibrated`, all eight keys in `face.liveness._REQUIRED_LIVENESS_THRESHOLDS` and `minimum_track_cosine`, `match_cosine`, `mismatch_cosine`. The lower mismatch boundary must be below the upper match boundary. Configuration validation cannot establish the provenance of a dataset. Restrict profile writes to trusted operators.

## Request flow

The scanner pauses after document checks. Node checks the owner, organization, user and version, then issues one expiring, single-use nonce with randomized turn order. The browser sends preview JPEGs about 550 ms apart with one request in flight. It records unmirrored WebM after explicit action. FastAPI decodes timestamps and samples around 10 fps. Node checks returned evidence, saves an attempt and audit reference, then the scanner requests a fresh screening bound to that attempt. The latest verdict is suppressed while stale. Missing or uncertain evidence alone adds no fraud points. Only a calibrated LIVE and MATCH can produce VERIFIED. Calibrated mismatch and spoof signals require human review. Service failures cannot clear a document.

Use the existing Bearer token and `x-organization-id` on the Node base `http://localhost:5000/api/v1/documents/{id}`. Examples show selected fields and placeholders. Never share actual tokens, portraits, nonces or recordings in logs.

```http
POST /face-verification/liveness-challenge
Content-Type: application/json

{}
```

```json
{"data":{"livenessChallenge":{"readiness":"research","document":{"ok":true,"count":1,"portrait":"<jpeg data URL>"},"versionId":"<version>","challengeId":"<id>","nonce":"<one-use>","durationSeconds":6,"actions":["CENTER","TURN_RIGHT","TURN_LEFT"],"expiresAt":"<ISO timestamp>"}}}
```

`POST /face-verification/quality` takes multipart field `frame` (JPEG up to 256 KiB), returning `data.quality` with count, ok, reason or measurements. The maximum preview rate is 130 per minute per user. Issuance and submission share a 20 per minute limit. Challenges expire after 45 seconds.

```http
POST /face-verification
Content-Type: application/json

{"livenessChallengeId":"<id>","livenessNonce":"<one-use>","livenessVideoBase64":"data:video/webm;base64,<recording>"}
```

Example from the static-frame test, with identifiers omitted.

```json
{"data":{"faceVerification":{"id":"<attempt>","metadata":{"biometric":{"engine":"docshield-video-v3","active":"INCOMPLETE","passive":"LIVE_CLASS","sampled_face_frames":58,"blurred_frames":2,"face_model":"buffalo_s","reason_code":"STATIC_FACE","liveness":"INCONCLUSIVE","comparison":"NOT_RUN","similarity":null,"outcome":"MANUAL_REVIEW_REQUIRED"}}}}}
```

Alternatively send `{"manualReview":true}` without recording. Submit `POST /screening/run` with `{"faceVerificationId":"<attempt>"}`. Expect `data.screening.metadata.faceVerificationId` to match. Read `GET /face-verification`, `GET /screening` and `GET /risk`. The internal FastAPI endpoints under `/api/v1/face` are `GET /liveness/readiness`, `POST /quality?document=true` (multipart file) and `POST /session` (doc_image, video, challenge_actions_json).

The recording limit is 6 MiB with a 1080p decode ceiling, 360 decoded frames and 5.55–6.5 s duration. The original document limit for this endpoint is 10 MiB. Temporary clip files close and unlink after processing. The browser stops camera tracks and keeps previews in memory until reset or navigation. Node strips portraits, landmarks and embeddings from the stored report. The new audit entry carries IDs, outcome, reason code, duration and engine. Legacy non-null numeric columns use zero for missing values internally. The v3 response uses null for unmeasured similarity and confidence. No score should be inferred from an empty field.

## Test record · 19 December 2026

Run the targeted checks from the repository root. The integration test uses Chrome, Playwright, Vite on 5173, the AI process on 8000, and a migrated local MySQL database with roles. It starts an isolated Express listener, injects fixture storage, uses temporary relational fixtures and rolls them back. It does not call cloud storage or access the physical camera.

```sh
(cd AI && .venv/bin/python -m pytest -q -s tests/test_liveness_server_gate.py tests/test_biometric_session.py)
node --test backend/tests/biometricSession.test.js backend/tests/livenessChallenge.test.js backend/tests/tamperingOutcome.test.js
frontend/node_modules/.bin/tsc --noEmit -p frontend/tsconfig.json
npm --prefix frontend run build
# If Playwright is absent from the test environment
npm --prefix backend install --no-save --package-lock=false playwright
(cd backend && AI_SERVICE_URL=http://127.0.0.1:8000 node tests/biometricBrowser.mjs)
```

23 Python tests and 17 Node tests passed. The Chrome integration, TypeScript and production build passed. Vite warned about large chunks. The local scanner, API health and model readiness returned HTTP 200. The browser exercised the camera and evidence components plus the real client requests. The database fixtures supply earlier modules. Full upload, physical sensor operation and visual inspection of exported PDFs remain untested. The complete database-seeding test suite was not run.

| # | Scenario and expected result | Observation | Result |
|---|---|---|---|
| 1 | Consenting presenter with own ID follows prompts. Expect provisional score if all gates succeed, then review. | Two same-person still pairs scored 0.7792 and 0.6394 in isolation. No live subject trial. | Physical test pending |
| 2 | Different consenting ID. Expect comparison only after successful gates and no automatic clearance in research. | Cross-pair still cosines 0.1144 and 0.1012. No live subject trial. | Physical test pending |
| 3 | Present a print, stationary and moving. Expect no clearance and inspect PAD and motion. | Static digital control blocked. No physical print presented. | Pending |
| 4 | Present a phone image. Expect no clearance and inspect screen veto. | Border veto unit test passed. No handset tested. | Pending |
| 5 | Present a laptop image. Expect no clearance. | No physical display tested. | Pending |
| 6 | Replay a prerecorded video. Expect a reused clip or incomplete challenge to be blocked. | Exact duplicate bytes refused. Browser replay of a static face returned STATIC_FACE. Moving and re-encoded replay untested. | Pass for controls only |
| 7 | Multiple faces must stop capture. | Real detector found two in the multi-face image and rejected it. | Pass on fixture |
| 8 | No face must stop capture. | Zero detections on random image. | Pass on fixture |
| 9 | Poor light should prompt recapture. | Dark face rejected at brightness 9.4. | Pass on fixture |
| 10 | Blurry portrait must stop preflight. | Rejected at sharpness 2.4. | Pass |
| 11 | No document portrait must stop preflight. | Zero faces and no portrait returned. | Pass |
| 12 | Deny camera access. Expect guidance, no capture. | Chrome test injected NotAllowedError after consent and displayed permission guidance. | Pass for browser event |
| 13 | Disconnect camera. Expect retry. | Ended-track event displayed disconnect message and retry reopened preview. | Pass for browser event |
| 14 | Missing or damaged PAD model must block initialization. | Missing asset and integrity errors detected. | Pass |
| 15 | Missing calibration must block clearance. | Absent profile unavailable. Bundled uncalibrated profile research only. Invalid numeric settings rejected. | Pass |
| 16 | Inference failure must remain unavailable. | Injected transport failure persisted VERIFICATION_UNAVAILABLE despite a client PASS claim. | Pass |
| 17 | Submit expired session. Expect refusal. | Expired, replaced and wrong-version challenges refused. | Pass |
| 18 | Repeat a submission. Expect a fresh recording to be required. | Used nonce and identical WebM rejected. No repeated inference. | Pass |
| 19 | Retry after screening. Expect version-specific replacement without re-upload. | Manual review saved first. After browser capture the stale screening was suppressed and a new attempt linked. | Pass |
| 20 | Vault and Reports reflect latest biometric result. | Current-version detail and list APIs agreed on review. Shared evidence component rendered the reason. Full page and PDF visual checks pending. | Pass for data path |

### Measured results and limits

The last browser test used a 512×512 canvas MediaStream showing a single static fixture through Chrome MediaRecorder. A brief blur at 1.7 seconds was excluded. The engine processed 58 clear frames and dropped two. Inference took 1,736 ms, Express verification took 1,754 ms including inference and subsequent screening took 11 ms. Recording itself takes six seconds. These are single local observations. The sustained blur test blocked comparison. A separate controlled pose trace exercised real Buffalo S scoring and mandatory review. That test substitutes pose measurements and cannot establish live-session accuracy. **The passive model alone returned LIVE_CLASS on a still image.** The motion check stopped comparison. Do not rely on the passive result alone.

The isolated ArcFace test cropped the central labeled faces from two live-image fixtures with additional tiny detections. Runtime never discards extra detections to force a score. The four pair scores are smoke checks. They do not measure accuracy. No representative labeled live and attack corpus or successful physical live sequence was available. FAR, FRR, APCER and BPCER are unevaluated. For physical trials record device, lighting, attack medium, expected label, actual outcome, gating reason and latency. Separate capture failures from comparison errors. Report false accepts per impostor attempt, false rejects per genuine attempt and PAD errors per attack type and bona fide presentation on a held-out set.

This is a development demo. Only two turn orders exist. Device label filtering cannot establish camera provenance. Challenge and replay storage is per Node process and resets on restart. A shared atomic store is needed across workers. Re-encoded or adaptive replay, injection, masks and synthetic video can evade the checks. Sustained blur or gaps can still require a retake from a genuine presenter. CUDA was not tested. No certification or operational suitability is asserted. Preserve human review and use consented data only.

## Files changed in this checkout

```text
AI/api/face.py
AI/app.py
AI/face/calibration/engine_v3.json
AI/face/detector.py
AI/face/embedding.py
AI/face/liveness.py
AI/face/session.py
AI/face/verification.py
AI/tests/test_biometric_session.py
AI/tests/test_liveness_server_gate.py
README.md
backend/src/controllers/faceVerification.controller.js
backend/src/repositories/document.repository.js
backend/src/routes/document.routes.js
backend/src/services/ai/aiClient.js
backend/src/services/faceVerification/faceVerification.service.js
backend/src/services/faceVerification/livenessChallenge.service.js
backend/src/services/processingPipeline.service.js
backend/src/services/screening/screening.service.js
backend/src/services/tampering/tamperingOutcome.js
backend/src/services/verification/verificationPipeline.service.js
backend/src/validators/faceVerification.validator.js
backend/src/validators/screening.validator.js
backend/tests/biometricBrowser.mjs
backend/tests/biometricSession.test.js
backend/tests/faceVerification.test.js
docs/module4.md
frontend/src/components/common/BiometricEvidence.tsx
frontend/src/components/common/CameraCapture.tsx
frontend/src/lib/api/faceVerification.api.ts
frontend/src/lib/api/screening.api.ts
frontend/src/lib/evidenceDossier.ts
frontend/src/lib/pdfReportGenerator.ts
frontend/src/pages/Reports/index.tsx
frontend/src/pages/Scanner/index.tsx
frontend/src/pages/Vault/index.tsx
frontend/src/types/index.ts
```
