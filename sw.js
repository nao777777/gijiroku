// オフラインでも開けるようにし、このサイト以外への通信をすべて止める。
const V = 'gijiroku-app-c8a425cb7c', MODELS = 'gijiroku-models-2', FILES = ['./', 'index.html', 'style.css', 'app.js', 'minutes.js', 'export.js', 'importer.js', 'vendor/mediabunny.js', 'voice.js', 'vendor/ort.js', 'vendor/ort-loader.js', 'engine.js', 'recorder-worklet.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png', 'vendor/sherpa.js', 'vendor/asr.js', 'vendor/vad.js', 'vendor/speaker-diarization.js'];
// 更新は、一式がそろってから次に開いたときに切り替える（新旧のファイルを混ぜない）
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^gijiroku-(app|models)-/.test(k) && k !== V && k !== MODELS).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.protocol === 'blob:' || u.protocol === 'data:') return;
  if (u.origin !== location.origin) return e.respondWith(new Response('blocked', { status: 403 }));
  if (e.request.method !== 'GET') return e.respondWith(new Response('blocked', { status: 403 }));
  if (u.pathname.includes('/models/')) return;                         // モデルは engine.js が保存する
  if (/\.wasm$/.test(u.pathname)) return;                                // これも engine.js が保存する
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? c.match('index.html') : null) || fetch(e.request))));
});
