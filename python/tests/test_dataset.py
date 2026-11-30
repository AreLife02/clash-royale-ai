import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image

from clash_royale_ml.dataset import load_package, split_by_video


def jpeg_bytes(color):
    buffer = io.BytesIO()
    Image.new("RGB", (8, 8), color).save(buffer, format="JPEG")
    return buffer.getvalue()


def record(index, video):
    image = jpeg_bytes((index * 30 % 255, 20, 40))
    digest = hashlib.sha256(image).hexdigest()
    record_id = f"{index + 1:032x}"
    return {
        "schemaVersion": 2, "id": record_id, "cardKey": "knight" if index % 2 == 0 else "archers",
        "annotation": "human-verified", "verification": "human-verified-hand-presence", "sourceId": "source-a",
        "matchId": f"match-{index}", "player": "blue", "timestampMs": index * 1000, "frameFileName": f"frame-{index + 1:06d}.jpg",
        "sessionId": str(index + 1), "videoHash": video, "slotIndex": 0,
        "crop": {"x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2},
        "pixelCrop": {"x": 0, "y": 0, "width": 8, "height": 8, "imageWidth": 8, "imageHeight": 8},
        "imageFile": f"images/{record_id}.jpg", "imageSha256": digest, "imageBytes": len(image),
        "sourceFrameSha256": "e" * 64, "verifiedAt": "2026-11-30T00:00:00Z", "_bytes": image,
    }


class DatasetTests(unittest.TestCase):
    def test_loads_and_verifies_real_jpegs(self):
        item = record(0, "a" * 64)
        manifest = {"kind": "clash-royale-ai.card-images", "schemaVersion": 2, "exportedAt": "2026-11-30T00:00:00Z", "recordCount": 1, "records": [{k: v for k, v in item.items() if k != "_bytes"}], "imageHashes": {item["imageFile"]: item["imageSha256"]}, "videoMetadata": []}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "data.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("manifest.json", json.dumps(manifest))
                archive.writestr(item["imageFile"], item["_bytes"])
            _, records, images = load_package(path)
            self.assertEqual(len(records), 1)
            self.assertEqual(images[records[0].id], item["_bytes"])

    def test_rejects_tampered_image_bytes(self):
        item = record(0, "a" * 64)
        manifest = {"kind": "clash-royale-ai.card-images", "schemaVersion": 2, "exportedAt": "2026-11-30T00:00:00Z", "recordCount": 1, "records": [{k: v for k, v in item.items() if k != "_bytes"}], "imageHashes": {item["imageFile"]: item["imageSha256"]}, "videoMetadata": []}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "tampered.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("manifest.json", json.dumps(manifest))
                archive.writestr(item["imageFile"], item["_bytes"] + b"tampered")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                load_package(path)

    def test_rejects_machine_proposed_records(self):
        item = record(0, "a" * 64); item["annotation"] = "machine-proposed"
        manifest = {"kind": "clash-royale-ai.card-images", "schemaVersion": 2, "exportedAt": "2026-11-30T00:00:00Z", "recordCount": 1, "records": [{k: v for k, v in item.items() if k != "_bytes"}], "imageHashes": {item["imageFile"]: item["imageSha256"]}, "videoMetadata": []}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "machine.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("manifest.json", json.dumps(manifest)); archive.writestr(item["imageFile"], item["_bytes"])
            with self.assertRaisesRegex(ValueError, "insan doğrulamalı"):
                load_package(path)

    def test_split_is_deterministic_and_video_held_out(self):
        records = []
        for index, video in enumerate(["a" * 64, "b" * 64, "c" * 64, "d" * 64]):
            item = record(index, video)
            records.append(type("Record", (), {"video_hash": video, "match_id": item["matchId"], "card_key": item["cardKey"]})())
        first = split_by_video(records)
        second = split_by_video(records)
        self.assertEqual(first.test_videos, second.test_videos)
        self.assertEqual(set(first.train_videos).intersection(first.test_videos), set())
        self.assertEqual(first.leakage, ())


if __name__ == "__main__":
    unittest.main()
