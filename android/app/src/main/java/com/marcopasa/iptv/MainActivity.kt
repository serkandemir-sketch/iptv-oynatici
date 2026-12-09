package com.marcopasa.iptv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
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

/** Ana ekran: masaüstündeki arayüzün aynısı (WebView), TV kumandasıyla kullanılacak şekilde. */
class MainActivity : Activity() {
    companion object {
        private var renderCrashes = 0
        // Program arka plana atılıp (Ev tuşu, TV bekleme) 2 dakikadan uzun süre sonra dönülürse profil seçimi yeniden istenir
        private var started = 0
        private var bgAt = 0L
        private var hooked = false
        private var relock = false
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
        server = LocalServer(assets, BuildConfig.VERSION_NAME) { json -> importBackup(json) }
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
        @JavascriptInterface fun toast(msg: String) = runOnUiThread { Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show() }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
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
        return super.dispatchKeyEvent(e)
    }

    override fun onResume() {
        super.onResume()
        updater.onResume()
        if (relock) { relock = false; web.evaluateJavascript("window.App && App.tv && App.tv.relock && App.tv.relock()", null) }
    }

    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        server.stop()
        web.destroy()
        super.onDestroy()
    }
}
