// Serialize only the sanitized article. Never parse the toolbar, execute
// publisher markup, fetch images, or mutate the in-progress translation.
(() => {
  'use strict';
  const blocks = new Set(
    'div section aside address p h1 h2 h3 h4 h5 h6 hr pre blockquote figure figcaption ol ul li dl dt dd table details summary'.split(' ')
  );

  function text(value) {
    // A literal Markdown link or HTML tag in prose must stay plain text.
    return value
      .replace(/[\t\n\r\f ]+/g, ' ')
      .replace(/&(?=#?\w+;)/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\\`*_\[\]~]/g, '\\$&')
      .replace(/^( ?)(#{1,6}|[-+]|-{3,}|={3,})(?= |$)/, '$1\\$2')
      .replace(/^( ?\d{1,9})([.)])(?= )/, '$1\\$2');
  }

  function destination(value, image = false) {
    if (!image && /^#folio-ref-\d+$/.test(value)) return value;
    if (image && /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[a-z0-9+/]+=*$/i.test(value))
      return value;
    if (!(image ? /^https:\/\//i : /^(https?:\/\/|mailto:)/i).test(value)) return '';
    try {
      const url = new URL(value);
      if (url.username || url.password) return '';
      return url.href.replace(/[()\\|<>\s`]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    } catch {
      return '';
    }
  }

  // One more backtick than the longest run in the source, including nested
  // Markdown examples. Do not collapse code whitespace or re-escape entities.
  function code(node) {
    function read(n) {
      if (n.nodeType === 3) return n.data;
      if (n.localName === 'br') return '\n';
      return Array.from(n.childNodes, read).join('');
    }
    const raw = read(node);
    const block = node.localName === 'pre';
    let size = block ? 3 : 1;
    for (const run of raw.matchAll(/`+/g)) size = Math.max(size, run[0].length + 1);
    const fence = '`'.repeat(size);
    if (block) {
      const hint = node.dataset.language || node.querySelector('code')?.dataset.language || '';
      const lang = /^[a-z0-9_+#.-]{1,30}$/i.test(hint) ? hint : '';
      return fence + lang + '\n' + raw + (raw.endsWith('\n') ? '' : '\n') + fence;
    }
    if (!raw) return '';
    const padding = /^`|`$|^ .* $/.test(raw) ? ' ' : '';
    return fence + padding + raw.replace(/\n/g, ' ') + padding + fence;
  }

  function filename(title, mode) {
    const clean = title
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[. ]+/, '');
    // Bound UTF-8 byte length even for Chinese titles and emoji.
    const encoder = new TextEncoder();
    let base = '';
    let bytes = 0;
    for (const char of clean) {
      bytes += encoder.encode(char).length;
      if (bytes > 200) break;
      base += char;
    }
    const suffix = mode === 'both' ? '-双语' : mode === 'translated' ? '-译文' : '';
    return (base.replace(/[. ]+$/, '') || '未命名文章') + suffix + '.md';
  }

  function exportArticle() {
    const article = document.getElementById('paper').shadowRoot.querySelector('article');
    if (!article) throw Error('没有可导出的文章。');
    const mode = article.dataset.mode;
    const body = article.querySelector(':scope > .body');
    const refs = new Set(Array.from(body.querySelectorAll('a[href^="#folio-ref-"]'), (a) => a.hash.slice(1)));
    function anchor(el) {
      return refs.has(el.id) && /^folio-ref-\d+$/.test(el.id) ? '<a id="' + el.id + '"></a>' : '';
    }

    // Group inline runs without disturbing whitespace inside fenced blocks.
    function contents(parent) {
      const parts = [];
      let run = '';
      function flush() {
        if (run.trim()) parts.push(run.trim());
        run = '';
      }
      for (const node of parent.childNodes) {
        if (node.nodeType === 3) {
          run += text(node.data);
          continue;
        }
        if (node.nodeType !== 1 || node.matches('[hidden],[aria-hidden=true],script,style,template')) continue;
        if (node.classList.contains('folio-original') && mode === 'translated') {
          // Translated copies lack IDs. Preserve targets inside the hidden run.
          for (const target of node.querySelectorAll('[id]')) run += anchor(target);
          continue;
        }
        if (node.classList.contains('folio-translation')) {
          if (mode === 'original') continue;
          if (mode === 'both') flush();
        }
        const result = element(node);
        const id = anchor(node);
        if (blocks.has(node.localName)) {
          flush();
          if (id) parts.push(id);
          if (result.trim()) parts.push(result.trim());
        } else {
          // A punctuation mark next to a link must not turn it into an image.
          if (run.endsWith('!') && result.startsWith('[')) run = run.slice(0, -1) + '\\!';
          run += id + result;
        }
      }
      if (!parts.length) return run;
      flush();
      return parts.join('\n\n');
    }

    function list(el) {
      const items = [...el.children].filter((item) => item.localName === 'li');
      let index = el.hasAttribute('start') ? el.start : el.reversed ? items.length : 1;
      return items
        .map((item) => {
          if (item.hasAttribute('value')) index = item.value;
          const marker = el.localName === 'ol' ? index + '. ' : '- ';
          index += el.reversed ? -1 : 1;
          const value = anchor(item) + contents(item).trim();
          return marker + value.replace(/\n(?=.)/g, '\n' + ' '.repeat(marker.length));
        })
        .join('\n');
    }

    const singleLine = (value) => value.trim().replace(/ {0,2}\n+/g, '<br>');
    function table(el) {
      const rows = Array.from(el.rows, (row) =>
        Array.from(row.cells, (cell) => anchor(cell) + singleLine(contents(cell)).replace(/\|/g, '\\|'))
      );
      const caption = el.caption ? contents(el.caption).trim() : '';
      const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
      if (!width) return caption;
      // Avoid padding a sparse table to a potentially huge rectangle.
      if (width * rows.length > 100000)
        return [caption, ...rows.map((row) => row.join(' · '))].filter(Boolean).join('\n\n');
      if (!el.rows[0].querySelector('th')) rows.unshift([]);
      rows.splice(1, 0, Array(width).fill('---'));
      const grid = rows
        .map((row) => {
          while (row.length < width) row.push('');
          return '| ' + row.join(' | ') + ' |';
        })
        .join('\n');
      return [caption, grid].filter(Boolean).join('\n\n');
    }

    function element(el) {
      const tag = el.localName;
      if (tag === 'br') return '  \n';
      if (tag === 'hr') return '---';
      if (tag === 'pre' || tag === 'code' || tag === 'kbd' || tag === 'samp') return code(el);
      if (tag === 'ul' || tag === 'ol') return list(el);
      if (tag === 'table') return table(el);
      if (tag === 'svg') return text(el.getAttribute('aria-label') || el.textContent);
      // The extractor already rebuilt MathML from a limited vocabulary.
      if (tag === 'math') return el.outerHTML;
      if (tag === 'img') {
        const alt = text(el.alt);
        const url = destination(el.getAttribute('src') || '', true);
        return url ? '![' + alt + '](' + url + ')' : alt;
      }
      const value = contents(el);
      const trimmed = value.trim();
      if (!trimmed) return value;
      if (/^h[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + singleLine(trimmed);
      if (tag === 'a') {
        const url = destination(el.getAttribute('href') || '');
        return url ? '[' + singleLine(value) + '](' + url + ')' : value;
      }
      if (tag === 'blockquote' || tag === 'aside' || el.classList.contains('folio-note'))
        return trimmed.replace(/^/gm, '> ');
      if (tag === 'details') return '<details>\n' + trimmed + '\n\n</details>';
      if (tag === 'summary') return '<summary>' + singleLine(trimmed) + '</summary>';
      if (tag === 'sup' || tag === 'sub' || tag === 'mark') return '<' + tag + '>' + value + '</' + tag + '>';
      if (tag === 'q') return '“' + value + '”';
      const marker = { b: '**', strong: '**', i: '*', em: '*', s: '~~', del: '~~', dt: '**' }[tag];
      if (marker) return value.replace(trimmed, () => marker + trimmed + marker);
      return value;
    }

    const title = article.querySelector(':scope > h1');
    const variant = mode === 'translated' ? '.folio-translation' : '.folio-original';
    const name = (title.querySelector(variant) || title).textContent;
    const source = article.querySelector(':scope > .kicker a');
    const meta = Array.from(article.querySelectorAll(':scope > .meta > span:not(:last-child)'), (span) =>
      text(span.textContent)
    );
    if (source) {
      // The address bar may include a private query or fragment.
      const url = destination(source.href.split(/[?#]/, 1)[0]);
      if (url) meta.unshift('[' + text(source.textContent) + '](' + url + ')');
    }
    const sections = [element(title), meta.join(' · '), contents(body).trim()];
    return { filename: filename(name, mode), markdown: sections.filter(Boolean).join('\n\n') + '\n' };
  }

  globalThis.FolioMarkdown = Object.freeze({ exportArticle });
})();
