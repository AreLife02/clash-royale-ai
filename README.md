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
- Testler: `npm test` (Vitest).
- Rakip deste tahmini: bilinen kartlar ve görülmeyen yuvalar izlenir; olası kartları tahmin etmek için doğrulanmış deste verisi gerekir.

## Kart verisi hakkında

- `src/data/cards.ts`: kaynak veriden üretilmiştir, elle düzenlenmez.
- `src/data/cardTraits.ts`: elle verilen rol/etiketler. Yalnızca emin olunan kartlar yazıldı; diğer birimler `unclassified` kalır.
- `src/data/cardNamesTr.ts`: Türkçe adlar hafızadan yazıldı, oyundan doğrulanmadı; olmayanlar İngilizce görünür.
- Anlık görüntü oyundaki en yeni kartları içermeyebilir (ör. yakın zamanda eklenenler yok). Güncel `cards.json` ile yenilenmelidir.

## Aşama 4 — Replay öğrenme laboratuvarı

- Windows masaüstü uygulamasında yerel maç videosu seçme veya desteklenen YouTube bağlantılarını uygulama içinde oynatma.
- YouTube IFrame Player API ile video süresini ve oynatma konumunu takip etme; karar anlarını zaman damgası olarak işaretleme.
- Yerel videolarda video karesi yakalama ve kareler arasında gezinme; YouTube'da çapraz kaynak güvenlik sınırı nedeniyle görüntü karesi yerine zaman işareti kaydetme.
- Oyuncu adı, iksir, maç aşaması, görülen rakip kartları, eldeki kartlar, oynanan kart ve normalize yerleşim koordinatlarını elle etiketleme.
- Etiketleri sürümlü JSON veri kümesi olarak dışa/içe aktarma; metadata tarayıcı yerel depolamasında, yerel video kareleri ise IndexedDB içinde kalıcı ikili varlık olarak tutulur.
- Yerel kareler, uygulama yeniden açıldığında etiketli örneklerle yeniden yüklenir; aynı kareye bağlı birden fazla örnek varsa kare son örnek silinene kadar korunur.
- Etiketli örneklerden şeffaf en yakın komşu (nearest-neighbour) taklit başlangıç politikası.
- Veri kümesi doğrulaması ve temel taklit politikası testleri.

### Bilinen sınırlar

Yerel video kareleri çıkarılır. YouTube videoları gömülü oynatıcıyla izlenir ve zaman damgaları kaydedilir; YouTube'un çapraz kaynak güvenlik sınırı nedeniyle kare görüntüsü uygulamaya alınmaz. Kart, birlik, kule ve iksir tanıma henüz otomatik değildir. Bu alanlar için lisanslı/izinli maç videolarından hazırlanmış, doğrulanmış etiketli veri ve ayrı bir bilgisayarlı görü modeli gerekir. Mevcut taklit politikası gerçek bir derin öğrenme modeli değildir; yalnızca benzer etiketli durumları karşılaştırır. Gerçek maç verisi eklenmeden Mohammed Light'ın oyun tarzını öğrendiği söylenemez.

### Kullanım

1. Uygulamada **Maç analizi ve öğrenme** sekmesini aç.
2. Bir maç videosu seç ve oynatıcıyı kararın gerçekleştiği ana getir.
3. **Bu kareyi yakala** ile kareyi kaydet.
4. İksir, görülen kartlar, oynanan kart ve yaklaşık yerleşimi doğrula.
5. **Kararı eğitim verisine ekle** ile örneği kaydet.
6. Etiket metadata'sını JSON olarak dışa aktar. Not: Bu JSON dosyası IndexedDB'deki görüntü dosyalarını içermez; kare görüntülerinin başka bilgisayara taşınması için paketli medya dışa/içe aktarma adımı henüz eklenmedi.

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


## Aşama 4 — Maç durumu → strateji motoru

- \`src/engine/matchStrategy.ts\`, birleştirilmiş maç durumunu hamle değerlendirme girdisine çevirir.
- Güncel kendi iksiri ve el bilgisi yoksa motor öneri üretmez; eski gözlemleri canlıymış gibi kullanmaz.
- Rakip iksiri yalnızca doğrulandığında avantaj hesabına girer. Bilinmiyorsa puanlamada iksir avantajı bonusu uygulanmaz.
- Rakibin oynadığı kart geçmişi, bilinen deste kartlarından ayrı tutulur ve \`trackOpponent\` ile 4 kartlık döngü / sıradaki dönüş kartı çıkarılır.
- Replay Lab'de rakibin bilinen deste kartları ile sırayla oynadığı kart geçmişi ayrı ayrı etiketlenebilir.
- Karelerde tekrar tekrar girilen kümülatif rakip geçmişi, adaptör tarafından yalnızca yeni oynanışlar olarak aktarılır; tekrar sayılmaz.
- Güncel olarak izlenen rakip birlikleri, kart rolü ve doğrulanmış karşı-kart etiketleri üzerinden hafif bir eşleşme puanı alır. Yalnızca destede bulunduğu bilinen kartlar aktif tehdit kabul edilmez.
- Etiketli replay kararları; iksir, maç aşaması, el, rakibin bilinen kartları ve son 4 rakip oynanışı birlikte değerlendirilerek benzerlik aramasına girer.
- Replay Lab içindeki **Maçtan strateji üret** paneli iksir avantajını, rakip döngüsünü, olası eli, aktif tehditleri ve sıralanmış hamleleri gösterir.

**Sınırlar:** Bu hâlâ açıklanabilir başlangıç sezgiseli ve etiketli örneklerden en yakın komşu eşleştirmesidir. Otomatik görüntü tanıma, eğitilmiş sinir ağı, canlı oyun bağlantısı ve otomatik hamle gönderme yoktur. Rakibin oynanış geçmişi yalnızca doğrulanmış etiket girildiğinde döngü hesabına katılır. Rakip el tahmini, 8 kartlık deste bütünüyle görülmedikçe kesin el olarak sunulmaz.

**Testler:** \`src/engine/matchStrategy.test.ts\`, \`src/learning/replayMatchAdapter.test.ts\`, \`src/learning/dataset.test.ts\`, \`src/learning/imitation.test.ts\`.

## Güvenli kullanım

Uygulama analiz ve antrenman koçu olarak tasarlanmıştır. Oyuna otomatik hamle göndermez, hesap kimlik bilgisi istemez ve oyun istemcisini kontrol etmez.

## Aşama 3 — Maç durumu birleştirme

- `src/engine/matchStateTypes.ts`: zaman damgalı gözlem, kule, birlik ve güven/freshness tipleri.
- `src/engine/matchState.ts`: farklı karelerden gelen kısmi gözlemleri tek maç durumunda birleştirir.
- İksir ve oyuncu eli yalnızca açıkça gözlemlendiğinde güncellenir; rakip iksiri bilinmiyorsa `null` kalır.
- Kendi oynanan kartları, rakibin bilinen kartları ve doğrulanmış rakip kart geçmişi ayrı tutulur.
- Gözlemler 3 saniyeye kadar güncel, 3–12 saniye arası eskimekte, 12 saniyeden sonra eski olarak işaretlenir; eski değer gizlenmez.
- Uygulamada **Maç durumu** sekmesi sentetik örnekleri gösterir ve geliştirici/etiket verisi JSON gözlemi alabilir.

**Sınır:** Henüz YOLO ağırlığı veya canlı ekran yakalama bağlantısı yok. Paneldeki başlangıç örnekleri sentetiktir; otomatik kart/iksir/kule tanıma yapıldığı anlamına gelmez.

## Replay Lab → maç durumu bağlantısı

- `src/learning/replayMatchAdapter.ts`, Replay Lab'de doğrulanan her karar örneğini zaman damgalı manuel maç gözlemine çevirir.
- Replay Lab içinde seçili videonun kararları saniyeye göre sıralanır ve tek bir maç durumu panelinde birleştirilir.
- Kendi oynanan kartları, oyuncunun eli, elle doğrulanan iksir değerleri ve rakibin bilinen kartları aktarılır; rakip iksiri doğrulanmadıysa bilinmiyor olarak kalır.
- Farklı videoların zaman çizelgeleri birbirine karıştırılmaz.
- Rakibin bilinen kartları otomatik olarak oynanmış kart sayılmaz; birlik/kule konumu veya görüntü tanıma sonucu uydurulmaz.
- Testler: `src/learning/replayMatchAdapter.test.ts` ve `src/engine/matchState.test.ts`.

**Sınır:** Bu bağlantı insan tarafından etiketlenmiş replay kararlarıyla çalışır. YOLO modeli, gerçek otomatik tespit veya canlı oyun kontrolü henüz bağlı değildir.

## Aşama 5 — Farklı maçlarla çevrimdışı değerlendirme

- `src/learning/evaluation.ts`, her etiketli kararı yalnızca **başka videolardan** gelen örneklerle değerlendirir. Böylece aynı maçın yakın zamanlı karelerinin hem eğitim hem test verisine girmesi engellenir.
- Öğrenilmiş taklit politikasının Top-1 doğruluğu ve kapsaması; başlangıç sezgiselinin Top-1 doğruluğu ve Top-3 kapsaması; tahmini yerleşim koordinatlarının ortalama mutlak hatası raporlanır.
- Replay Lab içinde bu metrikler veri kümesi değiştikçe güncellenir.
- Aynı videodan başka bağımsız örnek yoksa karar test dışında bırakılır. Geçersiz veya elde bulunmayan kartla etiketlenmiş karar da değerlendirmeye alınmaz.
- Bu bir çevrimdışı etiket karşılaştırmasıdır; Clash Royale savaş simülatörü, kazanma oranı veya profesyonel oyuncu gücü ölçümü değildir.
- Testler: `src/learning/evaluation.test.ts`.

## Aşama 6 — sıralı karar zinciri denemesi

- `src/learning/decisionChain.ts`, her etiketli videonun karar noktalarını zaman damgasına göre sıralayıp tek bir karar zinciri olarak işler.
- Her videonun kararları, yalnızca diğer videolardan gelen örneklerle karşılaştırılır; aynı videodan eğitim/test sızıntısı yapılmaz.
- Yasal hamle oranı, Top-1 karar uyuşması, Top-3 kapsaması, AI'ın seçtiği kartların toplam iksir maliyeti, etiketli hamle maliyeti ve en uzun doğru karar serisi ölçülür.
- Replay Lab bu zincir ölçümlerini gösterir.
- **Sınır:** Sonraki gözlemler kayıtlı replay'den alındığı için AI'ın seçtiği hamlenin oyun dünyasını değiştirdiği varsayılmaz. Bu bir sıralı karar testi; gerçek Clash Royale fizik simülatörü değildir.
- Testler: `src/learning/decisionChain.test.ts`.


## Aşama 7 — güvenli oyun kontrolü sınırı

- `src/control/gameControl.ts`, gelecekteki oyun giriş adaptörüne geçmeden önce hamleleri doğrulayan bağımsız bir güvenlik kapısı sağlar.
- Hamle göndermek için kontrolün açıkça etkinleştirilmiş ve acil durdurmanın kapalı olması gerekir.
- Son gözlem 1,5 saniyeden eskiyse, zaman damgası geçersiz/gelecekteyse veya gözlem/hamle güveni %80'in altındaysa hamle reddedilir.
- Kartın doğrulanmış elde bulunması, iksirinin yeterli olması ve yerleşim koordinatlarının arena sınırlarında kalması zorunludur.
- Reddedilen hamle hiçbir işlem yapılmadan durdurulmalıdır.
- `GameInputAdapter` yalnızca gelecekteki adaptör için arayüz sözleşmesidir; bu aşamada Windows fare/klavye girdisi veya canlı oyun bağlantısı uygulanmamıştır.
- Testler: `src/control/gameControl.test.ts`.

**Sınır:** Bu aşama otomatik oynama özelliği değildir. Güvenilir ekran/kart/iksir algılama ve ayrı bir test ortamında doğrulanmış kontrol adaptörü olmadan gerçek maça hamle gönderilmez.

## ONNX görüntü modeli testi

- `vision-training/prepare_dataset.py` COCO verisini YOLO biçimine dönüştürür ve sınıf sırasını `classes.json` olarak kaydeder.
- `vision-training/train.py` eğitilen `best.pt` dosyasını ONNX'e aktarır; aynı eğitim klasörüne `classes.json` ve `training-summary.json` yazar.
- Masaüstü uygulamasındaki **Model testi** sekmesinde `.onnx`, eşleşen `classes.json` ve yerel maç ekran görüntüsü seçilerek tek kare algılama denenebilir.
- İlk kullanımda ONNX Runtime Web 1.22.0 ve WASM dosyaları jsDelivr üzerinden yüklenir; model ve ekran görüntüsü yerel olarak okunur.
- Model sınıfları `card_`, `unit_`, `tower_` veya `elixir_` önekiyle adlandırılmalıdır. Örnek: `unit_hog_rider`.

**Sınırlar:** Depoda eğitilmiş ONNX ağırlığı yoktur. Model testi yalnızca seçilen tek görüntü üzerinde çalışır; video akışı, otomatik OCR, canlı oyun yakalama ve oyun girdisi gönderme henüz bağlı değildir.
## Canlı ekran algılama ve model değerlendirme

Model testi sekmesinde `.onnx` + aynı eğitimden gelen `classes.json` seçildikten sonra **Ekranımı analiz et** düğmesiyle Windows ekranı kullanıcı izniyle paylaşılabilir. Model, seçilen ekranı yaklaşık 2 FPS hızında analiz eder; kutular ve güven puanları gösterilir. `src/learning/liveDecision.ts`, doğrulanmış tespitleri mevcut strateji motoruna aktarabilen köprü fonksiyonunu sağlar; iksir, kule canı ve arena geometrisi gibi henüz OCR/kalibrasyonla doğrulanmayan alanlar açıkça dış girdidir. Durdur düğmesi veya ekran paylaşımını sistemden kapatmak akışı keser. Bu özellik ekranı yalnızca okur, oyuna tıklamaz veya tuş göndermez.

Eğitimden sonra held-out maç bazlı validation sonuçlarını ölçmek için:

```powershell
python vision-training/evaluate.py --model runs/clash-royale/detector/weights/best.pt --data dataset-yolo/data.yaml
```

Rapor `evaluation-results.json` içine genel ve sınıf bazlı precision, recall, mAP50 ve mAP50-95 metriklerini yazar. Video bazlı ayırma metadatası bulunmayan image-level veri setlerinde değerlendirme güvenilir olmayabileceği için komut çalışmayı durdurur.

**Otomatik hamle gönderimi hâlâ kapalıdır.** Güvenlik kapısı mevcut olsa da bu projede işletim sistemi giriş adaptörü, doğrulanmış canlı maç durumu çıkarımı ve gerçek ağırlıklarla doğrulama bulunmuyor.