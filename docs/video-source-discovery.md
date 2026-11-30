# Güncel video kaynak keşfi

Replay Lab içindeki kaynak keşfi, YouTube Data API v3 üzerinden yalnızca video metadata'sı arar. Varsayılan sorgular 2.6 Hog Cycle, Log Bait, Lavaloon, Miner Control, X-Bow, Golem, Pekka Bridge Spam, CRL profesyonel maçları ve Mohamed Light/Pedro odaklarını kapsar. Yeni arketip veya oyuncu sorguları `src/learning/discovery.ts` içindeki listeden eklenebilir.

Keşif sonucu başlık, kanal, URL, yayın tarihi, arama eşleşmesi ve başlıktan çıkarılmış arketip/oyuncu ipuçlarını taşır. Bu ipuçları sınıflandırma önerisidir; kart etiketi değildir. Kart görüntüsü, yuva ve maç metadata'sı yalnızca kullanıcı yerel videoyu seçip kareyi insan olarak onayladığında `CardVisualSample` akışına girer.

Uygulama API anahtarını yalnızca aktif oturum belleğinde tutar ve Electron ana sürecinden resmi API endpoint'ine istek yapar. Video URL'si indirilmez veya uzaktan FFmpeg'e gönderilmez. Kullanıcı önce kaynağı inceler ve kullanım hakkına sahip olduğu yerel video dosyasını seçer. Aynı yerel dosyanın SHA-256 hash'i daha önce çıkarılmış bir manifestte varsa FFmpeg tekrar çalıştırılmaz; mevcut kare oturumu yeniden kullanılır.

Keşfedilen API metadata'sı yerel aday listesinde en fazla 30 gün tutulur ve süresi geçen adaylar açılışta temizlenir. Dataset exportundaki kaynak özeti, insan etiketli görüntünün provenance kaydı olarak manifestte saklanır. Bu özellik YouTube API Services Terms of Service ve Developer Policies ile birlikte değerlendirilmelidir; API erişiminde geçerli bir proje/anahtar ve ilgili kullanım koşulları kullanıcıya aittir.

## Operatör akışı

1. Replay Lab'de geçici YouTube Data API anahtarını girin.
2. Bir arama odağı ve son gün aralığı seçin; adayları başlık, kanal, tarih ve URL ile inceleyin.
3. İçeriğin gerçek maç görüntüsü olduğuna ve işleme hakkına sahip olduğunu kontrol edin.
4. Videoyu ayrıca yerel olarak temin edin; uygulama uzaktaki videoyu indirmez.
5. Yerel dosyayı seçin. Daha önce aynı hash işlendiyse mevcut kare manifesti kullanılır.
6. Kaynak ve maç kimliğini seçip her kart yuvasını insan onayıyla etiketleyin.
7. Dataset panelinden JPEG datasetini oluşturun; kalite raporu ve video bazlı train/validation/test ayrımını kontrol edin.

Resmî API parametreleri ve sınırlamalar için [YouTube Data API search.list](https://developers.google.com/youtube/data/reference/rest/v3/search/list), uyumluluk için [YouTube API Services Terms](https://developers.google.com/youtube/terms/api-services-terms-of-service) ve [Developer Policies](https://developers.google.com/youtube/terms/developer-policies) belgeleri izlenmelidir.
