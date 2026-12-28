// Dados guardados no próprio aparelho (IndexedDB). Nada vai para um servidor nosso.
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);

export const DEFAULT_SETTINGS = {
  userName: '', city: '', brain: 'gratis', effort: 'medium', webSearch: true,
  serverUrl: '', accessCode: '', cloudEars: false, cloudVoice: false, voiceId: '',
  apiKey: '', // versões antigas guardavam a chave aqui; some ao conectar o servidor
  voice: '', rate: 1, speak: true, continuous: true,
};
const LISTS = ['tasks', 'notes', 'memories', 'timers'];

export const state = { settings: { ...DEFAULT_SETTINGS }, tasks: [], notes: [], memories: [], timers: [], chats: [] };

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
  keys.forEach((k, i) => {
    if (k === 'settings') state.settings = { ...DEFAULT_SETTINGS, ...values[i] };
    else if (LISTS.includes(k)) state[k] = values[i];
    else if (k.startsWith('chat:')) state.chats.push(values[i]);
  });
  state.chats.sort((a, b) => b.updated - a.updated);
}

export const save = (key) => tx('readwrite', (s) => s.put(state[key], key));
export const saveChat = (c) => tx('readwrite', (s) => s.put(c, 'chat:' + c.id));
export async function deleteChat(id) {
  state.chats = state.chats.filter((c) => c.id !== id);
  await tx('readwrite', (s) => s.delete('chat:' + id));
}

export function exportData() {
  // Acesso ao servidor nunca sai do aparelho no backup.
  const { apiKey, serverUrl, accessCode, cloudEars, cloudVoice, ...settings } = state.settings;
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
  const { apiKey, serverUrl, accessCode, cloudEars, cloudVoice } = state.settings;
  const settings = { ...DEFAULT_SETTINGS, ...d.settings, apiKey, serverUrl, accessCode, cloudEars, cloudVoice };
  await tx('readwrite', (s) => {
    s.clear();
    s.put(settings, 'settings');
    for (const k of LISTS) s.put(d[k], k);
    for (const c of d.chats) s.put(c, 'chat:' + c.id);
  });
  Object.assign(state, { settings, chats: d.chats });
  for (const k of LISTS) state[k] = d[k];
}
