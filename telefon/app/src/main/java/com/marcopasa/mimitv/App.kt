package com.marcopasa.mimitv

import android.app.Application
import org.json.JSONObject

/** Yerel sunucu uygulama açık kaldığı sürece bir kez çalışır (ekranlar yeniden kurulsa da adresi değişmez). */
class App : Application() {
    lateinit var server: LocalServer; private set
    var port = 0; private set

    override fun onCreate() {
        super.onCreate()
        server = LocalServer(assets, BuildConfig.VERSION_NAME) { json ->
            val ok = try { JSONObject(json).optString("app") == "iptv-player" } catch (_: Exception) { false }
            if (ok) MainActivity.current?.get()?.importBackup(json) ?: false else false
        }
        // Listeler ve ayarlar adrese (porta) bağlı saklanır: en son kullanılan port önce denenir
        val sp = getSharedPreferences("mimitv", MODE_PRIVATE)
        val last = sp.getInt("port", 0)
        port = server.start((listOf(last) + (38527..38531)).filter { it > 0 }.distinct())
        if (port != last) sp.edit().putInt("port", port).apply()
    }
}
