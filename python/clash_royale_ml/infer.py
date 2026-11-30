"""Inference with explicit abstention for low-confidence or unknown images."""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path

from PIL import Image

from .model import MODEL_NAME, MODEL_VERSION, build_model


def predict(checkpoint_path: str | Path, image_path: str | Path, threshold: float = 0.70, margin: float = 0.15) -> dict:
    try:
        import torch
    except ImportError as exc:
        raise RuntimeError("PyTorch eksik. requirements.txt içindeki bağımlılıkları kurun.") from exc
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
    if checkpoint.get("modelName") != MODEL_NAME:
        raise ValueError("Checkpoint model adı bu inference runtime ile uyumlu değil.")
    labels = {int(value): key for key, value in checkpoint["labels"].items()}
    model = build_model(len(labels)); model.load_state_dict(checkpoint["model"]); model.eval()
    size = int(checkpoint.get("imageSize", 128))
    import numpy as np
    with Image.open(image_path) as image:
        image = image.convert("RGB").resize((size, size))
        tensor = torch.from_numpy(np.asarray(image, dtype="float32") / 255.0).permute(2, 0, 1).unsqueeze(0)
    with torch.no_grad():
        probabilities = torch.softmax(model(tensor), dim=1)[0]
    values, indices = torch.topk(probabilities, k=min(2, len(labels)))
    confidence = float(values[0]); second = float(values[1]) if len(values) > 1 else 0.0
    accepted = confidence >= threshold and confidence - second >= margin
    return {
        "status": "accepted" if accepted else "uncertain",
        "cardKey": labels[int(indices[0])] if accepted else None,
        "confidence": confidence,
        "topCandidates": [{"cardKey": labels[int(index)], "confidence": float(value)} for value, index in zip(values, indices)],
        "abstained": not accepted,
        "threshold": threshold,
        "margin": margin,
        "model": {"name": checkpoint.get("modelName", MODEL_NAME), "version": checkpoint.get("modelVersion", MODEL_VERSION)},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Clash Royale kart görüntüsü inference")
    parser.add_argument("--checkpoint", required=True); parser.add_argument("--image", required=True)
    parser.add_argument("--threshold", type=float, default=0.70); parser.add_argument("--margin", type=float, default=0.15)
    args = parser.parse_args()
    print(json.dumps(predict(args.checkpoint, args.image, args.threshold, args.margin), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
