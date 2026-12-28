// Fala com o servidor seguro (worker/index.js). O app só conhece o endereço e o código de acesso.
import { state } from './store.js';

export const hasServer = (s = state.settings) => !!(s.serverUrl && s.accessCode);
export const hasAI = (s = state.settings) => hasServer(s) || (s.brain !== 'gratis' && !!s.apiKey);
/** O servidor transcreve a fala? */
export const hasCloudEars = (s = state.settings) => hasServer(s) && s.cloudEars;
/** Voz da ElevenLabs disponível? */
export const hasCloudVoice = (s = state.settings) => hasServer(s) && s.cloudVoice;

/** Aceita "jarvis.fulano.workers.dev" ou a URL inteira. Lança erro se não servir. */
export function normalizeUrl(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { u = null; }
  if (u?.protocol !== 'https:' || !u.hostname.endsWith('.workers.dev') || u.port)
    throw new Error('O endereço do servidor começa com https:// e termina em .workers.dev.');
  return u.origin;
}

export class ServerError extends Error { constructor(m, status, type) { super(m); this.status = status; this.type = type; } }

async function call(path, { settings = state.settings, timeout = 20000, signal, ...init } = {}) {
  let r;
  const signals = [AbortSignal.timeout(timeout), signal].filter(Boolean);
  const ctrl = new AbortController(); // AbortSignal.any só existe do Safari 17.4 em diante
  for (const s of signals) { if (s.aborted) ctrl.abort(); s.addEventListener('abort', () => ctrl.abort(), { once: true }); }
  try {
    r = await fetch(settings.serverUrl + path, { ...init, signal: ctrl.signal, headers: { ...init.headers, authorization: `Bearer ${settings.accessCode}` } });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ServerError('Não consegui falar com o servidor. Confira o endereço e a internet.', 0);
  }
  if (r.ok) return r;
  const body = await r.json().catch(() => null);
  throw new ServerError(body?.error?.message ?? 'O servidor não respondeu como esperado.', r.status, body?.error?.type);
}

export const status = async (settings) => (await call('/status', { settings })).json();
export async function cloudVoices(settings) {
  const { voices } = await (await call('/vozes', { settings })).json();
  // Primeiro as brasileiras, depois as que falam português; vozes masculinas antes, como a do JARVIS.
  const score = (v) => (v.br ? 4 : 0) + (v.pt ? 2 : 0) + (v.gender === 'male' ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}
/** Troca novidades da memória com o banco do servidor. */
export const exchange = async (body) =>
  (await call('/memoria', { method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
/** Pede uma resposta à IA gratuita; devolve o fluxo de eventos. */
export const think = async (body, signal) =>
  (await call('/ia', { method: 'POST', signal, timeout: 90000, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).body;
export const transcribe = async (pcm, signal) =>
  (await (await call('/ouvir', { method: 'POST', body: pcm, signal, headers: { 'content-type': 'application/octet-stream' } })).json()).text;
export async function synthesize(text, { voice, speed, previous, signal, settings }) {
  const send = () => call('/falar', { settings, method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, voice, speed, previous }) });
  let r;
  try { r = await send(); } catch (e) {
    if (e.status !== 429) throw e;
    await new Promise((ok) => setTimeout(ok, 800));
    r = await send();
  }
  return r.arrayBuffer();
}

export function newCode() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // sem letras que se confundem
  return [...crypto.getRandomValues(new Uint32Array(24))].map((n) => abc[n % abc.length]).join('');
}
