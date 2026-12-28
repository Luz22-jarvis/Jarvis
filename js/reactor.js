// Núcleo animado. O movimento mostra o que o JARVIS está fazendo e acompanha o volume da voz.
const CYAN = '88,211,247', AMBER = '255,180,84';
const MODES = { idle: [0.25, CYAN], standby: [0.3, CYAN], ready: [0.35, AMBER], listening: [0.6, AMBER], thinking: [1.6, CYAN], speaking: [0.7, CYAN] };
const BARS = 64, T = Math.PI * 2;
export function reactor(canvas, getMode, getLevel) {
  const g = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let a = 0, last = 0, level = 0, lastMode;
  const arc = (r, from, to, w, c) => { g.beginPath(); g.arc(0, 0, r, from, to); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
  function draw(now) {
    requestAnimationFrame(draw);
    const mode = getMode();
    if (!canvas.offsetParent || (still.matches && mode === lastMode)) { last = now; return; }
    lastMode = mode;
    const [speed, rgb] = MODES[mode];
    const target = still.matches ? 0 : getLevel();
    level += (target - level) * (target > level ? 0.5 : 0.14);
    canvas.dataset.level = level.toFixed(2);
    a += Math.min(now - last, 60) / 1000 * (speed + level);
    last = now;
    const breath = still.matches ? 0 : Math.sin(now / 1000 * (1.6 + speed * 2)) * 0.03;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, 640, 640);
    g.translate(320, 320);
    arc(300, 0, T, 1.5, `rgba(${rgb},.22)`);
    for (let i = 0; i < 72; i++) { const x = i / 72 * T - a * 0.3; arc(286, x, x + 0.012, i % 6 ? 8 : 18, `rgba(${rgb},${i % 6 ? 0.3 : 0.75})`); }
    for (let i = 0; i < 3; i++) { const x = i / 3 * T + a; arc(250, x, x + 1.5, 7, `rgba(${rgb},.85)`); }
    // Barras de voz: ficam curtas no silêncio e crescem com o som.
    g.lineWidth = 7;
    for (let i = 0; i < BARS; i++) {
      const x = i / BARS * T;
      const wave = 0.45 + 0.55 * Math.abs(Math.sin(i * 1.7 + now / 170) * Math.sin(i * 0.6 - now / 260));
      const len = 8 + level * wave * 72;
      g.strokeStyle = `rgba(${rgb},${0.3 + level * 0.6})`;
      g.beginPath(); g.moveTo(Math.cos(x) * 158, Math.sin(x) * 158); g.lineTo(Math.cos(x) * (158 + len), Math.sin(x) * (158 + len)); g.stroke();
    }
    arc(146, a * 1.6, a * 1.6 + 4.2, 3, `rgba(${rgb},.7)`);
    const r = 104 * (1 + breath + level * 0.22);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.3);
    glow.addColorStop(0, 'rgba(240,252,255,.95)');
    glow.addColorStop(0.35 + level * 0.15, `rgba(${rgb},.75)`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = glow;
    g.beginPath(); g.arc(0, 0, r * 1.3, 0, T); g.fill();
    arc(r, 0, T, 3, `rgba(${rgb},.9)`);
  }
  requestAnimationFrame(draw);
}
/** Ondas sonoras: três linhas que crescem com o volume da fala. */
export function waves(canvas, getLevel) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let level = 0;
  function draw(now) {
    requestAnimationFrame(draw);
    if (getComputedStyle(canvas).visibility === 'hidden' || !canvas.offsetParent) { level = 0; return; }
    const target = still.matches ? 0.4 : getLevel(), t = still.matches ? 0 : now / 1000;
    level += (target - level) * (target > level ? 0.5 : 0.14);
    canvas.dataset.level = level.toFixed(2);
    g.clearRect(0, 0, W, H);
    for (const [k, speed, size, alpha] of [[2.2, 5, 1, 0.95], [3.4, -7, 0.65, 0.5], [5.1, 9, 0.4, 0.3]]) {
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const edge = Math.sin(x / W * Math.PI) ** 2; // some nas pontas
        const y = H / 2 + Math.sin(x / W * T * k + t * speed) * edge * size * (0.06 + level) * H * 0.46;
        if (x) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.lineWidth = 3; g.strokeStyle = `rgba(${CYAN},${alpha})`; g.stroke();
    }
  }
  requestAnimationFrame(draw);
}
