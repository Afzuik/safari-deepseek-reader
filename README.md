# 页间 · Folio

**Safari 和 macOS 上的双语阅读器。** 从网页提取文章，保留图注、代码、公式与脚注。在原文、逐段对照和译文之间切换，目录和 Markdown 导出跟随当前语言视图。阅读、排版和导出不需要 API Key。

[快速体验](#快速体验) · [Safari 扩展](#在-safari-中使用) · [导出 Markdown](#导出-markdown) · [翻译与隐私](#翻译与隐私) · [开发与验证](#开发与验证)

![页间 1.2 双语阅读界面，展示双语目录和段落间距设置](Tests/reader-preview.png)

*截图使用随附的中英双语样文和插画。试读不调用翻译服务。*

## 快速体验

下载 [最新版的扩展压缩包](https://github.com/Afzuik/safari-deepseek-reader/releases/latest) 或源码并解压，保留整个 `Extension/` 文件夹。用 Safari 打开 [Extension/reader.html](Extension/reader.html)，点顶部「双语」，即可对照内置英译。直接打开 HTML 文件时不接收密钥。

想从 Safari 原生阅读器粘贴文章并调用 DeepSeek？在 macOS 15.4 及以上的 Mac 上安装 Command Line Tools，下载并解压完整源码，进入项目目录运行：

```sh
./build.sh ./local-build
open ./local-build/Folio.app
```

在应用中点「独立阅读」，把 Safari 阅读器选中的正文粘到「粘贴文章」里。也可以粘贴普通文本，用空行分段、`##` 和 `###` 标注章节。独立阅读不需要启用 Safari 扩展。

## 在 Safari 中使用

安装方式任选一种，不要同时加载两个版本：

1. **临时加载源码**：在支持此功能的 Safari 版本中，打开「设置 → 高级 → 显示网页开发者功能」，在「开发者」点「添加临时扩展」，选择仓库里的 **Extension 文件夹**，按系统提示认证。不是选择整个仓库。退出 Safari 或 24 小时后需重新加载。
2. **使用本机构建的应用**：按上文运行 Folio.app，在 Safari 设置中启用「页间」。构建脚本只生成当前 Mac 架构的本地 ad hoc 签名，不是公证发行版。若没有开发者签名，Safari 可能需要在「开发者」中开启「允许未签名的扩展」。此设置会影响其他开发扩展，退出 Safari 后重置。只加载自己信任的代码。

详见 [Apple 的扩展运行说明](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)。

打开文章并等正文加载完成，点击页间图标：

- **增强阅读**：从网页提取正文，在独立标签页重建版式。不会直接修改 Safari 原生阅读器的内部页面。
- **Safari 阅读器**：在当前标签切换原生阅读视图。网站不支持时，可尝试增强阅读或手动粘贴。
- **Learn C++**：在课程页点击工具栏图标直接阅读。右上「… → 教程一键阅读」可恢复两步菜单。课程排版会识别小节和练习，保留代码、问答、可展开的提示与解答，并在提取时移除广告位、播放器推广及页脚。不在原网站全局拦截广告。

升级时先保存需要的译文，更新后从**原网页**重新打开增强阅读。旧标签的正文是快照，刷新或卸载扩展可能丢失旧译文。

## 导出 Markdown

从 1.3 开始，在增强阅读、独立阅读或本地试读页选择「原文」「双语」或「译文」，再点右上角 **「… → 导出 Markdown」**。Safari 会下载以文章标题命名的 UTF-8 `.md` 文件。独立阅读会弹出 macOS 保存对话框，供你选择文件名和位置。

- **双语**按段落先放原文再放译文，标题和表格单元格内换行对照。**译文**模式保留代码和未译段落。导出不会启动翻译，翻译中途导出只保存当时已有的结果。
- 文件保留章节、强调、列表、引用、代码块、普通表格、链接和脚注。折叠的提示和解答也会写入。合并单元格、公式、折叠区和脚注跳转的显示效果取决于 Markdown 阅读器。
- 导出在本地完成，不写入翻译设置或密钥。文件头的来源链接省略查询参数和片段。正文中的链接和远程图片仍可能含有私人网址，分享前请检查。导出时不下载远程图片，打开 Markdown 预览时可能会加载它们。

## 双语阅读

| 功能 | 使用方式 |
| --- | --- |
| 中文表达 | 区分标题、短题签、读者问题和正文。按语境处理编程名词，保留编号、条件、否定、代码与公式。 |
| 译文间距 | 「Aa → 双语间距」可调 0–14 px，默认 2 px。这是段间附加空白，独立于字体和行高。 |
| 双语目录 | 原文在上、译名在下，点任一行定位同一章节。翻译分批完成时逐项补齐；尚无译文或两种标题相同时只显示一条。 |
| 版式 | 五套配色、字体、字号、行距、栏宽和原文特殊样式开关。窄屏从左上角打开目录。 |

### 自定义 CSS

**[Learn C++ 双语精读模板](presets/learncpp-bilingual.css)**：英文用 Charter，中文用苹方，代码保留等宽字体。复制文件内容，粘贴到阅读页右上角的「</>」编辑器并保存。仅在教程的双语模式下生效，不影响普通文章。

点「</>」实时预览，⌘S 保存，Esc 撤销本次编辑。样式只作用于文章的 Shadow DOM，不覆盖工具栏或密钥输入框。可从以下示例开始：

```css
h1 { color: var(--accent); }
.body > p { text-indent: 2em; }
.tutorial .folio-note-title { font-weight: 650; }
article[data-mode="both"] .folio-translation {
  line-height: 1.65;
  font-family: "PingFang SC", sans-serif;
}
```

内置编辑器只支持普通 CSS 规则，不接受外部资源、@ 规则或 JavaScript。若需修改完整的阅读界面，请编辑 [article.css](Extension/article.css)、[reader.css](Extension/reader.css) 与 [reader.js](Extension/reader.js)，然后重新加载源码或重新构建。恢复默认时，在「Aa」中重置排版，并在「</>」里清空、保存自定义样式。

## 翻译与隐私

在独立阅读或扩展的增强阅读页点击「翻译」，填入自己的 [DeepSeek API Key](https://platform.deepseek.com/api_keys)，选择模型和目标语言，再点「翻译全文」。可用 DeepSeek Flash 或 V4 Pro，支持包括简体和繁体中文在内的 12 种目标语言。操作可能计费。

- **请求范围**：主动确认后，才将文章标题和文本分批发送到 `https://api.deepseek.com/chat/completions`。不上传原始 HTML、图片或附带链接目标。代码块不参与翻译，行内代码和公式由本地标记保护。普通文字仍可能含有网址、敏感信息或未标注代码，发送前请自行核对。
- **密钥**：仅在请求头使用。勾选记住时存入 `storage.session`，不写入持久偏好或仓库。可点「清除密钥」。不要将密钥写入源码、CSS、issue 或测试记录。
- **偏好与内容**：排版、CSS、模型和目标语言分别保存在本地。扩展通过临时存储交接正文；译文保留在阅读页内存里。网页增强阅读可能向原图服务器请求 HTTPS 图片，独立阅读不加载远程图片。
- **续译**：中断后使用相同的文章、模型和目标语言，在当前页面继续，可复用已完成的批次。每批最多 20 个文本项、约 1,800 个 UTF-16 单元，超时 90 秒。不自动重试。401 检查密钥、402 检查余额、429 稍后再试。可用「… → 打印或存为 PDF」保存当前阅读视图。
- **限制**：不还原站点脚本、嵌入式视频、复杂动态图表和未加载内容。复制得到的格式取决于剪贴板。超长网页可能需要分段粘贴。

接口说明：[DeepSeek 首次调用](https://api-docs.deepseek.com/zh-cn/) · [JSON 输出](https://api-docs.deepseek.com/zh-cn/guides/json_mode/)

## 开发与验证

扩展本身使用 HTML、CSS 和原生 JavaScript；不需要 Node 构建或远程 CDN。SwiftUI 宿主使用 macOS 15.4+ 的 SDK 构建；构建脚本不会覆盖已有应用，请为新构建选择空目录。

```sh
# 在项目根目录，macOS 15.4+，Command Line Tools
./build.sh ./local-build
./verify.sh ./local-build/Folio.app

# 完整前端测试，Node.js 22+ 和 Playwright WebKit
npm ci
npx playwright install webkit
npm test
```

只测 API 请求结构和错误处理时，运行 `npm run test:api`，不依赖浏览器。测试使用合成页面、内置样文和模拟响应，不需要私人凭据，不操作用户 Safari 配置。Learn C++ 测试夹具为原创示例，不含站点正文。

| 路径 | 内容 |
| --- | --- |
| [Extension/extract.js](Extension/extract.js) | 正文选择、去噪、样式白名单和脚注重映射 |
| [Extension/parallel.js](Extension/parallel.js) | 分段与续译、语义分类和受保护节点还原 |
| [Extension/markdown.js](Extension/markdown.js) | 按当前语言视图生成 Markdown 和建议文件名 |
| [Extension/translate.js](Extension/translate.js) | 翻译提示词、请求和响应校验 |
| [Native/](Native/) | 应用、扩展宿主、WebKit 验证程序 |
| [Tests/](Tests/) | 离线单元和界面测试 |

## 许可

项目原创部分以 [MIT](LICENSE) 许可发布。第三方组件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本项目独立开发，与 Apple、DeepSeek 和 Learn C++ 无隶属关系。
