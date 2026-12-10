package com.marcopasa.iptv

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.VideoSize
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import java.lang.ref.WeakReference
import kotlin.math.abs

/**
 * Tam ekran oynatıcı (Android'in kendi donanım çözücüsüyle, ExoPlayer).
 * Canlı yayında: yukarı/aşağı ve CH+/CH- ile kanal değiştirme, rakamlarla kanal numarası,
 * OK ile kanal bilgisi ve ses/altyazı seçimi. Bağlantı koparsa kendiliğinden yeniden bağlanır.
 * Sarı tuş: uyku zamanlayıcısı. İstenirse TV ekranının yenileme hızı yayının kare hızına uydurulur (otomatik kare hızı).
 * Çocuk profilinde izleme süresi dolunca (veya yatma saatinde) yayın kendiliğinden kapanır.
 */
@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {
    private data class Ch(val name: String, val url: String, val alts: List<String>, val num: Int, val now: String, val group: String)

    private lateinit var player: ExoPlayer
    private lateinit var view: PlayerView
    private lateinit var osd: TextView
    private lateinit var status: TextView
    private val h = Handler(Looper.getMainLooper())

    private var list = listOf<Ch>()
    private var idx = 0
    private var live = true
    private var startMs = 0L
    private var attempts = listOf<Pair<String, String?>>()
    private var attempt = 0
    private var cycles = 0
    private var started = false
    private var reconnects = 0
    private var numBuf = ""
    // Görüntü oranı: OK'a basılı tutunca, MENÜ/SEÇENEKLER veya yeşil tuşla değişir
    private val aspects = listOf("auto" to "Otomatik", "fill" to "Ekranı doldur", "stretch" to "Uzat", "16:9" to "16:9", "4:3" to "4:3")
    private var aspect = "auto"
    private var frame: AspectRatioFrameLayout? = null
    // Uyku zamanlayıcısı (0: kapalı) ve çocuk profilinin süre sınırı (0: yok); ikisi de saat olarak (epoch ms)
    private var sleepAt = 0L
    private var sleepWarned = false
    private var stopAt = 0L
    private var stopMsg = ""
    private var stopWarned = false
    private var endReason = ""
    private var openedAt = 0L
    private val sleepSteps = listOf(0, 15, 30, 45, 60, 90, 120)
    // Otomatik kare hızı
    private var afr = false
    @Volatile private var afrFps = 0f
    private val frameTimes = LongArray(48)
    private var frameCount = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_FULLSCREEN)
        val d = JSONObject(intent.getStringExtra("data") ?: "{}")
        live = d.optString("kind", "live") == "live"
        startMs = d.optLong("startMs", 0)
        aspect = d.optString("aspect", "auto").takeIf { a -> aspects.any { it.first == a } } ?: "auto"
        sleepAt = d.optLong("sleepAt", 0).takeIf { it > System.currentTimeMillis() } ?: 0L
        stopAt = d.optLong("stopAt", 0)
        stopMsg = d.optString("stopMsg")
        afr = d.optBoolean("afr", false)
        openedAt = System.currentTimeMillis()
        idx = d.optInt("index", 0)
        val arr = d.optJSONArray("list")
        val l = ArrayList<Ch>()
        if (arr != null) for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val alts = o.optJSONArray("alts")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
            l.add(Ch(o.optString("name"), o.optString("url"), alts, o.optInt("num", i + 1), o.optString("now"), o.optString("group")))
        }
        list = l
        if (list.isEmpty()) { finish(); return }
        idx = idx.coerceIn(0, list.size - 1)

        val ua = d.optString("ua").ifEmpty { "Mozilla/5.0 (Linux; Android) IPTVOynatici" }
        val http = DefaultHttpDataSource.Factory().setUserAgent(ua).setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15000).setReadTimeoutMs(20000)
        val load = DefaultLoadControl.Builder().setBufferDurationsMs(15000, 50000, 1500, 3000).build()
        player = ExoPlayer.Builder(this, DefaultRenderersFactory(this).setEnableDecoderFallback(true))
            .setMediaSourceFactory(DefaultMediaSourceFactory(http))
            .setLoadControl(load).build()
        player.addListener(listener)
        if (afr && Build.VERSION.SDK_INT >= 23) player.setVideoFrameMetadataListener(frameListener)

        view = PlayerView(this).apply {
            player = this@PlayerActivity.player
            useController = true
            controllerShowTimeoutMs = 4000
            setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
            keepScreenOn = true
            setBackgroundColor(Color.BLACK)
        }
        osd = TextView(this).apply {
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setPadding(dp(18), dp(12), dp(18), dp(12))
            background = GradientDrawable().apply { setColor(0xCC111827.toInt()); cornerRadius = dp(12).toFloat() }
            visibility = View.GONE
        }
        status = TextView(this).apply {
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setPadding(dp(16), dp(8), dp(16), dp(8))
            background = GradientDrawable().apply { setColor(0xAA000000.toInt()); cornerRadius = dp(10).toFloat() }
            visibility = View.GONE
        }
        val root = FrameLayout(this)
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        root.addView(osd, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START).apply { setMargins(dp(32), dp(28), dp(32), 0) })
        root.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = dp(60) })
        setContentView(root)
        frame = view.findViewById(androidx.media3.ui.R.id.exo_content_frame)
        applyAspect()
        if (stopAt in 1..System.currentTimeMillis()) { endReason = "limit"; finishWithResult(); return }
        playChannel(idx, true)
        h.postDelayed(timers, 1000)
    }

    /* ---------- Uyku zamanlayıcısı ve çocuk süre sınırı ---------- */
    private val timers = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            if (stopAt > 0) {
                if (now >= stopAt) { endReason = "limit"; finishWithResult(); return }
                if (!stopWarned && stopAt - now <= 60_000) { stopWarned = true; setStatus(stopMsg.ifEmpty { "⏳ İzleme süresi 1 dakika sonra doluyor" }) }
            }
            if (sleepAt > 0) {
                if (now >= sleepAt) { endReason = "sleep"; finishWithResult(); return }
                if (!sleepWarned && sleepAt - now <= 60_000) { sleepWarned = true; setStatus("😴 Uyku zamanlayıcısı: 1 dakika sonra kapanacak. İptal için herhangi bir tuşa basın.") }
            }
            h.postDelayed(this, 5000)
        }
    }

    /** Sarı tuş: kapalı → 15 → 30 → 45 → 60 → 90 → 120 dk → kapalı. */
    private fun cycleSleep() {
        val left = if (sleepAt > 0) ((sleepAt - System.currentTimeMillis()) / 60_000).toInt() else 0
        val next = sleepSteps.firstOrNull { it > left + 1 } ?: 0
        sleepAt = if (next == 0) 0 else System.currentTimeMillis() + next * 60_000L
        sleepWarned = false
        setStatus(if (next == 0) "😴 Uyku zamanlayıcısı kapalı" else "😴 Uyku zamanlayıcısı: $next dakika sonra kapanacak")
        h.removeCallbacks(clearStatus); h.postDelayed(clearStatus, 2500)
    }

    /* ---------- Otomatik kare hızı ---------- */
    // Yayının kare hızı (biliniyorsa yayın bilgisinden, bilinmiyorsa gelen karelerin zamanlarından) bulunur;
    // TV'nin aynı çözünürlükte bu hıza (veya katına) uyan bir ekran modu varsa ona geçilir. Oynatıcı kapanınca TV eski moduna döner.
    private val frameListener = VideoFrameMetadataListener { presentationTimeUs, _, format, _ ->
        if (afrFps > 0f) return@VideoFrameMetadataListener
        if (format.frameRate != Format.NO_VALUE.toFloat() && format.frameRate > 1f) { setFps(format.frameRate); return@VideoFrameMetadataListener }
        if (frameCount < frameTimes.size) frameTimes[frameCount++] = presentationTimeUs
        if (frameCount == frameTimes.size) {
            val ds = (1 until frameTimes.size).map { frameTimes[it] - frameTimes[it - 1] }.filter { it in 5_000..100_000 }.sorted()
            frameCount = 0
            if (ds.size >= 20) setFps(1_000_000f / ds[ds.size / 2])
        }
    }
    private val rates = floatArrayOf(23.976f, 24f, 25f, 29.97f, 30f, 47.952f, 48f, 50f, 59.94f, 60f)
    private fun setFps(raw: Float) {
        val fps = rates.minByOrNull { abs(it - raw) }?.takeIf { abs(it - raw) / it < 0.03f } ?: return
        afrFps = fps
        h.post { applyFrameRate(fps) }
    }
    private fun applyFrameRate(fps: Float) {
        if (Build.VERSION.SDK_INT < 23 || isFinishing) return
        @Suppress("DEPRECATION") val d: Display = windowManager.defaultDisplay
        val cur = d.mode
        val same = d.supportedModes.filter { it.physicalWidth == cur.physicalWidth && it.physicalHeight == cur.physicalHeight }
        // Kare hızının tam katı olan yenileme hızları; 50/60 Hz gibi yüksek olanlar önce (arayüz titremesin)
        val fits = same.filter { m -> (1..3).any { k -> abs(m.refreshRate - fps * k) < 0.05f } }
            .sortedWith(compareBy({ if (it.refreshRate >= 47f) 0 else 1 }, { it.refreshRate }))
        val m = fits.firstOrNull() ?: return
        if (m.modeId == cur.modeId) return
        val lp = window.attributes
        if (lp.preferredDisplayModeId == m.modeId) return
        lp.preferredDisplayModeId = m.modeId
        window.attributes = lp
        setStatus("Ekran: ${"%.3f".format(m.refreshRate).trimEnd('0').trimEnd('.', ',')} Hz")
        h.removeCallbacks(clearStatus); h.postDelayed(clearStatus, 2500)
    }

    private fun applyAspect() {
        view.resizeMode = when (aspect) {
            "fill" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            "stretch" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
            else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
        val forced = when (aspect) { "16:9" -> 16f / 9f; "4:3" -> 4f / 3f; else -> 0f }
        if (forced > 0f) frame?.setAspectRatio(forced)
        else if (::player.isInitialized) {
            val v = player.videoSize
            if (v.width > 0 && v.height > 0) frame?.setAspectRatio(v.width * v.pixelWidthHeightRatio / v.height)
        }
    }

    private fun cycleAspect() {
        val i = aspects.indexOfFirst { it.first == aspect }
        val (a, name) = aspects[(i + 1) % aspects.size]
        aspect = a
        applyAspect()
        setStatus("Görüntü: $name")
        h.removeCallbacks(clearStatus); h.postDelayed(clearStatus, 2000)
    }
    private val clearStatus = Runnable { setStatus(null) }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun playChannel(i: Int, first: Boolean = false) {
        idx = i
        val ch = list[i]
        val a = ArrayList<Pair<String, String?>>()
        for (u in listOf(ch.url) + ch.alts) {
            if (u.contains(".m3u8", true)) a.add(u to MimeTypes.APPLICATION_M3U8)
            else { a.add(u to null); a.add(u to MimeTypes.APPLICATION_M3U8) }
        }
        attempts = a; attempt = 0; cycles = 0; started = false; reconnects = 0
        afrFps = 0f; frameCount = 0
        showOsd()
        startAttempt(if (first && !live) startMs else 0)
    }

    private fun startAttempt(pos: Long = 0) {
        val (url, mt) = attempts[attempt]
        val b = MediaItem.Builder().setUri(url)
        if (mt != null) b.setMimeType(mt)
        player.setMediaItem(b.build(), pos)
        player.prepare()
        player.playWhenReady = true
        setStatus(if (attempt == 0 && reconnects == 0) "Yükleniyor…" else if (reconnects > 0) "Bağlantı koptu, yeniden bağlanılıyor…" else "Başka bir yöntemle deneniyor…", 1200)
    }

    private var statusRun: Runnable? = null
    private fun setStatus(msg: String?, delay: Long = 0) {
        statusRun?.let { h.removeCallbacks(it) }
        if (msg == null) { status.visibility = View.GONE; return }
        val r = Runnable { status.text = msg; status.visibility = View.VISIBLE }
        statusRun = r
        if (delay > 0) h.postDelayed(r, delay) else r.run()
    }

    private val hideOsd = Runnable { osd.visibility = View.GONE }
    private fun showOsd() {
        val ch = list[idx]
        val sb = StringBuilder()
        if (live) sb.append(ch.num).append("   ")
        sb.append(ch.name)
        if (ch.now.isNotEmpty()) sb.append("\n▶ ").append(ch.now)
        if (live && ch.group.isNotEmpty()) sb.append("\n").append(ch.group)
        osd.text = sb
        osd.visibility = View.VISIBLE
        h.removeCallbacks(hideOsd); h.postDelayed(hideOsd, 5000)
    }

    private val retry = Runnable { startAttempt() }

    private val listener = object : Player.Listener {
        // Oynatıcı ekranı oranı videoya göre kendisi ayarlar; zorunlu oran (16:9, 4:3) seçiliyse hemen ardından düzelt
        override fun onVideoSizeChanged(videoSize: VideoSize) { h.post { applyAspect() } }
        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_READY -> {
                    started = true; setStatus(null)
                    h.removeCallbacks(resetReconnects); h.postDelayed(resetReconnects, 15000)
                }
                Player.STATE_ENDED -> if (live) reconnect() else finishWithResult()
                else -> {}
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                player.seekToDefaultPosition(); player.prepare(); return
            }
            if (started) return reconnect()
            // Henüz açılmadı: sıradaki yöntemi dene
            if (attempt + 1 < attempts.size) { attempt++; h.postDelayed(retry, 300); return }
            if (++cycles < 3) { attempt = 0; setStatus("Açılamadı, tekrar deneniyor…"); h.postDelayed(retry, 2500); return }
            setStatus("Bu yayın açılamadı (${error.errorCodeName}). Başka bir kanal seçin.")
        }
    }

    private val resetReconnects = Runnable { reconnects = 0 }

    private fun reconnect() {
        reconnects++
        h.removeCallbacks(retry); h.removeCallbacks(resetReconnects)
        setStatus("Bağlantı koptu, yeniden bağlanılıyor…")
        h.postDelayed(retry, minOf(1000L * reconnects, 5000L))
    }

    private fun zap(d: Int) {
        if (!live || list.size < 2) return
        h.removeCallbacks(retry)
        playChannel((idx + d + list.size) % list.size)
    }

    private val numJump = Runnable {
        val n = numBuf.toIntOrNull(); numBuf = ""
        if (n != null) {
            val i = list.indexOfFirst { it.num == n }.takeIf { it >= 0 } ?: (n - 1)
            if (i in list.indices) playChannel(i) else setStatus("Kanal $n yok", 0).also { h.postDelayed({ setStatus(null) }, 2000) }
        }
    }

    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (e.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(e)
        val k = e.keyCode
        // Uyku uyarısı gösterilirken herhangi bir tuş zamanlayıcıyı iptal eder
        if (sleepWarned && sleepAt > 0) {
            sleepAt = 0; sleepWarned = false
            setStatus("😴 Uyku zamanlayıcısı iptal edildi")
            h.removeCallbacks(clearStatus); h.postDelayed(clearStatus, 2500)
            return true
        }
        if (k == KeyEvent.KEYCODE_PROG_YELLOW) { cycleSleep(); return true }
        if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER) {
            if (e.repeatCount == 1) { cycleAspect(); return true }
            if (e.repeatCount > 1) return true
        }
        if (k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_PROG_GREEN || k == KeyEvent.KEYCODE_TV_ZOOM_MODE) { cycleAspect(); return true }
        if (live) {
            when (k) {
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_DOWN -> if (!view.isControllerFullyVisible) { zap(-1); return true }
                KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_UP -> if (!view.isControllerFullyVisible) { zap(1); return true }
                KeyEvent.KEYCODE_PAGE_UP -> { zap(-1); return true }
                KeyEvent.KEYCODE_PAGE_DOWN -> { zap(1); return true }
                KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_GUIDE -> { showOsd(); return true }
                in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> {
                    numBuf += (k - KeyEvent.KEYCODE_0).toString()
                    setStatus("Kanal: $numBuf")
                    h.removeCallbacks(numJump); h.postDelayed(numJump, 1500); return true
                }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (!view.isControllerFullyVisible) { showOsd(); view.showController(); return true }
            }
        }
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_ESCAPE) {
            if (view.isControllerFullyVisible) { view.hideController(); return true }
            finishWithResult(); return true
        }
        return super.dispatchKeyEvent(e)
    }

    private var done = false
    private fun finishWithResult() {
        if (done) return
        done = true
        val r = JSONObject().put("url", list[idx].url).put("kind", if (live) "live" else "vod").put("aspect", aspect)
            .put("sleepAt", sleepAt).put("played", (System.currentTimeMillis() - openedAt) / 1000).put("end", endReason)
        if (!live && ::player.isInitialized) {
            r.put("pos", player.currentPosition / 1000.0)
            val dur = player.duration
            if (dur != C.TIME_UNSET) r.put("dur", dur / 1000.0)
        }
        setResult(RESULT_OK, Intent().putExtra("result", r.toString()))
        finish()
    }

    override fun onResume() {
        super.onResume()
        MainActivity.top = WeakReference(this)
    }

    override fun onPause() {
        super.onPause()
        if (MainActivity.top?.get() === this) MainActivity.top = null
    }

    override fun onStop() {
        super.onStop()
        // Ev tuşuyla çıkılınca yayını kapat (sağlayıcının bağlantı sınırını boşa harcamasın)
        if (!isFinishing) finishWithResult()
    }

    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        if (::player.isInitialized) player.release()
        super.onDestroy()
    }
}
