// node --test Tests/reader.test.cjs | No network, Safari settings, keys or real clipboard.
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { webkit } = require('playwright');
const local = (file) => pathToFileURL(path.join(__dirname, file)).href;
let app;
before(async () => (app = await webkit.launch()));
after(async () => app?.close());
async function view(t, width = 1420, url = '../Extension/reader.html') {
  const p = await app.newPage({ viewport: { width, height: 880 }, reducedMotion: 'reduce' });
  const bad = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => bad.push(e.message));
  await p.route(/^https?:/, (r) => {
    bad.push(r.request().url().split('/')[2]);
    r.abort();
  });
  t.after(async () => {
    await p.close();
    assert.deepEqual(bad, []);
  });
  await p.goto(local(url));
  return p;
}
test('抽取模块的独立页面测试', async (t) => {
  const p = await view(t, 1200, 'extract.test.html');
  await p.waitForSelector('body[data-result]');
  assert.equal(
    await p.locator('body').getAttribute('data-result'),
    'pass',
    await p.locator('#results').innerText()
  );
  console.log(await p.locator('#status').textContent());
});
test('本地示例：文章、插画、目录、英文逐段对照、返回原文与清除', async (t) => {
  const p = await view(t);
  const h = p.locator('article h1');
  assert.ok((await h.innerText()).includes('一座岛'));
  assert.equal(await p.locator('figure img').evaluate((img) => img.naturalWidth), 1960);
  assert.equal(await p.locator('#toc button').count(), 5);
  await p.click('#translateBtn');
  assert.equal(await p.isVisible('#apiForm'), false);
  await p.click('#preview');
  assert.equal(await p.locator('.folio-translation').count(), 28);
  assert.equal(await p.locator('.folio-translation strong').count(), 1);
  assert.equal(await p.locator('.folio-translation mark').count(), 1);
  await p.click('button[data-mode=translated]');
  assert.equal(await h.innerText(), 'Between the Tides: Island Time');
  await p.click('button[data-mode=original]');
  assert.equal(await h.innerText(), '潮汐之间，一座岛的时间');
  await p.click('[data-pop=more]');
  await p.click('#clean');
  assert.equal(await p.locator('.folio-translation').count(), 0);
  await p.locator('#toc button').nth(2).click();
  await p.waitForFunction(
    () => window.scrollY > 300 && parseInt(document.getElementById('percent').textContent) > 0
  );
  assert.notEqual(await p.locator('#percent').innerText(), '0%');
});
test('CSS：预览撤销、作用域、阻止网络、保存并刷新、恢复默认', async (t) => {
  const p = await view(t);
  const spacing = () => p.locator('article h1').evaluate((h) => getComputedStyle(h).letterSpacing);
  const original = await spacing();
  await p.click('[data-pop=editor]');
  await p.fill('#css', 'h1 { letter-spacing: 7px } button { display:none }');
  assert.equal(await spacing(), '7px');
  assert.ok(await p.isVisible('#saveCss'));
  await p.keyboard.press('Escape');
  assert.equal(await spacing(), original);
  await p.click('[data-pop=editor]');
  for (const css of [
    '@import "https://invalid.test";',
    'p { background: url(https://invalid.test) }',
    ':host {display:none}',
    'h1{color:red',
  ]) {
    await p.fill('#css', css);
    assert.equal(await p.isDisabled('#saveCss'), true);
  }
  await p.fill('#css', 'h1 { letter-spacing: 7px }');
  await p.click('#saveCss');
  await p.waitForTimeout(200);
  await p.reload();
  await p.waitForSelector('article h1');
  assert.equal(await spacing(), '7px');
  await p.click('[data-pop=editor]');
  await p.click('#clearCss');
  await p.click('#saveCss');
  assert.equal(await spacing(), original);
});
test('移动端与桌面：无横向溢出、切换主题、字号、栏宽和折叠目录', async (t) => {
  const p = await view(t, 390);
  for (const width of [320, 390, 710, 725, 840, 1050, 1280, 1600]) {
    await p.setViewportSize({ width, height: 770 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      String(width)
    );
  }
  await p.click('#typeBtn');
  await p.click('button[data-theme=night]');
  await p.click('#plus');
  assert.equal(await p.locator('html').getAttribute('data-theme'), 'night');
  assert.equal(await p.locator('article').evaluate((h) => getComputedStyle(h).fontSize), '21px');
  await p.fill('#width', '920');
  assert.equal(await p.locator('#paper').evaluate((e) => e.clientWidth), 920);
  await p.click('#resetType');
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 390, height: 760 });
  await p.click('#tocBtn');
  await p.locator('#toc button').last().click();
  assert.equal(await p.isVisible('#outline'), false);
});
test('原生阅读器富文本粘贴：保留标题、链接、缩进、代码、脚注、表格与公式，过滤活动内容', async (t) => {
  const p = await view(t);
  await p.click('#directPaste');
  await p.locator('#pBody').evaluate((el) => {
    const html =
      '<h1>试验文章</h1><p style="text-indent:32px" onclick="window.bad=1">正文 <strong>加粗</strong><a href="https://example.org/">参考</a><a href="#fn">脚注</a><img src="https://invalid.test/track.png" alt="远程图"></p>' +
      '<h2>记录</h2><pre><code><span style="color:rgb(120,20,20)">let answer=42</span></code></pre>' +
      '<math><mfrac><mi>x</mi><mn>2</mn></mfrac></math><table><tr><td>Station 1</td></tr></table>' +
      '<p id="fn">备注</p><iframe src="https://invalid.test"></iframe><script>window.bad=2</script>';
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', {
      value: { getData: (type) => (type === 'text/html' ? html : '试验文章 正文 加粗') },
    });
    el.dispatchEvent(e);
  });
  assert.ok(await p.isVisible('#formatOptions'));
  await p.click('#accept');
  assert.equal(await p.locator('article h1').innerText(), '试验文章');
  assert.equal(await p.locator('article p strong').innerText(), '加粗');
  assert.equal(await p.locator('article a[target=_blank]').count(), 1);
  assert.equal(await p.locator('article a[href^="#folio-ref-"]').count(), 1);
  assert.equal(await p.locator('article pre code span').count(), 1);
  assert.equal(await p.locator('article math mfrac').count(), 1);
  assert.equal(await p.locator('article table td').innerText(), 'Station 1');
  assert.equal(await p.locator('article img,article iframe,article script,article [onclick]').count(), 0);
  assert.equal(
    await p
      .locator('article p')
      .first()
      .evaluate((n) => n.style.textIndent),
    '2em'
  );
  await p.click('#typeBtn');
  await p.click('#rich');
  assert.equal(
    await p
      .locator('article p')
      .first()
      .evaluate((n) => n.style.textIndent),
    ''
  );
  await p.click('#rich');
  assert.equal(
    await p
      .locator('article p')
      .first()
      .evaluate((n) => n.style.textIndent),
    '2em'
  );
});
test('纯文本模式：标记作为文字显示、小标题入目录、试读恢复', async (t) => {
  const p = await view(t);
  await p.click('#directPaste');
  await p.fill('#pTitle', '我的随笔');
  await p.fill('#pBody', '开篇\n\n## 第一节\n<p>不会执行</p>\n\n结尾');
  await p.click('#accept');
  assert.equal(await p.locator('article h2').innerText(), '第一节');
  assert.ok((await p.locator('.body').innerText()).includes('<p>不会执行</p>'));
  assert.equal(await p.locator('#toc button').count(), 2);
  await p.click('[data-pop=more]');
  await p.click('#demo');
  assert.ok((await p.locator('article h1').innerText()).includes('一座岛'));
});

test('双语目录与三种语言视图联动，移动端点击译名仍定位同一章', async (t) => {
  const p = await view(t, 1440);
  await p.click('[data-mode=both]');
  const read = (selector) => p.locator(selector).allTextContents();
  const buttons = p.locator('#toc button');
  const originals = await read('article h2 .folio-original');
  const targets = await read('article h2 .folio-translation');
  assert.equal(originals.length, 4);
  assert.equal(targets.length, 4);
  assert.deepEqual(await read('#toc .toc-source'), originals);
  assert.deepEqual(await read('#toc .toc-target'), targets);
  assert.equal(await buttons.count(), 5);
  const pairs = await buttons.evaluateAll((bs) =>
    bs.slice(1).every((b) => {
      const [a, z] = b.children;
      return (
        a.getBoundingClientRect().bottom <= z.getBoundingClientRect().top &&
        b.getAttribute('aria-label').includes(z.textContent) &&
        z.lang === 'en'
      );
    })
  );
  assert.ok(pairs);
  await p.click('[data-mode=translated]');
  assert.deepEqual(await read('#toc .toc-source'), []);
  assert.deepEqual(await read('#toc .toc-target'), targets);
  await p.click('[data-mode=original]');
  assert.deepEqual(await read('#toc .toc-source'), originals);
  assert.deepEqual(await read('#toc .toc-target'), []);
  await p.click('[data-mode=both]');
  await p.setViewportSize({ width: 390, height: 810 });
  await p.click('#tocBtn');
  await buttons.nth(2).locator('.toc-target').click();
  await p.waitForFunction(
    () => document.querySelectorAll('#toc button')[2].getAttribute('aria-current') === 'true'
  );
  assert.equal(await p.isVisible('#outline'), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await p.click('[data-pop=more]');
  await p.click('#clean');
  assert.equal(await p.locator('#toc .toc-target').count(), 0);
  assert.deepEqual(await read('#toc .toc-source'), originals);
});

test('双语间距默认 2px，可调节、跨刷新保留并重置；原文行距不变', async (t) => {
  const p = await view(t, 1420);
  const paragraph = p.locator('article .body > p').first();
  const leading = () => paragraph.evaluate((e) => getComputedStyle(e).lineHeight);
  const before = await leading();
  const spacing = () =>
    paragraph.locator('.folio-translation').evaluate((t) => getComputedStyle(t).marginTop);
  await p.click('button[data-mode=both]');
  assert.equal(await spacing(), '2px');
  await p.click('#typeBtn');
  await p.fill('#pairGap', '6');
  assert.equal(await spacing(), '6px');
  assert.equal(before, await leading());
  await p.waitForFunction(
    () => JSON.parse(localStorage.getItem('folio.layout.v1') || '{}').layout?.pairGap === 6
  );
  await p.reload();
  await p.click('button[data-mode=both]');
  assert.equal(await spacing(), '6px');
  await p.click('#typeBtn');
  await p.click('#resetType');
  assert.equal(await spacing(), '2px');
  await p.keyboard.press('Escape');
  await p.click('button[data-mode=original]');
  assert.equal(before, await leading());
});
