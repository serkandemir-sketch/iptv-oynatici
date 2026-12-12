// Tam ekran oynatıcı (VLC). Canlı yayında ◀ ▶ ile kanal değişir, filmde/dizide ileri-geri sarılır.
// Kapanınca kalınan yer sayfaya bildirilir. MIT Lisansı (VLC: LGPL 2.1).
import UIKit
import MobileVLCKit

final class PlayerViewController: UIViewController, VLCMediaPlayerDelegate {
    struct Item { let name: String; let url: String; let alts: [String]; let num: Int; let now: String }

    var onDone: (([String: Any]) -> Void)?

    private let kind: String
    private var list: [Item]
    private var index: Int
    private let ua: String
    private var startMs: Int
    private var altIndex = 0
    private var lastTimeAt = Date()
    private var seeking = false
    private var closing = false

    private let player = VLCMediaPlayer()
    private let videoView = UIView()
    private let controls = UIView()
    private let titleLabel = UILabel()
    private let subLabel = UILabel()
    private let msgLabel = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)
    private let playBtn = UIButton(type: .system)
    private let prevBtn = UIButton(type: .system)
    private let nextBtn = UIButton(type: .system)
    private let back10 = UIButton(type: .system)
    private let fwd30 = UIButton(type: .system)
    private let slider = UISlider()
    private let timeLabel = UILabel()
    private let durLabel = UILabel()
    private var hideTimer: Timer?
    private var watchdog: Timer?

    private var isLive: Bool { kind == "live" }

    init(config: [String: Any]) {
        kind = config["kind"] as? String ?? "live"
        ua = config["ua"] as? String ?? ""
        startMs = config["startMs"] as? Int ?? 0
        let raw = config["list"] as? [[String: Any]] ?? []
        list = raw.compactMap { d in
            guard let u = d["url"] as? String else { return nil }
            return Item(name: d["name"] as? String ?? "", url: u, alts: d["alts"] as? [String] ?? [], num: d["num"] as? Int ?? 0, now: d["now"] as? String ?? "")
        }
        index = min(max(config["index"] as? Int ?? 0, 0), max(list.count - 1, 0))
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .allButUpsideDown }

    // MARK: - Görünüm

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        videoView.backgroundColor = .black
        videoView.frame = view.bounds
        videoView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(videoView)

        spinner.color = .white
        spinner.hidesWhenStopped = true
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)

        msgLabel.textColor = .white
        msgLabel.numberOfLines = 0
        msgLabel.textAlignment = .center
        msgLabel.font = .systemFont(ofSize: 17, weight: .medium)
        msgLabel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(msgLabel)

        buildControls()
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            msgLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            msgLabel.topAnchor.constraint(equalTo: spinner.bottomAnchor, constant: 70),
            msgLabel.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, multiplier: 0.85),
        ])

        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(toggleControls)))
        // Canlı yayında sola/sağa kaydırınca kanal değişir
        if isLive {
            for dir in [UISwipeGestureRecognizer.Direction.left, .right] {
                let s = UISwipeGestureRecognizer(target: self, action: #selector(swiped(_:)))
                s.direction = dir
                view.addGestureRecognizer(s)
            }
        }

        player.delegate = self
        player.drawable = videoView
        UIApplication.shared.isIdleTimerDisabled = true
        load()
        showControls()
    }

    private func button(_ b: UIButton, _ symbol: String, _ size: CGFloat, _ action: Selector) {
        b.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .semibold)), for: .normal)
        b.tintColor = .white
        b.addTarget(self, action: action, for: .touchUpInside)
        b.translatesAutoresizingMaskIntoConstraints = false
        b.widthAnchor.constraint(greaterThanOrEqualToConstant: 54).isActive = true
        b.heightAnchor.constraint(greaterThanOrEqualToConstant: 54).isActive = true
    }

    private func buildControls() {
        controls.frame = view.bounds
        controls.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        controls.backgroundColor = UIColor.black.withAlphaComponent(0.35)
        view.addSubview(controls)

        let close = UIButton(type: .system)
        button(close, "xmark", 22, #selector(closeTapped))
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 19, weight: .bold)
        subLabel.textColor = UIColor.white.withAlphaComponent(0.8)
        subLabel.font = .systemFont(ofSize: 14)
        let titles = UIStackView(arrangedSubviews: [titleLabel, subLabel])
        titles.axis = .vertical
        let top = UIStackView(arrangedSubviews: [close, titles])
        top.spacing = 8
        top.alignment = .center
        top.translatesAutoresizingMaskIntoConstraints = false
        controls.addSubview(top)

        button(prevBtn, "backward.end.fill", 30, #selector(prevTapped))
        button(nextBtn, "forward.end.fill", 30, #selector(nextTapped))
        button(back10, "gobackward.10", 30, #selector(back10Tapped))
        button(fwd30, "goforward.30", 30, #selector(fwd30Tapped))
        button(playBtn, "pause.fill", 44, #selector(playTapped))
        let mid = UIStackView(arrangedSubviews: isLive ? [prevBtn, playBtn, nextBtn] : [back10, playBtn, fwd30])
        mid.spacing = 44
        mid.alignment = .center
        mid.translatesAutoresizingMaskIntoConstraints = false
        controls.addSubview(mid)

        let g = controls.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 8),
            top.trailingAnchor.constraint(lessThanOrEqualTo: g.trailingAnchor, constant: -16),
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 8),
            mid.centerXAnchor.constraint(equalTo: controls.centerXAnchor),
            mid.centerYAnchor.constraint(equalTo: controls.centerYAnchor),
        ])

        if !isLive {
            for l in [timeLabel, durLabel] {
                l.textColor = .white
                l.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
                l.text = "0:00"
            }
            slider.minimumTrackTintColor = Theme.accent
            slider.addTarget(self, action: #selector(sliderBegan), for: .touchDown)
            slider.addTarget(self, action: #selector(sliderEnded), for: [.touchUpInside, .touchUpOutside, .touchCancel])
            slider.addTarget(self, action: #selector(sliderMoved), for: .valueChanged)
            let bottom = UIStackView(arrangedSubviews: [timeLabel, slider, durLabel])
            bottom.spacing = 10
            bottom.alignment = .center
            bottom.translatesAutoresizingMaskIntoConstraints = false
            controls.addSubview(bottom)
            NSLayoutConstraint.activate([
                bottom.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
                bottom.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
                bottom.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -12),
            ])
        }
        updateTitles()
    }

    private func updateTitles() {
        guard list.indices.contains(index) else { return }
        let it = list[index]
        titleLabel.text = isLive && it.num > 0 ? "\(it.num)  \(it.name)" : it.name
        subLabel.text = it.now
        subLabel.isHidden = it.now.isEmpty
        prevBtn.isEnabled = list.count > 1
        nextBtn.isEnabled = list.count > 1
    }

    @objc private func toggleControls() { controls.alpha > 0.5 ? hideControls() : showControls() }

    private func showControls() {
        UIView.animate(withDuration: 0.2) { self.controls.alpha = 1 }
        hideTimer?.invalidate()
        hideTimer = Timer.scheduledTimer(withTimeInterval: 4, repeats: false) { [weak self] _ in
            guard let self = self, self.player.isPlaying, !self.seeking else { return }
            self.hideControls()
        }
    }

    private func hideControls() { UIView.animate(withDuration: 0.3) { self.controls.alpha = 0 } }

    // MARK: - Oynatma

    private func currentURLs() -> [String] {
        guard list.indices.contains(index) else { return [] }
        return [list[index].url] + list[index].alts
    }

    private func load() {
        let urls = currentURLs()
        guard altIndex < urls.count, let url = URL(string: urls[altIndex]) else { return showMessage("Bu yayın açılamadı.") }
        showMessage("")
        spinner.startAnimating()
        let m = VLCMedia(url: url)
        var opts: [String: Any] = [
            // Yaklaşık 3 sn arabellek: internet bir an yavaşlayınca görüntü takılmasın
            "network-caching": 3000,
            "live-caching": 3000,
            "http-reconnect": true,
        ]
        if !ua.isEmpty { opts["http-user-agent"] = ua }
        m.addOptions(opts)
        player.media = m
        player.play()
        lastTimeAt = Date()
        startWatchdog()
    }

    /// Yayın uzun süre ilerlemezse yeniden bağlan (canlı) ya da sıradaki adresi dene.
    private func startWatchdog() {
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            guard let self = self, !self.closing, self.player.state != .paused else { return }
            if Date().timeIntervalSince(self.lastTimeAt) > 20 {
                self.lastTimeAt = Date()
                self.failed()
            }
        }
    }

    private func failed() {
        if !isLive && player.time.intValue > 0 { startMs = Int(player.time.intValue) } // filmde kaldığı yerden yeniden aç
        let urls = currentURLs()
        if altIndex + 1 < urls.count { altIndex += 1; load(); return }
        if isLive && altIndex < 50 { altIndex = 0; showMessage("Bağlantı koptu, yeniden bağlanılıyor…"); load(); return }
        spinner.stopAnimating()
        showMessage("Bu yayın açılamadı. Bağlantıyı veya yayın adresini kontrol edin.")
        showControls()
    }

    private func showMessage(_ s: String) { msgLabel.text = s; msgLabel.isHidden = s.isEmpty }

    func mediaPlayerStateChanged(_ aNotification: Notification) {
        switch player.state {
        case .playing:
            spinner.stopAnimating(); showMessage("")
            playBtn.setImage(UIImage(systemName: "pause.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 44, weight: .semibold)), for: .normal)
        case .paused:
            playBtn.setImage(UIImage(systemName: "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 44, weight: .semibold)), for: .normal)
        case .buffering, .opening:
            if !player.isPlaying { spinner.startAnimating() }
        case .error:
            failed()
        case .ended, .stopped:
            if closing { return }
            if isLive { failed() } else if let len = player.media?.length.intValue, len > 0, player.time.intValue > len - 5000 { close() }
        default: break
        }
    }

    func mediaPlayerTimeChanged(_ aNotification: Notification) {
        lastTimeAt = Date()
        if spinner.isAnimating { spinner.stopAnimating(); showMessage("") }
        // Filmde kalınan yerden devam
        if startMs > 0 {
            let s = startMs; startMs = 0
            player.time = VLCTime(int: Int32(s))
        }
        guard !isLive, !seeking else { return }
        let len = player.media?.length.intValue ?? 0
        timeLabel.text = player.time.stringValue
        if len > 0 {
            durLabel.text = player.media?.length.stringValue
            slider.value = player.position
        }
    }

    // MARK: - Düğmeler

    @objc private func playTapped() { player.isPlaying ? player.pause() : player.play(); showControls() }

    private func change(_ d: Int) {
        guard list.count > 1 else { return }
        index = (index + d + list.count) % list.count
        altIndex = 0
        updateTitles()
        player.stop()
        load()
        showControls()
    }

    @objc private func prevTapped() { change(-1) }
    @objc private func nextTapped() { change(1) }
    @objc private func swiped(_ g: UISwipeGestureRecognizer) { change(g.direction == .left ? 1 : -1) }
    @objc private func back10Tapped() { player.jumpBackward(10); showControls() }
    @objc private func fwd30Tapped() { player.jumpForward(30); showControls() }
    @objc private func sliderBegan() { seeking = true; hideTimer?.invalidate() }
    @objc private func sliderMoved() {
        let len = player.media?.length.intValue ?? 0
        if len > 0 { timeLabel.text = VLCTime(int: Int32(Float(len) * slider.value)).stringValue }
    }
    @objc private func sliderEnded() { player.position = slider.value; seeking = false; showControls() }
    @objc private func closeTapped() { close() }

    private func close() {
        if closing { return }
        closing = true
        watchdog?.invalidate(); hideTimer?.invalidate()
        var result: [String: Any] = ["kind": isLive ? "live" : "vod"]
        if list.indices.contains(index) { result["url"] = list[index].url }
        if !isLive {
            result["pos"] = Double(player.time.intValue) / 1000
            result["dur"] = Double(player.media?.length.intValue ?? 0) / 1000
        }
        player.delegate = nil
        player.stop()
        UIApplication.shared.isIdleTimerDisabled = false
        dismiss(animated: true) { [onDone] in onDone?(result) }
    }
}
