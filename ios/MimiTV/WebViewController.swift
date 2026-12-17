// Arayüzü (bilgisayar ve TV sürümüyle aynı sayfalar) gösteren pencere ve sayfa ile uygulama arasındaki köprü. MIT Lisansı.
import UIKit
import WebKit

/// WKUserContentController betik işleyicisini güçlü tuttuğu için araya zayıf bağlantı konur.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}

final class WebViewController: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private let port: UInt16
    private var web: WKWebView!
    private let pair = PairServer()

    init(port: UInt16) { self.port = port; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError() }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.background

        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "MimiTV-iOS/\(AppInfo.version)"
        let ucc = WKUserContentController()
        ucc.add(WeakHandler(self), name: "mimi")
        var info: [String: Any] = ["version": AppInfo.version]
        if let e = AppInfo.expires { info["expires"] = ISO8601DateFormatter().string(from: e) }
        if let t = ProcessInfo.processInfo.environment["MIMI_TEST_LIST"] ?? UserDefaults.standard.string(forKey: "mimiTestList") { info["testList"] = t }
        if ProcessInfo.processInfo.environment["MIMI_TEST_PAIR"] != nil { info["testPair"] = true }
        let json = (try? JSONSerialization.data(withJSONObject: info)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        ucc.addUserScript(WKUserScript(source: "window.MimiIOS = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        cfg.userContentController = ucc

        web = WKWebView(frame: .zero, configuration: cfg)
        web.isOpaque = false
        web.backgroundColor = Theme.background
        web.scrollView.backgroundColor = Theme.background
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        web.uiDelegate = self
        web.navigationDelegate = self
        if #available(iOS 16.4, *) { web.isInspectable = true }
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // Çentik ve alttaki çizgi (ana ekran göstergesi) içerik üstüne binmesin
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: g.topAnchor),
            web.bottomAnchor.constraint(equalTo: g.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: g.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: g.trailingAnchor),
        ])
        load()
    }

    private func load() {
        if let u = URL(string: "http://127.0.0.1:\(port)/") { web.load(URLRequest(url: u)) }
    }

    // MARK: Sayfadan gelen istekler
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "play":
            guard let data = body["data"] as? [String: Any] else { return }
            let p = PlayerViewController(config: data)
            p.onDone = { [weak self] result in
                guard let self = self,
                      let d = try? JSONSerialization.data(withJSONObject: result),
                      let s = String(data: d, encoding: .utf8) else { return }
                self.web.evaluateJavaScript("window.App && App.ios && App.ios.done(\(s))", completionHandler: nil)
            }
            p.modalPresentationStyle = .fullScreen
            present(p, animated: true)
        case "pairStart":
            pair.onImport = { [weak self] text, done in
                guard let self = self else { return done(false) }
                // Yedeği önce burada denetle, sonra sayfaya ver (tüm iOS sürümlerinde çalışan yol)
                guard let d = text.data(using: .utf8),
                      let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], o["app"] as? String == "iptv-player",
                      let lit = try? JSONSerialization.data(withJSONObject: [text]),
                      let arr = String(data: lit, encoding: .utf8) else { return done(false) }
                self.web.evaluateJavaScript("window.App && App.ios && App.ios.importBackup(\(arr)[0]), true") { _, err in done(err == nil) }
            }
            let info = pair.start()
            if let d = try? JSONSerialization.data(withJSONObject: info), let s = String(data: d, encoding: .utf8) {
                web.evaluateJavaScript("window.App && App.ios && App.ios.pairInfo(\(s))", completionHandler: nil)
            }
        case "pairStop":
            pair.stop()
        case "open":
            if let s = body["url"] as? String, let u = URL(string: s) { UIApplication.shared.open(u) }
        default: break
        }
    }

    // MARK: Yeni pencere ve dış bağlantılar (ör. YouTube, sürüm sayfası) iPhone'da açılır
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, ["http", "https"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { return decisionHandler(.allow) }
        let local = u.host == "127.0.0.1" || u.scheme == "about" || u.scheme == "blob" || u.scheme == "data"
        if !local && action.targetFrame?.isMainFrame != false {
            if ["http", "https", "tel", "mailto"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    // Sayfa çökerse (bellek yetersizliği) yeniden yükle
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // Sunucu henüz hazır değilse kısa süre sonra tekrar dene
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.load() }
    }
}
