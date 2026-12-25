// 音声・動画ファイルを少しずつ読み、16kHz・モノラル・16bitの2秒ごとのかたまりにして返す。
// 全体をメモリに載せないので、数時間のファイルも扱える。
'use strict';
(() => {
const CH = 32000;
const lib = () => self.Mediabunny ? Promise.resolve() : new Promise((ok, ng) => { const s = document.createElement('script'); s.src = 'vendor/mediabunny.js'; s.onload = ok; s.onerror = () => ng(new Error('importer')); document.head.append(s); });

// 続けて渡された音を16kHzに変換し、2秒ごとに切り出す
function sink() {
  let out = new Int16Array(CH), n = 0, pos = 0, sum = 0, cnt = 0, last = 0; const full = [];
  const put = v => { out[n++] = Math.max(-1, Math.min(1, v)) * 32767; if (n === CH) { full.push(out); out = new Int16Array(CH); n = 0; } };
  return {
    add(x, rate) {
      const step = rate / 16000;
      if (step === 1) for (const v of x) put(v);
      else if (step > 1) for (const v of x) { sum += v; cnt++; pos++; if (pos >= step) { pos -= step; put(sum / cnt); sum = cnt = 0; } }
      else for (const v of x) { while (pos < 1) { put(last + (v - last) * pos); pos += step; } pos -= 1; last = v; }
    },
    take: () => full.splice(0), rest: () => n ? out.slice(0, n) : null,
  };
}
const mono = chans => { if (chans.length === 1) return chans[0]; const m = new Float32Array(chans[0].length); for (const c of chans) for (let i = 0; i < m.length; i++) m[i] += c[i] / chans.length; return m; };
const whole = async buf => { const b = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(buf); return mono(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))); };

// AACの各コマに見出し（ADTS）を付け、単独で再生できる形にする
function adts(cfg) {
  const d = cfg.description && new Uint8Array(cfg.description.buffer || cfg.description, cfg.description.byteOffset || 0, cfg.description.byteLength);
  const R = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  let type = 2, fi = R.indexOf(cfg.sampleRate), ch = cfg.numberOfChannels;
  if (d && d.length > 1) { type = d[0] >> 3; fi = (d[0] & 7) << 1 | d[1] >> 7; ch = d[1] >> 3 & 15; }
  if (type > 4 || type < 1) type = 2;
  if (fi < 0 || fi > 12) return null;
  return p => { const l = p.length + 7, o = new Uint8Array(l); o.set([0xff, 0xf1, type - 1 << 6 | fi << 2 | ch >> 2, (ch & 3) << 6 | l >> 11, l >> 3 & 255, (l & 7) << 5 | 0x1f, 0xfc]); o.set(p, 7); return o; };
}

async function* read(file, onProgress) {
  const s = sink(); let input = null, track = null, sec = 0;
  try {
    await lib(); const B = Mediabunny; input = new B.Input({ source: new B.BlobSource(file), formats: B.ALL_FORMATS });
    track = await input.getPrimaryAudioTrack(); if (track) sec = await track.computeDuration();
  } catch (e) { console.warn(e); track = null; }
  const tell = t => onProgress(sec ? Math.min(1, t / sec) : 0);
  if (track && await track.canDecode().catch(() => false)) {
    for await (const a of new Mediabunny.AudioSampleSink(track).samples()) {
      const cs = Array.from({ length: a.numberOfChannels }, (_, planeIndex) => { const x = new Float32Array(a.numberOfFrames); a.copyTo(x, { planeIndex, format: 'f32-planar' }); return x; });
      s.add(mono(cs), a.sampleRate); tell(a.timestamp); a.close(); yield* s.take();
    }
  } else {
    const cfg = track && await track.getDecoderConfig().catch(() => null), wrap = cfg && (/^mp4a/.test(cfg.codec) ? adts(cfg) : cfg.codec === 'mp3' ? p => p : null);
    if (wrap) {                                                      // 新しい復号機能が無いブラウザ: 約1分ずつ復号する
      let parts = [], from = 0;
      const flush = async () => { if (parts.length) { const x = await whole(await new Blob(parts).arrayBuffer()); parts = []; s.add(x, 16000); } };
      for await (const p of new Mediabunny.EncodedPacketSink(track).packets()) { parts.push(wrap(p.data)); if (p.timestamp - from >= 60) { from = p.timestamp; await flush(); tell(from); yield* s.take(); } }
      await flush(); yield* s.take();
    } else {
      if (file.size > 150e6) throw Object.assign(new Error('large'), { name: 'TooLarge' });
      const x = await whole(await file.arrayBuffer()); for (let i = 0; i < x.length; i += 960000) { s.add(x.subarray(i, i + 960000), 16000); onProgress(i / x.length); yield* s.take(); }
    }
  }
  const r = s.rest(); if (r) yield r; input?.dispose?.();
}
self.Importer = { read, adts };
})();
