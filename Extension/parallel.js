// Run on Folio's sanitized article, not on the publisher's page.
(() => {
  'use strict';

  const LIMIT = 1800,
    BATCH = 20;
  const SKIP =
    '[data-skip],[hidden],[aria-hidden=true],script,style,template,pre,svg,img,picture,audio,video,button,input,textarea,select,.folio-original,.folio-translation';
  const BLOCK =
    'article,main,section,header,footer,div,aside,address,p,h1,h2,h3,h4,h5,h6,hr,blockquote,figure,figcaption,ol,ul,li,dl,dt,dd,table,caption,colgroup,col,thead,tbody,tfoot,tr,td,th,details,summary';
  const ATOM = 'code,kbd,samp,var,math,.folio-math,.katex,ruby,br,wbr,[translate=no],.notranslate';
  const MARK = /⟦\s?(\/?)\s?(\d+)\s?(\/?)\s?⟧/g;
  const sessions = new WeakMap();

  // Break oversized paragraphs at a sentence/word boundary if possible. Never
  // cut a surrogate pair or a marker. Preserve spaces across API boundaries.
  function split(text) {
    const parts = [];
    while (text.length > LIMIT) {
      let cut = LIMIT;
      for (let i = LIMIT; i >= LIMIT * 0.65; i--) {
        if (/[.!?。？！；;\s]/u.test(text[i - 1])) {
          cut = i;
          break;
        }
      }
      const open = text.lastIndexOf('⟦', cut - 1);
      if (open > text.lastIndexOf('⟧', cut - 1)) cut = open;
      if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut--;
      const first = text.slice(0, cut).trimEnd();
      text = text.slice(cut);
      const space = first.length !== cut || /^\s/.test(text);
      parts.push({ text: first, after: space ? ' ' : '' });
      text = text.trimStart();
    }
    if (text) parts.push({ text, after: '' });
    return parts;
  }

  // Encode emphasis/links as paired markers. Never send the attributes,
  // formulae, code or link destinations. Literal brackets get their own IDs.
  function encode(nodes) {
    const tags = [];
    let text = '',
      readable = false;
    function walk(node, parent = -1) {
      if (node.nodeType === 3) {
        const raw = node.data;
        if (/\p{L}/u.test(raw)) readable = true;
        text += raw.replace(/[⟦⟧]/g, (char) => {
          const id = tags.length;
          tags.push({ node: node.ownerDocument.createTextNode(char), atom: true, parent });
          return '⟦' + id + '/⟧';
        });
        return;
      }
      if (node.nodeType !== 1) return;
      const atom =
        node.matches(ATOM) ||
        !node.childNodes.length ||
        (node.matches('sup,sub,a') && !/\p{L}/u.test(node.textContent));
      const id = tags.length;
      tags.push({ node, atom, parent });
      if (atom) {
        text += '⟦' + id + '/⟧';
        return;
      }
      text += '⟦' + id + '⟧';
      for (const child of node.childNodes) walk(child, id);
      text += '⟦/' + id + '⟧';
    }
    for (const node of nodes) walk(node);
    if (readable) {
      return { nodes, tags, parts: split(text.replace(/[\t\n\r\f ]+/g, ' ').trim()) };
    }
  }

  // Pass a small semantic hint rather than raw tags or site information.
  function segmentKind(parent, text) {
    if (parent.closest('h1,h2,h3,h4,h5,h6')) return 'heading';
    if (parent.closest('.folio-note-title')) {
      return /^\s*(?:Q\s*[:：]|问[:：])|[?？]\s*$/i.test(text.replace(MARK, '')) ? 'question' : 'label';
    }
    return /[?？]\s*$/.test(text.replace(MARK, '')) ? 'question' : 'prose';
  }

  function collect(root) {
    const rows = [];
    function visit(parent) {
      let run = [];
      function flush() {
        if (!run.length) return;
        const row = encode(run);
        if (row) {
          row.kind = segmentKind(parent, row.parts[0].text);
          rows.push(row);
        }
        run = [];
      }
      for (const node of parent.childNodes) {
        if (node.nodeType === 1) {
          if (node.matches(SKIP)) {
            flush();
            continue;
          }
          if (!node.matches(ATOM) && (node.matches(BLOCK) || node.querySelector(BLOCK + ',' + SKIP))) {
            flush();
            visit(node);
            continue;
          }
        }
        run.push(node);
      }
      flush();
    }
    if (!root.matches?.(SKIP)) visit(root);
    return rows;
  }

  function clone(node, deep) {
    const copy = node.cloneNode(deep);
    if (copy.nodeType === 1) {
      copy.removeAttribute('id');
      copy.removeAttribute('name');
      for (const child of copy.querySelectorAll('[id],[name]')) {
        child.removeAttribute('id');
        child.removeAttribute('name');
      }
      if (!deep) copy.removeAttribute('lang');
    }
    return copy;
  }

  // Replies are untrusted text. Only the reader's existing sanitized DOM may
  // create markup; the service cannot supply HTML, attributes or a new URL.
  function decode(doc, tags, text) {
    const body = doc.createDocumentFragment();
    const used = new Set();
    let container = body,
      parent = -1,
      pos = 0;
    for (const mark of text.matchAll(MARK)) {
      const id = Number(mark[2]),
        tag = tags[id];
      if (!tag) return null;
      if (mark.index > pos) container.append(text.slice(pos, mark.index));
      pos = mark.index + mark[0].length;
      if (mark[1]) {
        if (mark[3] || parent !== id) return null;
        container = container.parentNode;
        parent = tag.parent;
      } else {
        if (tag.atom !== !!mark[3] || tag.parent !== parent || used.has(id)) return null;
        used.add(id);
        const copy = clone(tag.node, tag.atom);
        container.append(copy);
        if (!tag.atom) {
          container = copy;
          parent = id;
        }
      }
    }
    if (parent !== -1 || used.size !== tags.length) return null;
    if (pos < text.length) body.append(text.slice(pos));
    return body;
  }

  // If a model damages the marker grammar, do not guess where a link goes.
  // Keep the plain translation plus the original references and formulae.
  function fallback(span, tags, text) {
    span.classList.add('folio-plain');
    span.append(text.replace(MARK, '').trim());
    for (const { node, atom } of tags) {
      if (node.nodeType !== 1 || node.matches('br,wbr')) continue;
      if (!atom && !node.matches('a[href]')) continue;
      if (node.parentElement?.closest('a[href]')) continue;
      span.append(' ', clone(node, true));
    }
  }

  function mount(row, lang) {
    const first = row.nodes[0],
      doc = first.ownerDocument;
    const source = doc.createElement('span');
    const target = doc.createElement('span');
    source.className = 'folio-original';
    target.className = 'folio-translation';
    target.lang = lang;
    target.dir = lang === 'ar' ? 'rtl' : 'ltr';
    const text = row.parts.map((part) => part.value + part.after).join('');
    const translated = decode(doc, row.tags, text);
    if (translated) target.append(translated);
    else fallback(target, row.tags, text);
    // No wrapper is inserted around the original paragraph, list item, heading
    // or table cell. Keep the actual source nodes (and their event listeners).
    first.before(source, target);
    for (const node of row.nodes) source.append(node);
    row.source = source;
    row.target = target;
  }

  function create(root) {
    if (sessions.has(root)) return sessions.get(root);
    const rows = collect(root);
    let active, currentModel, currentLang;

    function clear() {
      active?.abort();
      active = undefined;
      for (const row of rows) {
        if (row.source) {
          row.target.remove();
          for (const node of row.nodes) row.source.before(node);
          row.source.remove();
          row.source = row.target = undefined;
        }
        for (const part of row.parts) delete part.value;
      }
      currentModel = currentLang = undefined;
    }

    async function run({
      apiKey,
      model = 'deepseek-flash',
      target = 'zh-Hans',
      signal,
      onProgress,
      translate = globalThis.FolioTranslate?.translate,
    } = {}) {
      const cancelled = () => new DOMException('已取消翻译。', 'AbortError');
      if (signal?.aborted) throw cancelled();
      if (typeof translate !== 'function') throw new Error('翻译模块未加载。');
      const lang = globalThis.FolioTranslate?.languages?.find((l) => l.label === target)?.id || target;
      if (currentModel !== model || currentLang !== lang) clear();
      active?.abort();
      const controller = new AbortController();
      const abort = () => controller.abort();
      const check = () => {
        if (controller.signal.aborted) throw cancelled();
      };
      active = controller;
      currentModel = model;
      currentLang = lang;
      signal?.addEventListener('abort', abort, { once: true });

      try {
        let done = 0;
        const pending = [];
        for (const row of rows) {
          if (row.source) {
            done++;
            continue;
          }
          for (const part of row.parts) {
            if (part.value === undefined) pending.push({ row, part });
          }
        }
        onProgress?.(done, rows.length);
        let index = 0;
        while (index < pending.length) {
          check();
          const batch = [];
          let chars = 0;
          while (index < pending.length && batch.length < BATCH) {
            const entry = pending[index];
            if (batch.length && chars + entry.part.text.length > LIMIT) break;
            batch.push(entry);
            chars += entry.part.text.length;
            index++;
          }
          const values = await translate({
            texts: batch.map((entry) => entry.part.text),
            kinds: batch.map(({ row }) => row.kind),
            tutorial: root.classList?.contains('tutorial') === true,
            apiKey,
            model,
            target: lang,
            signal: controller.signal,
          });
          check();
          if (
            !Array.isArray(values) ||
            values.length !== batch.length ||
            batch.some(
              ({ part }, i) =>
                typeof values[i] !== 'string' ||
                !values[i].trim() ||
                (part.text.replace(MARK, '').trim() && !values[i].replace(MARK, '').trim())
            )
          ) {
            throw new Error('译文与原文段落不匹配，请重试。');
          }
          for (const [i, { part, row }] of batch.entries()) {
            part.value = values[i].trim();
            if (row.parts[row.parts.length - 1] === part) {
              mount(row, lang);
              done++;
            }
          }
          onProgress?.(done, rows.length);
        }
        check();
        return done;
      } finally {
        signal?.removeEventListener('abort', abort);
        if (active === controller) active = undefined;
      }
    }

    const session = Object.freeze({ count: rows.length, run, clear });
    sessions.set(root, session);
    return session;
  }

  globalThis.FolioParallel = Object.freeze({ create });
})();
