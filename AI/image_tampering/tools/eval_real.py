#!/usr/bin/env python3
"""Evaluate labeled document files without mixing variants across source splits.

The default inputs are AI/tests/genuine, AI/tests/tampered, and
AI/tests/regression. A CSV manifest can also supply file, label,
source_doc, split, and input_class columns. This is also useful for running the
existing synthetic generator as a separately labeled smoke dataset.

No calibration is inferred by this script. Without a calibrated detector
artifact, `detector_*_fired` is blank and legacy fires are reported separately.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import copy
import hashlib
import json
import math
import os
import random
import statistics
import sys
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

AI_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = AI_DIR.parent
sys.path.insert(0, str(AI_DIR))

from image_tampering.forensic.pipeline import run_forensic_pipeline_from_file
from image_tampering.forensic.fusion import fuse_signals_full
from image_tampering.forensic.quality import estimate_jpeg_quality
from image_tampering.fusion.config import MODERATE_SIGNAL_THRESHOLD
from image_tampering.tools.run_benchmark import DETECTOR_NAMES

SUPPORTED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp", ".pdf"}
DEFAULT_GENUINE_DIR = AI_DIR / "tests" / "genuine"
DEFAULT_TAMPERED_DIR = AI_DIR / "tests" / "tampered"
DEFAULT_REGRESSION_DIR = AI_DIR / "tests" / "regression"
DEFAULT_CALIBRATION = AI_DIR / "image_tampering" / "calibration" / "detectors_v1.json"
DEFAULT_OUTPUT_DIR = Path("/tmp/docshield-real-evaluation")
DEFAULT_WORKERS = max(1, min(4, os.cpu_count() or 1))
SPLIT_FRACTIONS = {"train": 0.60, "val": 0.20, "test": 0.20}
ABLATION_TARGET_FPR = 0.02


@dataclass(frozen=True)
class Sample:
    path: Path
    label: str
    source_doc: str
    input_class: str
    split: str | None = None
    group: str = ""


def _normalize_label(value: str) -> str:
    label = value.strip().lower()
    if label in {"genuine", "clean", "0", "false"}:
        return "genuine"
    if label in {"tampered", "tamper", "1", "true", "regression"}:
        return "tampered"
    raise ValueError(f"Unsupported sample label {value!r}; use genuine or tampered.")


def _manifest_samples(manifest_path: Path, root_dir: Path | None) -> list[Sample]:
    rows: list[Sample] = []
    with manifest_path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        names = set(reader.fieldnames or [])
        file_key = next((key for key in ("file", "path", "filepath") if key in names), None)
        label_key = next((key for key in ("label", "is_tampered", "folder") if key in names), None)
        if not file_key or not label_key:
            raise ValueError("Manifest must contain `file`/`path` and `label`/`is_tampered` columns.")
        for row in reader:
            raw_value = (row.get(file_key) or "").strip()
            if not raw_value:
                continue
            raw_path = Path(raw_value)
            path = raw_path if raw_path.is_absolute() else (root_dir or manifest_path.parent) / raw_path
            if not path.is_file() or path.suffix.lower() not in SUPPORTED_SUFFIXES:
                continue
            label_value = (row.get(label_key) or "").strip()
            if label_key == "is_tampered":
                label = _normalize_label(label_value)
            else:
                label = _normalize_label(label_value)
            source_doc = (row.get("source_doc") or "").strip() or path.stem
            input_class = (row.get("input_class") or row.get("postprocess") or "").strip()
            if not input_class:
                input_class = "digital_pdf" if path.suffix.lower() == ".pdf" else "unknown"
            split = (row.get("split") or "").strip().lower() or None
            if split not in {None, "train", "val", "validation", "test"}:
                raise ValueError(f"Unsupported split {split!r} for {path.name}.")
            if split == "validation":
                split = "val"
            group = (row.get("group") or "").strip()
            rows.append(Sample(path, label, source_doc, input_class, split, group))
    return rows


def _directory_samples(genuine_dir: Path, tampered_dir: Path, regression_dir: Path) -> list[Sample]:
    rows: list[Sample] = []
    roots = ((genuine_dir, "genuine"), (tampered_dir, "tampered"), (regression_dir, "tampered"))
    for root, label in roots:
        if not root.exists():
            continue
        for path in sorted(candidate for candidate in root.rglob("*") if candidate.is_file() and candidate.suffix.lower() in SUPPORTED_SUFFIXES):
            relative = path.relative_to(root).as_posix()
            input_class = "pdf_unknown" if path.suffix.lower() == ".pdf" else "unknown"
            rows.append(Sample(path, label, path.stem, input_class, None, relative))
    return rows


def _split_sources(samples: list[Sample], seed: int) -> list[Sample]:
    """Assign a stable 60/20/20 split per source unless manifest already did."""
    declared: dict[str, set[str]] = defaultdict(set)
    for sample in samples:
        if sample.split:
            declared[sample.source_doc].add(sample.split)
    inconsistent = {source: splits for source, splits in declared.items() if len(splits) > 1}
    if inconsistent:
        raise ValueError(f"Source documents cross declared splits: {sorted(inconsistent)[:5]}")

    unassigned = sorted({sample.source_doc for sample in samples if not sample.split})
    unassigned.sort(key=lambda source: hashlib.sha256(f"{seed}:{source}".encode()).hexdigest())
    total = len(unassigned)
    train_count = math.floor(total * SPLIT_FRACTIONS["train"])
    val_count = math.floor(total * SPLIT_FRACTIONS["val"])
    split_map = {source: "train" for source in unassigned[:train_count]}
    split_map.update({source: "val" for source in unassigned[train_count:train_count + val_count]})
    split_map.update({source: "test" for source in unassigned[train_count + val_count:]})
    for sample in samples:
        if sample.split:
            split = next(iter(declared[sample.source_doc]))
        else:
            split = split_map[sample.source_doc]
        yield_sample = Sample(sample.path, sample.label, sample.source_doc, sample.input_class, split, sample.group)
        yield yield_sample


def _load_detector_thresholds(path: Path) -> tuple[dict[str, Any] | None, str]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None, "unavailable"
    if not isinstance(payload.get("detectors"), dict):
        return None, "unavailable"
    version = str(payload.get("version") or "unknown")
    if payload.get("status") != "calibrated":
        return None, f"{version}:{payload.get('status', 'uncalibrated')}"
    return payload, version


def _threshold_for(calibration: dict[str, Any] | None, detector: str, input_class: str) -> float | None:
    if not calibration:
        return None
    detector_data = calibration["detectors"].get(detector, {})
    classes = detector_data.get("input_classes", {})
    threshold = classes.get(input_class, classes.get("default", detector_data.get("threshold")))
    try:
        value = float(threshold)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def _attr(obj: Any, key: str, default: Any = None) -> Any:
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _legacy_outcome(result: Any) -> str:
    """Use explicit outcomes and retain a fallback for older pipeline results."""
    explicit = str(_attr(result, "outcome", "")).upper()
    if explicit in {"GENUINE", "SUSPICIOUS", "TAMPERED", "INCONCLUSIVE"}:
        return explicit
    if str(_attr(result, "forensic_status", "RELIABLE")).upper() == "UNRELIABLE":
        return "INCONCLUSIVE"
    risk = str(_attr(_attr(result, "fusion"), "risk_level", "LOW")).upper()
    if risk in {"HIGH", "CRITICAL"}:
        return "TAMPERED"
    if risk == "MEDIUM":
        return "SUSPICIOUS"
    return "GENUINE"


def _compact_regions(result: Any) -> list[dict[str, Any]]:
    rows = []
    signals = _attr(result, "signals")
    for detector in DETECTOR_NAMES:
        signal = _attr(signals, detector)
        for region in (_attr(signal, "regions", []) or []):
            rows.append({
                "detector": detector,
                "x": int(_attr(region, "x", 0)),
                "y": int(_attr(region, "y", 0)),
                "width": int(_attr(region, "width", 0)),
                "height": int(_attr(region, "height", 0)),
                "page": _attr(region, "page", None),
                "score": float(_attr(region, "score", 0.0) or 0.0),
                "severity": str(_attr(region, "severity", "")),
                "reason": str(_attr(region, "reason", "")),
            })
    return rows


def _quality_value(result: Any, name: str) -> Any:
    return _attr(_attr(result, "quality"), name, None)


def _evaluate(sample: Sample, calibration: dict[str, Any] | None, output_dir: Path) -> dict[str, Any]:
    started = time.perf_counter()
    row: dict[str, Any] = {
        "file": sample.path.name,
        "path": sample.group or sample.path.name,
        "label": sample.label,
        "source_doc": sample.source_doc,
        "split": sample.split,
        "input_class": sample.input_class,
        "error": "",
    }
    try:
        result = run_forensic_pipeline_from_file(str(sample.path))
        signals = _attr(result, "signals")
        evidence = _attr(_attr(result, "fusion"), "evidence")
        score = _attr(evidence, "overall_score")
        if score is None:
            score = round(float(_attr(_attr(result, "fusion"), "score", 0.0) or 0.0) * 100)
        row.update({
            "image_width": _attr(_attr(result, "image"), "width"),
            "image_height": _attr(_attr(result, "image"), "height"),
            "image_format": _attr(_attr(result, "image"), "format"),
            "pdf_input_class": _attr(result, "pdf_input_class"),
            "brightness": _quality_value(result, "brightness"),
            "contrast": _quality_value(result, "contrast"),
            "sharpness": _quality_value(result, "sharpness"),
            "blur_detected": _quality_value(result, "blur_detected"),
            "forensic_reliability": _attr(result, "forensic_reliability"),
            "recapture_likelihood": _attr(result, "recapture_likelihood"),
            "semantic_signal_count": len(_attr(result, "semantic_tamper_signals", []) or []),
            "semantic_signals_json": json.dumps([
                {key: signal.get(key) for key in ("code", "field", "severity", "score", "pixel_signal_over_field")}
                for signal in (_attr(result, "semantic_tamper_signals", []) or [])
            ], separators=(",", ":")),
            "fusion_score": int(score),
            "risk_level": _attr(_attr(result, "fusion"), "risk_level", "LOW"),
            "outcome": _legacy_outcome(result),
            "outcome_source": _attr(result, "outcome_source", "legacy_fusion_mapping"),
            "model_probability": _attr(evidence, "model_probability"),
            "top_contributing_signals_json": json.dumps(_attr(evidence, "top_contributing_signals", []) or [], separators=(",", ":")),
            "pdf_forensics_json": json.dumps(_attr(result, "pdf_forensics", []) or [], separators=(",", ":")),
            "latency_ms": (time.perf_counter() - started) * 1000,
        })
        if row["pdf_input_class"]:
            row["input_class"] = row["pdf_input_class"]
        jpeg_quality = None
        if sample.path.suffix.lower() in {".jpg", ".jpeg"}:
            jpeg_quality = estimate_jpeg_quality(sample.path.read_bytes())
        row["jpeg_quality"] = jpeg_quality

        for detector in DETECTOR_NAMES:
            signal = _attr(signals, detector)
            available = bool(_attr(signal, "available", False))
            score_value = _attr(signal, "score") if available else None
            threshold = _threshold_for(calibration, detector, sample.input_class)
            row[f"{detector}_score"] = score_value
            row[f"{detector}_applicable"] = available
            row[f"{detector}_regions"] = len(_attr(signal, "regions", []) or []) if available else 0
            row[f"{detector}_fired"] = (score_value >= threshold) if score_value is not None and threshold is not None else ""
            row[f"{detector}_legacy_fired"] = (score_value * 100 >= MODERATE_SIGNAL_THRESHOLD) if score_value is not None else ""
        regions = _compact_regions(result)
        row["regions_json"] = json.dumps(regions, separators=(",", ":"))
        fusion_regions = _attr(evidence, "fused_regions", []) or []
        row["fused_regions_json"] = json.dumps([
            {"region_id": _attr(region, "region_id"), "bbox": _attr(region, "bbox"),
             "severity": _attr(region, "severity"), "evidence_strength": _attr(region, "evidence_strength"),
             "supporting_signals": _attr(region, "supporting_signals", [])}
            for region in fusion_regions
        ], separators=(",", ":"))
        row["fusion_score_without_detector_json"] = json.dumps({
            detector: _fusion_score_without_detector(result, detector)
            for detector in DETECTOR_NAMES
        }, separators=(",", ":"))
        flagged_genuine = sample.label == "genuine" and row["outcome"] in {"SUSPICIOUS", "TAMPERED"}
        missed_tampered = sample.label == "tampered" and row["outcome"] == "GENUINE"
        if (flagged_genuine or missed_tampered) and _attr(result, "heatmap_overlay_base64"):
            import base64
            heatmap_dir = output_dir / "heatmaps"
            heatmap_dir.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256(f"{sample.label}:{sample.group}:{sample.path.name}".encode()).hexdigest()[:16]
            heatmap_path = heatmap_dir / f"{digest}.png"
            heatmap_path.write_bytes(base64.b64decode(result.heatmap_overlay_base64))
            row["heatmap_path"] = str(heatmap_path)
        else:
            row["heatmap_path"] = ""
        row["error"] = ""
    except Exception as exc:
        row.update({"outcome": "ERROR", "risk_level": "ERROR", "fusion_score": "", "latency_ms": (time.perf_counter() - started) * 1000,
                    "error": f"{type(exc).__name__}: {exc}"})
        for detector in DETECTOR_NAMES:
            row[f"{detector}_score"] = ""
            row[f"{detector}_applicable"] = False
            row[f"{detector}_regions"] = 0
            row[f"{detector}_fired"] = ""
            row[f"{detector}_legacy_fired"] = ""
        row["regions_json"] = "[]"
        row["fused_regions_json"] = "[]"
        row["fusion_score_without_detector_json"] = "{}"
        row["semantic_signals_json"] = "[]"
        row["top_contributing_signals_json"] = "[]"
        row["pdf_forensics_json"] = "[]"
        row["heatmap_path"] = ""
    return row


def _quantile(values: list[float], probability: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * probability
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered[lower]
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower)


def _wilson(successes: int, total: int, z: float = 1.959963984540054) -> list[float] | None:
    if total <= 0:
        return None
    proportion = successes / total
    denominator = 1 + z * z / total
    center = (proportion + z * z / (2 * total)) / denominator
    margin = z * math.sqrt(proportion * (1 - proportion) / total + z * z / (4 * total * total)) / denominator
    return [max(0.0, center - margin), min(1.0, center + margin)]


def _auc(labels: list[int], scores: list[float]) -> float | None:
    positives, negatives = sum(labels), len(labels) - sum(labels)
    if not positives or not negatives:
        return None
    ordered = sorted(range(len(scores)), key=lambda index: scores[index])
    ranks = [0.0] * len(scores)
    position = 0
    while position < len(ordered):
        end = position + 1
        while end < len(ordered) and scores[ordered[end]] == scores[ordered[position]]:
            end += 1
        rank = (position + 1 + end) / 2
        for index in range(position, end):
            ranks[ordered[index]] = rank
        position = end
    positive_rank_sum = sum(ranks[index] for index, label in enumerate(labels) if label)
    return (positive_rank_sum - positives * (positives + 1) / 2) / (positives * negatives)


def _threshold_at_target_fpr(scores: list[float], labels: list[int], target_fpr: float) -> float | None:
    clean_scores = [score for score, label in zip(scores, labels) if label == 0]
    if not clean_scores:
        return None
    allowed_false_positives = math.floor(target_fpr * len(clean_scores))
    above_max = math.nextafter(max(scores), math.inf) if scores else math.inf
    candidates = sorted(set(float(value) for value in scores), reverse=True) + [above_max]
    valid = [
        threshold for threshold in candidates
        if sum(score >= threshold for score in clean_scores) <= allowed_false_positives
    ]
    return min(valid) if valid else above_max


def _fusion_score_from_row(row: dict[str, Any], detector: str | None = None) -> float | None:
    try:
        if detector is None:
            return float(row["fusion_score"])
        ablations = json.loads(row.get("fusion_score_without_detector_json") or "{}")
        return float(ablations[detector])
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        return None


def _score_operating_metrics(
    rows: list[dict[str, Any]],
    detector: str | None,
    threshold: float | None,
) -> dict[str, float | None]:
    if threshold is None:
        return {"roc_auc": None, "test_fpr": None, "test_recall": None}
    valid = [(row, _fusion_score_from_row(row, detector)) for row in rows if not row.get("error")]
    valid = [(row, score) for row, score in valid if score is not None]
    labels = [int(row["label"] == "tampered") for row, _ in valid]
    scores = [float(score) for _, score in valid]
    genuine_scores = [score for score, label in zip(scores, labels) if label == 0]
    tampered_scores = [score for score, label in zip(scores, labels) if label == 1]
    return {
        "roc_auc": _auc(labels, scores),
        "test_fpr": sum(score >= threshold for score in genuine_scores) / len(genuine_scores) if genuine_scores else None,
        "test_recall": sum(score >= threshold for score in tampered_scores) / len(tampered_scores) if tampered_scores else None,
    }


def _fusion_score_without_detector(result: Any, detector: str) -> int:
    original_signals = _attr(result, "signals")
    if original_signals is None:
        evidence = _attr(_attr(result, "fusion"), "evidence")
        return int(_attr(evidence, "overall_score", 0) or 0)
    if hasattr(original_signals, "model_copy"):
        signals = original_signals.model_copy(deep=True)
    else:
        signals = copy.deepcopy(original_signals)
    removed_signal = _attr(signals, detector)
    if removed_signal is not None:
        if isinstance(removed_signal, dict):
            removed_signal["available"] = False
        else:
            removed_signal.available = False
    remaining_regions = [
        region for region in (_attr(result, "regions", []) or [])
        if str(_attr(region, "source", "")).lower() != detector
    ]
    ablated = fuse_signals_full(signals, remaining_regions)
    evidence = _attr(ablated, "evidence")
    return int(_attr(evidence, "overall_score", 0) or 0)


def _cluster_bootstrap_ci(
    rows: list[dict[str, Any]],
    metric,
    seed: int = 20261218,
    iterations: int = 1000,
) -> list[float] | None:
    """Percentile CI resampling source documents, not correlated file variants."""
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if not row.get("error"):
            groups[str(row["source_doc"])].append(row)
    names = sorted(groups)
    if len(names) < 2:
        return None
    rng = random.Random(seed)
    estimates = []
    for _ in range(iterations):
        draw = rng.choices(names, k=len(names))
        sample = [row for name in draw for row in groups[name]]
        estimate = metric(sample)
        if estimate is not None and math.isfinite(estimate):
            estimates.append(float(estimate))
    if len(estimates) < iterations // 2:
        return None
    estimates.sort()
    return [_quantile(estimates, .025), _quantile(estimates, .975)]


def _metric_values(rows: list[dict[str, Any]]) -> dict[str, Any]:
    valid = [row for row in rows if not row.get("error")]
    genuine = [row for row in valid if row["label"] == "genuine"]
    tampered = [row for row in valid if row["label"] == "tampered"]
    false_positives = sum(row["outcome"] in {"SUSPICIOUS", "TAMPERED"} for row in genuine)
    detected = sum(row["outcome"] in {"SUSPICIOUS", "TAMPERED"} for row in tampered)
    labels = [int(row["label"] == "tampered") for row in valid]
    scores = [float(row["fusion_score"]) for row in valid]
    return {
        "sample_count": len(valid),
        "source_document_count": len({row["source_doc"] for row in valid}),
        "genuine_count": len(genuine),
        "tampered_count": len(tampered),
        "genuine_false_positive_rate": false_positives / len(genuine) if genuine else None,
        "tampered_detection_rate": detected / len(tampered) if tampered else None,
        "tampered_inconclusive_rate": sum(row["outcome"] == "INCONCLUSIVE" for row in tampered) / len(tampered) if tampered else None,
        "roc_auc": _auc(labels, scores),
        "mean_latency_ms": statistics.mean(float(row["latency_ms"]) for row in valid) if valid else None,
    }


def _responsible(row: dict[str, Any], threshold: float) -> str:
    details = []
    regions = json.loads(row.get("regions_json") or "[]")
    for detector in DETECTOR_NAMES:
        value = row.get(f"{detector}_score")
        if value in (None, "") or float(value) * 100 < threshold:
            continue
        boxes = [f"p{region['page'] or 1}@({region['x']},{region['y']},{region['width']},{region['height']}) s={region['score']:.2f}"
                 for region in regions if region["detector"] == detector]
        details.append(f"{detector}={float(value):.3f} n={row.get(f'{detector}_regions', 0)} " + ("; ".join(boxes) if boxes else "global/no box"))
    return " | ".join(details) if details else "no detector at legacy fire threshold"


def _summarize(rows: list[dict[str, Any]], calibration_version: str) -> dict[str, Any]:
    errors = [row for row in rows if row.get("error")]
    genuine = [row for row in rows if row["label"] == "genuine" and not row.get("error")]
    tampered = [row for row in rows if row["label"] == "tampered" and not row.get("error")]
    positive_scores = [float(row["fusion_score"]) for row in rows if not row.get("error")]
    labels = [int(row["label"] == "tampered") for row in rows if not row.get("error")]
    scores = [float(row["fusion_score"]) for row in rows if not row.get("error")]
    genuine_flagged = [row for row in genuine if row["outcome"] in {"SUSPICIOUS", "TAMPERED"}]
    tampered_detected = [row for row in tampered if row["outcome"] in {"SUSPICIOUS", "TAMPERED"}]
    summary: dict[str, Any] = {
        "sample_count": len(rows), "genuine_count": len(genuine), "tampered_count": len(tampered),
        "errors": len(errors), "calibration_version": calibration_version,
        "outcome_counts_by_label": {label: dict(Counter(row["outcome"] for row in rows if row["label"] == label)) for label in ("genuine", "tampered")},
        "genuine_false_positive_rate": len(genuine_flagged) / len(genuine) if genuine else None,
        "genuine_false_positive_95ci": _wilson(len(genuine_flagged), len(genuine)),
        "tampered_detection_rate": len(tampered_detected) / len(tampered) if tampered else None,
        "tampered_detection_95ci": _wilson(len(tampered_detected), len(tampered)),
        "tampered_inconclusive_rate": sum(row["outcome"] == "INCONCLUSIVE" for row in tampered) / len(tampered) if tampered else None,
        "roc_auc": _auc(labels, scores),
        "mean_latency_ms": statistics.mean(float(row["latency_ms"]) for row in rows if not row.get("error")) if positive_scores else None,
    }
    summary["metrics_by_split"] = {
        split: _metric_values([row for row in rows if row.get("split") == split])
        for split in ("train", "val", "test")
    }
    summary["metrics_by_input_class"] = {
        input_class: _metric_values([row for row in rows if row.get("input_class") == input_class])
        for input_class in sorted({row.get("input_class", "unknown") for row in rows})
    }
    validation_rows = [row for row in rows if row.get("split") == "val" and not row.get("error")]
    test_rows = [row for row in rows if row.get("split") == "test" and not row.get("error")]

    def ablation_entry(detector: str | None) -> dict[str, Any]:
        validation_scores = [
            score for row in validation_rows
            if (score := _fusion_score_from_row(row, detector)) is not None
        ]
        validation_labels = [
            int(row["label"] == "tampered") for row in validation_rows
            if _fusion_score_from_row(row, detector) is not None
        ]
        threshold = _threshold_at_target_fpr(validation_scores, validation_labels, ABLATION_TARGET_FPR)
        metrics = _score_operating_metrics(test_rows, detector, threshold)

        def bootstrap_metric(metric_name: str):
            return _cluster_bootstrap_ci(
                test_rows,
                lambda sample: _score_operating_metrics(sample, detector, threshold)[metric_name],
            )

        return {
            "validation_threshold": threshold,
            "validation_target_fpr": ABLATION_TARGET_FPR,
            **metrics,
            "roc_auc_source_cluster_95ci": bootstrap_metric("roc_auc"),
            "test_fpr_source_cluster_95ci": bootstrap_metric("test_fpr"),
            "test_recall_source_cluster_95ci": bootstrap_metric("test_recall"),
        }

    full_ablation = ablation_entry(None)
    without_detector = {}
    for detector in DETECTOR_NAMES:
        result_without = ablation_entry(detector)
        result_without["delta_roc_auc_vs_full"] = (
            result_without["roc_auc"] - full_ablation["roc_auc"]
            if result_without["roc_auc"] is not None and full_ablation["roc_auc"] is not None else None
        )
        result_without["delta_test_recall_vs_full"] = (
            result_without["test_recall"] - full_ablation["test_recall"]
            if result_without["test_recall"] is not None and full_ablation["test_recall"] is not None else None
        )
        without_detector[detector] = result_without
    summary["ablation"] = {
        "target_fpr": ABLATION_TARGET_FPR,
        "validation_source_document_count": len({row["source_doc"] for row in validation_rows}),
        "test_source_document_count": len({row["source_doc"] for row in test_rows}),
        "full_fusion": full_ablation,
        "without_detector": without_detector,
    }
    for metric_name, metric_fn in (
        ("genuine_false_positive_rate", lambda sample: _metric_values(sample)["genuine_false_positive_rate"]),
        ("tampered_detection_rate", lambda sample: _metric_values(sample)["tampered_detection_rate"]),
        ("roc_auc", lambda sample: _metric_values(sample)["roc_auc"]),
    ):
        summary[f"{metric_name}_source_cluster_95ci"] = _cluster_bootstrap_ci(rows, metric_fn)
    detector_summary = {}
    for detector in DETECTOR_NAMES:
        genuine_values = [float(row[f"{detector}_score"]) for row in genuine if row.get(f"{detector}_score") not in (None, "")]
        tampered_values = [float(row[f"{detector}_score"]) for row in tampered if row.get(f"{detector}_score") not in (None, "")]
        genuine_applicable = [row for row in genuine if row.get(f"{detector}_score") not in (None, "")]
        tampered_applicable = [row for row in tampered if row.get(f"{detector}_score") not in (None, "")]
        genuine_legacy_fired = sum(row.get(f"{detector}_legacy_fired") is True for row in genuine_applicable)
        tampered_legacy_fired = sum(row.get(f"{detector}_legacy_fired") is True for row in tampered_applicable)
        genuine_calibrated = [row for row in genuine if row.get(f"{detector}_fired") != "" and row.get(f"{detector}_fired") is not None]
        tampered_calibrated = [row for row in tampered if row.get(f"{detector}_fired") != "" and row.get(f"{detector}_fired") is not None]
        detector_summary[detector] = {
            "genuine_mean": statistics.mean(genuine_values) if genuine_values else None,
            "genuine_p95": _quantile(genuine_values, .95), "genuine_p99": _quantile(genuine_values, .99),
            "genuine_applicable_count": len(genuine_applicable),
            "tampered_applicable_count": len(tampered_applicable),
            "genuine_legacy_fire_rate": genuine_legacy_fired / len(genuine_applicable) if genuine_applicable else None,
            "tampered_legacy_fire_rate": tampered_legacy_fired / len(tampered_applicable) if tampered_applicable else None,
            "calibrated_genuine_fire_rate": (sum(row[f"{detector}_fired"] is True for row in genuine_calibrated) / len(genuine_calibrated)) if genuine_calibrated else None,
            "calibrated_tampered_fire_rate": (sum(row[f"{detector}_fired"] is True for row in tampered_calibrated) / len(tampered_calibrated)) if tampered_calibrated else None,
        }
    summary["detectors"] = detector_summary
    summary["split_sample_counts"] = dict(Counter(row["split"] for row in rows))
    summary["input_class_counts"] = {name: dict(Counter(row["outcome"] for row in rows if row["input_class"] == name)) for name in sorted({row["input_class"] for row in rows})}
    summary["flagged_genuine"] = [{"file": row["path"], "outcome": row["outcome"], "responsible": _responsible(row, MODERATE_SIGNAL_THRESHOLD)} for row in genuine_flagged]
    summary["missed_tampered"] = [{"file": row["path"], "outcome": row["outcome"], "responsible": _responsible(row, MODERATE_SIGNAL_THRESHOLD)} for row in tampered if row["outcome"] == "GENUINE"]
    summary["errors_detail"] = [{"file": row["path"], "error": row["error"]} for row in errors]
    return summary


def evaluate(
    genuine_dir: Path = DEFAULT_GENUINE_DIR,
    tampered_dir: Path = DEFAULT_TAMPERED_DIR,
    regression_dir: Path = DEFAULT_REGRESSION_DIR,
    manifest: Path | None = None,
    root_dir: Path | None = None,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    seed: int = 20261218,
    dataset_kind: str = "unspecified",
    workers: int = DEFAULT_WORKERS,
) -> dict[str, Any]:
    calibration, calibration_version = _load_detector_thresholds(DEFAULT_CALIBRATION)
    if manifest:
        samples = _manifest_samples(manifest, root_dir)
    else:
        samples = _directory_samples(genuine_dir, tampered_dir, regression_dir)
    samples = list(_split_sources(samples, seed))
    output_dir.mkdir(parents=True, exist_ok=True)
    print(f"Dataset files: {len(samples)} | calibration: {calibration_version}")
    print("Detector fire rates use calibrated thresholds when available; otherwise only legacy fire rates are populated.")
    rows = []
    worker_count = max(1, min(int(workers), len(samples) or 1))
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        futures = {executor.submit(_evaluate, sample, calibration, output_dir): sample for sample in samples}
        for completed, future in enumerate(as_completed(futures), 1):
            sample = futures[future]
            row = future.result()
            rows.append(row)
            if completed == 1 or completed % 25 == 0 or completed == len(samples):
                print(f"[{completed}/{len(samples)}] completed ({sample.label}/{sample.path.name})", flush=True)

    fields = ["file", "path", "label", "source_doc", "split", "input_class", "image_width", "image_height", "image_format",
              "brightness", "contrast", "sharpness", "blur_detected", "jpeg_quality", "forensic_reliability", "pdf_input_class", "recapture_likelihood",
              "semantic_signal_count", "semantic_signals_json", "fusion_score", "risk_level", "outcome", "outcome_source",
              "model_probability", "top_contributing_signals_json", "pdf_forensics_json", "latency_ms", "heatmap_path"]
    for detector in DETECTOR_NAMES:
        fields.extend((f"{detector}_score", f"{detector}_applicable", f"{detector}_regions", f"{detector}_fired", f"{detector}_legacy_fired"))
    fields.extend(("regions_json", "fused_regions_json", "fusion_score_without_detector_json", "error"))
    csv_path = output_dir / "eval_real.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)

    summary = _summarize(rows, calibration_version)
    summary.update({"dataset_kind": dataset_kind, "dataset_source": "manifest" if manifest else "directory_labels", "genuine_dir": str(genuine_dir), "tampered_dir": str(tampered_dir),
                    "regression_dir": str(regression_dir), "manifest": str(manifest) if manifest else None,
                    "split_seed": seed, "workers": worker_count, "legacy_detector_fire_threshold_score": MODERATE_SIGNAL_THRESHOLD,
                    "csv_path": str(csv_path), "output_dir": str(output_dir)})
    (output_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    _print_summary(summary)
    return summary


def _print_summary(summary: dict[str, Any]) -> None:
    if not summary["sample_count"]:
        print("\nREAL-DATA BASELINE: BLOCKED — no supported images/PDFs found in the requested data folders or manifest.")
        print("Add AI/tests/genuine and AI/tests/tampered (plus AI/tests/regression) or pass --manifest.")
        return
    print("\nBaseline detector scores (genuine rows only; raw score scale is 0..1)")
    print("detector               mean      p95      p99    genuine fire    tampered fire")
    for name, row in summary["detectors"].items():
        fmt = lambda value: "n/a" if value is None else f"{value:.3f}"
        print(f"{name:22s} {fmt(row['genuine_mean']):>7s} {fmt(row['genuine_p95']):>8s} {fmt(row['genuine_p99']):>8s}"
              f" {fmt(row['genuine_legacy_fire_rate']):>14s} {fmt(row['tampered_legacy_fire_rate']):>15s}")
    ablation = summary.get("ablation", {})
    if ablation:
        fmt = lambda value: "n/a" if value is None else f"{value:.3f}"
        full = ablation["full_fusion"]
        print("\nDetector ablation (cutoffs fitted on validation genuine rows; metrics on test split)")
        print(f"{'configuration':24s} {'AUC':>8s} {'test FPR':>10s} {'recall @ 2% FPR':>17s} {'Δ AUC':>9s} {'Δ recall':>10s}")
        print(f"{'full fusion':24s} {fmt(full['roc_auc']):>8s} {fmt(full['test_fpr']):>10s} {fmt(full['test_recall']):>17s} {'—':>9s} {'—':>10s}")
        for detector, result in ablation["without_detector"].items():
            print(f"without {detector:15s} {fmt(result['roc_auc']):>8s} {fmt(result['test_fpr']):>10s} {fmt(result['test_recall']):>17s} "
                  f"{fmt(result['delta_roc_auc_vs_full']):>9s} {fmt(result['delta_test_recall_vs_full']):>10s}")
    print("\nOutcome counts")
    print(json.dumps(summary["outcome_counts_by_label"], indent=2))
    print(f"FPR={summary['genuine_false_positive_rate']} CI95={summary['genuine_false_positive_95ci']} | "
          f"recall={summary['tampered_detection_rate']} CI95={summary['tampered_detection_95ci']} | "
          f"INCONCLUSIVE tampered rate={summary['tampered_inconclusive_rate']} | AUC={summary['roc_auc']} | "
          f"mean latency={summary['mean_latency_ms']}")
    for key in ("flagged_genuine", "missed_tampered"):
        print(f"\n{key}")
        for row in summary[key]:
            print(f"  {row['file']} [{row['outcome']}]: {row['responsible']}")
    print(f"\nCSV: {summary['csv_path']}\nSummary: {summary['output_dir']}/summary.json")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--genuine-dir", type=Path, default=DEFAULT_GENUINE_DIR)
    parser.add_argument("--tampered-dir", type=Path, default=DEFAULT_TAMPERED_DIR)
    parser.add_argument("--regression-dir", type=Path, default=DEFAULT_REGRESSION_DIR)
    parser.add_argument("--manifest", type=Path, default=None)
    parser.add_argument("--root-dir", type=Path, default=None, help="Base directory for relative manifest paths")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--seed", type=int, default=20261218)
    parser.add_argument("--dataset-kind", choices=("real", "synthetic", "smoke", "unspecified"), default="unspecified")
    parser.add_argument("--workers", type=int, default=DEFAULT_WORKERS)
    args = parser.parse_args()
    evaluate(args.genuine_dir, args.tampered_dir, args.regression_dir, args.manifest, args.root_dir, args.output_dir, args.seed, args.dataset_kind, args.workers)


if __name__ == "__main__":
    main()
