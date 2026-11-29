# Clash Royale AI

Windows masaüstü için geliştirilen, önce 1v1 maç stratejisi analizine odaklanan bir prototip.

## Şu anki durum

- Electron + React + TypeScript başlangıç uygulaması
- Manuel maç durumu girişi
- 120 kartlık kataloğu (RoyaleAPI cr-api-data, 2026-11-29 anlık görüntüsü): iksir, tür, nadirlik, arena
- Katalog doğrulaması (`src/data/validate.ts`): yinelenen anahtar/kimlik, geçersiz iksir/tür/nadirlik yakalanır; bozuk veride uygulama başlamaz
- Basit, açıklanabilir 1v1 hamle puanlama sezgiseli
- Öneri gerekçeleri ve güven puanı
- Canlı oyun bağlantısı veya hesap otomasyonu yok

> Bu sürüm profesyonel oyuncu seviyesinde değildir. Strateji motoru yalnızca mimari başlangıçtır; kart verileri ve karar kuralları doğrulanıp genişletilmelidir.

## Strateji motoru modülleri (`src/engine`)

- `cycle.ts`: kendi kart döngümüz (el 4 + sıra 4, oynanan kart 4 kart sonra döner), 4 kart döngü maliyeti.
- `opponent.ts`: rakibin oynadığı kartlardan sıra/el çıkarımı (son 4 oynanan kart sıradadır), tutarsızlık denetimi.
- `elixir.ts`: iksir üretimi (2,8 sn/iksir, süre çarpanları), harcamaya göre iksir tahmini, avantaj ve takas.
- `matchup.ts`: etiketlere dayalı karşı kart ipuçları ve deste profili (sezgisel).
- Testler: `npm test` (Vitest). Henüz arayüze bağlanmadı (Aşama 4-5).
- Rakip deste tahmini: görülmeyen kart sayısı hesaplanır; olası kartları tahmin etmek için doğrulanmış deste verisi gerekir, henüz yok.

## Kart verisi hakkında

- `src/data/cards.ts`: kaynak veriden üretilmiştir, elle düzenlenmez.
- `src/data/cardTraits.ts`: elle verilen rol/etiketler. Yalnızca emin olunan kartlar yazıldı; diğer birimler `unclassified` kalır.
- `src/data/cardNamesTr.ts`: Türkçe adlar hafızadan yazıldı, oyundan doğrulanmadı; olmayanlar İngilizce görünür.
- Anlık görüntü oyundaki en yeni kartları içermeyebilir (ör. yakın zamanda eklenenler yok). Güncel `cards.json` ile yenilenmelidir.

## Gereksinimler

- Windows 10/11
- Node.js 20 veya üzeri
- npm

## Kurulum

```powershell
npm install
npm run dev
```

## Windows derleme

```powershell
npm run build
```

Bu başlangıç deposuna sonraki aşamada electron-builder ile Windows kurulum paketi eklenecek.

## Yol haritası

1. Doğrulanmış kart kataloğu ve kart özellikleri
2. Deste analizi, sinerji ve karşı deste değerlendirmesi
3. Rakip kart döngüsü ve iksir tahmini
4. Profesyonel maç/replay verilerinden strateji kuralları
5. Maç kaydı içe aktarma ve görüntü analizi
6. 2v2 ve diğer modlar için ayrı strateji profilleri

## Güvenli kullanım

Uygulama analiz ve antrenman koçu olarak tasarlanmıştır. Oyuna otomatik hamle göndermez, hesap kimlik bilgisi istemez ve oyun istemcisini kontrol etmez.
