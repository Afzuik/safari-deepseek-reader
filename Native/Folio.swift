import AppKit
import SafariServices
import SwiftUI

// CLT ships the State property wrapper but not the Xcode SwiftUIMacros plugin.
private typealias LocalState<Value> = SwiftUI.State<Value>

private let extensionID = "local.folio.Reader.Extension"

@main
struct FolioApp: App {
    var body: some Scene {
        Window("页间 · Folio", id: "welcome") {
            WelcomeView()
                .preferredColorScheme(.light)
        }
        .windowResizability(.contentSize)
        .windowStyle(.hiddenTitleBar)
    }
}

private enum Availability {
    case checking, notFound, disabled, enabled

    var label: String {
        switch self {
        case .checking: "正在检查"
        case .notFound: "未检测到扩展"
        case .disabled: "尚未启用"
        case .enabled: "已启用"
        }
    }
}

private struct WelcomeView: View {
    private let ink = Color(red: 0.17, green: 0.14, blue: 0.12)
    private let muted = Color(red: 0.40, green: 0.37, blue: 0.33)
    private let accent = Color(red: 193/255, green: 79/255, blue: 44/255)
    private let paper = Color(red: 0.993, green: 0.981, blue: 0.953)
    private let guide = URL(string: "https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension")!

    @LocalState private var availability: Availability = .checking
    @LocalState private var notice = ""
    @LocalState private var showingNotice = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Image(nsImage: NSApplication.shared.applicationIconImage)
                    .resizable().interpolation(.high)
                    .frame(width: 50, height: 50)
                    .accessibilityHidden(true)
                HStack(alignment: .firstTextBaseline, spacing: 9) {
                    Text("页间").font(.custom("Songti SC Bold", size: 24))
                    Text("Folio").font(.custom("Baskerville-Italic", size: 23)).foregroundStyle(accent)
                }
                Spacer()
                Circle()
                    .fill(availability == .enabled ? Color(red: 0.2, green: 0.46, blue: 0.31) : muted.opacity(0.62))
                    .frame(width: 7, height: 7)
                Text(availability.label).font(.system(size: 13)).foregroundStyle(muted)
                Button(action: refresh) {
                    Image(systemName: "arrow.clockwise").font(.system(size: 13))
                }
                .buttonStyle(.plain).foregroundStyle(muted).help("重新检查 Safari 扩展状态")
                .accessibilityLabel("重新检查 Safari 扩展状态")
            }

            Rectangle().fill(ink.opacity(0.16)).frame(height: 1).padding(.vertical, 22)

            if #available(macOS 15.4, *) {
                HStack(spacing: 18) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("无需启用扩展").font(.system(size: 16, weight: .semibold))
                        Text("复制 Safari 阅读器中的正文，打开独立阅读，再点\n「粘贴文章」。可使用自定义 CSS 和 DeepSeek 翻译。")
                            .foregroundStyle(muted).font(.system(size: 14)).lineSpacing(4)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer()
                    Button {
                        Task { @MainActor in
                            do { try await Standalone.shared.open() }
                            catch {
                                notice = "无法打开独立阅读：" + error.localizedDescription
                                showingNotice = true
                            }
                        }
                    } label: {
                        Label("独立阅读", systemImage: "book")
                            .font(.system(size: 14, weight: .medium))
                            .padding(.horizontal, 16).frame(height: 39)
                            .foregroundStyle(.white)
                            .background(accent, in: RoundedRectangle(cornerRadius: 10))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                Rectangle().fill(ink.opacity(0.16)).frame(height: 1).padding(.vertical, 20)
            }

            Text(availability == .enabled ? "在 Safari 中开始阅读" : "在 Safari 中启用页间")
                .font(.custom("Songti SC Bold", size: 30))
                .padding(.bottom, 23)

            VStack(alignment: .leading, spacing: 20) {
                if availability == .enabled {
                    step("01", "打开文章",
                         "点按 Safari 工具栏中的页间图标，选择「增强阅读」或「Safari 阅读器」。")
                    step("02", "调整版式",
                         "在增强阅读中点按「Aa」调整排版，或点按「</>」编辑 CSS。")
                    step("03", "按需翻译",
                         "点按「翻译」配置 DeepSeek API 密钥。翻译会把待译文本发送给 DeepSeek，可能产生费用。")
                } else {
                    step("01", "显示开发者选项",
                         "打开 Safari 设置，在「高级」中勾选「显示网页开发者功能」。")
                    step("02", "允许本地开发版",
                         "在「开发者」中勾选「允许未签名的扩展」。退出 Safari 后需重新勾选。\n此设置会影响所有扩展，请只启用你信任的扩展。")
                    step("03", "勾选「页间」",
                         "在「扩展」中启用页间。打开文章，点按 Safari 工具栏中的页间图标，\n选择「增强阅读」或「Safari 阅读器」。")
                }
            }
            .frame(minHeight: 220, alignment: .topLeading)

            Rectangle().fill(ink.opacity(0.16)).frame(height: 1).padding(.vertical, 21)

            HStack(spacing: 15) {
                Button(action: settings) {
                    Label("打开 Safari 扩展设置", systemImage: "safari")
                        .font(.system(size: 14, weight: .medium))
                        .padding(.horizontal, 16).frame(height: 39)
                        .foregroundStyle(.white)
                        .background(accent, in: RoundedRectangle(cornerRadius: 10))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.defaultAction)
                Button(action: example) {
                    Label("试读示例", systemImage: "book")
                        .font(.system(size: 14, weight: .medium))
                        .padding(.horizontal, 15).frame(height: 39)
                        .background(ink.opacity(0.055), in: RoundedRectangle(cornerRadius: 10))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain).help("在 Safari 中打开离线示例，无需先启用扩展")
                Spacer()
                Button { NSWorkspace.shared.open(guide) } label: {
                    HStack(spacing: 4) {
                        Text("Apple 安装说明")
                        Image(systemName: "arrow.up.right").font(.system(size: 10, weight: .semibold))
                    }
                }
                .buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(muted)
            }
        }
        .foregroundStyle(ink)
        .frame(width: 536)
        .padding(.horizontal, 40).padding(.top, 36).padding(.bottom, 33)
        .background(paper.ignoresSafeArea())
        .onAppear(perform: refresh)
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            refresh()
        }
        .alert("页间", isPresented: $showingNotice) {
            Button("好", role: .cancel) { }
        } message: {
            Text(notice)
        }
    }

    private func step(_ number: String, _ title: String, _ detail: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 16) {
            Text(number)
                .font(.custom("Baskerville-Italic", size: 23))
                .foregroundStyle(accent)
                .frame(width: 30, alignment: .leading)
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.system(size: 15, weight: .semibold))
                Text(detail)
                    .foregroundStyle(muted).font(.system(size: 14)).lineSpacing(4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionID) { state, _ in
            guard let state else {
                availability = .notFound
                return
            }
            availability = state.isEnabled ? .enabled : .disabled
        }
    }

    private func settings() {
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionID) { error in
            guard error != nil else { return }
            DispatchQueue.main.async {
                notice = "请打开 Safari，按 ⌘, 进入设置。若「扩展」中没有页间，请先完成「高级」和「开发者」中的两步设置。"
                showingNotice = true
            }
        }
    }

    private func example() {
        guard let safari = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Safari"),
              let plugins = Bundle.main.builtInPlugInsURL,
              let plugin = Bundle(url: plugins.appendingPathComponent("FolioExtension.appex")),
              let page = plugin.url(forResource: "reader", withExtension: "html") else {
            notice = "没有找到 Safari 或离线示例，请检查应用是否完整。"
            showingNotice = true
            return
        }
        NSWorkspace.shared.open([page], withApplicationAt: safari, configuration: .init()) { _, error in
            if let error {
                DispatchQueue.main.async {
                    notice = "无法打开示例：\(error.localizedDescription)"
                    showingNotice = true
                }
            }
        }
    }
}
