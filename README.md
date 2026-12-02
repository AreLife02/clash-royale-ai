# CR OTO — Autonomous Clash Royale AI

CR OTO'nun nihai amacı, **Clash Royale'i kendi başına oynayabilen bir yapay zekâ geliştirmek.**

Oyuncu maçı başlatıp yapay zekâyı izler. Yapay zekâ ise oyun ekranını takip eder, savaşın durumunu anlar, kendi stratejik kararlarını verir ve uygun hamleleri oyun arayüzüne göndererek maçı insan müdahalesi olmadan oynamayı hedefler.

## Nihai hedef

- **Oyunu algılama:** Arena, kuleler, iksir miktarı, eldeki kartlar, rakibin hamleleri ve savaş durumunu ekrandan tanımak.
- **Karar verme:** Hangi kartın ne zaman ve nereye oynanacağını; savunma, saldırı ve iksir yönetimini belirlemek.
- **Oyunu kontrol etme:** Seçilen kartı doğru zamanda ve doğru konuma uygulamak.
- **Strateji geliştirme:** Maç sonuçlarını ve doğrulanmış oyun verilerini kullanarak karar politikasını iyileştirmek.
- **Bağımsız oynama:** Maçı baştan sona mümkün olduğunca insan müdahalesi olmadan yönetmek.

## Nasıl çalışması hedefleniyor?

1. Ekran görüntüsünden oyun durumunu çıkarır.
2. Mevcut durumu ve rakibin olası tehditlerini değerlendirir.
3. Stratejisine göre bir sonraki hamleyi seçer.
4. Hamleyi oyun arayüzüne uygular.
5. Sonucu gözlemleyip sonraki kararını günceller.
6. Doğrulanmış maç verileriyle zaman içinde gelişir.

## Mevcut geliştirme aşaması

Proje henüz kendi başına maç oynayabilen tamamlanmış bir yapay zekâ değildir. Şu an hedefe ulaşmak için gereken temel altyapı geliştirilmektedir:

- Windows masaüstü uygulaması (Electron, React ve TypeScript)
- Kart kataloğu ve kart/deste döngüsü, iksir ve eşleşme analiz modülleri
- Replay Lab ile maç videosu ve olay verisi hazırlama altyapısı
- İnsan tarafından doğrulanan maç olayları ve görüntülerinden veri kümesi oluşturma
- Model eğitimi, sınıflandırıcı değerlendirmesi ve veri doğrulama çalışmaları

**Önemli:** Mevcut sürümün oyuna otomatik hamle gönderdiği veya kendi başına maç oynadığı iddia edilmez. Ekranı algılama, güvenilir karar verme ve oyun kontrolünü birleştiren otonom oyuncu henüz geliştirme hedefidir.

## Replay Learning and verified data

Replay Lab prepares match videos and human-reviewed replay data. It does not download videos or automatically treat machine suggestions as verified events.

- Sources are maintained in [src/learning/sources.ts](src/learning/sources.ts), with video identity, channel, players, archetypes, publication date and duration metadata when verified.
- Replay events follow [src/learning/types.ts](src/learning/types.ts) and are validated through [src/learning/import.ts](src/learning/import.ts).
- Only human-confirmed card-play events enter replay learning metrics; seeing a card in hand is kept separate from confirming that it was played.
- The video-based dataset pipeline packages human-verified card images with source video hash, extraction session, frame timestamp, player side, slot, crop and image SHA-256 provenance.
- Dataset quality and video-held-out split reports are used to detect missing provenance, imbalance, duplicate images and train/test leakage.
- The Python baseline trains only when the dataset and held-out partitions meet explicit requirements. No real-model accuracy or win-rate claim is made before real dataset/checkpoint validation.

For implementation details, see [docs/replay-learning.md](docs/replay-learning.md), [docs/real-match-data-pipeline.md](docs/real-match-data-pipeline.md), and [docs/training-image-dataset.md](docs/training-image-dataset.md).

## Geliştirme yol haritası

1. **Güvenilir algılama:** Kartları, iksiri, kuleleri, oyun alanını ve maç olaylarını doğru tanımak.
2. **Gerçek maç verisi:** İnsan tarafından doğrulanmış görüntü ve olaylardan güvenilir eğitim/veri seti oluşturmak.
3. **Model değerlendirmesi:** Kart tanıma ve oyun durumu çıkarımını ayrılmış gerçek maç verileri üzerinde ölçmek.
4. **Strateji ajanı:** Oyun durumuna göre kart ve konum seçen, savunma/saldırı kararları veren politika geliştirmek.
5. **Oyun kontrolü:** Seçilen hamleleri kontrollü biçimde oyun arayüzüne uygulamak.
6. **Uçtan uca test:** Yapay zekânın maçları baştan sona oynayabildiğini ve performansını gerçekçi testlerle doğrulamak.
7. **Sürekli gelişim:** Sonuçları analiz ederek stratejiyi ve karar kalitesini iyileştirmek.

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

## Proje ilkesi

Öncelik gösterişli bir demo değil, gerçekten çalışan ve ölçülebilen otonom bir oyuncu geliştirmektir. Model başarısı veya maç kazanma performansı, gerçek veriler ve tekrarlanabilir testlerle doğrulanmadan iddia edilmez.
