import Foundation

// All extension logic lives in Safari. This entry point intentionally exposes
// no native API, filesystem access, API keys, or shell commands to JavaScript.
@objc(SafariWebExtensionHandler)
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: [], completionHandler: nil)
    }
}
