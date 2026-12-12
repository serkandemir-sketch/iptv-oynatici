// MimiTV iPhone uygulaması — giriş noktası. MIT Lisansı.
import UIKit
import AVFoundation

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    let server = LocalServer()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Sessiz düğmesi açıkken de ses gelsin; radyo ekran kilitliyken çalmaya devam etsin
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)

        let port = server.start(preferred: 38519)
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.backgroundColor = Theme.background
        w.rootViewController = WebViewController(port: port)
        w.makeKeyAndVisible()
        window = w
        return true
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // iOS arka planda bekleyen sunucuyu kapatmış olabilir
        server.ensureRunning()
    }
}

enum Theme {
    static let background = UIColor(red: 0x0f / 255, green: 0x11 / 255, blue: 0x15 / 255, alpha: 1)
    static let accent = UIColor(red: 0x3b / 255, green: 0x82 / 255, blue: 0xf6 / 255, alpha: 1)
}

enum AppInfo {
    static var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0" }

    /// Ücretsiz Apple hesabıyla kurulan uygulamalar 7 gün sonra açılmaz; imza dosyasındaki son tarih.
    static var expires: Date? {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let text = String(data: data, encoding: .isoLatin1),
              let a = text.range(of: "<?xml"), let b = text.range(of: "</plist>"), a.lowerBound < b.upperBound,
              let xml = String(text[a.lowerBound..<b.upperBound]).data(using: .isoLatin1),
              let plist = try? PropertyListSerialization.propertyList(from: xml, format: nil) as? [String: Any]
        else { return nil }
        return plist["ExpirationDate"] as? Date
    }
}
