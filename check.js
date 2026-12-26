// 確認したい所を見つける: 聞き取りが揺れた所、数字や日付、登録した言葉に音が近い所
(() => {
'use strict';
const CLS = c => /[\u4e00-\u9fff々]/.test(c) ? 'k' : /[\u30a0-\u30ff]/.test(c) ? 't' : /[A-Za-z0-9０-９.%％]/.test(c) ? 'n' : /[\u3040-\u309f]/.test(c) ? 'h' : '';
const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
const NUM = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const flat = s => hira(s).toLowerCase().replace(/[一二三四五六七八九〇]/g, c => NUM[c]).replace(/[\s、。？?！!っー]/g, '');

// 2回の聞き取り a・b を比べ、違った所を言葉のまとまりで返す: [{ i, w, alt }]（i は a の中の位置）
function diff(a, b) {
  const skip = c => /[\s、。？?！!]/.test(c), A = [], B = []; for (let i = 0; i < a.length; i++) if (!skip(a[i])) A.push(i); for (let i = 0; i < b.length; i++) if (!skip(b[i])) B.push(i);
  const n = A.length, m = B.length; if (!n || n > 400 || m > 400) return [];
  const w = m + 1, d = new Uint16Array((n + 1) * w); for (let i = 0; i <= n; i++) d[i * w] = i; for (let j = 0; j <= m; j++) d[j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i * w + j] = Math.min(d[(i - 1) * w + j] + 1, d[i * w + j - 1] + 1, d[(i - 1) * w + j - 1] + (a[A[i - 1]].toLowerCase() === b[B[j - 1]].toLowerCase() ? 0 : 1));
  if (d[n * w + m] > Math.max(6, n * .6)) return [{ i: A[0], w: a.slice(A[0], A[n - 1] + 1), alt: b.slice(B[0] ?? 0, (B[m - 1] ?? -1) + 1) }];     // 全体が違う
  const pair = new Int32Array(n).fill(-1); let i = n, j = m;
  while (i && j) { const same = a[A[i - 1]].toLowerCase() === b[B[j - 1]].toLowerCase(); if (d[i * w + j] === d[(i - 1) * w + j - 1] + (same ? 0 : 1)) { if (same) pair[i - 1] = j - 1; i--; j--; } else if (d[i * w + j] === d[(i - 1) * w + j] + 1) i--; else j--; }
  // 一致した文字にはさまれた範囲を取り出し、近いものはまとめる
  const gaps = []; let p = -1, q = -1;
  for (let x = 0; x <= n; x++) { const y = x === n ? m : pair[x]; if (y < 0) continue; if (x - p > 1 || y - q > 1) { const l = gaps[gaps.length - 1]; if (l && p + 1 - l[1] <= 2) { l[1] = x; l[3] = y; } else gaps.push([p + 1, x, q + 1, y]); } p = x; q = y; }
  const wide = [];
  for (let [s, e, u, v] of gaps) {
    // 漢字や数字の途中から始まらないよう、言葉の切れ目まで広げる
    const grow = () => { while (s > 0 && u > 0 && pair[s - 1] === u - 1 && CLS(a[A[s - 1]]) !== 'h' && (CLS(a[A[s - 1]]) === CLS(a[A[s]] || '') || CLS(b[B[u - 1]]) === CLS(b[B[u]] || ''))) { s--; u--; } while (e < n && v < m && pair[e] === v && CLS(a[A[e]]) !== 'h' && (CLS(a[A[e]]) === CLS(a[A[e - 1]] || '') || CLS(b[B[v]]) === CLS(b[B[v - 1]] || ''))) { e++; v++; } };
    grow(); for (let k = 0; e - s < 2 && k < 2; k++) { if (s > 0 && pair[s - 1] === u - 1 && u > 0) { s--; u--; } else if (e < n && pair[e] === v) { e++; v++; } } grow();
    if (v <= u && s > 0 && u > 0 && pair[s - 1] === u - 1) { s--; u--; }
    const l = wide[wide.length - 1]; if (l && s < l[1]) { l[1] = Math.max(l[1], e); l[3] = Math.max(l[3], v); } else wide.push([s, e, u, v]);
  }
  const out = [];
  for (const [s, e, u, v] of wide) {
    if (e <= s) continue; const x = a.slice(A[s], A[e - 1] + 1), y = v > u ? b.slice(B[u], B[v - 1] + 1) : '';
    if (flat(x) === flat(y) || (/[\u4e00-\u9fff]/.test(x) && y && !/[^\u3040-\u309fー、。]/.test(y)) || (!flat(x) && !flat(y))) continue;       // 書き方だけの違い
    out.push({ i: A[s], w: x, alt: y.length <= 24 ? y : '' });
  }
  return out;
}

// 数字・日付・金額
const FACT = /(?:[0-9０-９][0-9０-９,，.]*|[一二三四五六七八九十百千]+)(?:兆|億|万|千|百)*(?:円|ドル|％|%|パーセント|割|月[0-9０-９一二三四五六七八九十]+日|月末?|日|時半?|時[0-9０-９]+分|分|年|週間?|か月|ヶ月|カ月|人|名|個|件|台|本|枚|冊|部|社|店|箱|回|倍|キロ|メートル|グラム)|(?:来週|今週|再来週|次の)?[月火水木金土日]曜日?/g;
const facts = t => [...t.matchAll(FACT)].filter(m => !/^(?:一人|一回|一部|一日|一時|一個|一本|一件|一分)$/.test(m[0])).map(m => ({ i: m.index, w: m[0] }));

/* 登録した言葉に音が近い所 */
let table = null;
const read = c => { if (!table) { table = new Map(); for (const x of (typeof module === 'object' ? require('./yomi.js') : self.YOMI || '').split(',')) table.set(x[0], x.slice(1).split(' ')); } return CLS(c) === 'k' ? table.get(c) || null : /[\u3040-\u30ff]/.test(c) ? [hira(c)] : null; };
const DAKU = { が: 'か', ぎ: 'き', ぐ: 'く', げ: 'け', ご: 'こ', ざ: 'さ', じ: 'し', ず: 'す', ぜ: 'せ', ぞ: 'そ', だ: 'た', ぢ: 'ち', づ: 'つ', で: 'て', ど: 'と', ば: 'は', び: 'ひ', ぶ: 'ふ', べ: 'へ', ぼ: 'ほ' };
const eq = (a, b) => a === b || DAKU[a] === b || DAKU[b] === a;
const step = (row, r, y) => { for (const c of r) { const nx = [row[0] + 1]; for (let j = 1; j <= y.length; j++) nx[j] = Math.min(row[j] + 1, nx[j - 1] + 1, row[j - 1] + (eq(c, y[j - 1]) ? 0 : 1)); row = nx; } return row; };
const TITLE = /^(?:さん|くん|君|ちゃん|様|さま|氏|先生|部長|課長|係長|社長|主任|店長|専務|常務)/;
// 読みが無いときは、漢字の読みの組み合わせから推測する
function sounds({ w, y }) { if (y) return [hira(y).replace(/[^ぁ-んー]/g, '')]; let all = ['']; for (const c of w) { const r = read(c); if (!r) return []; all = all.flatMap(a => r.map(x => a + x)).slice(0, 400); } return all.filter(x => x.length >= 2); }
const memo = new Map(), base = c => DAKU[c] || c;
function near(t, words) {
  const out = [], rd = [...Array(t.length)].map((_, i) => read(t[i])), head = rd.map(r => r && new Set(r.map(y => base(y[0]))));   // 読みの1文字目で先に絞る
  const tt = [...t.matchAll(new RegExp(TITLE.source.slice(1), 'g'))].map(m => m.index), soon = i => tt.some(k => k > i && k <= i + 14);
  for (const x of words) {
    if (!x.w) continue; const key = x.w + '|' + (x.y || ''); let ys = memo.get(key); if (!ys) memo.set(key, ys = sounds(x)); if (!ys.length) continue; const h = [...new Set(ys.map(y => base(y[0])))]; if (!head.some(s => s && h.some(c => s.has(c)))) continue;
    const busy = new Uint8Array(t.length); for (let i = t.indexOf(x.w); i >= 0; i = t.indexOf(x.w, i + 1)) busy.fill(1, i, i + x.w.length);
    for (let i = 0; i < t.length; i++) {
      if (!head[i] || !h.some(c => head[i].has(c))) continue;
      if (busy[i] || (i && CLS(t[i]) === 'k' && CLS(t[i - 1]) === 'k')) continue; const first = rd[i], hon = soon(i); let best = null;
      for (const y of ys) {
        if (y.length < 2 || !first.some(r => eq(r[0], y[0]))) continue;
        const most = hon || (x.y && y.length >= 5) ? 1 : 0; let row = most ? Array.from({ length: y.length + 1 }, (_, j) => j) : null, pos = [0];
        for (let j = i; j < t.length && j < i + Math.max(8, y.length + 1) && !busy[j]; j++) {
          const rs = rd[j]; if (!rs) break; let d;
          if (most) { const rows = rs.map(r => step(row, r, y)); row = rows[0].map((_, k) => Math.min(...rows.map(r => r[k]))); if (Math.min(...row) > most) break; d = row[y.length]; }
          else { const nx = []; for (const p of pos) for (const r of rs) { let k = 0; while (k < r.length && p + k < y.length && eq(r[k], y[p + k])) k++; if (k === r.length && !nx.includes(p + k)) nx.push(p + k); } pos = nx; if (!pos.length) break; d = pos.includes(y.length) ? 0 : 9; }   // ぴったり合う時だけ拾う場合は、速い方法で比べる
          const s = t.slice(i, j + 1), after = t.slice(j + 1), titled = TITLE.test(after), kana = !/[\u4e00-\u9fff\u30a0-\u30ff]/.test(s);
          if (CLS(t[j]) === 'k' && CLS(t[j + 1] || '') === 'k' && !titled) continue;                              // 熟語の途中で切らない
          if (y.length < 3 && !titled) continue;
          const allow = titled && y.length >= 3 ? 1 : x.y && y.length >= 5 ? 1 : 0;
          if (d > allow || (kana && !titled && (d || y.length < 4))) continue;
          if (!best || d < best.d || (d === best.d && s.length > best.w.length)) best = { i, w: s, alt: x.w, d };
        }
      }
      if (best) { out.push(best); i += best.w.length - 1; }
    }
  }
  return out;
}
const api = { diff, facts, near };
if (typeof module === 'object') module.exports = api; else self.Check = api;
})();
