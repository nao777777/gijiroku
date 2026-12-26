'use strict';
{
const $ = id => document.getElementById(id), CH = 32000;          // 1かたまり = 2秒
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const clock = s => { s = Math.max(0, s | 0); const h = s / 3600 | 0, m = (s / 60 | 0) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const when = t => new Date(t).toLocaleString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const HUE = ['#007a4d', '#c91f47', '#2563d9', '#a35c00', '#7a42c2', '#077a90', '#736600', '#ad3a88'];   // 白い文字が読める濃さ
const KIND = { 会議: ['要点', '決定事項', 'ToDo', '保留・確認が必要なこと'], 商談: ['要点', '合意したこと', '宿題・次の動き', '懸念・確認が必要なこと'], 面談: ['話した内容', '決めたこと', '次までに行うこと', '気になる点'], 講義: ['大事な点', '結論', '課題・やること', '疑問・要確認'] };

/* ---- 保存（この端末のブラウザの中だけ） ---- */
const dbp = new Promise((ok, ng) => { const r = indexedDB.open('gijiroku', 1); r.onupgradeneeded = () => { r.result.createObjectStore('notes', { keyPath: 'id' }); r.result.createObjectStore('audio'); r.result.createObjectStore('set'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
const tx = async (st, mode, f) => { const d = await dbp; return new Promise((ok, ng) => { const t = d.transaction(st, mode), r = f(t.objectStore(st)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ng(t.error); }); };
const save = n => owner ? tx('notes', 'readwrite', s => s.put(n)) : Promise.resolve(toast('別のタブで開いているため、ここでの変更は保存されません', null, null, 5000));
const range = (id, a = 0, b = 1e9) => IDBKeyRange.bound([id, a], [id, b]);
const part = (n, a, b) => tx('audio', 'readonly', s => s.getAll(range(n.id, a, b - 1)));      // a番目からb番目の手前まで
let notes = [], set = { model: '', split: true, check: false, dict: [], names: [], ready: {} };
const saveSet = () => tx('set', 'readwrite', s => s.put(set, 'main'));

/* ---- 小さな部品 ---- */
const icon = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
let tt; function toast(msg, label, fn, ms = 3200) { const t = $('toast'); t.innerHTML = `<span>${esc(msg)}</span>${label ? `<button>${esc(label)}</button>` : ''}`; if (label) t.lastChild.onclick = () => { t.classList.remove('on'); fn(); }; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), label ? 8000 : ms); }
function dialog(html, bind) { const d = $('dlg'); if (d.open) d.close(); d.innerHTML = html; d.onclick = e => { if (e.target === d) d.close(); }; d.querySelectorAll('[data-x]').forEach(b => b.onclick = () => d.close()); bind?.(d, () => d.close()); d.showModal(); }
const ask = (title, body, yes, bad) => new Promise(ok => dialog(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="opts"><button id="yes" class="${bad ? 'bad' : 'main'}">${esc(yes)}</button><button data-x>やめる</button></div>`, (d, close) => { let v = false; d.querySelector('#yes').onclick = () => { v = true; close(); }; const end = () => { if (d.open) return; d.removeEventListener('close', end); ok(v); }; d.addEventListener('close', end); }));      // 直前の画面を閉じた合図は無視する
const show = v => { for (const x of ['home', 'rec', 'note']) $(x).hidden = x !== v; };

/* ---- 文字起こしの進行 ---- */
let W = null, ready = false, cur = null, pumping = false, waiter = null, prog = null, stage = '', failMsg = '', live = null, owner = true, rest = 0, split = null, eta = null, loaded = '';
const model = () => set.model || 'light';
const kept = () => model() === 'accurate' ? 'haas' : 'light';                 // 受け取り済みかどうかを覚える名前
let agreed = false; const swap = () => !agreed && !self.claude && model() === 'accurate' && !!set.ready.accurate && !set.ready.haas;   // 高精度データの入れ替え待ち。大きいので、勝手に受け取らない
const accept = () => { agreed = true; failMsg = ''; drop(); cur = null; engine(); pump(); };
function onEngine({ data: d }) {
  if (d.type === 'progress') { prog = d.got / d.total; stage = prog < 1 ? '準備中' : '読み込み中'; status(); }
  if (d.type === 'preparing') { stage = '読み込み中'; prog = null; status(); }
  if (d.type === 'ready') { ready = true; prog = null; stage = ''; failMsg = ''; if (!set.ready[kept()]) { set.ready[kept()] = 1; if (kept() === 'haas') { delete set.ready.accurate; set.check = false; } saveSet(); } status(); pump(); }
  if (d.type === 'segment' && cur) addSeg(d.seg);
  if (d.type === 'heard') { const w = waiter; waiter = null; w?.(d); }
  if (d.type === 'done') { const w = waiter; waiter = null; w?.(d); }
  if (d.type === 'speakers') { const w = waiter; waiter = null; w?.(d); }
  if (d.type === 'error') crash(d.message);
}
function crash(m) { console.warn(m); W?.terminate(); W = null; ready = false; prog = null; stage = ''; failMsg = /fetch|network|40\d|50\d/i.test(m) ? '文字起こしデータを取得できませんでした。電波の良い場所でもう一度お試しください。' : 'この端末では処理を続けられませんでした。録音は残っています。ほかのアプリを閉じるか、設定で「標準」を選んでお試しください。'; if (!live) sleep(); const w = waiter; waiter = null; w?.(null); status(); }
function engine() { if (W) return; loaded = model(); failMsg = ''; ready = false; stage = '準備中'; W = new Worker('engine.js'); W.onmessage = onEngine; W.onerror = e => crash(e.message || 'worker'); W.postMessage({ type: 'load', model: model() }); status(); }
function drop() { W?.terminate(); W = null; ready = false; }
const send = (m, tr) => new Promise(ok => { if (!W) return ok(null); waiter = ok; W.postMessage(m, tr || []); });
const post = n => { cur = n; n.from = n.segs.length ? n.segs[n.segs.length - 1].b : 0; n.next = Math.floor(n.from / 2); eta = { t: Date.now(), i: n.next }; n.cut = Math.round((n.from - n.next * 2) * 16000); W.postMessage({ type: 'reset', offset: n.from }); };   // 続きは、最後に文字にした発言の直後から

async function pump() {
  if (pumping || !owner) return;
  const todo = () => live || notes.filter(n => n.state === 'todo').sort((a, b) => a.at - b.at)[0];
  pumping = true;
  try {
    for (;;) {
      const n = todo();
      if (!n) { const s = notes.find(x => x.want != null && x.state === 'done'); if (!s) break; awake(); await speakers(s, s.want); continue; }
      if (!W && swap()) break;
      if (!ready) { if (!failMsg) engine(); break; }
      if (cur !== n && loaded !== model()) { drop(); cur = null; engine(); break; }        // 精度の設定が変わった
      if (cur !== n) { post(n); awake(); }
      let c = await tx('audio', 'readonly', s => s.get([n.id, n.next]));
      if (!c && n.next < n.chunks && n.state !== 'recording') c = new Int16Array(CH);
      if (c) { if (n.cut) { c = c.slice(n.cut); n.cut = 0; } if (!await send({ type: 'pcm', pcm: c, check: set.check && !(n === live && n.chunks - n.next > 8) })) break; n.next++; status(); }
      else if (n.state === 'recording') break;
      else { if (!await send({ type: 'flush' })) break; cur = null; await finish(n); }
    }
  } catch (e) { crash(String(e?.message || e)); }
  pumping = false; if (!live && (failMsg || !(W && !ready))) sleep(); status();
}
function addSeg(g) {
  const n = cur;
  g.id = n.id + '-' + (g.a * 100 | 0); g.raw = g.text; g.text = Minutes.punct(Minutes.applyWords(g.text, set.dict)); g.sp = null; n.segs.push(g); mark(n);
  if (!(Date.now() - n.kept < 6000)) { n.kept = Date.now(); save(n); }
  if (n === live) { const L = $('live'); stars(); const end = L.scrollHeight - L.scrollTop - L.clientHeight < 90; L.querySelector('.hint')?.remove(); L.insertAdjacentHTML('beforeend', `<p data-i="${g.id}"${g.star ? ' class="s"' : ''}>${esc(g.text)}</p>`); if (L.children.length > 150) L.firstChild.remove(); if (end) L.scrollTop = 1e9; }
  else if (n === open) { if (n.segs.length === 1) all(); else $('all').insertAdjacentHTML('beforeend', row(n, g, n.segs.length - 1)); }
}
// 印の時刻に話していた発言。文字になる前に押された印も、後から正しい発言に付く
const starred = (n, t) => { let b = null; for (const g of n.segs) if (g.a <= t + .5) b = g; return b; };
const mark = n => { for (const g of n.segs) g.star = false; for (const t of n.stars) { const b = starred(n, t); if (b) b.star = true; } };
const stars = () => { for (const p of $('live').querySelectorAll('[data-i]')) p.classList.toggle('s', !!live.segs.find(g => g.id === p.dataset.i)?.star); };
const settle = n => { const a = document.activeElement; if (n === open && a && $('sum').contains(a)) a.blur(); };        // 入力中の文を先に保存する
const rebuild = n => { n.sum = Minutes.build(n); n.mine = false; if (!n.named) { const w = n.sum.words; if (w.length > 1) n.title = `${w[0]}・${w[1]}`; } };
// 前の版で作ったまとめを、新しい判定で作り直す。手で直した内容は残し、空の項目だけを補う
function renew(n) {
  if (n.state !== 'done' || !n.sum || n.sum.v === Minutes.V) return false;
  if (!n.mine) { rebuild(n); return true; }
  const s = Minutes.build(n); for (const k of ['decisions', 'todos', 'open']) if (!n.sum[k].length) n.sum[k] = s[k].filter(x => !KEYS.some(j => n.sum[j].some(y => y.text === x.text)));
  n.sum.v = Minutes.V; return true;
}
async function finish(n) {
  mark(n); rebuild(n); n.state = 'done'; delete n.cut; delete n.kept; await save(n);
  if (n === open) { if (n.segs.length && !editing && !on) tab = 'sum'; draw(); toast(n.segs.length ? '文字起こしが終わりました' : '声が見つかりませんでした'); }
  if (set.split && n.segs.length > 1) { n.want = 0; await save(n); }
  if (!open) list();
}
const BLOCK = 600;                                                   // 20分ごとに区切って話者を調べる
async function speakers(n, count) {
  drop(); cur = null; failMsg = ''; n.busy = true; split = { n, p: 0, stop: false }; const job = split; prog = null; status();
  W = new Worker('engine.js'); W.onmessage = onEngine; W.onerror = e => crash(e.message || 'worker');
  const turns = [], voices = []; let good = true, i = 0;
  while (i < n.chunks) {
    const end = n.chunks - i < BLOCK * 1.4 ? n.chunks : i + BLOCK, cs = await part(n, i, end), x = new Int16Array(cs.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of cs) { x.set(c, o); o += c.length; }
    const r = job.stop || !o ? null : await send({ type: 'diarize', pcm: x }, [x.buffer]);
    if (!r?.turns || job.stop) { good = false; break; }
    const at = {}; for (const [s, v] of Object.entries(r.voices)) { at[s] = voices.length; voices.push(v); }
    for (const t of r.turns) turns.push({ a: t.a + i * 2, b: t.b + i * 2, s: at[t.s] });
    i = end; job.p = i / n.chunks; status();
  }
  if (good) { const g = Minutes.merge(voices, count); for (const t of turns) t.s = g[t.s]; }
  const err = failMsg; drop(); split = null; stage = ''; prog = null; delete n.busy; failMsg = '';
  if (job.stop !== 'later') delete n.want;
  const known = turns.filter(t => t.s != null).sort((a, b) => a.a - b.a);
  if (good && known.length) {
    settle(n); const was = n.segs.map(s => [s.a, s.b, s.sp]), old = n.names, hold = n === open && editing;
    const g = Minutes.assign(n.segs.map(s => s.id === hold ? { ...s, toks: null } : s), known); n.segs = g.segs.map(s => ({ ...s, text: s.edited ? s.text : Minutes.applyWords(s.text, set.dict) }));
    n.names = Object.fromEntries(Array.from({ length: g.count }, (_, i) => [i, '話者' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26]]));
    // 付けた名前は、同じ人が話している時間が最も長い相手に引き継ぐ
    const share = []; for (const [k, v] of Object.entries(old)) if (!/^話者[A-Z]$/.test(v)) { const d = {}; for (const [a, b, s] of was) if (s === +k) for (const x of n.segs) if (x.sp != null && x.a < b && x.b > a) d[x.sp] = (d[x.sp] || 0) + Math.min(b, x.b) - Math.max(a, x.a); for (const [s, t] of Object.entries(d)) share.push([t, v, s]); }
    const done = new Set(); for (const [, v, s] of share.sort((a, b) => b[0] - a[0])) if (!done.has('n' + v) && !done.has('s' + s)) { n.names[s] = v; done.add('n' + v).add('s' + s); }
    if (!n.mine) rebuild(n); if (n === open) draw();
  } else if (!job.stop) toast(err ? '話者を分けられませんでした。文字起こしは残っています' : '話者を見分けられませんでした', null, null, 5000);
  await save(n); status();
}
function stopSplit(how) { if (!split) { if (how === 'user' && open?.busy) { delete open.busy; delete open.want; save(open); status(); } return; } split.stop = how; const w = waiter; waiter = null; drop(); w?.(null); }

/* ---- 進み具合の表示 ---- */
function status() {
  const pc = prog == null ? '' : ` ${Math.floor(prog * 100)}%`;
  const h = $('notice'), known = Object.keys(set.ready).length;
  if (!owner) h.innerHTML = '<div class="card"><p>別のタブでも開いています。録音はそちらのタブで行ってください。</p></div>';
  else if (failMsg) { h.innerHTML = `<div class="card"><p>${esc(failMsg)}</p><button>もう一度試す</button></div>`; h.querySelector('button').onclick = retry; }
  else if (!W && swap()) { h.innerHTML = '<div class="card"><p><b>高精度の文字起こしが新しくなりました</b><br>誤字が大きく減ります。新しいデータ（約550MB）を1回だけ入れてください。Wi-Fiをおすすめします。入れるまで、録音はできますが文字にはなりません。</p><button id="prep">新しいデータを入れる</button> <button class="quiet" id="pick">標準に切り替える</button></div>'; $('prep').onclick = accept; $('pick').onclick = settings; }
  else if (W && !ready && stage === '準備中') h.innerHTML = `<div class="card"><p><b>文字起こしの準備中${pc}</b><br>このデータを受け取るのは最初の1回だけです。待たずに録音を始められます。</p><progress max="1" ${prog == null ? '' : `value="${prog}"`}></progress></div>`;
  else if (!known && !W) { h.innerHTML = `<div class="card"><p><b>最初に文字起こしデータを入れます</b><br>約${self.claude ? 240 : 200}MB、1回だけです。Wi-Fiをおすすめします。</p><button id="prep">データを入れる</button> <button class="quiet" id="pick">高精度版を選ぶ</button></div>`; $('pick').hidden = !!self.claude; $('prep').onclick = () => engine(); $('pick').onclick = settings; }
  else h.innerHTML = rest ? `<div class="card"><p>前回途中で終わった録音を復元しました。続きから文字にします。</p></div>` : '';
  const j = $('job'), n = open; if (!n) return;
  const wait = n.state === 'todo'; j.hidden = !(wait || n.busy); if (j.hidden) return;
  const bar = j.querySelector('progress'), b = j.querySelector('button'); const sw = !W && !n.busy && !failMsg && swap(); b.hidden = !failMsg && !n.busy && !sw; b.textContent = n.busy ? '中止する' : sw ? 'データを入れる' : 'もう一度試す'; b.onclick = n.busy ? () => stopSplit('user') : sw ? accept : retry; bar.hidden = !!failMsg || sw;
  let t = '', v = null;
  if (failMsg) t = failMsg; else if (n.busy) { t = '話者を分けています。このまま読んだり直したりできます。'; v = split?.p || null; if (v) t += ` ${Math.floor(v * 100)}%`; }
  else if (sw) t = '新しい高精度データ（約550MB）を入れると、文字起こしが始まります。Wi-Fiをおすすめします。';
  else if (!ready) { t = stage === '準備中' ? `文字起こしデータを受け取っています${pc}` : '文字起こしを始めています'; v = prog; }
  else if (cur === n) { v = n.next / Math.max(1, n.chunks); t = `文字にしています ${Math.floor(v * 100)}%`; const d = n.next - eta.i, m = (Date.now() - eta.t) / d * (n.chunks - n.next) / 60000; if (d > 20) t += m < 1 ? '　まもなく終わります' : `　残り約${Math.ceil(m)}分`; if (n.sec > 1200) t += '。画面を開いたままにしてください。閉じても続きから再開できます'; } else t = '順番を待っています';
  j.querySelector('span').textContent = t; if (v == null) bar.removeAttribute('value'); else bar.value = v;
}
function retry() { failMsg = ''; drop(); cur = null; engine(); pump(); }

/* ---- 録音 ---- */
// 声が遠い・周りがうるさいと誤りが増えるため、録音中に気付けるようにする（1回の録音で2度まで）
let heard = [], told = 0;
function near(v) {
  heard.push(v); if (heard.length < 300) return; const s = heard.sort((a, b) => a - b), hi = s[270], lo = s[45]; heard = []; if (told > 1 || hi < .01) return;
  const m = hi < .05 ? '声が小さめです。スマホを話す人に近づけると、誤字が減ります' : hi / Math.max(lo, 1e-4) < 4 ? '周りの音が大きめです。スマホを話す人に近づけると、誤字が減ります' : ''; if (m) { told++; toast(m, null, null, 7000); }
}
let ctx, node, stream, lock, chain, peaks = [], got = 0, paused = false, lost = 0;
const blank = (at, title) => ({ id: 'n' + at + Math.random().toString(36).slice(2, 6), at, title, named: false, sec: 0, chunks: 0, state: 'recording', segs: [], names: {}, memos: [], stars: [], kind: set.kind || '会議', sum: null });
async function start() { if (live || start.on) return; start.on = true; try { await begin(); } finally { start.on = false; } }
async function begin() {
  if (!owner) return toast('録音は別のタブで行ってください');
  const room = await navigator.storage?.estimate?.().then(e => (e.quota - e.usage) / 115.2e6).catch(() => 99);
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); }
  catch (e) { return dialog(e?.name === 'NotFoundError' ? '<h2>マイクが見つかりません</h2><p>マイクをつないでから、もう一度お試しください。</p><div class="opts"><button data-x class="main">閉じる</button></div>' : `<h2>マイクを使えませんでした</h2><p>「許可」を選んだ直後なら、もう一度録音ボタンを押してください。</p><p>それでも使えないときは、ブラウザの設定でこのページのマイクを許可してください。${self.claude ? 'Claudeアプリの中ではマイクを使えないため、SafariかChromeで開いてください。' : ''}</p><p>スマホの録音アプリで録った音声も「音声ファイル」から使えます。</p><div class="opts"><button data-x class="main">閉じる</button></div>`); }
  try { ctx = new AudioContext({ sampleRate: 16000 }); ctx.createMediaStreamSource(stream); } catch { await ctx?.close?.(); ctx = new AudioContext(); }
  try {
    await ctx.resume(); await ctx.audioWorklet.addModule('recorder-worklet.js');
    const now = Date.now(); live = blank(now, when(now) + 'の録音'); notes.unshift(live); stopSplit('later'); await save(live);
    node = new AudioWorkletNode(ctx, 'rec', { numberOfOutputs: 1 }); ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination);
  } catch (e) { stream.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); if (live) { const { id } = live; live = null; notes = notes.filter(n => n.id !== id); tx('notes', 'readwrite', s => s.delete(id)); } console.warn(e); return toast('録音を始められませんでした。もう一度お試しください'); }
  got = 0; paused = false; peaks = []; heard = []; told = 0; chain = Promise.resolve(); lost = 0; let ended, quiet = 0; const n = live, say = $('recState'), usual = () => paused ? '一時停止中' : '録音中', fin = new Promise(r => ended = r);
  node.port.onmessage = ({ data: d }) => {
    if (d.level != null) { quiet = d.level || paused ? 0 : quiet + 1; if (quiet === 60) say.textContent = '音が入っていません。マイクを確認してください'; if (d.level && /^音が/.test(say.textContent)) say.textContent = usual(); if (!paused) near(d.level); peaks.push(d.level); if (peaks.length > 90) peaks.shift(); live && (live.sec = (got + d.extra) / 16000); tick(); }
    if (d.pcm) { const i = got / CH; got += d.pcm.length; chain = chain.then(() => d.pcm.length && tx('audio', 'readwrite', s => s.put(d.pcm, [n.id, Math.floor(i)]))).then(() => { if (d.pcm.length) n.chunks = Math.floor(i) + 1; pump(); }).catch(() => { if (live === n && !stop.on) { stop(); dialog('<h2>録音を止めました</h2><p>端末の空き容量が足りません。ここまでの録音は保存しました。</p><p>不要な議事録の音声を消すと、空きが増えます。</p><div class="opts"><button data-x class="main">閉じる</button></div>'); } }); if (d.end) { n.sec = got / 16000; ended(chain); } }
  };
  start.fin = fin; stream.getTracks()[0].onended = () => { if (live) { toast('マイクが切れたため、ここまでを保存しました', null, null, 6000); stop(); } };
  $('live').innerHTML = `<p class="hint">話すと、少し遅れてここに文字が出ます。${!self.claude && self.isSecureContext && 'wakeLock' in navigator ? '' : '<b>画面が消えると録音が止まります。スマホの設定で、画面が消えるまでの時間を長くしてください。</b>'}録音中はこの画面を開いたままにしてください。</p>`;
  $('memo').value = ''; $('pause').innerHTML = icon('pause') + '一時停止'; $('pause').classList.remove('on'); $('recState').textContent = '録音中'; document.querySelector('.stage').className = 'stage';
  show('rec'); tick(); awake(); if (room < 4) toast(`空き容量で録音できるのは約${Math.max(0, room).toFixed(1)}時間です`, null, null, 7000);
  ctx.onstatechange = () => { if (!live || paused) return; const on = ctx?.state === 'running'; $('recState').textContent = on ? '録音中' : '録音が止まっています。画面に触れると再開します'; document.querySelector('.stage').classList.toggle('off', !on); }; navigator.storage?.persist?.().catch(() => {}); pump();
}
$('rec').addEventListener('pointerdown', () => { if (live && !paused && ctx?.state !== 'running') ctx?.resume().catch(() => {}); });
const sleep = () => { lock?.release?.().catch(() => {}); lock = null; };
async function awake() { if (lock && !lock.released) return; try { lock = await navigator.wakeLock.request('screen'); } catch { /* 使えない環境 */ } }
document.addEventListener('visibilitychange', async () => {
  if (!live) { if (!document.hidden && (pumping || cur)) awake(); return; }
  if (document.hidden) { lost = paused ? 0 : Date.now(); awake.sec = live.sec; return; }
  awake(); if (ctx?.state !== 'running') await ctx?.resume().catch(() => {});
  if (lost && (Date.now() - lost) / 1000 - (live.sec - awake.sec) > 3) toast('画面を離れている間、録音が止まっていました', null, null, 7000); lost = 0;
});
function tick() {
  $('clock').textContent = clock(live?.sec || 0).padStart(5, '0');
  const c = $('wave'), w = c.clientWidth * devicePixelRatio | 0, h = c.clientHeight * devicePixelRatio | 0; if (!w) return; if (c.width !== w) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h); g.fillStyle = getComputedStyle(c).color; const b = w / 90;
  peaks.forEach((p, i) => { const y = Math.max(2 * devicePixelRatio, Math.min(1, Math.sqrt(p) * 1.2) * h); g.fillRect((90 - peaks.length + i) * b + b * .2, (h - y) / 2, b * .6, y); });
}
async function stop() {
  const n = live; if (!n || stop.on) return; stop.on = true;
  $('recState').textContent = '保存しています'; node.port.postMessage('end');
  await Promise.race([start.fin, new Promise(r => setTimeout(r, 2500))]); await chain;
  stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); ctx.onstatechange = null; ctx.close();
  n.sec = Math.min(n.sec, n.chunks * 2); n.state = 'todo'; live = null; stop.on = false; await save(n).catch(() => {}); location.hash = n.id; pump();
}
$('stop').onclick = stop;
$('pause').onclick = () => { paused = !paused; if (!paused && ctx.state !== 'running') ctx.resume().catch(() => {}); node.port.postMessage(paused ? 'pause' : 'resume'); $('pause').innerHTML = paused ? icon('play') + '再開' : icon('pause') + '一時停止'; $('pause').classList.toggle('on', paused); $('recState').textContent = paused ? '一時停止中' : '録音中'; document.querySelector('.stage').classList.toggle('off', paused); };
$('star').onclick = () => { if (!live) return; live.stars.push(live.sec); mark(live); stars(); save(live); toast('重要な箇所として印を付けました', null, null, 1500); };
const memo = () => { const v = $('memo').value.trim(); if (!v || !live) return; live.memos.push({ t: live.sec, text: v }); save(live); $('memo').value = ''; toast('メモを残しました', null, null, 1500); };
$('memoAdd').onclick = memo; $('memo').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) memo(); };

/* ---- 音声ファイル ---- */
let importing = false;
$('imp').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (!owner) return toast('別のタブで開いています'); if (importing) return toast('先のファイルを読み込んでいます');
  const n = blank(f.lastModified || Date.now(), f.name.replace(/\.[^.]+$/, '')); let said = 0, len = 0, box = [];
  const put = async () => { const b = box; box = []; if (!b.length) return; await tx('audio', 'readwrite', s => { for (const c of b) s.put(c, [n.id, n.chunks++]); }); };
  n.named = true; importing = true; awake(); toast('音声を読み込んでいます', null, null, 6e6);
  try {
    for await (const c of Importer.read(f, p => { if (Date.now() - said > 400) { said = Date.now(); toast(`音声を読み込んでいます ${Math.floor(p * 100)}%`, null, null, 6e6); } })) { box.push(c); len += c.length; if (box.length >= 30) await put(); }
    await put(); if (!len) throw new Error('empty');
    n.sec = len / 16000; n.state = 'todo'; await save(n); notes.push(n); $('toast').classList.remove('on'); navigator.storage?.persist?.().catch(() => {}); if (!live) location.hash = n.id;
  } catch (err) { console.warn(err);
    if (len > 160000 && err?.name !== 'QuotaExceededError') { await put().catch(() => {}); n.sec = Math.min(len / 16000, n.chunks * 2); n.state = 'todo'; await save(n); notes.push(n); toast('ファイルの途中までしか読めませんでした。読めた部分を文字にします', null, null, 7000); if (!live) location.hash = n.id; }
    else { tx('audio', 'readwrite', s => s.delete(range(n.id))).catch(() => {}); toast(err?.name === 'QuotaExceededError' ? '端末の空き容量が足りません' : err?.name === 'TooLarge' ? 'この形式の長いファイルは、このブラウザでは読めません。m4aかmp3でお試しください' : 'このファイルは読み込めませんでした。別の形式（m4a、mp3、wav）でお試しください', null, null, 7000); } }
  importing = false; pump();
};

/* ---- 一覧 ---- */
const hit = (s, q) => { const i = s.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? null : esc(s.slice(Math.max(0, i - 18), i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length, i + q.length + 50)); };
function list() {
  const q = $('q').value.trim(), L = $('list'); notes.sort((a, b) => b.at - a.at);
  let day = ''; const now = new Date(), D = 864e5, days = t => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / D), name = t => { const d = days(t), x = new Date(t); return d <= 0 ? '今日' : d === 1 ? '昨日' : d < 7 ? 'この1週間' : `${x.getFullYear() === now.getFullYear() ? '' : x.getFullYear() + '年'}${x.getMonth() + 1}月`; };
  const rows = notes.filter(n => n !== live).map(n => { const texts = [n.title, ...n.segs.map(s => s.text), ...n.memos.map(m => m.text), ...['points', 'decisions', 'todos', 'open'].flatMap(k => n.sum?.[k]?.map(x => x.text) || [])]; const f = q && texts.map(t => hit(t, q)).find(Boolean); if (q && !f) return ''; const head = name(n.at) === day ? '' : `<li class="day">${day = name(n.at)}</li>`, c = n.sum || {}, tag = (k, t, v) => v ? `<span class="tag ${k}">${t} ${v}</span>` : '', left = n.sum?.todos.filter(t => !t.done).length;
    return `${head}<li><button data-id="${esc(n.id)}"><b>${esc(n.title)}</b><small>${esc(when(n.at))}　${clock(n.sec)}</small>${f ? `<p>${f}</p>` : n.sum?.decisions[0] || n.sum?.points[0] ? `<p>${esc((n.sum.decisions[0] || n.sum.points[0]).text)}</p>` : ''}<span class="tags">${n.state !== 'done' ? '<span class="tag">文字起こし待ち</span>' : tag('decisions', '決定', c.decisions?.length) + tag('todos', 'ToDo', left) + tag('open', '保留', c.open?.length)}</span></button></li>`; }).join('');
  L.innerHTML = rows || (q ? `<li class="none">「${esc(q)}」は見つかりませんでした</li>` : '<li class="empty"><h2>話すだけで、議事録ができます</h2><ol><li>' + icon('mic') + '下のボタンで録音を始める</li><li>' + icon('points') + '終えると、文字とまとめができる</li><li>' + icon('out') + '確かめて、書き出す</li></ol></li>');
  document.querySelector('.find').hidden = !notes.length;
}
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) location.hash = b.dataset.id; };
$('q').oninput = list; $('go').onclick = start;

/* ---- 議事録 ---- */
let open = null, tab = 'sum', on = null, editing = null, url = null;
const at = t => t == null ? '' : `<button class="at" data-t="${t}" aria-label="${clock(t)}から聞く">${icon('play')}${clock(t)}</button>`;
function draw() {
  const n = open; if (!n) return; if (document.activeElement !== $('title')) $('title').value = n.title;
  const c = new Set(n.segs.map(s => s.sp).filter(s => s != null)).size; $('meta').textContent = `${when(n.at)}　${clock(n.sec)}${c ? `　${c}人` : ''}`; sum(); all(); status(); tabs();
}
function tabs() { for (const [b, s, k] of [['tSum', 'sum', 'sum'], ['tAll', 'all', 'all']]) { $(b).setAttribute('aria-selected', tab === k); $(b).tabIndex = tab === k ? 0 : -1; $(s).hidden = tab !== k; } }
$('tSum').onclick = () => { tab = 'sum'; tabs(); }; $('tAll').onclick = () => { tab = 'all'; tabs(); };
document.querySelector('.tabs').onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const b = $(tab === 'sum' ? 'tAll' : 'tSum'); b.click(); b.focus(); } };
const KEYS = ['points', 'decisions', 'todos', 'open'];
function sum() {
  const n = open, s = n.sum, el = $('sum'); if (!s) { el.innerHTML = '<p class="none" style="margin-top:20px">文字起こしが終わると、ここに要点・決定事項・ToDoが並びます。</p>'; return; }
  const L = KIND[n.kind] || KIND.会議;
  const box = (k, t, body, c, add) => `<div class="sec ${k}" id="s-${k}"><h2>${icon(k)}<span>${t}</span>${c == null ? '' : `<small>${c}件</small>`}${add ? `<button class="quiet" data-add="${k}" aria-label="${t}に追加">${icon('add')}追加</button>` : ''}</h2>${body}</div>`;
  const left = queue(n).length, old = set.check && n.chunks && !n.segs.some(g => g.chk);
  el.innerHTML = (n.segs.length ? `<div class="rev"><div><b>${left ? `確認したい所が${left}か所あります` : '確認したい所はありません'}</b><span>${old ? '文字起こしをやり直すと、聞き取りに自信がない所も分かります。' : left ? '決定・ToDo・保留に関わる言葉と、登録した名前に近い言葉です。' : '印が付かない間違いもあります。大事な所は「全文」や音声でも確かめてください。'}</span></div>${left ? `<button class="main" data-rev>${icon('check')}順に確認する</button>` : ''}<button class="quiet" data-names>人名・用語を登録</button></div>` : '') + `<div class="over">${KEYS.slice(1).map((k, i) => `<button class="${k}" data-go="${k}"><b>${s[k].length}</b><span>${L[i + 1].replace('・確認が必要なこと', '')}</span></button>`).join('')}</div>` +
    KEYS.map((k, i) => box(k, L[i], `${s[k].length ? '' : `<p class="none">見つかりませんでした。${i && n.segs.length ? '「全文」で発言を押すと、ここに入れられます。' : ''}</p>`}<ul>${s[k].map(x => { const T = `<div class="txt" contenteditable="plaintext-only" role="textbox" aria-label="${L[i]}" data-k="${k}" data-id="${esc(x.id)}">${esc(x.text)}</div>${at(x.at) || '<span></span>'}`; return k === 'todos' ? `<li class="todo${x.done ? ' done' : ''}"><input type="checkbox" aria-label="済んだ" data-c="${esc(x.id)}" ${x.done ? 'checked' : ''}>${T}<div class="sub"><label>担当<input data-f="who" data-id="${esc(x.id)}" value="${esc(x.who)}" placeholder="未定"></label><label>期限<input data-f="due" data-id="${esc(x.id)}" value="${esc(x.due)}" placeholder="未定"></label></div></li>` : `<li>${T}</li>`; }).join('')}</ul>`, s[k].length, true)).join('') +
    (n.memos.length ? box('memos', 'メモ', `<ul>${n.memos.map(m => `<li><div class="txt">${esc(m.text)}</div>${at(m.t)}</li>`).join('')}</ul>`, n.memos.length) : '') +
    (s.flow?.length || s.words.length ? box('flow', '話題の流れ', (s.words.length ? `<div class="chips">${s.words.map(w => `<button data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : '') + `<ul>${(s.flow || []).map(x => `<li><div class="txt"><b>${esc(x.words.join('・') || '（話題語なし）')}</b><br>${esc(x.text)}</div>${at(x.at)}</li>`).join('')}</ul>`) : '') +
    '<p class="none">実際の発言から選んでいます。文を直すと保存され、空にすると消えます。</p>';
}
const own = n => { n.mine = true; save(n); };
$('sum').addEventListener('focusout', e => { const d = e.target.dataset, n = open; if (!n || !d) return; if (d.k) { const a = n.sum[d.k], x = a.find(y => y.id === d.id), v = e.target.innerText.trim(); if (!x || v === x.text) return; if (v) { x.text = v; own(n); } else { const i = a.indexOf(x), old = x; a.splice(i, 1); own(n); sum(); if (old.text) toast('1件消しました', '元に戻す', () => { a.splice(i, 0, old); own(n); if (open === n) sum(); }); } } if (d.f) { const x = n.sum.todos.find(y => y.id === d.id); if (x && x[d.f] !== e.target.value.trim()) { x[d.f] = e.target.value.trim(); own(n); } } });
$('sum').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && (e.target.dataset.k || e.target.dataset.f)) { e.preventDefault(); e.target.blur(); } };
$('sum').onclick = e => { const d = (e.target.closest('button') || e.target).dataset, n = open; if ('rev' in d) return review(n); if ('names' in d) return names(); if (d.go) $('s-' + d.go).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); if (d.t) play(+d.t); if (d.c) { const x = n.sum.todos.find(y => y.id === d.c); x.done = e.target.checked; e.target.closest('li').classList.toggle('done', x.done); own(n); }
  if (d.add) { const x = { id: Math.random().toString(36).slice(2, 9), text: '', at: null, who: '', due: '', done: false }; n.sum[d.add].push(x); sum(); $('sum').querySelector(`.txt[data-id="${x.id}"]`).focus(); }
  if (d.w) { tab = 'all'; tabs(); const g = n.segs.find(s => s.text.includes(d.w)); all(d.w); if (g) $('all').querySelector(`[data-i="${g.id}"]`)?.scrollIntoView({ block: 'center' }); } };

const row = (n, g, i, w) => { const p = n.segs[i - 1], who = g.sp != null && (!p || p.sp !== g.sp); const text = w ? esc(g.text).split(esc(w)).join(`<mark>${esc(w)}</mark>`) : marked(g);
  return `<div class="row${g.id === on ? ' on' : ''}" data-i="${esc(g.id)}">${who ? `<button class="who" data-who="${g.sp}"><i style="background:${HUE[g.sp % 8]}" aria-hidden="true">${esc([...n.names[g.sp].replace(/^話者/, '')][0] || '')}</i>${esc(n.names[g.sp])}</button>` : ''}${editing === g.id ? `<textarea aria-label="発言を直す">${esc(g.text)}</textarea><div class="acts" style="padding:0"><button data-a="save">保存</button><button data-a="cancel">やめる</button></div>` : `<div class="say${g.star ? ' star' : ''}" role="button" tabindex="0"><time>${clock(g.a)}</time><span>${text}</span></div>${g.id === on ? `<div class="acts"><button data-a="edit">直す</button><button data-a="star">${g.star ? '重要を外す' : '重要にする'}</button>${n.state === 'done' ? KEYS.slice(1).map((k, i) => `<button data-a="put" data-k="${k}" class="${k}">${(KIND[n.kind] || KIND.会議)[i + 1].replace('・確認が必要なこと', '')}に入れる</button>`).join('') : ''}${g.sp != null ? '<button data-a="who">話者を変える</button>' : ''}</div>` : ''}`}</div>`; };
function all(w) { const n = open; if (editing) return; $('all').innerHTML = (n.state === 'done' && n.segs.some(g => spots(g).some(x => x.kind !== 'fact')) ? '<p class="none">色の付いた所は、間違っているかもしれない所です。押すと、聞き直して直せます。</p>' : '') + n.segs.map((g, i) => row(n, g, i, w)).join('') || `<p class="none" style="margin-top:20px">${n.state === 'done' ? '声が見つかりませんでした。' : '文字になった発言から順に表示します。'}</p>`; }
function paint(id) { const n = open, i = n.segs.findIndex(s => s.id === id), el = i >= 0 && $('all').querySelector(`[data-i="${CSS.escape(id)}"]`); if (el) el.outerHTML = row(n, n.segs[i], i); }
function select(id) { if (on === id || editing) return; const o = on; on = id; if (o) paint(o); if (id) paint(id); }
$('all').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('say')) { e.preventDefault(); e.target.click(); } };
$('all').onclick = e => {
  const r = e.target.closest('.row'), n = open; if (!r) return; const g = n.segs.find(s => s.id === r.dataset.i), a = e.target.dataset.a, wb = e.target.closest('[data-who]');
  if (wb) return rename(+wb.dataset.who);
  const sp = e.target.closest('[data-w]'); if (sp && n.state === 'done') return review(n, g.id, sp.dataset.w);
  if (e.target.closest('.say')) { select(g.id); return play(g.a); }
  if (a === 'edit') { $('au').pause(); editing = g.id; paint(g.id); const t = $('all').querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  if (a === 'cancel') { editing = null; paint(g.id); }
  if (a === 'save') { const v = $('all').querySelector('textarea').value.trim(), old = g.text; editing = null; if (v && v !== old) { g.text = v; g.edited = true; if (!n.mine) { rebuild(n); sum(); } save(n); const d = Minutes.learn(old, v); if (d && !set.dict.some(x => x.from === d.from)) toast(`いつも「${d.from}」を「${d.to}」に直しますか`, '覚える', () => { set.dict.push(d); saveSet(); let c = 0; for (const s of n.segs) if (!s.edited) { const t = Minutes.applyWords(s.text, [d]); if (t !== s.text) { s.text = t; c++; } } if (!n.mine) rebuild(n); save(n); if (open === n) draw(); toast(c ? `ほかの${c}か所も直しました` : '覚えました'); }); } paint(g.id); }
  if (a === 'star') { if (g.star) n.stars = n.stars.filter(t => starred(n, t) !== g); else n.stars.push(g.a); g.star = !g.star; if (!n.mine) { rebuild(n); sum(); } save(n); paint(g.id); }
  if (a === 'put') { const k = e.target.dataset.k; n.sum ??= Minutes.build(n); if (n.sum[k].some(x => x.at === g.a && x.text === Minutes.clean(g.text))) return toast('もう入っています'); n.sum[k].push({ id: Math.random().toString(36).slice(2, 9), text: Minutes.clean(g.text), at: g.a, who: '', due: Minutes.due(g.text), done: false }); own(n); sum(); toast(e.target.textContent.replace('入れる', '入れました')); }
  if (a === 'who') dialog(`<h2>この発言の話者</h2><div class="opts">${Object.entries(n.names).map(([k, v]) => `<button data-s="${k}">${esc(v)}</button>`).join('')}<button data-s="new">新しい話者</button></div>`, (d, close) => d.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { let k = b.dataset.s; if (k === 'new') { k = Object.keys(n.names).length; n.names[k] = '話者' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[k % 26]; } g.sp = +k; if (!n.mine) rebuild(n); save(n); close(); draw(); }));
};
/* ---- 間違いかもしれない所の確認 ---- */
const seen = new WeakMap(); let nameV = 0;
// 1つの発言の中の、確認したい所。確認済み（g.ok）は除く
function spots(g) {
  const key = g.text + '|' + (g.ok?.length || 0) + '|' + nameV, c = seen.get(g); if (c?.key === key) return c.list;
  const ok = new Set(g.ok), list = [], add = (kind, x) => { if (x.i < 0 || ok.has(x.w) || list.some(y => x.i < y.i + y.w.length && y.i < x.i + x.w.length)) return; list.push({ ...x, kind }); };
  if (set.names.length) for (const x of Check.near(g.text, set.names)) add('name', x);
  for (const x of g.chk || []) add('doubt', { ...x, i: g.text.indexOf(x.w) });
  for (const x of Check.facts(g.text)) add('fact', x);
  list.sort((a, b) => a.i - b.i); seen.set(g, { key, list }); return list;
}
const marked = g => { let o = '', p = 0; for (const x of spots(g)) { if (x.kind === 'fact') continue; o += esc(g.text.slice(p, x.i)) + `<mark class="${x.kind}" data-w="${esc(x.w)}">${esc(x.w)}</mark>`; p = x.i + x.w.length; } return o + esc(g.text.slice(p)); };
// 順に確認する所: まとめに使われた発言の中と、登録した名前に近い所だけ（長い会議で多くなりすぎないように）
function queue(n) {
  const used = n.sum ? ['decisions', 'todos', 'open'].flatMap(k => n.sum[k].map(x => x.text)) : [], out = [];
  for (const g of n.segs) for (const x of spots(g)) if (x.kind === 'name' || used.some(t => t.includes(x.w) && (t.includes(g.text.slice(Math.max(0, x.i - 3), x.i + x.w.length)) || t.includes(g.text.slice(x.i, x.i + x.w.length + 3))))) out.push({ g, ...x });
  return out;
}
const when2 = (g, i) => { let c = 0; for (const [k, t] of g.toks || []) { c += k.trim().length; if (c > i) return t; } return g.a + (g.b - g.a) * i / Math.max(1, g.text.length); };
let until = null; $('au').addEventListener('timeupdate', () => { if (until != null && here() > until) { until = null; $('au').pause(); } });
function review(n, id, word) {
  const later = new Set(), tag = x => x.g.id + '|' + x.w; let done = 0;
  const one = id && n.segs.filter(g => g.id === id).flatMap(g => spots(g).filter(x => x.w === word).map(x => ({ g, ...x })))[0];
  const WHY = { name: '登録した言葉に音が近い所', doubt: '聞き取りに自信がない所', fact: '大事な数字・日付' };
  dialog('', d => {
    const end = () => { if (d.open) return; d.removeEventListener('close', end); until = null; $('au').pause(); if (open === n) draw(); }; d.addEventListener('close', end);
    const fix = (x, v, every) => {
      for (const g of every ? n.segs : [x.g]) { const t = g === x.g ? g.text.slice(0, x.i) + v + g.text.slice(x.i + x.w.length) : g.text.split(x.w).join(v); if (t === g.text) continue; if (n.sum) for (const k of KEYS) for (const y of n.sum[k]) if (n.mine && (every || y.text.includes(g.text.slice(Math.max(0, x.i - 3), x.i + x.w.length)) || y.at === g.a)) y.text = y.text.split(x.w).join(v); g.text = t; g.edited = true; (g.ok ??= []).push(v); }
      if (!n.mine) rebuild(n); save(n);
    };
    const next = () => {
      const rest = one ? (done ? [] : [one]) : queue(n).filter(x => !later.has(tag(x))), x = rest[0]; until = null; $('au').pause();
      if (!x) { if (one) return d.close(); d.innerHTML = `<h2>確認が終わりました</h2><p>${later.size ? `${later.size}か所は、あとで確認できます。` : '印を付けた所は、すべて確認しました。印が付かない間違いもあるため、大事な所は音声でも確かめてください。'}</p><div class="opts"><button class="main" id="end">閉じる</button></div>`; d.querySelector('#end').onclick = () => d.close(); return; }
      const t = x.g.text, a = Math.max(0, x.i - 28), b = x.i + x.w.length, more = n.segs.reduce((c, g) => c + g.text.split(x.w).length - 1, 0) - 1, can = x.alt && x.alt !== x.w;
      d.innerHTML = `<div class="step"><h2>${WHY[x.kind]}</h2>${one ? '' : `<small>残り${rest.length}か所</small>`}</div><p class="say2">${a ? '…' : ''}${esc(t.slice(a, x.i))}<mark class="${x.kind}">${esc(x.w)}</mark>${esc(t.slice(b, b + 28))}${b + 28 < t.length ? '…' : ''}</p>
        ${n.chunks ? `<button id="hear" class="hear">${icon('play')}この前後を聞く</button>` : ''}<div class="opts">${can ? `<button id="alt"${x.kind === 'name' ? ' class="main"' : ''}><small>候補</small>「${esc(x.alt)}」に直す</button>` : ''}<button id="ok">「${esc(x.w)}」で合っている</button></div>
        <label for="fx">ほかの言葉に直す</label><div class="fx"><input id="fx" autocomplete="off" enterkeyhint="done" placeholder="正しい言葉"><button id="put" class="main">直す</button></div>${more > 0 ? `<label class="ck"><input type="checkbox" id="ev"><span>ほかの${more}か所の「${esc(x.w)}」も同じように直す</span></label>` : ''}
        <div class="foot">${one ? '' : '<button id="skip">あとで</button>'}<button id="end">閉じる</button></div>`;
      const Q = s => d.querySelector(s), go = v => { if (!v) return; fix(x, v, Q('#ev')?.checked); done++; next(); };
      if (Q('#hear')) Q('#hear').onclick = async () => { const s = when2(x.g, x.i); until = null; await play(Math.max(0, s - 1.5)); until = s + 3; };
      if (can) Q('#alt').onclick = () => go(x.alt); Q('#ok').onclick = () => { (x.g.ok ??= []).push(x.w); save(n); done++; next(); };
      Q('#put').onclick = () => go(Q('#fx').value.trim()); Q('#fx').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(e.target.value.trim()); } };
      if (Q('#skip')) Q('#skip').onclick = () => { later.add(tag(x)); next(); }; Q('#end').onclick = () => d.close();
    };
    next();
  });
}
function names() {
  dialog(`<h2>人名・用語</h2><p>参加者の名前、社名、専門用語を入れておくと、音が近い間違いを見つけて候補を出します。読みを入れると、より正確になります。</p><div id="nl"></div><button id="na" class="quiet">${icon('add')}追加</button><div class="opts"><button data-x class="main">保存して閉じる</button></div>`, d => {
    const Q = s => d.querySelector(s), draw2 = () => { Q('#nl').innerHTML = set.names.map((x, i) => `<div class="dict nm"><input data-i="${i}" data-f="w" value="${esc(x.w)}" placeholder="例: 高橋" aria-label="言葉"><input data-i="${i}" data-f="y" value="${esc(x.y)}" placeholder="読み: たかはし" aria-label="読み"><button data-r="${i}">消す</button></div>`).join(''); };
    if (!set.names.length) set.names.push({ w: '', y: '' }); draw2();
    Q('#nl').oninput = e => { const t = e.target.dataset; set.names[t.i][t.f] = e.target.value.trim(); }; Q('#nl').onclick = e => { if (e.target.dataset.r) { set.names.splice(+e.target.dataset.r, 1); draw2(); } };
    Q('#na').onclick = () => { set.names.push({ w: '', y: '' }); draw2(); [...d.querySelectorAll('[data-f=w]')].pop().focus(); };
    const end = () => { if (d.open) return; d.removeEventListener('close', end); set.names = set.names.filter(x => x.w); nameV++; saveSet(); if (open) draw(); }; d.addEventListener('close', end);
  });
}
function rename(k) { const n = open; dialog(`<h2>話者の名前</h2><p>この議事録の全体に反映します。</p><input id="nm" value="${/^話者[A-Z]$/.test(n.names[k]) ? '' : esc(n.names[k])}" placeholder="${esc(n.names[k])}" aria-label="名前" autocomplete="off"><div class="opts"><button id="ok" class="main">決める</button></div>`, (d, close) => { const f = () => { const v = d.querySelector('#nm').value.trim(), old = n.names[k]; if (v && v !== old) { n.names[k] = v; if (!n.mine) rebuild(n); else for (const t of n.sum.todos) if (t.who === old) t.who = v; save(n); draw(); } close(); }; d.querySelector('#ok').onclick = f; d.querySelector('#nm').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) f(); }; }); }
$('title').onchange = () => { const v = $('title').value.trim(); if (v) { open.title = v; open.named = true; save(open); } else $('title').value = open.title; };
$('title').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); };
$('back').onclick = () => location.hash = 'list';

/* ---- 再生 ---- */
const au = $('au');
const WIN = 600; let pb = null, moving = false;                       // 音声は10分ずつ読み込む
const here = () => pb && pb.id === open?.id ? pb.off + au.currentTime : +$('seek').value || 0;
async function sound(t) {
  const n = open, off = Math.floor(Math.max(0, Math.min(t, n.sec - .1)) / WIN) * WIN;
  if (pb?.id === n.id && pb.off === off) { au.currentTime = t - off; return true; }
  const cs = await part(n, off / 2, (off + WIN) / 2); if (open !== n) return false;
  if (!cs.length) { toast('この議事録には音声がありません'); return false; }
  moving = true; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(Files.wav(cs)); pb = { id: n.id, off }; au.src = url;
  await new Promise(r => { au.onloadedmetadata = au.onerror = r; }); au.playbackRate = rate; au.currentTime = Math.max(0, t - off); moving = false; return true;
}
async function play(t) { if (!await sound(t == null ? here() : Math.max(0, t - .3))) return; au.play().catch(() => toast('もう一度押すと再生します')); }
au.onended = () => { if (pb && open?.id === pb.id && pb.off + WIN < open.sec) play(pb.off + WIN + .3); };
const fill = () => { const s = $('seek'); s.style.setProperty('--v', (+s.value / (+s.max || 1) * 100).toFixed(2) + '%'); };
let rate = 1; $('rate').onclick = () => { rate = { 1: 1.5, 1.5: 2, 2: .75, .75: 1 }[rate]; au.playbackRate = rate; $('rate').textContent = rate + '倍'; $('rate').setAttribute('aria-label', `再生速度 ${rate}倍`); };
$('pp').onclick = () => au.paused ? play() : au.pause();
au.onplay = au.onpause = () => { $('pp').innerHTML = au.paused ? icon('play') + '再生' : icon('pause') + '停止'; };
au.ontimeupdate = () => { if (moving || !pb || pb.id !== open?.id) return; const t = here(); $('pt').textContent = clock(t); $('seek').value = t; fill(); if (!au.paused && open) { const g = open.segs.find(s => t >= s.a - .35 && t < s.b); if (g) select(g.id); } };
$('seek').oninput = () => { fill(); $('pt').textContent = clock(+$('seek').value); };
$('seek').onchange = async () => { const go = !au.paused; if (await sound(+$('seek').value) && go) au.play().catch(() => {}); };

/* ---- 書き出し ---- */
const secs = n => { const L = KIND[n.kind] || KIND.会議, s = n.sum || { points: [], decisions: [], todos: [], open: [] }; return KEYS.map((k, i) => ({ title: L[i], todo: k === 'todos', list: s[k] })).concat(s.flow?.length ? [{ title: '話題の流れ', list: s.flow.map(x => ({ text: `${clock(x.at)}〜 ${x.words.join('・')}` })) }] : []).concat(n.memos.length ? [{ title: 'メモ', list: n.memos }] : []).filter(x => x.list.length); };
const lines = n => n.segs.map((g, i) => [clock(g.a), g.sp != null ? n.names[g.sp] : '', g.text]);
const text = (n, full) => `${n.title}\n${$('meta').textContent.replace(/　/g, ' / ')}\n\n` + secs(n).map(s => `■ ${s.title}\n` + s.list.map(x => s.todo ? `${x.done ? '[済]' : '[ ]'} ${x.text}（担当: ${x.who || '未定'} / 期限: ${x.due || '未定'}）` : '・' + x.text).join('\n')).join('\n\n') + (full ? '\n\n■ 全文\n' + lines(n).map(l => `[${l[0]}] ${l[1] ? l[1] + ': ' : ''}${l[2]}`).join('\n') : '') + '\n';
const fname = n => (n.title.replace(/[\\/:*?"<>|\n]/g, ' ').trim() || '議事録').slice(0, 60);
async function out(name, blob) {
  const cap = self.claude?.use ? await Promise.race([claude.use('downloads'), new Promise(r => setTimeout(r, 4000, null))]).catch(() => null) : null;
  if (cap) { try { await cap.save({ filename: name, data: blob }); toast('保存しました'); } catch (e) { if (e?.code !== 'declined') toast('ここでは保存できません。コピーをお使いください', null, null, 5000); } return; }
  if (self.claude) return toast('ここでは保存できません。コピーをお使いください', null, null, 5000);
  if (navigator.standalone) { const f = new File([blob], name, { type: blob.type || 'application/octet-stream' }); if (navigator.canShare?.({ files: [f] })) try { await navigator.share({ files: [f] }); return; } catch (e) { if (e?.name === 'AbortError') return; } }     // iPhoneのホーム画面から開いたときは、保存先を選ぶ画面を出す
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('保存しました');
}
$('share').onclick = () => { const n = open; dialog('<h2>書き出す</h2><div class="opts"><button data-o="copy">まとめをコピー</button><button data-o="full">全文もコピー</button><button data-o="docx">Wordファイル</button><button data-o="txt">テキストファイル</button><button data-o="wav">音声</button></div><p>書き出したファイルやコピーの共有先は、ご自身で選んでください。</p>', (d, close) => d.querySelectorAll('[data-o]').forEach(b => b.onclick = async () => { const o = b.dataset.o; close();
  if (o === 'copy' || o === 'full') return navigator.clipboard.writeText(text(n, o === 'full')).then(() => toast('コピーしました')).catch(() => toast('コピーできませんでした'));
  if (o === 'txt') return out(fname(n) + '.txt', new Blob(['\ufeff' + text(n, true)], { type: 'text/plain' }));
  if (o === 'docx') return out(fname(n) + '.docx', Files.docx({ title: n.title, meta: $('meta').textContent, sections: secs(n).map(s => s.todo ? { title: s.title, rows: [['内容', '担当', '期限'], ...s.list.map(x => [(x.done ? '（済）' : '') + x.text, x.who || '未定', x.due || '未定'])] } : { title: s.title, items: s.list.map(x => x.text) }), lines: lines(n) }));
  toast('音声を用意しています', null, null, 6e5); const zip = !!self.claude, bs = []; let len = 0, crc = 0;
  for (let i = 0; i < n.chunks; i += 300) { const b = new Blob(await part(n, i, i + 300)); len += b.size; bs.push(b); }
  if (!len) return toast('この議事録には音声がありません'); const h = Files.wavHead(len); if (zip) { crc = Files.crc(h); for (const b of bs) crc = Files.crc(new Uint8Array(await b.arrayBuffer()), crc); }
  const w = new Blob([h, ...bs], { type: 'audio/wav' }); out(fname(n) + (zip ? '.zip' : '.wav'), zip ? Files.zip([[fname(n) + '.wav', { blob: w, crc }]]) : w); })); };

/* ---- その他・設定 ---- */
$('more').onclick = () => { const n = open; dialog(`<h2>この議事録</h2><label for="kd">種類</label><select id="kd">${Object.keys(KIND).map(k => `<option${k === n.kind ? ' selected' : ''}>${k}</option>`).join('')}</select><label for="pc">話者を分け直す（人数が分かると正確になります）</label><select id="pc"><option value="">選んでください</option><option value="0">人数は自動</option>${[2, 3, 4, 5, 6, 7, 8].map(i => `<option value="${i}">${i}人</option>`).join('')}</select><div class="opts"><button id="re">まとめを作り直す</button><button id="rt">文字起こしをやり直す（${model() === 'light' ? '標準' : '高精度'}）</button><button id="da">音声だけ消す</button><button id="del" class="bad">議事録を消す</button><button data-x>閉じる</button></div>`, (d, close) => {
  const Q = s => d.querySelector(s), idle = () => { if (n.state !== 'done' || n.busy || live) { close(); toast('いまの処理が終わってからお試しください'); return false; } return true; };
  Q('#kd').onchange = e => { n.kind = set.kind = e.target.value; save(n); saveSet(); sum(); };
  Q('#pc').onchange = e => { if (e.target.value === '' || !idle()) return; const v = +e.target.value; close(); if (!n.chunks) return toast('音声が無いため、話者を分け直せません'); n.want = v; n.busy = true; status(); pump(); };
  Q('#re').onclick = async () => { if (!idle()) return; close(); if (n.mine && !await ask('まとめを作り直しますか', '手で直した内容は消えます。', '作り直す')) return; rebuild(n); save(n); draw(); toast('作り直しました'); };
  Q('#rt').onclick = async () => { if (!idle()) return; close(); if (!(await part(n, 0, 1)).length) return toast('この議事録には音声がありません'); if (!await ask('文字起こしをやり直しますか', '全文とまとめに加えた修正は消えます。', 'やり直す')) return; n.segs = []; n.sum = null; n.names = {}; n.state = 'todo'; n.mine = false; on = editing = null; await save(n); draw(); if (ready) { drop(); } pump(); };
  Q('#da').onclick = async () => { if (!idle()) return; close(); if (!await ask('音声を消しますか', '文字起こしとまとめは残ります。音声は元に戻せません。', '音声を消す', true)) return; await tx('audio', 'readwrite', s => s.delete(range(n.id))); n.chunks = 0; delete n.want; save(n); au.pause(); au.removeAttribute('src'); pb = null; toast('音声を消しました'); };
  Q('#del').onclick = async () => { if (n.busy || (cur === n && !failMsg)) { close(); return toast('いまの処理が終わってからお試しください'); } close(); if (!await ask('この議事録を消しますか', '音声も一緒に消え、元に戻せません。', '消す', true)) return; await tx('audio', 'readwrite', s => s.delete(range(n.id))); await tx('notes', 'readwrite', s => s.delete(n.id)); notes = notes.filter(x => x !== n); if (cur === n) { cur = null; failMsg = ''; drop(); pump(); } location.hash = 'list'; toast('消しました'); };
}); };
// バックアップの中身を確かめ、使える項目だけを取り込む
function restore(n) {
  const num = v => Number.isFinite(+v) && v != null ? +v : null, str = v => String(v ?? ''), arr = v => Array.isArray(v) ? v : [], rid = () => Math.random().toString(36).slice(2, 9);
  const item = x => ({ id: rid(), text: str(x?.text), at: num(x?.at), who: str(x?.who), due: str(x?.due), done: !!x?.done, star: !!x?.star });
  const m = { ...blank(num(n.at) || Date.now(), str(n.title) || '議事録'), id: str(n.id), named: !!n.named, sec: num(n.sec) || 0, state: 'done', mine: !!n.mine, kind: KIND[n.kind] ? n.kind : '会議', names: {}, stars: arr(n.stars).map(num).filter(x => x != null), memos: arr(n.memos).map(x => ({ t: num(x?.t), text: str(x?.text) })) };
  for (const [k, v] of Object.entries(n.names || {})) if (/^\d+$/.test(k)) m.names[k] = str(v);
  m.segs = n.segs.map(s => ({ id: str(s?.id) || rid(), a: num(s?.a) || 0, b: num(s?.b) || 0, text: str(s?.text), raw: str(s?.raw ?? s?.text), sp: num(s?.sp), star: !!s?.star, edited: !!s?.edited, ok: arr(s?.ok).map(str), ...(Array.isArray(s?.chk) ? { chk: s.chk.map(x => ({ w: str(x?.w), alt: str(x?.alt) })).filter(x => x.w) } : {}), toks: arr(s?.toks).filter(k => Array.isArray(k)).map(k => [str(k[0]), num(k[1]) || 0]) }));
  for (const s of m.segs) if (s.sp != null) m.names[s.sp] ??= '話者' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[s.sp % 26];
  if (n.sum) m.sum = { v: +n.sum.v || 1, flow: arr(n.sum.flow).map(x => ({ at: num(x?.at) || 0, words: arr(x?.words).map(str), text: str(x?.text) })), words: arr(n.sum.words).map(str), ...Object.fromEntries(KEYS.map(k => [k, arr(n.sum[k]).map(item)])) }; else rebuild(m);
  renew(m); return m;
}
async function settings() {
  const hi = await fetch('models/manifest.json').then(r => r.json()).then(j => !!j.haas).catch(() => true);
  const e = await navigator.storage?.estimate?.().catch(() => null);
  dialog(`<h2>設定</h2><h3>文字起こしの精度</h3><label class="ck"><input type="radio" name="m" value="light" ${model() === 'light' ? 'checked' : ''}><span><b>標準</b>（約${self.claude ? 240 : 200}MB）<br>スマホ向け。速くて軽い</span></label><label class="ck" ${hi ? '' : 'hidden'}><input type="radio" name="m" value="accurate" ${model() === 'accurate' ? 'checked' : ''}><span><b>高精度</b>（約550MB）<br>誤りが減る。新しめのスマホやパソコン向け。iPhoneではメモリ不足で動かないことがあります</span></label>
  <h3>話者</h3><label class="ck"><input id="sp" type="checkbox" ${set.split ? 'checked' : ''}><span>終わったら自動で話者を分ける</span></label>
  <label class="ck"><input id="ck" type="checkbox" ${set.check ? 'checked' : ''}><span>聞き取りに自信がない所に印を付ける<br>高精度のときだけ。時間が約2倍かかり、見つかるのは誤りの2〜3割です</span></label>
  <h3>人名・用語</h3><p>音が近い間違いを見つけて、候補を出します。</p><button id="nm" class="quiet">登録する${set.names.length ? `（${set.names.length}件）` : ''}</button>
  <h3>いつも直す言葉</h3><p>決まった間違いを、いつも自動で直します。</p><div id="dc"></div><button id="da" class="quiet">言葉を追加</button>
  <h3>バックアップと復元</h3><p>文字とまとめをファイルに保存します（音声は含みません）。</p><div class="opts"><button id="bk">バックアップを保存</button><button id="rs">バックアップから戻す</button><input id="rf" type="file" accept=".json,application/json" hidden><button data-x class="main">閉じる</button></div><p>${e?.usage ? `使用中の容量 約${Math.round(e.usage / 1e6)}MB。` : ''}データはこのブラウザの中だけにあります。閲覧データを消すと議事録も消えるため、ときどきバックアップを保存してください。</p><p>アプリの版: ${esc(await version() || '不明')}</p>`, (d, close) => {
    const Q = s => d.querySelector(s), dc = () => { Q('#dc').innerHTML = set.dict.map((x, i) => `<div class="dict"><input data-i="${i}" data-f="from" value="${esc(x.from)}" placeholder="間違い" aria-label="間違い"><span>→</span><input data-i="${i}" data-f="to" value="${esc(x.to)}" placeholder="正しい" aria-label="正しい"><button data-r="${i}">消す</button></div>`).join(''); };
    dc(); Q('#dc').oninput = e => { const t = e.target.dataset; set.dict[t.i][t.f] = e.target.value.trim(); saveSet(); }; Q('#dc').onclick = e => { if (e.target.dataset.r) { set.dict.splice(+e.target.dataset.r, 1); saveSet(); dc(); } };
    Q('#da').onclick = () => { set.dict.push({ from: '', to: '' }); dc(); [...d.querySelectorAll('[data-f=from]')].pop().focus(); };
    d.querySelectorAll('[name=m]').forEach(r => r.onchange = () => { set.model = r.value; saveSet(); if (!failMsg && (live || pumping)) toast('次の文字起こしから切り替わります'); else { failMsg = ''; drop(); cur = null; pump(); } status(); });
    const tidy = () => { if (d.open) return; d.removeEventListener('close', tidy); set.dict = set.dict.filter(x => x.from && x.to); saveSet(); }; d.addEventListener('close', tidy);
    Q('#sp').onchange = e => { set.split = e.target.checked; saveSet(); }; Q('#ck').onchange = e => { set.check = e.target.checked; saveSet(); }; Q('#nm').onclick = () => { close(); names(); };
    Q('#bk').onclick = () => { close(); const t = new Date(); out(`議事録のバックアップ ${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}.json`, new Blob([JSON.stringify({ app: 'gijiroku', v: 1, notes: notes.filter(n => n.state === 'done').map(({ busy, want, ...n }) => n), dict: set.dict, names: set.names })], { type: 'application/json' })); };
    Q('#rs').onclick = () => Q('#rf').click();
    Q('#rf').onchange = async e => { try { const j = JSON.parse(await e.target.files[0].text()); if (j.app !== 'gijiroku' || !Array.isArray(j.notes)) throw 0; let c = 0; for (const n of j.notes) if (n?.id && Array.isArray(n.segs) && !notes.some(x => x.id === n.id)) { const m = restore(n); await save(m); notes.push(m); c++; } for (const x of j.dict || []) if (x.from && x.to && !set.dict.some(y => y.from === x.from)) set.dict.push({ from: String(x.from), to: String(x.to) }); for (const x of j.names || []) if (x?.w && !set.names.some(y => y.w === x.w)) set.names.push({ w: String(x.w), y: String(x.y || '') }); nameV++; saveSet(); close(); list(); toast(`${c}件を戻しました`); } catch { toast('このファイルはバックアップとして読めませんでした'); } };
  });
}
$('openSet').onclick = settings;
$('howto').onclick = () => dialog(`<h2>使い方</h2><h3>録音</h3><p>スマホを話す人の近くに置き、画面を開いたままにしてください。画面を消したり別のアプリに移ったりすると、録音が止まることがあります。長い会議は充電しながら録るか、標準の録音アプリで録って「音声ファイル」から入れる方法が確実です。何時間でも扱えます。</p><h3>確かめる・直す</h3><p>全文の文に触れると、その箇所の音が流れます。「直す」で書き直すと、同じ間違いを次から自動で直せます。</p><h3>データの扱い</h3><p>音声も文字も外部へ送りません。${self.claude ? '' : '一度準備が済めば、機内モードでも使えます。'}</p><h3>録音の前に</h3><p>参加者に録音することを伝え、同意を得てください。</p><div class="opts"><button data-x class="main">閉じる</button></div>`);

/* ---- 更新: 録音も文字起こしもしていないときに、自動で新しい版へ切り替える ---- */
const calm = () => !live && !importing && !pumping && !editing && !document.querySelector('dialog[open]') && !document.activeElement?.isContentEditable && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
async function update() {
  const sw = navigator.serviceWorker; let had = !!sw.controller, turn = false;
  sw.addEventListener('controllerchange', () => { if (had) turn = true; had = true; });
  const r = await sw.register('sw.js').catch(() => null); if (!r) return;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  setInterval(() => { if (!calm()) return; if (turn) { turn = false; location.reload(); } else if (r.waiting && owner && had) r.waiting.postMessage('go'); }, 1500);
}
const version = async () => { try { return (await caches.keys()).filter(k => k.startsWith('gijiroku-app-')).map(k => k.slice(13, 19)).join(' / '); } catch { return ''; } };

/* ---- 画面の切り替えと起動 ---- */
function route() {
  if (live) return show('rec');
  const n = notes.find(x => x.id === location.hash.slice(1)); if (open !== n) { au.pause(); au.removeAttribute('src'); pb = null; $('pt').textContent = '0:00'; $('seek').value = 0; on = editing = null; } 
  open = n || null; if (n) { tab = 'sum'; if (n.state === 'todo') tab = 'all'; $('seek').max = n.sec; fill(); show('note'); draw(); scrollTo(0, 0); } else { show('home'); list(); status(); }
}
addEventListener('hashchange', route); addEventListener('beforeunload', e => { if (live || importing) e.preventDefault(); });
(async () => {
  try {
    if (navigator.locks) owner = await new Promise(ok => { navigator.locks.request('gijiroku', { ifAvailable: true }, l => { ok(!!l); if (l) return new Promise(() => {}); }).catch(() => ok(true)); });
    if (!owner) navigator.locks.request('gijiroku', () => location.reload()).catch(() => {});       // もう一方が閉じたら引き継ぐ
    notes = await tx('notes', 'readonly', s => s.getAll()); Object.assign(set, await tx('set', 'readonly', s => s.get('main')));
    if (owner) for (const n of notes) { delete n.busy; if (n.state === 'recording') { const ks = await tx('audio', 'readonly', s => s.getAllKeys(range(n.id))); n.chunks = ks.length ? ks[ks.length - 1][1] + 1 : 0; n.sec = n.chunks * 2; if (n.chunks) { n.state = 'todo'; rest++; await save(n); } else { await tx('notes', 'readwrite', s => s.delete(n.id)); n.gone = 1; } } }
    notes = notes.filter(n => !n.gone);
    if (owner) for (const n of notes) if (renew(n)) await save(n);
    if (owner) { const ids = new Set(notes.map(n => n.id)), lost = new Set(); for (const k of await tx('audio', 'readonly', s => s.getAllKeys())) if (!ids.has(k[0])) lost.add(k[0]); for (const id of lost) await tx('audio', 'readwrite', s => s.delete(range(id))); }
  } catch (e) { console.warn(e); $('notice').innerHTML = '<div class="card"><p>このブラウザではデータを保存できません。プライベートブラウズを解除して開き直してください。</p></div>'; $('go').disabled = $('imp').disabled = true; return; }
  route(); if (notes.some(n => n.state === 'todo' || n.want != null)) pump();
  if (!self.claude && 'serviceWorker' in navigator && isSecureContext) update();
})();
}
