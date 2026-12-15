// Sandaran hos statik (cth. GitHub Pages): pelayan kita menyuntik partials di sisi
// pelayan, tetapi hos statik tidak. Modul ini menggantikan komen <!--HEADER--> dsb.
// dengan kandungan partials sebenar. Dimuat SEBELUM app.js/chatbot.js.
const FILES = { HEADER: 'header', FOOTER: 'footer', CHAT: 'chat' };

if (!document.querySelector('#topbar')) {
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
  const tokens = [];
  while (walker.nextNode()) {
    const key = walker.currentNode.data.trim();
    if (FILES[key]) tokens.push([walker.currentNode, FILES[key]]);
  }
  const fetchText = async url => {
    try {
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000));
      const r = await Promise.race([fetch(url), timeout]);
      return r.ok ? await r.text() : '';
    } catch { return ''; }
  };
  await Promise.all(tokens.map(async ([node, name]) => {
    const html = await fetchText(`partials/${name}.html`);
    if (!html) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    node.replaceWith(tpl.content.cloneNode(true));
  }));
}
