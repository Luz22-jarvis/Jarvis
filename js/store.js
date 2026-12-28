// Dados guardados no próprio aparelho (IndexedDB). A memória e as conversas também vão ao servidor da pessoa, por sync.js.
import { redact } from './secrets.js';

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);

/** Jeito de falar padrão. Aumente "profile" ao mudar, para valer também em quem já usa o app. */
const PROFILE = { profile: 2, userName: 'Sr. Luz', voiceId: 'aparelho', voice: '', rate: 0.9, pitch: 0.8, volume: 1, fxVolume: 0.15, speak: true };
export const DEFAULT_SETTINGS = {
  ...PROFILE, city: '', brain: 'gratis', effort: 'medium', webSearch: true,
  serverUrl: '', accessCode: '', cloudEars: false, cloudVoice: false,
  paidAI: false, // o servidor informou que tem uma chave de IA paga
  apiKey: '', // versões antigas guardavam a chave aqui; some ao conectar o servidor
  continuous: true,
  cloudSync: true, // memória e conversas iguais em todos os aparelhos com o mesmo servidor
  wake: false, // escuta contínua, à espera de "JARVIS"
};
/** Sem chave de IA paga no servidor, vale sempre a gratuita (Workers AI), mesmo que outra esteja gravada. */
export function freeUnlessPaid(s) {
  const paid = s.serverUrl && s.accessCode ? s.paidAI : !!s.apiKey;
  if (!paid) s.brain = 'gratis';
  return s;
}
/** Junta o que estava salvo aos padrões; troca o jeito de falar uma única vez a cada perfil novo. */
export const withDefaults = (saved) => freeUnlessPaid({ ...DEFAULT_SETTINGS, ...saved, ...((saved.profile ?? 1) < PROFILE.profile && PROFILE) });
const LISTS = ['tasks', 'notes', 'memories', 'timers'];

export const state = { settings: { ...DEFAULT_SETTINGS }, tasks: [], notes: [], memories: [], timers: [], chats: [] };

/** O que falta enviar. "dirty": "tipo:id" → quando mudou. Só começa a contar depois da primeira conexão. */
export let sync = { server: '', cursor: 0, dirty: {} };
export const setSync = (s) => { sync = s; return tx('readwrite', (st) => st.put(sync, 'sync')); };
let onTouch = () => {};
export const whenTouched = (fn) => { onTouch = fn; };
/** Marca itens alterados ou apagados para a próxima sincronização. */
export async function touch(tipo, ...ids) {
  if (sync.server) {
    for (const id of ids) sync.dirty[`${tipo}:${id}`] = Math.max(Date.now(), (sync.dirty[`${tipo}:${id}`] ?? 0) + 1);
    await setSync(sync);
  }
  onTouch();
}

let dbPromise;
function db() {
  dbPromise ??= new Promise((ok, fail) => {
    const r = indexedDB.open('jarvis', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  return dbPromise;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, fail) => {
    const t = d.transaction('kv', mode);
    const req = fn(t.objectStore('kv'));
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => fail(t.error);
  });
}

export async function load() {
  const keys = await tx('readonly', (s) => s.getAllKeys());
  const values = await tx('readonly', (s) => s.getAll());
  let old = false;
  keys.forEach((k, i) => {
    if (k === 'settings') { state.settings = withDefaults(values[i]); if (values[i].profile !== state.settings.profile || values[i].brain !== state.settings.brain) old = true; }
    else if (k === 'sync') sync = values[i];
    else if (LISTS.includes(k)) state[k] = values[i];
    else if (k.startsWith('chat:')) state.chats.push(values[i]);
  });
  state.chats.sort((a, b) => b.updated - a.updated);
  if (old) await save('settings');
}

export const save = (key) => tx('readwrite', (s) => s.put(state[key], key));
const own = () => [state.settings.accessCode, state.settings.apiKey];
const clean = (v, k) => (typeof v === 'string' ? (/^(id|tool_call_id|tool_use_id|signature|data|image|url|model|system)$/.test(k) || v.startsWith('data:') ? v : redact(v, own()))
  : Array.isArray(v) ? v.map((x) => clean(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, clean(x, n)])) : v);
/** Cópia da conversa sem senhas nem chaves. O histórico da IA paga não pode mudar, então é refeito a partir do texto. */
export function cleanChat(c) {
  const view = clean(c.view), hid = JSON.stringify(view) !== JSON.stringify(c.view);
  if (!hid) return c;
  return { ...c, title: redact(c.title, own()), view, ...(c.model === 'gratis' ? { api: clean(c.api) } : { api: [], stale: true }) };
}
export const saveChat = (c) => tx('readwrite', (s) => s.put(cleanChat(c), 'chat:' + c.id));
export async function deleteChat(id) {
  state.chats = state.chats.filter((c) => c.id !== id);
  await tx('readwrite', (s) => s.delete('chat:' + id));
}
/** Grava de uma vez o que chegou de outro aparelho. */
export const saveRemote = (chats, goneChats) => tx('readwrite', (s) => {
  s.put(state.memories, 'memories');
  for (const c of chats) s.put(c, 'chat:' + c.id);
  for (const id of goneChats) s.delete('chat:' + id);
  s.put(sync, 'sync');
});

export function exportData() {
  // Acesso ao servidor nunca sai do aparelho no backup.
  const { apiKey, serverUrl, accessCode, cloudEars, cloudVoice, paidAI, ...settings } = state.settings;
  return JSON.stringify({ app: 'jarvis', version: 1, ...state, settings }, null, 1);
}

/** Confere um backup antes de tocar em qualquer dado. Lança erro se for inválido. */
export function parseBackup(json) {
  let d;
  try { d = JSON.parse(json); } catch { throw new Error('O arquivo não é um backup válido.'); }
  const okItem = (i) => i && typeof i.id === 'string' && typeof i.text === 'string';
  const okChat = (c) => c && typeof c.id === 'string' && typeof c.title === 'string' && typeof c.model === 'string'
    && typeof c.system === 'string' && Array.isArray(c.tools) && Array.isArray(c.api) && Array.isArray(c.view)
    && c.view.every((v) => v && typeof v.text === 'string');
  if (d?.app !== 'jarvis' || !LISTS.every((k) => Array.isArray(d[k]) && d[k].every(okItem))
    || !Array.isArray(d.chats) || !d.chats.every(okChat)) throw new Error('O arquivo não é um backup do JARVIS.');
  return d;
}
export async function importData(d) {
  // Nem entra por ele: um backup alterado poderia mandar o código a outro servidor.
  const { apiKey, serverUrl, accessCode, cloudEars, cloudVoice, paidAI } = state.settings;
  const settings = freeUnlessPaid({ ...DEFAULT_SETTINGS, ...d.settings, apiKey, serverUrl, accessCode, cloudEars, cloudVoice, paidAI });
  // Entra como novidade: senão, algo apagado antes na nuvem sumiria logo depois de restaurado.
  if (sync.server) {
    const now = Date.now();
    for (const m of d.memories) sync.dirty[`memorias:${m.id}`] = now;
    for (const c of d.chats) sync.dirty[`conversas:${c.id}`] = now;
    sync.cursor = 0;
  }
  await tx('readwrite', (s) => {
    s.clear();
    s.put(settings, 'settings');
    s.put(sync, 'sync');
    for (const k of LISTS) s.put(d[k], k);
    for (const c of d.chats) s.put(c, 'chat:' + c.id);
  });
  Object.assign(state, { settings, chats: d.chats });
  for (const k of LISTS) state[k] = d[k];
}
