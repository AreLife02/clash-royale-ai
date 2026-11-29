#!/usr/bin/env python3
"""Audit a COCO replay dataset for coverage, duplicates, and match metadata."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path, PurePosixPath


def safe_path(root: Path, name: str) -> Path:
    relative = PurePosixPath(name)
    if relative.is_absolute() or ".." in relative.parts or "\\" in name:
        raise ValueError(f"Unsafe image path: {name}")
    path = (root / Path(*relative.parts)).resolve()
    if root.resolve() not in path.parents:
        raise ValueError(f"Image path escapes image root: {name}")
    return path


def audit(coco_path: Path, images_dir: Path, expected: list[str], minimum: int) -> dict:
    data = json.loads(coco_path.read_text(encoding="utf-8"))
    categories = {item["id"]: item["name"] for item in data.get("categories", [])}
    images = data.get("images", [])
    annotations = data.get("annotations", [])
    image_ids = {image["id"] for image in images}
    if len(image_ids) != len(images):
        raise ValueError("Duplicate COCO image IDs detected")
    counts: Counter[str] = Counter()
    class_image_ids: dict[str, set[int]] = defaultdict(set)
    images_by_id = {image["id"]: image for image in images}
    by_match: dict[str, int] = defaultdict(int)
    hashes: dict[str, list[str]] = defaultdict(list)
    missing_files: list[str] = []
    missing_group: list[str] = []
    invalid_boxes: list[int] = []
    for image in images:
        group = image.get("video_id")
        if not group:
            missing_group.append(str(image.get("file_name", image["id"])))
        else:
            by_match[str(group)] += 1
        path = safe_path(images_dir, image["file_name"])
        if not path.is_file():
            missing_files.append(image["file_name"])
        else:
            hashes[hashlib.sha256(path.read_bytes()).hexdigest()].append(image["file_name"])
    for annotation in annotations:
        image_id = annotation.get("image_id")
        if image_id not in image_ids:
            raise ValueError(f"Annotation references unknown image id: {image_id}")
        category = categories.get(annotation.get("category_id"), "unknown")
        label = (annotation.get("attributes") or {}).get("label") or category
        normalized_label = re.sub(r"[^a-z0-9]+", "_", str(label).strip().lower()).strip("_") or "object"
        normalized_category = re.sub(r"[^a-z0-9]+", "_", str(category).strip().lower()).strip("_") or "object"
        key = f"{normalized_category}_{normalized_label}"
        counts[key] += 1
        class_image_ids[key].add(image_id)
        bbox = annotation.get("bbox")
        image = images_by_id[image_id]
        if (not isinstance(bbox, list) or len(bbox) != 4
                or any(not isinstance(value, (int, float)) for value in bbox)
                or bbox[0] < 0 or bbox[1] < 0 or bbox[2] <= 0 or bbox[3] <= 0
                or bbox[0] + bbox[2] > image["width"] + 1e-6
                or bbox[1] + bbox[3] > image["height"] + 1e-6):
            invalid_boxes.append(annotation.get("id", -1))
    duplicate_groups = [names for names in hashes.values() if len(names) > 1]
    missing_classes = [name for name in expected if counts[name] == 0]
    underrepresented = {name: counts[name] for name in sorted(counts) if counts[name] < minimum}
    warnings = []
    if not annotations:
        warnings.append("No annotations found; this is only an extracted-frame collection.")
    if missing_group:
        warnings.append(f"{len(missing_group)} images lack video_id; match-safe splitting is impossible.")
    if missing_files:
        warnings.append(f"{len(missing_files)} referenced image files are missing.")
    if duplicate_groups:
        warnings.append(f"{len(duplicate_groups)} groups contain byte-identical duplicate images.")
    if missing_classes:
        warnings.append(f"Expected classes are missing: {', '.join(missing_classes)}.")
    if underrepresented:
        warnings.append(f"{len(underrepresented)} classes have fewer than {minimum} boxes.")
    if invalid_boxes:
        warnings.append(f"{len(invalid_boxes)} annotations have invalid/out-of-bounds boxes.")
    return {
        "images": len(images), "annotations": len(annotations),
        "matches": len(by_match), "frames_per_match": dict(sorted(by_match.items())),
        "classes": dict(sorted(counts.items())),
        "class_image_counts": {name: len(ids) for name, ids in sorted(class_image_ids.items())},
        "expected_classes_missing": missing_classes,
        "classes_below_minimum": underrepresented,
        "duplicate_file_groups": duplicate_groups, "missing_files": missing_files,
        "images_without_video_id": missing_group, "invalid_boxes": invalid_boxes,
        "train_validation_split_safe": bool(images) and not missing_group and len(by_match) >= 2,
        "warnings": warnings,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--coco", type=Path, required=True)
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("dataset-quality-report.json"))
    parser.add_argument("--expected-class", action="append", default=[])
    parser.add_argument("--minimum-per-class", type=int, default=100)
    args = parser.parse_args()
    if args.minimum_per_class < 1:
        parser.error("--minimum-per-class must be positive")
    result = audit(args.coco, args.images, args.expected_class, args.minimum_per_class)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    if result["missing_files"] or result["invalid_boxes"] or result["images_without_video_id"]:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
