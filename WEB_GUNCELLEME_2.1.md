# Sounddeep 2.1 — hızlı açılış ve bağlantı kurtarma

Bu güncelleme önceki 2.0 web/PWA sürümünün oynatma motorunu düzeltir; Android/iOS ve backend kaynakları değiştirilmemiştir.

## Düzeltmeler

- Yeni parça için `src` yalnızca bir kez atanır. Hemen ardından yapılan gereksiz `load()` kaldırıldı. Duraklat/devam ettir sırasında kaynak yeniden açılmaz.
- Uygun tarayıcıda yalnızca sıradaki tek parça sessiz bir yedek oynatıcıda hazırlanır ve geçişte doğrudan devralınır. Aynı anda iki parça çalmaz. Veri tasarrufu, 3G/2G, arka plan, düşük mevcut tampon ve iOS durumlarında ön hazırlık yapılmaz. Hazırlık hatası çalan parçayı etkilemez.
- Başlangıçta hiç veri gelmezse yaklaşık 8 saniyede yeniden değerlendirme yapılır. Veri gelmeye devam ediyorsa aceleyle kaynak sıfırlanmaz. Sonraki denemeler 250 ms, 850 ms ve 2 s aralıklarla sınırlıdır. Kesintisiz çalma sonrasında deneme bütçesi yenilenir.
- İnternet tamamen kesildiğinde ağ denemesi harcanmaz. Kullanıcı duraklatmadıysa bağlantı geri gelince aynı parça son konumundan devam etmeye çalışır. Kullanıcı duraklattıysa kendiliğinden başlamaz.
- Geç gelen hata ve oynatma olayları başka parçayı durdurmaz. Tarayıcı yedek oynatıcıda otomatik çalmaya izin vermezse ilk oynatıcıya geri dönülür.
- Hatalarda ağ/biçim/çözümleme durumu daha açık gösterilir. Yayın kataloğunun güncellenmiş aynı kayıt bağlantısı varsa yeniden denemede o kullanılır.
- Arayüzde her oynatma durumunda bütün sonuç listesinin yeniden taranması yerine yalnızca eski ve yeni seçili satır güncellenir. Yerel kitaplıkta kayıtlı son şarkı, uzak katalog yanıtını beklemek zorunda kalmaz.

## GitHub'a yükle

Arşivdeki NewMusic klasörünün içindeki dosyaları mevcut deponun köküne aktar; gizli .github klasörünü unutma. Önceki GitHub Pages ayarın korunabilir. Deploy Sounddeep Web iş akışı web uygulamasını otomatik sürümlendirip yayınlar. Uygulama içi Güncelle düğmesi yayın tamamlanınca yeni sürümü hazırlar.

28 Node birim/durum testi başarılı. Ayrıca gerçek Chromium'da geçici HTTP 503 hatası, gerçek HTMLAudioElement ile yerel WAV dosyası oynatma, duraklatma, arama sırasında oynatmanın korunması ve sonraki parçaya geçişi kontrol eden **Web Playback Browser Test** iş akışı eklenmiştir. Test ses dosyaları yalnızca sessiz WAV verisidir ve çalışma sırasında üretilir. Bu ortamda Chromium ikili dosyası eksik olduğu için gerçek tarayıcı iş akışı burada çalıştırılamamıştır; GitHub'a yükledikten sonra Actions bölümünden sonucu kontrol et.

Açılış süresi sunucunun yanıt hızı, dosya biçimi, ağ kalitesi ve tarayıcıya bağlıdır. Yetkili ses sağlayıcısında doğrudan HTTPS medya adresi, doğru Content-Type ve byte range desteği olmalıdır. Erişilemeyen, süresi dolmuş ya da desteklenmeyen kaynağı uygulama tek başına çalamaz; hata mesajı buna göre gösterilir. Bu değişiklikler gerçek GitHub sunucusunda ölçülmüş hız yüzdesi değildir.
