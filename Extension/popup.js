'use strict';
const api = globalThis.browser || globalThis.chrome,
  $ = (id) => document.getElementById(id);
const active = () => api.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab);
function note(msg) {
  $('alert').hidden = !msg;
  $('alert').textContent = msg;
}
async function openTab(query = '') {
  await api.tabs.create({ url: api.runtime.getURL('reader.html') + query });
  window.close();
}
async function capture() {
  const tab = await active();
  if (!tab || (tab.url && !/^https?:/i.test(tab.url)))
    return note('请在普通网页中使用。也可以手动粘贴文章。');
  const target = { tabId: tab.id };
  let data;
  try {
    // Only run on a user-selected tab, never the host page's JavaScript world.
    const read = async () => {
      await api.scripting.executeScript({ target, files: ['extract.js'] });
      const rows = await api.scripting.executeScript({
        target,
        func: () => {
          const page = globalThis.FolioExtract.extract(document);
          page.url = location.href;
          return page;
        },
      });
      return rows?.[0]?.result;
    };
    try {
      data = await read();
    } catch (err) {
      if (!tab.isInReaderMode) throw err;
    }
    if (!data?.content && tab.isInReaderMode) {
      await api.tabs.toggleReaderMode(tab.id);
      data = await read();
    }
  } catch {
    return note('无法读取此页。请允许页间访问当前网站，在原网页重试，或使用「粘贴文章」。');
  }
  if (!data?.content) return note('未找到可读正文。请等待页面加载，或改用「粘贴文章」。');
  if (!api.storage.session) return note('此版本不支持临时存储，请更新 Safari。');
  const key = 'read-' + crypto.randomUUID();
  try {
    const old = await api.storage.session.get('pending');
    if (old.pending?.expires < Date.now()) await api.storage.session.remove(old.pending.key);
    await api.storage.session.set({
      [key]: { ...data, source: tab.id },
      pending: { key, expires: Date.now() + 120000 },
    });
  } catch {
    return note('这篇文章超出临时存储限制。可复制所需段落，使用「粘贴文章」。');
  }
  try {
    await openTab('?id=' + key);
  } catch (error) {
    await api.storage.session.remove(key);
    throw error;
  }
}
function wire(id, action) {
  $(id).onclick = async () => {
    const button = $(id);
    if (button.disabled) return;
    note('');
    button.disabled = true;
    try {
      await action();
    } catch {
      note('未能打开阅读页，请重试。');
    } finally {
      button.disabled = false;
    }
  };
}
wire('native', async () => {
  const tab = await active();
  try {
    await api.tabs.toggleReaderMode(tab.id);
    window.close();
  } catch {
    note('Safari 未能切换阅读器。此页可能不受支持，可以试试增强阅读。');
  }
});
wire('open', capture);
wire('demo', () => openTab());
wire('paste', () => openTab('?paste'));
active()
  .then((tab) => {
    $('title').textContent = tab?.title || '当前网页';
    if (!api.tabs.toggleReaderMode) $('native').hidden = true;
    if (tab?.isInReaderMode) $('nativeLabel').textContent = '退出 Safari 阅读器';
    // Explicit toolbar invocation only. No content/background listeners.
    // Avoid the second click on tutorial pages. Native Reader stays available.
    if (
      !tab?.isInReaderMode &&
      /^https:\/\/(?:www\.)?learncpp\.com\/cpp-tutorial\/[^/?#]+/i.test(tab?.url || '')
    ) {
      const enter = async () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', enter);
        const prefs = await api.storage.local.get('lessonQuick');
        const current = await active();
        if (current?.id === tab.id && current?.url === tab.url && prefs.lessonQuick !== false) {
          $('open').querySelector('small').textContent = '正在整理本课…';
          await $('open').onclick();
          $('open').querySelector('small').textContent = '保留原文样式 · 双语翻译';
        }
      };
      if (document.visibilityState === 'visible') return enter();
      document.addEventListener('visibilitychange', enter);
    }
    $('open').focus();
  })
  .catch(() => note('请在文章标签页中重新打开页间。'));
