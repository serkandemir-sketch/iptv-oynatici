package com.marcopasa.mimitv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
import java.lang.ref.WeakReference

/** Ana ekran: bilgisayar, TV ve iPhone'daki arayüzün aynısı (WebView), dokunmatik ekranda. Yayınlar PlayerActivity'de açılır. */
class MainActivity : Activity() {
    companion object {
        @JvmStatic var current: WeakReference<MainActivity>? = null
        /** Oynatıcının son sonucu. Sayfa hazır değilse (ör. Android bu ekranı bellekten attıysa) açılınca alınır. */
        private var result: String? = null
        private var renderCrashes = 0
        private const val PICK = 1
        private const val SAVE = 2

        fun playerResult(json: String) {
            synchronized(this) { result = json }
            current?.get()?.let { a -> a.runOnUiThread { a.js("window.App && App.phone && App.phone.sync && App.phone.sync()") } }
        }
        private fun takeResult(): String = synchronized(this) { val r = result; result = null; r ?: "" }
    }

    private lateinit var web: WebView
    private lateinit var updater: Updater
    private val h = Handler(Looper.getMainLooper())
    private var lastBack = 0L
    private var picker: ValueCallback<Array<Uri>>? = null
    private var saveText: String? = null
    private val app get() = application as App

    private fun js(code: String) { if (!isDestroyed && ::web.isInitialized) web.evaluateJavascript(code, null) }

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)
        val api = if (BuildConfig.DEBUG) intent.getStringExtra("updateApi") else null // yalnızca güncelleme denemesi için
        updater = Updater(this, api) { code -> runOnUiThread { js(code) } }

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this)
        web.setBackgroundColor(0xFF0F1115.toInt())
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100 // telefonun büyük yazı ayarı kanal listesinin satırlarını taşırmasın
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            userAgentString = "$userAgentString MimiTV-Android/${BuildConfig.VERSION_NAME}"
        }
        web.webViewClient = client
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                picker?.onReceiveValue(null); picker = cb
                // .m3u / .json gibi dosyaları birçok telefon tanımaz: tür süzmeden göster
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                @Suppress("DEPRECATION")
                try { startActivityForResult(i, PICK) } catch (_: Exception) { picker = null; cb.onReceiveValue(null); toast("Dosya seçici açılamadı") }
                return true
            }
        }
        web.addJavascriptInterface(Bridge(), "MimiPhone")
        setContentView(web)
        web.loadUrl("http://127.0.0.1:${app.port}/index.html")

        checkWebView()
        h.postDelayed(object : Runnable { override fun run() { updater.check(false); h.postDelayed(this, 6 * 3600_000L) } }, 10000)
    }

    private val client = object : WebViewClient() {
        private fun own(u: Uri) = u.host == "127.0.0.1" && u.port == app.port
        private fun outside(u: Uri): Boolean {
            if (own(u)) return false
            if (u.scheme in setOf("blob", "data", "about", "javascript")) return false
            openOutside(u); return true
        }
        override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = r.isForMainFrame && outside(r.url)
        @Deprecated("Deprecated in Java")
        override fun shouldOverrideUrlLoading(view: WebView, url: String) = outside(Uri.parse(url))

        /** Sayfa çökerse (bellek yetersizliği) ekranı yeniden kur. */
        override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
            if (view !== web) return true
            (web.parent as? android.view.ViewGroup)?.removeView(web)
            web.destroy()
            if (++renderCrashes > 3) { finish(); return true }
            toast("Ekran yeniden yükleniyor…")
            recreate()
            return true
        }
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_LONG).show()

    private fun openOutside(u: Uri) {
        if (u.scheme !in setOf("http", "https", "mailto", "tel", "market")) return
        try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) { toast("Bu bağlantıyı açacak uygulama yok") }
    }

    /** Çok eski "Android System WebView" sürümünde arayüz açılmaz: güncellemeyi öner. */
    private fun checkWebView() {
        if (Build.VERSION.SDK_INT < 26) return
        val pkg = WebView.getCurrentWebViewPackage() ?: return
        val major = pkg.versionName?.substringBefore('.')?.toIntOrNull() ?: return
        if (major >= 85) return
        AlertDialog.Builder(this)
            .setTitle("Android System WebView güncel değil")
            .setMessage("Programın düzgün çalışması için Play Store'dan \"Android System WebView\" uygulamasını güncelleyin (yüklü sürüm: ${pkg.versionName}).")
            .setPositiveButton("Play Store'u aç") { _, _ -> openOutside(Uri.parse("market://details?id=${pkg.packageName}")) }
            .setNegativeButton("Kapat", null).show()
    }

    fun importBackup(json: String): Boolean {
        runOnUiThread { js("App.phone && App.phone.importBackup(${JSONObject.quote(json)})") }
        return true
    }

    /** Sayfadan (js/telefon.js) çağrılabilen işler. */
    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun play(json: String) = runOnUiThread {
            PlayerActivity.pending = json // kanal listesi büyük olabildiği için Intent'e konmaz
            startActivity(Intent(this@MainActivity, PlayerActivity::class.java))
        }
        @JavascriptInterface fun takeResult(): String = MainActivity.takeResult()
        @JavascriptInterface fun checkUpdate() = updater.check(true)
        @JavascriptInterface fun installUpdate() = updater.install()
        @JavascriptInterface fun openUrl(url: String) = runOnUiThread { openOutside(Uri.parse(url)) }
        /** Bilgisayardan liste alma: pencere açıkken ağdan erişilen kapı (PIN'li). Kapatmak için stopPairing. */
        @JavascriptInterface fun startPairing(): String {
            val ok = app.server.startPairing()
            return JSONObject().put("ok", ok).put("ip", app.server.lanAddress()).put("pin", app.server.pin).toString()
        }
        @JavascriptInterface fun stopPairing() = app.server.stopPairing()
        /** Yazı dosyasını (yedek) kullanıcının seçtiği yere kaydeder. */
        @JavascriptInterface fun saveFile(name: String, text: String) = runOnUiThread {
            saveText = text
            val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name)
            @Suppress("DEPRECATION")
            try { startActivityForResult(i, SAVE) } catch (_: Exception) { saveText = null; toast("Dosya kaydedilemedi") }
        }
        /** Film/bölüm indirme: Android'in kendi indiricisi (bildirimde ilerleme gösterir, uygulama kapansa da sürer). */
        @JavascriptInterface fun download(url: String, name: String, ua: String): Boolean {
            return try {
                val file = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]+"), " ").trim().take(120).ifEmpty { "MimiTV.mp4" }
                val r = DownloadManager.Request(Uri.parse(url)).setTitle(file).setDescription("MimiTV")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                if (ua.isNotEmpty()) r.addRequestHeader("User-Agent", ua)
                if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "MimiTV/$file")
                else r.setDestinationInExternalFilesDir(this@MainActivity, Environment.DIRECTORY_MOVIES, file) // eski Android: ek izin istememek için
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
                true
            } catch (_: Exception) { false }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        val uri = if (resultCode == RESULT_OK) data?.data else null
        when (requestCode) {
            PICK -> { picker?.onReceiveValue(if (uri == null) null else arrayOf(uri)); picker = null }
            SAVE -> {
                val t = saveText; saveText = null
                if (uri == null || t == null) return
                try { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(t.toByteArray()) }; toast("Yedek kaydedildi") }
                catch (_: Exception) { toast("Dosya kaydedilemedi") }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("(window.App && App.phone && App.phone.back && App.phone.back()) ? 1 : 0") { res ->
            if (res == "1") return@evaluateJavascript
            val now = System.currentTimeMillis()
            if (now - lastBack < 2500) finish()
            else { lastBack = now; Toast.makeText(this, "Çıkmak için tekrar Geri'ye basın", Toast.LENGTH_SHORT).show() }
        }
    }

    override fun onResume() {
        super.onResume()
        current = WeakReference(this)
        updater.onResume()
        js("window.App && App.phone && App.phone.sync && App.phone.sync()")
    }

    override fun onStop() {
        super.onStop()
        app.server.stopPairing() // "Bilgisayardan liste al" yalnızca ekrandayken açık kalır
    }

    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        if (current?.get() === this) current = null
        web.destroy()
        super.onDestroy()
    }
}
