// Pintu masuk tunggal halaman awam & akaun.
// 1) Suntik shell kongsi (layout.js)  2) UI kongsi  3) Semak sesi  4) Modul halaman.
await import('./layout.js?v=20261216at');
const ui = await import('./ui.js?v=20261216at');
ui.initShell();
const monitor = await import('./monitor.js?v=20261216at');
monitor.installMonitor();
await import('./bulletin.js?v=20261216at');
await import('./prayer.js?v=20261216at');

// Segarkan label nav (Log masuk / Akaun · Nama) jika ada sesi tersimpan.
const auth = await import('./auth.js?v=20261216at');
auth.fetchMe().catch(() => {});

const page = document.body.dataset.page || 'site';
if (page !== 'site') {
  try {
    await import(`./${page}.js?v=20261216at`);
  } catch (err) {
    console.error(`Modul halaman "${page}" gagal dimuatkan:`, err);
  }
} else {
  try { await import('./site.js?v=20261216at'); }
  catch (err) { console.error('Modul kandungan gagal dimuatkan:', err); }
}

// Pembantu chat hanya dimuatkan jika panel wujud pada halaman ini.
if (document.querySelector('#chat-fab')) {
  try { await import('./chat.js?v=20261216at'); } catch (err) { console.error('Chat gagal dimuatkan:', err); }
}
