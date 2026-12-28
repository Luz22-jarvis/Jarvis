// Servidor do JARVIS: responde com a IA gratuita da Cloudflare e guarda as chaves dos outros serviços.
// Segredo obrigatório: CODIGO_ACESSO (a senha que o app envia).
// Opcional: ligação DB com um banco D1 (memória e conversas em todos os aparelhos).
// Opcionais: ELEVENLABS_API_KEY (voz) e ANTHROPIC_API_KEY (IA paga).
import { hasSecret, redact } from '../js/secrets.js';

const ELEVEN = 'https://api.elevenlabs.io';
const MAX_AUDIO = 2_000_000; // cerca de 60 s de voz
const MAX_TEXT = 1000;
const MAX_CHAT = 4_000_000; // cabe uma foto
// Fora da lista de modelos só para o plano pago (conferida em 28/12/2026) e econômicos na cota diária.
// Se um sair do catálogo gratuito ou estiver lotado, tenta o próximo. Os dois primeiros também entendem fotos.
const FREE_MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const EARS = '@cf/openai/whisper-large-v3-turbo';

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
  if (!env.ANTHROPIC_API_KEY) throw new Fail(424, 'jarvis_config', 'Este servidor usa a IA gratuita da Cloudflare. Feche o JARVIS por completo e abra de novo para atualizá-lo.');
  const headers = new Headers({ authorization: `Bearer ${env.ANTHROPIC_API_KEY.trim()}`, 'content-type': 'application/json' });
  for (const h of ['anthropic-version', 'anthropic-beta', 'accept']) if (request.headers.has(h)) headers.set(h, request.headers.get(h));
  const r = await fetch(`https://api.anthropic.com/v1/messages${url.search}`, { method: 'POST', headers, body: request.body, signal: request.signal, duplex: 'half' });
  if (r.status === 401) throw new Fail(424, 'jarvis_config', 'A Anthropic não aceitou a chave ANTHROPIC_API_KEY cadastrada no servidor.');
  const out = new Headers();
  for (const h of ['content-type', 'request-id', 'retry-after', 'x-should-retry']) if (r.headers.has(h)) out.set(h, r.headers.get(h));
  return new Response(r.body, { status: r.status, headers: out });
}

function aiFailure(e) {
  console.error('Workers AI', e?.message);
  if (/3036|daily free allocation/i.test(`${e?.internalCode} ${e?.code} ${e?.message}`))
    return new Fail(429, 'jarvis_cota', 'A cota gratuita de hoje acabou. Ela volta às 21h, no horário de Brasília. Nada foi cobrado.');
  return new Fail(424, 'jarvis_ia', 'A IA gratuita não conseguiu atender agora. Tente de novo em instantes.');
}
const needAI = (env) => { if (!env.AI) throw new Fail(424, 'jarvis_config', 'O servidor está sem a ligação AI. Publique de novo a versão atual do repositório.'); };

/** IA gratuita. O servidor escolhe o modelo e o tamanho da resposta; o app só manda a conversa. */
async function think(request, env) {
  needAI(env);
  if (Number(request.headers.get('content-length')) > MAX_CHAT) throw new Fail(413, 'jarvis_pedido', 'A conversa ficou grande demais. Abra uma nova.');
  const b = await request.json().catch(() => null);
  if (!Array.isArray(b?.messages) || !b.messages.length) throw new Fail(400, 'jarvis_pedido', 'Pedido inválido.');
  const models = [...new Set([env.MODELO_GRATUITO, ...FREE_MODELS].filter(Boolean))];
  let error;
  for (const model of models) try {
    const out = await env.AI.run(model, {
      messages: b.messages, stream: true, max_tokens: 1500,
      ...(Array.isArray(b.tools) && b.tools.length && { tools: b.tools }),
    });
    return new Response(out, { headers: { 'content-type': 'text/event-stream' } });
  } catch (e) {
    error = aiFailure(e);
    if (error.type === 'jarvis_cota') break; // a cota é da conta inteira: outro modelo não adianta
  }
  throw error;
}

/** Whisper precisa de um arquivo: coloca o cabeçalho WAV no PCM e codifica em base64. */
function wavBase64(pcm) {
  const all = new Uint8Array(44 + pcm.byteLength), v = new DataView(all.buffer);
  const word = (at, s) => { for (let i = 0; i < 4; i++) all[at + i] = s.charCodeAt(i); };
  word(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true); word(8, 'WAVE'); word(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, pcm.byteLength, true);
  all.set(new Uint8Array(pcm), 44);
  if (all.toBase64) return all.toBase64();
  let s = '';
  for (let i = 0; i < all.length; i += 32768) s += String.fromCharCode.apply(null, all.subarray(i, i + 32768));
  return btoa(s);
}
// Frases que o Whisper costuma inventar quando só há ruído.
const GHOST = /amara\.org|legendas? (pel|por)|legendado por|inscreva-se no canal|obrigad[oa] por assistir/i;
async function whisper(pcm, env) {
  const r = await env.AI.run(EARS, { audio: wavBase64(pcm), task: 'transcribe', language: 'pt', vad_filter: true, condition_on_previous_text: false });
  const text = String(r?.text ?? '').trim();
  return GHOST.test(text) ? '' : text;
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
  // Primeiro o gratuito, para guardar os créditos da ElevenLabs para a voz.
  if (env.AI) try { return Response.json({ text: await whisper(pcm, env) }); } catch (e) {
    const fail = aiFailure(e);
    if (!env.ELEVENLABS_API_KEY) throw fail;
  } else if (!env.ELEVENLABS_API_KEY) needAI(env);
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

// ---------- memória permanente (D1) ----------
const TABLES = [
  `CREATE TABLE IF NOT EXISTS itens (
    tipo TEXT NOT NULL, id TEXT NOT NULL, dados TEXT, atualizado INTEGER NOT NULL, versao INTEGER NOT NULL,
    PRIMARY KEY (tipo, id)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS itens_versao ON itens (versao)',
];
const MAX_SYNC = 1_900_000, PAGE = 60, PAGE_BYTES = 4_000_000;

function dbFailure(e) {
  console.error('D1', e?.message);
  if (/daily|quota|exceeded.*(?:limit|free)|limit.*exceeded/i.test(e?.message)) return new Fail(429, 'jarvis_cota', 'A cota gratuita de hoje do banco de memória acabou. Volta às 21h de Brasília; até lá, tudo fica guardado no aparelho.');
  return new Fail(424, 'jarvis_memoria', 'O banco de memória não respondeu agora. Nada foi perdido: vou tentar de novo.');
}
/** Confere e limpa um item. Devolve null se ele não puder ser guardado. */
function vet(c, env, now) {
  if (!['memorias', 'conversas'].includes(c?.tipo) || !/^[\w-]{1,64}$/.test(c.id ?? '') || !Number.isFinite(c.atualizado)) return null;
  const item = { tipo: c.tipo, id: c.id, atualizado: Math.max(1, Math.min(Math.floor(c.atualizado), now + 60000)), dados: null };
  if (c.dados === null) return item; // apagado
  const own = [env.CODIGO_ACESSO, env.ELEVENLABS_API_KEY, env.ANTHROPIC_API_KEY];
  if (typeof c.dados !== 'object') return null;
  if (c.tipo === 'memorias') {
    const { text, kind, created } = c.dados;
    if (typeof text !== 'string' || !text.trim() || text.length > 2000 || hasSecret(text, own)) return null;
    item.dados = JSON.stringify({ text, kind: String(kind ?? 'pessoal').slice(0, 20), created: Number(created) || now });
  } else {
    if (typeof c.dados.title !== 'string' || !Array.isArray(c.dados.view)) return null;
    // O histórico entra sem os segredos, mesmo que o app esteja desatualizado.
    item.dados = JSON.stringify(c.dados, (k, v) => (typeof v === 'string' && k !== 'url' ? redact(v, own) : v));
  }
  return item;
}
/** Recebe o que mudou num aparelho e devolve o que mudou nos outros desde a última vez. Vence a mudança mais recente. */
async function memory(request, env) {
  if (!env.DB) throw new Fail(424, 'jarvis_banco', 'O servidor ainda não tem o banco de memória.');
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_SYNC) throw new Fail(413, 'jarvis_pedido', 'A sincronização ficou grande demais.');
  let b;
  try { b = JSON.parse(raw); } catch { b = null; }
  if (!Array.isArray(b?.mudancas) || b.mudancas.length > 100 || !Number.isInteger(b.desde) || b.desde < 0) throw new Fail(400, 'jarvis_pedido', 'Pedido inválido.');
  const now = Date.now(), good = b.mudancas.map((c) => vet(c, env, now));
  const refused = b.mudancas.filter((c, i) => !good[i]).map((c) => String(c?.id).slice(0, 64));
  const items = good.filter(Boolean);
  const limit = Math.min(PAGE, Math.max(1, Math.floor(b.limite) || PAGE));
  const work = () => env.DB.batch([
    ...(items.length ? [env.DB.prepare(`INSERT INTO itens (tipo, id, dados, atualizado, versao)
      SELECT json_extract(j.value, '$.tipo'), json_extract(j.value, '$.id'), json_extract(j.value, '$.dados'), json_extract(j.value, '$.atualizado'),
        (SELECT COALESCE(MAX(versao), 0) FROM itens) + j.key + 1
      FROM json_each(?1) j WHERE true
      ON CONFLICT (tipo, id) DO UPDATE SET dados = excluded.dados, atualizado = excluded.atualizado, versao = excluded.versao
      WHERE excluded.atualizado > itens.atualizado`).bind(JSON.stringify(items))] : []),
    // Só até PAGE_BYTES por vez, mas sempre ao menos um item.
    env.DB.prepare(`SELECT tipo, id, dados, atualizado, versao FROM (
        SELECT *, SUM(LENGTH(COALESCE(dados, ''))) OVER (ORDER BY versao) AS soma, ROW_NUMBER() OVER (ORDER BY versao) AS n
        FROM (SELECT * FROM itens WHERE versao > ?1 ORDER BY versao LIMIT ?2))
      WHERE n = 1 OR soma <= ?3 ORDER BY versao`).bind(b.desde, limit, PAGE_BYTES),
    env.DB.prepare('SELECT COALESCE(MAX(versao), 0) AS topo FROM itens'),
  ]);
  let out;
  try {
    try { out = await work(); } catch (e) {
      if (!/no such table/i.test(e?.message)) throw e;
      await env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql))); // primeiro uso: cria as tabelas sozinho
      out = await work();
    }
  } catch (e) { throw dbFailure(e); }
  const rows = out.at(-2).results, { topo } = out.at(-1).results[0];
  // Banco recriado do zero: o aparelho está à frente e precisa recomeçar.
  if (b.desde > topo) return Response.json({ itens: [], versao: 0, mais: false, reiniciar: true, recusados: refused });
  const versao = rows.at(-1)?.versao ?? b.desde;
  return Response.json({ itens: rows.map((r) => ({ tipo: r.tipo, id: r.id, atualizado: r.atualizado, dados: r.dados && JSON.parse(r.dados) })), versao, mais: versao < topo, recusados: refused });
}

async function route(request, env) {
  const url = new URL(request.url);
  const op = `${request.method} ${url.pathname}`;
  if (op === 'GET /') return new Response(`Servidor do JARVIS no ar. IA gratuita: ${env.AI ? 'ligada' : 'sem o binding AI'}. Memória na nuvem: ${env.DB ? 'ligada' : 'sem o binding DB'}.`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  if (env.LIMITE && !(await env.LIMITE.limit({ key: ip })).success) throw new Fail(429, 'jarvis_limite', 'Pedidos demais em um minuto. Espere um pouco.');
  await authorize(request, env);
  switch (op) {
    case 'GET /status': return Response.json({ gratis: !!env.AI, claude: !!env.ANTHROPIC_API_KEY, ouvir: !!(env.AI || env.ELEVENLABS_API_KEY), voz: !!env.ELEVENLABS_API_KEY, memoria: !!env.DB });
    case 'POST /memoria': return memory(request, env);
    case 'POST /ia': return think(request, env);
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
