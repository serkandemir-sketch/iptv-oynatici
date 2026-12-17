# MimiTV (IPTV Oynatıcı)

Açık kaynaklı (MIT), tarayıcıda çalışan IPTV oynatıcı. Bilgisayarda, telefonda,
tablette ve akıllı TV tarayıcısında kullanılabilir.

> Bu program yalnızca bir **oynatıcıdır**, içinde kanal veya yayın yoktur.
> Yalnızca izleme hakkınız olan yayın listelerini kullanın.

## Özellikler

Tüm özellikler açık ve ücretsizdir; deneme süresi veya kilit yoktur.

| Özellik | Açıklama |
|---|---|
| **Sınırsız çalma listesi** | M3U adresi, M3U dosyası ve Xtream Codes (kullanıcı adı/şifre) desteği. Listeler arasında tek tıkla geçiş. |
| **Tam TV rehberi** | XMLTV (`.xml` / `.xml.gz`) desteği. Listenin rehber adresi otomatik bulunur. Zaman çizelgeli rehber ızgarası, kanal listesinde "şimdi ne var" bilgisi, program ilerleme çubuğu. |
| **Canlı TV kaydı** | ⏺ düğmesiyle (veya `R` tuşuyla) izlediğiniz yayını kaydedin. Rehberden **zamanlı kayıt** ve **tekrarlayan kayıt** (her bölüm, her gün, hafta içi, her hafta) ayarlayabilirsiniz. |
| **Görüntü oranı** | Otomatik, ekranı doldur, uzat, 16:9, 4:3. Bilgisayarda ▭ düğmesi veya `Z`; TV'de oynatırken OK'a basılı tutun. |
| **Uyku zamanlayıcısı** | 15 dakika ile 2 saat arası; süre dolunca yayın kapanır. Bilgisayarda 🌙 düğmesi, TV'de 🌙 düğmesi veya yayındayken sarı tuş. |
| **Bugün sayfası** *(bilgisayar)* | Saat, hava durumu, izlemeye devam et, son kanallar, bugünkü maçlar, hatırlatıcılar ve radyolar tek ekranda. |
| **Hava durumu** *(bilgisayar)* | Menüde anlık sıcaklık, tıklayınca 7 günlük tahmin; şehir seçilebilir. Veriler [Open-Meteo](https://open-meteo.com) (anahtar gerekmez). |
| **İnternet radyosu** *(bilgisayar)* | [radio-browser.info](https://www.radio-browser.info) dizinindeki Türk ve dünya radyoları; arama, favoriler, son dinlenenler, uyku zamanlayıcısı. |
| **Çocuk köşesi** *(bilgisayar)* | Hafıza oyunu, sayılar, harfler, renkler; Ninni ve masal modu (yıldızlı gece ekranı, ninni, yağmur/deniz sesi, Türkçe masallar, otomatik kapanma). |
| **YouTube** | Sol menüdeki düğme TV'de YouTube uygulamasını açar; bilgisayarda YouTube'u MimiTV penceresinde veya tarayıcıda açar. Çocuk profilinde görünmez. |
| **Film ve dizi bilgileri** | Ücretsiz TMDB anahtarıyla Türkçe özet, puan, türler, oyuncular ve fragman. |
| **Spor merkezi ve canlı skorlar** | Süper Lig, Şampiyonlar Ligi, Premier Lig, La Liga, Serie A, Bundesliga, NBA ve diğerleri. Canlı maçlar her dakika yenilenir. Maça tıklayınca rehberde o maçı yayınlayan kanallar aranır. |
| **Sınırsız film ve dizi** | Afişli film ve dizi bölümleri, kategoriler, arama, sezon/bölüm listesi, **kaldığın yerden devam**, sıradaki bölüme geçiş. |
| **Film ve dizi indirme** | ⬇ ile indirin, **İndirilenler** bölümünden internetsiz izleyin veya bilgisayarınıza dosya olarak kaydedin. |
| **Program hatırlatıcıları** | Rehberde programa tıklayıp 🔔 ile hatırlatıcı kurun; başlamadan önce bildirim gelir. |
| **Altyazı** | Altyazısı olmayan film ve dizilerde OpenSubtitles.com üzerinde çevrim içi arama (ücretsiz API anahtarıyla) ve bilgisayardan `.srt` / `.vtt` yükleme. Zamanlama kaydırılabilir. |
| **Yayın bul** | Kanal adında geçmese de içeriğe göre arama: "formula" yazınca F1 yarışını, "houston rockets" yazınca maçı veren kanalı bulur. |
| **Geçmiş yayın** | Sağlayıcı arşiv sunuyorsa rehberdeki geçmiş programları izleme, yayındaki programı baştan başlatma, ileri/geri sarma. |
| **Canlı yayını durdurma** | Durdurulan canlı yayın kaldığı yerden devam eder; geri sarılabilir, "CANLI" ile en güncel ana dönülür. |
| **Çoklu ekran** | Aynı anda 2, 4 veya 6 kanal. |
| **Tam ekranda kanal listesi** *(bilgisayar)* | Tam ekranda `C` tuşu veya sol kenar: şimdi/sonra programlarıyla kanal listesi; tam ekrandan çıkmadan kanal değiştirme. |
| **Daha sonra izle ve İzlendi** | Film ve dizileri kendi listenize ekleyin; sonuna kadar izlenenler kendiliğinden ✓ İzlendi olur. |
| **Yol iyileştirme** *(bilgisayar)* | Sağlayıcının sunucusu AS211484 ağındaysa, o ağın [Reroute aracıyla](https://reroute.as211484.net/) evinize en hızlı gelen hat her gün otomatik seçilir. |
| **Sesi gelmeyen dizi/filmler** *(bilgisayar)* | Tarayıcının çalamadığı sesler (AC-3, E-AC-3, DTS) otomatik algılanır ve program sesi anında dönüştürerek oynatır. |
| **Ebeveyn kilidi** | PIN ile kategori kilitleme; yetişkin içerikler otomatik kilitlenir. |
| **Kanal düzenleme** | Sağ tık ile yeniden adlandırma, gizleme, kategori sıralama ve favori klasörleri. |
| **Sınırsız favori** | Kanal, film ve dizileri favorilere ekleyin. |
| **Temalar** | 8 hazır tema (açık tema dahil) ve kendi renklerinizle **özel tema** oluşturma. |
| **Diğer** | Son izlenenler, resim içinde resim, ayarları yedekleme/geri yükleme, mobil uyumlu arayüz. |

**Klavye / kumanda:** ↑/↓ veya CH+/CH− kanal değiştirir · rakamlarla kanal numarasına
gidilir · `F` tam ekran · `C` tam ekranda kanal listesi · `M` sessiz · `Boşluk` duraklat · `R` kaydet · `/` kanal ara · `Esc` sinema modundan çık.

## Windows'a kurulum (önerilen)

1. **[Releases](https://github.com/serkandemir-sketch/iptv-oynatici/releases/latest)** sayfasından
   `IPTV-Oynatici-Kurulum-x.x.x.exe` dosyasını indirin.
2. Çift tıklayıp kurun. Masaüstüne ve Başlat menüsüne kısayol eklenir.
3. Programı açın ve **Ayarlar → Çalma listeleri** bölümünden listenizi ekleyin.

Node.js veya başka bir şey kurmanız gerekmez.

> **"Windows bilgisayarınızı korudu" uyarısı çıkarsa:** Uygulama ücretli bir dijital imza ile
> imzalanmadığı için Windows bu uyarıyı gösterir. **Ek bilgi → Yine de çalıştır** ile devam edebilirsiniz.

### Otomatik güncelleme

Program açılışta ve birkaç saatte bir yeni sürüm olup olmadığını denetler. Yeni sürümü arka planda
indirir ve **"Yeniden başlat"** ile uygular. Elle denetlemek için: **Ayarlar → Hakkında → Güncellemeleri denetle**.
Listeleriniz, favorileriniz ve indirilenleriniz güncellemede korunur.

## iPhone'a kurulum (ücretsiz Apple hesabıyla)

Uygulama App Store'da değildir; **MimiTV-iPhone.ipa** dosyası kendi Apple hesabınızla imzalanarak kurulur.
Ücretsiz hesapla imza **7 gün** geçerlidir; süre bitince aynı adımlarla yeniden yüklenir (listeler ve ayarlar silinmez).

1. Windows bilgisayara **Sideloadly** (sideloadly.io) ile Apple'ın sitesinden **iTunes** ve **iCloud** (Microsoft Store olmayan sürümler) kurun.
2. Sürüm sayfasından **MimiTV-iPhone.ipa** dosyasını indirin, iPhone'u USB kabloyla bağlayın (telefonda "Bu bilgisayara güven" deyin).
3. Sideloadly'de dosyayı sürükleyin, Apple kimliğinizi yazın, **Start**'a basın.
4. iPhone'da: **Ayarlar → Genel → VPN ve Aygıt Yönetimi** → Apple kimliğiniz → **Güven**.
   iOS 16 ve sonrası: **Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu**'nu açın (telefon yeniden başlar).
5. Listeleri telefonda yeniden ekleyin ya da bilgisayardaki yedeği (Ayarlar → Yedekleme) telefona aktarın.
   Yayınlar telefonun içindeki VLC oynatıcıyla açılır; canlıda sağa/sola kaydırarak kanal değiştirilir.

## Android telefon ve tablete kurulum

1. Telefonun tarayıcısında **[sürüm sayfasını](https://github.com/serkandemir-sketch/iptv-oynatici/releases/latest)** açıp
   **MimiTV-Telefon.APK** dosyasına dokunun, inince açın. (Doğrudan adres:
   `github.com/serkandemir-sketch/iptv-oynatici/releases/latest/download/MimiTV-Telefon.APK`)
2. Telefon "bu kaynaktan yüklemeye izin ver" diye sorar; izin verip **Yükle**'ye basın. (Google Play Protect uyarırsa: **Yine de yükle**.)
3. Listelerinizi aktarın: telefonda açılan **💻 Bilgisayardan liste al** penceresindeki PIN'i, bilgisayardaki MimiTV'de
   **Ayarlar → Yedekleme → 📺 TV'ye gönder** bölümüne yazın (ikisi aynı Wi-Fi ağında olmalı). Listeyi elle de ekleyebilirsiniz.
4. **Oynatıcı:** ekrana dokununca düğmeler görünür. Canlıda sola/sağa kaydırınca kanal değişir, ☰ kanal listesini açar.
   Filmde sağa/sola çift dokunuş 10 sn ileri/geri; solda yukarı/aşağı kaydırma parlaklık, sağda ses. Ev tuşuna basınca yayın küçük pencerede sürer.

Uygulama yeni sürümleri kendiliğinden bulur ve "Şimdi yükle" ile günceller. Telefonda canlı yayın kaydı ve çoklu ekran yoktur;
indirilen filmler telefonun **İndirilenler → MimiTV** klasörüne iner. Android 6.0 ve üzeri gerekir.

## Android TV'ye kurulum

1. **IPTV-Oynatici-TV.apk** dosyasını TV'ye kurun. En kolayı TV'deki **Downloader** uygulamasıdır; adres:
   `github.com/serkandemir-sketch/iptv-oynatici/releases/latest/download/IPTV-Oynatici-TV.apk`
   USB bellekle de kurabilirsiniz. (TV "bilinmeyen kaynaklardan yükleme" izni ister; bir kez açmanız yeterli.)
2. Uygulamayı TV'de açın, bilgisayardaki programda **Ayarlar → Yedekleme → 📺 TV'ye gönder**'e basın.
   TV ağda kendiliğinden bulunur; listeleriniz, favorileriniz ve ayarlarınız TV'ye geçer.
   (Bulunamazsa TV ekranındaki adres ve PIN elle yazılabilir. Bilgisayar ve TV aynı ev ağında olmalıdır.)
3. Kumanda: ok tuşlarıyla gezinin, OK ile seçin; OK'a **basılı tutunca** kanal menüsü açılır.
   Yayında yukarı/aşağı veya CH+/CH− kanal değiştirir, rakamlarla kanal numarası girilir,
   OK ile ses ve altyazı seçilir, Geri ile listeye dönülür.
4. **Profiller:** TV uygulaması açılırken iki profil sorar:
   - **MİMİ**: PIN ile korunur, her şey açıktır. İlk PIN **9999**'dur; ilk girişte yeni PIN belirlemek zorunludur.
     PIN unutulursa PIN ekranındaki **"PIN'imi unuttum"** ile ekrana gelen çarpma-çıkarma işlemi çözülerek yeni PIN belirlenir.
   - **ÇOCUK**: yalnızca çocuk kanalları, çocuk filmleri ve çocuk dizileri görünür; ayarlar, rehber ve kanal menüsü kapalıdır.
     Listedeki Türkiye çocuk kanalları (TRT Çocuk, Minika, Planet Çocuk, TR Cartoon Network…) ile çocuk/animasyon/çizgi film
     kategorileri kendiliğinden seçilir. Değiştirmek için MİMİ'de **Ayarlar → Profiller** (kanallar ve film/dizi kategorileri);
     ya da bilgisayarda aynı yerden seçip **📺 TV'ye gönder** ile aktarın.
5. **İzlemeye devam et:** Filmler ve Diziler sayfalarının üstünde yarım kalanlar durur; tek basışta kaldığınız yerden
   devam edersiniz. Dizide bölüm bitince sıradaki bölüm hazır bekler.
   - Program 2 dakikadan uzun süre arka planda kalırsa (Ev tuşu, TV bekleme) profil yeniden sorulur.
6. **Çocuk ekran süresi:** MİMİ'de **Ayarlar → Profiller** bölümünden günlük izleme süresi ve yatma saati seçilir.
   Süre dolunca çocuk profilinde yayın kapanır ve "Bugünlük bu kadar" ekranı çıkar; MİMİ PIN'iyle 30 dakika ek süre verilebilir.
7. **Telefondan yazma ve kumanda:** **Ayarlar → TV uygulaması → 📱 Telefondan kumanda** (veya ekran klavyesindeki 📱)
   ile çıkan QR kodu telefonla okutun. Telefonda yazdığınız TV'deki arama kutusuna geçer; sayfada kumanda tuşları da vardır.
   QR bir kez okutulur; telefonda sayfayı ana ekrana eklerseniz uygulama gibi açılır.
8. **Sesli arama:** arama kutularının yanındaki 🎤 düğmesi veya kumandanın arama tuşu (TV'de Google konuşma tanıma gerekir).
9. **Otomatik kare hızı:** **Ayarlar → Oynatma** bölümünden açılırsa TV ekranı yayının kare hızına (25/50/60) geçer.

Yayınlar Android'in kendi oynatıcısıyla (donanım çözücüsü) oynatılır. Uygulama yeni sürümleri
kendiliğinden bulur ve "Şimdi yükle" ile günceller. Ekran boş kalırsa Play Store'dan
"Android System WebView" uygulamasını güncelleyin. Android 5.0 ve üzeri gerekir.

## Node.js ile çalıştırma (Windows dışı sistemler veya geliştirme için)

1. [Node.js](https://nodejs.org) kurun (sürüm 18 veya üzeri). Başka bir paket gerekmez.
2. Bu klasörde:
   - **Windows:** `baslat.bat` dosyasına çift tıklayın.
   - **macOS / Linux:** `./baslat.sh` komutunu çalıştırın.
   - veya terminalde: `node server.js`
3. Tarayıcıda **http://localhost:8080** adresini açın.
4. **Ayarlar → Çalma listeleri** bölümünden listenizi ekleyin.

### Aynı ağdaki TV veya telefondan kullanmak

```bash
HOST=0.0.0.0 node server.js
```

Windows'ta: `set HOST=0.0.0.0 && node server.js`. Sonra TV'nin veya telefonun tarayıcısında
`http://BILGISAYARIN-IP-ADRESI:8080` adresini açın. Bu modda ağınızdaki herkes
sunucuya erişebilir; yalnızca güvendiğiniz ağlarda kullanın.

### Port değiştirmek

```bash
PORT=9000 node server.js
```

## Yerel sunucu neden gerekli?

Tarayıcılar güvenlik nedeniyle başka sitelerden gelen verilere erişimi kısıtlar (CORS).
IPTV sunucularının çoğu tarayıcı erişimine izin vermez. `server.js` bu sınırlamayı
ortadan kaldıran küçük bir aracıdır. Kayıt ve indirme özellikleri de bu sayede çalışır.
Sunucu varsayılan olarak yalnızca sizin bilgisayarınızdan erişilebilir (`127.0.0.1`).

`index.html` dosyası doğrudan da açılabilir. Bu durumda yalnızca tarayıcı erişimine izin
veren (CORS) yayınlar çalışır.

## Bilinmesi gerekenler

- **Hatırlatıcılar ve zamanlı kayıt** için program açık kalmalıdır (tarayıcı sekmesi kapalıyken çalışmaz).
- **Kayıtlar** tarayıcının desteklediği biçimde (genellikle `.webm`) kaydedilir. Kayıt sırasında kanal değiştirilirse kayıt durdurulup kaydedilir.
- **İndirilenler** tarayıcının depolama alanında tutulur. "Dosyaya kaydet" ile bilgisayarınıza alabilirsiniz. Tarayıcı verilerini silerseniz indirilenler de silinir.
- **MKV/AVI** gibi biçimlerin oynatılması tarayıcıya bağlıdır; Chrome/Edge en geniş desteği sunar.
- **Canlı yayınlar** FFmpeg ile açılır: sağlayıcıya tek bağlantı kurulur, bağlantı koparsa görüntü kesilmeden yeniden bağlanılır ve AC-3 gibi tarayıcının çalamadığı ses biçimleri de çalışır. Windows uygulamasında FFmpeg hazır gelir. Node.js ile çalıştırırken [FFmpeg](https://ffmpeg.org/download.html) kurulu değilse tarayıcının kendi oynatıcıları kullanılır.
- **Canlı skorlar** ESPN'in herkese açık skor verisinden alınır; bu resmî bir API değildir ve ileride değişebilir.
- Bazı IPTV sağlayıcıları belirli bir oynatıcı kimliği ister. Gerekirse **Ayarlar → Oynatma ve bağlantı** bölümünden User-Agent girebilirsiniz.

## Yeni sürüm yayınlama (geliştirici)

Android TV APK'sı ayrı bir iş akışıyla (`android-tv.yml`) derlenip aynı sürüm sayfasına eklenir. Bunun için
depoda bir kez `ANDROID_KEYSTORE_B64` gizli ayarı (imza anahtarının base64 hali) tanımlanmalıdır; anahtar
hep aynı kalmalıdır, yoksa kurulu TV uygulamaları güncellenemez.

Telefon uygulaması (`telefon/`) `telefon.yml` ile derlenir, sanal telefonlarda denenir (`telefon/test/deneme.mjs`) ve
TV uygulamasından sonra aynı sürüm sayfasına **MimiTV-Telefon.APK** adıyla eklenir.
**Dosya adı büyük harfle `.APK` bitmelidir:** kurulu TV uygulamaları sayfadaki küçük harfli `.apk` ile biten son dosyayı indirir;
küçük harfle yazılırsa TV'lere telefon uygulaması gider.


1. `package.json` içindeki `version` değerini artırın (ör. `2.0.1`).
2. Değişikliği `main` dalına gönderin.
3. GitHub Actions, Windows kurulum dosyasını derler, `v2.0.1` etiketini oluşturur ve
   **Releases** sayfasında yayınlar. Kurulu programlar yeni sürümü kendileri bulur.

Masaüstü uygulamasını geliştirme modunda açmak için: `npm install` ve ardından `npm run desktop`.

## Proje yapısı

```
index.html        Arayüz iskeleti
css/style.css     Görünüm
js/core.js        Ortak yardımcılar (depolama, ağ, bildirimler)
js/sources.js     M3U ve Xtream Codes
js/epg.js         TV rehberi (XMLTV) okuyucu
js/player.js      Oynatıcı ve kayıt
js/live.js        Canlı TV kanal listesi
js/profiles.js    TV profilleri (MİMİ / ÇOCUK), PIN ve çocuk ekran süresi
js/sleep.js       Uyku zamanlayıcısı
js/tmdb.js        Film ve dizi bilgileri (TMDB)
js/weather.js     Hava durumu (Open-Meteo)
js/radio.js       İnternet radyosu (radio-browser.info)
js/today.js       Bugün sayfası
js/kidscorner.js  Çocuk köşesi: oyunlar, ninni ve masal
js/youtube.js     YouTube kısayolu
js/telefon.js     Android telefon uygulaması köprüsü (dokunmatik, yerel oynatıcı, güncelleme)
telefon/          Android telefon/tablet uygulaması
remote.html       Telefondan yazma ve kumanda sayfası (TV uygulaması sunar)
js/guide.js       Rehber ızgarası
js/vod.js         Filmler ve diziler
js/sports.js      Spor merkezi
js/downloads.js   İndirilenler
js/reminders.js   Hatırlatıcılar ve zamanlı kayıt
js/themes.js      Temalar
js/settings.js    Ayarlar
js/app.js         Başlangıç
js/lib/           hls.js ve mpegts.js (Apache 2.0), qrcode-generator (MIT)
server.js         Yerel sunucu (ek paket gerektirmez)
desktop/          Windows masaüstü uygulaması (Electron) ve otomatik güncelleme
scripts/          Derleme öncesi FFmpeg denetimi
build/icon.png    Uygulama simgesi
.github/workflows Kurulum dosyasını derleyip yayınlayan GitHub ayarı
```

## Lisans

MIT. Ayrıntılar için `LICENSE` dosyasına bakın. `js/lib/` içindeki hls.js ve mpegts.js
kendi Apache 2.0 lisanslarıyla gelir. Telefon uygulamasındaki FFmpeg ses çözücüsü (Jellyfin media3-ffmpeg-decoder) GPL 3.0 lisanslıdır. Windows uygulamasına eklenen FFmpeg ayrı bir programdır
ve GPL 3.0 lisansıyla gelir.
