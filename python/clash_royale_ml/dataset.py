"""Loader for Clash Royale AI dataset ZIP schema v2.

The split algorithm intentionally mirrors src/learning/dataset-quality.ts:
video hashes are sorted and all records from a video stay in one partition.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

try:
    from PIL import Image
except ImportError:  # pragma: no cover - reported by load_package
    Image = None  # type: ignore

PACKAGE_KIND = "clash-royale-ai.card-images"
SCHEMA_VERSION = 2


@dataclass(frozen=True)
class Record:
    id: str
    card_key: str
    video_hash: str
    match_id: str
    image_file: str
    image_sha256: str
    source_id: str
    raw: dict[str, Any]


@dataclass(frozen=True)
class Split:
    train: tuple[Record, ...]
    validation: tuple[Record, ...]
    test: tuple[Record, ...]
    train_videos: tuple[str, ...]
    validation_videos: tuple[str, ...]
    test_videos: tuple[str, ...]
    leakage: tuple[str, ...]
    blockers: tuple[str, ...]

    @property
    def eligible(self) -> bool:
        return not self.blockers and not self.leakage


def _read_manifest(archive: zipfile.ZipFile) -> dict[str, Any]:
    try:
        manifest = json.loads(archive.read("manifest.json"))
    except (KeyError, json.JSONDecodeError) as exc:
        raise ValueError("manifest.json okunamadı.") from exc
    if manifest.get("kind") != PACKAGE_KIND:
        raise ValueError("Bu paket Clash Royale kart görüntü veri seti değil.")
    if manifest.get("schemaVersion") != SCHEMA_VERSION:
        raise ValueError(f"Desteklenmeyen veri seti şema sürümü: {manifest.get('schemaVersion')}")
    records = manifest.get("records")
    if not isinstance(records, list) or manifest.get("recordCount") != len(records):
        raise ValueError("Manifest kayıt listesi ve recordCount uyuşmuyor.")
    if not isinstance(manifest.get("imageHashes"), dict):
        raise ValueError("Manifest imageHashes alanı eksik.")
    if not isinstance(manifest.get("videoMetadata", []), list):
        raise ValueError("Manifest videoMetadata alanı geçersiz.")
    return manifest


def load_package(path: str | Path, verify_images: bool = True) -> tuple[dict[str, Any], tuple[Record, ...], dict[str, bytes]]:
    """Read and verify a schema-v2 ZIP without trusting filenames or labels."""
    if Image is None:
        raise RuntimeError("Pillow eksik. requirements.txt içindeki bağımlılıkları kurun.")
    with zipfile.ZipFile(path) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError(f"ZIP CRC doğrulaması başarısız: {bad}")
        manifest = _read_manifest(archive)
        records: list[Record] = []
        images: dict[str, bytes] = {}
        identities: set[tuple[Any, ...]] = set()
        for raw in manifest["records"]:
            required = ("id", "cardKey", "videoHash", "matchId", "imageFile", "imageSha256", "sourceId", "sessionId", "frameFileName", "timestampMs", "slotIndex")
            if not isinstance(raw, dict) or any(not raw.get(key) and raw.get(key) != 0 for key in required):
                raise ValueError("Manifestte eksik veya boş kayıt alanı var.")
            if raw.get("annotation") != "human-verified" or raw.get("verification") != "human-verified-hand-presence":
                raise ValueError("Yalnızca insan doğrulamalı kayıtlar eğitime alınabilir.")
            if not re.fullmatch(r"[a-f0-9]{64}", str(raw["videoHash"])) or not re.fullmatch(r"[a-f0-9]{64}", str(raw["imageSha256"])):
                raise ValueError(f"Kayıt hash biçimi geçersiz: {raw['id']}")
            image_file = str(raw["imageFile"])
            if not re.fullmatch(r"images/[a-f0-9]{32}\.jpg", image_file):
                raise ValueError(f"Güvensiz görüntü dosya adı: {image_file}")
            if raw["player"] not in ("blue", "red") or not isinstance(raw["timestampMs"], int) or raw["timestampMs"] < 0 or raw["slotIndex"] not in (0, 1, 2, 3):
                raise ValueError(f"Kayıt provenance alanları geçersiz: {raw['id']}")
            identity = (raw["videoHash"], raw["sessionId"], raw["frameFileName"], raw["timestampMs"], raw["slotIndex"])
            if identity in identities:
                raise ValueError(f"Aynı video/kare/yuva tekrar ediyor: {raw['id']}")
            identities.add(identity)
            declared = manifest["imageHashes"].get(image_file)
            if declared != raw["imageSha256"]:
                raise ValueError(f"Görüntü hash manifestle uyuşmuyor: {image_file}")
            data = archive.read(image_file)
            digest = hashlib.sha256(data).hexdigest()
            if digest != raw["imageSha256"]:
                raise ValueError(f"Görüntü SHA-256 doğrulanamadı: {image_file}")
            if verify_images:
                try:
                    with Image.open(io.BytesIO(data)) as image:
                        if image.format != "JPEG":
                            raise ValueError("Görüntü JPEG biçiminde değil.")
                        image.load()
                except Exception as exc:
                    raise ValueError(f"JPEG doğrulanamadı: {image_file}") from exc
            record = Record(raw["id"], raw["cardKey"], raw["videoHash"], raw["matchId"], image_file, raw["imageSha256"], raw["sourceId"], raw)
            records.append(record)
            images[record.id] = data
        return manifest, tuple(records), images


def split_by_video(records: Iterable[Record], validation_share: float = 0.2, test_share: float = 0.3) -> Split:
    """Deterministic split matching the TypeScript video-held-out implementation."""
    records = tuple(records)
    if not 0 <= validation_share < 1 or not 0 < test_share < 1 or validation_share + test_share >= 1:
        return Split((), (), (), (), (), (), (), ("Validation/test oranları geçersiz.",))
    videos = sorted({record.video_hash for record in records})
    if len(videos) < 2:
        return Split((), (), (), (), (), (), (), ("Video bazlı bölme için en az iki farklı video gerekli.",))
    validation_count = max(1, math.floor(len(videos) * validation_share + 0.5)) if validation_share > 0 and len(videos) >= 3 else 0
    test_count = max(1, min(len(videos) - validation_count - 1, math.floor(len(videos) * test_share + 0.5)))
    validation_videos = tuple(videos[:validation_count])
    test_videos = tuple(videos[validation_count:validation_count + test_count])
    validation_set, test_set = set(validation_videos), set(test_videos)
    train = tuple(r for r in records if r.video_hash not in validation_set and r.video_hash not in test_set)
    validation = tuple(r for r in records if r.video_hash in validation_set)
    test = tuple(r for r in records if r.video_hash in test_set)
    train_videos = tuple(sorted({r.video_hash for r in train}))
    actual_validation_videos = tuple(sorted({r.video_hash for r in validation}))
    actual_test_videos = tuple(sorted({r.video_hash for r in test}))
    match_sets = [{f"{r.video_hash}:{r.match_id}" for r in group} for group in (train, validation, test)]
    leakage_set: set[str] = set()
    for index, current in enumerate(match_sets):
        for other in match_sets[index + 1:]:
            leakage_set.update(current.intersection(other))
    leakage = tuple(sorted(leakage_set))
    blockers: list[str] = []
    if not train: blockers.append("Eğitim bölümünde görüntü yok.")
    if validation_share > 0 and not validation: blockers.append("Validation bölümünde görüntü yok.")
    if not test: blockers.append("Test bölümünde görüntü yok.")
    if leakage: blockers.append("Aynı maç farklı bölümlere dağılmış.")
    return Split(train, validation, test, train_videos, actual_validation_videos, actual_test_videos, leakage, tuple(blockers))


class CardImageDataset:
    """Lazy PyTorch Dataset adapter; imports torch only when instantiated."""
    def __init__(self, records: tuple[Record, ...], images: dict[str, bytes], labels: dict[str, int], image_size: int = 128):
        if Image is None:
            raise RuntimeError("Pillow eksik.")
        try:
            import torch
            from torch.utils.data import Dataset
        except ImportError as exc:
            raise RuntimeError("PyTorch eksik. requirements.txt içindeki bağımlılıkları kurun.") from exc
        self._torch = torch
        self.records, self.images, self.labels, self.image_size = records, images, labels, image_size
        self.Dataset = Dataset

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int):
        import numpy as np
        record = self.records[index]
        with Image.open(io.BytesIO(self.images[record.id])) as image:
            image = image.convert("RGB").resize((self.image_size, self.image_size))
            array = np.asarray(image, dtype="float32") / 255.0
        tensor = self._torch.from_numpy(array).permute(2, 0, 1)
        return tensor, self._torch.tensor(self.labels[record.card_key], dtype=self._torch.long)
