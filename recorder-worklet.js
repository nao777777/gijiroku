// マイクの音を16kHz・16bitにして、2秒ごとに渡す（音が途中で失われないよう細かく保存するため）
class Rec extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(32000); this.n = 0; this.pos = 0; this.sum = 0; this.cnt = 0; this.peak = 0; this.on = true;
    this.port.onmessage = ({ data }) => { if (data === 'pause') this.on = false; if (data === 'resume') this.on = true; if (data === 'end') { this.port.postMessage({ pcm: this.buf.slice(0, this.n), end: true }); this.n = 0; this.on = false; } }; }
  process([inp]) {
    const x = inp[0]; if (!x) return true;
    const step = sampleRate / 16000;
    for (const v of x) {
      this.peak = Math.max(this.peak, Math.abs(v)); this.sum += v; this.cnt++; this.pos++;
      if (this.pos >= step) { this.pos -= step; const m = this.sum / this.cnt; this.sum = this.cnt = 0;
        if (this.on) { this.buf[this.n++] = Math.max(-1, Math.min(1, m)) * 32767; if (this.n === 32000) { this.port.postMessage({ pcm: this.buf.slice() }); this.n = 0; } } }
    }
    this.f = (this.f || 0) + 1; if (this.f % Math.round(sampleRate / 128 / 12) === 0) { this.port.postMessage({ level: this.on ? this.peak : 0, extra: this.n }); this.peak = 0; }
    return true;
  }
}
registerProcessor('rec', Rec);
