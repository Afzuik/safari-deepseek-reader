// macOS 15.4+. Build separately, never included in the app:
// xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macosx15.4" Native/Standalone{,Smoke}.swift -o /tmp/folio-test
// /tmp/folio-test ../Folio.app
// Uses an ephemeral WebKit extension context and synthetic clipboard data.
// No Safari profile, system pasteboard, network requests or printer jobs.
import AppKit
import WebKit

@MainActor
private final class PasteTarget: NSResponder {
    var called = false
    override var acceptsFirstResponder: Bool { true }
    @objc func paste(_ sender: Any?) { called = true }
}

@main @MainActor
private struct StandaloneSmoke {
    static func check(_ ok: Bool, _ label: String) {
        print(ok ? "PASS:" : "FAIL:", label)
        if !ok { exit(1) }
    }

    static func main() async {
        NSApplication.shared.setActivationPolicy(.prohibited)
        guard CommandLine.arguments.count == 2,
              let bundle = Bundle(url: URL(fileURLWithPath: CommandLine.arguments[1]).absoluteURL)
        else { print("Usage: folio-test Folio.app"); exit(2) }
        do {
            try await run(bundle)
        } catch {
            print("FAIL:", error)
            exit(1)
        }
    }

    static func run(_ bundle: Bundle) async throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: path, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: path) }
        guard let rules = WKContentRuleListStore(url: path) else { throw CocoaError(.fileWriteUnknown) }
        let view = try await Standalone.shared.makeView(in: bundle, persistent: false, ruleStore: rules)
        let window = NSWindow(contentRect: view.bounds, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = view
        window.makeFirstResponder(view)
        for _ in 0..<80 {
            if (try? await view.evaluateJavaScript("!!document.querySelector('#paper')?.shadowRoot?.querySelector('article')") as? Bool) == true { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        check(view.url?.scheme == "webkit-extension" && view.url?.query == "standalone", "Packaged standalone page")
        let limited = try await view.callAsyncJavaScript("""
            const p = await browser.permissions.getAll();
            return p.permissions.join() === 'storage' && p.origins.join() === 'https://api.deepseek.com/*';
            """, contentWorld: .page)
        check(limited as? Bool == true, "Storage and DeepSeek origin only")
        let focus = try await view.evaluateJavaScript("""
            document.getElementById('directPaste').click();
            document.activeElement.id === 'pBody' && !document.getElementById('directPaste').hidden
            """)
        check(focus as? Bool == true && window.firstResponder?.responds(to: #selector(NSText.paste(_:))) == true, "WebKit paste target")
        // Dispatch only to this fake responder; never send a real paste action.
        let target = PasteTarget()
        guard window.makeFirstResponder(target), window.firstResponder === target,
              let key = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
                  timestamp: 0, windowNumber: window.windowNumber, context: nil,
                  characters: "v", charactersIgnoringModifiers: "v", isARepeat: false, keyCode: 9)
        else { throw CocoaError(.featureUnsupported) }
        check(view.performKeyEquivalent(with: key) && target.called, "Command-V routed to test responder")
        window.makeFirstResponder(view)
        let rich = try await view.evaluateJavaScript("""
            (() => {
              const data = new DataTransfer();
              data.setData('text/plain','First paragraph, orange. Second paragraph.');
              data.setData('text/html',"<h1>Title</h1><p>First paragraph, <strong>orange</strong>. Second paragraph.</p><table><tr><td>37</td></tr></table><img src='https://article.test/remote.jpg' alt='Restricted'>");
              const event = new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
              document.getElementById('pBody').dispatchEvent(event);
              document.getElementById('accept').click();
              const article = document.getElementById('paper').shadowRoot.querySelector('article');
              return event.defaultPrevented && article.querySelector('strong')?.textContent === 'orange' &&
                     article.querySelector('td')?.textContent === '37' && !article.querySelector('img');
            })()
            """)
        check(rich as? Bool == true, "Synthetic rich paste; table and emphasis retained; remote image removed")
        let operation = view.printOperation(with: .shared)
        operation.view?.frame = view.bounds
        check(operation.view?.bounds.isEmpty == false, "Print view prepared (not printed)")
        _ = try await view.evaluateJavaScript("""
            Object.defineProperty(window, 'fetch', {value: async (url, opts) => {
              if (url !== 'https://api.deepseek.com/chat/completions' ||
                  opts.headers.Authorization !== 'Bearer sk-test-offline') throw new Error('Unexpected request');
              const {items} = JSON.parse(JSON.parse(opts.body).messages[1].content);
              const content = JSON.stringify({items:items.map(({id,text}) => ({id,text:'[mock] '+text}))});
              return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
            }});
            document.getElementById('translateBtn').click();
            document.getElementById('secret').value = 'sk-test-offline';
            document.getElementById('secret').dispatchEvent(new Event('input', {bubbles:true}));
            document.getElementById('start').click()
            """)
        let translated = "!!document.getElementById('paper').shadowRoot.querySelector('.folio-translation')?.textContent.includes('[mock]')"
        for _ in 0..<40 {
            if try await view.evaluateJavaScript(translated) as? Bool == true { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        check(try await view.evaluateJavaScript(translated) as? Bool == true, "Mock translation displayed")
        let isolated = try await view.evaluateJavaScript("""
            !!document.querySelector('#more > button#exportMarkdown:enabled') &&
            !window.webkit?.messageHandlers?.readerCommand
            """)
        check(isolated as? Bool == true, "Export available; native command bridge hidden from page scripts")
        // Exercise the packaged serializer and file writer without opening a save panel.
        guard let reader = view as? ReaderView else { throw CocoaError(.featureUnsupported) }
        let document = try await reader.markdownDocument()
        let output = path.appendingPathComponent("article.md")
        try document.write(to: output)
        let saved = try String(contentsOf: output, encoding: .utf8)
        check(document.filename.hasSuffix(".md") && saved == document.markdown &&
              saved.contains("orange") && saved.contains("37") && !saved.contains("sk-test-offline") &&
              !saved.contains("remote.jpg"), "Saved UTF-8 Markdown contains article only")
        let secret = try await view.callAsyncJavaScript("""
            const saved = await browser.storage.local.get(null);
            return !JSON.stringify(saved).includes('sk-test-offline');
            """, contentWorld: .page)
        check(secret as? Bool == true, "Test key absent from persistent preferences")
        _ = try await view.evaluateJavaScript("location.assign('popup.html')")
        try await Task.sleep(nanoseconds: 250_000_000)
        check(view.url?.path == "/reader.html", "Navigation to a different packaged page denied")
    }
}
