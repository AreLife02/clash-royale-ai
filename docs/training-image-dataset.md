# Gerçek görüntülü eğitim veri seti (şema v2)

Bu belge, Replay Lab'de insan tarafından etiketlenen kart eli yuvalarından gerçek JPEG
eğitim görüntüleri üreten, doğrulayan ve ZIP olarak dışa/içe aktaran akışı açıklar.

## Neden gerekli?

Önceki sürümlerde kart örnekleri yalnızca 8×8 RGB özellik vektörü ve `frame-000123.jpg`
gibi bir dosya adı saklıyordu. Aynı adlı kareler farklı videolarda ve farklı kare çıkarma
oturumlarında tekrar ettiği için bu bilgi eğitim görüntüsünü güvenilir biçimde tanımlamaya
yetmiyordu. Şema v2 her örneği gerçek piksele, videoya ve kareye bağlar.

## Veri modeli

Her kayıt (`DatasetImageRecord`) şunları içerir:

- `videoHash`: kaynak video dosyasının SHA-256 kimliği
- `sessionId`: FFmpeg kare çıkarma oturumu (sayısal dizin adı)
- `frameFileName`, `timestampMs`: kare dosyası ve videodaki zaman
- `sourceId`, `matchId`, `player`: kaynak video ve maç bağlamı
- `slotIndex`: 0–3 arası kart yuvası
- `crop`: kare içindeki normalize kırpma bölgesi
- `pixelCrop`: gerçekten kodlanan piksel dikdörtgeni ve kaynak görüntü boyutu
- `imageFile`, `imageSha256`, `imageBytes`: dışa aktarılan JPEG ve özeti
- `sourceFrameSha256`: tam karenin özeti
- `annotation: 'human-verified'`

Kayıt kimliği; video hash, oturum, kare adı, zaman damgası ve yuva indeksinin
deterministik SHA-256 kısaltmasıdır.

## İnsan doğrulaması

Veri seti yalnızca kullanıcı "Seçili kareyi bu kart olarak etiketle" dediğinde oluşan
yuva örneklerinden üretilir. Bu bir **kart elde görünüyor** gözlemidir; kartın oynandığı
anlamına gelmez. Kart oynama olayları (`ReplayEvent`) ayrı bir akıştır ve bu veri setine
karıştırılmaz. Köken bilgisi olmayan eski örnekler sessizce kabul edilmez; gerekçesiyle
dışlanır.

PR #13'teki `HandObservation` kayıtları PR #20 içinde `hand-observation-adapter.ts`
üzerinden `CardVisualSample` kayıtlarına dönüştürülür. Yeni kayıtlar
`verification: 'human-verified-hand-presence'` değerini, video hash'ini, kare oturumunu,
yuva indeksini ve kırpma bölgesini birlikte taşır. Eski PR #13 kayıtlarında bu alanlar
yoksa adapter hiçbirini tahmin etmez; her kaydı eksik alan gerekçesiyle reddeder.
`machine-proposed` kayıtlar da reddedilir. Aynı video/oturum/kare/zaman/yuva kimliği
için başka kart etiketi varsa çakışma olarak raporlanır.

## Dışa aktarma paketi

Tek bir ZIP dosyası:

```
manifest.json     şema sürümü, dışa aktarma zamanı, kayıtlar ve görüntü SHA-256 listesi
                  ayrıca her video hash'i için kaynak, maç, oyuncu ve kayıt özeti
README.txt        paketin ne olduğu ve ne olmadığı
images/<id>.jpg   gerçek kırpılmış JPEG görüntüler
```

ZIP, bağımlılık gerektirmeyen "stored" yöntemiyle yazılır ve CRC-32 doğrulaması yapılır.

## İçe aktarma güvenliği

İçe aktarma tek bir hata durumunda paketin tamamını reddeder:

- Bozuk ZIP, CRC uyuşmazlığı, şifreli veya sıkıştırılmış giriş
- Güvenli olmayan dosya adı (`..`, mutlak yol, ters bölü)
- Desteklenmeyen şema sürümü veya kayıt sayısı uyuşmazlığı
- Eksik görüntü, boyut uyuşmazlığı, SHA-256 uyuşmazlığı, JPEG olmayan içerik
- Aynı kare ve yuvada çakışan etiket

Çakışma veya hata olduğunda mevcut veri seti değiştirilmez. Aynı kayıtlar tekrar
içe aktarılırsa atlanır.

## Veri kalitesi raporu

Rapor şunları gösterir: geçerli görüntü sayısı, kart/video/maç başına dağılım, sınıf
dengesizliği, tek videonun baskınlığı, aynı piksel içeriğinin tekrarı, köken bilgisi
eksikleri ve dışlama nedenleri. Manifestteki video metadata özeti her yerel video
hash'ini kaynak kimliği, kaynak kataloğundaki başlık/URL bilgisi, maç kimlikleri,
oyuncu tarafları ve kayıt sayısıyla ilişkilendirir. Bölme işlemi video SHA-256'sına
göre deterministik train/validation/test grupları üretir; aynı videodan gelen tüm
kareler tek bölümde kalır.

## Güvenli dosya erişimi

Renderer dosya yolu göndermez. Kareler yalnızca doğrulanmış sayısal oturum kimliği ve
`frame-\d{6}.jpg` biçimindeki dosya adıyla, `userData/replay-frames` köküne çözümlenerek
okunur. Paket yazma yalnızca kullanıcının seçtiği kaydetme iletişim penceresiyle yapılır;
yerel veri seti deposu `userData/training-dataset/current.zip` yoluna atomik yazılır.

## Henüz yapılmayanlar

- Eğitilmiş kart/birlik görüntü modeli
- Kule HP ve iksir görüntüden okuma
- Gerçek maçta karar doğrulama ve kazanma oranı ölçümü
- Otomatik oyun kontrolü
