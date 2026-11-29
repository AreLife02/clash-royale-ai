# ONNX vision adapter

`src/learning/onnxDetector.ts` adapts a caller-owned ONNX Runtime session to the app's normalized `VisionFrameResult` contract.

## Supported model contract

- YOLOv8 detection export with a single output tensor shaped `[1, 4 + classCount, candidates]` or `[1, candidates, 4 + classCount]`.
- Each candidate contains `centerX, centerY, width, height` followed by one confidence score per class. The adapter expects decoded class scores (no separate objectness channel).
- Coordinates are measured in pixels in the square model input.
- Input is RGB, NCHW, float32, normalized to `0..1`; frames are letterboxed with RGB `(114, 114, 114)`.
- Class order must exactly match the training dataset/model class order.

## Integration boundary

The adapter deliberately does not bundle or load ONNX Runtime and does not choose a model file. The desktop app must supply:

1. An ONNX Runtime-compatible session with `inputNames`, `outputNames`, and `run()`.
2. A tensor factory that creates the runtime's float32 tensor.
3. The exact ordered class list (`name` and semantic `kind`).

Example wiring with an ONNX Runtime session:

```ts
const detector = createOnnxDetector({
  session,
  tensor: (data, dims) => new ort.Tensor('float32', data, dims),
  classes: [
    { name: 'card', kind: 'card' },
    { name: 'unit', kind: 'unit' },
    { name: 'tower', kind: 'tower' },
    { name: 'elixir', kind: 'elixir' }
  ]
});
const result = await detector.detect(videoElement);
```

The adapter performs letterboxing, RGB tensor preparation, output decoding, coordinate restoration, confidence filtering, validation, and class-aware NMS.

## Current limitations

- No ONNX Runtime package is installed or wired into the UI yet.
- No trained Clash Royale `.onnx` weights are bundled; a model trained from the project's labeled dataset is still required.
- This module does not capture the live game screen or send game inputs.
- YOLOv5 outputs, segmentation/pose outputs, quantized-specific tensor handling, and models with a separate objectness channel are not supported by this decoder.
- The adapter has unit tests for both output layouts and coordinate restoration; run `npm test` locally to execute the suite.
## Strategy-state mapping

`src/learning/visionMatchState.ts` converts recognized `card` and `unit` labels into the existing `MatchState` structure.

- Card detections are matched against the card catalog and populate `ownHand`.
- Unit detections populate `opponentThreats` only when an arena rectangle is supplied; the default player side is the bottom half.
- Unknown labels are returned in `unresolvedCardLabels` instead of being guessed.
- Tower and elixir detections are returned as ignored until dedicated OCR/value extraction exists. Numeric tower health and elixir must be supplied in the context.
- The mapper does not create actions or control the game.
## Desktop model test screen

The desktop app includes a **Model testi** tab. Select:

1. The exported `.onnx` file.
2. `classes.json` from the same training run (ordered exactly as the model output classes).
3. A local Clash Royale screenshot.

Press **Görüntüyü analiz et** to run a single-frame inference through ONNX Runtime Web (WASM) and draw normalized detections over the image. The first run downloads the pinned ONNX Runtime Web 1.22.0 JavaScript/WASM runtime from jsDelivr; model and screenshot files are read locally.

`prepare_dataset.py` writes `classes.json` into the dataset folder. `train.py` copies the ordered class list into the training run folder next to `training-summary.json` and the exported ONNX model.

This is a manual still-image test harness, not continuous video capture, OCR, or live gameplay. The ONNX export must use the documented YOLOv8 detection output contract. No model is included in the repository.
## Live screen inference

The **Ekranımı analiz et** action requests `getDisplayMedia()` directly from the user click, previews the selected display/window, and runs inference on the latest frame at a throttled ~2 FPS. The user can stop capture at any time; stopping also releases the media tracks. This path is read-only and never injects mouse or keyboard input.

## Held-out evaluation

Run `python vision-training/evaluate.py --model runs/clash-royale/detector/weights/best.pt --data dataset-yolo/data.yaml` after training. The script writes aggregate and per-class precision, recall, mAP50, and mAP50-95 to `evaluation-results.json`. It refuses image-level fallback splits because adjacent frames from the same match can leak between train and validation.