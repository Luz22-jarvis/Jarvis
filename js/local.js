// Comandos que funcionam sem chave e sem IA. Devolve null se não reconhecer o pedido.
import { calc } from './calc.js';
import { addMemory } from './memory.js';
import { runTool, weather } from './tools.js';
import { state } from './store.js';

const UNITS = { s: 1, m: 60, h: 3600 };
const WORDS = { um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, dez: 10, quinze: 15, vinte: 20, trinta: 30, meia: 0.5 };
export function parseDuration(t) {
  let total = 0;
  for (const m of t.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?|[a-zê]+)\s*(segundo|minuto|hora|seg|min|s|m|h)s?(?![a-zà-ú])/g)) {
    const n = WORDS[m[1]] ?? Number(m[1].replace(',', '.'));
    if (n > 0) total += n * UNITS[m[2][0]];
  }
  return Math.round(total);
}
const done = (r, ok) => ({ text: r.error ?? ok, did: r.did });

export async function localCommand(raw) {
  const t = raw.trim().replace(/^(ei |ol[áa] |oi )?jarvis[,!:.]?\s+/i, '').replace(/[?!.]+$/, '');
  let m;
  if (/^(que horas s[ãa]o|(qual [ée] )?a hora|horas)( agora)?$/i.test(t))
    return { text: `São ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` };
  if (/^(que dia [ée] hoje|qual a data( de hoje)?|data de hoje)$/i.test(t))
    return { text: `Hoje é ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` };
  if ((m = /^(?:(?:nova|criar?|adicionar?|adicione) (?:uma )?tarefa|tarefa)[:,]?\s+(.+)$/is.exec(t)))
    return done(await runTool('criar_tarefa', { texto: m[1] }), 'Anotado na sua lista.');
  if ((m = /^(?:(?:nova|criar?|salvar?|salve) (?:uma )?nota|nota|anotar?|anote)[:,]?\s+(.+)$/is.exec(t)))
    return done(await runTool('criar_nota', { texto: m[1] }), 'Nota salva.');
  if ((m = /^(?:lembre-se|lembre|memorize)(?: de)?(?: que)?[:,]?\s+(.+)$/is.exec(t))) {
    try { const { item } = await addMemory(m[1]); return { text: 'Vou lembrar disso.', did: `Guardado na memória: ${item.text}` }; } catch (e) { return { text: e.message }; }
  }
  if (/^((quais|liste|listar|mostre|mostrar|ver)( s[ãa]o)? )?(as )?(minhas )?tarefas$/i.test(t)) {
    const open = state.tasks.filter((x) => !x.done);
    return { text: open.length ? open.map((x) => `- ${x.text}${x.due ? ` (${x.due})` : ''}`).join('\n') : 'Sua lista de tarefas está vazia.' };
  }
  if (/\b(timer|temporizador|cron[ôo]metro)\b/i.test(t)) {
    const s = parseDuration(t);
    return s ? done(await runTool('criar_timer', { segundos: s, texto: 'Timer' }), 'Timer iniciado.') : { text: 'Diga a duração, por exemplo: timer de 10 minutos.' };
  }
  if ((m = /^(?:como est[áa] o |qual a |qual [ée] a )?(?:tempo|clima|previs[ãa]o(?: do tempo)?)(?: hoje| agora)?(?:\s+(?:em|no|na|para|de)\s+(.+))?$/i.exec(t))) {
    try {
      const w = await weather(m[1]), a = w.agora, d = w.dias[0];
      return { text: `${w.local}: ${Math.round(a.temperatura_c)} °C, ${a.condicao}. Hoje, mínima de ${Math.round(d.min_c)} °C e máxima de ${Math.round(d.max_c)} °C, com ${d.chuva_pct ?? 0}% de chance de chuva.` };
    } catch (e) { return { text: e.message }; }
  }
  if ((m = /^(?:quanto [ée]|calcul[ea]r?)?\s*([\d\s.,+\-*/x×÷^%()]+)$/i.exec(t)) && /\d.*[+\-*/x×÷^%]/i.test(m[1])) {
    try { return { text: calc(m[1]).toLocaleString('pt-BR', { maximumFractionDigits: 10 }) }; } catch (e) { return { text: e.message }; }
  }
  return null;
}
