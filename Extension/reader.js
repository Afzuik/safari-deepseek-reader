(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const html = document.documentElement;
  const api = globalThis.browser || globalThis.chrome;
  const extension =
    !!api?.runtime?.getURL &&
    !!api?.storage?.session &&
    /^(?:safari-web|webkit|chrome|moz)-extension:$/.test(location.protocol);
  const params = new URLSearchParams(location.search);
  const standalone = params.has('standalone');
  const recordID = params.get('id');
  const paper = $('paper');
  const shadow = paper.attachShadow({ mode: 'open' });
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = 'article.css';
  const custom = document.createElement('style');
  shadow.append(sheet, custom);
  const compact = matchMedia('(prefers-reduced-motion: reduce)');
  const move = (y) =>
    window.scrollTo({ top: Math.max(0, y), behavior: compact.matches ? 'instant' : 'smooth' });
  const make = (tag, cls = '', text = '') => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const icon = (name) => $(name).querySelector('svg').cloneNode(true);
  const themes = ['white', 'paper', 'sand', 'sage', 'night'];
  const fonts = {
    serif: 'var(--serif)',
    sans: '"PingFang SC","Helvetica Neue",sans-serif',
    kai: '"Kaiti SC","STKaiti",KaiTi,serif',
    georgia: 'Georgia,var(--serif)',
    system: 'var(--ui)',
  };
  const initial = {
    theme: 'paper',
    font: 'serif',
    size: 20,
    width: 720,
    leading: 1.9,
    pairGap: 2,
    rich: true,
  };
  const tutorialDefaults = { ...initial, width: 780, leading: 1.65 };
  const getDefaults = () => (page?.tutorial ? tutorialDefaults : initial);
  let customLayout = false;
  let prefs = { ...initial },
    savedCSS = '',
    timer,
    toastTimer,
    page,
    article,
    session,
    chapters = [],
    panel,
    running;
  let completed = false,
    intent = 'both',
    offlineEnglish = false;
  const local = {
    async load() {
      if (extension) return api.storage.local.get(['layout', 'styleText', 'model', 'language']);
      try {
        return JSON.parse(localStorage.getItem('folio.layout.v1')) || {};
      } catch {
        return {};
      }
    },
    async save(values) {
      if (extension) return api.storage.local.set(values);
      const old = await this.load();
      localStorage.setItem('folio.layout.v1', JSON.stringify({ ...old, ...values }));
    },
  };
  function toast(text) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').hidden = false;
    toastTimer = setTimeout(() => {
      $('toast').hidden = true;
    }, 3100);
  }
  function issue(msg) {
    $('issue').textContent = msg;
    $('issue').hidden = !msg;
  }
  function clamp(v, min, max, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  }
  function responsive() {
    const tight = innerWidth < prefs.width + 472;
    document.body.classList.toggle('compact', tight);
    if (!tight) closeToc();
    update();
  }
  function setRich() {
    if (!article) return;
    for (const el of article.querySelectorAll('[data-look]')) {
      if (prefs.rich) el.setAttribute('style', el.dataset.look);
      else el.removeAttribute('style');
    }
  }
  function apply(save = false) {
    html.dataset.theme = prefs.theme;
    if (article) {
      article.dataset.font = prefs.font;
      article.dataset.rich = String(prefs.rich);
    }
    for (const [key, value] of Object.entries({
      col: prefs.width + 'px',
      size: prefs.size + 'px',
      leading: prefs.leading,
      'pair-gap': prefs.pairGap + 'px',
      font: fonts[prefs.font],
    })) {
      html.style.setProperty('--' + key, value);
    }
    $('font').value = prefs.font;
    $('leading').value = prefs.leading;
    $('width').value = prefs.width;
    $('pairGap').value = prefs.pairGap;
    $('pairGapValue').textContent = prefs.pairGap + ' px';
    $('rich').checked = prefs.rich;
    $('size').textContent = prefs.size + ' px';
    $('lineValue').textContent = prefs.leading.toFixed(2);
    $('widthValue').textContent = prefs.width + ' px';
    $('minus').disabled = prefs.size <= 14;
    $('plus').disabled = prefs.size >= 34;
    all('#themes button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.theme === prefs.theme))
    );
    setRich();
    responsive();
    if (save) {
      customLayout = true;
      clearTimeout(timer);
      timer = setTimeout(
        () => local.save({ layout: prefs }).catch(() => toast('当前窗口不允许保存样式，仅本页生效。')),
        100
      );
    }
  }
  function closeToc() {
    $('outline').classList.remove('open');
    $('tocBtn').setAttribute('aria-expanded', 'false');
  }
  function closePanel() {
    if (panel === 'editor') custom.textContent = savedCSS;
    if (panel) $(panel).hidden = true;
    panel = null;
    $('secret').type = 'password';
    all('[data-pop]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  function open(name) {
    closePanel();
    closeToc();
    panel = name;
    $(name).hidden = false;
    document.querySelector('[data-pop="' + name + '"]').setAttribute('aria-expanded', 'true');
    if (name === 'editor') {
      $('css').value = savedCSS;
      previewCSS();
      $('css').focus();
    }
    if (name === 'translate') {
      $('start').querySelector('span').textContent =
        hasTranslation() && !completed ? '继续翻译' : '翻译全文';
      $('consent').textContent =
        '共 ' +
        (session?.count || 0) +
        ' 个文本段。仅在确认后分批发送到 api.deepseek.com，可能产生 API 费用。';
      if (!running && extension && !$('secret').value) $('secret').focus();
    }
  }
  all('[data-pop]').forEach(
    (b) =>
      (b.onclick = () => {
        const name = b.dataset.pop;
        if (name === panel) return closePanel();
        if (name === 'translate') {
          intent = 'both';
          issue('');
        }
        open(name);
      })
  );
  all('[data-close]').forEach((b) => (b.onclick = closePanel));
  $('tocBtn').onclick = () => {
    closePanel();
    const expanded = $('outline').classList.toggle('open');
    $('tocBtn').setAttribute('aria-expanded', String(expanded));
    if (expanded) {
      const current = $('toc').querySelector('[aria-current=true]');
      if (current) revealChapter(current);
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.panel,[data-pop]')) closePanel();
    if (!e.target.closest('#outline,#tocBtn')) closeToc();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePanel();
      closeToc();
    }
  });
  all('#themes button').forEach(
    (b) =>
      (b.onclick = () => {
        prefs.theme = b.dataset.theme;
        apply(true);
      })
  );
  $('resetType').onclick = () => {
    prefs = { ...getDefaults() };
    apply(true);
  };
  $('plus').onclick = () => {
    prefs.size = Math.min(34, prefs.size + 1);
    apply(true);
  };
  $('minus').onclick = () => {
    prefs.size = Math.max(14, prefs.size - 1);
    apply(true);
  };
  $('font').onchange = () => {
    prefs.font = $('font').value;
    apply(true);
  };
  $('rich').onchange = () => {
    prefs.rich = $('rich').checked;
    apply(true);
  };
  for (const id of ['width', 'leading', 'pairGap'])
    $(id).oninput = () => {
      prefs[id] = Number($(id).value);
      apply(true);
    };
  $('toEditor').onclick = () => open('editor');

  // Scope to the article's Shadow DOM. Do not enable remote CSS resources,
  // generated imports, host selectors, or CSS escaping into the toolbar.
  function validateCSS(text) {
    const plain = text.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!plain) return 0;
    if (text.length > 40000) throw Error('样式过长，请缩短。');
    if (
      /@|\\|:host|::slotted|(?:url|(?:-webkit-)?image(?:-set)?|src|paint)\s*\(|-webkit-user-modify|position\s*:\s*(?:fixed|sticky)/i.test(
        plain
      )
    )
      throw Error('仅支持本地样式规则，不支持外部资源、定位浮层或 @ 规则。');
    let level = 0;
    for (const c of plain) {
      if (c === '{') level++;
      if (c === '}') level--;
      if (level < 0) break;
    }
    if (level || !plain.endsWith('}')) throw Error('请检查 CSS 的花括号。');
    const temp = new CSSStyleSheet();
    temp.replaceSync(plain);
    if (
      !temp.cssRules.length ||
      [...temp.cssRules].some((r) => !r.selectorText || !r.style?.length || r.cssRules?.length)
    )
      throw Error('请使用有效的「选择器 { 属性: 值; }」规则。');
    return temp.cssRules.length;
  }
  function previewCSS() {
    const el = $('cssMsg');
    try {
      const text = $('css').value;
      const count = validateCSS(text);
      custom.textContent = text;
      el.textContent = count ? '正在预览 · ' + count + ' 条规则' : '使用默认样式';
      el.classList.remove('bad');
      $('saveCss').disabled = false;
      return true;
    } catch (err) {
      el.classList.add('bad');
      el.textContent = err.message;
      $('saveCss').disabled = true;
      return false;
    }
  }
  $('css').oninput = previewCSS;
  $('css').onkeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      $('saveCss').click();
    }
  };
  $('snippet').onclick = () => {
    $('css').value +=
      ($('css').value ? '\n\n' : '') +
      'h1 { color: var(--accent); }\n.body p { text-indent: 2em; }\nblockquote { font-style: italic; }\n.folio-translation { line-height: 1.8; }';
    previewCSS();
  };
  $('clearCss').onclick = () => {
    $('css').value = '';
    previewCSS();
  };
  $('saveCss').onclick = async () => {
    if (!previewCSS()) return;
    savedCSS = $('css').value;
    closePanel();
    try {
      await local.save({ styleText: savedCSS });
      toast('样式已保存');
    } catch {
      toast('已应用，本窗口不允许保存样式。');
    }
  };

  // The extractor emits only typed values. Apply a second filter at the boundary:
  // neither source scripts nor their external stylesheets are part of the reader.
  function sanitize(body, text, demo) {
    const nodes = DOMPurify.sanitize(text, {
      RETURN_DOM_FRAGMENT: true,
      ADD_ATTR: ['target', 'referrerpolicy', 'loading', 'decoding', 'translate', 'data-language'],
      FORBID_TAGS: [
        'style',
        'script',
        'iframe',
        'foreignObject',
        'form',
        'input',
        'textarea',
        'button',
        'select',
        'video',
        'audio',
        'object',
        'embed',
        'link',
        'meta',
        'base',
        'use',
        'animate',
        'set',
        'image',
        'audioplayer',
        'template',
      ],
      ALLOW_DATA_ATTR: false,
    });
    for (const link of nodes.querySelectorAll('a')) {
      const href = link.getAttribute('href') || '';
      if (/^#folio-ref-\d+$/.test(href)) {
        link.removeAttribute('target');
        continue;
      }
      if (!/^(https?:\/\/|mailto:)/i.test(href)) {
        link.removeAttribute('href');
        continue;
      }
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    for (const pic of nodes.querySelectorAll('img')) {
      const src = pic.getAttribute('src') || '';
      if (
        !/^(https:\/\/|data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,)/i.test(src) &&
        !(demo && src === 'coast.jpg')
      ) {
        pic.replaceWith(pic.alt || '');
        continue;
      }
      pic.removeAttribute('srcset');
      pic.referrerPolicy = 'no-referrer';
    }
    for (const el of nodes.querySelectorAll('[style]')) {
      const style = el.style;
      for (const key of Array.from(style))
        if (
          !/^(?:color|background-color|border-left(?:-(?:color|style|width))?|font-(?:style|size|weight|variant-caps|family)|list-style-type|letter-spacing|text-(?:align|decoration-line|indent)|vertical-align|white-space(?:-collapse)?|text-wrap-mode)$/.test(
            key
          )
        )
          style.removeProperty(key);
      el.dataset.look = style.cssText;
    }
    body.append(nodes);
  }
  const isURL = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);
  function toDate(text) {
    if (!text) return '';
    const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(text);
    return m ? m[1] + ' 年 ' + Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日' : text.slice(0, 36);
  }
  function minutes(text) {
    const cjk = (
      text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []
    ).length;
    const words = (text.match(/[a-zA-Z\u00C0-\u02AF\u0370-\u06FF]+/g) || []).length;
    return Math.max(1, Math.ceil(cjk / 320 + words / 215));
  }
  function render(data) {
    running?.abort();
    running = undefined;
    $('job').hidden = true;
    page = data;
    completed = false;
    offlineEnglish = false;
    if (article) article.remove();
    const main = make('article');
    main.lang = data.lang || '';
    main.classList.toggle('tutorial', !!data.tutorial);
    if (!customLayout) prefs = { ...getDefaults() };
    document.body.classList.toggle('lesson', !!data.tutorial);
    main.dir = data.dir || 'auto';
    const body = make('div', 'body');
    if (data.plain) {
      const lines = data.plain.split(/\n\s*\n|\n(?=#{2,3} )/);
      for (const block of lines) {
        const trimmed = block.trim();
        if (!trimmed) continue;
        const h = /^(#{2,3})\s+([^\n]+)(?:\n|$)/.exec(trimmed);
        if (h) body.append(make('h' + h[1].length, '', h[2]));
        const content = h ? trimmed.slice(h[0].length) : trimmed;
        if (content) {
          const p = make('p');
          content.split('\n').forEach((line, i) => {
            if (i) p.append(document.createElement('br'));
            p.append(line);
          });
          body.append(p);
        }
      }
    } else sanitize(body, data.content, !!data.demo);
    const kicker = make('div', 'kicker');
    const meta = make('div', 'meta');
    kicker.dataset.skip = meta.dataset.skip = '';
    kicker.dir = meta.dir = 'ltr';
    const site = data.site || (isURL(data.url) ? new URL(data.url).hostname : '本地文章');
    kicker.append(icon('nativeIcon'));
    if (isURL(data.url)) {
      const link = make('a', '', site);
      link.href = data.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(icon('source'));
      kicker.append(link);
    } else kicker.append(site);
    if (data.demo) kicker.append(make('small', '', '试读示例'));
    if (data.byline) meta.append(make('span', 'byline', data.byline));
    if (data.updated) meta.append(make('span', '', '更新于 ' + toDate(data.updated)));
    else if (data.published) meta.append(make('span', '', toDate(data.published)));
    const duration = make('span');
    duration.append(icon('timeIcon'), '约 ' + minutes(body.textContent) + ' 分钟');
    meta.append(duration);
    const title = make('h1', '', data.title || '未命名文章');
    main.append(kicker, title, meta, body);
    document.title = title.textContent + ' · 页间';
    article = main;
    shadow.append(article);
    $('empty').hidden = true;
    $('end').hidden = false;
    $('exportMarkdown').hidden = false;
    $('source').hidden = !extension || !isURL(page.url);
    $('native').hidden = $('source').hidden || !api?.tabs?.toggleReaderMode;
    $('lessonShortcut').hidden =
      !extension ||
      standalone ||
      !/^https:\/\/(?:www\.)?learncpp\.com\/cpp-tutorial\//i.test(data.url || '');
    if (!$('lessonShortcut').hidden) {
      api.storage.local
        .get('lessonQuick')
        .then((v) => {
          $('quick').checked = v.lessonQuick !== false;
        })
        .catch(() => {});
      $('quick').onchange = async () => {
        const wanted = $('quick').checked;
        try {
          await api.storage.local.set({ lessonQuick: wanted });
          toast(wanted ? '点页间图标将直接打开 Learn C++ 教程。' : '已恢复弹出阅读菜单。');
        } catch {
          $('quick').checked = !wanted;
          toast('未能保存设置。');
        }
      };
    }
    $('demo').hidden = !!page.demo;
    $('preview').hidden = !page.demo;
    $('clean').hidden = true;
    $('outline').hidden = false;
    apply();
    session = FolioParallel.create(article);
    $('toc').replaceChildren();
    let headings = [...body.querySelectorAll('h1,h2,h3,h4')];
    if (headings.length > 66) headings = headings.filter((h) => h.matches('h1,h2'));
    chapters = [title, ...headings.slice(0, 160)].map((node, i) => {
      const b = make('button', i && node.matches('h3,h4') ? 'minor' : '');
      // Capture the whole heading before translation adds inline spans.
      const source = node.textContent.replace(/\s+/g, ' ').trim() || '章节 ' + i;
      if (!i) b.textContent = '篇首';
      b.onclick = () => {
        closeToc();
        if (!i) return move(0);
        for (let p = node.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
        node.scrollIntoView({ behavior: compact.matches ? 'instant' : 'smooth', block: 'start' });
      };
      $('toc').append(b);
      return { node, b, source };
    });
    setMode('original');
    window.scrollTo(0, 0);
    requestAnimationFrame(update);
  }
  shadow.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    const href = a?.getAttribute('href');
    if (!href?.startsWith('#folio-ref-')) return;
    e.preventDefault();
    const el = shadow.getElementById(href.slice(1));
    if (!el) return;
    for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    (el.getClientRects().length ? el : el.closest('.folio-original')?.parentElement)?.scrollIntoView({
      block: 'center',
      behavior: compact.matches ? 'instant' : 'smooth',
    });
  });
  function update() {
    const distance = document.documentElement.scrollHeight - innerHeight;
    const pct = distance <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((scrollY / distance) * 100)));
    $('percent').textContent = pct + '%';
    html.style.setProperty('--progress', pct + '%');
    let current = 0;
    const y = $('bar').offsetHeight + Math.min(130, innerHeight * 0.2);
    for (const [i, { node }] of chapters.entries())
      if (node.getClientRects().length && node.getBoundingClientRect().top <= y) current = i;
    if (pct === 100 && distance > 0) current = chapters.length - 1;
    chapters.forEach(({ b }, i) => {
      const state = String(i === current);
      if (b.getAttribute('aria-current') === state) return;
      b.setAttribute('aria-current', state);
      if (i === current) revealChapter(b);
    });
  }
  let scrolling = false;
  addEventListener(
    'scroll',
    () => {
      if (!scrolling)
        requestAnimationFrame(() => {
          scrolling = false;
          update();
        });
      scrolling = true;
    },
    { passive: true }
  );
  addEventListener('resize', responsive);
  new ResizeObserver(update).observe(paper);
  $('return').onclick = $('top').onclick = () => move(0);
  function hasTranslation() {
    return !!article?.querySelector('.folio-translation');
  }
  function setMode(mode) {
    if (!article) return;
    const anchor =
      scrollY > 250
        ? [...article.querySelectorAll('h1,h2,h3,p,li,figure,table')].find(
            (node) => node.getBoundingClientRect().bottom > $('bar').offsetHeight
          )
        : null;
    const before = anchor?.getBoundingClientRect().top;
    article.dataset.mode = mode;
    all('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
    updateTitles();
    requestAnimationFrame(update);
  }
  // Read text only: a heading may contain a link, untranslatable inline
  // code or several translated runs. Never copy markup into the sidebar.
  function translatedHeading(node) {
    const target = node.querySelector('.folio-translation');
    if (!target) return null;
    const pieces = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!t.parentElement.closest('.folio-original')) pieces.push(t.data);
    }
    return { text: pieces.join('').replace(/\s+/g, ' ').trim(), lang: target.lang };
  }
  function updateTitles() {
    const mode = article.dataset.mode;
    $('toc').dataset.mode = mode;
    const nameSpan = (cls, text, lang) => {
      const span = make('span', cls, text);
      span.dir = 'auto';
      if (lang) span.lang = lang;
      return span;
    };
    for (const item of chapters.slice(1)) {
      const { node, b, source } = item;
      const target = mode === 'original' ? null : translatedHeading(node);
      const translated = target?.text;
      const key = JSON.stringify([mode, translated, target?.lang]);
      if (item.key === key) continue;
      item.key = key;
      const labels = [];
      if (mode !== 'translated' || !translated)
        labels.push(nameSpan('toc-source', source, node.lang || article.lang));
      if (translated && (mode === 'translated' || translated !== source))
        labels.push(nameSpan('toc-target', translated, target.lang));
      b.replaceChildren(...labels);
      b.title = labels.map((l) => l.textContent).join('\n');
      b.setAttribute('aria-label', b.title);
    }
    // Translated headings can push the highlighted chapter below the fold.
    const active = $('toc').querySelector('button[aria-current=true]');
    if (active) revealChapter(active);
  }
  function revealChapter(b) {
    const toc = $('toc');
    if (!toc.clientHeight) return;
    const shift = b.getBoundingClientRect().top - toc.getBoundingClientRect().top;
    if (shift < 0 || shift + b.offsetHeight > toc.clientHeight) toc.scrollTop += shift - 32;
  }
  async function previewEnglish(mode) {
    if (!page?.demo || running) return;
    closePanel();
    let idx = 0;
    try {
      await session.run({
        model: 'built-in',
        target: 'en',
        translate: async ({ texts }) => texts.map(() => FolioSample.english[idx++]),
      });
      offlineEnglish = true;
      completed = true;
      $('clean').hidden = false;
      setMode(mode);
      toast('正在显示内置英译示例，未调用 API。');
    } catch {
      session.clear();
      toast('暂时无法显示示例翻译。');
    }
  }
  $('preview').onclick = () => previewEnglish('both');
  all('#modes button').forEach(
    (b) =>
      (b.onclick = () => {
        const view = b.dataset.mode;
        if (!article) return;
        if (view === 'original' || hasTranslation() || running) return setMode(view);
        if (page.demo) return previewEnglish(view);
        intent = view;
        issue('');
        open('translate');
      })
  );
  $('clean').onclick = () => {
    running?.abort();
    session.clear();
    setMode('original');
    completed = false;
    offlineEnglish = false;
    $('clean').hidden = true;
    closePanel();
  };
  $('showSecret').onclick = () => {
    $('secret').type = $('secret').type === 'password' ? 'text' : 'password';
  };
  $('forget').onclick = async () => {
    $('secret').value = '';
    $('secret').type = 'password';
    try {
      if (extension) await api.storage.session.remove('deepseek');
      toast('已清除本次浏览存储的密钥。');
    } catch {
      issue('暂时无法清除浏览器存储。');
    }
  };
  $('remember').onchange = async () => {
    if (extension && !$('remember').checked)
      await api.storage.session.remove('deepseek').catch(() => issue('无法清除原有密钥。'));
  };
  $('stop').onclick = () => running?.abort();
  $('start').onclick = async () => {
    if (!extension || running) return;
    issue('');
    const apiKey = $('secret').value.trim(),
      target = $('language').value,
      model = $('model').value;
    if (!session?.count) return issue('当前文章没有可翻译的文本。');
    if (!/^[!-~]+$/.test(apiKey)) {
      issue('请填写有效的 DeepSeek API Key。');
      $('secret').focus();
      return;
    }
    if (offlineEnglish) {
      session.clear();
      completed = false;
      offlineEnglish = false;
    }
    $('secret').type = 'password';
    const controller = (running = new AbortController());
    $('apiForm').disabled = true;
    $('preview').disabled = true;
    $('paste').disabled = $('directPaste').disabled = $('demo').disabled = true;
    try {
      await Promise.all([
        local.save({ language: target, model }),
        $('remember').checked
          ? api.storage.session.set({ deepseek: apiKey })
          : api.storage.session.remove('deepseek'),
      ]);
      closePanel();
      setMode(intent);
      $('job').hidden = false;
      completed = false;
      const total = await session.run({
        apiKey,
        target,
        model,
        signal: controller.signal,
        onProgress: (done, total) => {
          $('progress').textContent = '正在翻译 ' + done + ' / ' + total;
          $('clean').hidden = !done;
          updateTitles();
        },
      });
      completed = true;
      toast('译文已就绪 · ' + total + ' 段');
    } catch (e) {
      if (!hasTranslation()) setMode('original');
      if (e.name === 'AbortError') toast('翻译已停止。再次翻译可继续。');
      else {
        open('translate');
        issue(
          e instanceof Error && e.message.length < 120
            ? e.message
            : '翻译失败，请核对浏览器权限及 API 设置。'
        );
      }
    } finally {
      running = undefined;
      $('apiForm').disabled = false;
      $('job').hidden = true;
      $('preview').disabled = false;
      $('paste').disabled = $('directPaste').disabled = $('demo').disabled = false;
      if (!$('remember').checked) $('secret').value = '';
    }
  };
  $('source').onclick = async () => {
    closePanel();
    if (!extension || !isURL(page.url)) return;
    const tab = await api.tabs.get(page.source).catch(() => null);
    if (tab?.url === page.url) await api.tabs.update(tab.id, { active: true });
    else await api.tabs.create({ url: page.url });
  };
  $('native').onclick = async () => {
    closePanel();
    try {
      const tab = await api.tabs.get(page.source);
      if (tab.url !== page.url) throw Error();
      await api.tabs.toggleReaderMode(tab.id);
      await api.tabs.update(tab.id, { active: true });
    } catch {
      toast('无法直接切换，请回原网页点击「Safari 阅读器」。');
    }
  };
  $('exportMarkdown').onclick = () => {
    closePanel();
    // The standalone host handles the same click with a native save panel.
    if (standalone) return;
    try {
      const { filename, markdown } = FolioMarkdown.exportArticle();
      const file = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const link = make('a');
      link.download = filename;
      link.href = URL.createObjectURL(file);
      link.hidden = true;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        // WebKit may read the blob asynchronously after this click returns.
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
    } catch {
      toast('无法导出 Markdown，请重新打开文章后再试。');
    }
  };
  $('print').onclick = () => {
    closePanel();
    if (!standalone) window.print();
  };
  $('demo').onclick = () => {
    closePanel();
    if (extension && !standalone) api.tabs.create({ url: api.runtime.getURL('reader.html') });
    else render(FolioSample);
  };
  $('paste').onclick = $('retryPaste').onclick = () => {
    if (running) return;
    closePanel();
    $('pStatus').textContent = '';
    $('pasteBox').showModal();
    $('pBody').focus();
  };
  $('directPaste').onclick = () => $('paste').click();
  $('dismiss').onclick = () => $('pasteBox').close();

  // Only a user paste event supplies clipboard data. Parse a detached document;
  // do not activate clipboard HTML, embedded CSS, image requests or handlers.
  let richPaste;
  function dropFormat() {
    richPaste = null;
    $('formatOptions').hidden = true;
    $('pStatus').textContent = '纯文本 · 空行分段，## 表示小标题';
  }
  $('pasteBox').addEventListener('close', () => {
    $('pBody').value = '';
    $('pTitle').value = '';
    dropFormat();
  });
  $('pBody').oninput = dropFormat;
  $('pFormat').onchange = () => {
    $('pRemote').disabled = !$('pFormat').checked;
    $('pStatus').textContent = $('pFormat').checked ? '已识别富文本' : '按纯文本读取';
  };
  $('pBody').addEventListener('paste', (event) => {
    const input = event.currentTarget;
    if (input.value && (input.selectionStart !== 0 || input.selectionEnd !== input.value.length)) return;
    const markup = event.clipboardData?.getData('text/html');
    const text = event.clipboardData?.getData('text/plain')?.replace(/\r/g, '');
    if (!markup || !text || markup.length > 5500000 || text.length > input.maxLength) return;
    try {
      const t = make('template');
      t.innerHTML = markup;
      for (const el of t.content.querySelectorAll(
        'script,style,iframe,object,embed,meta,base,link,template,form,input,button,textarea,select,video,audio,source,canvas'
      ))
        el.remove();
      for (const el of t.content.querySelectorAll('[name]'))
        if (el.localName !== 'a') el.removeAttribute('name');
      const doc = document.implementation.createHTMLDocument('');
      doc.body.append(t.content);
      const parsed = FolioExtract.extract(doc, { selection: true });
      if (!parsed.content) return;
      event.preventDefault();
      input.value = text;
      richPaste = parsed;
      $('formatOptions').hidden = false;
      $('pFormat').checked = true;
      $('pImages').hidden = standalone || !parsed.content.includes('<img');
      $('pRemote').disabled = false;
      $('pRemote').checked = false;
      $('pStatus').textContent = '已识别富文本';
    } catch {
      dropFormat();
    }
  });
  $('accept').onclick = () => {
    const plain = $('pBody').value.trim().replace(/\r/g, '');
    if (!plain) {
      $('pStatus').textContent = '请先粘贴正文';
      return;
    }
    const formatted = richPaste && $('pFormat').checked;
    const data = formatted ? { ...richPaste } : { plain };
    data.site = '本地文章';
    data.title = $('pTitle').value.trim() || data.title || '我的文章';
    if (formatted && (standalone || !$('pRemote').checked)) {
      const t = make('template');
      t.innerHTML = data.content;
      for (const img of t.content.querySelectorAll('img'))
        if (!img.getAttribute('src')?.startsWith('data:')) img.replaceWith(img.alt || '');
      data.content = t.innerHTML;
    }
    $('pasteBox').close();
    render(data);
  };
  function selectOptions(id, rows, value) {
    rows.forEach(({ id: key, label }) => $(id).add(new Option(label, key, false, value === key)));
  }
  async function init() {
    const settings = await local.load().catch(() => ({}));
    const p = settings.layout || {};
    customLayout = !!settings.layout;
    prefs = {
      theme: themes.includes(p.theme) ? p.theme : initial.theme,
      font: Object.hasOwn(fonts, p.font) ? p.font : initial.font,
      leading: clamp(p.leading, 1.25, 2.5, initial.leading),
      size: clamp(p.size, 14, 34, initial.size),
      width: clamp(p.width, 480, 1040, initial.width),
      pairGap: clamp(p.pairGap, 0, 14, initial.pairGap),
      rich: p.rich !== false,
    };
    if (typeof settings.styleText === 'string') {
      try {
        validateCSS(settings.styleText);
        custom.textContent = savedCSS = settings.styleText;
      } catch {}
    }
    apply();
    selectOptions('language', FolioTranslate.languages, settings.language);
    selectOptions('model', FolioTranslate.models, settings.model);
    $('directPaste').hidden = extension && !standalone;
    if (standalone) $('remember').parentElement.lastChild.textContent = '本次独立阅读期间记住';
    $('localInfo').hidden = extension;
    $('apiForm').hidden = !extension;
    $('apiForm').disabled = !extension;
    if (extension) {
      const cred = await api.storage.session.get('deepseek').catch(() => ({}));
      $('secret').value = cred.deepseek || '';
      api.storage.onChanged?.addListener((changes, area) => {
        if (
          area === 'session' &&
          changes.deepseek &&
          $('remember').checked &&
          (!$('secret').value || $('secret').value === changes.deepseek.oldValue) &&
          document.activeElement !== $('secret')
        )
          $('secret').value = changes.deepseek.newValue || '';
      });
    }
    let data = FolioSample;
    if (recordID) {
      data = null;
      if (extension && /^read-[\da-f-]{36}$/.test(recordID)) {
        const stored = await api.storage.session.get(recordID);
        data = stored[recordID];
        // Transient handoff: remove global copy, keep a tab-scoped copy for reload.
        if (data) {
          try {
            sessionStorage.setItem(recordID, JSON.stringify(data));
          } catch {}
          await api.storage.session.remove(recordID);
        } else {
          try {
            data = JSON.parse(sessionStorage.getItem(recordID));
          } catch {}
        }
      }
    }
    if (data) render(data);
    else {
      $('empty').hidden = false;
      $('outline').hidden = true;
    }
    if (params.has('paste')) $('paste').click();
  }
  init().catch(() => {
    $('empty').hidden = false;
    $('outline').hidden = true;
    toast('文章无法加载。请重新打开阅读页。');
  });
})();
