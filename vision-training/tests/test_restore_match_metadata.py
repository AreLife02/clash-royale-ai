import json
import tempfile
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from restore_match_metadata import restore


class RestoreMatchMetadataTests(unittest.TestCase):
    def test_restores_video_id_and_timestamp_by_unique_filename(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            template = {"images": [
                {"id": 1, "file_name": "match-a/match-a_frame_00001_00001.00s.jpg",
                 "video_id": "match-a", "video_url": "https://example.test/a", "timestamp_seconds": 1.0}
            ]}
            annotated = {"images": [
                {"id": 8, "file_name": "images/match-a_frame_00001_00001.00s.jpg", "width": 10, "height": 10}
            ], "annotations": [], "categories": []}
            template_path, annotated_path, output_path = root / "template.json", root / "annotated.json", root / "out.json"
            template_path.write_text(json.dumps(template), encoding="utf-8")
            annotated_path.write_text(json.dumps(annotated), encoding="utf-8")
            result = restore(annotated_path, template_path, output_path)
            restored = json.loads(output_path.read_text(encoding="utf-8"))
            self.assertEqual(result["images_restored"], 1)
            self.assertEqual(restored["images"][0]["video_id"], "match-a")
            self.assertEqual(restored["images"][0]["timestamp_seconds"], 1.0)

    def test_rejects_unmatched_annotated_images(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            template_path, annotated_path = root / "template.json", root / "annotated.json"
            template_path.write_text(json.dumps({"images": []}), encoding="utf-8")
            annotated_path.write_text(json.dumps({"images": [{"id": 1, "file_name": "unknown.jpg"}]}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "could not be matched"):
                restore(annotated_path, template_path, root / "out.json")


if __name__ == "__main__":
    unittest.main()
