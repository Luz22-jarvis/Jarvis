// Mantém memória e conversas iguais nos aparelhos que usam o mesmo servidor. O aparelho funciona sozinho e envia depois.
import { FREE } from './brain.js';
import { exchange, hasServer } from './server.js';
import { cleanChat, saveRemote, setSync, state, sync, whenTouched } from './store.js';

const MAX_ITEM = 900_000, MAX_SEND = 1_200_000; // em bytes; o D1 aceita até 2 MB por linha
const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
const text = (v) => (typeof v === 'string' ? v : '');
const LOCAL = {
  memorias: { find: (id) => state.memories.find((m) => m.id === id), pack: ({ text, kind, created }) => ({ text, kind, created }) },
  conversas: {
    find: (id) => state.chats.find((c) => c.id === id && c.view.length),
    // Fotos ficam só no aparelho em que foram enviadas.
    pack: (c) => { const { title, updated, view } = cleanChat(c); return { title, updated, view: view.map(({ role, text, did, links, sources, error, image }) => ({ role, text, did, links, sources, error, ...(image && { foto: true }) })) }; },
  },
};

/** Coloca em uso o que veio da nuvem. Devolve true se algo mudou. */
function apply(items, sent, changed, gone, busy) {
  let any = false;
  for (const it of items) {
    const key = `${it.tipo}:${it.id}`;
    if (sent[key] === it.atualizado || (sync.dirty[key] ?? 0) >= it.atualizado) continue;
    delete sync.dirty[key];
    const old = LOCAL[it.tipo]?.find(it.id);
    if (it.tipo === 'memorias') {
      if (it.dados) {
        const m = { id: it.id, text: text(it.dados.text), kind: it.dados.kind, created: Number(it.dados.created) || it.atualizado };
        if (old) Object.assign(old, m); else state.memories.push(m);
      } else state.memories = state.memories.filter((m) => m !== old);
    } else if (it.tipo === 'conversas') {
      if (old && old === busy) continue; // está respondendo agora: o fim da resposta reenvia a conversa inteira
      if (it.dados) {
        const view = (Array.isArray(it.dados.view) ? it.dados.view : []).map((v, i) => {
          const was = old?.view[i], image = v.foto && was?.role === v.role && was.text === v.text && was.image;
          const texts = (l) => (Array.isArray(l) ? l.filter((x) => typeof x === 'string') : undefined);
          const links = (l) => (Array.isArray(l) ? l.filter((x) => typeof x?.url === 'string').map((x) => ({ url: x.url, label: text(x.label) })) : undefined);
          return { role: v.role === 'user' ? 'user' : 'jarvis', text: text(v.text) || (v.foto && !image ? '(foto enviada em outro aparelho)' : ''), did: texts(v.did), links: links(v.links), sources: links(v.sources), ...(v.error && { error: true }), ...(image && { image }) };
        });
        const c = old ?? { id: it.id, model: FREE, system: '', tools: [], api: [] };
        // O histórico interno da IA é refeito a partir do texto quando a conversa continuar.
        Object.assign(c, { title: text(it.dados.title) || 'Conversa', updated: Number(it.dados.updated) || it.atualizado, view, stale: true });
        if (!old) state.chats.push(c);
        changed.add(c); gone.delete(c.id);
      } else { state.chats = state.chats.filter((c) => c.id !== it.id); gone.add(it.id); if (old) changed.delete(old); }
    }
    any = true;
  }
  if (any) { state.memories.sort((a, b) => (b.created ?? 0) - (a.created ?? 0)); state.chats.sort((a, b) => b.updated - a.updated); }
  return any;
}

/** Próxima leva: até 40 itens e pouco mais de 1 MB. */
function batch() {
  const out = [], sent = {};
  let size = 0;
  for (const [key, atualizado] of Object.entries(sync.dirty)) {
    const at = key.indexOf(':'), tipo = key.slice(0, at), id = key.slice(at + 1), it = LOCAL[tipo]?.find(id);
    const change = { tipo, id, atualizado, dados: it ? LOCAL[tipo].pack(it) : null }, n = bytes(change);
    if (n > MAX_ITEM) { delete sync.dirty[key]; continue; } // conversa enorme fica só neste aparelho
    if (out.length && (size + n > MAX_SEND || out.length >= 40)) break;
    out.push(change); sent[key] = atualizado; size += n;
  }
  return { out, sent };
}

export const cloud = { state: 'off', at: 0, message: '' }; // off | busy | ok | missing | error
let hooks = { busy: () => null, onChange() {}, onState() {} }, timer = 0, working = null, again = false;
const show = (s, message = '') => { cloud.state = s; cloud.message = message; if (s === 'ok') cloud.at = Date.now(); hooks.onState(); };
const wanted = () => hasServer() && state.settings.cloudSync;

async function run() {
  const url = state.settings.serverUrl;
  if (sync.server !== url) {
    // Primeira vez com este servidor: tudo o que já existe aqui é novidade para ele.
    const dirty = {};
    for (const m of state.memories) dirty[`memorias:${m.id}`] = m.created || 1;
    for (const c of state.chats) dirty[`conversas:${c.id}`] = c.updated || 1;
    await exchange({ desde: 0, limite: 1, mudancas: [] }); // só adota o servidor se ele tiver o banco
    await setSync({ server: url, cursor: 0, dirty });
  }
  const changed = new Set(), gone = new Set();
  let any = false;
  try {
    for (let round = 0; round < 200; round++) {
      const { out, sent } = batch();
      const r = await exchange({ desde: sync.cursor, mudancas: out });
      if (state.settings.serverUrl !== url || !wanted()) return;
      if (r.reiniciar) { sync.server = ''; again = true; return; } // o banco foi recriado: envia tudo de novo
      for (const [key, at] of Object.entries(sent)) if (sync.dirty[key] === at) delete sync.dirty[key];
      any = apply(r.itens, sent, changed, gone, hooks.busy()) || any;
      sync.cursor = r.versao;
      if (!r.mais && !Object.keys(sync.dirty).length) break;
    }
  } finally {
    await saveRemote(changed, gone);
    if (any) hooks.onChange(changed, gone);
  }
}

/** Sincroniza agora. Pedidos durante uma sincronização viram uma nova logo em seguida. */
export function syncNow() {
  clearTimeout(timer);
  if (!wanted()) { if (cloud.state !== 'off') show('off'); return Promise.resolve(); }
  if (working) { again = true; return working; }
  if (cloud.state !== 'ok') show('busy');
  working = run().then(() => show(wanted() ? 'ok' : 'off'), (e) => {
    const missing = e.status === 404 || e.type === 'jarvis_banco';
    if (!missing) console.error(e);
    show(missing ? 'missing' : 'error', e.status === undefined ? 'Não consegui sincronizar neste aparelho.' : e.message);
  }).finally(() => { working = null; if (again) { again = false; soon(); } });
  return working;
}
const soon = () => { clearTimeout(timer); timer = setTimeout(syncNow, 1200); };

export function startSync(h) {
  hooks = h;
  whenTouched(soon);
  addEventListener('online', soon);
  document.addEventListener('visibilitychange', () => { if (wanted()) syncNow(); }); // ao sair, envia o que falta; ao voltar, busca novidades
  // Com o app aberto, busca o que foi feito no outro aparelho. Sem banco no servidor, só confere de vez em quando.
  let n = 0;
  setInterval(() => { if (!document.hidden && navigator.onLine && (cloud.state !== 'missing' || ++n % 10 === 0)) syncNow(); }, 60000);
  return syncNow();
}
