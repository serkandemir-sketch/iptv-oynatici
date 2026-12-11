/* Sürüm notları: Ayarlar → Sürüm notları bölümünde gösterilir. MIT Lisansı. */
'use strict';
App.changelog = [
  ['2.7.4', [
    '▶️ YouTube düğmesi (sol menü): TV\'de YouTube uygulamasını açar, geri tuşuyla MimiTV\'ye dönülür',
    'Bilgisayarda YouTube, MimiTV\'nin kendi penceresinde veya isterseniz tarayıcınızda açılır',
    'Çocuk profilinde YouTube düğmesi görünmez',
  ]],
  ['2.7.3', [
    'Canlı yayın oynatıcısı 2.7.0\'daki hâline geri döndürüldü (2.7.1 ve 2.7.2\'deki oynatıcı değişiklikleri kaldırıldı)',
  ]],
  ['2.7.2', [
    'Bilgisayarda HLS (.m3u8) kanallar (ör. CNN Türk, Habertürk) artık önce hls.js ile açılıyor: reklam aralarındaki çözünürlük değişimini donmadan geçiyor. Açılamazsa FFmpeg motoru devreye giriyor',
    'Görüntü hatasında oynatıcı çalışmayan yöntemlere geçip 0:00\'da donmuyor; çalışan yöntemle yeniden bağlanıyor',
    'Önde veri varken görüntü donarsa oynatıcı onu hafifçe ileri itiyor',
    'Yayın bilgisi (ℹ) penceresinde asıl hata görünüyor; aynı hata tekrarlanınca tek satırda sayılıyor',
  ]],
  ['2.7.1', [
    'Bilgisayarda canlı yayın takılmaları azaltıldı: oynatıcı artık birkaç saniyelik yedeği (arabellek) koruyor; sağlayıcıdan veri bir an gecikince görüntü durmuyor',
    'Bir kez takılan kanalda yedek kendiliğinden büyütülüyor (4 sn\'den en çok 20 sn\'ye); takılınca az veriyle hemen yeniden takılmak yerine yeterli yedek birikince devam ediyor',
    'Canlı yayın açılırken kısa bir yedek biriktiriliyor; "CANLI" düğmesi de yedek bırakarak canlıya dönüyor',
  ]],
  ['2.7.0', [
    'Yeni (şimdilik yalnız bilgisayarda; TV\'ye sonra gelecek):',
    '🏠 Bugün sayfası: saat, hava durumu, izlemeye devam et, son kanallar, bugünkü maçlar, hatırlatıcılar ve radyolar tek ekranda. İsterseniz program bu sayfayla açılır',
    '🌤️ Hava durumu: menünün üstünde anlık sıcaklık; tıklayınca 7 günlük tahmin. Şehir "📍 Şehri değiştir" ile seçilir (anahtar gerekmez)',
    '📻 İnternet radyosu: binlerce Türk ve dünya radyosu, arama, favoriler, son dinlenenler. Radyo, sayfalar arasında gezerken çalmaya devam eder; uyku zamanlayıcısı radyoyu da kapatır',
    '🧸 Çocuk köşesi: hafıza oyunu, sayılar, harfler ve renkler (sesli anlatımlı, yıldız ödüllü)',
    '🌙 Ninni ve masal: yıldızlı gece ekranı, ninni müziği, yağmur ve deniz sesi, uyku radyosu, Türkçe masallar; seçilen sürede ses yavaşça kısılıp kapanır',
  ]],
  ['2.6.1', [
    'Telefondan kumanda: QR kod artık bir kez okutulur, MimiTV yeniden açılınca değişmez',
    'Telefondaki kumanda sayfası ana ekrana eklenebilir; kendi simgesiyle uygulama gibi açılır',
    'Ayarlar → TV uygulaması → 📱 Telefondan kumanda bölümünde "Telefon bağlantısını sıfırla" düğmesi (yeni QR kod)',
  ]],
  ['2.6.0', [
    'Uyku zamanlayıcısı: 15 dakika ile 2 saat arası seçilir, süre dolunca yayın kapanır (TV\'de program da kapanır). TV\'de kanal listesinin üstündeki 🌙 düğmesi veya yayın açıkken sarı tuş; bilgisayarda oynatıcıdaki 🌙 düğmesi',
    'Çocuk ekran süresi: günlük izleme süresi ve yatma saati (Ayarlar → Profiller). Süre dolunca "Bugünlük bu kadar" ekranı çıkar; MİMİ PIN\'iyle 30 dakika ek süre verilebilir',
    'Telefondan yazma ve kumanda: TV\'deki QR kodu telefonla okutun; telefonda yazdığınız TV\'deki arama kutusuna geçer, telefonda kumanda tuşları da var (Ayarlar → TV uygulaması veya ekran klavyesinde 📱)',
    'Sesli arama: arama kutularının yanındaki 🎤 düğmesi, ekran klavyesindeki "🎤 Sesle" veya kumandanın arama tuşu',
    'Otomatik kare hızı (TV): TV ekranı yayının kare hızına (25/50/60) geçer, maçlarda takılma azalır. Ayarlar → Oynatma bölümünden açılır',
    'Film ve dizi bilgileri: ücretsiz TMDB anahtarıyla Türkçe özet, puan, türler, oyuncular ve fragman (Ayarlar → Film ve dizi bilgileri)',
  ]],
  ['2.5.0', [
    'Tekrarlayan kayıt: rehberde programa tıklayıp "🔁 Tekrarlayan kayıt" ile bir dizinin her yayını, her gün, hafta içi her gün veya her hafta aynı saatte kendiliğinden kaydedilir',
    'Tekrarlayan kayıtlar Rehber → Hatırlatıcılar listesinde görünür; tek bir yayın veya kuralın tamamı kaldırılabilir',
    'Görüntü oranı: Otomatik, Ekranı doldur, Uzat, 16:9 ve 4:3. Bilgisayarda oynatıcıdaki ▭ düğmesi veya Z tuşu',
    'TV\'de görüntü oranı: oynatırken OK\'a basılı tutun (ya da kumandadaki Seçenekler/yeşil tuş). Seçim hatırlanır',
  ]],
  ['2.4.1', [
    'TV: yazma kutusunda OK\'a basınca programın kendi ekran klavyesi açılır; kumandanın ok tuşları ve OK ile (ya da rakam tuşlarıyla) yazılır',
    'Ekran klavyesi Türkçe harfli (ğ, ü, ş, ı, ö, ç); büyük harf, simgeler, Sil, Temizle ve Tamam düğmeleri var. Geri tuşu klavyeyi kapatır',
    'Yeni temalar: MimiTV (koyu) ve MimiTV Açık, kedi simgesinin renkleriyle',
    'TV\'de seçili öğenin rengi artık temaya uyuyor',
    'MİMİ ve ÇOCUK profillerinin temaları ayrı saklanır. Çocuk profilinde kenar menüde "🎨 Renkler" düğmesi var',
  ]],
  ['2.4.0', [
    'Programın yeni adı MimiTV; yeni sevimli kedi simgesi (bilgisayarda ve TV\'de)',
    'Filmler ve Diziler sayfalarının üstünde "İzlemeye devam et" sırası: tek basışta kaldığınız yerden devam edersiniz',
    'Dizide bölüm bitince sırada bir sonraki bölüm hazır bekler (sezon geçişi dahil)',
    'Çocuk profiline Filmler ve Diziler eklendi: yalnızca çocuk, animasyon, çizgi film gibi kategoriler görünür',
    'Çocuk film/dizi kategorileri Ayarlar → Profiller bölümünden değiştirilebilir; çocuğun "İzlemeye devam et" sırası ayrıdır',
  ]],
  ['2.3.1', [
    'TV: kumandayla yazma kutularının üzerine gelince klavye artık kendiliğinden açılmıyor; gezinme yavaşlamıyor',
    'Yazmak için kutunun üzerindeyken OK\'a basın, klavye o zaman açılır',
  ]],
  ['2.3.0', [
    'TV uygulamasına profiller geldi: açılışta MİMİ ve ÇOCUK seçilir',
    'MİMİ profili PIN ile korunur. İlk PIN 9999; ilk girişte kendi PIN\'inizi belirlemeniz istenir',
    'PIN unutulursa PIN ekranındaki "PIN\'imi unuttum" ile çarpma-çıkarma işlemi çözülerek yeni PIN belirlenir',
    'ÇOCUK profilinde yalnızca çocuk kanalları görünür; menü, kategoriler, filmler, ayarlar ve kanal menüsü kapalıdır',
    'Listenizdeki Türkiye çocuk kanalları kendiliğinden bulunur. Ayarlar → Profiller → Kanalları seç ile değiştirilebilir (bilgisayarda seçip TV\'ye de gönderebilirsiniz)',
    'Üst üste 5 yanlış PIN girilirse 30 saniye beklenir; program uzun süre arka planda kalınca profil yeniden sorulur',
  ]],
  ['2.2.3', [
    'TV uygulaması çok daha akıcı: kumandayla gezinirken her tuş yaklaşık 3 kat daha hızlı tepki veriyor',
    'Rehber (yayın akışı) yüklenirken program artık donmuyor; büyük rehberler arka planda okunuyor',
    'Kanal listesinde aşağı inerken odağın kategori sütununa atlaması giderildi; liste satır satır kayıyor',
    'Tuşa basılı tutunca hareket, tuş bırakılınca hemen duruyor',
    'Rehber yenilendiğinde veya liste güncellendiğinde seçili kanal yerinde kalıyor',
    'Film, dizi ve ayarlar ekranlarında en alta gelince sol menüye atlama giderildi',
  ]],
  ['2.2.2', [
    'Ayarlar sayfasında Yedekleme bölümünün altında görünen gereksiz "false" yazısı kaldırıldı',
  ]],
  ['2.2.1', [
    '"TV\'ye gönder" TV\'yi ağda kendiliğinden buluyor; ilk aktarımda adres ve PIN yazmak gerekmiyor',
    'TV uygulamasının kurulum dosyası artık her sürümde sabit adla yayınlanıyor (IPTV-Oynatici-TV.apk)',
  ]],
  ['2.2.0', [
    'Android TV uygulaması: kumandayla kullanım, Android\'in kendi oynatıcısıyla akıcı görüntü, CH+/CH− ve rakamlarla kanal değiştirme',
    'Bilgisayardan TV\'ye tek seferde liste aktarma: Ayarlar → Yedekleme → "📺 TV\'ye gönder"',
    'TV uygulaması da kendiliğinden güncelleniyor',
    'Ekranın sol üstünde görünen boş kutu giderildi',
  ]],
  ['2.1.1', [
    'Güncelleme bildirimi: yeni sürüm bulununca ve yüklenmeye hazır olunca Windows bildirimi ve program içi uyarı',
    'Bildirime tıklayınca güncelleme hemen yüklenir; Ayarlar simgesinde kırmızı nokta görünür',
    'Güncellemeden sonraki ilk açılışta "Neler yeni" penceresi',
    'Güncellemeler artık saatte bir kontrol ediliyor',
  ]],
  ['2.1.0', [
    'Yayın bul: kanal adında geçmese de içeriğe göre arama (ör. "formula", "houston rockets"); film ve diziler de dahil',
    'Geçmiş yayın (catch-up): rehberde geçmiş programı arşivden izleme, yayındaki programı baştan izleme, ileri/geri sarma',
    'Canlı yayını durdurma ve geri sarma; "CANLI" ile en güncel ana dönüş',
    'Çoklu ekran: aynı anda 2, 4 veya 6 kanal',
    'Ebeveyn kilidi: PIN ile kategori kilitleme, yetişkin içerikleri otomatik kilitleme',
    'Kanal düzenleme: sağ tık ile yeniden adlandırma, gizleme, kategori sıralama ve favori klasörleri',
  ]],
  ['2.0.5', [
    'Yeni canlı TV ekranı: solda kategoriler, üstte oynatıcı ve yanında yayın bilgisi, altta kanallar ve rehber yan yana',
    'Uzun kanal adları artık iki satıra sığıyor',
    'Filmler ve diziler için çevrim içi altyazı arama (OpenSubtitles) ve bilgisayardan altyazı yükleme',
    'Altyazı zamanlamasını ileri/geri kaydırma',
    'Bir yöntem görüntü veremezse oynatıcı kendiliğinden başka yöntemi deniyor',
    'Ayarlar\'a sürüm notları eklendi',
  ]],
  ['2.0.4', [
    'Canlı yayınlar FFmpeg ile açılıyor: tek bağlantı, kopmada görüntü kesilmeden yeniden bağlanma',
    'AC-3 sesli kanallar çalışıyor',
    'Arabellek ve oynatıcı seçimi ayarları kaldırıldı, kanal doğrudan canlıya geçiyor',
  ]],
  ['2.0.3', ['Güncellemeler sihirbaz ekranı olmadan, program içinde sessizce kuruluyor']],
  ['2.0.2', [
    'Takılma ve 10 saniye sonra siyah ekran sorunlarına düzeltmeler',
    'Oynatıcıya ℹ yayın bilgisi (tanılama) paneli eklendi',
  ]],
  ['2.0.1', ['Kenar menüsüne yalnızca favori kanalları gösteren ⭐ Favoriler düğmesi eklendi']],
  ['2.0.0', [
    'Windows uygulaması (.exe): Node.js kurmaya gerek yok',
    'Program içinden otomatik güncelleme',
  ]],
  ['1.0.0', [
    'İlk sürüm: sınırsız liste (M3U, Xtream), TV rehberi, kayıt, spor merkezi, film ve diziler, indirme, hatırlatıcılar, favoriler, temalar',
  ]],
];
