// Efeitos sonoros gerados na hora: não há arquivos para baixar.
import { audioContext } from './voice.js';

/** Cada som: duração em segundos e tons [frequência inicial, final, início, duração, força, forma]. */
export const SOUNDS = {
  start: { length: 0.3, tones: [[330, 1320, 0, 0.3, 0.6, 'sine'], [660, 1980, 0.08, 0.22, 0.25, 'triangle'], [2640, 2640, 0.2, 0.1, 0.12, 'sine']] },
  process: { length: 0.2, tones: [[620, 660, 0, 0.09, 0.3, 'sine'], [830, 880, 0.1, 0.1, 0.22, 'sine']] },
  finish: { length: 0.2, tones: [[1320, 1320, 0, 0.1, 0.5, 'sine'], [880, 860, 0.08, 0.12, 0.45, 'triangle']] },
};
/** Toca um efeito em um contexto de áudio, com volume de 0 a 1. */
export function playSound(ctx, name, volume) {
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  for (const [from, to, at, length, power, type] of SOUNDS[name].tones) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(power, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + length);
  }
}
export class Effects {
  constructor(getVolume) { this.getVolume = getVolume; }
  async play(name) {
    const volume = Number(this.getVolume());
    if (!volume) return;
    try {
      const ctx = audioContext(), asked = performance.now();
      if (ctx.state !== 'running') await ctx.resume();
      // Liberado tarde demais, o efeito já não faz sentido.
      if (ctx.state === 'running' && performance.now() - asked < 250) playSound(ctx, name, volume);
    } catch (e) { console.error(e); } // um efeito nunca pode atrapalhar a conversa
  }
  /** Pulso discreto enquanto o JARVIS pensa; respostas imediatas não chegam a tocar. */
  processing(on) {
    if (on === !!this.timer) return;
    clearTimeout(this.timer);
    this.timer = 0;
    if (!on) return;
    const pulse = () => { this.play('process'); this.timer = setTimeout(pulse, 1600); };
    this.timer = setTimeout(pulse, 450);
  }
}
