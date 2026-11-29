# Clash Royale vision model training

This folder contains the first real detector-training pipeline. It does **not** include trained weights: a useful model requires a labeled replay dataset created in the desktop app.


## 0. Automatically collect replay frames

Install the Python dependencies (Python 3.10+). FFmpeg should be available on PATH for video formats that require it.

Extract frames from one or more local videos or YouTube replay URLs that you own or are authorized to download:

```powershell
python -m pip install -r vision-training/requirements.txt
python vision-training/collect_replay_frames.py --source "C:\\Replays\\match1.mp4" "https://www.youtube.com/watch?v=VIDEO_ID" --output .\\replay-collection --interval 1.0 --dedupe-distance 4
```

The collector samples at a configurable interval, removes near-identical consecutive frames using a perceptual difference hash, preserves a stable `video_id` and timestamp on every COCO image, and writes:
- `replay-collection/frames/<video_id>/`: extracted JPEG frames
- `replay-collection/annotations.json`: COCO annotation template with match IDs (annotations are intentionally empty)
- `replay-collection/collection-manifest.json`: source, duration, sampled/kept frame counts and duplicate counts

YouTube's embedded player cannot expose video pixels to the desktop app because of browser cross-origin restrictions. This separate command-line collector downloads the user-supplied source with yt-dlp; use it only where you have the right to download/process the video and comply with the platform's terms. It does not bypass private videos, DRM, or access controls.

Annotate the extracted images in a COCO-compatible annotation tool. Keep each image's `video_id` unchanged when exporting. The collector does not invent boxes or class labels.


After annotating in an external COCO-compatible tool, restore the collector's match IDs and timestamps before auditing. The collector embeds a unique video prefix in each frame filename so flattened exports can still be matched:

```powershell
python vision-training/restore_match_metadata.py --annotated .\\annotator-export\\instances_default.json --template .\\replay-collection\\annotations.json --output .\\replay-collection\\annotations-labeled.json
python vision-training/dataset_report.py --coco .\\replay-collection\\annotations-labeled.json --images .\\replay-collection\\frames --output .\\dataset-quality-report.json
```

A per-match `contact-sheet.jpg` is also created to quickly review extracted frames before spending time labeling them. The collector reports how many near-duplicate frames it skipped; always visually review contact sheets for missed gameplay moments and unusual video layouts.

## Dataset quality report

Before conversion, inspect coverage and integrity:

```powershell
python vision-training/dataset_report.py --coco .\\replay-collection\\annotations.json --images .\\replay-collection\\frames --output .\\dataset-quality-report.json --minimum-per-class 100 --expected-class unit_knight --expected-class unit_hog_rider --expected-class tower_princess_tower
```

The report lists per-class box counts, missing expected classes, underrepresented classes, exact duplicate image files, missing image assets, missing match IDs, frames per match and whether a match-safe split is possible. Add `--expected-class` for every class required by the intended model. A low count is a warning, not proof of sufficient visual diversity.

Then convert the annotated collection:

```powershell
python vision-training/prepare_dataset.py --coco .\\replay-collection\\annotations.json --images .\\replay-collection\\frames --output .\\dataset-yolo --val-ratio 0.2 --seed 42
```

The default is fail-closed: at least two distinct match IDs are required and all frames from one match remain in one split. The image-level override is for explicitly labeled prototypes only; training and evaluation reject that split strategy by default.

## 1. Export labeled frames

In ReplayLab, capture frames from a local replay, draw boxes around objects, and choose meaningful names (for example `Knight`, `Hog Rider`, `Princess Tower`). Export the COCO JSON and all referenced image files into one folder. The JSON and images must be kept together; the current UI downloads them as separate files.

Aim for hundreds of varied examples per class, across different arenas, animations, zoom levels, and match phases. Keep labels consistent. A detector cannot learn a class that was never labeled.

## 2. Convert COCO to YOLO

Python 3.10+ recommended:

```powershell
python vision-training/prepare_dataset.py --coco .\\clash-royale-vision-coco.json --images .\\exported-images --output .\\dataset-yolo --val-ratio 0.2 --seed 42
```

The converter uses the annotation's `attributes.label` as the fine-grained class name and keeps the broad COCO category as a prefix. It validates image references, dimensions, category IDs, bounding boxes and safe image paths before writing normalized YOLO boxes.\n\nFor a trustworthy validation score, images from the same match must stay in the same split. The converter groups by the COCO image field `video_id` when present. If that field is absent, it falls back to image-level splitting and writes a warning to `manifest.json`; this fallback can leak near-identical frames between train and validation. ReplayLab now writes the stable source identifier to each COCO image as `video_id`, so frames captured from one local match stay together. Older exports without this field must be annotated with match IDs or explicitly marked as an unsafe prototype. You can use `--group-field` to select another per-video COCO image field.

## 3. Train

Install dependencies:

```powershell
python -m pip install -r vision-training/requirements.txt
```

Then train a small starter detector:

```powershell
python vision-training/train.py --data dataset-yolo/data.yaml --model yolo11n.pt --epochs 100 --imgsz 640 --batch 8 --device 0 --workers 0 --seed 42
```

Use `--device cpu` if no supported NVIDIA CUDA GPU is available. CPU training may be very slow. For a first experiment, reduce epochs/batch if memory is limited.

The script refuses image-level fallback splits by default because adjacent frames can leak across train and validation. Only use `--allow-image-level-split` for a clearly marked prototype run when no per-match metadata exists. Training is deterministic for the selected seed, defaults to zero data-loader workers for Windows stability, exports the best checkpoint to ONNX, and writes `training-summary.json` with the run settings and available validation metrics. Test on replay matches that were not used for training before treating predictions as reliable.

## Current limitations

- This is a training pipeline, not a pretrained model. No automatic card/unit/tower/elixir recognition is active in the app yet.
- The current four broad categories are not enough by themselves to distinguish individual cards; use consistent object names in the annotation label field.\n- Review `dataset-yolo/manifest.json` before training. Check class counts and the split strategy; stop if it reports the image-level fallback for a dataset containing multiple frames from the same match.
- The app's runtime ONNX loading and inference integration is the next engineering step after a real model and representative dataset exist.
- Elixir is often better handled as a dedicated HUD region/value recognizer rather than a generic object detector; this pipeline currently treats it as a box-labeled class.
