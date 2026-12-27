# Sounddeep Web 2.1 — güncelleme, arama ve oynatma

Bu paket önceki NewMusic projesinin tamamını içerir. GitHub Pages üzerinde çalışan **web/PWA sürümü** yenilenmiştir. Android, iOS ve sosyal backend kaynakları korunmuştur; bu sürüm yeni bir APK/IPA değildir.

## GitHub Pages'e yayınlama

1. Arşivi aç. `NewMusic/` klasörünün **içindeki** dosyaları GitHub deposunun kök dizinine yükle; gizli `.github/` klasörünü de dahil et. Sadece ZIP yükleme.
2. GitHub deposunda **Settings → Pages → Build and deployment → Source → GitHub Actions** seç. Bu tek seferlik ayardır.
3. Commit/push yap. **Actions → Deploy Sounddeep Web** iş akışı testleri çalıştırır, web paketini derler ve Pages'e yayınlar. İstersen **Run workflow** ile elle de başlatabilirsin.
4. İş akışı başarıyla bittiğinde Pages adresini aç. Web uygulaması depo alt yolunda da çalışır; dosya adresleri görecelidir.

İş akışı izinlerinin kapalı olduğu veya Pages kurulmamış bir özel depoda önce ilgili GitHub ayarlarının yapılması gerekir. Bu arşiv, gerçek bir GitHub deposuna giriş yapmadan hazırlanmıştır; bu nedenle senin deponda yayınlama henüz doğrulanmadı.

### Güncellemeler nasıl çalışır?

Her değişiklikte `scripts/build-web.mjs`, web dosyalarının içerik karmasından bir sürüm üretir. Service worker yeni arayüz dosyalarını arka planda hazırlar. Uygulama açıldığında, tekrar görünür olduğunda, çevrimiçi olunduğunda ve görünür kaldığı sürece beş dakikada bir kontrol eder. Kitaplık'taki veya sağ üstteki **Güncellemeleri kontrol et** düğmesi de kullanılabilir.

Yeni sürüm hazır olunca uygulamada **Güncelle** düğmesi çıkar. Oynatma sürüyorsa güncellemeden önce onay istenir. Güncelleme sayfayı yeniler; mevcut parça ve konum saklanır, otomatik çalmaya zorlanmadan duraklatılmış olarak geri gelir. Güncelleme bildirimi tek başına çalan şarkıyı kesmez.

- Web kabuğu çevrimdışı açılabilir; yerel dosyalar IndexedDB'de kalır.
- Service worker ses/video/Range isteklerini, yayın kataloğunu veya başka sunucuların kaynaklarını önbelleğe almaz.
- Çevrimdışı depolama tarayıcı kotasına ve işletim sistemine bağlıdır; tarayıcı verileri silinirse yerel kitaplık da silinebilir.
- iOS ve diğer tarayıcılarda ekran kilidi, düşük güç modu ve sistem ses kesintileri işletim sistemine bağlıdır. Web uygulaması bunları her koşulda engelleyemez.

## Müzik ekleme ve arama

Eski web sürümündeki altı şarkı adı, o şarkılara ait olduğu doğrulanmamış kısa ses bağlantıları ve hata sırasında üretilen yapay ses kaldırılmıştır. Yeni web sürümü kullanıcının **kendi ses dosyalarını** veya dinleme iznine sahip olduğu bir kataloğu oynatır. Boş katalogla bile çalışır; uydurma şarkı veya sonuç göstermez.

- **Kitaplık → Ses dosyası ekle:** Cihazından ses dosyaları seç. Dosyalar sunucuya gönderilmez. MP3 dosyalarındaki başlık, sanatçı, albüm ve tür etiketleri (ID3) okunur; etiket yoksa `Sanatçı - Şarkı.mp3` dosya adı kullanılır. Diğer formatlarda dosya adı kullanılır. Oynatılabilen formatlar tarayıcıya bağlıdır.
- Arama başlık, sanatçı, albüm ve türü kapsar. Örneğin “ISIK CAGRI” yazıldığında “Işık” ve “Çağrı” eşleşebilir.
- **Kitaplık → JSON katalog içe aktar:** Yetkili HTTPS doğrudan ses bağlantıları içeren katalog seç. YouTube video sayfası gibi bir web sayfası, doğrudan ses kaynağı değildir.
- Herhangi bir üçüncü taraf katalog veya müzik servisi hesabı bu pakete bağlanmamıştır. Sınırsız çevrimiçi şarkı araması için yetkili bir müzik katalog kaynağı gerekir.

### Yayınlanan katalog

Depodaki `web/catalog.json` dosyasında şu şema kullanılır (örnek kayıt sadece şemayı gösterir; kendi izinli dosyan ve bilgilerinle değiştir):

```json
{
  "tracks": [
    {
      "id": "kayit-001",
      "title": "Kendi kaydım",
      "artist": "Sanatçı adı",
      "album": "Albüm adı",
      "genre": "Türkçe",
      "audioUrl": "./media/kendi-kaydim.mp3",
      "artwork": "./assets/icon-512.png"
    }
  ]
}
```

Kendi ses dosyalarını gerçekten yayına koymak istiyorsan ve yayınlama iznin varsa, örnekteki yol için dosyayı `web/media/` klasörüne ekleyebilirsin. Kataloğa HTTPS doğrudan ses adresleri de yazılabilir. Sunucu ses dosyasına uygun MIME tipi ve ileri/geri sarma için byte-range desteği sağlamalıdır. İsteğe bağlı `lyrics` alanı yalnızca sağladığın metni gösterir. `id` alanlarını sürümler arasında aynı tut; favoriler ve konum bu kimliklerle eşleştirilir.

## Ne değişti?

- Aynı anda tek sesli oynatıcı; uygun tarayıcı ve ağda yalnızca bir sonraki parça sessizce hazırlanır. Duraklat/devam ettir sırasında kaynak sıfırlanmaz.
- Arama sonuçları ve tür filtreleri, çalma kuyruğundan bağımsızdır.
- Geç gelen oynatma sonuçları iptal edilir; hata halinde üç sınırlı bağlantı denemesi ve elle tekrar dene.
- Tarayıcı destekliyorsa kilit ekranı kumandaları Media Session kullanır.
- Karışık çalma, tekrar, önceki/sonraki, favoriler ve gerçek süreyle konum değiştirme.
- Tarayıcıda Tailwind çalışma zamanı, dış font yükü, sürekli yapay ses zamanlayıcıları ve hareketli demo göstergeleri yoktur.
- Arama 180 ms gecikmeli, önceden normalize edilmiş dizinde çalışır; sonuçlar 40'ar kayıt gösterilir. Ses ilerlemesi en fazla saniyede dört kez ekrana yansıtılır.
- Web arkadaşlar alanı eski sahte canlı işlemler yerine bağlantı durumunu dürüstçe gösterir; gerçek sosyal backend entegrasyonu bu güncellemenin kapsamında değildir.

## Yerelde çalıştırma ve test

Node.js 22+ ve Python 3 ile proje kökünden:

```sh
node --test tests/*.test.mjs
node scripts/build-web.mjs dist
python3 -m http.server 8080 --directory dist
```

Tarayıcıdan `http://localhost:8080/` adresine git. Service worker için localhost veya HTTPS gerekir; HTML'yi doğrudan dosya olarak açmak yeterli değildir. GitHub Actions aynı unit testlerini yayınlamadan önce çalıştırır. Kaynak `web/` içinden elle dağıtım yapıyorsan, değişikliklerden sonra `node scripts/build-web.mjs --in-place` çalıştır.

**Hazırlama sırasında:** Node ile 28 otomatik test başarılı oldu; arama, MP3 etiketleri, oynatma durumları, yeniden deneme ve service-worker önbellek kuralları kontrol edildi. Bu ortamda Chromium çalıştırılabilir dosyası eksikti. Gerçek Chromium testi için GitHub Actions içindeki Web Playback Browser Test iş akışı eklenmiştir; bu iş akışı burada çalıştırılmamıştır. Canlı iPhone/Android testleri ve gerçek GitHub Pages dağıtımı ayrıca yapılmalıdır.
