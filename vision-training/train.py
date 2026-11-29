#!/usr/bin/env python3
"""Train a small YOLO detector and export it to ONNX for later app integration."""
from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("dataset-yolo/data.yaml"))
    parser.add_argument("--model", default="yolo11n.pt", help="Ultralytics model checkpoint")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="", help="For example 0 for CUDA GPU or cpu")
    parser.add_argument("--project", default="runs/clash-royale")
    parser.add_argument("--name", default="detector")
    args = parser.parse_args()
    if args.epochs < 1 or args.imgsz < 320 or args.batch < 1:
        parser.error("epochs/batch must be positive and imgsz must be at least 320")
    if not args.data.is_file():
        parser.error(f"Dataset config not found: {args.data}. Run prepare_dataset.py first.")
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
    }
    if args.device:
        options["device"] = args.device
    result = model.train(**options)
    best = Path(result.save_dir) / "weights" / "best.pt"
    if not best.is_file():
        raise SystemExit(f"Training finished but best checkpoint was not found: {best}")
    exported = YOLO(str(best)).export(format="onnx", imgsz=args.imgsz, simplify=False)
    print(f"Best checkpoint: {best}")
    print(f"ONNX model: {exported}")


if __name__ == "__main__":
    main()
