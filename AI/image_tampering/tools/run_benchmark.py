#!/usr/bin/env python3
"""Run the split-aware benchmark and save detector-level measurements."""

from __future__ import annotations

import argparse
import csv
import json
import multiprocessing as mp
import os
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
AI_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(AI_DIR))
from image_tampering.tools.benchmark_config import (
    BENCHMARK_DETECTOR_FIRE_THRESHOLD,
    BENCHMARK_MEDIUM_SCORE_THRESHOLD,
    BENCHMARK_TARGET_FPR,
)

REPO_DIR = AI_DIR.parent
DEFAULT_DATA = Path("/tmp/docshield-tampering-benchmark")
DEFAULT_RESULTS = AI_DIR / "image_tampering" / "benchmark_results"
DEFAULT_WORKERS = max(1, min(4, os.cpu_count() or 1))
DETECTOR_NAMES = ("ela", "noise", "copy_move", "splicing", "content_alteration", "text_tampering", "stamp", "metadata", "double_jpeg", "photo_replacement", "recapture", "pdf_forensics")


def _worker(row: dict[str, str]) -> dict[str, Any]:
    sys.path.insert(0, str(AI_DIR))
    from image_tampering.forensic.pipeline import run_forensic_pipeline_from_file
    from image_tampering.fusion.model_features import extract_feature_vector

    started = time.perf_counter()
    path = Path(row["file"])
    if not path.is_absolute():
        path = DATA_DIR / path
    try:
        result = run_forensic_pipeline_from_file(str(path))
        score = result.fusion.evidence.overall_score if result.fusion and result.fusion.evidence else int(round((result.fusion.score or 0.0) * 100))
        signals = {}
        for name in DETECTOR_NAMES:
            signal = getattr(result.signals, name, None)
            signals[name] = {
                "score": signal.score if signal and signal.available else None,
                "regions": len(signal.regions) if signal and signal.available else 0,
                "available": bool(signal and signal.available),
            }
        evidence = result.fusion.evidence
        features = extract_feature_vector(
            result.signals,
            evidence.fused_regions if evidence else [],
            result.image.width,
            result.image.height,
            result.image.format,
            result.forensic_reliability,
            result.signals.semantic_signal_count,
            result.signals.semantic_high_signal_count,
        )
        return {"id": row["file"], "score": score, "risk_level": result.fusion.risk_level or "LOW", "signals": signals,
                "features": features, "model_probability": evidence.model_probability if evidence else None,
                "top_contributing_signals": evidence.top_contributing_signals if evidence else [],
                "latency_ms": (time.perf_counter() - started) * 1000, "error": None}
    except Exception as exc:
        return {"id": row["file"], "score": 0, "risk_level": "ERROR", "signals": {},
                "latency_ms": (time.perf_counter() - started) * 1000, "error": f"{type(exc).__name__}: {exc}"}


DATA_DIR = DEFAULT_DATA


def _auc(labels: list[int], scores: list[float]) -> float | None:
    positives = sum(labels)
    negatives = len(labels) - positives
    if positives == 0 or negatives == 0:
        return None
    order = sorted(range(len(scores)), key=lambda idx: scores[idx])
    ranks = [0.0] * len(scores)
    pos = 0
    while pos < len(order):
        end = pos + 1
        while end < len(order) and scores[order[end]] == scores[order[pos]]:
            end += 1
        average_rank = (pos + 1 + end) / 2
        for k in range(pos, end):
            ranks[order[k]] = average_rank
        pos = end
    rank_sum = sum(ranks[i] for i, y in enumerate(labels) if y)
    return float((rank_sum - positives * (positives + 1) / 2) / (positives * negatives))


def _recall_at_fpr(labels: list[int], scores: list[float], target_fpr: float) -> tuple[float | None, float | None]:
    clean = [score for label, score in zip(labels, scores) if not label]
    if not clean or sum(labels) == 0:
        return None, None
    candidates = sorted(set(scores), reverse=True) + [max(scores) + 1.0]
    allowed_fp = int(np.floor(target_fpr * len(clean)))
    valid = [threshold for threshold in candidates if sum(score >= threshold for score in clean) <= allowed_fp]
    threshold = min(valid) if valid else max(scores) + 1.0
    detected = sum(score >= threshold and label for label, score in zip(labels, scores))
    recall = detected / sum(labels)
    actual_fpr = sum(score >= threshold for score in clean) / len(clean)
    return float(recall), float(threshold)


def _rows_from_csv(labels_path: Path) -> list[dict[str, str]]:
    with labels_path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _summarize(rows: list[dict[str, str]], predictions: dict[str, dict[str, Any]], split: str) -> dict[str, Any]:
    selected = [r for r in rows if r["split"] == split and r["file"] in predictions]
    labels = [int(r["is_tampered"]) for r in selected]
    scores = [float(predictions[r["file"]]["score"]) for r in selected]
    validation_rows = [r for r in rows if r["split"] == "val" and r["file"] in predictions]
    val_recall, val_threshold = _recall_at_fpr(
        [int(r["is_tampered"]) for r in validation_rows],
        [float(predictions[r["file"]]["score"]) for r in validation_rows], BENCHMARK_TARGET_FPR,
    )
    if val_threshold is not None:
        test_tampered = [r for r in selected if r["is_tampered"] == "1"]
        test_clean = [r for r in selected if r["is_tampered"] == "0"]
        test_recall_at_threshold = (
            sum(float(predictions[r["file"]]["score"]) >= val_threshold for r in test_tampered) / len(test_tampered)
            if test_tampered else None
        )
        test_fpr_at_threshold = (
            sum(float(predictions[r["file"]]["score"]) >= val_threshold for r in test_clean) / len(test_clean)
            if test_clean else None
        )
    else:
        test_recall_at_threshold = None
        test_fpr_at_threshold = None
    clean = [r for r in selected if r["is_tampered"] == "0"]
    tampered = [r for r in selected if r["is_tampered"] == "1"]
    matrix: dict[str, dict[str, Any]] = {}
    for row in tampered:
        cell = matrix.setdefault(row["tamper_type"], {}).setdefault(row["postprocess"], {"detected": 0, "total": 0})
        cell["total"] += 1
        cell["detected"] += int(predictions[row["file"]]["score"] >= BENCHMARK_MEDIUM_SCORE_THRESHOLD)
    for by_postprocess in matrix.values():
        for cell in by_postprocess.values():
            cell["detection_rate"] = cell["detected"] / cell["total"] if cell["total"] else None
    fpr = {}
    for row in clean:
        cell = fpr.setdefault(row["postprocess"], {"false_positives": 0, "total": 0})
        cell["total"] += 1
        cell["false_positives"] += int(predictions[row["file"]]["score"] >= BENCHMARK_MEDIUM_SCORE_THRESHOLD)
    for cell in fpr.values():
        cell["rate"] = cell["false_positives"] / cell["total"] if cell["total"] else None
    fire_rates: dict[str, dict[str, dict[str, dict[str, Any]]]] = {}
    for row in selected:
        cell = fire_rates.setdefault(row["tamper_type"], {}).setdefault(row["postprocess"], {name: {"fired": 0, "total": 0} for name in DETECTOR_NAMES})
        pred = predictions[row["file"]]
        for name in DETECTOR_NAMES:
            signal = pred["signals"].get(name, {})
            cell[name]["total"] += 1
            cell[name]["fired"] += int(signal.get("score") is not None and signal["score"] * 100 >= BENCHMARK_DETECTOR_FIRE_THRESHOLD)
    for type_cells in fire_rates.values():
        for cell in type_cells.values():
            for detector_cell in cell.values():
                detector_cell["rate"] = detector_cell["fired"] / detector_cell["total"] if detector_cell["total"] else None
    used = [predictions[r["file"]] for r in selected]
    return {
        "split": split,
        "sample_count": len(selected),
        "errors": sum(bool(p["error"]) for p in used),
        "detection_matrix": matrix,
        "clean_false_positive_rate_by_postprocess": fpr,
        "detector_fire_rate_by_cell": fire_rates,
        "roc_auc": _auc(labels, scores),
        "recall_at_5pct_fpr": test_recall_at_threshold if split == "test" else val_recall,
        "test_fpr_at_validation_operating_threshold": test_fpr_at_threshold if split == "test" else None,
        "validation_operating_threshold": val_threshold,
        "validation_recall_at_target_fpr": val_recall,
        "average_latency_ms": float(np.mean([p["latency_ms"] for p in used])) if used else None,
        "scores": {r["file"]: predictions[r["file"]]["score"] for r in selected},
    }


def run_benchmark(data_dir: Path = DEFAULT_DATA, results_dir: Path = DEFAULT_RESULTS, split: str = "all", workers: int = DEFAULT_WORKERS) -> dict[str, Any]:
    global DATA_DIR
    DATA_DIR = data_dir.resolve()
    rows = _rows_from_csv(DATA_DIR / "labels.csv")
    to_run = [r for r in rows if split == "all" or r["split"] == split or (split == "test" and r["split"] == "val")]
    predictions_path = results_dir / "sample_scores.json"
    predictions_path.parent.mkdir(parents=True, exist_ok=True)
    existing = {}
    if predictions_path.exists():
        try:
            existing = json.loads(predictions_path.read_text())
        except (OSError, json.JSONDecodeError):
            existing = {}
    missing = [r for r in to_run if r["file"] not in existing]
    print(f"Analyzing {len(missing)} samples with {workers} workers (split={split})", flush=True)
    if missing:
        with mp.Pool(processes=workers) as pool:
            for idx, pred in enumerate(pool.imap_unordered(_worker, missing), start=1):
                existing[pred["id"]] = pred
                if idx % 20 == 0 or idx == len(missing):
                    predictions_path.write_text(json.dumps(existing, indent=2))
                    print(f"  completed {idx}/{len(missing)}", flush=True)
    predictions_path.write_text(json.dumps(existing, indent=2))
    summaries = {name: _summarize(rows, existing, name) for name in ("train", "val", "test") if split == "all" or name == split or (split == "test" and name == "val")}
    result = {"benchmark": "synthetic_source_document_split_v1", "target_fpr": BENCHMARK_TARGET_FPR, "detector_fire_threshold": BENCHMARK_DETECTOR_FIRE_THRESHOLD,
              "data_dir": str(DATA_DIR), "sample_count": len(rows), "source_document_count": len({r["source_doc"] for r in rows}), "splits": summaries}
    results_dir.mkdir(parents=True, exist_ok=True)
    out_path = results_dir / ("baseline.json" if split == "all" else f"{split}.json")
    out_path.write_text(json.dumps(result, indent=2))
    report = summaries.get("test") or summaries.get(split)
    print(f"\nTEST detection matrix (MEDIUM or higher; n={report['sample_count'] if report else 0})")
    if report:
        for tamper_type, cells in report["detection_matrix"].items():
            print(f"{tamper_type:18s} " + " | ".join(f"{post}: {cell['detected']}/{cell['total']} ({cell['detection_rate']:.1%})" for post, cell in cells.items()))
        print(f"TEST FPR max by postprocess: {max((v['rate'] or 0) for v in report['clean_false_positive_rate_by_postprocess'].values()):.1%}")
        print(f"TEST ROC AUC: {report['roc_auc']} | Recall at validation 5% FPR: {report['recall_at_5pct_fpr']} | Test FPR at that threshold: {report.get('test_fpr_at_validation_operating_threshold')} | Avg latency: {report['average_latency_ms']:.1f} ms")
    print(f"Saved {out_path}")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--results-dir", type=Path, default=DEFAULT_RESULTS)
    parser.add_argument("--split", choices=("all", "train", "val", "test"), default="all")
    parser.add_argument("--workers", type=int, default=DEFAULT_WORKERS)
    args = parser.parse_args()
    run_benchmark(args.data_dir, args.results_dir, args.split, max(1, args.workers))


if __name__ == "__main__":
    main()
