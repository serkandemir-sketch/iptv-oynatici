package com.marcopasa.mimitv

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Otomatik güncelleme: GitHub'daki son sürümde daha yeni bir telefon APK'sı (MimiTV-Telefon.APK) varsa haber verir,
 * kullanıcı onaylayınca indirip Android'in yükleme ekranını açar.
 *
 * Dosya adının büyük harfle ".APK" bitmesi bilerek yapılmıştır: kurulu eski TV uygulamaları sürüm sayfasında
 * küçük harfli ".apk" ile biten SON dosyayı indirir; küçük harfle yazılırsa TV'ler telefon uygulamasını indirir.
 */
class Updater(private val act: Activity, testApi: String?, private val js: (String) -> Unit) {
    private val api = testApi ?: "https://api.github.com/repos/serkandemir-sketch/iptv-oynatici/releases/latest"
    private val asset = "MimiTV-Telefon.APK"
    private var apkUrl = ""
    private var apkSize = 0L
    private var latest = ""
    private var notes = ""
    private var busy = false
    private var waitingPermission = false

    private fun newer(a: String, b: String): Boolean {
        val x = a.trimStart('v').split('.').map { it.toIntOrNull() ?: 0 }
        val y = b.trimStart('v').split('.').map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(x.size, y.size)) { val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }; if (d != 0) return d > 0 }
        return false
    }

    private fun state(o: JSONObject) = js("window.App && App.phone && App.phone.onUpdate(${o})")

    fun check(manual: Boolean) {
        if (busy) return
        thread {
            try {
                val c = URL(api).openConnection() as HttpURLConnection
                c.connectTimeout = 15000; c.readTimeout = 15000
                c.setRequestProperty("Accept", "application/vnd.github+json"); c.setRequestProperty("User-Agent", "MimiTV-Telefon")
                val j = JSONObject(c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }); c.disconnect()
                val tag = j.optString("tag_name").trimStart('v')
                val assets = j.optJSONArray("assets")
                var url = ""; var size = 0L
                if (assets != null) for (i in 0 until assets.length()) {
                    val a = assets.getJSONObject(i)
                    if (a.optString("name") == asset) { url = a.optString("browser_download_url"); size = a.optLong("size") }
                }
                if (url.isNotEmpty() && newer(tag, BuildConfig.VERSION_NAME)) {
                    apkUrl = url; apkSize = size; latest = tag; notes = j.optString("body")
                    state(JSONObject().put("status", "available").put("version", tag).put("notes", notes))
                } else state(JSONObject().put("status", "latest").put("manual", manual))
            } catch (e: Exception) {
                state(JSONObject().put("status", "error").put("manual", manual).put("message", e.message ?: ""))
            }
        }
    }

    fun install() {
        if (apkUrl.isEmpty() || busy) return
        if (Build.VERSION.SDK_INT >= 26 && !act.packageManager.canRequestPackageInstalls()) {
            waitingPermission = true
            state(JSONObject().put("status", "permission"))
            act.runOnUiThread {
                try { act.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${act.packageName}"))) }
                catch (_: Exception) { act.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS)) }
            }
            return
        }
        busy = true
        thread {
            try {
                val dir = File(act.cacheDir, "updates").apply { deleteRecursively(); mkdirs() }
                val f = File(dir, "MimiTV-$latest.apk")
                var url = apkUrl
                var c: HttpURLConnection
                var hops = 0
                while (true) {
                    c = URL(url).openConnection() as HttpURLConnection
                    c.instanceFollowRedirects = false; c.connectTimeout = 20000; c.readTimeout = 30000
                    c.setRequestProperty("User-Agent", "MimiTV-Telefon")
                    val loc = c.getHeaderField("Location")
                    if (c.responseCode in 300..399 && loc != null && hops++ < 6) { c.disconnect(); url = URL(URL(url), loc).toString(); continue }
                    break
                }
                val total = c.contentLengthLong
                var got = 0L; var lastPct = -1
                c.inputStream.use { inp -> f.outputStream().use { out ->
                    val buf = ByteArray(65536)
                    while (true) {
                        val n = inp.read(buf); if (n < 0) break
                        out.write(buf, 0, n); got += n
                        val pct = if (total > 0) (got * 100 / total).toInt() else -1
                        if (pct != lastPct && pct % 5 == 0) { lastPct = pct; state(JSONObject().put("status", "downloading").put("version", latest).put("percent", pct)) }
                    }
                } }
                c.disconnect()
                // Yarım inen veya başka bir uygulamaya ait dosya yüklenmesin
                if (apkSize > 0 && f.length() != apkSize) throw Exception("dosya eksik indi, tekrar deneyin")
                if (act.packageManager.getPackageArchiveInfo(f.path, 0)?.packageName != act.packageName) throw Exception("dosya bu uygulamaya ait değil")
                state(JSONObject().put("status", "installing").put("version", latest))
                act.runOnUiThread {
                    val uri = FileProvider.getUriForFile(act, act.packageName + ".files", f)
                    val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    act.startActivity(i)
                }
            } catch (e: Exception) {
                state(JSONObject().put("status", "error").put("manual", true).put("message", "İndirilemedi: ${e.message}"))
            } finally { busy = false }
        }
    }

    /** "Bilinmeyen kaynaklar" izni verildikten sonra programa dönülünce yüklemeye devam et. */
    fun onResume() {
        if (waitingPermission && Build.VERSION.SDK_INT >= 26 && act.packageManager.canRequestPackageInstalls()) {
            waitingPermission = false; install()
        }
    }
}
