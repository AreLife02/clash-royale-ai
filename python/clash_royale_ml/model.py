"""Small deterministic baseline CNN for card-image classification."""
from __future__ import annotations

MODEL_NAME = "cr-card-cnn-baseline"
MODEL_VERSION = "0.1.0"


def build_model(num_classes: int):
    try:
        import torch.nn as nn
    except ImportError as exc:
        raise RuntimeError("PyTorch eksik. requirements.txt içindeki bağımlılıkları kurun.") from exc
    if num_classes < 2:
        raise ValueError("Model için en az iki kart sınıfı gerekli.")
    return nn.Sequential(
        nn.Conv2d(3, 32, kernel_size=3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(32, 64, kernel_size=3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(64, 128, kernel_size=3, padding=1), nn.ReLU(), nn.AdaptiveAvgPool2d((1, 1)),
        nn.Flatten(), nn.Dropout(p=0.2), nn.Linear(128, num_classes),
    )
