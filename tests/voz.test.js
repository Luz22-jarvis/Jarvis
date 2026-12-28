import assert from 'node:assert/strict';
import test from 'node:test';
import { toPcm16, Vad } from '../js/mic.js';
import { newCode, normalizeUrl } from '../js/server.js';

const DT = 1024 / 48000;
const feed = (vad, rms, seconds) => { const ev = []; for (let t = 0; t < seconds; t += DT) { const e = vad.feed(rms, DT); if (e) ev.push(e); } return ev; };

test('detector: ignora ruído e estalos, percebe fala e pausa', () => {
  const v = new Vad();
  assert.deepEqual(feed(v, 0.004, 3), []);
  assert.deepEqual(feed(v, 0.3, 0.05), [], 'estalo curto');
  assert.deepEqual(feed(v, 0.004, 1), []);
  assert.deepEqual(feed(v, 0.08, 1), ['start']);
  assert.deepEqual(feed(v, 0.004, 0.5), [], 'pausa curta não encerra');
  assert.deepEqual(feed(v, 0.08, 1), []);
  assert.deepEqual(feed(v, 0.004, 1.2), ['end']);
});
test('detector: adapta-se a ambiente barulhento e limita falas enormes', () => {
  const v = new Vad();
  feed(v, 0.009, 20);
  assert.deepEqual(feed(v, 0.02, 1), [], 'ventilador não é fala');
  assert.deepEqual(feed(new Vad(), 0.1, 46), ['start', 'end']);
});
test('conversão para 16 kHz', () => {
  const out = toPcm16([new Float32Array(24000).fill(0.5), new Float32Array(24000).fill(-2)], 48000);
  assert.equal(out.length, 16000);
  assert.equal(out[10], 16383);
  assert.equal(out[15990], -32767);
  assert.equal(toPcm16([new Float32Array(44100)], 44100).length, 16000);
});
test('endereço do servidor e código', () => {
  assert.equal(normalizeUrl(' jarvis.ana.workers.dev/ '), 'https://jarvis.ana.workers.dev');
  for (const u of ['', 'http://a.workers.dev', 'https://exemplo.com', 'https://workers.dev.mal.com', 'javascript:1']) assert.throws(() => normalizeUrl(u), undefined, u);
  assert.match(newCode(), /^[a-z2-9]{24}$/);
  assert.notEqual(newCode(), newCode());
});
