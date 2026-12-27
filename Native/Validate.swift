// Compile & run via build.sh. Checks the packaged extension with the system
// WebKit parser without loading user profiles, opening Safari or registering it.
import Foundation
import WebKit

@main
struct Validate {
    @MainActor
    static func main() async {
        guard CommandLine.arguments.count == 2,
              let bundle = Bundle(path: CommandLine.arguments[1]) else {
            print("Expected the path of the built .appex")
            exit(2)
        }
        do {
            let ext = try await WKWebExtension(appExtensionBundle: bundle)
            let title = ext.displayName ?? "?"
            let version = ext.version ?? "?"
            let icon = ext.icon(for: CGSize(width: 128, height: 128))
            let actionIcon = ext.actionIcon(for: CGSize(width: 32, height: 32))
            print("WebKit: \(title) \(version) / MV\(Int(ext.manifestVersion)) / background: \(ext.hasBackgroundContent) / icons: \(icon != nil && actionIcon != nil)")
            for error in ext.errors { print("WebKit: \(error)") }
            guard ext.errors.isEmpty, icon != nil, actionIcon != nil else { exit(1) }
        } catch {
            print("WebKit: \(error)")
            exit(1)
        }
    }
}
