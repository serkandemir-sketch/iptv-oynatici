// "Bilgisayardan liste al": pencere açıkken ev ağına açılan, PIN'li küçük kapı (port 38517).
// Bilgisayardaki "📺 TV'ye gönder" düğmesi TV'yi ve Android telefonu bulduğu gibi iPhone'u da bulur ve
// yedeği (listeler, favoriler, ayarlar) buraya gönderir. Pencere kapanınca kapı kapanır. MIT Lisansı.
import Foundation
import Network
import UIKit

final class PairServer {
    static let port: UInt16 = 38517
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "mimitv.pair")
    private(set) var pin = ""
    private var wrong = 0
    /// Gelen yedeğin metni (JSON). Ana iş parçacığında çağrılır, başarılıysa true.
    var onImport: ((String, @escaping (Bool) -> Void) -> Void)?

    /// Kapıyı açar; ["ok", "ip", "pin"] döner.
    func start() -> [String: Any] {
        stop()
        pin = ProcessInfo.processInfo.environment["MIMI_TEST_PIN"] ?? String(format: "%04d", Int.random(in: 0...9999)) // deneme (simülatör) için sabit PIN
        wrong = 0
        let ip = Self.wifiAddress()
        guard let p = NWEndpoint.Port(rawValue: Self.port), let l = try? NWListener(using: .tcp, on: p) else {
            return ["ok": false, "ip": ip ?? "", "pin": pin]
        }
        l.newConnectionHandler = { [weak self] c in self?.accept(c) }
        l.stateUpdateHandler = { [weak self] st in if case .failed = st { self?.stop() } }
        l.start(queue: queue)
        listener = l
        return ["ok": true, "ip": ip ?? "", "pin": pin]
    }

    func stop() { listener?.cancel(); listener = nil; pin = "" }

    private func accept(_ c: NWConnection) {
        c.start(queue: queue)
        read(c, Data())
    }

    private func read(_ c: NWConnection, _ buffer: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 262144) { [weak self] data, _, done, err in
            guard let self = self else { return c.cancel() }
            var buf = buffer
            if let d = data { buf.append(d) }
            guard let r = buf.range(of: Data("\r\n\r\n".utf8)) else {
                if err != nil || done || buf.count > 65536 { c.cancel() } else { self.read(c, buf) }
                return
            }
            guard let head = String(data: buf.subdata(in: 0..<r.lowerBound), encoding: .isoLatin1), let req = LocalServer.parse(head) else { return c.cancel() }
            let need = Int(req.headers["content-length"] ?? "0") ?? 0
            if need > 20_000_000 { return LocalServer.json(c, 413, ["error": "Yedek çok büyük"]) }
            let body = buf.subdata(in: r.upperBound..<buf.count)
            if body.count < need && err == nil && !done { return self.read(c, buf) }
            self.route(req, body.prefix(need), c)
        }
    }

    private func reply(_ c: NWConnection, _ code: Int, _ o: [String: Any]) {
        let d = (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8)
        var out = LocalServer.header(code, ["Content-Type": "application/json; charset=utf-8", "Content-Length": String(d.count),
                                            "Cache-Control": "no-store", "Access-Control-Allow-Private-Network": "true"])
        out.append(d)
        c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }

    private func route(_ r: LocalServer.Request, _ body: Data, _ c: NWConnection) {
        if r.method == "OPTIONS" {
            return c.send(content: LocalServer.header(204, ["Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Private-Network": "true"]),
                          completion: .contentProcessed { _ in c.cancel() })
        }
        if r.path == "/api/hello" {
            let name = DispatchQueue.main.sync { UIDevice.current.name }
            return reply(c, 200, ["app": "iptv-oynatici-tv", "version": AppInfo.version, "open": false, "name": "iPhone: " + name])
        }
        if r.path == "/api/import" && r.method == "POST" {
            guard !pin.isEmpty, r.query["pin"] == pin else {
                wrong += 1
                if wrong >= 10 { DispatchQueue.main.async { self.stop() } }
                return reply(c, 403, ["error": "PIN yanlış. iPhone ekranındaki PIN'i girin."])
            }
            let text = String(data: body, encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                guard let f = self.onImport else { return self.reply(c, 500, ["ok": false]) }
                f(text) { ok in self.reply(c, ok ? 200 : 400, ["ok": ok]) }
            }
            return
        }
        LocalServer.text(c, 403, "Yasak")
    }

    /// Wi-Fi (en0) IPv4 adresi.
    static func wifiAddress() -> String? {
        var res: String?
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return nil }
        defer { freeifaddrs(ifaddr) }
        for p in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let i = p.pointee
            guard let a = i.ifa_addr, a.pointee.sa_family == UInt8(AF_INET) else { continue }
            let name = String(cString: i.ifa_name)
            guard name == "en0" || (res == nil && name.hasPrefix("en")) else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(a, socklen_t(a.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                res = String(cString: host)
                if name == "en0" { break }
            }
        }
        return res
    }
}
