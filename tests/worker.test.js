import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';

const SITE = 'https://luz22-jarvis.github.io', CODE = 'codigo-de-teste-1234';
const ENV = { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE, ANTHROPIC_API_KEY: 'chave-ia', ELEVENLABS_API_KEY: 'chave-voz' };
const ask = (path, { method = 'GET', body, headers = {}, code = CODE, origin = SITE, env = ENV } = {}) =>
  worker.fetch(new Request(`https://jarvis.x.workers.dev${path}`, { method, body, headers: { ...(origin && { origin }), ...(code && { authorization: `Bearer ${code}` }), ...headers } }), env);
const mock = (t, fn) => { const calls = []; t.mock.method(globalThis, 'fetch', async (url, init) => { calls.push({ url: String(url), init }); return fn(calls.length); }); return calls; };
const type = async (r) => (await r.json()).error.type;

test('só entra com o código certo e pelo site certo', async (t) => {
  const calls = mock(t, () => { throw new Error('não deveria chamar'); });
  for (const code of ['', 'errado', `${CODE}x`]) { const r = await ask('/v1/messages', { method: 'POST', body: '{}', code }); assert.equal(r.status, 401); assert.equal(await type(r), 'jarvis_codigo'); }
  assert.equal((await ask('/status', { origin: 'https://mal.com' })).status, 403);
  assert.equal((await ask('/status', { env: { ...ENV, CODIGO_ACESSO: undefined } })).status, 503);
  assert.equal((await ask('/status', { env: { ...ENV, CODIGO_ACESSO: 'curto' }, code: 'curto' })).status, 503);
  assert.equal((await ask('/status', { env: { ...ENV, LIMITE: { limit: async () => ({ success: false }) } } })).status, 429);
  assert.equal((await ask('/outra')).status, 404);
  assert.equal(calls.length, 0);
  const ok = await ask('/status');
  assert.deepEqual(await ok.json(), { gratis: false, claude: true, ouvir: true, voz: true, memoria: false });
  assert.equal(ok.headers.get('access-control-allow-origin'), SITE);
});
test('CORS antes do pedido', async () => {
  const r = await ask('/v1/messages', { method: 'OPTIONS', code: '', headers: { 'access-control-request-headers': 'authorization,anthropic-beta' } });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-headers'), 'authorization,anthropic-beta');
});
test('IA: troca o código pela chave e não a devolve', async (t) => {
  const calls = mock(t, (n) => (n === 1 ? new Response('event: x\n\n', { headers: { 'content-type': 'text/event-stream', 'x-interno': '1' } }) : new Response('{}', { status: 401 })));
  const r = await ask('/v1/messages?beta=true', { method: 'POST', body: '{"a":1}', headers: { 'anthropic-version': 'v', 'anthropic-beta': 'b', cookie: 'x=1' } });
  assert.equal(await r.text(), 'event: x\n\n');
  assert.equal(r.headers.get('x-interno'), null);
  const { url, init } = calls[0], sent = Object.fromEntries(init.headers);
  assert.equal(url, 'https://api.anthropic.com/v1/messages?beta=true');
  assert.deepEqual(sent, { authorization: 'Bearer chave-ia', 'content-type': 'application/json', 'anthropic-version': 'v', 'anthropic-beta': 'b' });
  assert.equal(await new Response(init.body).text(), '{"a":1}');
  const bad = await ask('/v1/messages', { method: 'POST', body: '{}' });
  assert.equal(bad.status, 424);
  assert.equal(await type(bad), 'jarvis_config');
});
test('falar e ouvir', async (t) => {
  const calls = mock(t, (n) => [new Response('mp3'), Response.json({ text: ' olá ' }), new Response('{"detail":{"status":"quota_exceeded"}}', { status: 401 })][n - 1]);
  const say = (b) => ask('/falar', { method: 'POST', body: JSON.stringify(b) });
  assert.equal((await say({ text: 'oi', voice: '../../v1/user' })).status, 400);
  assert.equal((await say({ text: 'x'.repeat(1001), voice: 'abcdefgh1234' })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal(await (await say({ text: 'oi', voice: 'abcdefgh1234', speed: 9 })).text(), 'mp3');
  assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-speech/abcdefgh1234/stream?output_format=mp3_44100_64');
  assert.equal(calls[0].init.headers['xi-api-key'], 'chave-voz');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual([body.model_id, body.language_code, body.voice_settings.speed], ['eleven_flash_v2_5', 'pt', 1.2]);
  assert.deepEqual(await (await ask('/ouvir', { method: 'POST', body: new Uint8Array(32000) })).json(), { text: 'olá' });
  const form = calls[1].init.body;
  assert.deepEqual([form.get('model_id'), form.get('file_format'), form.get('language_code'), form.get('file').size], ['scribe_v2', 'pcm_s16le_16', 'pt', 32000]);
  assert.equal((await ask('/ouvir', { method: 'POST', body: new Uint8Array(100) })).status, 400);
  const q = await say({ text: 'oi', voice: 'abcdefgh1234' });
  assert.equal(q.status, 424);
  assert.match((await q.json()).error.message, /créditos/);
});

test('IA gratuita: sem chave, com modelo reserva e aviso de cota', async () => {
  const runs = [], env = { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE };
  const post = (AI, body = { messages: [{ role: 'user', content: 'oi' }], tools: [{ type: 'function' }], model: 'outro', max_tokens: 9e9 }) =>
    ask('/ia', { method: 'POST', body: JSON.stringify(body), env: { ...env, AI: AI && { run: async (m, i) => { runs.push([m, i]); return AI(runs.length); } } } });
  const r = await post((n) => { if (n === 1) throw new Error('5035: requires Workers Paid'); return new Response('data: [DONE]\n\n').body; });
  assert.equal(await r.text(), 'data: [DONE]\n\n');
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  assert.deepEqual(runs.map(([m]) => m), ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct']);
  assert.deepEqual([runs[0][1].max_tokens, runs[0][1].model, runs[0][1].tools.length], [1500, undefined, 1]);
  runs.length = 0;
  const q = await post(() => { throw new Error('3036: you have used up your daily free allocation of 10,000 neurons'); });
  assert.equal(q.status, 429);
  assert.equal(await type(q), 'jarvis_cota');
  assert.equal(runs.length, 1);
  assert.equal(await type(await post(null)), 'jarvis_config');
  assert.equal((await post(() => '', {})).status, 400);
  assert.equal((await ask('/ia', { method: 'POST', body: '{}', code: '', env })).status, 401);
});
test('ouvir de graça: envia WAV, descarta frase inventada, usa a ElevenLabs só de reserva', async (t) => {
  const calls = mock(t, () => Response.json({ text: 'reserva' }));
  let sent, reply = { text: ' bom dia ' };
  const AI = { run: async (m, i) => { sent = [m, i]; if (reply instanceof Error) throw reply; return reply; } };
  const hear = async (env) => { const r = await ask('/ouvir', { method: 'POST', body: new Uint8Array(32000), env }); return r.ok ? (await r.json()).text : type(r); };
  const free = { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE, AI };
  assert.equal(await hear(free), 'bom dia');
  const wav = Buffer.from(sent[1].audio, 'base64');
  assert.deepEqual([wav.length, wav.toString('latin1', 0, 4), wav.readUInt32LE(24), wav.readUInt32LE(40)], [32044, 'RIFF', 16000, 32000]);
  assert.deepEqual([sent[0], sent[1].language], ['@cf/openai/whisper-large-v3-turbo', 'pt']);
  reply = { text: 'Legendas pela comunidade Amara.org' };
  assert.equal(await hear(free), '');
  reply = new Error('3036');
  assert.equal(await hear(free), 'jarvis_cota');
  assert.equal(calls.length, 0);
  assert.equal(await hear({ ...ENV, AI }), 'reserva');
});
test('informa se a IA gratuita está disponível', async () => {
  const free = { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE, AI: { run() {} } };
  assert.deepEqual(await (await ask('/status', { env: free })).json(), { gratis: true, claude: false, ouvir: true, voz: false, memoria: false });
  const home = async (env) => (await ask('/', { env, code: '', origin: '' })).text();
  assert.equal(await home(free), 'Servidor do JARVIS no ar. IA gratuita: ligada. Memória na nuvem: sem o binding DB.');
  assert.match(await home({ ...free, DB: {} }), /Memória na nuvem: ligada/);
  assert.match(await home(ENV), /sem o binding AI/);
});

test('sem chave paga, o servidor nunca chama a Anthropic nem pede uma chave', async (t) => {
  const calls = mock(t, () => { throw new Error('não deveria chamar'); });
  const r = await ask('/v1/messages', { method: 'POST', body: '{}', env: { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE, AI: {} } });
  assert.equal(r.status, 424);
  assert.doesNotMatch((await r.json()).error.message, /anthropic|chave/i);
  assert.equal(calls.length, 0);
});
