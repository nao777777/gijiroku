// オフラインでも開けるようにし、このサイト以外への通信をすべて止める。
const V = 'gijiroku-app-4', FILES = ['./', 'index.html', 'style.css', 'app.js', 'minutes.js', 'export.js', 'importer.js', 'vendor/mediabunny.js', 'voice.js', 'vendor/ort.js', 'vendor/ort-loader.js', 'vendor/ort.wasm', 'engine.js', 'recorder-worklet.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png', 'vendor/sherpa.js', 'vendor/asr.js', 'vendor/vad.js', 'vendor/speaker-diarization.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gijiroku-app-') && k !== V).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.protocol === 'blob:' || u.protocol === 'data:') return;
  if (u.origin !== location.origin) return e.respondWith(new Response('blocked', { status: 403 }));
  if (e.request.method !== 'GET') return e.respondWith(new Response('blocked', { status: 403 }));
  if (u.pathname.includes('/models/')) return;                         // モデルは engine.js が保存する
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(s => s.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
