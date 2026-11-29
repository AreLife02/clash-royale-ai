#!/usr/bin/env python3
"""Train a YOLO detector and export the best checkpoint to ONNX."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("dataset-yolo/data.yaml"))
    parser.add_argument("--model", default="yolo11n.pt", help="Ultralytics model checkpoint")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="", help="For example 0 for CUDA GPU or cpu")
    parser.add_argument("--workers", type=int, default=0, help="Data-loader workers; 0 is safest on Windows")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--allow-image-level-split", action="store_true",
                        help="Allow legacy datasets without video_id grouping (validation may leak frames)")
    parser.add_argument("--project", default="runs/clash-royale")
    parser.add_argument("--name", default="detector")
    args = parser.parse_args()
    if args.epochs < 1 or args.imgsz < 320 or args.batch < 1 or args.workers < 0:
        parser.error("epochs/batch must be positive, imgsz must be at least 320 and workers cannot be negative")
    if not args.data.is_file():
        parser.error(f"Dataset config not found: {args.data}. Run prepare_dataset.py first.")

    manifest_path = args.data.parent / "manifest.json"
    manifest = None
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    strategy = manifest.get("split", {}).get("strategy", "") if manifest else "unknown"
    source_groups = manifest.get("split", {}).get("source_groups", 0) if manifest else 0
    if (not strategy.startswith("grouped:") or source_groups < 2) and not args.allow_image_level_split:
        raise SystemExit(
            "Training stopped: a verified match-grouped dataset manifest with at least two matches "
            "is required. Rebuild the dataset with video_id metadata. The explicit "
            "--allow-image-level-split override is prototype-only and can produce misleading metrics."
        )

    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise SystemExit("Install requirements first: python -m pip install -r vision-training/requirements.txt") from error

    model = YOLO(args.model)
    options = {
        "data": str(args.data),
        "epochs": args.epochs,
        "imgsz": args.imgsz,
        "batch": args.batch,
        "project": args.project,
        "name": args.name,
        "patience": 20,
        "plots": True,
        "seed": args.seed,
        "deterministic": True,
        "workers": args.workers,
    }
    if args.device:
        options["device"] = args.device
    result = model.train(**options)
    best = Path(result.save_dir) / "weights" / "best.pt"
    if not best.is_file():
        raise SystemExit(f"Training finished but best checkpoint was not found: {best}")

    exported = YOLO(str(best)).export(format="onnx", imgsz=args.imgsz, simplify=False)
    metrics = getattr(result, "results_dict", {}) or {}
    class_names = manifest.get("classes", []) if manifest else []
    classes_path = Path(result.save_dir) / "classes.json"
    if class_names:
        classes_path.write_text(json.dumps(class_names, indent=2), encoding="utf-8")
    summary = {
        "model": args.model,
        "best_checkpoint": str(best.resolve()),
        "onnx_model": str(Path(exported).resolve()),
        "classes_json": str(classes_path.resolve()) if class_names else None,
        "classes": class_names,
        "epochs_requested": args.epochs,
        "image_size": args.imgsz,
        "batch": args.batch,
        "device": args.device or "auto",
        "seed": args.seed,
        "dataset_manifest": str(manifest_path.resolve()) if manifest else None,
        "split_strategy": manifest.get("split", {}).get("strategy") if manifest else "unknown",
        "metrics": {str(key): float(value) for key, value in metrics.items()
                    if isinstance(value, (int, float))},
    }
    summary_path = Path(result.save_dir) / "training-summary.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
