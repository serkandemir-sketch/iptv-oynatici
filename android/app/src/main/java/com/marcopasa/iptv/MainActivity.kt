package com.marcopasa.iptv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
import java.lang.ref.WeakReference

/** Ana ekran: masaüstündeki arayüzün aynısı (WebView), TV kumandasıyla kullanılacak şekilde. */
class MainActivity : Activity() {
    companion object {
        /** openApp ile açılmasına izin verilen uygulamalar (manifest <queries> ile aynı). */
        private val OPENABLE = setOf("com.google.android.youtube.tv", "com.google.android.youtube")
        private var renderCrashes = 0
        // Program arka plana atılıp (Ev tuşu, TV bekleme) 2 dakikadan uzun süre sonra dönülürse profil seçimi yeniden istenir
        private var started = 0
        private var bgAt = 0L
        private var hooked = false
        private var relock = false
        /** Öndeki ekran (ana ekran veya oynatıcı): telefondan gelen kumanda tuşları buna gider. */
        @JvmStatic var top: WeakReference<Activity>? = null
        private const val VOICE = 2
    }
    private lateinit var web: WebView
    private lateinit var server: LocalServer
    private lateinit var updater: Updater
    private val h = Handler(Looper.getMainLooper())
    private var lastBack = 0L

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!hooked) {
            hooked = true
            application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(a: Activity) {
                    if (started++ == 0 && bgAt > 0 && System.currentTimeMillis() - bgAt > 120_000) relock = true
                }
                override fun onActivityStopped(a: Activity) { if (--started <= 0) { started = 0; bgAt = System.currentTimeMillis() } }
                override fun onActivityCreated(a: Activity, b: Bundle?) {}
                override fun onActivityResumed(a: Activity) {}
                override fun onActivityPaused(a: Activity) {}
                override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
                override fun onActivityDestroyed(a: Activity) {}
            })
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        // Telefon kumandasının anahtarı saklanır: QR kod bir kez okutulur, telefonun ana ekranındaki kısayol hep çalışır
        val sp = getSharedPreferences("mimitv", MODE_PRIVATE)
        val tok = sp.getString("remoteToken", null) ?: LocalServer.newToken().also { sp.edit().putString("remoteToken", it).apply() }
        server = LocalServer(assets, BuildConfig.VERSION_NAME, { json -> importBackup(json) }, { o -> remote(o) }, tok)
        val port = server.start(38517)
        updater = Updater(this) { js -> runOnUiThread { web.evaluateJavascript(js, null) } }

        WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this)
        web.setBackgroundColor(0xFF0B0F17.toInt())
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION") databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            userAgentString = "$userAgentString IPTVOynaticiTV/${BuildConfig.VERSION_NAME}"
        }
        web.webViewClient = object : WebViewClient() {
            @Deprecated("Deprecated in Java")
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                if (view !== web) return true
                (web.parent as? android.view.ViewGroup)?.removeView(web)
                web.destroy()
                if (++renderCrashes > 3) { finish(); return true }
                Toast.makeText(this@MainActivity, "Ekran yeniden yükleniyor…", Toast.LENGTH_SHORT).show()
                recreate()
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                if (url.startsWith("http://127.0.0.1")) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = WebChromeClient()
        web.addJavascriptInterface(Bridge(), "AndroidTV")
        web.isFocusable = true; web.isFocusableInTouchMode = true
        setContentView(web)
        web.requestFocus(View.FOCUS_DOWN)
        val debugUrl = if (BuildConfig.DEBUG) intent.getStringExtra("debugUrl") else null
        web.loadUrl(debugUrl ?: "http://127.0.0.1:$port/index.html")

        checkWebView()
        h.postDelayed({ updater.check(false) }, 10000)
        h.postDelayed(object : Runnable { override fun run() { updater.check(false); h.postDelayed(this, 6 * 3600_000L) } }, 6 * 3600_000L)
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
            .setPositiveButton("Play Store'u aç") { _, _ ->
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${pkg.packageName}"))) } catch (_: Exception) {}
            }
            .setNegativeButton("Kapat", null).show()
    }

    private fun importBackup(json: String): Boolean {
        try { JSONObject(json).takeIf { it.optString("app") == "iptv-player" } ?: return false } catch (_: Exception) { return false }
        runOnUiThread { web.evaluateJavascript("App.tv && App.tv.importBackup(${JSONObject.quote(json)})", null) }
        return true
    }

    /** Telefondaki kumanda sayfasından: yazı (arama kutusuna) veya kumanda tuşu. */
    private fun remote(o: JSONObject): Boolean {
        if (o.has("text")) {
            val js = "App.tv && App.tv.remoteText && App.tv.remoteText(${JSONObject.quote(o.optString("text"))}, ${o.optBoolean("done")})"
            runOnUiThread { if (!isDestroyed) web.evaluateJavascript(js, null) }
            return true
        }
        val key = o.optString("key")
        val am = getSystemService(AUDIO_SERVICE) as AudioManager
        when (key) {
            "volup" -> { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); return true }
            "voldown" -> { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); return true }
            "mute" -> {
                if (Build.VERSION.SDK_INT >= 23) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI)
                return true
            }
            "home" -> {
                runOnUiThread { try { startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {} }
                return true
            }
        }
        val code = when (key) {
            "up" -> KeyEvent.KEYCODE_DPAD_UP; "down" -> KeyEvent.KEYCODE_DPAD_DOWN
            "left" -> KeyEvent.KEYCODE_DPAD_LEFT; "right" -> KeyEvent.KEYCODE_DPAD_RIGHT
            "ok" -> KeyEvent.KEYCODE_DPAD_CENTER; "back" -> KeyEvent.KEYCODE_BACK
            "menu" -> KeyEvent.KEYCODE_MENU; "playpause" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            "info" -> KeyEvent.KEYCODE_INFO
            else -> return false
        }
        val a = top?.get() ?: return false
        a.runOnUiThread {
            if (a.isFinishing) return@runOnUiThread
            a.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
            a.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        }
        return true
    }

    private fun voiceIntent() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR")
        .putExtra(RecognizerIntent.EXTRA_PROMPT, "Ne izlemek istersiniz?")
        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)

    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun pairInfo(): String = JSONObject().put("ip", server.lanAddress()).put("port", server.port).put("pin", server.pin).toString()
        @JavascriptInterface fun play(json: String) = runOnUiThread {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent(this@MainActivity, PlayerActivity::class.java).putExtra("data", json), 1)
        }
        @JavascriptInterface fun setOpen(open: Boolean) { server.openImport = open }
        @JavascriptInterface fun checkUpdate() = updater.check(true)
        @JavascriptInterface fun installUpdate() = updater.install()
        @JavascriptInterface fun showKeyboard() = runOnUiThread {
            web.requestFocus()
            (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(web, InputMethodManager.SHOW_IMPLICIT)
        }
        @JavascriptInterface fun exitApp() = runOnUiThread { finish() }
        @JavascriptInterface fun remoteInfo(): String = JSONObject().put("ip", server.lanAddress()).put("port", server.port).put("token", server.token).toString()
        /** Telefon bağlantısını sıfırla: yeni QR kod, eski telefonlar artık bağlanamaz. */
        @JavascriptInterface fun resetRemote(): String {
            val t = LocalServer.newToken()
            getSharedPreferences("mimitv", MODE_PRIVATE).edit().putString("remoteToken", t).apply()
            server.token = t
            return remoteInfo()
        }
        @JavascriptInterface fun hasVoice(): Boolean = try { voiceIntent().resolveActivity(packageManager) != null } catch (_: Exception) { false }
        /** Kumandanın mikrofonuyla arama (Google'ın konuşma tanıma ekranı). Sonuç App.tv.voiceText'e gelir. */
        @JavascriptInterface fun voice(): Boolean {
            if (!hasVoice()) return false
            runOnUiThread {
                @Suppress("DEPRECATION")
                try { startActivityForResult(voiceIntent(), VOICE) } catch (_: Exception) { web.evaluateJavascript("App.tv && App.tv.voiceText && App.tv.voiceText(null)", null) }
            }
            return true
        }
        /** Fragman gibi dış bağlantılar (YouTube uygulamasında açılır). */
        @JavascriptInterface fun openUrl(url: String) = runOnUiThread {
            if (!url.startsWith("https://")) return@runOnUiThread
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            catch (_: Exception) { Toast.makeText(this@MainActivity, "Bu bağlantıyı açacak uygulama yok", Toast.LENGTH_LONG).show() }
        }
        /** Başka bir uygulamayı (ör. YouTube) açar; kurulu değilse false döner. */
        @JavascriptInterface fun openApp(pkg: String): Boolean {
            if (pkg !in OPENABLE) return false
            val i = packageManager.getLeanbackLaunchIntentForPackage(pkg) ?: packageManager.getLaunchIntentForPackage(pkg) ?: return false
            runOnUiThread { try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { Toast.makeText(this@MainActivity, "Uygulama açılamadı", Toast.LENGTH_LONG).show() } }
            return true
        }
        @JavascriptInterface fun toast(msg: String) = runOnUiThread { Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show() }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VOICE) {
            val t = if (resultCode == RESULT_OK) data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() else null
            web.evaluateJavascript("App.tv && App.tv.voiceText && App.tv.voiceText(${if (t == null) "null" else JSONObject.quote(t)})", null)
            web.requestFocus()
            return
        }
        val r = data?.getStringExtra("result") ?: return
        web.evaluateJavascript("App.tv && App.tv.nativeDone(${JSONObject.quote(r)})", null)
        web.requestFocus()
    }

    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode == KeyEvent.KEYCODE_BACK && e.action == KeyEvent.ACTION_UP) {
            web.evaluateJavascript("(window.App && App.tv && App.tv.back()) ? 1 : 0") { res ->
                if (res == "1") return@evaluateJavascript
                val now = System.currentTimeMillis()
                if (now - lastBack < 2500) finish()
                else { lastBack = now; Toast.makeText(this, "Çıkmak için tekrar Geri'ye basın", Toast.LENGTH_SHORT).show() }
            }
            return true
        }
        if (e.keyCode == KeyEvent.KEYCODE_BACK) return true
        // Kumandadaki arama / mikrofon tuşu (TV iletirse): sesli arama
        if (e.keyCode == KeyEvent.KEYCODE_SEARCH || e.keyCode == KeyEvent.KEYCODE_VOICE_ASSIST) {
            if (e.action == KeyEvent.ACTION_UP) web.evaluateJavascript("App.tv && App.tv.voice && App.tv.voice()", null)
            return true
        }
        return super.dispatchKeyEvent(e)
    }

    override fun onResume() {
        super.onResume()
        top = WeakReference(this)
        updater.onResume()
        web.evaluateJavascript("window.App && App.tv && App.tv.resumed && App.tv.resumed()", null)
        if (relock) { relock = false; web.evaluateJavascript("window.App && App.tv && App.tv.relock && App.tv.relock()", null) }
    }

    override fun onPause() {
        super.onPause()
        if (top?.get() === this) top = null
    }

    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        server.stop()
        web.destroy()
        super.onDestroy()
    }
}
