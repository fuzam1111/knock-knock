// Knock Knock — macOS menü çubuğu uygulaması.
// Masaüstü seviyesinde (duvar kağıdı gibi, tıklamaları geçiren) tam ekran pencere + WKWebView.
// Web dosyaları uygulama paketinden camel://app/ şemasıyla sunulur (ES modülleri ve fetch için).
// Menü: olay paneli (1-5) · Fare etkileşimi · Korku modu · Ses · Ses düzeyi · Ön planda (ekran koruyucu) · Koyu tema · Ayarlar · Olaylar · Çıkış
import Cocoa
import WebKit
import IOKit.pwr_mgt

// MARK: - camel:// şema sunucusu
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root.standardizedFileURL }
    static let mime: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "json": "application/json", "glb": "model/gltf-binary", "gltf": "model/gltf+json",
        "wav": "audio/wav", "mp3": "audio/mpeg", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "css": "text/css", "wasm": "application/wasm"]
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist)); return
        }
        let type = SchemeHandler.mime[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                   headerFields: ["Content-Type": type, "Content-Length": "\(data.count)", "Cache-Control": "no-cache"])!
        task.didReceive(resp); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// Alt görünümleri (simge, yazı) tıklamayı yutmasın: düğme her tıklamayı kendisi alır
final class OlayDugme: NSButton {
    override func hitTest(_ p: NSPoint) -> NSView? { frame.contains(p) ? self : nil }
}

final class DeskWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

// MARK: - Uygulama
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate, NSMenuDelegate {
    let d = UserDefaults.standard
    var desk: DeskWindow!
    var web: WKWebView!
    var ayarWin: NSWindow?
    var ayarWeb: WKWebView?
    var status: NSStatusItem!
    var items: [String: NSMenuItem] = [:]
    var mouseTimer: Timer?
    var clickMonitor: Any?
    var escMonitor: Any?
    var lastMouse = NSPoint(x: -1, y: -1)
    // Web dosyaları uygulama paketinden okunur.
    var webRoot: URL { Bundle.main.resourceURL!.appendingPathComponent("web") }

    // arayüz dili: varsayılan İngilizce, menüden Türkçe seçilebilir
    var lang: String { get { d.string(forKey: "lang") ?? "en" } set { d.set(newValue, forKey: "lang") } }
    func L(_ en: String, _ tr: String) -> String { lang == "tr" ? tr : en }

    // sürüm denetimi: açılışta ve günde bir GitHub'daki son sürüme bakar; yeniyse menüde gösterir (indirme/kurma yapmaz)
    let surumAPI = URL(string: "https://api.github.com/repos/fuzam1111/knock-knock/releases/latest")!
    let surumSayfasi = URL(string: "https://github.com/fuzam1111/knock-knock/releases/latest")!
    var yeniSurum: String?
    func surumDenetle() {
        let benim = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
        URLSession.shared.dataTask(with: surumAPI) { [weak self] data, _, _ in
            guard let data = data, let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let tag = o["tag_name"] as? String else { return } // ağ yoksa sessiz
            let v = tag.hasPrefix("v") ? String(tag.dropFirst()) : tag
            guard v.compare(benim, options: .numeric) == .orderedDescending else { return }
            DispatchQueue.main.async { self?.yeniSurum = v; self?.buildMenu() }
        }.resume()
    }
    @objc func surumAc() { NSWorkspace.shared.open(surumSayfasi) }

    // kalıcı durum
    var fare: Bool { get { d.bool(forKey: "fare") } set { d.set(newValue, forKey: "fare") } }
    var korku: Bool { get { d.bool(forKey: "korku") } set { d.set(newValue, forKey: "korku") } }
    var ses: Bool { get { d.object(forKey: "ses") as? Bool ?? true } set { d.set(newValue, forKey: "ses") } }
    var vol: Double { get { d.object(forKey: "vol") as? Double ?? 0.7 } set { d.set(newValue, forKey: "vol") } }
    var onde: Bool { get { d.bool(forKey: "onde") } set { d.set(newValue, forKey: "onde") } }
    var koyu: Bool { get { d.bool(forKey: "koyu") } set { d.set(newValue, forKey: "koyu") } }
    // kontrol paneli ayarları
    func num(_ k: String, _ def: Double) -> Double { d.object(forKey: k) as? Double ?? def }
    var gecikme: Double { get { num("gecikme", 120) } set { d.set(newValue, forKey: "gecikme") } }   // boş ekranda devreye girme (sn)
    var uyku: Double { get { num("uyku", 0) } set { d.set(newValue, forKey: "uyku") } }              // etkin kalma sonrası uyku (dk, 0 = hiç)
    var tekrar: Double { get { num("tekrar", 10) } set { d.set(newValue, forKey: "tekrar"); rescheduleRepeats() } } // otomatik tekrar aralığı (sn)
    var sesSure: Double { get { num("sesSure", 20) } set { d.set(newValue, forKey: "sesSure"); js("camel.sesSure(\(newValue * 1000))") } }
    var ssOn: Bool { get { d.object(forKey: "ssOn") as? Bool ?? true } set { d.set(newValue, forKey: "ssOn") } }       // boşta kalınca tam ekran başla
    var baslat: Double { get { num("baslat", 1) } set { d.set(newValue, forKey: "baslat") } }                          // boşta kalma süresi (dk, 0 = hiç)
    var ssMouse: Bool { get { d.object(forKey: "ssMouse") as? Bool ?? true } set { d.set(newValue, forKey: "ssMouse") } }
    var ssKey: Bool { get { d.object(forKey: "ssKey") as? Bool ?? true } set { d.set(newValue, forKey: "ssKey") } }
    var ssKorku: Bool { get { d.object(forKey: "ssKorku") as? Bool ?? true } set { d.set(newValue, forKey: "ssKorku") } }
    var engelVideo: Bool { get { d.object(forKey: "engelVideo") as? Bool ?? true } set { d.set(newValue, forKey: "engelVideo") } }
    var engelTam: Bool { get { d.object(forKey: "engelTam") as? Bool ?? true } set { d.set(newValue, forKey: "engelTam") } }
    var uyanik: Bool { get { d.object(forKey: "uyanik") as? Bool ?? true } set { d.set(newValue, forKey: "uyanik") } }
    var ayar: [String: Double] { get { d.dictionary(forKey: "ayar") as? [String: Double] ?? [:] } set { d.set(newValue, forKey: "ayar") } }

    func makeWeb(frame: NSRect, query: String, handler: Bool) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(SchemeHandler(root: webRoot), forURLScheme: "camel")
        cfg.mediaTypesRequiringUserActionForPlayback = []
        if handler { cfg.userContentController.add(self, name: "camel") }
        let w = WKWebView(frame: frame, configuration: cfg)
        w.setValue(false, forKey: "drawsBackground")
        w.load(URLRequest(url: URL(string: "camel://app/index.html?\(query)")!))
        return w
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        let scr = NSScreen.screens.first!
        desk = DeskWindow(contentRect: scr.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        desk.setFrame(scr.frame, display: true)
        desk.isOpaque = true
        desk.backgroundColor = NSColor(calibratedWhite: 0.85, alpha: 1)
        desk.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        desk.hasShadow = false
        desk.isReleasedWhenClosed = false
        web = makeWeb(frame: NSRect(origin: .zero, size: scr.frame.size), query: "app=1&lang=\(lang)", handler: true)
        web.navigationDelegate = self
        web.autoresizingMask = [.width, .height]
        desk.contentView = web
        applyLevel()
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        buildMenu()
        surumDenetle()
        Timer.scheduledTimer(withTimeInterval: 86400, repeats: true) { [weak self] _ in self?.surumDenetle() }
        applyFare()
        js("camel.sessiz(true)")
        Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.sesKontrol() }
        Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.ssTick() }
    }

    // Ses yalnızca ekran koruyucu etkinken açık (elle tetiklemeler ayrıca 20 sn sesli).
    // Etkinken (isteğe bağlı) Mac ekranı uyumasın.
    var sessiz = true
    // ekran koruyucuda olay yok (yalnız sessiz el hareketi); masaüstü modunda olaylar ve ses açık
    func olayModu() { js("camel.set({sakin:\(ssAktif && !masaustu)})") }
    var awake: NSObjectProtocol?
    func sesKontrol() {
        sessiz = !masaustu   // ekran koruyucuda ses yok; yalnız "Masaüstünde hemen başlat" sesli
        js("camel.sessiz(\(sessiz))"); olayModu() // her turda gönder: sayfa yenilense de durum doğru kalır
        if (ssAktif || masaustu) && uyanik {
            if awake == nil { awake = ProcessInfo.processInfo.beginActivity(options: [.idleDisplaySleepDisabled, .userInitiated], reason: "Knock Knock etkin") }
        } else if let a = awake { ProcessInfo.processInfo.endActivity(a); awake = nil }
    }

    // Başlamayı engelleyen durumlar: video/film oynuyor (başka uygulama ekran uykusunu engelliyor) ya da başka uygulama tam ekran
    var engelCache = false, engelAt = Date.distantPast
    func engelVar() -> Bool {
        if Date().timeIntervalSince(engelAt) < 2 { return engelCache }
        engelAt = Date()
        let me = ProcessInfo.processInfo.processIdentifier
        var r = false
        if engelVideo {
            var dict: Unmanaged<CFDictionary>?
            if IOPMCopyAssertionsByProcess(&dict) == kIOReturnSuccess, let m = dict?.takeRetainedValue() as? [Int32: [[String: Any]]] {
                for (pid, list) in m where pid != me {
                    if list.contains(where: { a in
                        let t = a["AssertType"] as? String ?? a["AssertionTrueType"] as? String ?? ""
                        return t == "PreventUserIdleDisplaySleep" || t == "NoDisplaySleepAssertion"
                    }) { r = true; break }
                }
            }
        }
        if !r && engelTam, let scr = NSScreen.screens.first {
            let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
            r = list.contains { w in
                guard (w[kCGWindowLayer as String] as? Int) == 0, (w[kCGWindowOwnerPID as String] as? Int32) != me,
                      let b = w[kCGWindowBounds as String] as? [String: Double] else { return false }
                return (b["Width"] ?? 0) >= scr.frame.width - 1 && (b["Height"] ?? 0) >= scr.frame.height - 1
            }
        }
        engelCache = r; return r
    }

    // MARK: ekran koruyucu (macOS gibi: boşta kalınca başlar, fare/tuşla kapanır)
    var ssStart: Date?
    var ssBlock = false      // uyku süresi dolunca yeni giriş gelene dek tekrar başlama
    var ssKorkuAuto = false
    var ssCursorHidden = false
    func idleSec(_ t: CGEventType? = nil) -> Double {
        CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: t ?? CGEventType(rawValue: ~0)!)
    }
    func ssBaslat() {
        guard !ssAktif else { return }
        ssAktif = true; ssStart = Date()
        if ssKorku && !korku { korku = true; ssKorkuAuto = true; js("camel.set({korku:true})"); refreshChecks() }
        applyLevel(); desk.orderFrontRegardless()
        if !ssCursorHidden { NSCursor.hide(); ssCursorHidden = true }
        olayModu()
    }
    func ssStop() {
        guard ssAktif else { return }
        ssAktif = false; ssStart = nil
        if ssKorkuAuto && !masaustu { korku = false; ssKorkuAuto = false; js("camel.set({korku:false})"); refreshChecks() }
        if ssCursorHidden { NSCursor.unhide(); ssCursorHidden = false }
        applyLevel(); olayModu()
    }
    func ssTick() {
        let idle = idleSec()
        if !ssAktif {
            if idle < 2 { ssBlock = false }
            if ssOn && baslat > 0 && !ssBlock && idle >= baslat * 60 && !engelVar() { ssBaslat() }
            return
        }
        guard let t0 = ssStart else { return }
        let el = Date().timeIntervalSince(t0)
        if el > 1.5 { // başlangıçtaki küçük titremeyi yok say
            let moved = ssMouse && idleSec(.mouseMoved) < 0.6
            let key = ssKey && (idleSec(.keyDown) < 0.6 || idleSec(.leftMouseDown) < 0.6 || idleSec(.rightMouseDown) < 0.6)
            if moved || key { ssStop(); return }
        }
        if uyku > 0 && el >= uyku * 60 { ssBlock = true; ssStop() } // ekran koruyucu kapanır, Mac ekranı kendi uyku ayarına döner
    }

    @objc func screensChanged() {
        guard let scr = NSScreen.screens.first else { return }
        desk.setFrame(scr.frame, display: true)
    }

    // Masaüstü seviyesi (simgelerin altında, tıklamalar geçer) ya da ön plan (ekran koruyucu, Esc ile çık)
    var ssAktif = false
    func applyLevel() {
        if onde || ssAktif {
            desk.level = .screenSaver
            desk.ignoresMouseEvents = false
            NSApp.activate(ignoringOtherApps: true)
            desk.makeKeyAndOrderFront(nil)
            if escMonitor == nil {
                escMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
                    if e.keyCode == 53 { self?.ssStop(); self?.setOnde(false); return nil }
                    return e
                }
            }
        } else if fare || masaustu {
            // fare etkileşimi / masaüstünde hemen başlat: masaüstü seviyesinde (simgelerin altında, tıklamalar geçer)
            desk.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
            desk.ignoresMouseEvents = true
            desk.orderFrontRegardless()
            if let m = escMonitor { NSEvent.removeMonitor(m); escMonitor = nil }
        } else {
            // normal durum: pencere gizli, kullanıcı kendi masaüstünü görür
            desk.orderOut(nil)
            if let m = escMonitor { NSEvent.removeMonitor(m); escMonitor = nil }
        }
    }

    // MARK: sayfaya gönder
    func js(_ s: String, to w: WKWebView? = nil) { (w ?? web).evaluateJavaScript(s, completionHandler: nil) }
    func pushState() {
        js("camel.set({fare:\(fare),korku:\(korku),ses:\(ses),vol:\(vol),koyu:\(koyu)})")
        for (k, v) in ayar { js("camel.ayar('\(k)',\(v))") }
    }
    func webView(_ w: WKWebView, didFinish nav: WKNavigation!) {
        if w === web { pushState(); js("camel.sesSure(\(sesSure * 1000))"); js("camel.unlock()"); selfTest() }
        if let a = ayarWeb, w === a {
            js("camel.set({ses:false,koyu:\(koyu)})", to: a)
            for (k, v) in ayar { js("camel.ayar('\(k)',\(v))", to: a) }
        }
    }
    // Test: KnockKnock --test <klasör>  → olay oynatır, sahne görüntüsü + durum yazar, çıkar
    func selfTest() {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: "--test"), i + 1 < a.count else { return }
        let dir = URL(fileURLWithPath: a[i + 1])
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            self.web.evaluateJavaScript("try{camel.olay('smear');'ok'}catch(e){String(e)}") { r, _ in try? "\(r ?? "nil")".write(to: dir.appendingPathComponent("olay.txt"), atomically: true, encoding: .utf8) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 7) {
            self.web.evaluateJavaScript("JSON.stringify(camel.durum())") { r, e in
                try? "\(r ?? "nil") \(e.map { "\($0)" } ?? "")".write(to: dir.appendingPathComponent("durum.txt"), atomically: true, encoding: .utf8)
                self.web.takeSnapshot(with: nil) { img, _ in
                    if let img = img, let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t),
                       let png = b.representation(using: .png, properties: [:]) {
                        try? png.write(to: dir.appendingPathComponent("sahne.png"))
                    }
                    NSApp.terminate(nil)
                }
            }
        }
    }
    // Ayarlar penceresinden gelen kaydırıcı değerleri → kaydet + masaüstündeki sahneye aktar
    func userContentController(_ uc: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? [String: Any], m.webView !== web,
              let k = body["ayar"] as? String, let v = body["v"] as? Double else { return }
        var a = ayar; a[k] = v; ayar = a
        js("camel.ayar('\(k)',\(v))")
    }

    // MARK: fare (global): imleç konumu 60 Hz, tıklamalar global izleyiciyle
    func applyFare() {
        mouseTimer?.invalidate(); mouseTimer = nil
        if let m = clickMonitor { NSEvent.removeMonitor(m); clickMonitor = nil }
        js("camel.set({fare:\(fare)})")
        applyLevel()
        guard fare else { return }
        mouseTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { [weak self] _ in self?.sendMouse() }
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in self?.sendClick() }
    }
    func local(_ p: NSPoint) -> NSPoint? {
        let f = desk.frame
        guard f.contains(p) else { return nil }
        return NSPoint(x: p.x - f.minX, y: f.maxY - p.y)
    }
    func sendMouse() {
        let p = NSEvent.mouseLocation
        if p == lastMouse { return }
        lastMouse = p
        if let q = local(p) { js("camel.mouse(\(Int(q.x)),\(Int(q.y)))") }
    }
    func sendClick() {
        if let q = local(NSEvent.mouseLocation) { js("camel.click(\(Int(q.x)),\(Int(q.y)))") }
    }

    // MARK: menü
    func buildMenu() {
        if status == nil { status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength) }
        items = [:]; olayBtn = [:]
        if let b = status.button {
            b.image = NSImage(systemSymbolName: "hand.raised.fill", accessibilityDescription: "Knock Knock")
            b.image?.isTemplate = true
        }
        let m = NSMenu()
        if let v = yeniSurum {
            let u = NSMenuItem(title: L("New version available: \(v)", "Yeni sürüm var: \(v)"), action: #selector(surumAc), keyEquivalent: ""); u.target = self; m.addItem(u); m.addItem(.separator())
        }
        let pi = NSMenuItem(); pi.view = buildOlayPanel(); m.addItem(pi)
        m.addItem(.separator())
        func toggle(_ key: String, _ t: String, _ sel: Selector) {
            let i = NSMenuItem(title: t, action: sel, keyEquivalent: ""); i.target = self; m.addItem(i); items[key] = i
        }
        toggle("fare", L("Mouse interaction", "Fare etkileşimi"), #selector(tFare))
        toggle("korku", L("Horror mode (screensaver)", "Korku modu (ekran koruyucu)"), #selector(tKorku))
        m.addItem(.separator())
        toggle("ses", L("Sound", "Ses"), #selector(tSes))
        // ses düzeyi kaydırıcısı
        let v = NSView(frame: NSRect(x: 0, y: 0, width: 230, height: 30))
        let lbl = NSTextField(labelWithString: L("Volume", "Ses düzeyi")); lbl.font = .menuFont(ofSize: 13); lbl.frame = NSRect(x: 20, y: 6, width: 80, height: 18)
        let sl = NSSlider(value: vol, minValue: 0, maxValue: 1, target: self, action: #selector(volChanged(_:)))
        sl.isContinuous = true; sl.frame = NSRect(x: 100, y: 5, width: 115, height: 20)
        v.addSubview(lbl); v.addSubview(sl)
        let vi = NSMenuItem(); vi.view = v; m.addItem(vi)
        m.addItem(.separator())
        toggle("onde", L("Show in front (Esc to exit)", "Ön planda göster (Esc ile çık)"), #selector(tOnde))
        toggle("koyu", L("Dark theme", "Koyu tema"), #selector(tKoyu))
        let ai = NSMenuItem(title: L("Settings…", "Ayarlar…"), action: #selector(openAyar), keyEquivalent: ","); ai.target = self; m.addItem(ai)
        m.addItem(.separator())
        let ri = NSMenuItem(title: L("Reload", "Yenile (kodu yeniden yükle)"), action: #selector(yenile), keyEquivalent: "r"); ri.target = self; m.addItem(ri)
        let li = NSMenuItem(title: "Language / Dil", action: nil, keyEquivalent: ""); let lm = NSMenu()
        for (code, ad) in [("en", "English"), ("tr", "Türkçe")] {
            let i = NSMenuItem(title: ad, action: #selector(dilSec(_:)), keyEquivalent: ""); i.target = self; i.representedObject = code; i.state = lang == code ? .on : .off; lm.addItem(i)
        }
        li.submenu = lm; m.addItem(li)
        let q = NSMenuItem(title: L("Quit", "Çıkış"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"); m.addItem(q)
        m.delegate = self
        status.menu = m
        for k in tekrarOn { olayBtn[k]?.state = .on }
        if masaustu { masaBtn?.state = .on; masaBtn?.title = L("Stop on desktop  6", "Masaüstünde durdur  6") }
        refreshChecks()
    }
    @objc func dilSec(_ i: NSMenuItem) {
        guard let code = i.representedObject as? String, code != lang else { return }
        lang = code
        DispatchQueue.main.async { [self] in
            buildMenu()
            if let w = ayarWin { w.close() }
            web.load(URLRequest(url: URL(string: "camel://app/index.html?app=1&lang=\(lang)")!))
        }
    }
    func refreshChecks() {
        items["fare"]?.state = fare ? .on : .off
        items["korku"]?.state = korku ? .on : .off
        items["ses"]?.state = ses ? .on : .off
        items["onde"]?.state = onde ? .on : .off
        items["koyu"]?.state = koyu ? .on : .off
    }
    @objc func tFare() { fare.toggle(); applyFare(); refreshChecks() }
    @objc func tKorku() { korku.toggle(); js("camel.set({korku:\(korku)})"); refreshChecks() }
    @objc func tSes() { ses.toggle(); js("camel.unlock();camel.set({ses:\(ses)})"); refreshChecks() }
    @objc func volChanged(_ s: NSSlider) { vol = s.doubleValue; js("camel.unlock();camel.set({vol:\(vol)})") }
    @objc func tKoyu() { koyu.toggle(); js("camel.set({koyu:\(koyu)})"); if let a = ayarWeb { js("camel.set({koyu:\(koyu)})", to: a) }; refreshChecks() }
    func setOnde(_ v: Bool) { onde = v; applyLevel(); refreshChecks() }
    @objc func tOnde() { setOnde(!onde) }
    @objc func temizle() { js("camel.temizle()") }
    @objc func onar() { js("camel.unlock();camel.onar()") }

    // MARK: olay paneli (menünün üstü): 3 otomatik tekrarlı olay + 2 tek seferlik iş, rakam kısayollu
    var olayTanim: [(key: String, ad: String, no: String)] { [("bang", L("Punch", "Yumruk"), "1"), ("smear", L("Blood", "Kanlı el"), "2"), ("scratch", L("Claw", "Pençe"), "3")] }
    var olayBtn: [String: NSButton] = [:]
    var tekrarOn: Set<String> = []
    var tekrarTimers: [String: Timer] = [:]
    var keyMon: Any?
    func olayIcon(_ k: String) -> NSImage? {
        let cfg = NSImage.SymbolConfiguration(pointSize: 26, weight: .regular)
        switch k {
        case "bang":
            // yumruk: SF Symbol varsa o, yoksa emoji
            if let i = NSImage(systemSymbolName: "hand.fist.fill", accessibilityDescription: nil)?.withSymbolConfiguration(cfg) { return i }
            let str = NSAttributedString(string: "👊", attributes: [.font: NSFont.systemFont(ofSize: 26)])
            let img = NSImage(size: NSSize(width: 34, height: 34)); img.lockFocus(); str.draw(at: NSPoint(x: 2, y: 2)); img.unlockFocus(); return img
        case "smear":
            let c = cfg.applying(.init(paletteColors: [NSColor(calibratedRed: 0.85, green: 0.05, blue: 0.05, alpha: 1)]))
            return NSImage(systemSymbolName: "hand.raised.fill", accessibilityDescription: nil)?.withSymbolConfiguration(c)
        default:
            return NSImage(systemSymbolName: "pawprint.fill", accessibilityDescription: nil)?.withSymbolConfiguration(cfg)
        }
    }
    func buildOlayPanel() -> NSView {
        let v = NSView(frame: NSRect(x: 0, y: 0, width: 240, height: 172))
        for (i, t) in olayTanim.enumerated() {
            let b = OlayDugme(frame: NSRect(x: 10 + CGFloat(i) * 75, y: 102, width: 70, height: 62))
            b.bezelStyle = .regularSquare; b.setButtonType(.pushOnPushOff); b.title = ""
            b.target = self; b.action = #selector(olayBasildi(_:)); b.identifier = NSUserInterfaceItemIdentifier(t.key)
            // simge ve yazı kutunun içinde yatay/dikey ortalı; tüm simgeler aynı 30x30 kutuda
            let iv = NSImageView(frame: NSRect(x: 20, y: 28, width: 30, height: 30)); iv.image = olayIcon(t.key); iv.imageScaling = .scaleProportionallyUpOrDown; iv.imageAlignment = .alignCenter
            let lb = NSTextField(labelWithString: "\(t.ad)  \(t.no)"); lb.alignment = .center; lb.font = .systemFont(ofSize: 10)
            lb.frame = NSRect(x: 0, y: 8, width: 70, height: 14)
            b.addSubview(iv); b.addSubview(lb)
            v.addSubview(b); olayBtn[t.key] = b
        }
        let o = NSButton(title: L("Fix glass  4", "Camı onar  4"), target: self, action: #selector(onarBtn)); o.frame = NSRect(x: 10, y: 58, width: 108, height: 32)
        let c = NSButton(title: L("Clean screen  5", "Ekranı temizle  5"), target: self, action: #selector(temizleBtn)); c.frame = NSRect(x: 122, y: 58, width: 108, height: 32)
        for b in [o, c] { b.bezelStyle = .rounded; b.font = .systemFont(ofSize: 11); v.addSubview(b) }
        let m = NSButton(title: L("Start on desktop now  6", "Masaüstünde hemen başlat  6"), target: self, action: #selector(masaustuBtn(_:))); m.frame = NSRect(x: 10, y: 14, width: 220, height: 32)
        m.bezelStyle = .rounded; m.setButtonType(.pushOnPushOff); m.font = .systemFont(ofSize: 11); v.addSubview(m); masaBtn = m
        return v
    }
    func menuKapat() { status.menu?.cancelTracking(); DispatchQueue.main.async { [weak self] in self?.status.menu?.cancelTracking() } }
    var masaBtn: NSButton?
    var masaustu = false
    var masaKorkuAuto = false
    @objc func masaustuBtn(_ b: NSButton) { menuKapat(); setMasaustu(b.state == .on) }
    func setMasaustu(_ on: Bool) {
        masaustu = on
        masaBtn?.state = on ? .on : .off
        masaBtn?.title = on ? L("Stop on desktop  6", "Masaüstünde durdur  6") : L("Start on desktop now  6", "Masaüstünde hemen başlat  6")
        if on {
            if !korku { korku = true; masaKorkuAuto = true; refreshChecks() }
            js("camel.set({korku:true})")
        } else if masaKorkuAuto && !ssAktif { korku = false; masaKorkuAuto = false; js("camel.set({korku:false})"); refreshChecks() }
        else { masaKorkuAuto = false }
        applyLevel(); olayModu()
        if on { js("camel.unlock()") }
    }
    @objc func olayBasildi(_ b: NSButton) { menuKapat(); if let k = b.identifier?.rawValue { setTekrar(k, b.state == .on) } }
    @objc func onarBtn() { menuKapat(); onar() }
    @objc func temizleBtn() { menuKapat(); temizle() }
    func setTekrar(_ k: String, _ on: Bool) {
        olayBtn[k]?.state = on ? .on : .off
        if on { tekrarOn.insert(k); js("camel.unlock();camel.olay('\(k)')") } else { tekrarOn.remove(k) }
        rescheduleRepeats()
    }
    func rescheduleRepeats() {
        tekrarTimers.values.forEach { $0.invalidate() }; tekrarTimers = [:]
        for (n, k) in tekrarOn.sorted().enumerated() {
            // aynı anda başlamasınlar: her olay biraz kaydırılır
            tekrarTimers[k] = Timer.scheduledTimer(withTimeInterval: max(3, tekrar) + Double(n) * 1.7, repeats: true) { [weak self] _ in self?.js("camel.olay('\(k)',true)") }
        }
    }
    // menü açıkken 1-5 tuşları
    func menuWillOpen(_ menu: NSMenu) {
        keyMon = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self = self, let c = e.charactersIgnoringModifiers, e.modifierFlags.intersection([.command, .control, .option]).isEmpty else { return e }
            switch c {
            case "1", "2", "3":
                let k = self.olayTanim[Int(c)! - 1].key; self.menuKapat(); self.setTekrar(k, !self.tekrarOn.contains(k)); return nil
            case "4": self.onarBtn(); return nil
            case "5": self.temizleBtn(); return nil
            case "6": self.menuKapat(); self.setMasaustu(!self.masaustu); return nil
            default: return e
            }
        }
    }
    func menuDidClose(_ menu: NSMenu) { if let m = keyMon { NSEvent.removeMonitor(m); keyMon = nil } }

    // MARK: ekran koruyucu sekmesi (Ayarlar penceresinin içinde)
    var sliders: [String: NSSlider] = [:]
    var valLabels: [String: NSTextField] = [:]
    var birimler: [String: String] = [:]
    var defler: [String: Double] = [:]
    var baslatPop: NSPopUpButton?
    let baslatDegerler: [Double] = [0.5, 1, 2, 5, 10, 20, 30, 60, 0]
    func buildEkranKoruyucu(_ size: NSSize) -> NSView {
        let root = NSView(frame: NSRect(origin: .zero, size: size))
        var y = size.height - 24
        let X: CGFloat = 28, W: CGFloat = 500
        func baslik(_ t: String) {
            y -= 20; let l = NSTextField(labelWithString: t); l.font = .boldSystemFont(ofSize: 14); l.frame = NSRect(x: X, y: y, width: W, height: 18); root.addSubview(l)
            y -= 6; let sep = NSBox(frame: NSRect(x: X, y: y, width: W + 40, height: 1)); sep.boxType = .separator; root.addSubview(sep); y -= 8
        }
        func kutu(_ t: String, _ on: Bool, _ sel: Selector) -> NSButton {
            y -= 24; let b = NSButton(checkboxWithTitle: t, target: self, action: sel); b.state = on ? .on : .off; b.frame = NSRect(x: X, y: y, width: W, height: 20); root.addSubview(b); return b
        }
        func kaydirici(_ ad: String, _ ipucu: String, _ mn: Double, _ mx: Double, _ birim: String, _ key: String, _ def: Double) {
            y -= 22; let l = NSTextField(labelWithString: ad); l.font = .systemFont(ofSize: 12); l.frame = NSRect(x: X, y: y, width: 330, height: 16); root.addSubview(l)
            let val = NSTextField(labelWithString: ""); val.alignment = .right; val.frame = NSRect(x: X + 400, y: y, width: 140, height: 16); root.addSubview(val); valLabels[key] = val
            y -= 22; let sl = NSSlider(value: num(key, def), minValue: mn, maxValue: mx, target: self, action: #selector(kontrolDegisti(_:)))
            sl.frame = NSRect(x: X, y: y, width: W + 40, height: 20); sl.identifier = NSUserInterfaceItemIdentifier(key); sl.isContinuous = true; root.addSubview(sl); sliders[key] = sl
            y -= 15; let h = NSTextField(labelWithString: ipucu); h.font = .systemFont(ofSize: 10); h.textColor = .secondaryLabelColor; h.frame = NSRect(x: X, y: y, width: W + 40, height: 13); root.addSubview(h)
            birimler[key] = birim; defler[key] = def; kontrolGoster(key)
        }
        sliders = [:]; valLabels = [:]
        baslik(L("Screensaver", "Ekran koruyucu"))
        let ek = kutu(L("Run as screensaver (starts when idle, even with windows open)", "Ekran koruyucu olarak çalış (boşta kalınca, açık pencereler olsa da başlar)"), ssOn, #selector(ssOnDegisti(_:))); _ = ek
        y -= 30; let bl = NSTextField(labelWithString: L("Start after being idle for:", "Şu kadar boşta kalınca başlat:")); bl.font = .systemFont(ofSize: 12); bl.frame = NSRect(x: X + 18, y: y + 4, width: 200, height: 16); root.addSubview(bl)
        let pop = NSPopUpButton(frame: NSRect(x: X + 225, y: y, width: 150, height: 26), pullsDown: false)
        pop.addItems(withTitles: lang == "tr" ? ["30 saniye", "1 dakika", "2 dakika", "5 dakika", "10 dakika", "20 dakika", "30 dakika", "1 saat", "Hiçbir zaman"]
            : ["30 seconds", "1 minute", "2 minutes", "5 minutes", "10 minutes", "20 minutes", "30 minutes", "1 hour", "Never"])
        pop.selectItem(at: baslatDegerler.firstIndex(of: baslat) ?? 2); pop.target = self; pop.action = #selector(baslatDegisti(_:)); root.addSubview(pop); baslatPop = pop
        _ = kutu(L("Turn horror mode on when it starts, off when it ends", "Başlayınca korku modunu otomatik aç, bitince kapat"), ssKorku, #selector(ssKorkuDegisti(_:)))
        _ = kutu(L("Close when the mouse moves", "Fare hareket edince kapat"), ssMouse, #selector(ssMouseDegisti(_:)))
        _ = kutu(L("Close on key press or click  (Esc always closes)", "Tuşa basılınca ya da tıklanınca kapat  (Esc her zaman kapatır)"), ssKey, #selector(ssKeyDegisti(_:)))
        _ = kutu(L("Keep the Mac display awake while running", "Çalışırken Mac ekranı uykuya geçmesin"), uyanik, #selector(uyanikDegisti(_:)))
        kaydirici(L("Sleep after", "Uykuya geçme süresi"), L("The screensaver closes after this long and the display follows its own sleep setting (0 = never)", "Ekran koruyucu bu kadar çalıştıktan sonra kapanır, Mac ekranı kendi uyku ayarına döner (0 = hiç kapanma)"), 0, 240, L("min", "dk"), "uyku", 0)
        y -= 34; let pb = NSButton(title: L("Start now (preview)", "Şimdi başlat (önizleme)"), target: self, action: #selector(ssSimdi)); pb.bezelStyle = .rounded; pb.frame = NSRect(x: X, y: y, width: 190, height: 28); root.addSubview(pb)
        y -= 10
        baslik(L("Don't start when", "Şu durumlarda başlama"))
        _ = kutu(L("Don't start while a video is playing (browsers too)", "Video / film oynarken (tarayıcıda da) başlama"), engelVideo, #selector(engelVideoDegisti(_:)))
        _ = kutu(L("Don't start while another app is full screen", "Başka bir uygulama tam ekranken (film, görsel, sunum) başlama"), engelTam, #selector(engelTamDegisti(_:)))
        y -= 6
        baslik(L("Events", "Olaylar"))
        kaydirici(L("Auto repeat interval", "Otomatik tekrar aralığı"), L("The punch / blood / claw buttons repeat at this interval", "Yumruk / kanlı el / pençe düğmeleri bu aralıkla tekrarlar"), 3, 120, L("s", "sn"), "tekrar", 10)
        kaydirici(L("Sound after manual trigger", "Elle tetiklemede sesli kalma"), L("Sound stays on this long for events started by button or key", "Düğme ya da tuşla başlatılan işte ses bu kadar açık kalır"), 5, 120, L("s", "sn"), "sesSure", 20)
        y -= 34; let rs = NSButton(title: L("Defaults", "Varsayılanlar"), target: self, action: #selector(kontrolSifirla)); rs.bezelStyle = .rounded; rs.frame = NSRect(x: X, y: y, width: 120, height: 28); root.addSubview(rs)
        return root
    }
    func kontrolGoster(_ k: String) {
        let v = num(k, defler[k] ?? 0); sliders[k]?.doubleValue = v
        valLabels[k]?.stringValue = (k == "uyku" && v == 0) ? L("never", "hiç") : "\(Int(v)) \(birimler[k] ?? "")"
    }
    @objc func kontrolDegisti(_ s: NSSlider) {
        guard let k = s.identifier?.rawValue else { return }
        let v = s.doubleValue.rounded()
        switch k { case "gecikme": gecikme = v; case "uyku": uyku = v; case "tekrar": tekrar = v; default: sesSure = v }
        kontrolGoster(k)
    }
    @objc func ssOnDegisti(_ b: NSButton) { ssOn = b.state == .on }
    @objc func ssKorkuDegisti(_ b: NSButton) { ssKorku = b.state == .on }
    @objc func ssMouseDegisti(_ b: NSButton) { ssMouse = b.state == .on }
    @objc func ssKeyDegisti(_ b: NSButton) { ssKey = b.state == .on }
    @objc func engelVideoDegisti(_ b: NSButton) { engelVideo = b.state == .on }
    @objc func engelTamDegisti(_ b: NSButton) { engelTam = b.state == .on }
    @objc func uyanikDegisti(_ b: NSButton) { uyanik = b.state == .on }
    @objc func baslatDegisti(_ p: NSPopUpButton) { baslat = baslatDegerler[p.indexOfSelectedItem] }
    @objc func ssSimdi() { ssBlock = false; ayarWin?.orderOut(nil); DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.ssBaslat() } }
    @objc func kontrolSifirla() {
        gecikme = 120; uyku = 0; tekrar = 10; sesSure = 20; baslat = 1; engelVideo = true; engelTam = true; ssOn = true; ssKorku = true; ssMouse = true; ssKey = true; uyanik = true
        if let w = ayarWin, let tv = w.contentView as? NSTabView, let it = tv.tabViewItem(at: 0) as? NSTabViewItem { it.view = buildEkranKoruyucu(it.view?.frame.size ?? NSSize(width: 960, height: 620)) }
    }
    @objc func yenile() { web.reloadFromOrigin(); ayarWeb?.reloadFromOrigin() } // didFinish durumu yeniden gönderir

    @objc func openAyar() {
        if let w = ayarWin { NSApp.activate(ignoringOtherApps: true); w.makeKeyAndOrderFront(nil); return }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1000, height: 700), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        w.title = L("Knock Knock — Settings", "Knock Knock — Ayarlar")
        w.isReleasedWhenClosed = false
        w.delegate = self
        let tv = NSTabView(frame: w.contentView!.bounds)
        tv.autoresizingMask = [.width, .height]
        let inner = NSSize(width: 960, height: 640)
        let t1 = NSTabViewItem(identifier: "ss"); t1.label = L("Screensaver", "Ekran koruyucu"); t1.view = buildEkranKoruyucu(inner)
        let t2 = NSTabViewItem(identifier: "gorunum"); t2.label = L("Look and hands", "Görünüm ve eller")
        let holder = NSView(frame: NSRect(origin: .zero, size: inner)); holder.autoresizingMask = [.width, .height]
        let a = makeWeb(frame: holder.bounds, query: "ayar=1&lang=\(lang)", handler: true)
        a.navigationDelegate = self
        a.autoresizingMask = [.width, .height]
        holder.addSubview(a); t2.view = holder
        tv.addTabViewItem(t1); tv.addTabViewItem(t2)
        w.contentView = tv
        ayarWin = w; ayarWeb = a
        w.center()
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }
    func windowWillClose(_ n: Notification) {
        if (n.object as? NSWindow) === ayarWin {
            ayarWeb?.configuration.userContentController.removeScriptMessageHandler(forName: "camel")
            ayarWin = nil; ayarWeb = nil
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
