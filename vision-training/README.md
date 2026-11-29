# Clash Royale vision model training

This folder contains the first real detector-training pipeline. It does **not** include trained weights: a useful model requires a labeled replay dataset created in the desktop app.

## 1. Export labeled frames

In ReplayLab, capture frames from a local replay, draw boxes around objects, and choose meaningful names (for example `Knight`, `Hog Rider`, `Princess Tower`). Export the COCO JSON and all referenced image files into one folder. The JSON and images must be kept together; the current UI downloads them as separate files.

Aim for hundreds of varied examples per class, across different arenas, animations, zoom levels, and match phases. Keep labels consistent. A detector cannot learn a class that was never labeled.

## 2. Convert COCO to YOLO

Python 3.10+ recommended:

```powershell
python vision-training/prepare_dataset.py --coco .\\clash-royale-vision-coco.json --images .\\exported-images --output .\\dataset-yolo
```

The converter uses the annotation's `attributes.label` as the fine-grained class name and keeps the broad COCO category as a prefix. It creates deterministic train/validation splits and normalized YOLO boxes.

## 3. Train

Install dependencies:

```powershell
python -m pip install -r vision-training/requirements.txt
```

Then train a small starter detector:

```powershell
python vision-training/train.py --data dataset-yolo/data.yaml --model yolo11n.pt --epochs 100 --imgsz 640 --batch 8 --device 0
```

Use `--device cpu` if no supported NVIDIA CUDA GPU is available. CPU training may be very slow. For a first experiment, reduce epochs/batch if memory is limited.

The script exports the best checkpoint to ONNX after training. Keep the validation metrics and test on replay frames that were not used for training before treating predictions as reliable.

## Current limitations

- This is a training pipeline, not a pretrained model. No automatic card/unit/tower/elixir recognition is active in the app yet.
- The current four broad categories are not enough by themselves to distinguish individual cards; use consistent object names in the annotation label field.
- The app's runtime ONNX loading and inference integration is the next engineering step after a real model and representative dataset exist.
- Elixir is often better handled as a dedicated HUD region/value recognizer rather than a generic object detector; this pipeline currently treats it as a box-labeled class.
