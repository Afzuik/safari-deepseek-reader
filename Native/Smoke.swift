// Offline integration test for macOS 15.4+; not compiled into Folio.app.
// xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macosx15.4" Native/Smoke.swift -o /tmp/folio-smoke
// /tmp/folio-smoke ../Folio.app     # or: /tmp/folio-smoke Extension
//
// Real WebKit extension, scripting, tabs and storage APIs. Window, source
// article, Reader-mode host callback and DeepSeek responses are simulated.
// This does not start Safari or use its data, accounts or extensions.
import AppKit
import WebKit

@MainActor private final class Tab: NSObject, WKWebExtensionTab {
    unowned let parent: Browser
    let view: WKWebView
    var reader = false
    init(_ parent: Browser, config: WKWebViewConfiguration) {
        self.parent = parent
        self.view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1280, height: 900), configuration: config)
    }
    func window(for context: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { parent }
    func webView(for context: WKWebExtensionContext) -> WKWebView? { view }
    func indexInWindow(for context: WKWebExtensionContext) -> Int { parent.pages.firstIndex(of: self)! }
    func isSelected(for context: WKWebExtensionContext) -> Bool { self === parent.pages.last }
    func title(for context: WKWebExtensionContext) -> String? { view.title }
    func url(for context: WKWebExtensionContext) -> URL? { view.url }
    func isReaderModeAvailable(for context: WKWebExtensionContext) -> Bool { true }
    func isReaderModeActive(for context: WKWebExtensionContext) -> Bool { reader }
    func setReaderModeActive(_ active: Bool, for context: WKWebExtensionContext,
                              completionHandler: @escaping @MainActor @Sendable (Error?) -> Void) {
        reader = active
        completionHandler(nil)
    }
}

@MainActor private final class Browser: NSObject, WKWebExtensionControllerDelegate, WKWebExtensionWindow {
    var pages: [Tab] = []
    func tabs(for context: WKWebExtensionContext) -> [any WKWebExtensionTab] { pages }
    func activeTab(for context: WKWebExtensionContext) -> (any WKWebExtensionTab)? { pages.last }
    func webExtensionController(_ c: WKWebExtensionController, openWindowsFor ctx: WKWebExtensionContext) -> [any WKWebExtensionWindow] { [self] }
    func webExtensionController(_ c: WKWebExtensionController, focusedWindowFor ctx: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { self }
    func webExtensionController(_ c: WKWebExtensionController, openNewTabUsing spec: WKWebExtension.TabConfiguration,
        for ctx: WKWebExtensionContext, completionHandler: @escaping @MainActor @Sendable ((any WKWebExtensionTab)?, Error?) -> Void) {
        guard let url = spec.url, url.scheme == ctx.baseURL.scheme, url.host == ctx.baseURL.host,
              url.path == "/reader.html", let cfg = ctx.webViewConfiguration else {
            completionHandler(nil, URLError(.unsupportedURL))
            return
        }
        let previous = pages.last
        let next = Tab(self, config: cfg)
        pages.append(next)
        c.didOpenTab(next)
        c.didActivateTab(next, previousActiveTab: previous)
        next.view.load(URLRequest(url: url))
        completionHandler(next, nil)
    }
}

private let fixture = """
<!doctype html><html lang="en"><head><title>Field notes</title></head>
<body><nav>Navigation bar</nav><article>
<h1>Field notes</h1><p>Observation is the first step. The morning air was cool and the sky was clear. Each week we returned to the same site to record changes.</p>
<h2>Methods</h2><p>At sunrise we recorded three independent samples at five fixed stations and compared the readings across all locations before noon.</p>
<aside class="warning" style="border-left: 4px solid orange; background: #ffedce"><strong>Important:</strong> Keep the sample dates in local time.</aside>
<pre><code>print("sample")</code></pre>
<table><tr><th>Station</th><th>Reading</th></tr><tr><td>North</td><td>37</td></tr></table>
<p>Before leaving, we photographed each site again. That allowed us to verify the distance from the water in the final comparison.</p>
</article><footer>Copyright</footer></body></html>
"""

@main @MainActor
private struct Smoke {
    struct Problem: Error, CustomStringConvertible { let description: String }

    static func check(_ passed: Bool, _ test: String) throws {
        guard passed else { throw Problem(description: test) }
        print("PASS:", test)
    }

    static func waitFor(_ view: WKWebView, _ condition: String, _ test: String) async throws {
        for _ in 0..<80 {
            if (try? await view.evaluateJavaScript("Boolean(" + condition + ")") as? Bool) == true {
                try check(true, test)
                return
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        let message = try? await view.evaluateJavaScript("document.body?.innerText.slice(0,300)")
        throw Problem(description: test + " timed out; " + String(describing: message))
    }

    static func main() async {
        NSApplication.shared.setActivationPolicy(.prohibited)
        guard CommandLine.arguments.count == 2 else { print("Usage: folio-smoke Folio.app|Extension"); exit(2) }
        let path = URL(fileURLWithPath: CommandLine.arguments[1]).absoluteURL
        do {
            let ext: WKWebExtension
            if path.pathExtension == "app" {
                guard let plugins = Bundle(url: path)?.builtInPlugInsURL,
                      let bundle = Bundle(url: plugins.appendingPathComponent("FolioExtension.appex")) else {
                    throw Problem(description: "Missing FolioExtension.appex")
                }
                ext = try await WKWebExtension(appExtensionBundle: bundle)
            } else {
                ext = try await WKWebExtension(resourceBaseURL: path)
            }
            let config = WKWebExtensionController.Configuration.nonPersistent()
            config.defaultWebsiteDataStore = .nonPersistent()
            let controller = WKWebExtensionController(configuration: config)
            let context = WKWebExtensionContext(for: ext)
            context.grantedPermissions = Dictionary(uniqueKeysWithValues: ext.requestedPermissions.map { ($0, Date.distantFuture) })
            let browser = Browser()
            controller.delegate = browser
            let articleCfg = WKWebViewConfiguration()
            articleCfg.websiteDataStore = config.defaultWebsiteDataStore
            articleCfg.webExtensionController = controller
            let article = Tab(browser, config: articleCfg)
            browser.pages = [article]
            article.view.loadHTMLString(fixture, baseURL: URL(string: "https://article.test/essay?private=query#part")!)
            try await waitFor(article.view, "document.readyState === 'complete' && document.title === 'Field notes'", "Local HTML fixture")
            try controller.load(context)
            context.userGesturePerformed(in: article)
            guard let wc = context.webViewConfiguration else { throw Problem(description: "Unavailable WebKit context") }
            let popup = WKWebView(frame: CGRect(x: 0, y: 0, width: 350, height: 340), configuration: wc)
            popup.load(URLRequest(url: context.baseURL.appendingPathComponent("popup.html")))
            try await waitFor(popup, "document.querySelector('#title')?.textContent === 'Field notes'", "Popup activeTab query")
            for value in [true, false] {
                _ = try await popup.callAsyncJavaScript("await document.getElementById('native').onclick()", contentWorld: .page)
                try check(article.reader == value, "tabs.toggleReaderMode → host callback (simulated): " + String(value))
            }
            context.userGesturePerformed(in: article)
            _ = try await popup.callAsyncJavaScript("await document.getElementById('open').onclick()", contentWorld: .page)
            try check(browser.pages.count == 2, "scripting.executeScript → tabs.create")
            let reader = browser.pages[1].view
            let root = "document.querySelector('#paper')?.shadowRoot?.querySelector('article')"
            try await waitFor(reader, root + "?.textContent.includes('Observation is the first step')", "storage.session → article")
            try await waitFor(reader, """
                (a => !a.textContent.includes('Navigation bar') && !a.textContent.includes('Copyright') &&
                      a.querySelector('pre code')?.textContent.includes('sample') &&
                      a.querySelector('table td')?.textContent === 'North' &&
                      a.querySelector('aside.folio-note')?.style.borderLeftWidth === '4px')(\(root))
                """, "Navigation removed; code, table, styled note retained")
            _ = try await reader.evaluateJavaScript("""
                document.querySelector('[data-pop="editor"]').click();
                document.getElementById('css').value = 'article h2 { letter-spacing: 7px !important; }';
                document.getElementById('css').dispatchEvent(new Event('input', {bubbles:true}));
                document.getElementById('saveCss').click()
                """)
            try await waitFor(reader, "getComputedStyle(\(root).querySelector('h2')).letterSpacing === '7px'", "Applied custom CSS")
            // Install a local fetch double before using any translation UI. The
            // response deliberately contains test text rather than a real translation.
            _ = try await reader.evaluateJavaScript("""
                Object.defineProperty(window, 'fetch', {value: async (url, opts) => {
                  if (url !== 'https://api.deepseek.com/chat/completions' ||
                      opts.headers.Authorization !== 'Bearer sk-test-offline') throw new Error('Unexpected request');
                  const {items} = JSON.parse(JSON.parse(opts.body).messages[1].content);
                  if (items.some(row => row.text.includes('print("sample")'))) throw new Error('Code leaked');
                  const content = JSON.stringify({items:items.map(({id,text}) => ({id,text:'[mock] '+text}))});
                  return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
                }});
                document.getElementById('translateBtn').click();
                document.getElementById('secret').value = 'sk-test-offline';
                document.getElementById('secret').dispatchEvent(new Event('input', {bubbles:true}));
                document.getElementById('start').click()
                """)
            try await waitFor(reader, root + "?.querySelector('.folio-translation')?.textContent.includes('[mock]')", "DeepSeek UI with offline fetch double")
            let export = try await reader.evaluateJavaScript("FolioMarkdown.exportArticle().markdown") as? String
            try check(export?.contains("](https://article.test/essay)") == true &&
                      export?.contains("private=query") == false && export?.contains("#part") == false &&
                      export?.contains("sk-test-offline") == false && export?.contains("North") == true,
                      "Markdown export includes the article and omits private URL parameters and settings")
            try check(context.errors.isEmpty && ext.errors.isEmpty, "No WebKit extension errors")
            try controller.unload(context)
        } catch {
            print("FAIL:", error)
            exit(1)
        }
        exit(0)
    }
}
