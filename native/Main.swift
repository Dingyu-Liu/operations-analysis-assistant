import AppKit
import WebKit
import Security
import UniformTypeIdentifiers

struct AppFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class DesktopBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    weak var window: NSWindow?
    private let files = FileManager.default
    private var memoryKeys: [String: String] = [:]
    private var tasks: [String: URLSessionDataTask] = [:]
    private let redirectDelegate = NoRedirect()
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 180
        configuration.timeoutIntervalForResource = 600
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        return URLSession(configuration: configuration, delegate: redirectDelegate, delegateQueue: nil)
    }()
    private var folder: URL {
        files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("运营分析助手", isDirectory: true)
    }
    private var stateURL: URL { folder.appendingPathComponent("state.json") }
    private let keyService = "com.local.opsinsight.apikey"

    private func ensureFolder() throws {
        try files.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }
    private func readState() throws -> [String: Any] {
        if !files.fileExists(atPath: stateURL.path) { return ["version": 1, "products": [], "profiles": [], "reports": []] }
        let data = try Data(contentsOf: stateURL)
        guard let value = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw AppFailure("本地数据格式异常。请从备份恢复，原文件不会被覆盖。") }
        return value
    }
    private func key(_ id: String) -> String? {
        if let value = memoryKeys[id] { return value }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService, kSecAttrAccount as String: id, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var value: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &value) == errSecSuccess, let data = value as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    private func saveKey(_ id: String, value: String, remember: Bool) throws {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService, kSecAttrAccount as String: id]
        if !remember {
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw AppFailure("无法清除旧的钥匙串记录。") }
            memoryKeys[id] = value
            return
        }
        let data = Data(value.utf8)
        var status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var create = query
            create[kSecValueData as String] = data
            create[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(create as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw AppFailure("API Key 未能保存到钥匙串（\(status)）。请允许本软件访问自己的钥匙串条目后重试。") }
        memoryKeys.removeValue(forKey: id)
    }
    private func reply(_ id: String, result: Any? = nil, error: String? = nil) {
        var object: [String: Any] = ["id": id]
        if let error = error { object["error"] = error } else { object["result"] = result ?? NSNull() }
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.fragmentsAllowed]), let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { [weak self] in self?.webView?.evaluateJavaScript("window.DesktopBridge.receive(\(json));", completionHandler: nil) }
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let body = message.body as? [String: Any], let id = body["id"] as? String, let action = body["action"] as? String else { return }
        let payload = body["payload"] as? [String: Any] ?? [:]
        do {
            switch action {
            case "load":
                var state = try readState()
                state["profiles"] = (state["profiles"] as? [[String: Any]] ?? []).map { item in
                    var profile = item
                    profile.removeValue(forKey: "apiKey")
                    profile["hasKey"] = key(item["id"] as? String ?? "") != nil
                    return profile
                }
                reply(id, result: state)
            case "save":
                guard var state = payload["state"] as? [String: Any], state["version"] as? Int == 1,
                      state["products"] is [[String: Any]], state["profiles"] is [[String: Any]] else { throw AppFailure("保存的数据格式无效。") }
                state["profiles"] = (state["profiles"] as? [[String: Any]] ?? []).map { profile in
                    var clean = profile; clean.removeValue(forKey: "apiKey"); clean.removeValue(forKey: "hasKey"); return clean
                }
                let data = try JSONSerialization.data(withJSONObject: state, options: [.prettyPrinted, .sortedKeys])
                guard data.count <= 50_000_000 else { throw AppFailure("数据过大，请先导出备份并清理过长的报告。") }
                try ensureFolder()
                if files.fileExists(atPath: stateURL.path) {
                    let old = try Data(contentsOf: stateURL)
                    try old.write(to: folder.appendingPathComponent("state.previous.json"), options: .atomic)
                    try files.setAttributes([.posixPermissions: 0o600], ofItemAtPath: folder.appendingPathComponent("state.previous.json").path)
                }
                try data.write(to: stateURL, options: .atomic)
                try files.setAttributes([.posixPermissions: 0o600], ofItemAtPath: stateURL.path)
                reply(id, result: true)
            case "saveKey":
                guard let profileId = payload["profileId"] as? String, !profileId.isEmpty, profileId.count < 100,
                      let apiKey = payload["apiKey"] as? String, !apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, apiKey.count < 8000 else { throw AppFailure("请输入有效的 API Key。") }
                try saveKey(profileId, value: apiKey.trimmingCharacters(in: .whitespacesAndNewlines), remember: payload["remember"] as? Bool ?? true)
                reply(id, result: true)
            case "deleteKey":
                let profileId = payload["profileId"] as? String ?? ""
                let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService, kSecAttrAccount as String: profileId]
                let status = SecItemDelete(query as CFDictionary)
                guard status == errSecSuccess || status == errSecItemNotFound else { throw AppFailure("无法清除钥匙串记录。") }
                memoryKeys.removeValue(forKey: profileId)
                reply(id, result: true)
            case "request": try request(id, payload: payload)
            case "cancel":
                if let target = payload["requestId"] as? String { tasks[target]?.cancel(); tasks.removeValue(forKey: target) }
                reply(id, result: true)
            case "export": try exportFile(id, payload: payload)
            case "import": importFile(id)
            case "revealData":
                try ensureFolder(); NSWorkspace.shared.open(folder); reply(id, result: true)
            default: throw AppFailure("不支持的操作。")
            }
        } catch { reply(id, error: error.localizedDescription) }
    }
    private func request(_ id: String, payload: [String: Any]) throws {
        guard let config = payload["config"] as? [String: Any], let base = config["baseURL"] as? String,
              var components = URLComponents(string: base), let host = components.host, !host.isEmpty,
              components.user == nil, components.password == nil, components.query == nil, components.fragment == nil,
              components.scheme == "https" || (components.scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(host)) else {
            throw AppFailure("请输入完整的 HTTPS API 地址。本机 localhost 服务也可使用 HTTP。")
        }
        let endpoint = payload["endpoint"] as? String ?? ""
        guard ["models", "chat/completions", "responses"].contains(endpoint) else { throw AppFailure("不支持的 API 路径。") }
        components.path = components.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        components.path = "/" + [components.path, endpoint].filter { !$0.isEmpty }.joined(separator: "/")
        guard let url = components.url else { throw AppFailure("API 地址无效。") }
        let profileId = config["id"] as? String ?? ""
        let entered = (payload["apiKey"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        var credential = entered
        if credential.isEmpty {
            let state = try readState()
            let saved = (state["profiles"] as? [[String: Any]] ?? []).first { ($0["id"] as? String) == profileId }
            guard (saved?["baseURL"] as? String) == base else { throw AppFailure("API 地址已改变，请重新输入这个地址对应的 API Key。") }
            credential = key(profileId) ?? ""
        }
        guard !credential.isEmpty else { throw AppFailure("请先填写 API Key。") }
        guard !credential.contains("\n"), !credential.contains("\r") else { throw AppFailure("API Key 不能包含换行符。") }
        var request = URLRequest(url: url)
        request.timeoutInterval = min(600, max(15, (config["timeout"] as? Double ?? 180)))
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if endpoint != "models" {
            guard let body = payload["body"] as? [String: Any] else { throw AppFailure("请求内容无效。") }
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let secret = credential
        let task = session.dataTask(with: request) { [weak self] data, response, error in
            guard let self = self else { return }
            DispatchQueue.main.async { self.tasks.removeValue(forKey: id) }
            if let error = error as NSError? {
                let text = error.code == NSURLErrorCancelled ? "操作已取消。" : error.code == NSURLErrorTimedOut ? "请求超时。可在设置中增加超时时间，或降低思考强度。" : "网络请求失败：\(error.localizedDescription)"
                self.reply(id, error: text.replacingOccurrences(of: secret, with: "[已隐藏]")); return
            }
            guard let http = response as? HTTPURLResponse, let data = data else { self.reply(id, error: "API 未返回有效响应。"); return }
            guard data.count <= 20_000_000 else { self.reply(id, error: "API 响应过大。"); return }
            let object = try? JSONSerialization.jsonObject(with: data)
            if !(200...299).contains(http.statusCode) {
                let json = object as? [String: Any]
                let detail = (json?["error"] as? [String: Any])?["message"] as? String ?? (json?["message"] as? String) ?? "请检查接口地址、模型权限和密钥。"
                self.reply(id, error: "API 返回 HTTP \(http.statusCode)：\(String(detail.prefix(900)).replacingOccurrences(of: secret, with: "[已隐藏]"))"); return
            }
            guard let object = object else { self.reply(id, error: "接口返回的不是 JSON，请检查是否填写了 API 地址，而不是网站地址。"); return }
            self.reply(id, result: object)
        }
        tasks[id] = task
        task.resume()
    }
    private func exportFile(_ id: String, payload: [String: Any]) throws {
        guard let content = payload["content"] as? String, content.utf8.count <= 50_000_000 else { throw AppFailure("导出内容无效。") }
        let name = payload["name"] as? String ?? "运营数据备份.json"
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.allowedContentTypes = name.hasSuffix(".csv") ? [.commaSeparatedText] : name.hasSuffix(".md") ? [.plainText] : [.json]
        panel.beginSheetModal(for: window!) { result in
            guard result == .OK, let url = panel.url else { self.reply(id, result: false); return }
            do { try Data(content.utf8).write(to: url, options: .atomic); self.reply(id, result: true) } catch { self.reply(id, error: "导出失败：\(error.localizedDescription)") }
        }
    }
    private func importFile(_ id: String) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window!) { result in
            guard result == .OK, let url = panel.url else { self.reply(id, result: NSNull()); return }
            do {
                let data = try Data(contentsOf: url)
                guard data.count <= 50_000_000, let text = String(data: data, encoding: .utf8) else { throw AppFailure("备份文件过大或编码无效。") }
                self.reply(id, result: text)
            } catch { self.reply(id, error: "读取失败：\(error.localizedDescription)") }
        }
    }
}

final class Application: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    let bridge = DesktopBridge()
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let applicationItem = NSMenuItem()
        menu.addItem(applicationItem)
        let applicationMenu = NSMenu()
        applicationMenu.addItem(withTitle: "关于运营分析助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        applicationMenu.addItem(.separator())
        applicationMenu.addItem(withTitle: "退出运营分析助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        applicationItem.submenu = applicationMenu
        let edit = NSMenuItem(); menu.addItem(edit); edit.submenu = NSMenu(title: "编辑")
        for (title, action, key) in [("撤销", "undo:", "z"), ("重做", "redo:", "Z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.submenu?.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        NSApp.mainMenu = menu
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(bridge, name: "desktop")
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "运营分析助手"
        window.minSize = NSSize(width: 980, height: 680)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("OperationsMainWindow")
        bridge.webView = webView
        bridge.window = window
        let resourceRoot = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        webView.loadFileURL(resourceRoot.appendingPathComponent("index.html"), allowingReadAccessTo: resourceRoot)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, url.isFileURL else { decisionHandler(.cancel); return }
        let root = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL.path + "/"
        decisionHandler(url.standardizedFileURL.path.hasPrefix(root) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert(); alert.messageText = message; alert.addButton(withTitle: "确定")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert(); alert.messageText = message; alert.addButton(withTitle: "确定"); alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertFirstButtonReturn) }
    }
}

let application = NSApplication.shared
let delegate = Application()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
