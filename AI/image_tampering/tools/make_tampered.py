#!/usr/bin/env python3
"""Create a reproducible, source-document-split synthetic tampering corpus."""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

AI_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(AI_DIR))
from image_tampering.tools import benchmark_config as cfg

REPO_DIR = AI_DIR.parent
DEFAULT_OUTPUT = Path("/tmp/docshield-tampering-benchmark")
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp"}


def _source_paths() -> list[Path]:
    roots = [AI_DIR / "image_tampering" / "samples" / "clean", AI_DIR / "tests" / "samples"]
    # The checkout's test fixtures live in sample_faces; select document-like inputs only.
    face_samples = AI_DIR / "tests" / "sample_faces"
    selected_names = {"passport1.jpg", "passport2.jpg", "person_a_doc.jpg", "person_b_doc.jpg"}
    paths = [p for root in roots if root.exists() for p in root.rglob("*") if p.suffix.lower() in IMAGE_SUFFIXES]
    if face_samples.exists():
        paths.extend(p for p in face_samples.iterdir() if p.name in selected_names)
    return sorted(set(paths))


def _read_rgb(path: Path) -> np.ndarray:
    image = Image.open(path).convert("RGB")
    if max(image.size) > cfg.MAX_SOURCE_DIM:
        scale = cfg.MAX_SOURCE_DIM / max(image.size)
        image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS)
    return np.asarray(image)


def _random_box(width: int, height: int, rng: random.Random, fw: float, fh: float) -> tuple[int, int, int, int]:
    box_w = min(width - 2, max(cfg.MIN_EDIT_DIM, int(width * fw)))
    box_h = min(height - 2, max(cfg.MIN_EDIT_DIM, int(height * fh)))
    x = rng.randint(1, max(1, width - box_w - 1))
    y = rng.randint(1, max(1, height - box_h - 1))
    return x, y, box_w, box_h


def _font(size: int) -> ImageFont.ImageFont:
    candidates = [
        Path("/System/Library/Fonts/Supplemental/Arial.ttf"),
        Path("/Library/Fonts/Arial.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size=size)
    return ImageFont.load_default()


def _text_replace(rgb: np.ndarray, rng: random.Random) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]]:
    h, w = rgb.shape[:2]
    x, y, bw, bh = _random_box(w, h, rng, cfg.TEXT_REGION_FRACTION_X, cfg.TEXT_REGION_FRACTION_Y)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    mask = np.zeros((h, w), np.uint8)
    margin = max(2, min(bw, bh) // 12)
    cv2.rectangle(mask, (x + margin, y + margin), (x + bw - margin, y + bh - margin), 255, -1)
    repaired = cv2.inpaint(bgr, mask, cfg.INPAINT_RADIUS, cv2.INPAINT_TELEA)
    repaired_rgb = cv2.cvtColor(repaired, cv2.COLOR_BGR2RGB)
    roi = rgb[max(0, y - margin):min(h, y + bh + margin), max(0, x - margin):min(w, x + bw + margin)]
    dark = np.percentile(roi.reshape(-1, 3), 20, axis=0) if roi.size else np.array([35, 35, 35])
    ink = tuple(int(v) for v in np.clip(dark, 0, 190))
    canvas = Image.fromarray(repaired_rgb)
    draw = ImageDraw.Draw(canvas)
    replacement = rng.choice(("2031", "58391", "KUMAR", "12/08/31", "A7319"))
    font_size = max(8, int(bh * 0.58))
    draw.text((x + margin, y + margin), replacement, fill=ink, font=_font(font_size))
    overlay = np.asarray(canvas)
    alpha = np.zeros((bh, bw), dtype=np.float32)
    alpha_mask = mask[y:y + bh, x:x + bw] > 0
    alpha[alpha_mask] = 1.0
    kernel = cfg.FEATHER_KERNEL if cfg.FEATHER_KERNEL % 2 else cfg.FEATHER_KERNEL + 1
    alpha = cv2.GaussianBlur(alpha, (kernel, kernel), 0)
    out = rgb.copy().astype(np.float32)
    out[y:y + bh, x:x + bw] = (
        overlay[y:y + bh, x:x + bw].astype(np.float32) * alpha[..., None]
        + rgb[y:y + bh, x:x + bw].astype(np.float32) * (1.0 - alpha[..., None])
    )
    full_mask = np.zeros((h, w), np.uint8)
    full_mask[y:y + bh, x:x + bw] = (alpha > 0.08).astype(np.uint8) * 255
    return np.clip(out, 0, 255).astype(np.uint8), full_mask, (x, y, bw, bh)


def _tamper(rgb: np.ndarray, kind: str, donor: np.ndarray | None, rng: random.Random) -> tuple[np.ndarray, np.ndarray]:
    h, w = rgb.shape[:2]
    out = rgb.copy()
    mask = np.zeros((h, w), np.uint8)
    if kind in {"text_replace", "pixel_clean_edit"}:
        out, mask, _ = _text_replace(out, rng)
    elif kind == "digit_clone":
        x, y, bw, bh = _random_box(w, h, rng, cfg.CLONE_REGION_FRACTION, cfg.CLONE_REGION_FRACTION)
        sx = max(0, min(w - bw, x - bw - max(1, w // 12)))
        sy = max(0, min(h - bh, y + bh + max(1, h // 12)))
        out[y:y + bh, x:x + bw] = rgb[sy:sy + bh, sx:sx + bw]
        mask[y:y + bh, x:x + bw] = 255
    elif kind == "photo_swap":
        x, y, bw, bh = _random_box(w, h, rng, 0.22, 0.30)
        if donor is None:
            donor = np.roll(rgb, max(1, w // 3), axis=1)
        donor_rgb = cv2.resize(donor, (bw, bh), interpolation=cv2.INTER_AREA)
        target = out[y:y + bh, x:x + bw].astype(np.float32)
        source = donor_rgb.astype(np.float32)
        source = (source - source.mean((0, 1), keepdims=True)) * (target.std((0, 1), keepdims=True) / (source.std((0, 1), keepdims=True) + 1e-5)) + target.mean((0, 1), keepdims=True)
        edge = max(1, min(bw, bh) // 16)
        alpha = np.ones((bh, bw), np.float32)
        alpha[:edge] = np.linspace(0, 1, edge)[:, None]
        alpha[-edge:] = np.minimum(alpha[-edge:], np.linspace(1, 0, edge)[:, None])
        alpha[:, :edge] = np.minimum(alpha[:, :edge], np.linspace(0, 1, edge)[None, :])
        alpha[:, -edge:] = np.minimum(alpha[:, -edge:], np.linspace(1, 0, edge)[None, :])
        out[y:y + bh, x:x + bw] = np.clip(source * alpha[..., None] + target * (1 - alpha[..., None]), 0, 255).astype(np.uint8)
        mask[y:y + bh, x:x + bw] = 255
    elif kind == "stamp_paste":
        x, y, bw, bh = _random_box(w, h, rng, 0.20, 0.13)
        stamp = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(stamp)
        color = (*cfg.STAMP_COLOR_RGB, int(255 * cfg.STAMP_ALPHA))
        draw.ellipse((x, y, x + bw, y + bh), outline=color, width=max(2, bh // 14))
        draw.text((x + bw // 8, y + bh // 3), "VERIFIED", fill=color, font=_font(max(8, bh // 4)))
        out = np.asarray(Image.alpha_composite(Image.fromarray(rgb).convert("RGBA"), stamp).convert("RGB"))
        mask[y:y + bh, x:x + bw] = 255
    elif kind == "stamp_remove":
        x, y, bw, bh = _random_box(w, h, rng, 0.17, 0.12)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        cv2.ellipse(bgr, (x + bw // 2, y + bh // 2), (bw // 2, bh // 2), 0, 0, 360, cfg.STAMP_COLOR_RGB[::-1], max(2, bh // 14))
        out = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        stamp_mask = np.zeros((h, w), np.uint8)
        cv2.ellipse(stamp_mask, (x + bw // 2, y + bh // 2), (bw // 2, bh // 2), 0, 0, 360, 255, -1)
        clean = cv2.inpaint(cv2.cvtColor(out, cv2.COLOR_RGB2BGR), stamp_mask, cfg.INPAINT_RADIUS, cv2.INPAINT_TELEA)
        out = cv2.cvtColor(clean, cv2.COLOR_BGR2RGB)
        mask = stamp_mask
    elif kind == "copy_move":
        x, y, bw, bh = _random_box(w, h, rng, 0.16, 0.13)
        dx = min(max(0, x + bw + max(1, w // 25)), max(0, w - bw))
        dy = min(max(0, y + bh // 2), max(0, h - bh))
        out[dy:dy + bh, dx:dx + bw] = rgb[y:y + bh, x:x + bw]
        mask[dy:dy + bh, dx:dx + bw] = 255
    return out, mask


def _resize(image: np.ndarray, scale: float, interpolation: int = cv2.INTER_AREA) -> np.ndarray:
    h, w = image.shape[:2]
    return cv2.resize(image, (max(1, round(w * scale)), max(1, round(h * scale))), interpolation=interpolation)


def _postprocess(rgb: np.ndarray, mask: np.ndarray, method: str, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray, str]:
    if method == "none":
        return rgb, mask, "png"
    if method in ("jpeg_q90", "jpeg_q75"):
        quality = cfg.JPEG_QUALITY_Q90 if method == "jpeg_q90" else cfg.JPEG_QUALITY_Q75
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        ok, encoded = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, quality])
        return cv2.cvtColor(cv2.imdecode(encoded, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB), mask, "jpg"
    if method == "resize_0.6":
        return _resize(rgb, cfg.RESIZE_SCALE), _resize(mask, cfg.RESIZE_SCALE, cv2.INTER_NEAREST), "png"
    if method == "whatsapp":
        reduced, reduced_mask = _resize(rgb, cfg.WHATSAPP_SCALE), _resize(mask, cfg.WHATSAPP_SCALE, cv2.INTER_NEAREST)
        ok, encoded = cv2.imencode(".jpg", cv2.cvtColor(reduced, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, cfg.WHATSAPP_QUALITY])
        return cv2.cvtColor(cv2.imdecode(encoded, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB), reduced_mask, "jpg"
    if method == "screenshot":
        reduced, reduced_mask = _resize(rgb, cfg.SCREENSHOT_SCALE), _resize(mask, cfg.SCREENSHOT_SCALE, cv2.INTER_NEAREST)
        reduced = cv2.GaussianBlur(reduced, (cfg.SCREENSHOT_BLUR_KERNEL, cfg.SCREENSHOT_BLUR_KERNEL), 0)
        noise = rng.normal(0, cfg.SCREENSHOT_NOISE_STD, reduced.shape).astype(np.float32)
        return np.clip(reduced.astype(np.float32) + noise, 0, 255).astype(np.uint8), reduced_mask, "png"
    if method == "phone_photo":
        h, w = rgb.shape[:2]
        corners = np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]])
        inset_x, inset_y = max(1, w // 35), max(1, h // 35)
        warped = np.float32([[inset_x, 0], [w - 1, inset_y], [w - 1 - inset_x, h - 1], [0, h - 1 - inset_y]])
        matrix = cv2.getPerspectiveTransform(corners, warped)
        photo = cv2.warpPerspective(rgb, matrix, (w, h), borderMode=cv2.BORDER_REPLICATE)
        photo_mask = cv2.warpPerspective(mask, matrix, (w, h), flags=cv2.INTER_NEAREST)
        photo = cv2.GaussianBlur(photo, (cfg.PHONE_BLUR_KERNEL, cfg.PHONE_BLUR_KERNEL), 0)
        noise = rng.normal(0, cfg.PHONE_NOISE_STD, photo.shape).astype(np.float32)
        photo = np.clip(photo.astype(np.float32) + noise + cfg.PHONE_BRIGHTNESS_SHIFT, 0, 255).astype(np.uint8)
        return photo, photo_mask, "png"
    raise ValueError(f"Unknown postprocess: {method}")


def _assign_splits(sources: list[Path]) -> dict[Path, str]:
    shuffled = sources.copy()
    random.Random(cfg.SEED).shuffle(shuffled)
    train_end = max(1, int(len(shuffled) * cfg.TRAIN_FRACTION))
    val_end = min(len(shuffled) - 1, train_end + max(1, int(len(shuffled) * cfg.VALIDATION_FRACTION)))
    return {p: ("train" if i < train_end else "val" if i < val_end else "test") for i, p in enumerate(shuffled)}


def make_dataset(output_dir: Path) -> int:
    random.seed(cfg.SEED)
    np_rng = np.random.default_rng(cfg.SEED)
    sources = _source_paths()
    if not sources:
        raise RuntimeError(f"No source images found below {AI_DIR}")
    split_by_source = _assign_splits(sources)
    output_dir.mkdir(parents=True, exist_ok=True)
    images_dir, masks_dir = output_dir / "images", output_dir / "masks"
    images_dir.mkdir(exist_ok=True)
    masks_dir.mkdir(exist_ok=True)
    rows: list[dict[str, str]] = []
    donors = {p: _read_rgb(p) for p in sources}

    def emit(source: Path, base_rgb: np.ndarray, base_mask: np.ndarray, tamper_type: str, postprocess: str, ordinal: int, preserve_clean: bool = False) -> None:
        processed, processed_mask, ext = _postprocess(base_rgb, base_mask, postprocess, np_rng)
        stem = f"{source.stem}_{tamper_type}_{postprocess}_{ordinal:04d}"
        image_rel, mask_rel = Path("images") / f"{stem}.{ext}", Path("masks") / f"{stem}.png"
        Image.fromarray(processed).save(output_dir / image_rel, format="JPEG" if ext == "jpg" else "PNG", quality=95 if ext == "jpg" else None)
        Image.fromarray((processed_mask > cfg.MASK_THRESHOLD).astype(np.uint8) * 255).save(output_dir / mask_rel)
        rows.append({
            "file": image_rel.as_posix(), "source_doc": source.relative_to(REPO_DIR).as_posix(),
            "is_tampered": "1" if tamper_type != "clean" else "0", "tamper_type": tamper_type,
            "postprocess": postprocess, "mask_path": mask_rel.as_posix(), "split": split_by_source[source],
            "dataset_kind": "synthetic",
        })

    ordinal = 0
    for source in sources:
        clean = donors[source]
        zero_mask = np.zeros(clean.shape[:2], np.uint8)
        for postprocess in cfg.POSTPROCESSING:
            ordinal += 1
            emit(source, clean, zero_mask, "clean", postprocess, ordinal)
        other_sources = [p for p in sources if p != source]
        donor = donors[other_sources[ordinal % len(other_sources)]] if other_sources else None
        for tamper_type in cfg.TAMPER_TYPES:
            local_rng = random.Random(cfg.SEED + ordinal)
            edited, mask = _tamper(clean, tamper_type, donor, local_rng)
            for postprocess in cfg.POSTPROCESSING:
                ordinal += 1
                emit(source, edited, mask, tamper_type, postprocess, ordinal)

    labels_path = output_dir / "labels.csv"
    with labels_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["file", "source_doc", "is_tampered", "tamper_type", "postprocess", "mask_path", "split", "dataset_kind"])
        writer.writeheader()
        writer.writerows(rows)
    counts = {name: sum(1 for r in rows if r["split"] == name) for name in ("train", "val", "test")}
    source_counts = {
        name: len({source for source, split in split_by_source.items() if split == name})
        for name in ("train", "val", "test")
    }
    metadata = {
        "dataset_kind": "synthetic",
        "version": "docshield_synthetic_tampering_v1",
        "sample_count": len(rows),
        "source_document_count": len(sources),
        "sample_counts_by_split": counts,
        "source_documents_by_split": source_counts,
        "labels_path": labels_path.name,
        "notes": [
            "Generated by make_tampered.py from repository fixtures; not a real-world document benchmark.",
            "All variants from one source document share a split.",
            "Use only as supplementary training or smoke-test data, never as the sole calibration or evaluation set.",
        ],
    }
    (output_dir / "dataset_metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(f"Wrote {len(rows)} samples from {len(sources)} source documents to {output_dir}")
    print(f"Source-document splits: {counts}")
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    make_dataset(args.output_dir)


if __name__ == "__main__":
    main()
