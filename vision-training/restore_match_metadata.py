#!/usr/bin/env python3
"""Restore stable match IDs/timestamps after a COCO annotation-tool round trip."""
from __future__ import annotations

import argparse
import json
from pathlib import Path, PurePosixPath


def key(name: str) -> str:
    return PurePosixPath(name.replace("\\", "/")).name


def restore(annotated_path: Path, template_path: Path, output_path: Path) -> dict:
    annotated = json.loads(annotated_path.read_text(encoding="utf-8"))
    template = json.loads(template_path.read_text(encoding="utf-8"))
    by_name: dict[str, dict] = {}
    ambiguous: set[str] = set()
    for image in template.get("images", []):
        name = key(str(image.get("file_name", "")))
        if name in by_name:
            ambiguous.add(name)
        by_name[name] = image
    if ambiguous:
        raise ValueError(f"Template contains ambiguous frame filenames: {sorted(ambiguous)[:10]}")
    restored = 0
    missing: list[str] = []
    for image in annotated.get("images", []):
        source = by_name.get(key(str(image.get("file_name", ""))))
        if source is None:
            missing.append(str(image.get("file_name", image.get("id"))))
            continue
        for field in ("video_id", "video_url", "timestamp_seconds"):
            if field in source:
                image[field] = source[field]
        restored += 1
    if missing:
        raise ValueError(
            f"{len(missing)} annotated images could not be matched to the original frame manifest. "
            f"Examples: {missing[:5]}"
        )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(annotated, indent=2), encoding="utf-8")
    return {"images_restored": restored, "matches": len({i.get("video_id") for i in annotated.get("images", [])}),
            "output": str(output_path)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--annotated", type=Path, required=True, help="COCO export from the annotation tool")
    parser.add_argument("--template", type=Path, required=True, help="Original collector annotations.json")
    parser.add_argument("--output", type=Path, default=Path("annotations-with-match-ids.json"))
    args = parser.parse_args()
    result = restore(args.annotated, args.template, args.output)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
