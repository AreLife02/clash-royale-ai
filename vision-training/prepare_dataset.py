#!/usr/bin/env python3
"""Convert a ReplayLab COCO export into a validated YOLO detection dataset."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path, PurePosixPath


def safe_image_path(root: Path, file_name: str) -> Path:
    if not isinstance(file_name, str) or not file_name.strip() or "\\" in file_name:
        raise ValueError(f"Unsafe COCO image path: {file_name}")
    relative = PurePosixPath(file_name)
    if relative.is_absolute() or ".." in relative.parts or re.match(r"^[a-zA-Z]:", file_name):
        raise ValueError(f"Unsafe COCO image path: {file_name}")
    candidate = (root / Path(*relative.parts)).resolve()
    resolved_root = root.resolve()
    if resolved_root not in candidate.parents and candidate != resolved_root:
        raise ValueError(f"Image path escapes source directory: {file_name}")
    return candidate


def class_key(category: dict, annotation: dict) -> str:
    attributes = annotation.get("attributes") or {}
    label = attributes.get("label") or category.get("name") or "object"
    kind = category.get("name") or "object"
    normalized = re.sub(r"[^a-z0-9]+", "_", str(label).strip().lower()).strip("_") or "object"
    prefix = re.sub(r"[^a-z0-9]+", "_", str(kind).strip().lower()).strip("_") or "object"
    return f"{prefix}_{normalized}"


def _positive_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def _split_groups(images: list[dict], val_ratio: float, seed: int, group_field: str, allow_image_level_split: bool = False) -> tuple[set[int], str, int]:
    groups: dict[str, list[int]] = defaultdict(list)
    has_group_metadata = any(image.get(group_field) not in (None, "") for image in images)
    if not has_group_metadata and not allow_image_level_split:
        raise ValueError(
            f"No '{group_field}' match metadata found. Refusing an image-level split because frames "
            "from the same match could leak into train and validation. Add match IDs or explicitly "
            "use --allow-image-level-split for a clearly marked prototype."
        )
    for image in images:
        raw_group = image.get(group_field) if has_group_metadata else image["id"]
        if raw_group in (None, ""):
            raise ValueError(f"Image {image['id']} is missing grouping field '{group_field}'.")
        groups[str(raw_group)].append(image["id"])
    if len(groups) < 2:
        raise ValueError("At least two independent source groups are required for a train/validation split.")
    randomizer = random.Random(seed)
    items = list(groups.items())
    randomizer.shuffle(items)
    items.sort(key=lambda item: len(item[1]))
    target = len(images) * val_ratio
    validation: set[int] = set()
    validation_groups = 0
    for index, (_, image_ids) in enumerate(items):
        remaining_groups = len(items) - index - 1
        current_error = abs(len(validation) - target)
        added_error = abs(len(validation) + len(image_ids) - target)
        if remaining_groups > 0 and (validation_groups == 0 or added_error < current_error):
            validation.update(image_ids)
            validation_groups += 1
    if not validation or len(validation) == len(images):
        raise ValueError("Could not create non-empty train and validation splits from source groups.")
    strategy = f"grouped:{group_field}" if has_group_metadata else "image-level-fallback:no-group-metadata"
    return validation, strategy, len(groups)


def convert(
    coco_path: Path,
    images_dir: Path,
    output_dir: Path,
    val_ratio: float,
    seed: int,
    group_field: str = "video_id",
    allow_image_level_split: bool = False,
) -> dict:
    data = json.loads(coco_path.read_text(encoding="utf-8"))
    raw_categories = data.get("categories", [])
    images = data.get("images", [])
    annotations = data.get("annotations", [])
    if not isinstance(raw_categories, list) or not isinstance(images, list) or not isinstance(annotations, list):
        raise ValueError("COCO categories, images and annotations must be arrays.")

    categories: dict[int, dict] = {}
    for category in raw_categories:
        if not isinstance(category, dict) or not isinstance(category.get("id"), int) or not category.get("name"):
            raise ValueError("Every COCO category must have an integer id and a name.")
        if category["id"] in categories:
            raise ValueError(f"Duplicate category id: {category['id']}")
        categories[category["id"]] = category

    if len(images) < 2:
        raise ValueError("At least two labeled images are required for a train/validation split.")
    image_by_id: dict[int, dict] = {}
    for image in images:
        if not isinstance(image, dict) or not isinstance(image.get("id"), int):
            raise ValueError("Every COCO image must have an integer id.")
        image_id = image["id"]
        if image_id in image_by_id:
            raise ValueError(f"Duplicate image id: {image_id}")
        if not _positive_number(image.get("width")) or not _positive_number(image.get("height")):
            raise ValueError(f"Invalid image dimensions for image {image_id}")
        if not isinstance(image.get("file_name"), str) or not image["file_name"].strip():
            raise ValueError(f"Missing file_name for image {image_id}")
        image_by_id[image_id] = image

    annotations_by_image: dict[int, list[dict]] = defaultdict(list)
    classes: set[str] = set()
    for annotation in annotations:
        if not isinstance(annotation, dict):
            raise ValueError("COCO annotation entries must be objects.")
        image_id = annotation.get("image_id")
        if image_id not in image_by_id:
            raise ValueError(f"Annotation references unknown image id: {image_id}")
        category = categories.get(annotation.get("category_id"))
        if category is None:
            raise ValueError(f"Unknown category id: {annotation.get('category_id')}")
        bbox = annotation.get("bbox")
        if not isinstance(bbox, list) or len(bbox) != 4 or not all(
            isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
            for value in bbox
        ):
            raise ValueError(f"Invalid bounding box for image {image_id}")
        x, y, width, height = bbox
        image = image_by_id[image_id]
        if x < 0 or y < 0 or width <= 0 or height <= 0 or x + width > image["width"] + 1e-6 or y + height > image["height"] + 1e-6:
            raise ValueError(f"Bounding box outside image {image_id}")
        key = class_key(category, annotation)
        classes.add(key)
        annotations_by_image[image_id].append({**annotation, "_class": key})

    if not classes:
        raise ValueError("No annotations found. Draw and export at least one object box.")
    names = sorted(classes)
    class_ids = {name: index for index, name in enumerate(names)}
    val_ids, split_strategy, group_count = _split_groups(
        images, val_ratio, seed, group_field, allow_image_level_split
    )

    source_files: dict[int, Path] = {}
    content_splits: dict[str, tuple[str, str]] = {}
    image_splits: dict[int, str] = {}
    for image in images:
        image_id = image["id"]
        source = safe_image_path(images_dir, image["file_name"])
        if not source.is_file():
            raise FileNotFoundError(f"Missing image asset: {source}")
        split = "val" if image_id in val_ids else "train"
        content_hash = hashlib.sha256(source.read_bytes()).hexdigest()
        previous = content_splits.get(content_hash)
        if previous and previous[0] != split:
            raise ValueError(
                f"Identical image content appears in both train and validation: "
                f"{previous[1]} and {image['file_name']}. Remove duplicate/re-uploaded frames "
                "or group their source matches together before training."
            )
        content_splits[content_hash] = (split, image["file_name"])
        source_files[image_id] = source
        image_splits[image_id] = split

    for split in ("train", "val"):
        for kind in ("images", "labels"):
            target_dir = output_dir / kind / split
            if target_dir.exists():
                shutil.rmtree(target_dir)
            target_dir.mkdir(parents=True, exist_ok=True)

    copied = {"train": 0, "val": 0}
    split_classes = {"train": Counter(), "val": Counter()}
    for image in images:
        image_id = image["id"]
        source = source_files[image_id]
        split = image_splits[image_id]
        target_name = f"{image_id}_{source.name}"
        shutil.copy2(source, output_dir / "images" / split / target_name)
        label_lines = []
        for annotation in annotations_by_image.get(image_id, []):
            x, y, width, height = annotation["bbox"]
            image_width, image_height = image["width"], image["height"]
            center_x = (x + width / 2) / image_width
            center_y = (y + height / 2) / image_height
            norm_width, norm_height = width / image_width, height / image_height
            label_lines.append(
                f"{class_ids[annotation['_class']]} {center_x:.6f} {center_y:.6f} {norm_width:.6f} {norm_height:.6f}"
            )
            split_classes[split][annotation["_class"]] += 1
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
    (output_dir / "classes.json").write_text(json.dumps(names, indent=2), encoding="utf-8")
    manifest = {
        "images": copied,
        "classes": names,
        "annotations": len(annotations),
        "split": {
            "strategy": split_strategy,
            "group_field": group_field,
            "source_groups": group_count,
            "train_images": copied["train"],
            "validation_images": copied["val"],
            "seed": seed,
            "validation_ratio_requested": val_ratio,
        },
        "annotations_per_class": {
            split: dict(sorted(counts.items())) for split, counts in split_classes.items()
        },
        "warnings": (
            ["No source grouping metadata was present; images were split individually. "
             "Frames from the same match may leak across train and validation. Add a video_id field to COCO images."]
            if split_strategy.startswith("image-level") else []
        ),
    }
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--coco", type=Path, required=True, help="COCO JSON exported from ReplayLab")
    parser.add_argument("--images", type=Path, required=True, help="Folder containing the exported image files")
    parser.add_argument("--output", type=Path, default=Path("dataset-yolo"))
    parser.add_argument("--val-ratio", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--group-field", default="video_id", help="COCO image field used to keep each source video in one split")
    parser.add_argument("--allow-image-level-split", action="store_true",
                        help="Unsafe prototype-only override when match IDs are unavailable")
    args = parser.parse_args()
    if not 0.05 <= args.val_ratio <= 0.5:
        parser.error("--val-ratio must be between 0.05 and 0.5")
    result = convert(args.coco, args.images, args.output, args.val_ratio, args.seed,
                     args.group_field, args.allow_image_level_split)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
