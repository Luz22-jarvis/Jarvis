// Memória de longo prazo: guardar, encontrar, corrigir e esquecer o que a pessoa autorizou.
import { hasSecret } from './secrets.js';
import { save, saveChat, state, touch, uid } from './store.js';

export const KINDS = { preferencia: 'Preferência', pessoal: 'Sobre você', outro: 'Outro' };
export const MAX = 500; // caracteres de uma memória
export const NO_SECRETS = 'Por segurança, não guardo senhas, chaves nem números de cartão. Use o app Senhas do aparelho.';

// ---------- busca ----------
const STOP = new Set('que qual quais com sem para por pelo pela uma uns umas dos das nos nas aos sao foi ser era esta estou este isso isto esse essa voce meu minha meus minhas seu sua sobre como quando onde quem mais muito tambem mas tem tenho sabe lembra jarvis senhor favor pode quero'.split(' '));
const plain = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** Raízes das palavras: "camarões" e "camarão" viram "camar". */
export const roots = (t) => new Set((plain(t).match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5)));
/** Quanto da pergunta aparece no texto, de 0 a 1. */
function overlap(query, text) {
  if (!query.size) return 0;
  const has = roots(text);
  let n = 0;
  for (const w of query) if (has.has(w)) n++;
  return n / query.size;
}
export function searchMemories(query, list = state.memories) {
  const q = roots(query);
  return list.map((m) => ({ m, s: overlap(q, m.text) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map(({ m, s }) => Object.assign(Object.create({ score: s }), m));
}
export function searchChats(query, limit = 5) {
  const q = roots(query), found = [];
  for (const c of state.chats) for (let i = 0; i + 1 < c.view.length; i += 2) {
    const [ask, ans] = [c.view[i], c.view[i + 1]];
    if (ans.pending || ans.error) continue;
    const s = overlap(q, `${ask.text} ${ans.text}`);
    if (s >= 0.5) found.push({ s, em: new Date(c.updated).toLocaleDateString('pt-BR'), usuario: ask.text.slice(0, 300), jarvis: ans.text.slice(0, 300) });
  }
  return found.sort((a, b) => b.s - a.s).slice(0, limit).map(({ s, ...f }) => f);
}
/**
 * O que levar para a conversa. Se tudo couber, vai tudo; senão, o que tem a ver com o assunto,
 * depois as preferências e o mais recente. O limite poupa a cota gratuita.
 */
export function relevant(memories, about, budget = 2400) {
  const size = (m) => m.text.length + 18;
  if (memories.reduce((n, m) => n + size(m), 0) <= budget) return memories;
  const q = roots(about);
  const words = memories.map((m) => roots(m.text));
  // Palavra rara diz mais do que palavra que está em quase todas.
  const rarity = new Map([...q].map((w) => [w, Math.log(1 + memories.length / (1 + words.filter((s) => s.has(w)).length))]));
  const scored = memories.map((m, i) => ({ i, m, s: [...q].reduce((n, w) => n + (words[i].has(w) ? rarity.get(w) * 3 : 0), 0) + (m.kind === 'preferencia' ? 1 : 0) + 0.5 * (1 - i / memories.length) }));
  const chosen = [];
  for (const x of scored.sort((a, b) => b.s - a.s)) if ((budget -= size(x.m)) >= 0) chosen.push(x); else break;
  return chosen.sort((a, b) => a.i - b.i).map((x) => x.m);
}

// ---------- mudanças ----------
const guess = (t) => (/\b(gost|prefir|prefer|ador|odei|detest|amo |favorit|curto )/.test(plain(t)) ? 'preferencia' : 'pessoal');
function check(raw) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('Faltou dizer o que devo lembrar.');
  if (hasSecret(text, [state.settings.accessCode, state.settings.apiKey])) throw new Error(NO_SECRETS);
  return text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
}
const same = (a, b) => plain(a).replace(/[^a-z0-9]+/g, ' ').trim() === plain(b).replace(/[^a-z0-9]+/g, ' ').trim();
export async function addMemory(raw, kind) {
  const text = check(raw), had = state.memories.find((m) => same(m.text, text));
  if (had) return { item: had, repeated: true };
  const item = { id: uid(), created: Date.now(), text: text[0].toUpperCase() + text.slice(1), kind: Object.hasOwn(KINDS, kind ?? '') ? kind : guess(text) };
  state.memories.unshift(item);
  await save('memories');
  await touch('memorias', item.id);
  return { item, repeated: false };
}
export async function editMemory(item, raw, kind) {
  const text = check(raw), old = item.text;
  Object.assign(item, { text, kind });
  await save('memories');
  await touch('memorias', item.id);
  return old;
}

let toScrub = [];
/** Apaga e tira o mesmo texto das conversas salvas: senão, a busca o traria de volta. */
export async function forget(items) {
  const ids = new Set(items.map((m) => m.id));
  state.memories = state.memories.filter((m) => !ids.has(m.id));
  toScrub.push(...items.map((m) => m.text));
  await save('memories');
  await touch('memorias', ...ids);
}
const GONE = '[informação esquecida]';
/** Chamado fora de uma resposta em andamento, para não mexer no que a IA está usando. */
export async function scrub() {
  const texts = toScrub.map((t) => t.replace(/[.…!\s]+$/, '')).filter((t) => t.length >= 6);
  toScrub = [];
  if (!texts.length) return;
  const re = new RegExp(texts.sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|'), 'giu');
  const wipe = (t) => t.replace(re, GONE);
  for (const c of state.chats) {
    if (![c.title, ...c.view.flatMap((v) => [v.text, ...(v.did ?? []), v.suggest?.text ?? ''])].join('\n').match(re)) continue;
    c.title = wipe(c.title);
    for (const v of c.view) { v.text = wipe(v.text); if (v.did) v.did = v.did.map(wipe); if (v.suggest && v.suggest.text.match(re)) delete v.suggest; }
    c.stale = true; // o histórico interno é refeito a partir do texto
    await saveChat(c);
    await touch('conversas', c.id);
  }
}

// ---------- autorização ----------
let said = '';
/** O que a pessoa acabou de dizer: é o que autoriza (ou não) a IA a salvar. */
export const hearing = (text) => { said = text; };
export const asked = () => { const t = plain(said); return !/\b(voce|vc)( se)? (lembr|sab)|^(o )?que (voce )?(lembr|sab)/.test(t) && /\b(lembr[ea]|memoriz|guard|anot|salv|grav|registr|nao (se )?esque)/.test(t); };
let pending = null; // pergunta em aberto: { type: 'suggest' | 'what' | 'which' | 'all', ... }
export function suggest(text, kind) {
  if (hasSecret(text, [state.settings.accessCode])) throw new Error(NO_SECRETS);
  const s = { id: uid(), text: text.slice(0, MAX), kind };
  pending = { type: 'suggest', s };
  return s;
}
/** Resposta a "Guardar na memória?", pelo botão ou por voz. */
export async function decide(s, yes) {
  if (pending?.s?.id === s.id) pending = null;
  for (const c of state.chats) for (const v of c.view) if (v.suggest?.id === s.id) {
    delete v.suggest;
    if (yes) (v.did ??= []).push(`Guardado na memória: ${s.text}`);
    await saveChat(c); await touch('conversas', c.id);
  }
  if (yes) return addMemory(s.text, s.kind);
}

// ---------- comandos ----------
const list = (items) => items.map((m) => `- ${m.text}`).join('\n');
const THIS = String.raw`(?:d?iss?[ot]|(?:d?ess[ae]|d?est[ae]) (?:informa[çc][ãa]o|mem[óo]ria|dado|fato))`;
const RE = {
  all: /^(?:o que (?:é que )?(?:voc[êe] |vc )?(?:se )?(?:ainda )?(?:lembra|sabe)(?: voc[êe])? (?:sobre|de|a respeito de) mim|o que (?:voc[êe] )?(?:tem|guardou|guarda) (?:na mem[óo]ria|sobre mim)|(?:mostre|mostra|abra|liste|quais s[ãa]o)(?: a| as)?(?: sua| suas| minha| minhas)? mem[óo]rias?)$/iu,
  about: /^o que (?:voc[êe] |vc )?(?:se )?(?:ainda )?(?:lembra|sabe) (?:sobre|de|do|da|dos|das) (?:o meu |a minha |meu |minha |meus |minhas )(.+)$/iu,
  keep: new RegExp(String.raw`^(?:por favor,? )?(?:lembr[ea](?:[- ]se)?|se lembre|memoriz[ea]|guard[ea]|salv[ea]|grav[ea]|n[ãa]o (?:se )?esque[çc]a)(?: d[eo])? ?(?:${THIS})(?: na (?:sua )?mem[óo]ria)?(?:,? por favor)?(?:\s*[:,]\s*(.+))?$`, 'isu'),
  keepThat: /^(?:por favor,? )?(?:(?:lembr[ea](?:[- ]se)?|se lembre|memoriz[ea]|n[ãa]o (?:se )?esque[çc]a)(?: de)? que|(?:guard[ea]|salv[ea]|grav[ea]|coloque)(?: na (?:sua )?mem[óo]ria)(?: que)?|memoriz[ea])[:,]?\s+(.+)$/isu,
  drop: new RegExp(String.raw`^(?:por favor,? )?(?:esque[çc][ae]|apagu?e|remov[ae]|exclu[ai])(?: d[eo])? ?(?:${THIS})(?: da (?:sua )?mem[óo]ria)?(?:,? por favor)?$`, 'iu'),
  dropAll: /^(?:por favor,? )?(?:esque[çc][ae]|apagu?e|exclu[ai]) (?:tudo(?: (?:o )?que (?:voc[êe] )?(?:sabe|lembra))?(?: (?:sobre|de) mim)?|(?:toda )?a (?:sua )?mem[óo]ria(?: toda| inteira)?|todas as (?:minhas |suas )?mem[óo]rias)$/iu,
  dropThat: /^(?:por favor,? )?(?:esque[çc][ae] (?:de )?(?:que |sobre |(?:d?a|d?o)s? (?:meu|minha)s? |(?:meu|minha)s? )|(?:apagu?e|remov[ae]|exclu[ai]) da (?:sua )?mem[óo]ria:?(?: que)?\s)(.+)$/isu,
};
const YES = /^(?:sim|isso|claro|pode|pode sim|quero|confirmo|com certeza|ok|positivo)(?:,? (?:por favor|pode|pode guardar|guarde|pode apagar|apague|confirmo))?$/iu;
const NO = /^(?:n[ãa]o|nenhuma?|cancel[ae]r?|deixa|deixe|agora n[ãa]o|n[ãa]o precisa)(?:\b.*)?$/iu;
const NTH = [/^(?:a |o |n[úu]mero )?(?:1|um|uma|primeir[ao])$/iu, /^(?:a |o |n[úu]mero )?(?:2|dois|duas|segund[ao])$/iu, /^(?:a |o |n[úu]mero )?(?:3|tr[êe]s|terceir[ao])$/iu];

/** A que "isso" se refere: a última frase da pessoa ou, se foi uma pergunta, a resposta dada. */
function subject(past) {
  const answer = past.at(-1), ask = past.at(-2);
  if (ask?.role !== 'user' || !ask.text || answer?.error) return '';
  const t = tidy(ask.text);
  if (Object.values(RE).some((re) => re.test(t))) return '';
  const question = /\?\s*$/.test(ask.text) || /^(?:o que|que|qual|quais|quem|quando|onde|como|por ?que|quant[oa]s?|me (?:diga|explique|conte|fale|ajude)|explique|crie|fa[çc]a|escreva)(?!\p{L})/iu.test(t);
  return (question ? answer.text : t).trim();
}
const tidy = (raw) => raw.trim().replace(/^(?:(?:ei|ol[áa]|oi),? )?jarvis[,!:.]?\s+/i, '').replace(/[?!.\s]+$/, '');
let focus = null; // memória de que se acabou de falar

const kept = ({ item, repeated }) => { focus = item; return { text: repeated ? 'Isso já estava na minha memória.' : 'Guardado. Vou me lembrar disso.', did: repeated ? undefined : `Guardado na memória: ${item.text}` }; };
async function dropped(items) {
  focus = null;
  await forget(items);
  return { text: items.length > 1 ? 'Pronto. Apaguei tudo o que eu lembrava sobre você.' : items[0].text.length > 120 ? 'Pronto, esqueci essa informação.' : `Esqueci esta informação: “${items[0].text}”` };
}
function which(options) {
  pending = { type: 'which', options };
  return { text: `Qual delas devo esquecer?\n${options.map((m, i) => `${i + 1}. ${m.text}`).join('\n')}` };
}

/**
 * Comandos de memória, resolvidos no aparelho, sem gastar a cota da IA. Devolve null se a frase for outra coisa.
 * past: mensagens anteriores desta conversa.
 */
export async function memoryCommand(raw, past = []) {
  const t = tidy(raw), open = pending, recent = focus;
  pending = null; focus = null;
  let m;
  try {
    if (open?.type === 'suggest') {
      const offered = /guard|lembr|mem[óo]ria|salv/i.test(past.at(-1)?.text ?? '');
      if (RE.keep.test(t) && !RE.keep.exec(t)[1] || offered && YES.test(t) || /^(?:sim,? )?(?:pode )?(?:guard|salv)(?:e|a|ar)$/iu.test(t)) return kept(await decide(open.s, true));
      if (offered && NO.test(t)) { await decide(open.s, false); return { text: 'Certo, não vou guardar.' }; }
    }
    if (open?.type === 'what' && !Object.values(RE).some((re) => re.test(t))) return NO.test(t) ? { text: 'Certo.' } : kept(await addMemory(t));
    if (open?.type === 'all') return YES.test(t) || RE.dropAll.test(t) ? (state.memories.length ? dropped([...state.memories]) : { text: 'Minha memória já está vazia.' }) : NO.test(t) ? { text: 'Certo, mantive tudo.' } : memoryCommand(raw, past);
    if (open?.type === 'which') {
      if (NO.test(t)) return { text: 'Certo, não apaguei nada.' };
      const alive = open.options.filter((o) => state.memories.some((x) => x.id === o.id)), hit = open.options[NTH.findIndex((re) => re.test(t))] ?? searchMemories(t, alive)[0];
      if (hit && alive.some((o) => o.id === hit.id) && !Object.values(RE).some((re) => re.test(t))) return dropped([state.memories.find((x) => x.id === hit.id)]);
    }

    if (RE.all.test(t)) {
      const all = state.memories, shown = all.slice(0, 10);
      if (!all.length) return { text: 'Ainda não guardei nada sobre você. Diga “JARVIS, lembre-se disso” quando quiser.' };
      if (all.length === 1) focus = all[0];
      return { text: `Eis o que lembro sobre você:\n${list(shown)}${all.length > shown.length ? `\n\nHá mais ${all.length - shown.length} no menu Memória.` : ''}`, open: true };
    }
    if ((m = RE.about.exec(t))) {
      const hits = searchMemories(m[1]).slice(0, 5);
      if (!hits.length) return null; // a IA ainda pode procurar nas conversas
      if (hits.length === 1) focus = hits[0];
      return { text: `Lembro disto:\n${list(hits)}` };
    }
    if ((m = RE.keep.exec(t))) {
      const what = m[1] ?? subject(past);
      if (!what) { pending = { type: 'what' }; return { text: 'O que devo lembrar?' }; }
      return kept(await addMemory(what));
    }
    if ((m = RE.keepThat.exec(t))) return kept(await addMemory(m[1]));
    if (RE.dropAll.test(t)) {
      if (!state.memories.length) return { text: 'Minha memória já está vazia.' };
      pending = { type: 'all' };
      return { text: `Isso apaga ${state.memories.length === 1 ? 'a única memória guardada' : `as ${state.memories.length} memórias guardadas`}, em todos os seus aparelhos. Confirma?` };
    }
    if (RE.drop.test(t)) {
      const now = recent && state.memories.find((x) => x.id === recent.id);
      if (now) return dropped([now]);
      const about = subject(past), hits = about ? searchMemories(about).filter((h) => h.score >= 0.5) : [];
      if (hits.length === 1) return dropped([state.memories.find((x) => x.id === hits[0].id)]);
      const explicit = /informa|mem[óo]ria|dado|fato/i.test(t);
      if (!explicit && !hits.length) return null; // "esquece isso" costuma ser só "deixa para lá"
      if (!state.memories.length) return { text: 'Não tenho nenhuma informação guardada para esquecer.' };
      return which((hits.length ? hits : state.memories).slice(0, 3));
    }
    if ((m = RE.dropThat.exec(t))) {
      const hits = searchMemories(m[1]).filter((h) => h.score >= 0.5);
      if (!hits.length) return { text: 'Não encontrei essa informação na minha memória.' };
      const clear = hits.length === 1 || hits[0].score > hits[1].score * 1.4;
      return clear ? dropped([state.memories.find((x) => x.id === hits[0].id)]) : which(hits.slice(0, 3));
    }
  } catch (e) { return { text: e.message }; }
  return null;
}
