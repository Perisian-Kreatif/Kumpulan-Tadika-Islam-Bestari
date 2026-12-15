// Peta Sistem — hanya suis tema (Gelap/Cerah/Merah), sama seperti panel admin.
const btns = document.querySelectorAll('[data-theme-btn]');
const applyTheme = t => {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('bestariAdminTheme', t); } catch {}
  btns.forEach(b => {
    const on = b.dataset.themeBtn === t;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
  });
};
btns.forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.themeBtn)));
applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
