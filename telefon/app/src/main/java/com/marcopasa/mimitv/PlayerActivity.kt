package com.marcopasa.mimitv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.Log
import android.util.Rational
import android.util.TypedValue
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerControlView
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import kotlin.math.abs

/**
 * Telefon ve tablet için tam ekran oynatıcı (TV uygulamasındaki gibi ExoPlayer, dokunmatik kullanım).
 *  - Dokununca düğmeler görünür. Canlıda sola/sağa kaydırınca veya ⏮ ⏭ ile kanal değişir, ☰ kanal listesini açar.
 *  - Filmde/dizide ekranın soluna/sağına çift dokununca 10 sn geri/ileri gider.
 *  - Solda yukarı/aşağı kaydırma parlaklık, sağda ses.
 *  - Ev tuşuna basınca yayın küçük pencerede (resim içinde resim) sürer.
 *  - Telefonun çözemediği sesler (MP2, AC-3…) FFmpeg ile çözülür. Bağlantı koparsa kendiliğinden yeniden bağlanır.
 */
@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {
    companion object {
        /** Oynatılacak liste (MainActivity doldurur). */
        @JvmStatic var pending: String? = null
        private const val TAG = "MimiPlayer"
    }

    private class Ch(val name: String, val url: String, val alts: List<String>, val num: Int, val now: String)

    private lateinit var player: ExoPlayer
    private lateinit var view: PlayerView
    private lateinit var controls: PlayerControlView
    private lateinit var topBar: LinearLayout
    private lateinit var title: TextView
    private lateinit var sub: TextView
    private lateinit var listBtn: TextView
    private lateinit var status: TextView
    private lateinit var panel: LinearLayout
    private lateinit var listView: ListView
    private val h = Handler(Looper.getMainLooper())

    private var list = listOf<Ch>()
    private var idx = 0
    private var live = true
    private var key = ""
    private var ua = ""
    private var startMs = 0L
    private var attempts = listOf<Pair<String, String?>>()
    private var attempt = 0
    private var cycles = 0
    private var started = false
    private var reconnects = 0
    /** Filmde/dizide bağlantı koparsa kalınan yer. */
    private var resumePos = 0L
    private val aspects = listOf("auto" to "Otomatik", "fill" to "Ekranı doldur", "stretch" to "Uzat", "16:9" to "16:9", "4:3" to "4:3")
    private var aspect = "auto"
    private var frame: AspectRatioFrameLayout? = null
    private var sleepAt = 0L
    private var sleepWarned = false
    private var stopped = false
    private var suspended = false
    private var done = false

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private val inPip get() = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode

    /* ---------- Kurulum ---------- */

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(null)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 28) {
            val lp = window.attributes
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            window.attributes = lp
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (!read()) { done = true; finish(); return }
        buildPlayer()
        buildViews()
        hideBars()
        open()
        h.postDelayed(timers, 1000)
    }

    /** Küçük pencere açıkken ana ekrandan başka bir yayın seçildi. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (pending == null || done) return
        report(false)
        val oldUa = ua
        if (!read()) return
        if (ua != oldUa) { player.release(); buildPlayer() }
        view.player = wrapped()
        setupControls()
        togglePanel(false)
        suspended = false
        open()
    }

    private fun read(): Boolean {
        val d = try { JSONObject(pending ?: return false) } catch (_: Exception) { return false }
        pending = null
        val arr = d.optJSONArray("list") ?: return false
        val l = ArrayList<Ch>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val alts = o.optJSONArray("alts")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
            l.add(Ch(o.optString("name"), o.optString("url"), alts, o.optInt("num", i + 1), o.optString("now")))
        }
        if (l.isEmpty()) return false
        list = l
        live = d.optString("kind", "live") == "live"
        key = d.optString("key")
        idx = d.optInt("index", 0).coerceIn(0, l.size - 1)
        startMs = d.optLong("startMs", 0)
        aspect = d.optString("aspect", "auto").takeIf { a -> aspects.any { it.first == a } } ?: "auto"
        sleepAt = d.optLong("sleepAt", 0).takeIf { it > System.currentTimeMillis() } ?: 0L
        sleepWarned = false
        ua = d.optString("ua").ifEmpty { "Mozilla/5.0 (Linux; Android) IPTVOynatici" }
        return true
    }

    private fun buildPlayer() {
        val http = DefaultHttpDataSource.Factory().setUserAgent(ua).setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15000).setReadTimeoutMs(20000)
        // Telefonun kendi çözücüleri önce; desteklemediği seslerde FFmpeg devreye girer
        val renderers = DefaultRenderersFactory(this).setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
        player = ExoPlayer.Builder(this, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(http))
            .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(15000, 50000, 1500, 3000).build())
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true) // kulaklık çıkınca duraklat
            .setSeekBackIncrementMs(10000).setSeekForwardIncrementMs(30000)
            .build()
        player.addListener(listener)
        // Otomatik deneme (telefon.yml) bu satırları okur
        if (BuildConfig.DEBUG) player.addAnalyticsListener(object : AnalyticsListener {
            override fun onAudioDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) {
                Log.i(TAG, "AUDIO $decoderName")
            }
            override fun onVideoDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) {
                Log.i(TAG, "VIDEO $decoderName")
            }
            override fun onRenderedFirstFrame(eventTime: AnalyticsListener.EventTime, output: Any, renderTimeMs: Long) {
                Log.i(TAG, "FRAME ${list[idx].name} @${player.currentPosition}")
            }
        })
    }

    /** Düğme çubuğundaki ⏮ ⏭ canlıda kanal değiştirir. */
    private fun wrapped(): Player = if (!live) player else object : ForwardingPlayer(player) {
        override fun getAvailableCommands(): Player.Commands =
            super.getAvailableCommands().buildUpon().addAll(Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_PREVIOUS).build()
        override fun isCommandAvailable(command: Int) = availableCommands.contains(command)
        override fun seekToNext() = zap(1)
        override fun seekToPrevious() = zap(-1)
    }

    private fun label(size: Float, color: Int = Color.WHITE, lines: Int = 1) = TextView(this).apply {
        setTextColor(color); setTextSize(TypedValue.COMPLEX_UNIT_SP, size); maxLines = lines; ellipsize = TextUtils.TruncateAt.END
    }

    private fun iconBtn(icon: String, desc: String, click: () -> Unit) = label(20f).apply {
        text = icon; contentDescription = desc; gravity = Gravity.CENTER; minWidth = dp(48); minHeight = dp(48)
        val o = TypedValue()
        context.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, o, true)
        setBackgroundResource(o.resourceId)
        setOnClickListener { click() }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun buildViews() {
        view = PlayerView(this).apply {
            controllerShowTimeoutMs = 4000
            setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
            setShowSubtitleButton(true)
            setBackgroundColor(Color.BLACK)
        }
        view.player = wrapped()
        controls = view.findViewById(androidx.media3.ui.R.id.exo_controller)
        frame = view.findViewById(androidx.media3.ui.R.id.exo_content_frame)

        title = label(17f).apply { setTypeface(typeface, Typeface.BOLD) }
        sub = label(13f, 0xCCFFFFFF.toInt())
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(6), 0, dp(6), 0); addView(title); addView(sub) }
        listBtn = iconBtn("☰", "Kanal listesi") { togglePanel(true) }
        topBar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xB0000000.toInt(), 0))
            addView(iconBtn("✕", "Kapat") { finishWithResult() })
            addView(titles, LinearLayout.LayoutParams(0, -2, 1f))
            // Tabletlerde (Android 12+) sistem uygulamanın yön isteğine uymaz, görüntüyü ortada dar bir kutuya sıkıştırır: düğme yalnızca telefonda
            if (resources.configuration.smallestScreenWidthDp < 600) addView(iconBtn("⟳", "Ekranı çevir") { rotate(); view.showController() })
            addView(iconBtn("▭", "Görüntü oranı") { cycleAspect(); view.showController() })
            if (pipOk()) addView(iconBtn("⧉", "Küçük pencere") { enterPip() })
            addView(listBtn)
        }
        status = label(15f, Color.WHITE, 4).apply {
            gravity = Gravity.CENTER
            setPadding(dp(14), dp(8), dp(14), dp(8))
            background = GradientDrawable().apply { setColor(0xB3000000.toInt()); cornerRadius = dp(10).toFloat() }
            visibility = View.GONE
        }
        listView = ListView(this).apply {
            divider = ColorDrawable(0x22FFFFFF); dividerHeight = 1; isFastScrollEnabled = true
            setOnItemClickListener { _, _, i, _ -> togglePanel(false); if (i != idx) playChannel(i) }
        }
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setBackgroundColor(0xE60F1115.toInt()); visibility = View.GONE; isClickable = true
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL; setPadding(dp(14), 0, 0, 0)
                addView(label(17f).apply { text = "Kanallar" }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(iconBtn("✕", "Listeyi kapat") { togglePanel(false) })
            })
            addView(listView, LinearLayout.LayoutParams(-1, 0, 1f))
        }
        val narrow = minOf(resources.displayMetrics.widthPixels, resources.displayMetrics.heightPixels)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        root.addView(topBar, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
        root.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { setMargins(dp(20), 0, dp(20), dp(110)) })
        root.addView(panel, FrameLayout.LayoutParams(minOf(dp(360), narrow * 9 / 10), -1, Gravity.END))
        setContentView(root)
        // Kamera çentiği ve sistem çubukları düğmelerin üstüne binmesin (görüntü tam ekran kalır)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, w ->
            val i = w.getInsets(WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.systemBars())
            topBar.setPadding(i.left + dp(4), i.top + dp(4), i.right + dp(4), dp(14))
            controls.setPadding(i.left, 0, i.right, i.bottom)
            panel.setPadding(0, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { v ->
            topBar.visibility = if (v == View.VISIBLE && !inPip) View.VISIBLE else View.GONE
        })
        val g = GestureDetector(this, gestures)
        g.setIsLongpressEnabled(false) // uzun basma kullanılmıyor; açık kalırsa duraklayarak başlayan kaydırmayı yutar
        view.setOnTouchListener { _, e ->
            g.onTouchEvent(e)
            if (e.actionMasked == MotionEvent.ACTION_UP) gestures.swipeEnd(e)
            true
        }
        setupControls()
    }

    private fun setupControls() {
        view.setShowRewindButton(!live); view.setShowFastForwardButton(!live)
        view.setShowPreviousButton(live && list.size > 1); view.setShowNextButton(live && list.size > 1)
        // Canlıda süre çubuğunun anlamı yok
        val vis = if (live) View.GONE else View.VISIBLE
        controls.findViewById<View>(androidx.media3.ui.R.id.exo_progress)?.visibility = vis
        controls.findViewById<View>(androidx.media3.ui.R.id.exo_time)?.visibility = vis
        listBtn.visibility = if (live && list.size > 1) View.VISIBLE else View.GONE
        listView.adapter = adapter
        applyAspect()
    }

    private val adapter = object : BaseAdapter() {
        override fun getCount() = list.size
        override fun getItem(position: Int): Any = list[position]
        override fun getItemId(position: Int) = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            val row = convertView as? LinearLayout ?: LinearLayout(this@PlayerActivity).apply {
                orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(14), dp(10), dp(14), dp(10)); minimumHeight = dp(54)
                addView(label(15f, Color.WHITE, 2)); addView(label(12f, 0x99FFFFFF.toInt()))
            }
            val c = list[position]
            (row.getChildAt(0) as TextView).text = "${c.num}   ${c.name}"
            (row.getChildAt(1) as TextView).apply { text = c.now; visibility = if (c.now.isEmpty()) View.GONE else View.VISIBLE }
            row.setBackgroundColor(if (position == idx) 0x663B82F6 else 0)
            return row
        }
    }

    private fun togglePanel(on: Boolean) {
        if (on && !live) return
        panel.visibility = if (on) View.VISIBLE else View.GONE
        if (on) { adapter.notifyDataSetChanged(); listView.setSelection(maxOf(0, idx - 2)); view.hideController() }
    }

    private fun hideBars() {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) hideBars() }

    private fun rotate() {
        val land = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        requestedOrientation = if (land) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }

    /* ---------- Dokunma hareketleri ---------- */

    private val gestures = Gestures()
    private inner class Gestures : GestureDetector.SimpleOnGestureListener() {
        private var downX = 0f; private var downY = 0f
        private var mode = 0 // 0: henüz belli değil, 1: yatay, 2: parlaklık, 3: ses, 4: yok say
        private var base = 0f
        override fun onDown(e: MotionEvent): Boolean {
            // Ekranın en üstünden/altından başlayan kaydırma sistem hareketidir
            downX = e.x; downY = e.y
            mode = if (e.y < dp(36) || e.y > view.height - dp(36)) 4 else 0
            return true
        }
        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            if (cancelSleepWarning()) return true
            if (panel.visibility == View.VISIBLE) togglePanel(false)
            else if (view.isControllerFullyVisible) view.hideController() else view.showController()
            return true
        }
        override fun onDoubleTap(e: MotionEvent): Boolean {
            if (live) { cycleAspect(); return true }
            val fwd = e.x > view.width / 2
            if (fwd) player.seekTo(player.currentPosition + 10000) else player.seekBack()
            flash(if (fwd) "10 sn ileri" else "10 sn geri", 800)
            return true
        }
        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
            if (e1 == null || mode == 4 || inPip || e2.pointerCount > 1) return false
            val x = e2.x - e1.x; val y = e2.y - e1.y
            if (mode == 0) {
                mode = if (abs(x) > abs(y)) 1 else if (e1.x < view.width / 2) 2 else 3
                base = if (mode == 2) brightness() else if (mode == 3) volume() else 0f
            }
            val f = (base - y / (view.height * 0.7f)).coerceIn(0f, 1f)
            if (mode == 2) {
                val lp = window.attributes; lp.screenBrightness = maxOf(0.01f, f); window.attributes = lp
                flash("☀ %${(f * 100).toInt()}", 900)
            } else if (mode == 3) {
                val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(f * am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)), 0)
                flash("🔊 %${(f * 100).toInt()}", 900)
            }
            return true
        }
        /** Parmak kalkınca: yana yeterince kaydırıldıysa kanal değişir (hızı önemli değil, yavaş kaydırma da sayılır). */
        fun swipeEnd(e: MotionEvent) {
            if (mode != 1 || !live || inPip) return
            mode = 0
            val x = e.x - downX
            if (abs(x) > dp(70) && abs(x) > abs(e.y - downY) * 1.5f) zap(if (x < 0) 1 else -1)
        }
    }
    private fun volume(): Float {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return am.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    }
    private fun brightness(): Float = window.attributes.screenBrightness.takeIf { it >= 0 }
        ?: try { Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f } catch (_: Exception) { 0.5f }

    /* ---------- Görüntü oranı ---------- */

    private fun applyAspect() {
        view.resizeMode = when (aspect) {
            "fill" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            "stretch" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
            else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
        val forced = when (aspect) { "16:9" -> 16f / 9f; "4:3" -> 4f / 3f; else -> 0f }
        val v = player.videoSize
        if (forced > 0f) frame?.setAspectRatio(forced)
        else if (v.width > 0 && v.height > 0) frame?.setAspectRatio(v.width * v.pixelWidthHeightRatio / v.height)
    }
    private fun cycleAspect() {
        val (a, name) = aspects[(aspects.indexOfFirst { it.first == aspect } + 1) % aspects.size]
        aspect = a; applyAspect(); flash("Görüntü: $name")
    }

    /* ---------- Oynatma ---------- */

    private fun open() = playChannel(idx, if (live) 0 else startMs)

    private fun playChannel(i: Int, pos: Long = 0) {
        idx = i
        val ch = list[i]
        val a = ArrayList<Pair<String, String?>>()
        for (u in listOf(ch.url) + ch.alts) {
            if (u.contains(".m3u8", true)) a.add(u to MimeTypes.APPLICATION_M3U8)
            else { a.add(u to null); a.add(u to MimeTypes.APPLICATION_M3U8) }
        }
        attempts = a; attempt = 0; cycles = 0; started = false; reconnects = 0; resumePos = pos
        title.text = if (live) "${ch.num}  ${ch.name}" else ch.name
        sub.text = ch.now; sub.visibility = if (ch.now.isEmpty()) View.GONE else View.VISIBLE
        h.removeCallbacks(retry)
        startAttempt()
        if (!inPip) view.showController()
    }

    private fun startAttempt() {
        val (url, mt) = attempts[attempt]
        val b = MediaItem.Builder().setUri(url)
        if (mt != null) b.setMimeType(mt)
        if (live || resumePos <= 0) player.setMediaItem(b.build()) else player.setMediaItem(b.build(), resumePos)
        player.prepare()
        player.playWhenReady = true
        setStatus(if (attempt == 0 && reconnects == 0) "Yükleniyor…" else if (reconnects > 0) "Bağlantı koptu, yeniden bağlanılıyor…" else "Başka bir yöntemle deneniyor…", 1200)
    }

    private var statusRun: Runnable? = null
    private fun setStatus(msg: String?, delay: Long = 0) {
        statusRun?.let { h.removeCallbacks(it) }; h.removeCallbacks(clearStatus)
        if (msg == null || inPip) { status.visibility = View.GONE; return }
        val r = Runnable { status.text = msg; status.visibility = View.VISIBLE }
        statusRun = r
        if (delay > 0) h.postDelayed(r, delay) else r.run()
    }
    private val clearStatus: Runnable = Runnable { setStatus(null) }
    private fun flash(msg: String, ms: Long = 2000) { setStatus(msg); h.postDelayed(clearStatus, ms) }

    private val retry = Runnable { startAttempt() }
    private val resetReconnects = Runnable { reconnects = 0 }

    private val listener = object : Player.Listener {
        // Oynatıcı oranı videoya göre kendisi ayarlar; zorunlu oran seçiliyse hemen ardından düzelt
        override fun onVideoSizeChanged(videoSize: VideoSize) { h.post { if (!done) applyAspect() } }
        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> {
                    started = true; setStatus(null)
                    h.removeCallbacks(resetReconnects); h.postDelayed(resetReconnects, 15000)
                }
                Player.STATE_ENDED -> if (live) reconnect() else finishWithResult()
                else -> {}
            }
        }
        override fun onPlayerError(error: PlaybackException) {
            if (BuildConfig.DEBUG) Log.w(TAG, "ERROR ${error.errorCodeName}", error)
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) { player.seekToDefaultPosition(); player.prepare(); return }
            if (!live && player.currentPosition > 0) resumePos = player.currentPosition
            if (started) return reconnect()
            // Henüz açılmadı: sıradaki yöntemi dene
            if (attempt + 1 < attempts.size) { attempt++; h.postDelayed(retry, 300); return }
            if (++cycles < 3) { attempt = 0; setStatus("Açılamadı, tekrar deneniyor…"); h.postDelayed(retry, 2500); return }
            setStatus("Bu yayın açılamadı (${error.errorCodeName})." + if (live) " Başka bir kanal seçin." else "")
        }
    }

    private fun reconnect() {
        reconnects++
        h.removeCallbacks(retry); h.removeCallbacks(resetReconnects)
        setStatus("Bağlantı koptu, yeniden bağlanılıyor…")
        h.postDelayed(retry, minOf(1000L * reconnects, 5000L))
    }

    private fun zap(d: Int) { if (live && list.size > 1) playChannel((idx + d + list.size) % list.size) }

    /* ---------- Uyku zamanlayıcısı ---------- */

    private val timers = object : Runnable {
        override fun run() {
            if (sleepAt > 0) {
                val left = sleepAt - System.currentTimeMillis()
                if (left <= 0) { finishWithResult("sleep"); return }
                if (!sleepWarned && left <= 60_000) { sleepWarned = true; setStatus("😴 1 dakika sonra kapanacak. İptal için ekrana dokunun.") }
            }
            h.postDelayed(this, 5000)
        }
    }
    private fun cancelSleepWarning(): Boolean {
        if (!sleepWarned || sleepAt == 0L) return false
        sleepAt = 0; sleepWarned = false; flash("😴 Uyku zamanlayıcısı iptal edildi")
        return true
    }

    /* ---------- Küçük pencere (resim içinde resim) ---------- */

    private fun pipOk() = Build.VERSION.SDK_INT >= 26 && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    private fun enterPip() {
        if (Build.VERSION.SDK_INT < 26 || !pipOk()) return
        val v = player.videoSize
        val r = if (v.width > 0 && v.height > 0) (v.width * v.pixelWidthHeightRatio / v.height).coerceIn(0.45f, 2.3f) else 16f / 9f
        try { enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational((r * 1000).toInt(), 1000)).build()) }
        catch (_: Exception) { flash("Küçük pencere bu telefonda açılamadı") }
    }
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (!done && player.isPlaying) enterPip()
    }
    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (done) return
        if (isInPictureInPictureMode) { togglePanel(false); view.hideController(); topBar.visibility = View.GONE; setStatus(null) }
        view.useController = !isInPictureInPictureMode
        if (!isInPictureInPictureMode) {
            if (stopped) finishWithResult() // küçük pencere ✕ ile kapatıldı
            else hideBars()
        }
    }

    /* ---------- Yaşam döngüsü ---------- */

    /** Kalınan yeri ve son kanalı sayfaya bildirir. */
    private fun report(closing: Boolean, end: String = "") {
        val r = JSONObject().put("url", list[idx].url).put("kind", if (live) "live" else "vod").put("key", key)
            .put("aspect", aspect).put("sleepAt", sleepAt).put("end", end).put("closing", closing)
        if (!live) {
            r.put("pos", player.currentPosition / 1000.0)
            val dur = player.duration
            if (dur != C.TIME_UNSET && dur > 0) r.put("dur", dur / 1000.0)
        }
        MainActivity.playerResult(r.toString())
    }

    private fun finishWithResult(end: String = "") {
        if (done) return
        // Arka planda durdurulduysa süre bilgisi artık yoktur; kalınan yer o sırada zaten bildirildi
        if (!suspended || end.isNotEmpty()) report(true, end)
        done = true
        player.stop()
        finish()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (panel.visibility == View.VISIBLE) togglePanel(false) else finishWithResult() }

    override fun onStart() {
        super.onStart()
        stopped = false
        if (suspended && !done) {
            suspended = false
            reconnects = 0
            startAttempt()
        }
    }

    // Ekran kapandı veya başka uygulamaya geçildi: yayını kes (sağlayıcının bağlantı sınırını ve mobil veriyi harcamasın),
    // dönünce canlıda canlıdan, filmde kalınan yerden devam et.
    override fun onStop() {
        super.onStop()
        stopped = true
        if (done) return
        report(false)
        h.removeCallbacks(retry)
        if (!live) resumePos = player.currentPosition
        player.stop()
        suspended = true
    }

    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        if (::player.isInitialized) player.release()
        super.onDestroy()
    }
}
