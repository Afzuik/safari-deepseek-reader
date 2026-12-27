// Requires Playwright + its WebKit browser. No network or credentials used.
// node --test Tests/parallel.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { webkit } = require('playwright');

let browser;
before(async () => {
  browser = await webkit.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});

async function article(t, html) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('**/*', (route) => route.abort());
  await page.setContent('<article>' + html + '</article>');
  for (const file of ['translate.js', 'parallel.js']) {
    await page.addScriptTag({ path: path.join(__dirname, '../Extension', file) });
  }
  await page.evaluate(() => {
    window.root = document.querySelector('article');
    window.session = FolioParallel.create(root);
    window.run = (translate, options = {}) => session.run({ translate, ...options });
  });
  return page;
}

test('WebKit: 保留标题、段落、强调、链接、公式和代码，不泄露保护内容', async (t) => {
  const page = await article(
    t,
    [
      '<h1 id="title">Read me</h1><div data-skip>Private metadata</div>',
      '<div class="body"><p>Hello <em>reader</em>, use <code>name</code>.</p>',
      '<p>Visit <a id="lnk" href="https://example.org"><strong>my site</strong></a>.</p>',
      '<p>Notice <math class="folio-math" id="eq"><mi>x</mi></math> and <sup><a href="#note">1</a></sup>.</p>',
      '<pre><code>Secret</code></pre><svg><text>SVG title</text></svg></div>',
    ].join('')
  );
  const result = await page.evaluate(async () => {
    const before = root.innerHTML;
    const link = root.querySelector('#lnk');
    const requests = [],
      progress = [];
    const done = await run(
      async ({ texts }) => {
        requests.push(...texts);
        return [
          '读一读',
          '你好，⟦0⟧读者⟦/0⟧，使用 ⟦1/⟧。',
          '访问⟦0⟧⟦1⟧我的网站⟦/1⟧⟦/0⟧。',
          '注意 ⟦0/⟧ 和 ⟦1/⟧。',
        ];
      },
      { onProgress: (...args) => progress.push(args) }
    );
    const q = (selector) => root.querySelector(selector);
    const saved = {
      requests,
      progress,
      done,
      count: session.count,
      title: q('#title > .folio-translation').textContent,
      em: q('.body > p > .folio-translation > em').textContent,
      code: q('.folio-translation code').textContent,
      href: q('.folio-translation > a').getAttribute('href'),
      strong: q('.folio-translation > a > strong').textContent,
      formula: q('.folio-translation math').textContent,
      note: q('.folio-translation sup a').getAttribute('href'),
      ids: root.querySelectorAll('#lnk,#eq').length,
    };
    session.clear();
    session.clear();
    return { ...saved, restored: before === root.innerHTML && link === q('#lnk') };
  });
  assert.deepEqual(result, {
    requests: [
      'Read me',
      'Hello ⟦0⟧reader⟦/0⟧, use ⟦1/⟧.',
      'Visit ⟦0⟧⟦1⟧my site⟦/1⟧⟦/0⟧.',
      'Notice ⟦0/⟧ and ⟦1/⟧.',
    ],
    progress: [
      [0, 4],
      [4, 4],
    ],
    done: 4,
    count: 4,
    title: '读一读',
    em: '读者',
    code: 'name',
    href: 'https://example.org',
    strong: '我的网站',
    formula: 'x',
    note: '#note',
    ids: 2,
    restored: true,
  });
});

test('WebKit: 嵌套列表、表格、引文、折叠内容、直接文本和特殊符号不重译', async (t) => {
  const page = await article(
    t,
    [
      '<ul><li>List<ul><li>Child</li></ul></li></ul>',
      '<table><tr><th>First</th><td>123</td><td>Last</td></tr></table>',
      '<blockquote>Quote <em>italic</em><p>Paragraph</p></blockquote>',
      '<details><summary>Summary</summary><p>Hidden</p></details>',
      '<section>Here ⟦0⟧<img alt="No image">There</section><p><code>ABC</code></p>',
      '<figure><figcaption>Caption</figcaption></figure>',
    ].join('')
  );
  const result = await page.evaluate(async () => {
    const initial = root.innerHTML;
    const sent = [];
    const echo = async ({ texts }) => {
      sent.push(...texts);
      return texts;
    };
    await run(echo);
    await FolioParallel.create(root).run({ translate: echo });
    const wrappers = root.querySelectorAll('.folio-translation').length;
    const literal = root.querySelector('section .folio-translation').textContent;
    session.clear();
    return { sent, literal, wrappers, restored: initial === root.innerHTML };
  });
  assert.deepEqual(result, {
    sent: [
      'List',
      'Child',
      'First',
      'Last',
      'Quote ⟦0⟧italic⟦/0⟧',
      'Paragraph',
      'Summary',
      'Hidden',
      'Here ⟦0/⟧0⟦1/⟧',
      'There',
      'Caption',
    ],
    literal: 'Here ⟦0⟧',
    wrappers: 11,
    restored: true,
  });
});

test('WebKit: 返回文本不能生成 HTML；损坏标记回退至纯文本和原有引用', async (t) => {
  const page = await article(t, '<p>A <a href="#note">link</a> and <code>foo()</code>.</p><p>Hello</p>');
  const result = await page.evaluate(async () => {
    await run(async () => ['⟦0⟧⟦0⟧破损⟦/0⟧⟦/0⟧⟦1/⟧', '<img src="fail" onerror="alert()">']);
    return {
      links: root.querySelectorAll('.folio-plain a[href="#note"]').length,
      code: root.querySelector('.folio-plain code').textContent,
      html: !!root.querySelector('img'),
      text: root.querySelector('p:last-child .folio-translation').textContent,
    };
  });
  assert.deepEqual(result, {
    links: 1,
    code: 'foo()',
    html: false,
    text: '<img src="fail" onerror="alert()">',
  });
});

test('WebKit: 失败后从断点续译，更改语言或模型后重新翻译', async (t) => {
  const page = await article(t, Array.from({ length: 23 }, (_, i) => '<p>Row ' + i + '</p>').join(''));
  const result = await page.evaluate(async () => {
    const calls = [];
    const translate = async ({ texts }) => {
      calls.push(texts.length);
      if (calls.length === 2) throw Error('network error');
      return texts;
    };
    try {
      await run(translate);
    } catch {}
    const partial = root.querySelectorAll('.folio-translation').length;
    await run(translate);
    await run(translate);
    await run(translate, { target: 'ar' });
    await run(translate, { target: 'ar', model: 'deepseek-v4-pro' });
    const final = root.querySelectorAll('.folio-translation[dir=rtl][lang=ar]').length;
    session.clear();
    return { partial, final, calls, originals: root.querySelectorAll('p').length };
  });
  assert.deepEqual(result, { partial: 20, final: 23, calls: [20, 3, 3, 20, 3, 20, 3], originals: 23 });
});

test('WebKit: 超长段落安全切分，取消后不重复发送已成功的分片', async (t) => {
  const text =
    'a'.repeat(1799) +
    '😀' +
    'b'.repeat(1796) +
    '<strong>World</strong>' +
    '🌕'.repeat(1020) +
    ' word '.repeat(500);
  const page = await article(t, '<p>' + text + '</p>');
  const result = await page.evaluate(async () => {
    const controller = new AbortController(),
      calls = [];
    const send = async ({ texts }) => {
      calls.push(texts);
      return texts;
    };
    let cancelled;
    try {
      await run(send, {
        signal: controller.signal,
        onProgress: () => {
          if (calls.length) controller.abort();
        },
      });
    } catch (error) {
      cancelled = error.name;
    }
    const partial = root.querySelectorAll('.folio-translation').length;
    await run(send);
    const target = root.querySelector('.folio-translation');
    return {
      cancelled,
      partial,
      neverRepeated: calls.flat().filter((x) => x.startsWith('a')).length === 1,
      valid: calls.every((arr) => arr.join('').length <= 1800 && arr.every((s) => s.isWellFormed())),
      equal:
        target.textContent === root.querySelector('.folio-original').textContent.replace(/ +/g, ' ').trim(),
      bold: target.querySelector('strong')?.textContent,
    };
  });
  assert.deepEqual(result, {
    cancelled: 'AbortError',
    partial: 0,
    neverRepeated: true,
    valid: true,
    equal: true,
    bold: 'World',
  });
});

test('WebKit: 清除或更换任务后，迟到的响应不会改写正文', async (t) => {
  const page = await article(t, '<p>Original</p>');
  const result = await page.evaluate(async () => {
    const old = run(async () => {
      await Promise.resolve();
      return ['old'];
    }).catch((e) => e.name);
    session.clear();
    const next = run(async () => ['新']);
    return { old: await old, done: await next, text: root.textContent };
  });
  assert.deepEqual(result, { old: 'AbortError', done: 1, text: 'Original新' });
});

test('WebKit: 完整离线调用链，空标记不覆盖原文，重试容忍标记空格和字符串编号', async (t) => {
  const page = await article(t, '<p>Read <b>now</b> with <code>private()</code>.</p><p>Thanks</p>');
  const result = await page.evaluate(async () => {
    let count = 0,
      hidden = true;
    window.fetch = async (url, init) => {
      const request = new Request(url, init);
      const body = await request.json();
      const sent = JSON.parse(body.messages[1].content).items;
      hidden =
        hidden &&
        !body.messages[1].content.includes('private()') &&
        sent[0].text === 'Read ⟦0⟧now⟦/0⟧ with ⟦1/⟧.' &&
        sent[1].text === 'Thanks';
      const content = JSON.stringify({
        items: [
          { id: '1', text: '谢谢' },
          { id: '0', text: ++count === 1 ? '⟦0⟧⟦/0⟧⟦1/⟧' : '⟦ 0 ⟧现在⟦ / 0 ⟧用 ⟦1 /⟧ 阅读。' },
        ],
      });
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
    };
    const opts = { apiKey: 'mock-key' };
    try {
      await session.run(opts);
    } catch {}
    const untouched = !root.querySelector('.folio-original');
    const done = await session.run(opts);
    return {
      hidden,
      count,
      untouched,
      done,
      bold: root.querySelector('.folio-translation b')?.textContent,
      code: root.querySelector('.folio-translation code')?.textContent,
    };
  });
  assert.deepEqual(result, {
    hidden: true,
    count: 2,
    untouched: true,
    done: 2,
    bold: '现在',
    code: 'private()',
  });
});

test('教程跨批次保留语境并识别题签、读者问句和小标题；不发送站点元数据', async (t) => {
  const page = await article(
    t,
    '<h2>Common questions</h2><div class="folio-note"><p class="folio-note-title">Rule</p><p>Follow this rule.</p></div><p class="folio-note-title">Q: What happens?</p>' +
      '<p>Try this.</p>'.repeat(22)
  );
  const payloads = await page.evaluate(async () => {
    root.classList.add('tutorial');
    const requests = [];
    await run(async ({ texts, kinds, tutorial }) => {
      requests.push({ texts, kinds, tutorial });
      return texts;
    });
    return requests;
  });
  assert.equal(payloads.length, 2);
  assert.ok(payloads.every((r) => r.tutorial && r.kinds.length === r.texts.length));
  assert.deepEqual(payloads[0].kinds.slice(0, 4), ['heading', 'label', 'prose', 'question']);
  assert.ok(payloads[1].kinds.every((k) => k === 'prose'));
});
