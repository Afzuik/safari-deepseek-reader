import AppKit
import UniformTypeIdentifiers
import WebKit

private func isReaderPage(_ url: URL?, _ page: URL) -> Bool {
    url?.absoluteString.split(separator: "#", maxSplits: 1).first.map(String.init) == page.absoluteString
}

// A single private WebKit surface. It has no controller delegate, browser tabs,
// background scripts, native messaging or connection to Safari's profile.
@available(macOS 15.4, *)
@MainActor
final class Standalone: NSObject, NSWindowDelegate, WKNavigationDelegate {
    static let shared = Standalone()
    private var window: NSWindow?
    private var opening = false
    private var controller: WKWebExtensionController?
    private var context: WKWebExtensionContext?
    private var page: URL?

    func open() async throws {
        if let window {
            window.makeKeyAndOrderFront(nil)
            return
        }
        guard !opening else { return }
        opening = true
        defer { opening = false }
        let view = try await makeView(in: Bundle.main, persistent: true)
        let frame = NSRect(x: 0, y: 0, width: 1240, height: 820)
        let window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .resizable, .miniaturizable],
                              backing: .buffered, defer: false)
        self.window = window
        window.title = "页间 · 独立阅读"
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 460, height: 440)
        window.contentView = view
        window.delegate = self
        window.center()
        if let screen = window.screen {
            window.setFrame(window.frame.intersection(screen.visibleFrame), display: false)
        }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(view)
    }

    // The same setup also runs in the offline acceptance test with an
    // ephemeral extension store. The app persists layout/CSS only through
    // storage.local. storage.session ends when this context is unloaded.
    func makeView(in host: Bundle, persistent: Bool, ruleStore: WKContentRuleListStore? = nil) async throws -> WKWebView {
        guard let path = host.builtInPlugInsURL?.appendingPathComponent("FolioExtension.appex"),
              let plugin = Bundle(url: path) else { throw CocoaError(.fileNoSuchFile) }
        let ext = try await WKWebExtension(appExtensionBundle: plugin)
        guard !ext.hasBackgroundContent, !ext.hasInjectedContent, ext.errors.isEmpty,
              let deepSeek = ext.requestedPermissionMatchPatterns.first(where: { $0.string == "https://api.deepseek.com/*" })
        else { throw CocoaError(.fileReadCorruptFile) }

        let config: WKWebExtensionController.Configuration = persistent ? .default() : .nonPersistent()
        config.defaultWebsiteDataStore = .nonPersistent()
        let controller = WKWebExtensionController(configuration: config)
        let context = WKWebExtensionContext(for: ext)
        context.uniqueIdentifier = "local.folio.Reader.Standalone"
        context.grantedPermissions = [.storage: .distantFuture]
        context.grantedPermissionMatchPatterns = [deepSeek: .distantFuture]
        try controller.load(context)
        guard let wc = context.webViewConfiguration,
              let url = URL(string: "reader.html?standalone", relativeTo: context.baseURL)?.absoluteURL
        else { throw CocoaError(.fileReadCorruptFile) }

        // Defense in depth alongside the page CSP: never fetch a remote image,
        // font, script or stylesheet pasted into this standalone document.
        guard let store = ruleStore ?? WKContentRuleListStore.default() else { throw CocoaError(.fileWriteUnknown) }
        let rules = #"""
        [{"trigger":{"url-filter":"^https?://","resource-type":["image","font","style-sheet","script","media","svg-document"]},"action":{"type":"block"}}]
        """#
        let list = try await store.compileContentRuleList(forIdentifier: "FolioStandaloneResources",
                                                          encodedContentRuleList: rules)
        guard let list else { throw CocoaError(.fileReadCorruptFile) }
        wc.userContentController.add(list)
        let commands = WKContentWorld.world(name: "local.folio.Reader.Commands")
        wc.userContentController.add(ReaderCommands(page: url), contentWorld: commands, name: "readerCommand")
        wc.userContentController.addUserScript(WKUserScript(source: """
            document.addEventListener('click', e => {
              if (!e.isTrusted) return;
              const id = e.target.closest?.('#more > button:enabled')?.id;
              if (id === 'print' || id === 'exportMarkdown') {
                window.webkit.messageHandlers.readerCommand.postMessage(id);
              }
            }, true);
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: commands))
        let view = ReaderView(frame: NSRect(x: 0, y: 0, width: 1240, height: 820), configuration: wc)
        view.navigationDelegate = self
        self.controller = controller
        self.context = context
        self.page = url
        view.load(URLRequest(url: url))
        return view
    }

    func windowWillClose(_ notification: Notification) {
        (window?.contentView as? WKWebView)?.stopLoading()
        window?.contentView = nil
        window = nil
        if let context { try? controller?.unload(context) }
        context = nil
        controller = nil
        page = nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let page else { decisionHandler(.cancel); return }
        if isReaderPage(url, page), action.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.sourceFrame.isMainFrame, action.navigationType == .linkActivated,
           let scheme = url.scheme?.lowercased(), ["https", "http"].contains(scheme), url.host != nil {
            NSWorkspace.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, let window else { return }
        NSAlert(error: error).beginSheetModal(for: window)
    }
}

// Only the isolated click listener can request a native sheet. Page scripts
// supply document content, never a save destination.
@MainActor
private final class ReaderCommands: NSObject, WKScriptMessageHandler {
    let page: URL
    init(page: URL) { self.page = page }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let view = message.webView as? ReaderView,
              isReaderPage(view.url, page) else { return }
        switch message.body as? String {
        case "print": view.printArticle()
        case "exportMarkdown": Task { await view.saveMarkdown() }
        default: break
        }
    }
}

struct MarkdownDocument {
    let filename: String
    let markdown: String

    func write(to url: URL) throws {
        try markdown.write(to: url, atomically: true, encoding: .utf8)
    }
}

@MainActor
final class ReaderView: WKWebView {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command {
            switch event.charactersIgnoringModifiers {
            case "v":
                // Use WebKit's regular paste path only on a user shortcut.
                // The app never inspects NSPasteboard or requests clipboard access.
                let paste = #selector(NSText.paste(_:))
                if let target = window?.firstResponder, target.responds(to: paste) {
                    return target.tryToPerform(paste, with: self)
                }
            case "p":
                printArticle()
                return true
            default: break
            }
        }
        return super.performKeyEquivalent(with: event)
    }

    func printArticle() {
        guard let window, window.attachedSheet == nil else { return }
        let op = printOperation(with: .shared)
        op.view?.frame = bounds
        op.showsPrintPanel = true
        op.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
    }

    func markdownDocument() async throws -> MarkdownDocument {
        let result = try await callAsyncJavaScript("return window.FolioMarkdown.exportArticle()", contentWorld: .page)
        guard let fields = result as? [String: String],
              let filename = fields["filename"], filename.hasSuffix(".md"),
              !filename.contains("/"), !filename.contains(":"),
              let markdown = fields["markdown"], !markdown.isEmpty
        else { throw CocoaError(.fileReadCorruptFile) }
        return MarkdownDocument(filename: filename, markdown: markdown)
    }

    func saveMarkdown() async {
        guard let window, window.attachedSheet == nil else { return }
        do {
            let document = try await markdownDocument()
            guard self.window === window, window.attachedSheet == nil else { return }
            let panel = NSSavePanel()
            panel.title = "导出 Markdown"
            panel.nameFieldStringValue = document.filename
            if let type = UTType(filenameExtension: "md") { panel.allowedContentTypes = [type] }
            guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else { return }
            try document.write(to: url)
        } catch {
            guard self.window === window else { return }
            let alert = NSAlert()
            alert.messageText = "无法导出 Markdown"
            alert.informativeText = error.localizedDescription
            _ = await alert.beginSheetModal(for: window)
        }
    }
}
