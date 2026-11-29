#!/usr/bin/env python3
"""Convert the ReplayLab COCO export into a YOLO detection dataset."""
from __future__ import annotations

import argparse
import json
import random
import re
import shutil
from pathlib import Path, PurePosixPath


def safe_image_path(root: Path, file_name: str) -> Path:
    relative = PurePosixPath(file_name)
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError(f"Unsafe COCO image path: {file_name}")
    candidate = (root / Path(*relative.parts)).resolve()
    if root.resolve() not in candidate.parents and candidate != root.resolve():
        raise ValueError(f"Image path escapes source directory: {file_name}")
    return candidate


def class_key(category: dict, annotation: dict) -> str:
    label = annotation.get("attributes", {}).get("label") or category.get("name") or "object"
    kind = category.get("name") or "object"
    normalized = re.sub(r"[^a-z0-9]+", "_", str(label).strip().lower()).strip("_") or "object"
    prefix = re.sub(r"[^a-z0-9]+", "_", str(kind).strip().lower()).strip("_") or "object"
    return f"{prefix}_{normalized}"


def convert(coco_path: Path, images_dir: Path, output_dir: Path, val_ratio: float, seed: int) -> dict:
    data = json.loads(coco_path.read_text(encoding="utf-8"))
    categories = {item["id"]: item for item in data.get("categories", [])}
    images = data.get("images", [])
    annotations_by_image: dict[int, list[dict]] = {}
    classes = set()
    for annotation in data.get("annotations", []):
        category = categories.get(annotation.get("category_id"))
        if category is None:
            raise ValueError(f"Unknown category id: {annotation.get('category_id')}")
        key = class_key(category, annotation)
        classes.add(key)
        annotations_by_image.setdefault(annotation["image_id"], []).append({**annotation, "_class": key})
    if len(images) < 2:
        raise ValueError("At least two labeled images are required for a train/validation split.")
    names = sorted(classes)
    if not names:
        raise ValueError("No annotations found. Draw and export at least one object box.")
    class_ids = {name: index for index, name in enumerate(names)}
    randomizer = random.Random(seed)
    shuffled = list(images)
    randomizer.shuffle(shuffled)
    val_count = max(1, round(len(shuffled) * val_ratio))
    val_ids = {item["id"] for item in shuffled[:val_count]}
    for split in ("train", "val"):
        (output_dir / "images" / split).mkdir(parents=True, exist_ok=True)
        (output_dir / "labels" / split).mkdir(parents=True, exist_ok=True)
    copied = {"train": 0, "val": 0}
    for image in images:
        image_id = image["id"]
        source = safe_image_path(images_dir, image["file_name"])
        if not source.is_file():
            raise FileNotFoundError(f"Missing image asset: {source}")
        split = "val" if image_id in val_ids else "train"
        # Prefix with COCO image id to avoid collisions between same-named files.
        target_name = f"{image_id}_{source.name}"
        shutil.copy2(source, output_dir / "images" / split / target_name)
        label_lines = []
        for annotation in annotations_by_image.get(image_id, []):
            x, y, width, height = annotation["bbox"]
            image_width, image_height = image["width"], image["height"]
            if image_width <= 0 or image_height <= 0 or width <= 0 or height <= 0:
                raise ValueError(f"Invalid image dimensions or bounding box for image {image_id}")
            center_x = (x + width / 2) / image_width
            center_y = (y + height / 2) / image_height
            norm_width, norm_height = width / image_width, height / image_height
            if min(center_x, center_y, norm_width, norm_height) < 0 or max(center_x, center_y, norm_width, norm_height) > 1:
                raise ValueError(f"Bounding box outside image {image_id}")
            label_lines.append(
                f"{class_ids[annotation['_class']]} {center_x:.6f} {center_y:.6f} {norm_width:.6f} {norm_height:.6f}"
            )
        label_path = output_dir / "labels" / split / f"{Path(target_name).stem}.txt"
        label_path.write_text("\n".join(label_lines) + ("\n" if label_lines else ""), encoding="utf-8")
        copied[split] += 1
    yaml_names = ", ".join(json.dumps(name) for name in names)
    yaml_text = (
        f"path: {json.dumps(str(output_dir.resolve()))}\n"
        "train: images/train\n"
        "val: images/val\n"
        f"names: [{yaml_names}]\n"
    )
    (output_dir / "data.yaml").write_text(yaml_text, encoding="utf-8")
    manifest = {"images": copied, "classes": names, "annotations": sum(map(len, annotations_by_image.values()))}
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--coco", type=Path, required=True, help="COCO JSON exported from ReplayLab")
    parser.add_argument("--images", type=Path, required=True, help="Folder containing the exported image files")
    parser.add_argument("--output", type=Path, default=Path("dataset-yolo"))
    parser.add_argument("--val-ratio", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if not 0.05 <= args.val_ratio <= 0.5:
        parser.error("--val-ratio must be between 0.05 and 0.5")
    result = convert(args.coco, args.images, args.output, args.val_ratio, args.seed)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
