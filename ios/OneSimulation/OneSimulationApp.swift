import SwiftUI
import UIKit

/// 파일 앱·AirDrop에서 넘어온 .onesim 파일을 웹뷰가 준비될 때까지 잡아 둔다.
final class FileInbox: ObservableObject {
    private var pending: [URL] = []
    var handler: ((URL) -> Void)? { didSet { flush() } }

    func receive(_ url: URL) {
        pending.append(url)
        flush()
    }

    private func flush() {
        guard let handler else { return }
        let urls = pending
        pending.removeAll()
        urls.forEach(handler)
    }
}

struct WebContainer: UIViewControllerRepresentable {
    let inbox: FileInbox

    func makeUIViewController(context: Context) -> WebViewController { WebViewController(inbox: inbox) }
    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}

@main
struct OneSimulationApp: App {
    @StateObject private var inbox = FileInbox()

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 0x11 / 255, green: 0x13 / 255, blue: 0x17 / 255).ignoresSafeArea()
                WebContainer(inbox: inbox)
            }
            .statusBarHidden(true)
            .preferredColorScheme(.dark)
            .onOpenURL { inbox.receive($0) }
            // 현장에서 켜 두고 보는 도구라 화면이 저절로 꺼지지 않게 한다
            .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        }
    }
}
