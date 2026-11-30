# Clash Royale AI

Windows masaüstü için geliştirilen, önce 1v1 maç stratejisi analizine odaklanan bir prototip.

## Şu anki durum

- Electron + React + TypeScript masaüstü uygulaması
- Manuel maç durumu girişi ve açıklanabilir başlangıç strateji sezgiseli
- Kart kataloğu ve kart döngüsü / rakip döngüsü / iksir / eşleşme modülleri
- Replay Lab: sekiz doğrulanmış video bağlantısı, JSON olay içe aktarma/yerel saklama ve FFmpeg ile yerel videodan 2/5/10 saniye aralıklı kare çıkarımı (varsayılan 5 saniye, 900 kare sınırı, kaynak videonun gerçek kare zaman damgaları)
- Replay event şeması: kart oynama, kule hasarı, kule yıkımı, iksir aşaması ve maç sonucu
- Kaynak ve olay doğrulaması; yalnızca insan tarafından doğrulanmış kart olayları öğrenme kapsamına girer
- Eğitim hazırlığı: örnek/sınıf kalite denetimi, video+maç grubu bazlı sızıntısız train/validation/test bölmesi ve kart tahmin değerlendirme raporu
- Görsel eşleşme güvenliği: düşük benzerlik ve birbirine yakın adaylar otomatik etiketlenmez; her aday insan incelemesi ister
- GitHub Actions: typecheck, Vitest ve üretim derlemesi

> Önemli: Video bağlantılarının eklenmesi, videoların indirildiği veya AI'ın bunlardan otomatik öğrendiği anlamına gelmez. Henüz otomatik video analizi ya da eğitilmiş profesyonel model yoktur. Replay Lab şu anda kaynak havuzunu ve veri hazırlama altyapısını gösterir.

## Replay Learning

Ayrıntılar için [docs/replay-learning.md](docs/replay-learning.md) dosyasına bak.

Kaynaklar [src/learning/sources.ts](src/learning/sources.ts) içinde tutulur. Her kayıt video kimliği, kanal, oyuncular, arketip etiketleri, yayın tarihi ve doğrulanmışsa süre bilgisi içerir.

Olay verileri [src/learning/types.ts](src/learning/types.ts) şemasını izler. JSON olay dizileri [src/learning/import.ts](src/learning/import.ts) ile doğrulanabilir. Makine tarafından önerilen olaylar insan kontrolünden geçmeden doğrulanmış eğitim verisi sayılmaz.

Başlangıç kaynakları:
- Profesyonel maçlar: CRL 2025/2026 ve Dünya Finalleri
- Deste oynanışları: özellikle uzun 2.6 Hog Cycle videosu, Royal Giant ve çoklu arketip eşleşmeleri
- Etiketlenen arketipler: Hog 2.6, Log Bait, X-Bow, Golem, LavaLoon, Miner Control, Graveyard ve Royal Giant

## Geliştirme

Gereksinimler: Windows 10/11, Node.js 20+ ve npm.

```powershell
npm install
npm run dev
```

Kontroller:

```powershell
npm run typecheck
npm test
npm run build
```

## Eğitim durumu ve sınırlar

`src/learning/training.ts` eğitim öncesi sınıf dağılımını ve örnek sayısını denetler, aynı video+maç grubunu tek bir train/validation/test bölümünde tutar ve insan etiketlerine karşı accuracy, coverage, precision, recall, F1 ve confusion matrix üretir. Değerlendirme fonksiyonuna yalnızca ayrılmış test örnekleri verilmelidir.

Bu araçlar eğitim/evaluasyon altyapısıdır; henüz eğitilmiş bir kart tanıma modeli değildir. Mevcut RGB benzerliği yalnızca inceleme adayı üretir. Gerçek performans ölçümü için uygulamada insan tarafından doğrulanmış ve birden fazla bağımsız maça yayılan örnekler gerekir.

## Güvenli kullanım

Uygulama analiz ve antrenman koçu olarak tasarlanmıştır. Oyuna otomatik hamle göndermez, hesap kimlik bilgisi istemez ve oyun istemcisini kontrol etmez.
