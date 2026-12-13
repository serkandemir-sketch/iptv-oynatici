package com.marcopasa.mimitv

import android.content.res.AssetManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * Uygulamanın içindeki küçük sunucu (masaüstündeki server.js'in Android karşılığı; TV uygulamasındakinin telefon hâli):
 *  - arayüz dosyalarını sunar,
 *  - /proxy ile IPTV sunucularına aracılık eder (CORS engeli olmaz),
 *  - /api/probe, /api/subs/... (altyazı), /api/tvscan (listeleri telefondan TV'ye göndermek için TV'yi bulur).
 * Bu sunucu yalnızca telefonun kendisinden ve yalnızca MimiTV sayfasından kullanılabilir.
 *
 * Bilgisayardan liste almak için ayrı bir kapı vardır: yalnızca kullanıcı "Bilgisayardan liste al" penceresini
 * açtığında ağdan erişilebilir, her zaman PIN ister ve pencere kapanınca kapanır (telefon ortak Wi-Fi ağlarında dolaşır).
 */
class LocalServer(
    private val assets: AssetManager,
    private val appVersion: String,
    private val onImport: (String) -> Boolean,
) {
    companion object { const val PAIR_PORT = 38517 }
    var port = 0; private set
    @Volatile var pin = ""; private set
    @Volatile private var wrongPins = 0
    private val pool = Executors.newCachedThreadPool()
    private var server: ServerSocket? = null
    private var pairServer: ServerSocket? = null

    private fun serve(s: ServerSocket, pairing: Boolean) = thread(isDaemon = true, name = if (pairing) "pair-server" else "local-server") {
        while (!s.isClosed) {
            val c = try { s.accept() } catch (_: Exception) { break }
            pool.execute { handle(c, pairing) }
        }
    }

    /** Adres (port) değişirse sayfa kayıtlı listeleri bulamaz; bu yüzden verilen sırayla hep aynı kapılar denenir. */
    fun start(ports: List<Int>): Int {
        val local = InetAddress.getByName("127.0.0.1")
        for (p in ports + 0) { try { server = ServerSocket(p, 50, local); break } catch (_: Exception) {} }
        val s = server ?: throw IllegalStateException("Sunucu başlatılamadı")
        port = s.localPort
        serve(s, false)
        return port
    }

    /** Bilgisayardan liste alma kapısını açar; açılamazsa false. Her açılışta yeni PIN. */
    @Synchronized fun startPairing(): Boolean {
        stopPairing()
        val s = try { ServerSocket(PAIR_PORT, 20) } catch (_: Exception) { return false }
        pin = (1000 + java.security.SecureRandom().nextInt(9000)).toString(); wrongPins = 0
        pairServer = s
        serve(s, true)
        return true
    }
    @Synchronized fun stopPairing() { try { pairServer?.close() } catch (_: Exception) {}; pairServer = null; pin = "" }

    private fun lanAddresses(): List<String> {
        val out = ArrayList<String>()
        try {
            for (ni in NetworkInterface.getNetworkInterfaces()) {
                if (!ni.isUp || ni.isLoopback) continue
                for (a in ni.inetAddresses) if (a.address.size == 4 && a.isSiteLocalAddress) a.hostAddress?.let { out.add(it) }
            }
        } catch (_: Exception) {}
        return out
    }
    /** Telefonun ev ağındaki adresi (mobil veri adresi yerine öncelikle 192.168.x.x). */
    fun lanAddress(): String = lanAddresses().let { l -> l.firstOrNull { it.startsWith("192.168.") } ?: l.firstOrNull() ?: "" }

    /* ---------------- HTTP ---------------- */

    private class Req(val method: String, val path: String, val query: Map<String, String>, val headers: Map<String, String>, val body: ByteArray, val remote: InetAddress)

    private fun readLine(i: InputStream): String? {
        val b = ByteArrayOutputStream()
        while (true) {
            val c = i.read()
            if (c < 0) return if (b.size() == 0) null else b.toString("ISO-8859-1")
            if (c == '\n'.code) break
            if (c != '\r'.code) b.write(c)
            if (b.size() > 65536) return null
        }
        return b.toString("ISO-8859-1")
    }

    private fun parseQuery(q: String?): Map<String, String> {
        if (q.isNullOrEmpty()) return emptyMap()
        val m = LinkedHashMap<String, String>()
        for (part in q.split('&')) {
            if (part.isEmpty()) continue
            val i = part.indexOf('=')
            val k = if (i < 0) part else part.substring(0, i)
            val v = if (i < 0) "" else part.substring(i + 1)
            try { m[URLDecoder.decode(k, "UTF-8")] = URLDecoder.decode(v, "UTF-8") } catch (_: Exception) {}
        }
        return m
    }

    private fun handle(sock: Socket, pairing: Boolean) {
        sock.use { s ->
            try {
                s.soTimeout = 30000
                val inp = BufferedInputStream(s.getInputStream())
                val out = s.getOutputStream()
                val line = readLine(inp) ?: return
                val parts = line.split(' ')
                if (parts.size < 2) return
                val headers = HashMap<String, String>()
                while (true) {
                    val h = readLine(inp) ?: break
                    if (h.isEmpty()) break
                    val i = h.indexOf(':'); if (i > 0) headers[h.substring(0, i).trim().lowercase(Locale.ROOT)] = h.substring(i + 1).trim()
                }
                val len = headers["content-length"]?.toIntOrNull() ?: 0
                val body = ByteArray(minOf(len, 50_000_000))
                var read = 0
                while (read < body.size) { val n = inp.read(body, read, body.size - read); if (n < 0) break; read += n }
                val target = parts[1]
                val qi = target.indexOf('?')
                val path = URLDecoder.decode(if (qi < 0) target else target.substring(0, qi), "UTF-8")
                val req = Req(parts[0].uppercase(Locale.ROOT), path, parseQuery(if (qi < 0) null else target.substring(qi + 1)), headers, body, s.inetAddress)
                s.soTimeout = 0
                if (pairing) pairRoute(req, out) else route(req, out)
            } catch (_: Exception) {}
        }
    }

    private fun head(out: OutputStream, code: Int, headers: Map<String, String>, cors: Boolean = false) {
        val sb = StringBuilder("HTTP/1.1 $code ${if (code < 400) "OK" else "Error"}\r\n")
        for ((k, v) in headers) sb.append(k).append(": ").append(v.replace("\r", "").replace("\n", "")).append("\r\n")
        if (cors) sb.append("Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Private-Network: true\r\n")
        sb.append("Connection: close\r\n\r\n")
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
    }

    private fun send(out: OutputStream, code: Int, type: String, data: ByteArray, cors: Boolean = false) {
        head(out, code, mapOf("Content-Type" to type, "Content-Length" to data.size.toString(), "Cache-Control" to "no-store"), cors)
        out.write(data); out.flush()
    }
    private fun json(out: OutputStream, code: Int, o: Any, cors: Boolean = false) = send(out, code, "application/json; charset=utf-8", o.toString().toByteArray(Charsets.UTF_8), cors)
    private fun text(out: OutputStream, code: Int, msg: String) = send(out, code, "text/plain; charset=utf-8", msg.toByteArray(Charsets.UTF_8))

    /** Bilgisayardaki "📺 TV'ye gönder" düğmesi telefonu da bulur (TV uygulamasıyla aynı dil). */
    private fun pairRoute(r: Req, out: OutputStream) {
        if (r.method == "OPTIONS") return head(out, 204, mapOf("Access-Control-Allow-Methods" to "GET, POST, OPTIONS"), true)
        if (r.path == "/api/hello") return json(out, 200, JSONObject().put("app", "iptv-oynatici-tv").put("version", appVersion).put("open", false)
            .put("name", "Telefon: " + (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim()), true)
        if (r.path == "/api/import" && r.method == "POST") {
            val p = pin
            if (p.isEmpty() || r.query["pin"] != p) {
                if (++wrongPins >= 10) stopPairing()
                return json(out, 403, JSONObject().put("error", "PIN yanlış. Telefon ekranındaki PIN'i girin."), true)
            }
            val ok = onImport(String(r.body, Charsets.UTF_8))
            return json(out, if (ok) 200 else 400, JSONObject().put("ok", ok), true)
        }
        text(out, 403, "Yasak")
    }

    private fun route(r: Req, out: OutputStream) {
        // Telefondaki tarayıcıda açık başka bir site bu sunucuyu kullanamasın
        val own = setOf("127.0.0.1:$port", "localhost:$port")
        if (r.headers["host"] !in own || r.headers["origin"]?.let { it.removePrefix("http://") !in own } == true) return text(out, 403, "Yasak")
        when (r.path) {
            "/api/ping" -> json(out, 200, JSONObject().put("ok", true).put("proxy", true).put("ffmpeg", false).put("android", true))
            "/proxy" -> proxy(r.query["url"] ?: "", r.query["ua"].orEmpty().ifEmpty { r.headers["user-agent"].orEmpty() }, r.headers["range"], out)
            "/api/probe" -> probe(r.query["url"] ?: "", r.query["ua"].orEmpty().ifEmpty { r.headers["user-agent"].orEmpty() }, out)
            "/api/subs/search", "/api/subs/get" -> subs(r, out)
            "/api/tvscan" -> json(out, 200, JSONObject().put("tvs", tvScan()))
            "/api/livelog" -> json(out, 200, JSONArray())
            else -> static(r.path, out)
        }
    }

    /* ---------------- Ağdaki TV uygulamasını bulma ---------------- */

    private fun tvHello(ip: String): JSONObject? {
        return try {
            Socket().use { it.connect(java.net.InetSocketAddress(ip, PAIR_PORT), 700) }
            val c = URL("http://$ip:$PAIR_PORT/api/hello").openConnection() as HttpURLConnection
            c.connectTimeout = 1500; c.readTimeout = 1500
            val j = JSONObject(c.inputStream.use { readLimited(it, 4096) }.toString(Charsets.UTF_8)); c.disconnect()
            if (j.optString("app") != "iptv-oynatici-tv") null
            else JSONObject().put("ip", ip).put("port", PAIR_PORT).put("version", j.optString("version")).put("open", j.optBoolean("open")).put("name", j.optString("name"))
        } catch (_: Exception) { null }
    }

    private fun tvScan(): JSONArray {
        val mine = lanAddresses()
        val ips = mine.sortedBy { if (it.startsWith("192.168.")) 0 else 1 }.map { it.substringBeforeLast('.') }.distinct().take(2)
            .flatMap { b -> (1..254).map { "$b.$it" } }.filter { it !in mine }
        val ex = Executors.newFixedThreadPool(64)
        val res = JSONArray()
        try { ex.invokeAll(ips.map { ip -> java.util.concurrent.Callable { tvHello(ip) } }).forEach { f -> f.get()?.let { res.put(it) } } }
        catch (_: Exception) {} finally { ex.shutdownNow() }
        return res
    }

    /* ---------------- Dosyalar ---------------- */

    private val mime = mapOf(
        "html" to "text/html; charset=utf-8", "js" to "text/javascript; charset=utf-8", "css" to "text/css; charset=utf-8",
        "json" to "application/json", "svg" to "image/svg+xml", "png" to "image/png", "ico" to "image/x-icon", "txt" to "text/plain; charset=utf-8",
    )

    private fun static(path0: String, out: OutputStream) {
        var path = path0
        if (path.endsWith("/")) path += "index.html"
        if (path.contains("..") || path.contains("/.")) return text(out, 403, "Yasak")
        val data = try { assets.open("www$path").use { it.readBytes() } } catch (_: Exception) { return text(out, 404, "Bulunamadı") }
        send(out, 200, mime[path.substringAfterLast('.', "").lowercase(Locale.ROOT)] ?: "application/octet-stream", data)
    }

    /* ---------------- Vekil sunucu ---------------- */

    private fun open(url0: String, ua: String, range: String? = null, timeout: Int = 20000): HttpURLConnection {
        var url = url0
        for (hop in 0..6) {
            val c = URL(url).openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = timeout; c.readTimeout = timeout
            c.setRequestProperty("User-Agent", ua.ifEmpty { "Mozilla/5.0" })
            c.setRequestProperty("Accept", "*/*")
            c.setRequestProperty("Accept-Encoding", "identity")
            if (range != null) c.setRequestProperty("Range", range)
            val code = c.responseCode
            val loc = c.getHeaderField("Location")
            if (code in 300..399 && loc != null && hop < 6) { c.disconnect(); url = URL(URL(url), loc).toString(); continue }
            return c
        }
        throw IllegalStateException("Çok fazla yönlendirme")
    }

    private fun proxied(abs: String, ua: String) = "/proxy?url=" + URLEncoder.encode(abs, "UTF-8") + if (ua.isNotEmpty()) "&ua=" + URLEncoder.encode(ua, "UTF-8") else ""

    private fun rewritePlaylist(text: String, base: String, ua: String): String {
        fun abs(u: String) = try { proxied(URL(URL(base), u).toString(), ua) } catch (_: Exception) { u }
        val uriRe = Regex("URI=\"([^\"]+)\"")
        return text.split(Regex("\r?\n")).joinToString("\n") { line ->
            val t = line.trim()
            when {
                t.isEmpty() -> line
                t.startsWith("#") -> uriRe.replace(line) { m -> "URI=\"${abs(m.groupValues[1])}\"" }
                else -> abs(t)
            }
        }
    }

    private fun proxy(target: String, ua: String, range: String?, out: OutputStream) {
        if (!target.startsWith("http://") && !target.startsWith("https://")) return text(out, 400, "Yalnızca http/https desteklenir")
        val c = try { open(target, ua, range) } catch (e: Exception) { return text(out, 502, "Sunucuya ulaşılamadı: ${e.message}") }
        try {
            val code = c.responseCode
            val ct = c.contentType ?: ""
            val finalUrl = c.url.toString()
            val len = c.contentLengthLong
            val stream = try { c.inputStream } catch (_: Exception) { c.errorStream }
            val maybeHls = ct.contains("mpegurl", true) || c.url.path.endsWith(".m3u8", true)
            if (maybeHls && code < 300 && (len < 0 || len < 5_000_000) && stream != null) {
                var body = stream.use { readLimited(it, 5_000_000) }.toString(Charsets.UTF_8)
                if (Regex("#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|MAP|KEY)").containsMatchIn(body)) body = rewritePlaylist(body, finalUrl, ua)
                return send(out, code, ct.ifEmpty { "application/vnd.apple.mpegurl" }, body.toByteArray(Charsets.UTF_8))
            }
            val h = LinkedHashMap<String, String>()
            h["Cache-Control"] = "no-store"
            for (k in listOf("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "Content-Disposition")) c.getHeaderField(k)?.let { h[k] = it }
            head(out, code, h)
            if (stream != null) {
                val buf = ByteArray(65536)
                stream.use { s -> while (true) { val n = s.read(buf); if (n < 0) break; out.write(buf, 0, n) } }
            }
            out.flush()
        } catch (_: Exception) {
        } finally { c.disconnect() }
    }

    private fun readLimited(i: InputStream, max: Int): ByteArray {
        val b = ByteArrayOutputStream(); val buf = ByteArray(16384)
        while (b.size() < max) { val n = i.read(buf); if (n < 0) break; b.write(buf, 0, n) }
        return b.toByteArray()
    }

    private fun probe(target: String, ua: String, out: OutputStream) {
        if (!target.startsWith("http://") && !target.startsWith("https://")) return json(out, 200, JSONObject().put("ok", false).put("error", "Desteklenmeyen adres"))
        try {
            val c = open(target, ua, null, 12000)
            try {
                val code = c.responseCode; val ct = c.contentType ?: ""
                if (code >= 400) return json(out, 200, JSONObject().put("ok", false).put("status", code).put("contentType", ct))
                val buf = ByteArray(376); var n = 0
                c.readTimeout = 6000
                try { c.inputStream.use { s -> while (n < buf.size) { val r = s.read(buf, n, buf.size - n); if (r < 0) break; n += r } } } catch (_: Exception) {}
                val head = String(buf, 0, minOf(n, 64), Charsets.ISO_8859_1).trimStart('﻿', 'ï', '»', '¿').trimStart()
                val type = when {
                    head.startsWith("#EXTM3U") -> "hls"
                    n > 0 && buf[0] == 0x47.toByte() && (n < 189 || buf[188] == 0x47.toByte()) -> "ts"
                    head.startsWith("FLV") -> "flv"
                    n >= 8 && String(buf, 4, 4, Charsets.ISO_8859_1) == "ftyp" -> "mp4"
                    ct.contains("mpegurl", true) -> "hls"
                    ct.contains("mp2t", true) -> "ts"
                    ct.contains("flv", true) -> "flv"
                    else -> ""
                }
                json(out, 200, JSONObject().put("ok", true).put("type", type).put("contentType", ct).put("finalUrl", c.url.toString()))
            } finally { c.disconnect() }
        } catch (e: Exception) { json(out, 200, JSONObject().put("ok", false).put("error", e.message ?: "hata")) }
    }

    /* ---------------- Altyazı (OpenSubtitles) ---------------- */

    private val osApi = "https://api.opensubtitles.com/api/v1"

    private fun osRequest(method: String, url: String, key: String, body: JSONObject?): Pair<Int, JSONObject?> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method; c.connectTimeout = 20000; c.readTimeout = 20000
        c.setRequestProperty("Api-Key", key); c.setRequestProperty("User-Agent", "IPTVOynatici v$appVersion"); c.setRequestProperty("Accept", "application/json")
        if (body != null) { c.doOutput = true; c.setRequestProperty("Content-Type", "application/json"); c.outputStream.use { it.write(body.toString().toByteArray()) } }
        val code = c.responseCode
        val txt = try { (if (code < 400) c.inputStream else c.errorStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: "" } catch (_: Exception) { "" }
        c.disconnect()
        return code to (try { JSONObject(txt) } catch (_: Exception) { null })
    }

    private fun osError(status: Int, j: JSONObject?) = when (status) {
        401, 403 -> "OpenSubtitles API anahtarı geçersiz. Ayarlar → Altyazı bölümünden kontrol edin."
        406, 429 -> "Günlük altyazı indirme sınırına ulaşıldı. Yarın tekrar deneyin."
        else -> j?.optString("message")?.takeIf { it.isNotEmpty() } ?: "Altyazı sunucusu hata verdi (HTTP $status)."
    }

    fun toVtt(buf: ByteArray): String {
        var text = try {
            Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(buf)).toString()
        } catch (_: Exception) {
            try { String(buf, Charset.forName("windows-1254")) } catch (_: Exception) { String(buf, Charsets.ISO_8859_1) }
        }
        text = text.removePrefix("﻿").replace("\r\n", "\n").replace('\r', '\n')
        if (text.startsWith("WEBVTT")) return text
        return "WEBVTT\n\n" + Regex("(\\d{1,2}:\\d{2}:\\d{2}),(\\d{3})").replace(text, "$1.$2")
    }

    private fun subs(r: Req, out: OutputStream) {
        val key = r.headers["x-os-key"].orEmpty()
        if (key.isEmpty()) return json(out, 400, JSONObject().put("error", "Altyazı aramak için Ayarlar → Altyazı bölümüne OpenSubtitles API anahtarınızı girin."))
        try {
            if (r.path == "/api/subs/search") {
                val q = sortedMapOf(
                    "query" to (r.query["q"] ?: "").trim().lowercase(Locale("tr")),
                    "languages" to (r.query["lang"] ?: "tr"),
                )
                r.query["year"]?.takeIf { it.isNotEmpty() }?.let { q["year"] = it }
                r.query["season"]?.takeIf { it.isNotEmpty() }?.let { q["season_number"] = it }
                r.query["episode"]?.takeIf { it.isNotEmpty() }?.let { q["episode_number"] = it }
                val qs = q.entries.joinToString("&") { URLEncoder.encode(it.key, "UTF-8") + "=" + URLEncoder.encode(it.value, "UTF-8") }
                val (st, j) = osRequest("GET", "$osApi/subtitles?$qs", key, null)
                if (st != 200) return json(out, st, JSONObject().put("error", osError(st, j)))
                val res = JSONArray()
                val data = j?.optJSONArray("data") ?: JSONArray()
                for (i in 0 until data.length()) {
                    val a = data.getJSONObject(i).optJSONObject("attributes") ?: continue
                    val f = a.optJSONArray("files")?.optJSONObject(0) ?: continue
                    val fd = a.optJSONObject("feature_details")
                    res.put(JSONObject()
                        .put("id", f.optLong("file_id"))
                        .put("name", a.optString("release").ifEmpty { f.optString("file_name").ifEmpty { fd?.optString("title") ?: "Altyazı" } })
                        .put("lang", a.optString("language")).put("downloads", a.optInt("download_count"))
                        .put("title", fd?.optString("movie_name")?.ifEmpty { fd.optString("title") }).put("year", fd?.opt("year"))
                        .put("hi", a.optBoolean("hearing_impaired")))
                }
                return json(out, 200, JSONObject().put("results", res))
            }
            val (st, j) = osRequest("POST", "$osApi/download", key, JSONObject().put("file_id", (r.query["id"] ?: "0").toLong()))
            val link = j?.optString("link").orEmpty()
            if (st != 200 || link.isEmpty()) return json(out, if (st == 200) 502 else st, JSONObject().put("error", osError(st, j)))
            val c = open(link, "IPTVOynatici v$appVersion")
            val bytes = try { c.inputStream.use { it.readBytes() } } finally { c.disconnect() }
            send(out, 200, "text/vtt; charset=utf-8", toVtt(bytes).toByteArray(Charsets.UTF_8))
        } catch (e: Exception) { json(out, 502, JSONObject().put("error", "Altyazı sunucusuna ulaşılamadı: ${e.message}")) }
    }
}
