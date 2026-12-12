// Uygulamanın içindeki küçük sunucu (bilgisayardaki server.js ve TV'deki LocalServer.kt'nin iPhone karşılığı):
//  - arayüz dosyalarını sunar,
//  - /proxy ile IPTV sunucularına aracılık eder (tarayıcı engelleri — CORS — olmaz), HLS listelerini yeniden yazar.
// Yalnızca bu telefonun kendisinden (127.0.0.1) erişilebilir. MIT Lisansı.
import Foundation
import Network

final class LocalServer {
    private var listener: NWListener?
    private(set) var port: UInt16 = 0
    private let queue = DispatchQueue(label: "mimitv.server", qos: .userInitiated, attributes: .concurrent)
    private let www: URL = Bundle.main.bundleURL.appendingPathComponent("www", isDirectory: true)

    /// Sunucuyu başlatır ve hazır olana kadar (en çok birkaç saniye) bekler.
    @discardableResult
    func start(preferred: UInt16) -> UInt16 {
        for p in [preferred, preferred + 1, preferred + 2, preferred + 3] {
            if listen(on: p) { port = p; return p }
        }
        return port
    }

    func ensureRunning() {
        if let l = listener, l.state == .ready { return }
        listener?.cancel(); listener = nil
        _ = listen(on: port == 0 ? 38519 : port)
    }

    private func listen(on p: UInt16) -> Bool {
        guard let nwPort = NWEndpoint.Port(rawValue: p) else { return false }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: nwPort)
        guard let l = try? NWListener(using: params) else { return false }
        let ready = DispatchSemaphore(value: 0)
        var ok = false
        l.stateUpdateHandler = { state in
            switch state {
            case .ready: ok = true; ready.signal()
            case .failed, .cancelled: ready.signal()
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] c in self?.accept(c) }
        l.start(queue: queue)
        _ = ready.wait(timeout: .now() + 3)
        if ok { listener = l; l.stateUpdateHandler = nil } else { l.cancel() }
        return ok
    }

    // MARK: - HTTP

    struct Request {
        let method: String
        let path: String
        let query: [String: String]
        let headers: [String: String]
    }

    private func accept(_ c: NWConnection) {
        c.start(queue: queue)
        readHead(c, buffer: Data())
    }

    private func readHead(_ c: NWConnection, buffer: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, done, err in
            guard let self = self else { return }
            var buf = buffer
            if let d = data { buf.append(d) }
            if let r = buf.range(of: Data("\r\n\r\n".utf8)) {
                guard let head = String(data: buf.subdata(in: 0..<r.lowerBound), encoding: .isoLatin1), let req = Self.parse(head) else { return c.cancel() }
                self.route(req, c)
            } else if err != nil || done || buf.count > 65536 {
                c.cancel()
            } else {
                self.readHead(c, buffer: buf)
            }
        }
    }

    static func parse(_ head: String) -> Request? {
        let lines = head.components(separatedBy: "\r\n")
        let first = lines[0].split(separator: " ")
        guard first.count >= 2 else { return nil }
        var headers: [String: String] = [:]
        for l in lines.dropFirst() {
            guard let i = l.firstIndex(of: ":") else { continue }
            headers[l[..<i].trimmingCharacters(in: .whitespaces).lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
        }
        let target = String(first[1])
        let comps = URLComponents(string: "http://x" + target)
        var query: [String: String] = [:]
        for q in comps?.queryItems ?? [] { query[q.name] = q.value ?? "" }
        let path = comps?.percentEncodedPath.removingPercentEncoding ?? target
        return Request(method: String(first[0]).uppercased(), path: path, query: query, headers: headers)
    }

    static func header(_ code: Int, _ headers: [String: String]) -> Data {
        var s = "HTTP/1.1 \(code) \(code < 400 ? "OK" : "Error")\r\n"
        for (k, v) in headers { s += "\(k): \(v.replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: ""))\r\n" }
        s += "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nConnection: close\r\n\r\n"
        return Data(s.utf8)
    }

    static func send(_ c: NWConnection, _ code: Int, _ type: String, _ body: Data) {
        var out = header(code, ["Content-Type": type, "Content-Length": String(body.count), "Cache-Control": "no-store"])
        out.append(body)
        c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }

    static func json(_ c: NWConnection, _ code: Int, _ o: Any) {
        let d = (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8)
        send(c, code, "application/json; charset=utf-8", d)
    }

    static func text(_ c: NWConnection, _ code: Int, _ s: String) { send(c, code, "text/plain; charset=utf-8", Data(s.utf8)) }

    private func route(_ r: Request, _ c: NWConnection) {
        if r.method == "OPTIONS" { return c.send(content: Self.header(204, ["Access-Control-Allow-Methods": "GET, POST, OPTIONS"]), completion: .contentProcessed { _ in c.cancel() }) }
        switch r.path {
        case "/api/ping": Self.json(c, 200, ["ok": true, "proxy": true, "ffmpeg": false, "ios": true])
        case "/proxy": ProxyTask(target: r.query["url"] ?? "", ua: (r.query["ua"].flatMap { $0.isEmpty ? nil : $0 }) ?? "", range: r.headers["range"], conn: c).start()
        case "/api/probe": Self.json(c, 200, ["ok": false, "error": "iPhone'da gerekmez"])
        case "/api/tvscan": Self.json(c, 200, ["tvs": []])
        case "/api/livelog": Self.json(c, 200, [Any]())
        default:
            if r.path.hasPrefix("/api/") { return Self.json(c, 501, ["error": "Bu özellik iPhone sürümünde yok"]) }
            if r.method != "GET" && r.method != "HEAD" { return Self.text(c, 405, "İzin verilmiyor") }
            serveStatic(r.path, c)
        }
    }

    private static let mime: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "ico": "image/x-icon",
        "txt": "text/plain; charset=utf-8", "webmanifest": "application/manifest+json",
    ]

    private func serveStatic(_ path0: String, _ c: NWConnection) {
        var path = path0
        if path.hasSuffix("/") { path += "index.html" }
        if path.contains("..") || path.contains("/.") { return Self.text(c, 403, "Yasak") }
        let file = www.appendingPathComponent(String(path.dropFirst()))
        guard let data = try? Data(contentsOf: file) else { return Self.text(c, 404, "Bulunamadı") }
        Self.send(c, 200, Self.mime[file.pathExtension.lowercased()] ?? "application/octet-stream", data)
    }
}

// MARK: - Vekil sunucu (IPTV sunucusundan alıp sayfaya aktarır)

/// Her istek için ayrı bir oturum: yanıt geldikçe parça parça aktarılır (büyük rehber dosyaları bellekte birikmez).
final class ProxyTask: NSObject, URLSessionDataDelegate {
    private let target: String
    private let ua: String
    private let range: String?
    private let conn: NWConnection
    private var session: URLSession!
    private var task: URLSessionDataTask?
    private var hls = false
    private var hlsBody = Data()
    private var finalURL: URL?
    private var status = 200
    private var contentType = ""
    private var headerSent = false
    private var keepAlive: ProxyTask?

    init(target: String, ua: String, range: String?, conn: NWConnection) {
        self.target = target; self.ua = ua; self.range = range; self.conn = conn
    }

    func start() {
        guard let url = URL(string: target), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
            return LocalServer.text(conn, 400, "Yalnızca http/https desteklenir")
        }
        keepAlive = self
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 20
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = URLSession(configuration: cfg, delegate: self, delegateQueue: nil)
        var req = URLRequest(url: url)
        req.setValue(ua.isEmpty ? "Mozilla/5.0" : ua, forHTTPHeaderField: "User-Agent")
        req.setValue("*/*", forHTTPHeaderField: "Accept")
        req.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if let r = range { req.setValue(r, forHTTPHeaderField: "Range") }
        task = session.dataTask(with: req)
        // Sayfa isteği bırakırsa (kanal değişti, sayfa kapandı) indirmeyi durdur
        conn.stateUpdateHandler = { [weak self] st in
            switch st { case .failed, .cancelled: self?.task?.cancel() default: break }
        }
        task?.resume()
    }

    private func finish() {
        session?.finishTasksAndInvalidate()
        keepAlive = nil
    }

    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let h = response as? HTTPURLResponse
        status = h?.statusCode ?? 200
        finalURL = response.url
        contentType = (h?.value(forHTTPHeaderField: "Content-Type")) ?? ""
        let len = response.expectedContentLength
        hls = status < 300 && (contentType.lowercased().contains("mpegurl") || (finalURL?.path.lowercased().hasSuffix(".m3u8") ?? false)) && (len < 0 || len < 5_000_000)
        if !hls {
            var out: [String: String] = ["Cache-Control": "no-store"]
            for k in ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "Content-Disposition"] {
                if let v = h?.value(forHTTPHeaderField: k) { out[k] = v }
            }
            // URLSession sıkıştırılmış yanıtı kendisi açar; uzunluk artık doğru olmayabilir
            if let enc = h?.value(forHTTPHeaderField: "Content-Encoding"), !enc.isEmpty, enc != "identity" { out["Content-Length"] = nil }
            conn.send(content: LocalServer.header(status, out), completion: .contentProcessed { _ in })
            headerSent = true
        }
        completionHandler(.allow)
    }

    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if hls {
            hlsBody.append(data)
            if hlsBody.count > 5_000_000 { dataTask.cancel() }
            return
        }
        // Telefon belleği dolmasın: sayfa veriyi alana kadar bekle
        let sem = DispatchSemaphore(value: 0)
        conn.send(content: data, completion: .contentProcessed { _ in sem.signal() })
        _ = sem.wait(timeout: .now() + 30)
    }

    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        defer { finish() }
        if hls && error == nil {
            var body = String(data: hlsBody, encoding: .utf8) ?? String(decoding: hlsBody, as: UTF8.self)
            if body.range(of: "#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|MAP|KEY)", options: .regularExpression) != nil, let base = finalURL {
                body = Self.rewrite(body, base: base, ua: ua)
            }
            return LocalServer.send(conn, status, contentType.isEmpty ? "application/vnd.apple.mpegurl" : contentType, Data(body.utf8))
        }
        if !headerSent {
            return LocalServer.text(conn, 502, "Sunucuya ulaşılamadı: \(error?.localizedDescription ?? "")")
        }
        conn.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [conn] _ in conn.cancel() })
    }

    private static let unreserved = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")

    static func proxied(_ abs: String, _ ua: String) -> String {
        let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: unreserved) ?? s }
        return "/proxy?url=" + enc(abs) + (ua.isEmpty ? "" : "&ua=" + enc(ua))
    }

    /// HLS listesindeki tüm adresleri bu sunucu üzerinden geçecek şekilde yeniden yazar.
    static func rewrite(_ text: String, base: URL, ua: String) -> String {
        func abs(_ u: String) -> String { URL(string: u, relativeTo: base).map { proxied($0.absoluteString, ua) } ?? u }
        let uriRe = try? NSRegularExpression(pattern: "URI=\"([^\"]+)\"")
        return text.components(separatedBy: .newlines).map { line -> String in
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.isEmpty { return line }
            if t.hasPrefix("#") {
                guard let re = uriRe else { return line }
                var out = line
                for m in re.matches(in: line, range: NSRange(line.startIndex..., in: line)).reversed() {
                    if let r = Range(m.range(at: 1), in: line), let whole = Range(m.range, in: out) {
                        out.replaceSubrange(whole, with: "URI=\"\(abs(String(line[r])))\"")
                    }
                }
                return out
            }
            return abs(t)
        }.joined(separator: "\n")
    }
}
