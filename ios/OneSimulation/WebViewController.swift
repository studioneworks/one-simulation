import UIKit
import WebKit

/// 웹앱을 띄우고, 브라우저가 못 하는 일(파일 저장·인쇄·파일 앱에서 열기·카메라 권한)을 네이티브로 이어 준다.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let inbox: FileInbox
    private var webView: WKWebView!
    private var pageReady = false
    private var waitingFiles: [URL] = []

    /// 웹 쪽 `src/ui/dom.js` 가 찾는 다리. 페이지 스크립트보다 먼저 들어간다.
    /// `ndi`: NDI SDK 를 넣어 빌드했는지(웹 쪽 `src/nativeVideo.js` 가 보고 NDI 메뉴를 띄운다)
    private static let bootScript = """
    window.OneSimNative = {
      platform: 'ios',
      ndi: \(OSNDI.available ? "true" : "false"),
      saveFile(name, base64) { window.webkit.messageHandlers.onesim.postMessage({ cmd: 'save', name, data: base64 }); },
    };
    window.print = () => window.webkit.messageHandlers.onesim.postMessage({ cmd: 'print' });
    """

    init(inbox: FileInbox) {
        self.inbox = inbox
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: BundleSchemeHandler.scheme)
        config.allowsInlineMediaPlayback = true                    // 입력 영상이 전체 화면으로 튀어나오지 않게
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "onesim")
        config.userContentController.addUserScript(
            WKUserScript(source: Self.bootScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0x11 / 255, green: 0x13 / 255, blue: 0x17 / 255, alpha: 1)
        web.scrollView.backgroundColor = web.backgroundColor
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }   // 맥 Safari의 개발자 메뉴로 들여다볼 수 있다
        #endif
        webView = web
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.load(URLRequest(url: BundleSchemeHandler.start))
        inbox.handler = { [weak self] url in self?.openProjectFile(url) }
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    // MARK: 파일 앱 → 앱

    private func openProjectFile(_ url: URL) {
        guard pageReady else {
            waitingFiles.append(url)
            return
        }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let text = try? String(contentsOf: url, encoding: .utf8) else {
            alert("파일을 읽을 수 없습니다.")
            return
        }
        webView.callAsyncJavaScript(
            "return window.__onesimOpenText ? await window.__onesimOpenText(text) : false",
            arguments: ["text": text], in: nil, in: .page
        ) { [weak self] result in
            if case .success(let value) = result, (value as? Bool) == true { return }
            self?.alert("One Simulation 프로젝트 파일이 아니거나 읽을 수 없습니다.")
        }
    }

    // MARK: 웹 → 네이티브

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let cmd = body["cmd"] as? String else { return }
        switch cmd {
        case "save":
            guard let name = body["name"] as? String,
                  let base64 = body["data"] as? String,
                  let data = Data(base64Encoded: base64) else { return }
            exportFile(named: name, data: data)
        case "print":
            printPage()
        default:
            break
        }
    }

    /// 임시 폴더에 쓴 뒤 "파일에 저장" 화면을 띄운다(iCloud Drive·내 iPad·USB 저장 장치 등 선택).
    private func exportFile(named name: String, data: Data) {
        let safe = (name as NSString).lastPathComponent
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("export", isDirectory: true)
        let file = dir.appendingPathComponent(safe.isEmpty ? "export.onesim" : safe)
        do {
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
        } catch {
            alert("파일을 저장하지 못했습니다.")
            return
        }
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        present(picker, animated: true)
    }

    private func printPage() {
        let info = UIPrintInfo.printInfo()
        info.jobName = "One Simulation"
        info.outputType = .general
        let printer = UIPrintInteractionController.shared
        printer.printInfo = info
        printer.printFormatter = webView.viewPrintFormatter()
        printer.present(animated: true)
    }

    private func alert(_ text: String) {
        let box = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        box.addAction(UIAlertAction(title: "확인", style: .default))
        present(box, animated: true)
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        let files = waitingFiles
        waitingFiles.removeAll()
        files.forEach(openProjectFile)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else {
            decisionHandler(.cancel)
            return
        }
        switch scheme {
        case BundleSchemeHandler.scheme, "about", "blob", "data":
            decisionHandler(.allow)
        case "http", "https", "mailto":
            UIApplication.shared.open(url)     // 바깥 링크는 Safari 등으로
            decisionHandler(.cancel)
        default:
            decisionHandler(.cancel)
        }
    }

    /// WebGL이 메모리를 많이 써서 웹 프로세스가 죽으면 빈 화면 대신 다시 불러온다(프로젝트는 자동 저장돼 있다).
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pageReady = false
        OSNDI.reset()
        webView.load(URLRequest(url: BundleSchemeHandler.start))
    }

    // MARK: WKUIDelegate

    /// 카메라 입력: iPadOS의 권한 창(Info.plist 문구)만 뜨고, 웹뷰가 한 번 더 묻지 않게 한다.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.protocol == BundleSchemeHandler.scheme ? .grant : .deny)
    }

    /// target=_blank 링크는 새 창을 만들지 않고 바깥으로 보낸다.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            UIApplication.shared.open(url)
        }
        return nil
    }
}
