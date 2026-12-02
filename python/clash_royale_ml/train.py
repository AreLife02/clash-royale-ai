"""Train/evaluate a real-image baseline without fabricating metrics.

Usage:
  python -m clash_royale_ml.train --dataset current.zip --output-dir model-output
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

from .dataset import load_package, split_by_video, CardImageDataset
from .model import MODEL_NAME, MODEL_VERSION, build_model


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def write_report(output: Path, result: dict) -> None:
    output.mkdir(parents=True, exist_ok=True)
    (output / "training-result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    lines = [
        "# Clash Royale Kart Tanıma Eğitim Raporu", "", f"- Durum: **{result['status']}**",
        f"- Model: `{result['model']['name']}@{result['model']['version']}`",
        f"- Oluşturulma: `{result['createdAt']}`", "",
        "## Veri özeti", "",
        f"- Toplam kayıt: {result['dataset']['records']}",
        f"- Kart sınıfı: {result['dataset']['classes']}",
        f"- Video: {result['dataset']['videos']}",
        f"- Train / validation / test: {result['dataset']['splitRecords']}",
        f"- Split leakage: {result['dataset']['leakage'] or 'yok'}", "",
    ]
    if result["status"] != "trained":
        lines += ["## Eğitim başlatılmadı", "", result.get("reason", "Veri veya ortam koşulları eğitim için uygun değil."), ""]
    else:
        lines += ["## Sonuçlar", "", "| Bölüm | Loss | Accuracy |", "|---|---:|---:|"]
        for section, metrics in result["metrics"].items():
            lines.append(f"| {section} | {metrics['loss']:.6f} | {metrics['accuracy']:.4f} |")
        test = result["metrics"].get("test", {})
        lines += ["", f"Test precision (macro): {test.get('precisionMacro', 0):.4f}", f"Test recall (macro): {test.get('recallMacro', 0):.4f}", f"Test F1 (macro): {test.get('f1Macro', 0):.4f}", "", "Accuracy ve diğer metrikler yalnızca held-out video bölümü için raporlanır; başarı garantisi değildir."]
    (output / "training-report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def empty_result(status: str, reason: str, dataset: dict, output: Path) -> dict:
    result = {"status": status, "reason": reason, "createdAt": utc_now(), "model": {"name": MODEL_NAME, "version": MODEL_VERSION}, "dataset": dataset, "metrics": {}}
    write_report(output, result)
    return result


def evaluate(model, loader, criterion, device, class_count: int):
    import torch
    model.eval()
    total_loss, correct, count = 0.0, 0, 0
    confusion = [[0 for _ in range(class_count)] for _ in range(class_count)]
    with torch.no_grad():
        for images, labels in loader:
            images, labels = images.to(device), labels.to(device)
            logits = model(images)
            total_loss += criterion(logits, labels).item() * labels.size(0)
            predictions = logits.argmax(dim=1)
            correct += (predictions == labels).sum().item()
            for actual, predicted in zip(labels.tolist(), predictions.tolist()): confusion[actual][predicted] += 1
            count += labels.size(0)
    precisions, recalls, f1s = [], [], []
    for index in range(class_count):
        true_positive = confusion[index][index]
        false_positive = sum(row[index] for row in confusion) - true_positive
        false_negative = sum(confusion[index]) - true_positive
        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
        precisions.append(precision); recalls.append(recall); f1s.append(2 * precision * recall / (precision + recall) if precision + recall else 0.0)
    return {"loss": total_loss / count if count else 0.0, "accuracy": correct / count if count else 0.0, "precisionMacro": sum(precisions) / class_count if class_count else 0.0, "recallMacro": sum(recalls) / class_count if class_count else 0.0, "f1Macro": sum(f1s) / class_count if class_count else 0.0, "confusionMatrix": confusion}


def train(args: argparse.Namespace) -> dict:
    output = Path(args.output_dir)
    if not isinstance(args.epochs, int) or args.epochs < 1:
        return empty_result("invalid-config", "Epoch sayısı en az 1 olmalı; checkpoint değiştirilmedi.", {"records": 0, "classes": 0, "videos": 0, "splitRecords": {}, "leakage": []}, output)
    try:
        import torch
        from torch.utils.data import DataLoader
    except ImportError:
        manifest = {"records": 0, "classes": 0, "videos": 0, "splitRecords": {"train": 0, "validation": 0, "test": 0}, "leakage": []}
        return empty_result("dependency-missing", "PyTorch eksik. `python -m pip install -r requirements.txt` çalıştırılmalı; model eğitimi başlatılmadı.", manifest, output)

    try:
        manifest, records, images = load_package(args.dataset)
    except Exception as exc:
        return empty_result("dataset-invalid", f"Dataset yüklenemedi; eğitim başlatılmadı: {exc}", {"records": 0, "classes": 0, "videos": 0, "splitRecords": {}, "leakage": []}, output)
    split = split_by_video(records, args.validation_share, args.test_share)
    all_labels = {record.card_key for record in records}
    train_labels = {record.card_key for record in split.train}
    missing_train_labels = sorted(all_labels - train_labels)
    labels_by_key = {key: index for index, key in enumerate(sorted(train_labels))}
    dataset_summary = {"records": len(records), "classes": len(labels_by_key), "datasetClasses": len(all_labels), "videos": len({record.video_hash for record in records}), "splitRecords": {"train": len(split.train), "validation": len(split.validation), "test": len(split.test)}, "splitVideos": {"train": list(split.train_videos), "validation": list(split.validation_videos), "test": list(split.test_videos)}, "leakage": list(split.leakage), "labels": labels_by_key, "manifestExportedAt": manifest.get("exportedAt")}
    blockers = list(split.blockers)
    if len(records) < args.min_records: blockers.append(f"En az {args.min_records} doğrulanmış görüntü gerekli (mevcut: {len(records)}).")
    if len(labels_by_key) < args.min_classes: blockers.append(f"En az {args.min_classes} kart sınıfı gerekli (mevcut: {len(labels_by_key)}).")
    if dataset_summary["videos"] < args.min_videos: blockers.append(f"En az {args.min_videos} farklı video gerekli (mevcut: {dataset_summary['videos']}).")
    if missing_train_labels: blockers.append(f"Eğitim bölümünde pozitif örneği olmayan sınıflar var: {', '.join(missing_train_labels)}.")
    test_labels = {record.card_key for record in split.test}
    missing_test_labels = sorted(set(labels_by_key) - test_labels)
    if missing_test_labels: blockers.append(f"Held-out test bölümünde sınıf yok: {', '.join(missing_test_labels)}.")
    if blockers:
        return empty_result("insufficient-data", " ".join(blockers), dataset_summary, output)

    random.seed(args.seed); torch.manual_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() and not args.cpu else "cpu")
    train_ds = CardImageDataset(split.train, images, labels_by_key, args.image_size)
    validation_ds = CardImageDataset(split.validation, images, labels_by_key, args.image_size)
    test_ds = CardImageDataset(split.test, images, labels_by_key, args.image_size)
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=0)
    validation_loader = DataLoader(validation_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)
    model = build_model(len(labels_by_key)).to(device)
    criterion = torch.nn.CrossEntropyLoss()
    optimizer = torch.optim.Adam(model.parameters(), lr=args.learning_rate)
    history = []
    for epoch in range(1, args.epochs + 1):
        model.train(); total_loss = correct = count = 0
        for batch_images, labels in train_loader:
            batch_images, labels = batch_images.to(device), labels.to(device)
            optimizer.zero_grad(); logits = model(batch_images); loss = criterion(logits, labels); loss.backward(); optimizer.step()
            total_loss += loss.item() * labels.size(0); correct += (logits.argmax(dim=1) == labels).sum().item(); count += labels.size(0)
        train_metrics = {"loss": total_loss / count if count else 0.0, "accuracy": correct / count if count else 0.0}
        validation_metrics = evaluate(model, validation_loader, criterion, device, len(labels_by_key))
        history.append({"epoch": epoch, "train": train_metrics, "validation": validation_metrics})
        print(json.dumps({"epoch": epoch, **train_metrics, "validationAccuracy": validation_metrics["accuracy"]}), flush=True)
    test_metrics = evaluate(model, test_loader, criterion, device, len(labels_by_key))
    output.mkdir(parents=True, exist_ok=True)
    checkpoint = output / "model.pt"
    torch.save({"model": model.state_dict(), "modelName": MODEL_NAME, "modelVersion": MODEL_VERSION, "labels": labels_by_key, "imageSize": args.image_size, "split": dataset_summary["splitVideos"], "createdAt": utc_now()}, checkpoint)
    result = {"status": "trained", "createdAt": utc_now(), "model": {"name": MODEL_NAME, "version": MODEL_VERSION, "checkpoint": str(checkpoint), "device": str(device)}, "dataset": dataset_summary, "metrics": {"train": history[-1]["train"], "validation": history[-1]["validation"], "test": test_metrics}, "history": history}
    write_report(output, result)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Clash Royale kart sınıflandırma baseline eğitimi")
    parser.add_argument("--dataset", required=True); parser.add_argument("--output-dir", required=True)
    parser.add_argument("--epochs", type=int, default=10); parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--image-size", type=int, default=128); parser.add_argument("--learning-rate", type=float, default=1e-3)
    parser.add_argument("--validation-share", type=float, default=0.2); parser.add_argument("--test-share", type=float, default=0.3)
    parser.add_argument("--min-records", type=int, default=100); parser.add_argument("--min-classes", type=int, default=2); parser.add_argument("--min-videos", type=int, default=3)
    parser.add_argument("--seed", type=int, default=42); parser.add_argument("--cpu", action="store_true")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    result = train(args)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result.get("status") == "trained" else 1


if __name__ == "__main__":
    sys.exit(main())
