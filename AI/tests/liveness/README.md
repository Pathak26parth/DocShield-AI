# Liveness validation corpus

There are no labeled live or presentation attack recordings in this checkout.
In particular, no webcam capture or physical print/phone attack samples were
created or represented as test data. The runtime calibration is therefore
`uncalibrated`, and a submitted challenge cannot produce a liveness PASS.

To add a local, non-committed corpus:

1. Save one 2–4 second recording per attempt under `recordings/` (the directory
   and common video formats are git-ignored).
2. Add one row per recording to `manifest.csv`. Use a stable `subject_id` so
   genuine recordings from the same person stay together when splitting data.
3. Capture genuine attempts under varied lighting and device positions, plus
   separate print, phone-screen photo, cartoon-on-screen, replayed-video, and
   hand-moved/rotated-photo attack classes.
4. Run `python AI/tests/liveness/eval_liveness.py`. Keep subjects disjoint
   between calibration and held-out evaluation. The script reports raw PAD and
   recapture features, outcome counts, and attack-specific rates only when a
   calibrated decision is available. INCONCLUSIVE samples are reported
   separately and are never counted as passes or spoof rejections.
5. Review each attack class and the genuine accept rate before producing a new
   versioned calibration file. Do not set `status` to `calibrated` by hand.

`manifest.csv` columns:

`video_path,label,attack_type,subject_id,challenge_actions`

`label` is `live` or `spoof`; `challenge_actions` is a JSON array such as
`["CENTER","TURN_LEFT","TURN_RIGHT"]`. This folder intentionally contains
no example biometric media.
