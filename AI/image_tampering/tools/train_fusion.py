#!/usr/bin/env python3
"""Train, select, calibrate, and export portable learned fusion from split data."""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

AI_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(AI_DIR))
from image_tampering.fusion.learning_config import (
    FUSION_CV_SPLITS,
    FUSION_GB_ESTIMATORS,
    FUSION_GB_LEARNING_RATE,
    FUSION_GB_MAX_DEPTH,
    FUSION_GB_MIN_LEAF,
    FUSION_LOGISTIC_C,
    FUSION_LOGISTIC_MAX_ITER,
    FUSION_PLATT_C,
    FUSION_NUMERIC_EPSILON,
    FUSION_THRESHOLD_ABOVE_MAX,
    FUSION_LOGIT_CLAMP,
    FUSION_MODEL_FILENAME,
    FUSION_MODEL_VERSION,
    FUSION_TARGET_FPR,
    FUSION_SUSPICIOUS_TARGET_FPR,
    FUSION_TRAIN_SEED,
)

DEFAULT_DATA_DIR = Path("/tmp/docshield-tampering-benchmark")
DEFAULT_PREDICTIONS = Path("/tmp/docshield-fusion-training/sample_scores.json")
DEFAULT_OUTPUT = AI_DIR / "image_tampering" / "calibration" / FUSION_MODEL_FILENAME


def _rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _auc(labels: np.ndarray, scores: np.ndarray, sample_weight: np.ndarray | None = None) -> float:
    return float(roc_auc_score(labels, scores, sample_weight=sample_weight))


def _make_logistic():
    return make_pipeline(
        StandardScaler(),
        LogisticRegression(C=FUSION_LOGISTIC_C, max_iter=FUSION_LOGISTIC_MAX_ITER, random_state=FUSION_TRAIN_SEED),
    )


def _make_gradient_boosting():
    return GradientBoostingClassifier(
        n_estimators=FUSION_GB_ESTIMATORS,
        learning_rate=FUSION_GB_LEARNING_RATE,
        max_depth=FUSION_GB_MAX_DEPTH,
        min_samples_leaf=FUSION_GB_MIN_LEAF,
        random_state=FUSION_TRAIN_SEED,
    )


def _raw_score(estimator, matrix: np.ndarray) -> np.ndarray:
    if hasattr(estimator, "decision_function"):
        return np.asarray(estimator.decision_function(matrix), dtype=float)
    probabilities = np.clip(estimator.predict_proba(matrix)[:, 1], FUSION_NUMERIC_EPSILON, 1 - FUSION_NUMERIC_EPSILON)
    return np.log(probabilities / (1 - probabilities))


def _fit(estimator, matrix: np.ndarray, labels: np.ndarray, sample_weight: np.ndarray | None = None) -> None:
    if sample_weight is None:
        estimator.fit(matrix, labels)
    elif hasattr(estimator, "steps"):
        estimator.fit(matrix, labels, logisticregression__sample_weight=sample_weight)
    else:
        estimator.fit(matrix, labels, sample_weight=sample_weight)


def _group_oof_scores(
    factory,
    matrix: np.ndarray,
    labels: np.ndarray,
    groups: np.ndarray,
    sample_weight: np.ndarray | None = None,
) -> np.ndarray:
    split_count = min(FUSION_CV_SPLITS, len(set(groups)))
    splitter = GroupKFold(n_splits=split_count)
    scores = np.zeros(len(labels), dtype=float)
    for train_idx, held_idx in splitter.split(matrix, labels, groups):
        estimator = factory()
        fold_weights = sample_weight[train_idx] if sample_weight is not None else None
        _fit(estimator, matrix[train_idx], labels[train_idx], fold_weights)
        scores[held_idx] = _raw_score(estimator, matrix[held_idx])
    return scores


def _calibrator(
    oof_scores: np.ndarray,
    labels: np.ndarray,
    sample_weight: np.ndarray | None = None,
) -> dict[str, float]:
    platt = LogisticRegression(C=FUSION_PLATT_C, max_iter=FUSION_LOGISTIC_MAX_ITER, random_state=FUSION_TRAIN_SEED)
    platt.fit(oof_scores.reshape(-1, 1), labels, sample_weight=sample_weight)
    return {"coefficient": float(platt.coef_[0][0]), "intercept": float(platt.intercept_[0])}


def _sigmoid(values: np.ndarray) -> np.ndarray:
    clipped = np.clip(values, -FUSION_LOGIT_CLAMP, FUSION_LOGIT_CLAMP)
    return 1.0 / (1.0 + np.exp(-clipped))


def _operating_threshold(probabilities: np.ndarray, labels: np.ndarray, target_fpr: float) -> float | None:
    clean_scores = probabilities[labels == 0]
    if not len(clean_scores):
        return None
    allowed_fp = math.floor(target_fpr * len(clean_scores))
    candidates = sorted(set(float(value) for value in probabilities), reverse=True) + [FUSION_THRESHOLD_ABOVE_MAX]
    valid = [threshold for threshold in candidates if int(np.sum(clean_scores >= threshold)) <= allowed_fp]
    return min(valid) if valid else FUSION_THRESHOLD_ABOVE_MAX


def _export_linear(estimator) -> dict[str, Any]:
    scaler, classifier = estimator.steps[0][1], estimator.steps[1][1]
    scaled_coef = classifier.coef_[0]
    coefficients = scaled_coef / scaler.scale_
    intercept = float(classifier.intercept_[0] - np.sum(scaled_coef * scaler.mean_ / scaler.scale_))
    return {"kind": "linear", "coefficients": coefficients.tolist(), "intercept": intercept}


def _export_gradient_boosting(estimator) -> dict[str, Any]:
    trees = []
    for tree_estimator in estimator.estimators_[:, 0]:
        tree = tree_estimator.tree_
        trees.append({
            "children_left": tree.children_left.astype(int).tolist(),
            "children_right": tree.children_right.astype(int).tolist(),
            "feature": tree.feature.astype(int).tolist(),
            "threshold": tree.threshold.astype(float).tolist(),
            "leaf_values": tree.value[:, 0, 0].astype(float).tolist(),
        })
    prior = float(estimator.init_.class_prior_[1])
    initial_logit = math.log(max(prior, FUSION_NUMERIC_EPSILON) / max(1.0 - prior, FUSION_NUMERIC_EPSILON))
    return {
        "kind": "gradient_boosting",
        "initial_logit": initial_logit,
        "learning_rate": float(estimator.learning_rate),
        "trees": trees,
        "feature_importances": estimator.feature_importances_.astype(float).tolist(),
    }


def train(
    data_dir: Path,
    predictions_path: Path,
    output_path: Path,
    dataset_kind: str = "auto",
    synthetic_weight: float = 0.2,
) -> dict[str, Any]:
    if not 0.0 < synthetic_weight < 1.0:
        raise ValueError("Synthetic sample weight must be greater than 0 and less than 1.")
    rows = _rows(data_dir / "labels.csv")
    predictions = json.loads(predictions_path.read_text(encoding="utf-8"))
    train_rows = [row for row in rows if row["split"] == "train" and row["file"] in predictions]
    validation_rows = [row for row in rows if row["split"] == "val" and row["file"] in predictions]
    if not train_rows or not validation_rows:
        raise ValueError("Training and validation feature rows are required.")

    def row_kind(row: dict[str, str]) -> str:
        observed = str(row.get("dataset_kind") or "").strip().lower()
        if observed in {"real", "synthetic"}:
            return observed
        if dataset_kind in {"real", "synthetic"}:
            return dataset_kind
        return "unknown"

    train_kinds = np.asarray([row_kind(row) for row in train_rows])
    validation_kinds = np.asarray([row_kind(row) for row in validation_rows])
    observed_kinds = set(train_kinds) | set(validation_kinds)
    if dataset_kind == "auto":
        known_kinds = observed_kinds - {"unknown"}
        if len(known_kinds) == 1 and "unknown" not in observed_kinds:
            dataset_kind = next(iter(known_kinds))
        elif known_kinds:
            dataset_kind = "mixed"
        else:
            dataset_kind = "unknown"
    if dataset_kind == "real" and "synthetic" in observed_kinds:
        raise ValueError("A dataset containing synthetic rows cannot be declared real.")

    feature_names = list(train_rows[0].get("_feature_names", []))
    if not feature_names:
        feature_names = list(predictions[train_rows[0]["file"]]["features"].keys())
    x_train = np.asarray([[predictions[row["file"]]["features"].get(name, 0.0) for name in feature_names] for row in train_rows], dtype=float)
    y_train = np.asarray([int(row["is_tampered"]) for row in train_rows], dtype=int)
    groups = np.asarray([row["source_doc"] for row in train_rows])
    train_weights = np.asarray([synthetic_weight if kind == "synthetic" else 1.0 for kind in train_kinds], dtype=float)
    x_val = np.asarray([[predictions[row["file"]]["features"].get(name, 0.0) for name in feature_names] for row in validation_rows], dtype=float)
    y_val = np.asarray([int(row["is_tampered"]) for row in validation_rows], dtype=int)
    real_validation_mask = validation_kinds == "real"
    real_validation_has_both_classes = np.any(real_validation_mask) and len(set(y_val[real_validation_mask].tolist())) == 2
    validation_selection_mask = real_validation_mask if real_validation_has_both_classes else np.ones(len(validation_rows), dtype=bool)
    if len(set(y_val[validation_selection_mask].tolist())) != 2:
        raise ValueError("Validation needs both genuine and tampered rows to compare AUC.")
    validation_weights = np.asarray([synthetic_weight if kind == "synthetic" else 1.0 for kind in validation_kinds], dtype=float)

    candidates = {
        "logistic_regression": _make_logistic,
        "gradient_boosting": _make_gradient_boosting,
    }
    fitted: dict[str, Any] = {}
    validation_auc: dict[str, float] = {}
    for name, factory in candidates.items():
        estimator = factory()
        _fit(estimator, x_train, y_train, train_weights)
        fitted[name] = estimator
        validation_auc[name] = _auc(
            y_val[validation_selection_mask],
            _raw_score(estimator, x_val)[validation_selection_mask],
            validation_weights[validation_selection_mask] if not real_validation_has_both_classes else None,
        )
    selected_name = max(validation_auc, key=validation_auc.get)
    selected_factory = candidates[selected_name]
    selected_estimator = fitted[selected_name]

    oof_scores = _group_oof_scores(selected_factory, x_train, y_train, groups, train_weights)
    calibration = _calibrator(oof_scores, y_train, train_weights)
    validation_probabilities = _sigmoid(
        calibration["coefficient"] * _raw_score(selected_estimator, x_val) + calibration["intercept"]
    )
    real_validation_labels = y_val[real_validation_mask]
    real_validation_probabilities = validation_probabilities[real_validation_mask]
    thresholds = {
        "suspicious": _operating_threshold(real_validation_probabilities, real_validation_labels, FUSION_SUSPICIOUS_TARGET_FPR),
        "tampered": _operating_threshold(real_validation_probabilities, real_validation_labels, FUSION_TARGET_FPR),
    }
    can_calibrate = (
        dataset_kind in {"real", "mixed"}
        and np.any(train_kinds == "real")
        and np.any(real_validation_mask)
        and len(set(real_validation_labels.tolist())) == 2
        and thresholds["suspicious"] is not None
        and thresholds["tampered"] is not None
    )
    if not can_calibrate:
        thresholds = {"suspicious": None, "tampered": None}
    threshold = thresholds["tampered"]
    clean_validation_probabilities = real_validation_probabilities[real_validation_labels == 0]
    low_score_reference = float(np.median(clean_validation_probabilities)) if len(clean_validation_probabilities) else 0.0
    false_positives = int(np.sum(real_validation_probabilities[real_validation_labels == 0] >= threshold)) if threshold is not None else None
    clean_count = int(np.sum(real_validation_labels == 0))

    if selected_name == "logistic_regression":
        base_model = _export_linear(selected_estimator)
    else:
        base_model = _export_gradient_boosting(selected_estimator)
    model = {
        "version": FUSION_MODEL_VERSION,
        "calibration_status": "calibrated" if can_calibrate else "uncalibrated",
        "dataset_kind": dataset_kind,
        "selected_estimator": selected_name,
        "feature_names": feature_names,
        "base_model": base_model,
        "calibration": calibration,
        "operating_threshold": threshold if threshold is not None else FUSION_THRESHOLD_ABOVE_MAX,
        "outcome_thresholds": thresholds,
        "low_score_reference_probability": low_score_reference,
        "target_fpr": {"suspicious": FUSION_SUSPICIOUS_TARGET_FPR, "tampered": FUSION_TARGET_FPR},
        "validation": {
            "sample_count": len(validation_rows),
            "real_sample_count": int(np.sum(real_validation_mask)),
            "selection_dataset_kind": "real" if real_validation_has_both_classes else "mixed_or_synthetic_provisional",
            "roc_auc_by_estimator": validation_auc,
            "selected_false_positives": false_positives,
            "selected_clean_count": clean_count,
        },
        "training": {
            "sample_count": len(train_rows),
            "real_sample_count": int(np.sum(train_kinds == "real")),
            "synthetic_sample_count": int(np.sum(train_kinds == "synthetic")),
            "synthetic_sample_weight": synthetic_weight,
            "source_document_count": len(set(groups)),
        },
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(model, indent=2), encoding="utf-8")
    return model


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--predictions", type=Path, default=DEFAULT_PREDICTIONS)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--dataset-kind", choices=("auto", "real", "synthetic", "mixed", "unknown"), default="auto")
    parser.add_argument("--synthetic-weight", type=float, default=0.2, help="Training weight for synthetic rows (0 < weight < 1).")
    args = parser.parse_args()
    model = train(args.data_dir, args.predictions, args.output, args.dataset_kind, args.synthetic_weight)
    print(json.dumps({
        "version": model["version"],
        "calibration_status": model["calibration_status"],
        "dataset_kind": model["dataset_kind"],
        "selected_estimator": model["selected_estimator"],
        "validation": model["validation"],
        "operating_threshold": model["operating_threshold"],
        "outcome_thresholds": model["outcome_thresholds"],
        "saved": str(args.output),
    }, indent=2))


if __name__ == "__main__":
    main()
