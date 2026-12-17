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
    FUSION_TRAIN_SEED,
)

DEFAULT_DATA_DIR = Path("/tmp/docshield-tampering-benchmark")
DEFAULT_PREDICTIONS = Path("/tmp/docshield-fusion-training/sample_scores.json")
DEFAULT_OUTPUT = AI_DIR / "image_tampering" / "calibration" / FUSION_MODEL_FILENAME


def _rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _auc(labels: np.ndarray, scores: np.ndarray) -> float:
    return float(roc_auc_score(labels, scores))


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


def _group_oof_scores(factory, matrix: np.ndarray, labels: np.ndarray, groups: np.ndarray) -> np.ndarray:
    split_count = min(FUSION_CV_SPLITS, len(set(groups)))
    splitter = GroupKFold(n_splits=split_count)
    scores = np.zeros(len(labels), dtype=float)
    for train_idx, held_idx in splitter.split(matrix, labels, groups):
        estimator = factory()
        estimator.fit(matrix[train_idx], labels[train_idx])
        scores[held_idx] = _raw_score(estimator, matrix[held_idx])
    return scores


def _calibrator(oof_scores: np.ndarray, labels: np.ndarray) -> dict[str, float]:
    platt = LogisticRegression(C=FUSION_PLATT_C, max_iter=FUSION_LOGISTIC_MAX_ITER, random_state=FUSION_TRAIN_SEED)
    platt.fit(oof_scores.reshape(-1, 1), labels)
    return {"coefficient": float(platt.coef_[0][0]), "intercept": float(platt.intercept_[0])}


def _sigmoid(values: np.ndarray) -> np.ndarray:
    clipped = np.clip(values, -FUSION_LOGIT_CLAMP, FUSION_LOGIT_CLAMP)
    return 1.0 / (1.0 + np.exp(-clipped))


def _operating_threshold(probabilities: np.ndarray, labels: np.ndarray) -> float:
    clean_scores = probabilities[labels == 0]
    allowed_fp = math.floor(FUSION_TARGET_FPR * len(clean_scores))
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


def train(data_dir: Path, predictions_path: Path, output_path: Path, dataset_kind: str = "auto") -> dict[str, Any]:
    rows = _rows(data_dir / "labels.csv")
    predictions = json.loads(predictions_path.read_text(encoding="utf-8"))
    train_rows = [row for row in rows if row["split"] == "train" and row["file"] in predictions]
    validation_rows = [row for row in rows if row["split"] == "val" and row["file"] in predictions]
    if not train_rows or not validation_rows:
        raise ValueError("Training and validation feature rows are required.")

    observed_kinds = {str(row.get("dataset_kind") or "unknown").strip().lower() for row in train_rows + validation_rows}
    if dataset_kind == "auto":
        dataset_kind = next(iter(observed_kinds)) if len(observed_kinds) == 1 else "mixed"
    if dataset_kind == "real" and "synthetic" in observed_kinds:
        raise ValueError("A dataset containing synthetic rows cannot be declared real.")

    feature_names = list(train_rows[0].get("_feature_names", []))
    if not feature_names:
        feature_names = list(predictions[train_rows[0]["file"]]["features"].keys())
    x_train = np.asarray([[predictions[row["file"]]["features"].get(name, 0.0) for name in feature_names] for row in train_rows], dtype=float)
    y_train = np.asarray([int(row["is_tampered"]) for row in train_rows], dtype=int)
    groups = np.asarray([row["source_doc"] for row in train_rows])
    x_val = np.asarray([[predictions[row["file"]]["features"].get(name, 0.0) for name in feature_names] for row in validation_rows], dtype=float)
    y_val = np.asarray([int(row["is_tampered"]) for row in validation_rows], dtype=int)

    candidates = {
        "logistic_regression": _make_logistic,
        "gradient_boosting": _make_gradient_boosting,
    }
    fitted: dict[str, Any] = {}
    validation_auc: dict[str, float] = {}
    for name, factory in candidates.items():
        estimator = factory()
        estimator.fit(x_train, y_train)
        fitted[name] = estimator
        validation_auc[name] = _auc(y_val, _raw_score(estimator, x_val))
    selected_name = max(validation_auc, key=validation_auc.get)
    selected_factory = candidates[selected_name]
    selected_estimator = fitted[selected_name]

    oof_scores = _group_oof_scores(selected_factory, x_train, y_train, groups)
    calibration = _calibrator(oof_scores, y_train)
    validation_probabilities = _sigmoid(
        calibration["coefficient"] * _raw_score(selected_estimator, x_val) + calibration["intercept"]
    )
    threshold = _operating_threshold(validation_probabilities, y_val)
    clean_validation_probabilities = validation_probabilities[y_val == 0]
    low_score_reference = float(np.median(clean_validation_probabilities)) if len(clean_validation_probabilities) else 0.0
    false_positives = int(np.sum(validation_probabilities[y_val == 0] >= threshold))
    clean_count = int(np.sum(y_val == 0))

    if selected_name == "logistic_regression":
        base_model = _export_linear(selected_estimator)
    else:
        base_model = _export_gradient_boosting(selected_estimator)
    model = {
        "version": FUSION_MODEL_VERSION,
        "calibration_status": "calibrated" if dataset_kind == "real" else "uncalibrated",
        "dataset_kind": dataset_kind,
        "selected_estimator": selected_name,
        "feature_names": feature_names,
        "base_model": base_model,
        "calibration": calibration,
        "operating_threshold": threshold,
        "low_score_reference_probability": low_score_reference,
        "target_fpr": FUSION_TARGET_FPR,
        "validation": {
            "sample_count": len(validation_rows),
            "roc_auc_by_estimator": validation_auc,
            "selected_false_positives": false_positives,
            "selected_clean_count": clean_count,
        },
        "training": {"sample_count": len(train_rows), "source_document_count": len(set(groups))},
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
    args = parser.parse_args()
    model = train(args.data_dir, args.predictions, args.output, args.dataset_kind)
    print(json.dumps({
        "version": model["version"],
        "calibration_status": model["calibration_status"],
        "dataset_kind": model["dataset_kind"],
        "selected_estimator": model["selected_estimator"],
        "validation": model["validation"],
        "operating_threshold": model["operating_threshold"],
        "saved": str(args.output),
    }, indent=2))


if __name__ == "__main__":
    main()
