/* Folio | Standalone article selection and reconstruction.
 * Source nodes, event handlers, selectors and style sheets never cross into the reader.
 * All output is created on a template's inert ownerDocument, not on the source page.
 */
(() => {
  'use strict';
  const tags = (words) => new Set(words.split(/\s+/));
  const containers = tags('body article main section div td blockquote');
  const blocks = tags(
    'article main div section footer header aside address p h1 h2 h3 h4 h5 h6 hr pre blockquote figure figcaption ol ul li dl dt dd table details summary'
  );
  const html = tags(
    'section div aside address p h1 h2 h3 h4 h5 h6 hr pre blockquote figure figcaption ol ul li dl dt dd table caption colgroup col thead tbody tfoot tr td th details summary a abbr b bdi bdo br cite code data del dfn em i ins kbd mark q ruby rp rt s samp small span strong sub sup time u var wbr'
  );
  const skip = tags(
    'script style link meta head base noscript iframe object embed portal frame frameset video audio canvas template nav menu dialog button input select textarea datalist form option meter progress track source map area'
  );
  const math = tags(
    'math semantics mrow mi mn mo ms mtext mspace mfrac msqrt mroot mstyle merror mpadded mphantom mfenced menclose msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mlabeledtr mtr mtd maligngroup malignmark'
  );
  const mathNS = 'http://www.w3.org/1998/Math/MathML';
  const svgNS = 'http://www.w3.org/2000/svg';
  const shapes = tags('svg g rect line circle polyline polygon path ellipse text tspan title desc');
  const unwanted =
    /(?:^|\s|[-_])(?:ad(?:s|vert|vertising|vertisement|slot)?|comments?|related|recommended|recommendations?|cookie|newsletter|subscribe|share|sharing|social|pagination|breadcrumb[s]?|sidebar|site-footer|site-header|masthead|menu|navbar|toolbar|print-button|copy-button|sr-only|visually-hidden)(?:$|\s|[-_])/i;
  // Reject ad infrastructure before scoring the article. Never treat a code
  // block as an ad simply because the publisher used the word "code".
  const placements = [
    '[data-ad-slot]',
    '[data-ad-client]',
    '[data-ad-unit]',
    '[data-ez-ph-id]',
    '.adsbygoogle',
    '.cf_monitor',
    '.adthrive-ad',
    '.ez-video-wrap',
    '.ezoic-ad',
    '[id^="ezoic-pub-ad-"]',
    '[id^="google_ads_"]',
    '[id^="div-gpt-ad"]',
    '[aria-label="Advertisement" i]',
    '[aria-label="Sponsored content" i]',
    '[aria-label="广告"]',
    '.advertorial',
    '.advertisement',
    '.advertising',
    '.ad-container',
    '.ad-placeholder',
    '.ad-wrapper',
    '.adunit',
    '.adbox',
    '.sponsored-content',
    '.sponsored-post',
    '.sponsored-link',
    '.sponsor-banner',
    '.OUTBRAIN',
    '[id^="taboola-"]',
    '.taboola',
    '.ad-banner',
  ].join(',');
  const courseChrome =
    '.prevnext,.prevnext-inline,.nav-button,.entry-meta,.entry-utility,.solution_link_show,.hint_link_show,.line-numbers-rows,.code-toolbar > .toolbar,.cpp-ad,.wpdiscuz,.wpd-thread-wrapper';
  const isPromotion = (e) => {
    if (!/^(p|span|div|aside|small|ins)$/.test(e.localName) || e.childElementCount > 3) return false;
    if (e.firstElementChild && e.querySelector('p,ul,ol,pre,table,figure,math')) return false;
    const text = content(e);
    if (!text || text.length > 380) return false;
    return (
      /^(?:advertisement|sponsored (?:content|links)|ad choices|广告|赞助广告)\s*[:：]?$/i.test(text) ||
      /(?:please|consider|kindly|support (?:us|this site)).{0,75}(?:disabl(?:e|ing)|turn(?:ing)? off|paus(?:e|ing)|deactivat(?:e|ing)).{0,30}ad[- ]?block/i.test(
        text
      ) ||
      /^(?:finally,?\s+one small nag:?.{0,80}ad-supported|this site is free because it is ad-supported)\b/i.test(
        text
      )
    );
  };
  const contentHint =
    /(?:^|\s|[-_])(?:article[-_]?body|article[-_]?content|post[-_]?(?:content|body)|entry[-_]?content|story[-_]?(?:content|body)|prose|markdown[-_]body|mw-parser-output|rich_media_content|js_content|main[-_]?content|readme|正文)(?:$|\s|[-_])/i;
  const noteHint = /\b(?:note|admonition|notice|warning|important|infobox|callout|tip|caution|alert)\b/i;
  const footHint = /(?:^|\s|[-_])(?:footnotes?|endnotes?|references)(?:$|\s|[-_])/i;
  const bySelector =
    '[rel="author"],[itemprop="author"],.byline,.author-name,.post-author,.article-author,.author';
  const dateSelector = 'time[datetime],[itemprop="datePublished"],.published,.post-date,.article-date';
  const attr = (e, k) => Element.prototype.getAttribute.call(e, k) || '';
  const hints = (e) => (attr(e, 'id') + ' ' + attr(e, 'class')).slice(0, 512);
  const tidy = (v) =>
    String(v || '')
      .replace(/\s+/g, ' ')
      .trim();
  const content = (e) => tidy(e && e.textContent);
  const short = (s, n = 200) => tidy(s).slice(0, n);
  const named = (e, name) => e && e.localName === name;
  const heading = (e) => /^h[1-6]$/.test(e.localName);
  const language = (s) => (/^[a-zA-Z]{2,8}(?:-[\w]{1,12}){0,5}$/.test(s) ? s : '');
  const direction = (s) => (/^(?:ltr|rtl|auto)$/.test(s) ? s : '');
  const numeric = (v, max = 10000) => /^\d{1,6}$/.test(v) && +v > 0 && +v <= max;
  const rgb = (s) => /^rgba?\(\s*\d{1,3},\s*\d{1,3},\s*\d{1,3}(?:,\s*(?:0?\.\d+|1))?\s*\)$/.test(s);
  const norm = (s) =>
    tidy(s)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\s]/gu, '');
  const notText = (e) =>
    [
      'navigation',
      'banner',
      'search',
      'dialog',
      'menu',
      'menubar',
      'toolbar',
      'button',
      'contentinfo',
    ].includes(attr(e, 'role'));
  const isNote = (e) => footHint.test(hints(e)) || attr(e, 'role') === 'doc-endnotes';
  const isTeX = (e) => named(e, 'script') && /^math\/tex(?:\s*;|$)/i.test(attr(e, 'type'));
  const inCode = (e) => e.closest('pre,code,kbd,samp') !== null;
  const sameDoc = (href) => href.split('#', 1)[0];
  function absolute(raw, base, link = false) {
    if (!raw || raw.length > 16384) return '';
    try {
      const u = new URL(raw, base);
      if (u.username || u.password) return '';
      if (/^https?:$/.test(u.protocol) && u.hostname) return u.href;
      if (link && u.protocol === 'mailto:' && !u.search && !/%0[ad]/i.test(u.href)) return u.href;
    } catch (_) {
      /* malformed or unavailable base URL */
    }
    return '';
  }

  function extract(doc = document, { selection = false } = {}) {
    const body = doc.body;
    if (!body)
      return {
        title: '',
        byline: '',
        site: '',
        lang: '',
        dir: '',
        excerpt: '',
        published: '',
        content: '',
      };
    const view = doc.defaultView;
    const css = new WeakMap();
    const style = (e) => {
      if (!e) return null;
      if (!css.has(e)) css.set(e, view ? view.getComputedStyle(e) : e.style);
      return css.get(e);
    };
    const hostname = (() => {
      try {
        return new URL(doc.URL).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    // A lesson's own articleBody is more reliable than a text-density vote
    // over user comments, related links and dynamically injected widgets.
    const courseBody = doc.querySelector(
      'article .entry-content[itemprop="articleBody"],.entry-content[itemprop="articleBody"],article .entry-content,[itemprop="articleBody"]'
    );
    const course =
      /(^|\.)learncpp\.com$/.test(hostname) ||
      !!(courseBody || body).querySelector('.cpp-section,.cpp-quiz-question,.cpp-note-title');
    const lesson = course ? courseBody : null;
    // Open.Video / Humix inject a new player after the article is loaded.
    // Its playlist titles, thumbnails and buttons can live outside the iframe.
    // Exclude the containing placement, not just the player element; never
    // discard a mixed lesson container that also holds instructional blocks.
    const insertedVideos = new WeakSet();
    if (course) {
      const area = lesson || body;
      const medium =
        'a[href],iframe[src],video[src],source[src],img[src],[id*="humix" i],[class*="humix" i],[class*="open-video" i],[id*="open-video" i], [data-humix-player], [class*="videonest" i]';
      for (const marker of area.querySelectorAll(medium)) {
        if (inCode(marker)) continue;
        const explicit =
          /humix|open-video|videonest/i.test(hints(marker)) || marker.hasAttribute('data-humix-player');
        const src = attr(marker, 'href') || attr(marker, 'src');
        if (
          !explicit &&
          !/^(?:https?:)?\/\/(?:[\w.-]+\.)?(?:open\.video|humix\.com|humix\.video|videonest\.com)(?:[/?#:]|$)/i.test(
            src
          )
        )
          continue;
        let container = marker;
        for (let p = marker.parentElement; p && p !== area; p = p.parentElement) {
          if (
            !p.matches('div,figure,span,aside,section,a') ||
            p.matches('.cpp-section,.cpp-note,.entry-content') ||
            p.querySelector(
              '.cpp-section,.cpp-quiz-question,.cpp-note,pre,code,math,table,blockquote,h1,h2,h3'
            ) ||
            (p.querySelector('p') && !/humix|open-video|videonest/i.test(hints(p)))
          )
            break;
          container = p;
        }
        insertedVideos.add(container);
      }
    }
    function disclosure(e) {
      if (!course || !e.matches('div.wpsolution,div.wphint')) return '';
      const controls = e.previousElementSibling;
      const hint = e.classList.contains('wphint');
      const selector = hint ? '.hint_link_show' : '.solution_link_show';
      if (!controls || !(controls.matches(selector) || controls.querySelector(selector))) return '';
      return hint ? '查看提示' : '查看解答';
    }
    const keep = new WeakMap();
    function accepted(e) {
      if (keep.has(e)) return keep.get(e);
      const tag = e.localName;
      const hint = hints(e);
      let ok =
        !skip.has(tag) && !notText(e) && !e.hasAttribute('hidden') && attr(e, 'aria-hidden') !== 'true';
      if (ok && unwanted.test(hint) && !inCode(e) && !isNote(e) && !contentHint.test(hint)) ok = false;
      if (ok && !inCode(e)) {
        if (insertedVideos.has(e) || e.matches(placements) || (course && e.matches(courseChrome)))
          ok = false;
        else if (
          e.matches('.code-block') &&
          !e.querySelector('pre,code,math') &&
          (e.querySelector(placements) || (course && /(?:^|\s)code-block-\d+(?:\s|$)/.test(hint)))
        )
          ok = false;
        else if (!e.closest('pre,code') && isPromotion(e)) ok = false;
      }
      if (ok && tag !== 'math' && tag !== 'svg' && !inCode(e) && !disclosure(e)) {
        const s = style(e);
        if (s && (s.display === 'none' || s.visibility === 'hidden' || s.contentVisibility === 'hidden'))
          ok = false;
      }
      keep.set(e, ok);
      return ok;
    }

    // A weighted vote by visible text, decaying through its ancestors. Semantic
    // article roots beat narrow wrappers, but long menus and feeds do not.
    const scores = new Map();
    const candidate = (e) => {
      if (!scores.has(e)) scores.set(e, { text: 0, linked: 0, figures: 0 });
      return scores.get(e);
    };
    candidate(body);
    let seen = 0;
    function collect(n, depth, link) {
      if (depth > 85 || ++seen > 85000) return;
      const isText = n.nodeType === 3;
      const graphic = !isText && ['img', 'math', 'svg'].includes(n.localName);
      if (!isText) {
        if (n.nodeType !== 1 || !accepted(n)) return;
        if (!graphic) {
          for (let child = n.firstChild; child && seen < 85000; child = child.nextSibling)
            collect(child, depth + 1, link || named(n, 'a'));
          return;
        }
      }
      const value = graphic ? '' : tidy(n.nodeValue);
      if (!graphic && !value) return;
      let vote = graphic
        ? 24
        : value.length + Math.min(25, (value.match(/[。？！；，,.;:?!]/g) || []).length * 2);
      let count = 0;
      for (let e = n.parentElement; e && e !== doc.documentElement && count < 15; e = e.parentElement) {
        if (!containers.has(e.localName) && attr(e, 'role') !== 'main') continue;
        const s = candidate(e);
        if (graphic) s.figures += vote;
        else if (link) s.linked += vote;
        else s.text += vote;
        ++count;
        vote *= 0.86;
      }
    }
    if (!lesson || !accepted(lesson)) collect(body, 0, false);
    let root = body,
      best = -1;
    for (const [e, s] of scores) {
      const strong = contentHint.test(hints(e)) || attr(e, 'itemprop') === 'articleBody';
      let bonus = named(e, 'article')
        ? 2.7
        : strong
          ? 2.3
          : named(e, 'main') || attr(e, 'role') === 'main'
            ? 1.65
            : 1;
      if (e === body) bonus = 0.79;
      if (named(e, 'td') || named(e, 'blockquote') || (named(e, 'section') && isNote(e))) bonus *= 0.42;
      const score =
        (bonus * (s.text + 0.07 * s.linked + Math.min(200, s.figures))) / (1 + s.linked / (80 + s.text));
      if (score > best) {
        root = e;
        best = score;
      }
    }
    // Favor one containing story when the winning node is a narrow child.
    const article = root.closest('article');
    if (
      article &&
      !root.matches('article') &&
      article.querySelectorAll('article').length === 0 &&
      !contentHint.test(hints(root))
    )
      root = article;

    if (lesson && accepted(lesson)) root = lesson;
    if (selection) root = body; // Already selected in Safari Reader. Keep the complete selection.
    const scope = root.closest('article,main,[role="main"]') || body;
    const first = (selector) => {
      for (const container of new Set([root, scope, body])) {
        for (const el of container.querySelectorAll(selector)) {
          if (!content(el) && !attr(el, 'content') && !attr(el, 'datetime')) continue;
          let visible = true;
          for (let p = el; p && p !== container; p = p.parentElement) {
            if (!accepted(p) && !(course && p.matches('header .entry-meta'))) {
              visible = false;
              break;
            }
          }
          if (visible) return el;
        }
      }
      return null;
    };
    const meta = (...keys) => {
      for (const key of keys) {
        const element = doc.querySelector(
          'meta[property="' + key + '"],meta[name="' + key + '"],meta[itemprop="' + key + '"]'
        );
        if (element && tidy(element.content)) return tidy(element.content);
      }
      return '';
    };
    const headline =
      first('h1') || first('[itemprop="headline"],.article-title,.post-title,#activity-name');
    const title = short(
      content(headline) || meta('og:title', 'twitter:title', 'headline') || doc.title,
      450
    );
    const author = first(bySelector),
      date = first(dateSelector);
    const byline = short(
      meta('author', 'article:author:name') ||
        (author && content(author).length <= 160 ? content(author) : ''),
      160
    );
    const published = short(
      meta('article:published_time', 'datePublished', 'date', 'pubdate') ||
        (date && (attr(date, 'datetime') || attr(date, 'content') || content(date))),
      100
    );
    let host = '';
    try {
      host = new URL(doc.URL).hostname.replace(/^www\./, '');
    } catch (_) {}
    const site = short(
      (course && /(^|\.)learncpp\.com$/.test(hostname) ? 'Learn C++' : '') ||
        meta('og:site_name', 'application-name') ||
        host,
      120
    );
    const lang = language(
      attr(root.closest('[lang]') || doc.documentElement, 'lang') || meta('og:locale').replace('_', '-')
    );
    const dir =
      direction(attr(root.closest('[dir]') || doc.documentElement, 'dir')) ||
      (/^(ar|fa|he|ur|ps)(-|$)/i.test(lang) ? 'rtl' : 'auto');
    const out = doc.createElement('template').content.ownerDocument;
    const box = out.createElement('div');
    const refs = new Map(),
      linked = new Set();
    const ref = (name) => {
      if (!refs.has(name)) refs.set(name, 'folio-ref-' + (refs.size + 1));
      return refs.get(name);
    };
    const anchors = new Set();
    function attachId(src, dst) {
      const id = attr(src, 'id') || (named(src, 'a') && attr(src, 'name'));
      if (id && id.length <= 512 && !anchors.has(id)) {
        dst.id = ref(id);
        anchors.add(id);
      }
    }
    function link(src, dst) {
      const raw = attr(src, 'href').trim();
      const href = absolute(raw, doc.baseURI, true);
      if (raw[0] === '#' || (href && href.includes('#') && sameDoc(href) === sameDoc(doc.URL))) {
        let id = (raw[0] === '#' ? raw : href).split('#').slice(1).join('#');
        try {
          id = decodeURIComponent(id);
        } catch (_) {}
        if (id && id.length <= 512 && (doc.getElementById(id) || doc.getElementsByName(id).length)) {
          dst.setAttribute('href', '#' + ref(id));
          linked.add(id);
          return;
        }
      }
      if (href) {
        dst.setAttribute('href', href);
        dst.setAttribute('rel', 'noopener noreferrer');
        dst.setAttribute('target', '_blank');
      }
    }

    let imageBudget = 3200000;
    function image(src) {
      const w = attr(src, 'width'),
        h = attr(src, 'height');
      if ((numeric(w) && +w <= 2) || (numeric(h) && +h <= 2)) return null;
      const srcset = attr(src, 'data-srcset') || attr(src, 'srcset');
      const sources = !/data:/i.test(srcset)
        ? srcset
            .split(',')
            .slice(-12)
            .reverse()
            .map((s) => s.trim().split(/\s/)[0])
        : [];
      const candidates = [
        attr(src, 'data-original'),
        attr(src, 'data-src'),
        attr(src, 'data-lazy-src'),
        attr(src, 'data-actualsrc'),
        attr(src, 'data-original-src'),
        ...(attr(src, 'data-srcset') ? sources : []),
        src.currentSrc,
        ...sources,
        attr(src, 'src'),
      ];
      const dst = out.createElement('img');
      for (const item of candidates) {
        if (!item) continue;
        if (
          item.length <= imageBudget &&
          /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[\da-z+/]+=*$/i.test(item)
        ) {
          imageBudget -= item.length;
          dst.setAttribute('src', item);
          break;
        }
        const url = absolute(item, doc.baseURI);
        if (url.startsWith('https:') || (url.startsWith('http:') && /^http:/.test(doc.URL))) {
          dst.setAttribute('src', url);
          break;
        }
      }
      const alt = short(attr(src, 'alt') || attr(src, 'aria-label'), 800);
      if (!dst.hasAttribute('src')) return alt ? out.createTextNode(alt) : null;
      dst.setAttribute('alt', alt);
      dst.setAttribute('loading', 'lazy');
      dst.setAttribute('decoding', 'async');
      dst.setAttribute('referrerpolicy', 'no-referrer');
      if (numeric(w)) dst.setAttribute('width', w);
      if (numeric(h)) dst.setAttribute('height', h);
      return dst;
    }

    // Only enumerated computed values are admitted. No style strings, classes,
    // font URLs, positioning, selectors or CSS functions from the page are copied.
    function paint(src, dst, callout) {
      const tag = dst.localName;
      if (['br', 'wbr', 'hr', 'col', 'colgroup'].includes(tag)) return;
      const s = style(src),
        p = style(src.parentElement);
      if (!s || !p) return;
      // Keep emphasis and code highlighting. Page-shell backgrounds, original
      // margins and tutorial callout fills must not mask the selected theme.
      if (course && !inCode(src) && (blocks.has(tag) || src.matches('.cpp-note-title'))) return;
      const t = dst.style;
      const bg = s.backgroundColor;
      if (rgb(bg) && bg !== p.backgroundColor && !['section', 'table', 'figure', 'details'].includes(tag)) {
        t.backgroundColor = bg;
        if (rgb(s.color) && /^rgb\(/.test(bg)) t.color = s.color;
      }
      if (s.color !== p.color && rgb(s.color) && tag !== 'a') {
        const [r, g, b] = s.color.match(/\d+/g).map(Number);
        if (Math.max(r, g, b) - Math.min(r, g, b) > 12 || inCode(src) || src.style.color) t.color = s.color;
      }
      if (
        s.fontWeight !== p.fontWeight &&
        (Number(s.fontWeight) >= 550 || s.fontWeight === 'bold') &&
        !heading(dst)
      )
        t.fontWeight = s.fontWeight;
      if (s.fontStyle !== p.fontStyle && /^(italic|oblique)$/.test(s.fontStyle)) t.fontStyle = s.fontStyle;
      if (s.fontVariantCaps === 'small-caps') t.fontVariantCaps = 'small-caps';
      if (['underline', 'line-through', 'overline'].includes(s.textDecorationLine) && tag !== 'a')
        t.textDecorationLine = s.textDecorationLine;
      if (['sub', 'super'].includes(s.verticalAlign)) t.verticalAlign = s.verticalAlign;
      const em = parseFloat(s.fontSize) || 16;
      if (tag === 'span' && !inCode(src)) {
        const ratio = em / (parseFloat(p.fontSize) || 16);
        if (Math.abs(ratio - 1) > 0.08)
          t.fontSize = Math.max(0.75, Math.min(2.75, ratio)).toFixed(2) + 'em';
        const spacing = parseFloat(s.letterSpacing);
        if (spacing > 0 && s.letterSpacing !== p.letterSpacing)
          t.letterSpacing = Math.min(0.4, spacing / em).toFixed(3) + 'em';
        if (s.fontFamily !== p.fontFamily && /monospace|courier|consolas|menlo/i.test(s.fontFamily))
          t.fontFamily = 'ui-monospace, monospace';
      }
      if (tag === 'p' && parseFloat(s.textIndent) > 0 && /^\d+(?:\.\d+)?px$/.test(s.textIndent))
        t.textIndent = Math.min(4, parseFloat(s.textIndent) / em).toFixed(2) + 'em';
      if (
        (tag === 'ol' || tag === 'ul') &&
        /^(?:circle|square|decimal-leading-zero|lower-roman|upper-roman|lower-alpha|upper-alpha|cjk-ideographic|simp-chinese-informal|trad-chinese-informal)$/.test(
          s.listStyleType
        )
      )
        t.listStyleType = s.listStyleType;
      if (blocks.has(tag) || ['th', 'td', 'caption'].includes(tag)) {
        if (['center', 'right', 'justify', 'end'].includes(s.textAlign) && s.textAlign !== p.textAlign)
          t.textAlign = s.textAlign;
        if (['pre-wrap', 'pre-line', 'break-spaces'].includes(s.whiteSpace) && tag !== 'pre')
          t.whiteSpace = s.whiteSpace;
        if (
          (callout || tag === 'blockquote' || tag === 'p') &&
          s.borderLeftStyle !== 'none' &&
          rgb(s.borderLeftColor)
        ) {
          const size = Math.max(1, Math.min(6, parseFloat(s.borderLeftWidth) || 3));
          t.borderLeft = size + 'px solid ' + s.borderLeftColor;
        }
      }
    }

    // MathML is copied in its own namespace. Ignore HTML/TeX annotations and
    // foreign content; KaTeX's duplicate visual layer is intentionally omitted.
    let formulaNodes = 0;
    function copyMath(n, depth = 0) {
      if (depth > 54 || ++formulaNodes > 30000) return null;
      if (n.nodeType === 3) return out.createTextNode(n.nodeValue);
      if (!math.has(n.localName)) return null;
      const dst = out.createElementNS(mathNS, n.localName);
      for (const key of [
        'display',
        'mathvariant',
        'stretchy',
        'fence',
        'form',
        'accent',
        'accentunder',
        'movablelimits',
        'largeop',
        'linethickness',
        'columnalign',
        'rowalign',
        'notation',
        'scriptlevel',
        'displaystyle',
        'lspace',
        'rspace',
        'width',
        'height',
        'depth',
      ]) {
        const value = attr(n, key);
        if (
          /^[\w .+-]{1,64}$/.test(value) &&
          !/^(width|height|depth|lspace|rspace|linethickness)$/.test(key)
        )
          dst.setAttribute(key, value);
        else if (/^\d(?:\.\d{1,5})?(?:em|ex|px|pt)?$/.test(value)) dst.setAttribute(key, value);
      }
      for (const child of n.childNodes) {
        const copy = copyMath(child, depth + 1);
        if (copy) dst.append(copy);
      }
      return dst;
    }
    const svgGeometry = tags(
      'x x1 x2 y y1 y2 dx dy cx cy r rx ry width height viewBox points d transform fill-opacity stroke-width stroke-opacity opacity stroke-dasharray font-size'
    );
    let vectorNodes = 0,
      vectorBytes = 0;
    function copySVG(n, depth = 0) {
      if (++vectorNodes > 5000 || vectorBytes > 480000 || depth > 25) return null;
      if (n.nodeType === 3) return out.createTextNode(n.nodeValue);
      if (n.namespaceURI !== svgNS || !shapes.has(n.localName)) return null;
      const dst = out.createElementNS(svgNS, n.localName);
      for (const { name, value } of n.attributes) {
        if (value.length > 80000) continue;
        if (
          (svgGeometry.has(name) &&
            /^[\w \t\r\n,+.()%\-]+$/.test(value) &&
            !/url|var|calc|attr/i.test(value)) ||
          ([
            'fill',
            'stroke',
            'stroke-linecap',
            'stroke-linejoin',
            'text-anchor',
            'fill-rule',
            'font-weight',
          ].includes(name) &&
            (/^(?:[a-zA-Z]{1,24}|#[\da-fA-F]{3,8})$/.test(value) || rgb(value)))
        ) {
          vectorBytes += value.length;
          dst.setAttribute(name, value);
        }
      }
      const s = style(n);
      for (const k of ['stroke', 'fill'])
        if (s && (s[k] === 'none' || rgb(s[k]))) dst.setAttribute(k, s[k]);
      for (const child of n.childNodes) {
        const copy = copySVG(child, depth + 1);
        if (copy) dst.append(copy);
      }
      return dst;
    }

    let nodes = 0,
      chars = 0;
    function append(n, parent, depth = 0) {
      if (depth > 80 || ++nodes > 64000 || chars > 1500000) return;
      if (n.nodeType === 3) {
        const value = n.nodeValue.slice(0, 1500000 - chars);
        if (value && (parent !== box || value.trim())) parent.append(out.createTextNode(value));
        chars += value.length;
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.localName;
      if (isTeX(n)) {
        const tex = out.createElement('code');
        tex.className = 'folio-math';
        tex.textContent = n.textContent.slice(0, 16000);
        parent.append(tex);
        return;
      }
      if (!accepted(n) || n === headline || (heading(n) && norm(content(n)) === norm(title))) return;
      if (
        (n === author && byline && content(n).length < 180) ||
        (n === date && published && n.closest('header,.byline,.meta,.post-meta,.article-meta'))
      )
        return;
      if (
        (tag === 'header' || tag === 'footer') &&
        !isNote(n) &&
        !n.querySelector('figure,img,blockquote,pre,p,ol,ul')
      )
        return;
      if (tag === 'img') {
        const img = image(n);
        if (img) {
          if (img.nodeType === 1) attachId(n, img);
          parent.append(img);
        }
        return;
      }
      const hint = hints(n);
      if (
        tag === 'math' ||
        tag === 'mjx-container' ||
        /(?:^|\s)(?:katex(?:-display)?|MathJax(?:_Display)?)(?:\s|$)/.test(hint)
      ) {
        const equation = tag === 'math' ? n : n.querySelector('math');
        if (equation) {
          const m = copyMath(equation);
          if (m) {
            m.setAttribute('class', 'folio-math');
            if (/katex-display|MathJax_Display/.test(hint) || attr(n, 'display') === 'true')
              m.setAttribute('display', 'block');
            attachId(n, m);
            parent.append(m);
          }
          return;
        }
      }
      if (tag === 'svg') {
        const w = attr(n, 'width'),
          h = attr(n, 'height');
        if (numeric(w) && +w < 32 && numeric(h) && +h < 32) return;
        const svg = copySVG(n);
        if (svg && svg.childElementCount) {
          svg.setAttribute('class', 'folio-figure');
          if (attr(n, 'aria-label')) svg.setAttribute('aria-label', short(attr(n, 'aria-label')));
          parent.append(svg);
        }
        return;
      }
      if (n.namespaceURI !== null && n.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
      let target = html.has(tag) ? tag : blocks.has(tag) || style(n)?.display === 'block' ? 'div' : 'span';
      if (
        tag === 'div' &&
        !inCode(n) &&
        n.childElementCount < 40 &&
        !Array.from(n.children).some((el) => blocks.has(el.localName) || !html.has(el.localName)) &&
        Array.from(n.childNodes).some((el) => el.nodeType === 3 && tidy(el.nodeValue).length > 25)
      )
        target = 'p';
      const reveal = disclosure(n);
      if (course && n.matches('p.cpp-section,div.cpp-section')) target = 'h2';
      if (course && n.matches('.cpp-quiz-question')) target = 'h3';
      if (reveal) target = 'details';
      const dst = out.createElement(target);
      if (reveal) {
        const summary = out.createElement('summary');
        summary.textContent = reveal;
        summary.setAttribute('translate', 'no');
        dst.append(summary);
      }
      attachId(n, dst);
      const sublang = language(attr(n, 'lang')),
        subdir = direction(attr(n, 'dir'));
      if (sublang) dst.setAttribute('lang', sublang);
      if (subdir) dst.setAttribute('dir', subdir);
      if (attr(n, 'translate').toLowerCase() === 'no' || n.classList.contains('notranslate'))
        dst.setAttribute('translate', 'no');
      if (attr(n, 'title')) dst.setAttribute('title', short(attr(n, 'title'), 350));
      if (target === 'a') link(n, dst);
      if (target === 'details' && n.hasAttribute('open')) dst.setAttribute('open', '');
      if (target === 'time') dst.setAttribute('datetime', short(attr(n, 'datetime'), 80));
      if (target === 'ol') {
        if (/^-?\d{1,6}$/.test(attr(n, 'start'))) dst.setAttribute('start', attr(n, 'start'));
        if (n.hasAttribute('reversed')) dst.setAttribute('reversed', '');
        if (/^[iIaA1]$/.test(attr(n, 'type'))) dst.setAttribute('type', attr(n, 'type'));
      }
      if (target === 'li' && /^-?\d{1,6}$/.test(attr(n, 'value')))
        dst.setAttribute('value', attr(n, 'value'));
      if (target === 'th' && /^(col|row|colgroup|rowgroup)$/.test(attr(n, 'scope')))
        dst.setAttribute('scope', attr(n, 'scope'));
      if (['th', 'td', 'col', 'colgroup'].includes(target))
        for (const key of ['colspan', 'rowspan', 'span'])
          if (numeric(attr(n, key), 500)) dst.setAttribute(key, attr(n, key));
      const label = n.matches('.cpp-note-title,.admonition-title,.note-title,.callout-title');
      const note =
        !label && (target === 'aside' || noteHint.test(hint)) && blocks.has(target) && !inCode(n);
      if (label) dst.classList.add('folio-note-title');
      if (note) {
        dst.classList.add('folio-note');
        if (course) {
          const tone = hint.match(/cpp-light(blue|green|purple|red|yellow|gray|grey)background/i)?.[1];
          if (tone) dst.classList.add('folio-' + tone.toLowerCase());
          if (/^Q[:.]/i.test(content(n.firstElementChild))) dst.classList.add('folio-qa');
        }
      }
      if (isNote(n) && blocks.has(target)) dst.classList.add('folio-footnotes');
      if (target === 'pre') dst.classList.add('folio-code');
      if (target === 'figure') dst.classList.add('folio-figure');
      if (target === 'code' || target === 'pre') {
        const syntax = hint.match(/(?:^|\s)(?:language|lang|highlight-source)-([a-z0-9_+#.-]{1,30})/i);
        if (syntax) dst.setAttribute('data-language', syntax[1]);
      }
      paint(n, dst, note);
      for (let child = n.firstChild; child && nodes < 64000 && chars < 1500000; child = child.nextSibling)
        append(child, dst, depth + 1);
      if (!dst.hasChildNodes() && !dst.id && !['br', 'hr', 'wbr', 'col', 'td', 'th'].includes(target))
        return;
      if (target === 'table') {
        const wrapper = out.createElement('div');
        wrapper.className = 'folio-table';
        wrapper.append(dst);
        parent.append(wrapper);
      } else parent.append(dst);
    }
    for (let n = root.firstChild; n; n = n.nextSibling) append(n, box);
    if (course) {
      // Remove blank ad spacers and coalesce interrupted lists without
      // changing code, figures, named anchors, or real paragraph boundaries.
      for (const e of [...box.querySelectorAll('p,div,span,a')].reverse()) {
        if (e.id || e.closest('pre,code,math,svg') || e.querySelector('img,math,svg,table,hr,pre,[id]'))
          continue;
        if (!content(e).replace(/[\u200b-\u200d\uFEFF]/g, '')) e.remove();
      }
      for (const list of box.querySelectorAll('ul')) {
        const prev = list.previousElementSibling;
        if (
          !prev ||
          prev.localName !== 'ul' ||
          list.id ||
          prev.getAttribute('style') !== list.getAttribute('style')
        )
          continue;
        let separated = false;
        for (let n = list.previousSibling; n && n !== prev; n = n.previousSibling)
          if (content(n)) {
            separated = true;
            break;
          }
        if (!separated) {
          prev.append(...list.childNodes);
          list.remove();
        }
      }
      // WordPress sometimes leaves a label as a bare text node after <br>.
      for (const n of [...box.childNodes]) {
        if (n.nodeType === 3 && tidy(n.nodeValue)) {
          const p = out.createElement('p');
          n.before(p);
          p.append(n);
        } else if (
          named(n, 'br') &&
          (!n.previousElementSibling || blocks.has(n.previousElementSibling.localName))
        )
          n.remove();
      }
      // Exclude a course endorsement only when its explicit label and the
      // following testimonial occur together. Do not drop teaching quotations.
      for (const lead of box.querySelectorAll('p')) {
        if (
          /^A testimonial from (?:a )?reader\b.{0,100}:$/i.test(content(lead)) &&
          named(lead.nextElementSibling, 'blockquote') &&
          !lead.nextElementSibling.querySelector('pre,code,math')
        ) {
          lead.nextElementSibling.remove();
          lead.remove();
        }
      }
    }
    // Some publishers put endnotes outside articleBody. Import only a referenced
    // endnote group, never arbitrary out-of-article fragments or navigation.
    const notes = new Set();
    for (const id of Array.from(linked).slice(0, 200)) {
      if (anchors.has(id)) continue;
      const target = doc.getElementById(id);
      const group = target?.closest(
        '[role="doc-endnotes"],.footnotes,.endnotes,.references,#footnotes,#endnotes,section[data-footnotes]'
      );
      if (group && !root.contains(group) && !group.contains(root) && !notes.has(group)) {
        notes.add(group);
        append(group, box);
      }
    }
    const available = new Set(Array.from(anchors, (id) => '#' + ref(id)));
    for (const a of box.querySelectorAll('a[href^="#"]'))
      if (!available.has(a.getAttribute('href'))) a.removeAttribute('href');
    const excerpt = short(
      meta('description', 'og:description', 'twitter:description') ||
        content(box.querySelector('p')) ||
        content(box),
      300
    );
    const readable = content(box) || box.querySelector('img,math,svg,table');
    return {
      title,
      tutorial: course,
      updated: course
        ? short(attr(scope.querySelector('time.updated[datetime]') || scope, 'datetime'), 40)
        : '',
      byline,
      site,
      lang,
      dir,
      excerpt,
      published,
      content: readable ? box.innerHTML.trim() : '',
    };
  }
  globalThis.FolioExtract = Object.freeze({ extract });
})();
