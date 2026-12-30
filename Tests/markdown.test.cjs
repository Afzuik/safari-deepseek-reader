// Offline WebKit. Downloads stay in Playwright's temporary browser context.
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { webkit } = require('playwright');

let browser;
before(async () => (browser = await webkit.launch()));
after(async () => browser?.close());

async function reader(t) {
  const p = await browser.newPage({ acceptDownloads: true, reducedMotion: 'reduce' });
  const errors = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/^https?:/, (route) => {
    errors.push(route.request().url());
    return route.abort();
  });
  t.after(async () => {
    await p.close();
    assert.deepEqual(errors, []);
  });
  await p.goto(pathToFileURL(path.join(__dirname, '../Extension/reader.html')).href);
  await p.waitForSelector('article h1');
  return p;
}

const exportArticle = (p) => p.evaluate(() => FolioMarkdown.exportArticle());

test('更多操作下载 UTF-8 Markdown，只包含当前文章，保留双语顺序且不改变正文', async (t) => {
  const p = await reader(t);
  await p.click('button[data-mode=both]');
  await p.waitForSelector('article .folio-translation');
  await p.locator('#secret').evaluate((field) => (field.value = 'sk-test-offline'));
  const article = p.locator('article');
  const before = await article.innerHTML();
  await p.click('[data-pop=more]');
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('#exportMarkdown')]);
  const filename = download.suggestedFilename();
  const markdown = await readFile(await download.path(), 'utf8');
  assert.match(filename, /潮汐之间.*\.md$/);
  assert.deepEqual({ filename, markdown }, await exportArticle(p));
  assert.match(markdown, /^# 潮汐之间，一座岛的时间[\s\S]*Between the Tides/);
  assert.match(markdown, /在岛上住到第三天[\s\S]*It took me three days[\s\S]*那天清晨[\s\S]*That morning/);
  assert.doesNotMatch(markdown, /sk-test-offline|文章目录|阅读进度|移除译文|试读示例|⟦|file:\/\//);
  assert.equal(await article.innerHTML(), before);
  assert.equal(await p.isVisible('#more'), false);

  await p.click('button[data-mode=translated]');
  const translated = (await exportArticle(p)).markdown;
  assert.match(translated, /^# Between the Tides/);
  assert.match(translated, /^## The Ferry Landing at Dawn/m);
  assert.match(translated, /06:15.*Sea Street emerges/);
  assert.doesNotMatch(translated, /潮汐之间|清晨的渡口|在岛上住到第三天|海街露出水面/);
  await p.click('button[data-mode=original]');
  const original = (await exportArticle(p)).markdown;
  assert.match(original, /^## 清晨的渡口/m);
  assert.match(original, /^> 有人把这条路叫作海街/m);
  assert.doesNotMatch(original, /Between the Tides|The Ferry Landing|three days|Sea Street/);
});

test('翻译中断后，译文导出仍包含尚未翻译的段落', async (t) => {
  const p = await reader(t);
  await p.locator('article').evaluate(async (root) => {
    const controller = new AbortController();
    let index = 0;
    try {
      await FolioParallel.create(root).run({
        target: 'en',
        signal: controller.signal,
        translate: async ({ texts }) => texts.map(() => FolioSample.english[index++]),
        onProgress(done) {
          if (done) controller.abort();
        },
      });
    } catch (e) {
      if (e.name !== 'AbortError') throw e;
    }
  });
  await p.click('button[data-mode=translated]');
  const { markdown } = await exportArticle(p);
  assert.match(markdown, /^# Between the Tides/);
  assert.doesNotMatch(markdown, /在岛上住到第三天/);
  assert.match(markdown, /我没有戴上它/);
});

test('富文本导出保留链接、行内格式、嵌套列表、表格和含反引号的代码块', async (t) => {
  const p = await reader(t);
  await p.click('#directPaste');
  await p.locator('#pBody').evaluate((field) => {
    const html =
      '<h1>Notes</h1><h2>Examples</h2>' +
      '<p>Visit!<a href="https://example.org/docs">docs</a> for <strong>details</strong> on <code>x++</code>.</p>' +
      '<p>2<sup>32</sup> and H<sub>2</sub>O</p>' +
      '<ol start="3"><li>Parent<ul><li>Child</li></ul></li><li>Next</li></ol>' +
      '<pre><code class="language-js">if (x &lt; 5) {\n  x++;\n}\n```</code></pre>' +
      '<table><tr><th>A</th><th>B</th></tr><tr><td>one|two</td><td>value</td></tr></table>' +
      '<p><a href="#fn">Note</a></p><p id="fn">Evidence</p>' +
      '<details><summary>Hint</summary><p>Answer</p></details>' +
      '<p><a href="javascript:alert(0)">Unsafe</a><img src="https://invalid.test/remote.png" alt="Photo"></p>';
    const data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', 'Notes Examples');
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await p.click('#accept');
  const { markdown } = await exportArticle(p);
  assert.match(markdown, /^# Notes\n[\s\S]*^## Examples$/m);
  assert.match(markdown, /Visit\\!\[docs\]\(https:\/\/example\.org\/docs\)/);
  assert.ok(markdown.includes('2<sup>32</sup> and H<sub>2</sub>O'));
  assert.ok(markdown.includes('**details** on `x++`'));
  assert.match(markdown, /^3\. Parent\n+ {3,}[-*+] Child\n+4\. Next$/m);
  assert.match(markdown, /^(`{4,}|~{3,})js\nif \(x < 5\) \{\n  x\+\+;\n\}\n```\n\1$/m);
  assert.match(markdown, /\| *A *\| *B *\|\n\| *-{3,} *\| *-{3,} *\|/);
  assert.match(markdown, /\| *one\\\|two *\| *value *\|/);
  assert.match(markdown, /\[Note\]\(#(folio-ref-\d+)\)\s+<a id="\1"><\/a>\s+Evidence/);
  assert.match(markdown, /<summary>Hint<\/summary>\s+Answer/);
  assert.doesNotMatch(markdown, /javascript:|invalid\.test/);
});

test('文章失效时隐藏导出，重新粘贴后清理文件名并转义纯文本', async (t) => {
  const p = await reader(t);
  await p.goto(p.url() + '?id=expired');
  await p.click('[data-pop=more]');
  assert.equal(await p.isVisible('#exportMarkdown'), false);
  await p.click('#paste');
  await p.fill('#pTitle', '../示例: *?"<>|\\' + '海'.repeat(200));
  await p.fill('#pBody', '## 说明\n<script>alert(1)</script>\n\n![pixel](https://invalid.test/pixel.png)');
  await p.click('#accept');
  await p.click('[data-pop=more]');
  assert.equal(await p.isVisible('#exportMarkdown'), true);
  const { filename, markdown } = await exportArticle(p);
  assert.match(filename, /示例.*\.md$/);
  assert.doesNotMatch(filename, /^\.|[\\/:*?"<>|\x00-\x1f]/);
  assert.ok(Buffer.byteLength(filename) <= 255);
  assert.match(markdown, /^## 说明$/m);
  assert.match(markdown, /alert/);
  assert.match(markdown, /pixel/);
  assert.doesNotMatch(markdown, /(?<!\\)<script>|(?<!\\)!\[pixel\]\(/);
});
