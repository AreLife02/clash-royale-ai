import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from argparse import Namespace
from pathlib import Path

from PIL import Image

try:
    import torch
except ImportError:  # CI intentionally runs loader tests without torch.
    torch = None

from clash_royale_ml.infer import predict
from clash_royale_ml.train import train


def make_fixture_zip(path: Path) -> Path:
    records, images, image_hashes = [], {}, {}
    index = 0
    for video_index in range(4):
        video = f"{video_index + 1:064x}"
        for label_index, label in enumerate(("archers", "knight")):
            for sample_index in range(4):
                index += 1
                record_id = f"{index:032x}"
                color = (220, 30, 30) if label == "archers" else (30, 30, 220)
                buffer = io.BytesIO(); Image.new("RGB", (24, 24), color).save(buffer, format="JPEG")
                data = buffer.getvalue(); image_file = f"images/{record_id}.jpg"; digest = hashlib.sha256(data).hexdigest()
                images[image_file] = data; image_hashes[image_file] = digest
                records.append({
                    "schemaVersion": 2, "id": record_id, "cardKey": label,
                    "annotation": "human-verified", "verification": "human-verified-hand-presence", "sourceId": "source-a",
                    "matchId": f"match-{video_index}", "player": "blue", "timestampMs": index * 1000,
                    "frameFileName": f"frame-{index:06d}.jpg", "sessionId": str(index), "videoHash": video,
                    "slotIndex": label_index, "crop": {"x": .1, "y": .1, "width": .2, "height": .2},
                    "pixelCrop": {"x": 0, "y": 0, "width": 24, "height": 24, "imageWidth": 24, "imageHeight": 24},
                    "imageFile": image_file, "imageSha256": digest, "imageBytes": len(data),
                    "sourceFrameSha256": "e" * 64, "verifiedAt": "2026-11-30T00:00:00Z",
                })
    manifest = {"kind": "clash-royale-ai.card-images", "schemaVersion": 2, "exportedAt": "2026-11-30T00:00:00Z", "recordCount": len(records), "records": records, "imageHashes": image_hashes, "videoMetadata": []}
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        for image_file, data in images.items(): archive.writestr(image_file, data)
    return path


@unittest.skipIf(torch is None, "PyTorch kurulumu olmayan CI ortamında integration test atlanır")
class TrainingIntegrationTests(unittest.TestCase):
    def _args(self, dataset, output):
        return Namespace(dataset=str(dataset), output_dir=str(output), epochs=1, batch_size=8, image_size=16, learning_rate=1e-3, validation_share=.2, test_share=.3, min_records=1, min_classes=2, min_videos=3, seed=42, cpu=True)

    def test_train_checkpoint_reload_and_inference_abstention(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); dataset = make_fixture_zip(root / "fixture.zip"); output = root / "run"
            result = train(self._args(dataset, output))
            self.assertEqual(result["status"], "trained")
            checkpoint = output / "model.pt"; self.assertTrue(checkpoint.is_file())
            self.assertTrue((output / "training-result.json").is_file()); self.assertTrue((output / "training-report.md").is_file())
            self.assertIn("confusionMatrix", result["metrics"]["test"])
            image = root / "query.jpg"; Image.new("RGB", (24, 24), (220, 30, 30)).save(image, format="JPEG")
            accepted = predict(checkpoint, image, threshold=0.0, margin=0.0)
            self.assertEqual(accepted["status"], "accepted")
            self.assertTrue(accepted["cardKey"]); self.assertGreaterEqual(accepted["confidence"], 0.0)
            self.assertGreaterEqual(len(accepted["topCandidates"]), 1)
            self.assertIn("confidence", accepted["topCandidates"][0])
            uncertain = predict(checkpoint, image, threshold=1.1, margin=0.99)
            self.assertEqual(uncertain["status"], "uncertain")
            self.assertTrue(uncertain["abstained"]); self.assertIsNone(uncertain["cardKey"])

    def test_invalid_dataset_has_no_metrics(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); dataset = root / "broken.zip"; dataset.write_bytes(b"not a zip")
            result = train(self._args(dataset, root / "run"))
            self.assertEqual(result["status"], "dataset-invalid")
            self.assertEqual(result["metrics"], {})

    def test_insufficient_dataset_has_no_metrics(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); dataset = make_fixture_zip(root / "fixture.zip"); args = self._args(dataset, root / "run"); args.min_records = 1000
            result = train(args)
            self.assertEqual(result["status"], "insufficient-data")
            self.assertEqual(result["metrics"], {})


if __name__ == "__main__":
    unittest.main()
