#!/usr/bin/env python3
"""Evaluate a trained YOLO detector on the held-out validation split."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from ultralytics import YOLO

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', type=Path, required=True, help='Trained best.pt or exported ONNX model')
    parser.add_argument('--data', type=Path, default=Path('dataset-yolo/data.yaml'))
    parser.add_argument('--imgsz', type=int, default=640)
    parser.add_argument('--batch', type=int, default=8)
    parser.add_argument('--device', default='')
    parser.add_argument('--output', type=Path, default=Path('evaluation-results.json'))
    args = parser.parse_args()
    if not args.model.is_file(): parser.error(f'Model not found: {args.model}')
    if not args.data.is_file(): parser.error(f'Dataset not found: {args.data}')
    if args.imgsz < 320 or args.batch < 1: parser.error('imgsz must be >= 320 and batch must be positive')
    manifest_path = args.data.parent / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.is_file() else {}
    strategy = manifest.get('split', {}).get('strategy', 'unknown')
    source_groups = manifest.get('split', {}).get('source_groups', 0)
    if not strategy.startswith('grouped:') or source_groups < 2:
        raise SystemExit('Evaluation blocked: a verified match-grouped validation split with at least two source matches is required. Rebuild with video_id grouping.')
    model = YOLO(str(args.model))
    options = {'data': str(args.data), 'split': 'val', 'imgsz': args.imgsz, 'batch': args.batch, 'plots': True, 'save_json': True}
    if args.device: options['device'] = args.device
    metrics = model.val(**options)
    box = getattr(metrics, 'box', None)
    names = getattr(metrics, 'names', {}) or {}
    per_class = []
    if box is not None:
        maps = getattr(box, 'maps', [])
        precisions = getattr(box, 'p', [])
        recalls = getattr(box, 'r', [])
        ap50 = getattr(box, 'ap50', [])
        for index, name in enumerate(names.values() if isinstance(names, dict) else names):
            def at(values): return float(values[index]) if len(values) > index else None
            per_class.append({'class_id': index, 'name': name, 'precision': at(precisions), 'recall': at(recalls), 'map50': at(ap50), 'map50_95': at(maps)})
    summary = {
        'model': str(args.model.resolve()), 'dataset': str(args.data.resolve()),
        'split': 'val', 'split_strategy': strategy,
        'metrics': {str(key): float(value) for key, value in (getattr(metrics, 'results_dict', {}) or {}).items() if isinstance(value, (int, float))},
        'per_class': per_class,
        'manifest': {'images': manifest.get('images'), 'annotations': manifest.get('annotations'), 'classes': manifest.get('classes')}
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2), encoding='utf-8')
    print(json.dumps(summary, indent=2))

if __name__ == '__main__': main()