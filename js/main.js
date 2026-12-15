// Pintu masuk tunggal — import DINAMIK berurutan: layout selesai dahulu,
// baru app & chatbot (di hos statik seperti GitHub Pages).
await import('./layout.js');
await import('./app.js');
await import('./chatbot.js');
