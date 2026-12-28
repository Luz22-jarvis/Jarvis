// Núcleo animado da tela inicial. A velocidade e a cor mostram o que o JARVIS está fazendo.
const MODES = { idle: [0.25, '88,211,247', 0.03], listening: [0.6, '255,180,84', 0.12], thinking: [1.6, '88,211,247', 0.05], speaking: [0.7, '88,211,247', 0.14] };
export function reactor(canvas, getMode) {
  const g = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let a = 0, last = 0, lastMode;
  const arc = (r, from, to, w, c) => { g.beginPath(); g.arc(0, 0, r, from, to); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
  function draw(now) {
    requestAnimationFrame(draw);
    const mode = getMode();
    if (!canvas.offsetParent || (still.matches && mode === lastMode)) { last = now; return; }
    lastMode = mode;
    const [speed, rgb, pulse] = MODES[mode];
    a += Math.min(now - last, 60) / 1000 * speed;
    last = now;
    const beat = still.matches ? 0 : Math.sin(now / 1000 * (2 + speed * 2)) * pulse;
    const T = Math.PI * 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, 640, 640);
    g.translate(320, 320);
    arc(300, 0, T, 1.5, `rgba(${rgb},.22)`);
    for (let i = 0; i < 72; i++) { const x = i / 72 * T - a * 0.3; arc(286, x, x + 0.012, i % 6 ? 8 : 18, `rgba(${rgb},${i % 6 ? 0.3 : 0.75})`); }
    for (let i = 0; i < 3; i++) { const x = i / 3 * T + a; arc(246, x, x + 1.5, 7, `rgba(${rgb},.85)`); }
    for (let i = 0; i < 10; i++) { const x = i / 10 * T - a * 0.7; arc(196, x, x + 0.48, 30, `rgba(${rgb},.24)`); }
    arc(160, a * 1.6, a * 1.6 + 4.2, 3, `rgba(${rgb},.7)`);
    const r = 112 * (1 + beat);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.3);
    glow.addColorStop(0, 'rgba(240,252,255,.95)');
    glow.addColorStop(0.35, `rgba(${rgb},.75)`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = glow;
    g.beginPath(); g.arc(0, 0, r * 1.3, 0, T); g.fill();
    arc(r, 0, T, 3, `rgba(${rgb},.9)`);
  }
  requestAnimationFrame(draw);
}
