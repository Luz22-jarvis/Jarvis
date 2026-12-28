// Microfone aberto durante a conversa: percebe quando a pessoa começa e termina de falar.
import { audioContext } from './voice.js';

export const canCapture = !!(globalThis.navigator?.mediaDevices?.getUserMedia && globalThis.AudioWorkletNode);

/** Detector de fala por volume, que se adapta ao ruído do ambiente. */
export class Vad {
  constructor({ start = 0.12, silence = 0.9, max = 45 } = {}) { Object.assign(this, { start, silence, max }); this.floor = 0.004; this.reset(); }
  reset() { this.talking = false; this.loud = 0; this.quiet = 0; this.length = 0; }
  /** Recebe o volume (RMS) e a duração do bloco; devolve 'start', 'end' ou null. */
  feed(rms, dt) {
    const gate = Math.min(0.15, Math.max(0.01, this.floor * 3));
    if (!this.talking) {
      // O piso desce rápido e sobe devagar, para a própria fala não virar "ruído".
      this.floor += (rms - this.floor) * (rms < this.floor ? 0.2 : 0.01);
      this.loud = rms > gate ? this.loud + dt : Math.max(0, this.loud - dt);
      if (this.loud < this.start) return null;
      this.talking = true; this.quiet = 0; this.length = this.loud;
      return 'start';
    }
    this.length += dt;
    this.quiet = rms > gate * 0.6 ? 0 : this.quiet + dt;
    if (this.quiet < this.silence && this.length < this.max) return null;
    // Som alto sem nenhuma pausa é barulho do lugar: passa a ser o novo piso.
    if (this.quiet < this.silence) this.floor = Math.min(0.06, rms);
    this.reset();
    return 'end';
  }
}

/** Junta os blocos e converte para PCM 16 bits, 16 kHz. */
export function toPcm16(chunks, rate) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  const k = rate / 16000, out = new Int16Array(Math.floor(total / k));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * k), to = Math.max(from + 1, Math.floor((i + 1) * k));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j];
    out[i] = Math.max(-1, Math.min(1, sum / (to - from))) * 32767;
  }
  return out;
}

export class Mic {
  constructor({ onSpeech, onUtterance, onLost }) {
    Object.assign(this, { onSpeech, onUtterance, onLost });
    this.vad = new Vad();
    this.chunks = []; this.level = 0; this.paused = true;
  }
  get open() { return !!this.stream; }
  get talking() { return this.vad.talking; }
  /** Chame dentro de um toque: o Safari exige isso para liberar o microfone. */
  async start() {
    const ctx = audioContext();
    ctx.resume().catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    try {
      if (!ctx.jarvisWorklet) { await ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url)); ctx.jarvisWorklet = true; }
      this.stream = stream;
      this.source = ctx.createMediaStreamSource(stream);
      this.node = new AudioWorkletNode(ctx, 'jarvis-capture', { numberOfInputs: 1, numberOfOutputs: 1 });
      this.node.port.onmessage = (e) => this.block(e.data, ctx.sampleRate);
      this.source.connect(this.node).connect(ctx.destination); // a saída é muda; a ligação mantém o nó ativo no Safari
      stream.getAudioTracks()[0].onended = () => { if (this.stream === stream) { this.stop(); this.onLost(); } };
    } catch (e) { this.stream = stream; this.stop(); throw e; }
  }
  block(data, rate) {
    if (this.paused) { this.level = 0; return; }
    let sum = 0;
    for (const x of data) sum += x * x;
    const rms = Math.sqrt(sum / data.length), dt = data.length / rate;
    this.level = Math.min(1, rms * 9);
    this.chunks.push(data);
    const ev = this.vad.feed(rms, dt);
    // Antes da fala, guarda só o último meio segundo, para não cortar a primeira sílaba.
    if (!this.vad.talking && ev !== 'end') while (this.chunks.length * dt > 0.5) this.chunks.shift();
    if (ev === 'start') this.onSpeech();
    if (ev === 'end') { const pcm = toPcm16(this.chunks, rate); this.pause(); this.onUtterance(pcm); }
  }
  pause() { this.paused = true; this.chunks = []; this.vad.reset(); this.level = 0; }
  resume() { if (this.open && this.paused) { this.pause(); this.paused = false; } }
  stop() {
    this.pause();
    this.node?.port && (this.node.port.onmessage = null);
    this.source?.disconnect(); this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.stream = this.source = this.node = null;
  }
}
