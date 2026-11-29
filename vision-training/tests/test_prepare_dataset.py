import json
import tempfile
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare_dataset import convert, safe_image_path


class PrepareDatasetTests(unittest.TestCase):
    def make_fixture(self, root: Path):
        images = root / "source"
        images.mkdir()
        (images / "frame-a.jpg").write_bytes(b"fake-image-a")
        (images / "frame-b.jpg").write_bytes(b"fake-image-b")
        coco = {
            "categories": [{"id": 1, "name": "unit"}, {"id": 2, "name": "tower"}],
            "images": [
                {"id": 1, "file_name": "frame-a.jpg", "width": 100, "height": 80},
                {"id": 2, "file_name": "frame-b.jpg", "width": 200, "height": 100},
            ],
            "annotations": [
                {"id": 1, "image_id": 1, "category_id": 1, "bbox": [10, 20, 30, 20], "attributes": {"label": "Knight"}},
                {"id": 2, "image_id": 2, "category_id": 2, "bbox": [50, 25, 100, 50], "attributes": {"label": "Princess Tower"}},
            ],
        }
        coco_path = root / "annotations.json"
        coco_path.write_text(json.dumps(coco), encoding="utf-8")
        return coco_path, images

    def test_converts_coco_to_yolo_and_preserves_fine_labels(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            output = root / "out"
            manifest = convert(coco, images, output, 0.5, 42)
            self.assertEqual(manifest["annotations"], 2)
            self.assertEqual(manifest["images"], {"train": 1, "val": 1})
            self.assertIn("unit_knight", manifest["classes"])
            self.assertIn("tower_princess_tower", manifest["classes"])
            label_files = list((output / "labels").rglob("*.txt"))
            self.assertEqual(len(label_files), 2)
            self.assertTrue(all(path.read_text(encoding="utf-8").strip() for path in label_files))
            self.assertTrue((output / "data.yaml").is_file())

    def test_rejects_path_traversal(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.assertRaises(ValueError):
                safe_image_path(root, "../outside.jpg")

    def test_rejects_missing_image(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            (images / "frame-a.jpg").unlink()
            with self.assertRaises(FileNotFoundError):
                convert(coco, images, root / "out", 0.5, 42)

    def test_rejects_single_image_dataset(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            data = json.loads(coco.read_text(encoding="utf-8"))
            data["images"] = data["images"][:1]
            data["annotations"] = data["annotations"][:1]
            coco.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaises(ValueError):
                convert(coco, images, root / "out", 0.2, 42)


if __name__ == "__main__":
    unittest.main()
