// 声の特徴（192個の数）を計算する。同じ人の声ほど近い値になる。
'use strict';
(() => {
const N = 512, LEN = 400, HOP = 160, MEL = 80;
const win = Float64Array.from({ length: LEN }, (_, i) => Math.pow(.5 - .5 * Math.cos(2 * Math.PI * i / (LEN - 1)), .85));
const mel = f => 1127 * Math.log(1 + f / 700), lo = mel(20), step = (mel(7600) - lo) / (MEL + 1);
const bank = Array.from({ length: MEL }, (_, m) => { const l = lo + m * step, c = l + step, r = c + step, w = []; for (let k = 0; k < N / 2; k++) { const x = mel(k * 16000 / N); if (x > l && x < r) w.push([k, x <= c ? (x - l) / (c - l) : (r - x) / (r - c)]); } return w; });
const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let s = 2; s <= N; s <<= 1) for (let i = 0, h = s >> 1, d = N / s; i < N; i += s) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, c = cos[k * d], t = sin[k * d], x = re[b] * c - im[b] * t, y = re[b] * t + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
}
function feats(x) {
  const T = Math.floor((x.length + HOP / 2) / HOP), out = new Float32Array(T * MEL), re = new Float64Array(N), im = new Float64Array(N), f = new Float64Array(LEN), L = x.length;
  for (let t = 0; t < T; t++) {
    const s = t * HOP + HOP / 2 - LEN / 2; let m = 0;
    for (let i = 0; i < LEN; i++) { let j = s + i; while (j < 0 || j >= L) j = j < 0 ? -j - 1 : 2 * L - 1 - j; f[i] = x[j]; m += f[i]; }
    m /= LEN; for (let i = 0; i < LEN; i++) f[i] -= m;
    for (let i = LEN - 1; i > 0; i--) f[i] -= .97 * f[i - 1]; f[0] -= .97 * f[0];
    re.fill(0); im.fill(0); for (let i = 0; i < LEN; i++) re[i] = f[i] * win[i];
    fft(re, im);
    for (let b = 0; b < MEL; b++) { let e = 0; for (const [k, w] of bank[b]) e += w * (re[k] * re[k] + im[k] * im[k]); out[t * MEL + b] = Math.log(Math.max(e, 1.1920929e-7)); }
  }
  for (let b = 0; b < MEL; b++) { let m = 0; for (let t = 0; t < T; t++) m += out[t * MEL + b]; m /= T; for (let t = 0; t < T; t++) out[t * MEL + b] -= m; }
  return { data: out, T };
}
let ses = null;
const api = {
  async load(ort, model) { ses = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }); api.ort = ort; },
  async embed(x) { const f = feats(x), r = await ses.run({ [ses.inputNames[0]]: new api.ort.Tensor('float32', f.data, [1, f.T, MEL]) }), v = Float32Array.from(r[ses.outputNames[0]].data), n = Math.hypot(...v); return v.map(a => a / n); },
};
if (typeof module === 'object') module.exports = api; else self.Voice = api;
})();
