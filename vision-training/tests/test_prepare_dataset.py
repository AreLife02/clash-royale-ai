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
            manifest = convert(coco, images, output, 0.5, 42, allow_image_level_split=True)
            self.assertEqual(manifest["annotations"], 2)
            self.assertEqual(manifest["images"], {"train": 1, "val": 1})
            self.assertIn("unit_knight", manifest["classes"])
            self.assertIn("tower_princess_tower", manifest["classes"])
            self.assertEqual(manifest["split"]["strategy"], "image-level-fallback:no-group-metadata")
            self.assertTrue(manifest["warnings"])
            label_files = list((output / "labels").rglob("*.txt"))
            self.assertEqual(len(label_files), 2)
            self.assertTrue(all(path.read_text(encoding="utf-8").strip() for path in label_files))
            self.assertTrue((output / "data.yaml").is_file())
            self.assertTrue((output / "manifest.json").is_file())


    def test_refuses_image_level_split_without_explicit_override(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            with self.assertRaisesRegex(ValueError, "No 'video_id' match metadata"):
                convert(coco, images, root / "out", 0.5, 42)

    def test_keeps_frames_from_the_same_video_in_one_split(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            data = json.loads(coco.read_text(encoding="utf-8"))
            for image_id, name, group in [(3, "frame-c.jpg", "video-a"), (4, "frame-d.jpg", "video-b")]:
                (images / name).write_bytes(b"fixture")
                data["images"].append({
                    "id": image_id, "file_name": name, "width": 100, "height": 80,
                    "video_id": group
                })
            data["images"][0]["video_id"] = "video-a"
            data["images"][1]["video_id"] = "video-b"
            data["annotations"].extend([
                {"id": 3, "image_id": 3, "category_id": 1, "bbox": [5, 5, 20, 20], "attributes": {"label": "Knight"}},
                {"id": 4, "image_id": 4, "category_id": 1, "bbox": [5, 5, 20, 20], "attributes": {"label": "Knight"}},
            ])
            coco.write_text(json.dumps(data), encoding="utf-8")
            output = root / "out"
            manifest = convert(coco, images, output, 0.5, 7)
            self.assertEqual(manifest["split"]["strategy"], "grouped:video_id")
            self.assertEqual(manifest["split"]["source_groups"], 2)
            train_names = {p.stem.split("_", 1)[0] for p in (output / "images/train").glob("*")}
            val_names = {p.stem.split("_", 1)[0] for p in (output / "images/val").glob("*")}
            self.assertTrue(train_names.isdisjoint(val_names))
            split_by_id = {int(p.stem.split("_", 1)[0]): split for split in ("train", "val")
                           for p in (output / "images" / split).glob("*")}
            self.assertEqual(split_by_id[1], split_by_id[3])
            self.assertEqual(split_by_id[2], split_by_id[4])


    def test_rejects_identical_image_content_across_splits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            (images / "frame-b.jpg").write_bytes((images / "frame-a.jpg").read_bytes())
            data = json.loads(coco.read_text(encoding="utf-8"))
            data["images"][0]["video_id"] = "match-a"
            data["images"][1]["video_id"] = "match-b"
            coco.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Identical image content appears"):
                convert(coco, images, root / "out", 0.5, 42)

    def test_rejects_path_traversal_and_windows_paths(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for unsafe in ("../outside.jpg", r"..\outside.jpg", r"C:\outside.jpg"):
                with self.subTest(path=unsafe), self.assertRaises(ValueError):
                    safe_image_path(root, unsafe)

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

    def test_rejects_duplicate_image_ids_and_invalid_boxes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            data = json.loads(coco.read_text(encoding="utf-8"))
            data["images"][1]["id"] = data["images"][0]["id"]
            coco.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Duplicate image id"):
                convert(coco, images, root / "out", 0.5, 42)

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            data = json.loads(coco.read_text(encoding="utf-8"))
            data["annotations"][0]["bbox"] = [90, 10, 30, 20]
            coco.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Bounding box outside"):
                convert(coco, images, root / "out", 0.5, 42)

    def test_rejects_annotations_with_unknown_image(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            coco, images = self.make_fixture(root)
            data = json.loads(coco.read_text(encoding="utf-8"))
            data["annotations"][0]["image_id"] = 999
            coco.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "unknown image"):
                convert(coco, images, root / "out", 0.5, 42)


if __name__ == "__main__":
    unittest.main()
