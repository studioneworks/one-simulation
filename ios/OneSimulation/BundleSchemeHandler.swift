import Foundation
import UniformTypeIdentifiers
import WebKit

/// 앱 번들의 `web/` 폴더(Vite 빌드 결과)를 `onesim://app/` 주소로 내준다.
/// file:// 로 열면 ES 모듈이 막히기 때문에 자체 스킴을 쓴다.
/// `onesim://app/__native/ndi/...` 는 파일이 아니라 NDI 수신(NDIBridge)으로 이어진다. 프레임처럼 큰 이진 데이터를
/// 웹뷰 메시지(JSON)로 넘기면 느려서, 웹 쪽이 fetch 로 가져가게 했다(`src/nativeVideo.js`).
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    /// 웹뷰가 이미 취소한 요청(여기에 응답하면 앱이 죽는다). 메인 스레드에서만 만진다.
    private var stopped = Set<ObjectIdentifier>()
    private let work = DispatchQueue(label: "onesim.native", qos: .userInitiated, attributes: .concurrent)

    static let scheme = "onesim"
    static let start = URL(string: "onesim://app/index.html")!

    private let root: URL = Bundle.main.resourceURL!
        .appendingPathComponent("web", isDirectory: true)
        .standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        var path = url.path
        if path.hasPrefix("/__native/") {
            native(task, url: url, path: String(path.dropFirst("/__native/".count)))
            return
        }
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL

        // web/ 밖의 경로는 내주지 않는다
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            respond(task, url: url, status: 404, type: "text/plain", data: Data("Not found".utf8))
            return
        }
        respond(task, url: url, status: 200, type: Self.mimeType(for: file), data: data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { stopped.insert(ObjectIdentifier(task)) }

    // MARK: NDI

    private func native(_ task: WKURLSchemeTask, url: URL, path: String) {
        let q = Dictionary(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.map { ($0.name, $0.value ?? "") } ?? [],
                           uniquingKeysWith: { a, _ in a })
        let int = { (k: String) in Int(q[k] ?? "") ?? 0 }
        let json = { (v: Any) in (try? JSONSerialization.data(withJSONObject: v)) ?? Data("null".utf8) }
        switch path {
        case "ndi/frame":   // 가볍다(잠금 하나): 메인 스레드에서 바로 답한다
            if let data = OSNDI.frame(Int32(int("id")), since: UInt32(clamping: int("since"))) {
                respond(task, url: url, status: 200, type: "application/octet-stream", data: data)
            } else {
                respond(task, url: url, status: 410, type: "text/plain", data: Data("closed".utf8))
            }
        case "ndi/sources":   // 검색은 몇 초 걸릴 수 있어 작업 큐에서
            later(task, url: url) { (200, "application/json", json(OSNDI.sources())) }
        case "ndi/connect":
            let name = q["name"] ?? ""
            later(task, url: url) {
                var err: NSString?
                let id = OSNDI.connect(name, error: &err)
                return id > 0 ? (200, "application/json", json(["id": id])) : (500, "text/plain", Data(((err as String?) ?? "연결 실패").utf8))
            }
        case "ndi/quality":
            OSNDI.setMaxWidth(Int32(clamping: int("w")), height: Int32(clamping: int("h")))
            respond(task, url: url, status: 200, type: "application/json", data: json(true))
        case "ndi/disconnect":
            OSNDI.disconnect(Int32(int("id")))
            respond(task, url: url, status: 200, type: "application/json", data: json(true))
        case "ndi/reset":
            OSNDI.reset()
            respond(task, url: url, status: 200, type: "application/json", data: json(true))
        default:
            respond(task, url: url, status: 404, type: "text/plain", data: Data("Not found".utf8))
        }
    }

    private func later(_ task: WKURLSchemeTask, url: URL, _ job: @escaping () -> (Int, String, Data)) {
        work.async {
            let (status, type, data) = job()
            DispatchQueue.main.async { self.respond(task, url: url, status: status, type: type, data: data) }
        }
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, type: String, data: Data) {
        if stopped.remove(ObjectIdentifier(task)) != nil { return }
        let headers = [
            "Content-Type": type,
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private static func mimeType(for file: URL) -> String {
        switch file.pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "wasm": return "application/wasm"
        default: return UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}
