// node --test Tests/learncpp.test.cjs
// Original synthetic lesson. Offline WebKit only: no publisher code, remote pages, API or keys.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { existsSync } = require('node:fs');
const { webkit } = require('playwright');

const extension = path.resolve(__dirname, '../Extension');
const lessonURL = 'https://www.learncpp.com/cpp-tutorial/local-fixture-only/';
const readerOrigin = 'https://folio.invalid';
const title = 'Sorting rehearsal';
const sections = ['Prepare the data', 'Review the result', 'Practice'];
const code = 'int secretPivot = 17;\nif (secretPivot < 20) ++secretPivot;';
const lesson = `<!doctype html><html lang="en"><head><title>Unit test</title>
<style>
  .cpp-note { background: #aadeff }
  .cpp-section { font-weight: bold; background: #ffeecc }
  .token { color: rgb(210, 50, 35) }
</style></head><body>
<main><article>
  <header><h1 class="entry-title" itemprop="headline">${title}</h1>
    <div class="entry-meta aftertitle-meta"><span class="author" itemprop="author">Test Author</span>
      <time itemprop="datePublished" datetime="2024-09-02">2 September 2024</time>
    </div>
  </header>
  <div class="entry-content" itemprop="articleBody">
    <div class="code-block code-block-1"><div class="cf_monitor">
      <span id="ezoic-pub-ad-placeholder-400"></span>
      <span data-ez-ph-id="400"><a href="/ad-offer">Banner offer</a></span>
    </div></div>
    <p class="cpp-section">${sections[0]}</p>
    <div><div class="player-injected"><div>Featured playlist</div><a href="https://open.video/@promotion/v/training">Video advertising</a></div></div>
    <div id="humix-bundle-42"><p>Click for a free trial</p><a href="https://www.humix.com/video/123">Video links</a></div>
    <p>Create a <strong>short</strong> series.</p>
    <ul><li>Write down three numbers.</li></ul>
    <p>&nbsp;</p><div data-ez-ph-id="401">Injected sponsorship</div>
    <ul><li>Choose the middle number.</li></ul>
    <div class="code-block code-block-2"><pre class="language-cpp line-numbers"><code class="language-cpp"><span class="token">int</span> secretPivot = 17;
if (secretPivot &lt; 20) ++secretPivot;</code></pre></div>
    <div class="code-block code-block-3" id="slot-shell"><div class="cf_monitor"><span data-ez-ph-id="402"></span></div></div>
    <p class="cpp-section cpp-topline"><a name="review"></a>${sections[1]} <a href="#review"><i></i></a></p>
    <div class="cpp-note cpp-lightbluebackground">
      <p class="cpp-note-title cpp-bottomline">Q: Does the input order matter?</p>
      <p>Compare <em>both</em> arrangements.</p>
    </div>
    <div class="cpp-note cpp-lightbluebackground">
      <p class="cpp-note-title cpp-bottomline">Q: Are the sample records real?</p>
      <p>These mock rows describe an ad-sponsored catalog.</p>
    </div>
    <p class="cpp-section">${sections[2]}</p>
    <p class="cpp-quiz-question">Check one</p>
    <p>Which candidate is larger?</p>
    <p><a class="hint_link_show" href="javascript:void(0)">Show Hint</a></p>
    <div class="wphint" style="display:none">Read from left to right.</div>
    <p><a class="solution_link_show" href="javascript:void(0)">Show Solution</a></p>
    <div class="wpsolution" style="display:none"><p>The second candidate wins.</p></div>
    <p>Please consider disabling your ad blocker to support our practice pages.</p>
    <div class="prevnext"><div class="prevnext-inline">
      <a class="nav-link" href="/next"><div class="nav-button">Next unit</div></a>
      <a class="nav-link" href="/index">Course index</a>
      <a class="nav-link" href="/previous">Previous unit</a>
    </div></div>
  </div>
  <footer class="entry-meta entry-utility"><p>Publisher links</p></footer>
</article></main>
<aside><p>© Test Press. Privacy notice.</p></aside>
</body></html>`;
const noise =
  /Featured playlist|Video advertising|Video links|free trial|open\.video|humix|Banner offer|Injected sponsorship|ad blocker|ad-offer|Next unit|Previous unit|Course index|Publisher links|Test Press|Privacy notice|Show Hint|Show Solution|javascript:/i;

let browser, page, article;
const unexpected = [];
before(async () => {
  browser = await webkit.launch();
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.href === lessonURL) return route.fulfill({ contentType: 'text/html', body: lesson });
    if (url.origin === readerOrigin) {
      // The normal demo handoff exercises reader.js, DOMPurify and article.css without touching storage.
      if (url.pathname === '/sample.js') {
        return route.fulfill({
          contentType: 'application/javascript',
          body: 'globalThis.FolioSample = ' + JSON.stringify(article) + ';',
        });
      }
      const file = path.resolve(extension, '.' + url.pathname);
      if (file.startsWith(extension + path.sep) && existsSync(file)) return route.fulfill({ path: file });
    }
    unexpected.push(url.origin);
    return route.abort();
  });
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => unexpected.push(e.message));
  await page.goto(lessonURL);
  const before = await page.content();
  await page.addScriptTag({ path: path.join(extension, 'extract.js') });
  article = await page.evaluate(() => {
    const source = document.body.innerHTML;
    const data = FolioExtract.extract(document);
    if (source !== document.body.innerHTML) throw Error('Source body changed');
    return data;
  });
  assert.ok(before.includes('Injected sponsorship'));
  await page.goto(readerOrigin + '/reader.html');
  await page.waitForSelector('#toc button');
});

after(async () => {
  await browser?.close();
  assert.deepEqual(unexpected, [], '不应发起外部请求或出现脚本错误');
});

test('Learn C++：排除已填充广告、空广告壳、关拦截器文案、页脚和课程导航', async () => {
  assert.doesNotMatch(article.content, noise);
  assert.equal(article.title, title);
  assert.equal(article.byline, 'Test Author');
  assert.equal(article.published, '2024-09-02');
  const body = page.locator('article .body');
  assert.doesNotMatch(await body.textContent(), noise);
  assert.equal(await body.locator('aside,footer').count(), 0);
  const blanks = await body.locator('div,p').evaluateAll((nodes) =>
    nodes.filter((el) => !el.textContent.trim() && !el.querySelector('img,pre,svg,math')).length
  );
  assert.equal(blanks, 0, '清除空的广告外壳与占位段落');
});

test('Learn C++：章节进入目录，问答不嵌套，教学列表、代码与高亮完好', async () => {
  const body = page.locator('article .body');
  const texts = async (locator) => (await locator.allTextContents()).map((s) => s.trim());
  assert.deepEqual(await texts(body.locator('h2')), sections);
  assert.deepEqual(await texts(body.locator('h3')), ['Check one']);
  assert.deepEqual((await texts(page.locator('#toc button'))).slice(1), [...sections, 'Check one']);
  assert.equal(await body.locator('.folio-note').count(), 2);
  assert.equal(await body.locator('.folio-note .folio-note').count(), 0);
  assert.deepEqual(await texts(body.locator('.folio-note > .folio-note-title')), [
    'Q: Does the input order matter?',
    'Q: Are the sample records real?',
  ]);
  assert.equal(await body.locator('ul').count(), 1);
  assert.deepEqual(await texts(body.locator('li')), ['Write down three numbers.', 'Choose the middle number.']);
  assert.equal(await body.locator('pre code').textContent(), code);
  assert.equal(await body.locator('pre code span').evaluate((el) => el.style.color), 'rgb(210, 50, 35)');
  assert.equal(await body.locator('strong').textContent(), 'short');
});

test('Learn C++：无站点脚本也能折叠提示和解答，窄屏及桌面均无整页横向滚动', async () => {
  const details = page.locator('article .body details');
  assert.equal(await details.count(), 2);
  for (const [i, answer] of ['Read from left to right.', 'The second candidate wins.'].entries()) {
    const item = details.nth(i);
    assert.equal(await item.evaluate((el) => el.open), false);
    await item.locator('summary').click();
    assert.equal(await item.evaluate((el) => el.open), true);
    assert.ok((await item.innerText()).includes(answer));
    await item.locator('summary').click();
  }
  for (const width of [390, 1350]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  }
});

test('Learn C++：逐条核对离线待译输入，只有标题、教学正文、问题与解答', async () => {
  const sent = await page.locator('article').evaluate(async (root) => {
    const session = FolioParallel.create(root);
    const rows = [];
    await session.run({ translate: async ({ texts }) => { rows.push(...texts); return texts; } });
    session.clear();
    return rows.map((text) => text.replace(/⟦[^⟧]*⟧/g, '').trim());
  });
  assert.doesNotMatch(sent.join('\n'), noise);
  assert.deepEqual(sent, [
    title,
    sections[0],
    'Create a short series.',
    'Write down three numbers.',
    'Choose the middle number.',
    sections[1],
    'Q: Does the input order matter?',
    'Compare both arrangements.',
    'Q: Are the sample records real?',
    'These mock rows describe an ad-sponsored catalog.',
    sections[2],
    'Check one',
    'Which candidate is larger?',
    'Read from left to right.',
    'The second candidate wins.',
  ]);
});
