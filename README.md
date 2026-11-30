# Clash Royale AI

Windows masaüstü için geliştirilen, önce 1v1 maç stratejisi analizine odaklanan bir prototip.

## Şu anki durum

- Electron + React + TypeScript masaüstü uygulaması
- Manuel maç durumu girişi ve açıklanabilir başlangıç strateji sezgiseli
- Kart kataloğu ve kart döngüsü / rakip döngüsü / iksir / eşleşme modülleri
- Replay Lab: sekiz doğrulanmış video bağlantısı, JSON olay içe aktarma/yerel saklama ve FFmpeg ile yerel videodan 2/5/10 saniye aralıklı kare çıkarımı (varsayılan 5 saniye, 900 kare sınırı, kaynak videonun gerçek kare zaman damgaları)
- Replay event şeması: kart oynama, kule hasarı, kule yıkımı, iksir aşaması ve maç sonucu
- Kaynak ve olay doğrulaması; yalnızca insan tarafından doğrulanmış kart olayları öğrenme kapsamına girer
- Video bazlı veri hazırlık raporu; her kart için bağımsız video kapsamını ölçer ve makine önerilerini etiket saymaz
- İnsan onaylı olaylarla kare dosyalarını tam kaynak/maç/oyuncu/zaman damgası eşleşmesi üzerinden birleştiren sürümlü görüntü veri seti manifesti
- Video kimliğine göre sızıntısız train/test ayırma altyapısı
- Açık mesafe eşiği ve belirsiz sonucu olan deneysel 8x8 RGB kart prototip tanıma temeli
- Doğrulanmış olaylardan ihtiyatlı maç durumu çıkarımı ve insan kararlarıyla çevrimdışı strateji uyum ölçümü
- GitHub Actions: typecheck, Vitest ve üretim derlemesi

> Önemli: Video bağlantılarının eklenmesi, videoların indirildiği veya AI'ın bunlardan otomatik öğrendiği anlamına gelmez. Henüz otomatik video analizi ya da gerçek maç görüntüleriyle eğitilmiş model yoktur. Replay Lab şu anda kaynak havuzunu ve veri hazırlama altyapısını gösterir.

## Replay Learning

Ayrıntılar için [docs/replay-learning.md](docs/replay-learning.md) dosyasına bak. Gerçek maç verisinden model ve uçtan uca AI'a geçiş kapıları için [docs/real-match-data-pipeline.md](docs/real-match-data-pipeline.md) dosyasına bak.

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

## Sıradaki teknik aşamalar

1. Çıkarılan kareleri Replay Lab içinde önizleme ve zaman damgasıyla gösterme.
2. Kart tanıma önerileri ve güven/provenance bilgisi.
3. İnsan düzeltmesi sonrası olayların eğitim kümesine alınması.
4. Maç bazında ayrılmış eğitim/doğrulama verisiyle arketip politikalarının değerlendirilmesi.

## Güvenli kullanım

Uygulama analiz ve antrenman koçu olarak tasarlanmıştır. Oyuna otomatik hamle göndermez, hesap kimlik bilgisi istemez ve oyun istemcisini kontrol etmez.
