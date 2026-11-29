import json
import tempfile
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dataset_report import audit


class DatasetReportTests(unittest.TestCase):
    def test_reports_class_coverage_and_match_safety(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            frames = root / "frames"
            frames.mkdir()
            (frames / "a.jpg").write_bytes(b"frame-a")
            (frames / "b.jpg").write_bytes(b"frame-b")
            coco = {
                "categories": [{"id": 1, "name": "unit"}],
                "images": [
                    {"id": 1, "file_name": "a.jpg", "width": 100, "height": 80, "video_id": "match-a"},
                    {"id": 2, "file_name": "b.jpg", "width": 100, "height": 80, "video_id": "match-b"},
                ],
                "annotations": [
                    {"id": 1, "image_id": 1, "category_id": 1, "bbox": [1, 2, 20, 20],
                     "attributes": {"label": "Knight"}}
                ],
            }
            path = root / "annotations.json"
            path.write_text(json.dumps(coco), encoding="utf-8")
            result = audit(path, frames, ["unit_knight", "unit_hog_rider"], 2)
            self.assertTrue(result["train_validation_split_safe"])
            self.assertEqual(result["matches"], 2)
            self.assertEqual(result["classes"]["unit_knight"], 1)
            self.assertEqual(result["expected_classes_missing"], ["unit_hog_rider"])
            self.assertIn("unit_knight", result["classes_below_minimum"])

    def test_detects_missing_match_ids_and_exact_duplicates(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            frames = root / "frames"
            frames.mkdir()
            payload = b"same-image"
            (frames / "a.jpg").write_bytes(payload)
            (frames / "b.jpg").write_bytes(payload)
            coco = {
                "categories": [{"id": 1, "name": "unit"}],
                "images": [
                    {"id": 1, "file_name": "a.jpg", "width": 10, "height": 10},
                    {"id": 2, "file_name": "b.jpg", "width": 10, "height": 10},
                ],
                "annotations": [],
            }
            path = root / "annotations.json"
            path.write_text(json.dumps(coco), encoding="utf-8")
            result = audit(path, frames, [], 1)
            self.assertFalse(result["train_validation_split_safe"])
            self.assertEqual(len(result["duplicate_file_groups"]), 1)
            self.assertEqual(len(result["images_without_video_id"]), 2)


if __name__ == "__main__":
    unittest.main()
