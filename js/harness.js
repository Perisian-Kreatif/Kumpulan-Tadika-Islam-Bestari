// Harness statik: elak borang contoh menghantar/reload halaman.
document.querySelectorAll('form').forEach(f => f.addEventListener('submit', e => e.preventDefault()));
