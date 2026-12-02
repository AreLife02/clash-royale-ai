# Gerçek kart tanıma modeli ve eğitim pipeline’ı

Bu aşama, PR #20’deki `manifest.json` şema v2 ZIP paketini okuyan bağımsız Python/PyTorch baseline’ı ekler. Mevcut 8×8 RGB matcher eğitilmiş model değildir ve bu pipeline tarafından kullanılmaz.

## Kurulum

```bash
cd python
python -m venv .venv
. .venv/bin/activate                 # Windows: .venv\\Scripts\\activate
python -m pip install -r requirements.txt
```

## Eğitim

```bash
python -m clash_royale_ml.train \
  --dataset /path/to/current.zip \
  --output-dir /path/to/model-output \
  --epochs 10 --cpu
```

ZIP içindeki her JPEG ve SHA-256 doğrulanır. Split, TypeScript uygulamasındaki deterministik video bazlı algoritmayı takip eder; aynı `videoHash` train/validation/test bölümlerinin yalnızca birinde bulunabilir. Eğitim varsayılan olarak en az 100 doğrulanmış görüntü, 2 sınıf ve 3 video ister. Koşullar sağlanmazsa `training-result.json` ve `training-report.md` oluşturulur, durum `insufficient-data` olur ve sahte metrik üretilmez. PyTorch yoksa durum `dependency-missing` olur.

Baseline model `cr-card-cnn-baseline@0.1.0` adlı küçük bir CNN’dir. Her epoch için train loss/accuracy ve validation loss/accuracy kaydedilir. Test metriği yalnızca eğitim sonunda, görülmemiş video bölümü üzerinde raporlanır. Checkpoint `model.pt` içinde model sürümü, label mapping, image size ve split video listeleri bulunur.

## Inference ve abstention

```bash
python -m clash_royale_ml.infer \
  --checkpoint model-output/model.pt \
  --image card.jpg \
  --threshold 0.70 --margin 0.15
```

Güven skoru threshold’un altında veya en iyi ve ikinci aday arasındaki marj yetersizse sonuç `status: uncertain`, `abstained: true`, `cardKey: null` olur. Bu durumda sistem insan doğrulamasının yerine geçmez.

## Masaüstü entegrasyonu

Electron ana süreci, uygulamanın `userData/training-dataset/current.zip` paketini ve `userData/card-models/<timestamp>` çıktı klasörünü kullanarak `ml:train` IPC çağrısını Python CLI’a yönlendirir. Python yolu `CLASH_ROYALE_PYTHON` ortam değişkeniyle özelleştirilebilir; varsayılan Windows’ta `python`, diğer sistemlerde `python3`’tür. Python kodu paketlenmiş uygulamaya dahil edilir. Eğitim sonucu JSON ve Markdown yollarıyla renderer’a döner.

Gerçek JPEG arşivi yeterli değilse masaüstü paneli eğitimi başlatmaz veya Python raporundaki açık durum mesajını gösterir. Sahte veriyle başarı iddiası yoktur.
