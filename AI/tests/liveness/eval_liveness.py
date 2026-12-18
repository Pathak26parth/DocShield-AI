"""Evaluate server liveness against a locally supplied labeled video manifest."""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
import sys
import time

AI_ROOT = Path(__file__).resolve().parents[2]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from face.liveness import verify_liveness_challenge


def wilson_interval(successes: int, total: int, z: float = 1.96) -> tuple[float, float] | None:
    if total == 0:
        return None
    rate = successes / total
    denominator = 1 + z * z / total
    center = (rate + z * z / (2 * total)) / denominator
    margin = z * ((rate * (1 - rate) / total + z * z / (4 * total * total)) ** 0.5) / denominator
    return max(0.0, center - margin), min(1.0, center + margin)


def read_manifest(manifest: Path) -> list[dict[str, str]]:
    with manifest.open(newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))
    for index, row in enumerate(rows, start=2):
        row["label"] = row.get("label", "").strip().lower()
        if row["label"] not in {"live", "genuine", "spoof"}:
            raise ValueError(f"manifest line {index}: label must be live, genuine, or spoof")
        if not row.get("video_path") or not row.get("challenge_actions"):
            raise ValueError(f"manifest line {index}: video_path and challenge_actions are required")
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=Path(__file__).with_name("manifest.csv"))
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("liveness_results.csv"))
    args = parser.parse_args()
    rows = read_manifest(args.manifest)
    if not rows:
        print("No labeled recordings found; liveness accuracy is not measurable.")
        return 2

    results = []
    for row in rows:
        video_path = Path(row["video_path"])
        if not video_path.is_absolute():
            video_path = (args.manifest.parent / video_path).resolve()
        actions = json.loads(row["challenge_actions"])
        started = time.perf_counter()
        response = verify_liveness_challenge(video_path, actions)
        elapsed = (time.perf_counter() - started) * 1000
        result = response.get("liveness", {})
        details = result.get("details", result)
        spoof_cues = details.get("spoof_cues") or {}
        results.append({
            "video_path": str(video_path),
            "label": row["label"],
            "attack_type": row.get("attack_type", ""),
            "subject_id": row.get("subject_id", ""),
            "status": result.get("status", "MISSING"),
            "reason_code": result.get("reason_code", ""),
            "spoof_probability": details.get("spoof_probability"),
            "screen_periodicity": spoof_cues.get("screen_periodicity"),
            "screen_border_score": spoof_cues.get("screen_border_score"),
            "glare_fraction": spoof_cues.get("glare_fraction"),
            "flat_color_fraction": spoof_cues.get("flat_color_fraction"),
            "face_texture_variance": spoof_cues.get("face_texture_variance"),
            "challenge_yaw_medians": json.dumps(details.get("challenge_yaw_medians")),
            "latency_ms": round(elapsed, 2),
        })

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)

    calibrated = any(result["status"] in {"PASS", "LIVENESS_FAILED"} for result in results)
    live_rows = [result for result in results if result["label"] in {"live", "genuine"}]
    spoof_rows = [result for result in results if result["label"] == "spoof"]
    inconclusive = sum(result["status"] == "LIVENESS_INCONCLUSIVE" for result in results)
    live_passes = sum(result["status"] == "PASS" for result in live_rows)
    spoof_rejected = sum(result["status"] == "LIVENESS_FAILED" for result in spoof_rows)
    if calibrated:
        gar_ci = wilson_interval(live_passes, len(live_rows))
        srr_ci = wilson_interval(spoof_rejected, len(spoof_rows))
        print(f"Genuine accept rate: {live_passes}/{len(live_rows)} ({live_passes / max(1, len(live_rows)):.3f}), 95% CI={gar_ci}")
        print(f"Spoof reject rate: {spoof_rejected}/{len(spoof_rows)} ({spoof_rejected / max(1, len(spoof_rows)):.3f}), 95% CI={srr_ci}")
    else:
        print("Genuine accept and spoof reject rates: not estimable; calibration is not making decisions.")
    print(f"Inconclusive: {inconclusive}/{len(results)}")
    for attack_type in sorted({row["attack_type"] for row in spoof_rows}):
        group = [row for row in spoof_rows if row["attack_type"] == attack_type]
        rejected = sum(row["status"] == "LIVENESS_FAILED" for row in group)
        print(f"Spoof {attack_type or '(unspecified)'}: {rejected}/{len(group)} rejected; {sum(row['status'] == 'LIVENESS_INCONCLUSIVE' for row in group)} inconclusive")
    print(f"Wrote {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
