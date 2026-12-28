// Roda na linha de áudio: junta amostras do microfone e as envia em blocos.
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process([input]) {
    const ch = input[0];
    if (ch) for (const x of ch) {
      this.buf[this.n++] = x;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('jarvis-capture', Capture);
