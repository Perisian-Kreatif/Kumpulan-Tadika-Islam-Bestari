/* Tema admin ikut pilihan tersimpan — dijalankan awal untuk elak flash tema salah. */
(function () {
  try {
    var t = localStorage.getItem('bestariAdminTheme');
    if (['dark', 'light', 'red'].indexOf(t) > -1) document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* kekal lalai light */ }
})();
