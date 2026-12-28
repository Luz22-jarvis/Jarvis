// Fala (síntese) e escuta (reconhecimento) usando os recursos do próprio navegador.
import { plain } from './markdown.js';
import { hasCloudVoice, synthesize } from './server.js';
import { state } from './store.js';

const synth = globalThis.speechSynthesis;
// Vozes masculinas brasileiras conhecidas, por ordem de preferência: Apple, Microsoft e outras.
const MALE = ['ricardo', 'felipe', 'daniel', 'antonio', 'antônio', 'reed', 'rocko', 'eddy', 'grandpa', 'julio', 'fabio', 'humberto', 'donato', 'nicolau', 'valerio'];
const place = (v) => MALE.findIndex((n) => new RegExp(`(^|[^\\p{L}])${n}([^\\p{L}]|$)`, 'iu').test(v.name));
const brazilian = (v) => /^pt[-_]br/i.test(v.lang);
export const isMale = (v) => place(v) >= 0;
/** Vozes em português instaladas; a primeira é a escolha automática. */
export function rankVoices(list) {
  const score = (v) => (brazilian(v) ? 0 : 100) + (isMale(v) ? place(v) : 50);
  return list.filter((v) => /^pt/i.test(v.lang)).sort((a, b) => score(a) - score(b));
}
export const voices = () => rankVoices([...(synth?.getVoices() ?? [])]);

/** Separa frases completas do começo do texto; devolve [frases, resto]. */
export function sentences(buf) {
  // Espera o bloco de código fechar para não ler código em voz alta.
  if ((buf.match(/```/g)?.length ?? 0) % 2) return [[], buf];
  const out = [];
  let from = 0;
  for (const m of buf.matchAll(/(?<!\b(?:\d+|Sra?|Dra?|Profa?))[.!?…:]+["”)]*\s+|\n+/g)) {
    const s = plain(buf.slice(from, m.index + m[0].length));
    if (/[\p{L}\p{N}]/u.test(s)) out.push(s);
    from = m.index + m[0].length;
  }
  return [out, buf.slice(from)];
}

const TITLES = { sr: 'senhor', sra: 'senhora', dr: 'doutor', dra: 'doutora' };
/** Escreve abreviações por extenso: "Sr. Luz" vira "senhor Luz" na fala. */
export const aloud = (text) => text.replace(/\b(Sra?|Dra?)\.(?=\s+\p{L})/giu, (_, t) => TITLES[t.toLowerCase()]);
const num = (v, fallback) => (v === '' || v == null || Number.isNaN(Number(v)) ? fallback : Number(v));

const LETTER = /[\p{L}\p{N}]/u;
/** Opção de voz para não usar a ElevenLabs mesmo com ela conectada. */
export const DEVICE_VOICE = 'aparelho';
/** O navegador ainda não liberou o som: falta um toque da pessoa. */
class Blocked extends Error {}
export class Speaker {
  /** onChange: começou ou parou de falar. onError: a voz da ElevenLabs falhou e a do aparelho assumiu. onBlocked: falta um toque para liberar o som. onDone: terminou de falar sem ser interrompido. */
  constructor({ onChange, onError, onBlocked, onDone }) { Object.assign(this, { onChange, onError, onBlocked, onDone }); this.items = []; this.buf = ''; this.ctrl = new AbortController(); }
  get speaking() { return this.items.length > 0 && !this.blocked; }
  /** Volume da fala, de 0 a 1, para a animação. */
  get level() {
    if (!this.speaking) return 0;
    if (this.utterance) return 0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 130)) * Math.abs(Math.sin(performance.now() / 410));
    if (!this.source) return 0;
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const x of this.samples) sum += x * x;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4.5);
  }
  /**
   * O iPad só libera a fala dentro de um toque, clique ou tecla; chame em todos eles.
   * Só considera liberado quando o navegador confirma: um toque de rolagem, por exemplo, não vale.
   */
  unlock() {
    if (this.unlocked || !synth || this.items.length) return;
    if (this.primer) synth.cancel();
    const u = (this.primer = new SpeechSynthesisUtterance('ok'));
    u.lang = 'pt-BR'; u.volume = 0;
    const done = (e) => {
      if (e.type !== 'error' || e.error !== 'not-allowed') this.unlocked = true;
      if (e.type !== 'start' && this.primer === u) this.primer = null;
    };
    u.onstart = u.onend = u.onerror = done;
    synth.speak(u);
  }
  /** Retoma, dentro de um toque, a resposta que ficou esperando. Devolve true se havia uma. */
  release() {
    if (!this.blocked) return false;
    this.blocked = false;
    this.next();
    this.onChange();
    return true;
  }
  wait() { this.blocked = true; this.onChange(); this.onBlocked(); }
  push(delta) {
    this.buf += delta;
    const [ready, rest] = sentences(this.buf);
    this.buf = rest;
    ready.forEach((s) => this.say(s));
  }
  flush() { const s = plain(this.buf); this.buf = ''; if (LETTER.test(s)) this.say(s); }
  say(text, opts = state.settings) {
    const cloud = hasCloudVoice(opts) && opts.voiceId && opts.voiceId !== DEVICE_VOICE;
    if (!cloud && !synth) return;
    // Divide frases enormes; junta frases curtas que ainda não foram pedidas, para soar contínuo.
    for (const part of aloud(text).match(/.{1,600}(?:\s|$)|.{1,600}/gs) ?? []) {
      const last = this.items.at(-1);
      if (cloud && last?.cloud && !last.audio && last.text.length + part.length < 280) last.text += ` ${part}`;
      else this.items.push({ text: part, opts, cloud, previous: last?.text });
    }
    if (!this.active) this.next(); else this.prefetch();
    this.onChange();
  }
  /** Baixa a frase atual e a seguinte: a próxima já está pronta quando esta termina. */
  prefetch() {
    const ctx = audioContext();
    for (const it of this.items.slice(0, 2)) if (it.cloud && !it.audio) {
      it.audio = synthesize(it.text, { voice: it.opts.voiceId, speed: it.opts.rate, previous: it.previous, settings: it.opts, signal: this.ctrl.signal }).then((b) => ctx.decodeAudioData(b));
      it.audio.catch(() => {});
    }
  }
  async next() {
    const it = this.items[0];
    this.active = it;
    if (!it) { this.onChange(); this.onDone(); return; }
    this.prefetch();
    let ok = false;
    if (it.cloud) try {
      const audio = await it.audio;
      if (this.active !== it) return;
      await this.play(audio, it);
      ok = true;
    } catch (e) {
      if (this.active !== it) return;
      if (e instanceof Blocked) return this.wait();
      console.error(e);
      this.onError(e);
      for (const x of this.items) if (!x.audio) x.cloud = false; // não insiste no resto desta resposta
    }
    if (!ok && this.active === it) ok = await this.device(it);
    if (this.active !== it) return;
    if (ok === 'blocked') return this.wait();
    this.items.shift();
    this.next();
  }
  async play(audio, it) {
    const ctx = audioContext();
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1000))]);
    if (this.active !== it) return;
    if (ctx.state !== 'running') throw new Blocked();
    if (!this.meter) { this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024; this.samples = new Float32Array(1024); this.gain = ctx.createGain(); this.meter.connect(this.gain).connect(ctx.destination); }
    this.gain.gain.value = num(it.opts.volume, 1);
    const src = (this.source = ctx.createBufferSource());
    src.buffer = audio;
    src.connect(this.meter);
    await new Promise((done) => {
      this.finish = done;
      src.onended = done;
      setTimeout(done, audio.duration * 1000 + 2500); // se o iPad interromper o áudio, a conversa não trava
      src.start();
    });
    if (this.source === src) this.source = null;
  }
  /** Fala com a voz do aparelho. Devolve 'blocked' se o navegador não deixou começar. */
  device({ text, opts }) {
    if (!synth) return;
    if (this.primer) { this.primer = null; synth.cancel(); }
    synth.resume(); // o iPad pode deixar a fala pausada ao voltar de outro app
    const u = (this.utterance = new SpeechSynthesisUtterance(text));
    const list = voices(), v = list.find((x) => x.voiceURI === opts.voice) ?? list[0];
    if (v) u.voice = v;
    u.lang = v?.lang ?? 'pt-BR';
    u.rate = num(opts.rate, 0.9); u.pitch = num(opts.pitch, 0.8); u.volume = num(opts.volume, 1);
    return new Promise((done) => {
      this.finish = done;
      let started = false;
      u.onstart = () => { started = this.unlocked = true; };
      u.onend = done;
      u.onerror = (e) => { if (e.error === 'not-allowed') this.unlocked = false; done(e.error === 'not-allowed' ? 'blocked' : null); };
      // O Safari antigo ignora o pedido em silêncio quando falta o toque.
      setTimeout(() => { if (!started && this.utterance === u) { this.unlocked = false; synth.cancel(); done('blocked'); } }, 4000);
      setTimeout(done, 5000 + text.length * 160);
      synth.speak(u);
    }).finally(() => { if (this.utterance === u) this.utterance = null; });
  }
  stop() {
    this.buf = ''; this.items = []; this.active = null; this.blocked = false; this.primer = null;
    this.ctrl.abort(); this.ctrl = new AbortController();
    try { this.source?.stop(); } catch { /* já tinha terminado */ }
    this.source = null;
    synth?.cancel();
    this.finish?.();
    this.onChange();
  }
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
/** Um único contexto de áudio para falar, ouvir e tocar avisos: o Safari limita a quantidade. */
export const audioContext = () => (audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)());
export function unlockAudio() {
  const ctx = audioContext();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
/** Espera o som ficar ativo; false se o navegador ainda exigir um toque. */
export async function audioReady() {
  const ctx = audioContext();
  for (let i = 0; i < 10 && ctx.state !== 'running'; i++) { ctx.resume().catch(() => {}); await new Promise((r) => setTimeout(r, 100)); }
  return ctx.state === 'running';
}
/** Diz ao iPad como usar o som: com o microfone aberto ou só tocando. */
export function audioMode(mic) {
  try { if (navigator.audioSession) navigator.audioSession.type = mic ? 'play-and-record' : 'playback'; } catch { /* Safari antigo */ }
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
