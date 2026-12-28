// Fala (síntese) e escuta (reconhecimento) usando os recursos do próprio navegador.
import { plain } from './markdown.js';
import { state } from './store.js';

const synth = globalThis.speechSynthesis;
export const voices = () => (synth?.getVoices() ?? []).filter((v) => /^pt/i.test(v.lang))
  .sort((a, b) => (b.lang === 'pt-BR') - (a.lang === 'pt-BR'));

/** Separa frases completas do começo do texto; devolve [frases, resto]. */
export function sentences(buf) {
  // Espera o bloco de código fechar para não ler código em voz alta.
  if ((buf.match(/```/g)?.length ?? 0) % 2) return [[], buf];
  const out = [];
  let from = 0;
  for (const m of buf.matchAll(/(?<!\b\d+)[.!?…:]+["”)]*\s+|\n+/g)) {
    const s = plain(buf.slice(from, m.index + m[0].length));
    if (/[\p{L}\p{N}]/u.test(s)) out.push(s);
    from = m.index + m[0].length;
  }
  return [out, buf.slice(from)];
}

export class Speaker {
  constructor(onChange) { this.onChange = onChange; this.queue = new Set(); this.buf = ''; }
  get speaking() { return this.queue.size > 0; }
  /** O iPad só libera a fala depois de um toque; chame dentro de um. */
  unlock() {
    if (this.unlocked || !synth) return;
    this.unlocked = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
  }
  push(delta) {
    this.buf += delta;
    const [ready, rest] = sentences(this.buf);
    this.buf = rest;
    ready.forEach((s) => this.say(s));
  }
  flush() { const s = plain(this.buf); this.buf = ''; if (/[\p{L}\p{N}]/u.test(s)) this.say(s); }
  say(text, opts = state.settings) {
    if (!synth) return;
    const u = new SpeechSynthesisUtterance(text);
    const list = voices();
    const v = list.find((x) => x.voiceURI === opts.voice) ?? list[0];
    if (v) u.voice = v;
    u.lang = v?.lang ?? 'pt-BR';
    u.rate = Number(opts.rate) || 1;
    u.onend = u.onerror = () => { if (this.queue.delete(u)) this.onChange(); };
    this.queue.add(u); // a referência também evita que o Safari descarte a fala no meio
    synth.speak(u);
    this.onChange();
  }
  stop() { this.buf = ''; this.queue.clear(); synth?.cancel(); this.onChange(); }
}

const SR = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
export const canListen = !!SR;
export class Listener {
  constructor({ onText, onEnd, onError }) { Object.assign(this, { onText, onEnd, onError }); }
  get active() { return !!this.rec; }
  start() {
    if (!SR || this.rec) return;
    const rec = (this.rec = new SR());
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    let text = '';
    rec.onresult = (e) => { text = [...e.results].map((r) => r[0].transcript).join(' ').trim(); this.onText(text); };
    rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') this.onError(e.error); };
    rec.onend = () => { if (this.rec !== rec) return; this.rec = null; this.onEnd(text); };
    try { rec.start(); } catch { this.rec = null; this.onError('start'); }
  }
  /** Termina e envia o que foi ouvido. */
  finish() { this.rec?.stop(); }
  cancel() { const r = this.rec; this.rec = null; r?.abort(); }
}

let audio;
export function unlockAudio() {
  const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!AC) return;
  audio ??= new AC();
  if (audio.state !== 'running') audio.resume().catch(() => {});
}
export function chime() {
  if (!audio) return;
  for (let i = 0; i < 6; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.35;
    o.frequency.value = i % 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.32);
  }
}
