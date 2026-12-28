// Servidor do JARVIS: guarda as chaves e repassa os pedidos do app à Anthropic e à ElevenLabs.
// Segredos: ANTHROPIC_API_KEY, ELEVENLABS_API_KEY e CODIGO_ACESSO (a senha que o app envia).
const ELEVEN = 'https://api.elevenlabs.io';
const MAX_AUDIO = 2_000_000; // cerca de 60 s de voz
const MAX_TEXT = 1000;

class Fail extends Error {
  constructor(status, type, message) { super(message); this.status = status; this.type = type; }
}

async function sameSecret(a, b) {
  const hash = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function authorize(request, env) {
  if (!env.CODIGO_ACESSO || env.CODIGO_ACESSO.length < 16)
    throw new Fail(503, 'jarvis_config', 'Cadastre no servidor o segredo CODIGO_ACESSO com pelo menos 16 caracteres.');
  const code = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!(await sameSecret(code, env.CODIGO_ACESSO))) throw new Fail(401, 'jarvis_codigo', 'O código de acesso não confere com o do servidor.');
}

const needKey = (env, name) => {
  if (!env[name]) throw new Fail(424, 'jarvis_config', `Falta cadastrar no servidor o segredo ${name}.`);
  return env[name].trim();
};

/** A chave só sai daqui para o serviço dono dela. O corpo passa direto, sem ser guardado. */
async function chat(request, env, url) {
  const headers = new Headers({ authorization: `Bearer ${needKey(env, 'ANTHROPIC_API_KEY')}`, 'content-type': 'application/json' });
  for (const h of ['anthropic-version', 'anthropic-beta', 'accept']) if (request.headers.has(h)) headers.set(h, request.headers.get(h));
  const r = await fetch(`https://api.anthropic.com/v1/messages${url.search}`, { method: 'POST', headers, body: request.body, signal: request.signal, duplex: 'half' });
  if (r.status === 401) throw new Fail(424, 'jarvis_config', 'A Anthropic não aceitou a chave ANTHROPIC_API_KEY cadastrada no servidor.');
  const out = new Headers();
  for (const h of ['content-type', 'request-id', 'retry-after', 'x-should-retry']) if (r.headers.has(h)) out.set(h, r.headers.get(h));
  return new Response(r.body, { status: r.status, headers: out });
}

async function eleven(env, path, init = {}) {
  const r = await fetch(ELEVEN + path, { ...init, headers: { ...init.headers, 'xi-api-key': needKey(env, 'ELEVENLABS_API_KEY') } });
  if (r.ok) return r;
  const body = await r.text();
  console.error('ElevenLabs', r.status, body.slice(0, 500));
  const msg = /quota_exceeded/.test(body) ? 'Os créditos da ElevenLabs acabaram.'
    : /missing_permissions/.test(body) ? 'A chave da ElevenLabs não tem todas as permissões necessárias.'
    : r.status === 401 ? 'A ElevenLabs não aceitou a chave ELEVENLABS_API_KEY cadastrada no servidor.'
    : r.status === 402 || /paid_plan|free users/i.test(body) ? 'Esta voz exige um plano pago da ElevenLabs. Escolha outra nas configurações.'
    : r.status === 404 ? 'A voz escolhida não existe mais na ElevenLabs. Escolha outra nas configurações.'
    : r.status === 429 ? 'A ElevenLabs recebeu pedidos demais ao mesmo tempo.'
    : 'A ElevenLabs não conseguiu atender agora.';
  throw new Fail(r.status === 429 ? 429 : 424, 'jarvis_voz', msg);
}

async function speak(request, env) {
  const b = await request.json().catch(() => null);
  if (typeof b?.text !== 'string' || !b.text.trim() || b.text.length > MAX_TEXT) throw new Fail(400, 'jarvis_pedido', 'Texto inválido.');
  if (!/^[A-Za-z0-9]{8,64}$/.test(b.voice ?? '')) throw new Fail(400, 'jarvis_pedido', 'Escolha uma voz nas configurações.');
  const speed = Math.min(1.2, Math.max(0.7, Number(b.speed) || 1));
  const r = await eleven(env, `/v1/text-to-speech/${b.voice}/stream?output_format=mp3_44100_64`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text: b.text, model_id: env.ELEVENLABS_MODEL || 'eleven_flash_v2_5', language_code: 'pt',
      ...(typeof b.previous === 'string' && b.previous && { previous_text: b.previous.slice(-300) }),
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
    }),
  });
  return new Response(r.body, { headers: { 'content-type': 'audio/mpeg' } });
}

/** Recebe PCM 16 bits, 16 kHz, mono. */
async function listen(request, env) {
  if (Number(request.headers.get('content-length')) > MAX_AUDIO) throw new Fail(413, 'jarvis_pedido', 'O áudio é longo demais.');
  const pcm = await request.arrayBuffer();
  if (pcm.byteLength < 3200 || pcm.byteLength > MAX_AUDIO) throw new Fail(400, 'jarvis_pedido', 'O áudio é curto ou longo demais.');
  const form = new FormData();
  form.append('model_id', env.ELEVENLABS_STT_MODEL || 'scribe_v2');
  form.append('file', new Blob([pcm], { type: 'application/octet-stream' }), 'fala.pcm');
  form.append('file_format', 'pcm_s16le_16');
  form.append('language_code', 'pt');
  form.append('tag_audio_events', 'false');
  const r = await eleven(env, '/v1/speech-to-text', { method: 'POST', body: form });
  const { text } = await r.json();
  return Response.json({ text: typeof text === 'string' ? text.trim() : '' });
}

async function voices(env) {
  const { voices: list = [] } = await (await eleven(env, '/v2/voices?page_size=100')).json();
  return Response.json({ voices: list.map((v) => ({
    id: v.voice_id, name: v.name ?? 'Sem nome', gender: v.labels?.gender ?? '',
    pt: v.labels?.language === 'pt' || (v.verified_languages ?? []).some((l) => l.language === 'pt'),
    br: /brazil/i.test(v.labels?.accent ?? '') || (v.verified_languages ?? []).some((l) => l.language === 'pt' && /brazil/i.test(`${l.accent} ${l.locale}`) || l.locale === 'pt-BR'),
  })) });
}

async function route(request, env) {
  const url = new URL(request.url);
  const op = `${request.method} ${url.pathname}`;
  if (op === 'GET /') return new Response('Servidor do JARVIS no ar.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  if (env.LIMITE && !(await env.LIMITE.limit({ key: ip })).success) throw new Fail(429, 'jarvis_limite', 'Pedidos demais em um minuto. Espere um pouco.');
  await authorize(request, env);
  switch (op) {
    case 'GET /status': return Response.json({ ia: !!env.ANTHROPIC_API_KEY, voz: !!env.ELEVENLABS_API_KEY });
    case 'POST /v1/messages': return chat(request, env, url);
    case 'POST /falar': return speak(request, env);
    case 'POST /ouvir': return listen(request, env);
    case 'GET /vozes': return voices(env);
    default: throw new Fail(404, 'jarvis_pedido', 'Endereço desconhecido.');
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin');
    const allowed = origin === env.ALLOWED_ORIGIN;
    let r;
    if (origin && !allowed) r = Response.json({ error: { type: 'jarvis_origem', message: 'Este site não pode usar o servidor.' } }, { status: 403 });
    else if (request.method === 'OPTIONS') r = new Response(null, { status: 204 });
    else try { r = await route(request, env); } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      r = e instanceof Fail ? Response.json({ error: { type: e.type, message: e.message } }, { status: e.status })
        : Response.json({ error: { type: 'jarvis_falha', message: 'O servidor não conseguiu completar o pedido.' } }, { status: 502 });
    }
    r = new Response(r.body, r);
    r.headers.set('cache-control', 'no-store');
    r.headers.set('x-content-type-options', 'nosniff');
    r.headers.set('vary', 'Origin');
    if (allowed) {
      r.headers.set('access-control-allow-origin', origin);
      r.headers.set('access-control-expose-headers', 'request-id, retry-after, x-should-retry');
      if (request.method === 'OPTIONS') {
        r.headers.set('access-control-allow-methods', 'GET, POST');
        r.headers.set('access-control-allow-headers', request.headers.get('access-control-request-headers') ?? 'authorization, content-type');
        r.headers.set('access-control-max-age', '7200');
      }
    }
    return r;
  },
};
