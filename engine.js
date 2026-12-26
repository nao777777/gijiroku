// 音声処理ワーカー。発話区間の検出・文字起こし・話者の区別を、すべてこの端末の中で行う。
// 通信するのは、同じ場所に置かれたモデルファイルの取得だけ。
'use strict';
// 画面側の通信制限（CSP）はワーカーに及ばないことがあるため、ここでも同じ場所からの受け取り以外を止める
{
  const real = self.fetch.bind(self), here = u => new URL(u, location.href).origin === location.origin || String(u).startsWith('blob:' + location.origin);
  const lock = (k, value) => { for (let o = self; o; o = Object.getPrototypeOf(o)) if (Object.hasOwn(o, k)) try { delete o[k]; } catch { /* 消せない場合は上書きする */ } Object.defineProperty(self, k, { value, writable: false, configurable: false }); };
  lock('fetch', (r, o = {}) => { const u = typeof r === 'string' || r instanceof URL ? String(r) : r.url, m = String(o.method || r.method || 'GET').toUpperCase(); return here(u) && m === 'GET' && !o.body ? real(u, { cache: o.cache || 'default', credentials: 'same-origin', referrerPolicy: 'no-referrer' }) : Promise.reject(new TypeError('blocked')); });
  for (const k of ['XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'BroadcastChannel', 'Worker']) if (k in self) lock(k, undefined);
}
importScripts('check.js', 'vendor/sherpa.js', 'vendor/asr.js', 'vendor/vad.js', 'vendor/speaker-diarization.js');
const SR = 16000, CACHE = 'gijiroku-models-2', WASM = '2.0.4-1', ORT = '1.22.0';
let M, vad, rec, model, fed = 0, queue = Promise.resolve();

// ver が同じ間は保存済みのものを使う。ver が null なら毎回新しいものを確かめ、つながらないときだけ保存済みを使う
async function get(url, onBytes, ver = null) {
  let store = null; const key = url + '?v=' + (ver ?? 0);
  try { store = await caches.open(CACHE); } catch { /* 保存できない環境 */ }
  if (ver == null) { try { const r = await fetch(url, { cache: 'no-cache' }); if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()); await store?.put(key, new Response(b)).catch(() => {}); return b; } } catch { /* 下で保存済みを使う */ } }
  try { const hit = await store?.match(key); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onBytes(b.length); return b; } } catch { /* 取り直す */ }
  for (let tries = 0; ; tries++) {
    let got = 0;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(url + ' ' + r.status);
      const parts = [], rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onBytes(value.length); }
      const b = new Uint8Array(got); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; }
      if (store) try { await store.put(key, new Response(b)); } catch { /* 保存できなくても続行 */ }
      return b;
    } catch (e) { onBytes(-got); if (tries >= 3) throw e; await new Promise(r => setTimeout(r, 1000 * 2 ** tries)); }
  }
}

// 配布時に縮めたファイルを元に戻す
const B85 = new Uint8Array(256); [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~'].forEach((c, i) => { B85[c.charCodeAt(0)] = i; });
function b85(t, size) {
  const o = new Uint8Array(t.length / 5 * 4);
  for (let i = 0, j = 0; i < t.length; i += 5, j += 4) { const v = (((B85[t[i]] * 85 + B85[t[i + 1]]) * 85 + B85[t[i + 2]]) * 85 + B85[t[i + 3]]) * 85 + B85[t[i + 4]]; o[j] = v / 16777216; o[j + 1] = v >>> 16; o[j + 2] = v >>> 8; o[j + 3] = v; }
  return o.subarray(0, size);
}
const unzip = async (name, b) => name.endsWith('.b85.txt') || name.endsWith('.gz.bin') ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b;

// 壊れて保存されていたら、一度だけ取り直す
async function piece([path, size, zipped, real], tick) {
  for (let again = false; ; again = true) {
    let seen = 0; const raw = await get('models/' + path, n => { seen += n; tick(n); }, zipped);
    const b = await unzip(path, real ? b85(raw, real) : raw).catch(() => null);
    if (b?.length === size) return b;
    await caches.open(CACHE).then(c => c.delete('models/' + path + '?v=' + zipped)).catch(() => {}); tick(-seen);
    if (again) throw new Error('fetch: ' + path);
  }
}
// 話者分けのデータも先に受け取っておき、準備が済めば通信なしで最後まで動くようにする
async function ahead() {
  const man = JSON.parse(new TextDecoder().decode(await get('models/manifest.json', () => {})));
  for (const ps of Object.values(man.speaker)) for (const p of ps) await get('models/' + p[0], () => {}, p[2]);
  await get('vendor/ort.wasm', () => {}, ORT);
}

async function fetchModel(names) {
  const man = JSON.parse(new TextDecoder().decode(await get('models/manifest.json', () => {})));
  const files = names.flatMap(n => Object.entries(man[n]));
  const total = files.reduce((a, [, ps]) => a + ps.reduce((x, p) => x + p[2], 0), 0);
  let got = 0, last = 0;
  const tick = n => { got += n; const t = Date.now(); if (t - last > 150 || n < 0) { last = t; postMessage({ type: 'progress', got, total }); } };
  for (const [name, parts] of files) {
    // 先に全体の大きさを確保し、届いた分から書き込む（二重にメモリを使わない）
    const st = M.FS.open('/' + name, 'w'), at = [];
    let size = 0; for (const p of parts) { at.push(size); size += p[1]; }
    M.FS.ftruncate(st.fd, size);
    let next = 0;
    const lane = async () => { while (next < parts.length) { const i = next++, b = await piece(parts[i], tick); M.FS.write(st, b, 0, b.length, at[i]); } };
    await Promise.all([lane(), lane(), lane()]);
    M.FS.close(st);
  }
  postMessage({ type: 'progress', got: total, total });
}
const drop = (...f) => f.forEach(x => { try { M.FS.unlink('/' + x); } catch { /* なし */ } });

async function boot() {
  if (M) return;
  const wasmBinary = await get('vendor/sherpa.wasm', () => {}, WASM);
  M = { wasmBinary, print: () => {}, printErr: s => console.log('engine:', s) };
  await Module(M);
}

async function loadAsr(which) {
  await boot();
  if (model === which) return;
  if (rec) { rec.free(); rec = null; }
  await fetchModel(vad ? [which] : ['vad', which]);
  postMessage({ type: 'preparing' });
  const m = which === 'light'
    ? { senseVoice: { model: '/model.int8.onnx', language: 'ja', useInverseTextNormalization: 1 } }
    : { nemoCtc: { model: '/model.int8.onnx' } };
  rec = new OfflineRecognizer({ featConfig: { sampleRate: SR, featureDim: 80 }, modelConfig: { ...m, tokens: '/tokens.txt', numThreads: 1, debug: 0, provider: 'cpu' }, decodingMethod: 'greedy_search' }, M);
  // 高精度モデルは長い音声を一度に渡すと途中の言葉を抜かすため、短めに区切る
  if (!vad) vad = createVad(M, { sileroVad: { model: '/vad.onnx', threshold: .2, minSilenceDuration: which === 'light' ? .6 : .3, minSpeechDuration: .2, maxSpeechDuration: which === 'light' ? 18 : 8, windowSize: 512 }, tenVad: { model: '' }, sampleRate: SR, numThreads: 1, provider: 'cpu', debug: 0, bufferSizeInSeconds: 60 });
  drop('model.int8.onnx', 'vad.onnx');
  model = which;
}

const JA = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef、。]/;
// 日本語の文字の間に入る余分な空白を取り除く
function tidy(t) {
  t = t.replace(/<\|[^|]*\|>/g, '').replace(/\s+/g, ' ').trim();
  return t.replace(/ /g, (s, i) => JA.test(t[i - 1] || '') || JA.test(t[i + 1] || '') ? '' : ' ');
}
// 無音や雑音から出やすい、意味のない出力を除く
function junk(t, sec) {
  const c = t.replace(/[\s、。.,!?！？]/g, '');
  if (!c) return true;
  if (sec < .6 && /^(う|あ|ん|え|お|the|i|yeah|okay|you)$/i.test(c)) return true;
  return c.length >= 8 && new Set(c).size <= 2;
}

let hist = new Float32Array(0), histAt = 0, base = 0;       // 発話の頭切れを防ぐため、直前の音も渡す
function listen(x) {
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak > .001 && peak < .5) { const g = Math.min(.6 / peak, 12); x = x.map(v => v * g); }   // 遠い声を持ち上げる
  const s = rec.createStream(); s.acceptWaveform(SR, x); rec.decode(s);
  const r = rec.getResult(s); s.free(); r.pairs = (r.tokens || []).map((k, i) => [k, r.timestamps?.[i] || 0]); return r;
}
// 声があるのに文字が無い区間を見つけ、そこだけ聞き直す（高精度モデルの抜け対策）
// 雑音除去で無音になった録音は、高精度モデルが言葉を抜かしたり、ひらがなに崩したりする。ごく小さな雑音を敷いて防ぐ
function floor(x) {
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); const g = peak > .001 && peak < .5 ? Math.min(.6 / peak, 12) : 1, F = 320, e = [];
  for (let i = 0; i + F <= x.length; i += F) { let s = 0; for (let k = i; k < i + F; k++) s += x[k] * x[k]; e.push(s / F); } e.sort((a, b) => a - b);
  const low = g * g * (e[e.length * .1 | 0] || 0), sd = .006; if (low > .0015 ** 2) return x;   // もともと自然な雑音がある録音には足さない
  let r = 12345; const u = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g + sd * Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(6.283185 * u()); return y;
}
function careful(x, depth = 0) {
  const T = listen(x).pairs, D = x.length / SR; if (depth > 1) return T;
  const F = 320, fr = new Float32Array(x.length / F | 0); for (let i = 0; i < fr.length; i++) { let e = 0; for (let k = i * F; k < (i + 1) * F; k++) e += x[k] * x[k]; fr[i] = Math.sqrt(e / F); }
  const o = fr.slice().sort(), q = p => o[Math.min(o.length - 1, o.length * p | 0)] || 0, lev = Math.max(q(.9) * .18, q(.1) * 2.2);
  const voiced = (a, b) => { let c = 0; for (let i = Math.max(0, a * 50 | 0); i < Math.min(fr.length, b * 50); i++) if (fr[i] > lev) c++; return c / 50; };
  const out = [], m = [0, ...T.map(t => t[1]), D];
  for (let k = 0; k < m.length - 1; k++) {
    const a = m[k], b = m[k + 1]; if (k) out.push(T[k - 1]);
    const v = voiced(a + (k ? .25 : 0), b); if (!(T.length ? b - a > .9 && v > .5 : v > .4 && depth === 0 && D > 2)) continue;
    const s = k ? a + .12 : 0, e = Math.min(D, b + .05); let cuts = [[s, e]];
    if (!T.length || e - s > 7) { let h = (s + e) / 2, low = Infinity, best = h; for (let i = Math.max(0, (h - 1) * 50 | 0); i < Math.min(fr.length, (h + 1) * 50); i++) if (fr[i] < low) { low = fr[i]; best = i / 50; } cuts = [[s, best], [best, e]]; }
    for (const [c, d] of cuts) { const p = x.subarray(c * SR | 0, d * SR | 0), y = new Float32Array(p.length + 6400); y.set(p, 3200); for (const [t, u] of careful(y, depth + 1)) out.push([t, Math.max(c, u + c - .2)]); }
  }
  return out;
}
// 言葉の間（ま）で区切る。高精度モデルは「。」をほとんど付けないため。文が終わる形のときだけ付け、途中の息継ぎでは付けない
const ENDS = /(?:[るうたねよだわぞぜいん]|とく|くて|いて|しといて|って|とで|当で|案で|時で|なきゃ|ちゃ|かも|けど|かな|から)$/, GOES = /^(?:ます|まし|ませ|です|でし|でしょ|し|て|た|だ|さ|れ|ら|と|が|は|を|に|の|も|で|よ|ね|か|な|ん|い|う|く|る|ござ|けど|から|ので|くだ|下さ|思|想)/;
function pauses(T) {
  let s = '';
  return T.map(([k, t], i) => { s += k; const next = T[i + 1]; if (!next || next[1] - t < .48 || !ENDS.test(s) || T.slice(i + 1, i + 3).map(x => x[0]).join('').trim().match(/^[、。？！?!,]/) || GOES.test(next[0].trim() + (T[i + 2]?.[0] || '')) || (/(?:まだ|もう|また|ような|という|みたいな)$/.test(s) && /^(?:分|わ|決|来|届|無)/.test(next[0]))) return [k, t]; return [k + '。', t]; });
}
// 少し雑音を足して聞き直し、結果が揺れた所を「自信がない所」として返す
function doubt(x, text) {
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); const g = peak > .001 && peak < .5 ? Math.min(.6 / peak, 12) : 1, y = new Float32Array(x.length);
  let r = 777; const u = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; for (let i = 0; i < x.length; i++) y[i] = x[i] * g + .006 * Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(6.283185 * u());
  return Check.diff(text, tidy((listen(y).text || '').replace(/▁/g, ' '))).map(({ w, alt }) => ({ w, alt }));
}
let check = false;
function decode(start, n) {
  const pad = SR * (model === 'light' ? .4 : .2) | 0, a = Math.max(histAt, start - pad), b = Math.min(histAt + hist.length, start + n + pad);
  const x = hist.slice(a - histAt, b - histAt);
  let text, pairs;
  if (model === 'light') { const r = listen(x); text = tidy(r.text || ''); pairs = r.pairs; }
  else { pairs = pauses(careful(floor(x))); text = tidy(pairs.map(k => k[0]).join('').replace(/▁/g, ' ')); }
  if (junk(text, n / SR)) return;
  const toks = pairs.map(([k, t]) => [k.replace(/[▁]/g, ' ').replace(/<\|[^|]*\|>/g, ''), +(base + a / SR + t).toFixed(2)]).filter(k => k[0]);
  postMessage({ type: 'segment', seg: { a: +(base + start / SR).toFixed(2), b: +(base + (start + n) / SR).toFixed(2), text, toks, chk: check && model !== 'light' ? doubt(x, text) : [] } });
}
function drain() { while (!vad.isEmpty()) { const f = vad.front(); vad.pop(); decode(f.start, f.samples.length); } }

function feed(i16) {
  const x = new Float32Array(i16.length); for (let i = 0; i < x.length; i++) x[i] = i16[i] / 32768;
  const keep = Math.max(0, hist.length - SR * 40), h = new Float32Array(hist.length - keep + x.length);
  h.set(hist.subarray(keep)); h.set(x, hist.length - keep); hist = h; histAt += keep; fed += x.length;
  for (let i = 0; i < x.length; i += 8000) { vad.acceptWaveform(x.subarray(i, i + 8000)); drain(); }
  postMessage({ type: 'heard', sec: fed / SR, speaking: vad.isDetected() });
}

let sd = null;
async function diarize(i16) {
  if (!sd) {
    await boot(); await fetchModel(['speaker']);
    importScripts('voice.js', 'vendor/ort.js');
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = await get('vendor/ort.wasm', () => {}, ORT); ort.env.wasm.wasmPaths = { mjs: new URL('vendor/ort-loader.js', location.href).href };
    await Voice.load(ort, M.FS.readFile('/spk.onnx'));
    sd = createOfflineSpeakerDiarization(M, { segmentation: { pyannote: { model: '/seg.onnx', windowShiftRatio: .25 }, numThreads: 1, debug: 0, provider: 'cpu' }, embedding: { model: '/spk.onnx', numThreads: 1, debug: 0, provider: 'cpu' }, clustering: { numClusters: -1, threshold: .6 }, minDurationOn: .3, minDurationOff: .5 });
    drop('seg.onnx', 'spk.onnx');
  }
  const x = new Float32Array(i16.length); for (let i = 0; i < x.length; i++) x[i] = i16[i] / 32768;
  const turns = sd.process(x).map(t => ({ a: t.start, b: t.end, s: t.speaker })), voices = {};
  for (const s of new Set(turns.map(t => t.s))) voices[s] = await sample(x, turns, s);
  postMessage({ type: 'speakers', turns, voices, heap: M.HEAPU8.length });
}
// その話者だけが話している長めの発言を最大20秒集めて、声の特徴を出す
async function sample(x, turns, s) {
  const mine = turns.filter(t => t.s === s).sort((a, b) => (b.b - b.a) - (a.b - a.a)), d = mine.reduce((a, t) => a + t.b - t.a, 0), parts = []; let n = 0;
  for (const t of mine) { const p = x.subarray(t.a * SR | 0, Math.min(t.b, t.a + 10) * SR | 0); parts.push(p); n += p.length; if (n > SR * 20) break; }
  if (n < SR * .4) return { v: null, d };
  const y = new Float32Array(n); let o = 0; for (const p of parts) { y.set(p, o); o += p.length; }
  return { v: await Voice.embed(y), d };
}

const jobs = {
  load: m => loadAsr(m.model).then(() => postMessage({ type: 'ready', heap: M.HEAPU8.length })).then(() => { ahead().catch(() => {}); }),
  reset: m => { vad.reset(); hist = new Float32Array(0); histAt = fed = 0; base = m.offset || 0; },
  pcm: m => { check = !!m.check; feed(m.pcm); },
  flush: () => { vad.flush(); drain(); postMessage({ type: 'done' }); },
  diarize: m => diarize(m.pcm),
};
onmessage = ({ data }) => { queue = queue.then(() => jobs[data.type](data)).catch(e => postMessage({ type: 'error', on: data.type, message: String(e?.message || e) })); };
