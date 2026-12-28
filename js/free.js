// IA gratuita: modelos abertos na Cloudflare (Workers AI), pelo nosso servidor. Sem chave nem créditos.
import { think } from './server.js';
import { runTool, TOOL_DEFS } from './tools.js';

const MAX_STEPS = 6;
const KEEP = 24; // mensagens recentes enviadas; o resto só gastaria a cota diária
export const FREE_TOOLS = TOOL_DEFS.map(({ name, description, input_schema }) => ({ type: 'function', function: { name, description, parameters: input_schema } }));

/** Últimas mensagens, começando sempre por uma da pessoa, para não separar pedido e resultado de ferramenta. */
export function recent(messages) {
  const last = messages.findLastIndex((m) => m.role === 'user');
  const first = messages.length <= KEEP ? 0 : messages.findIndex((m, i) => i >= messages.length - KEEP && m.role === 'user');
  // Só a foto da pergunta atual vai de novo: as antigas são pesadas.
  return messages.slice(first < 0 ? last : first).map((m) => (m.role === 'user' && Array.isArray(m.content) && m !== messages[last]
    ? { ...m, content: `${m.content[0].text}\n(Havia uma foto aqui.)` } : m));
}

/** Lê o fluxo de eventos e devolve { text, calls, cut }. */
export async function readStream(stream, onText) {
  const reader = stream.getReader(), dec = new TextDecoder();
  let calls = [], buf = '', text = '', held = '', cut = false;
  // Alguns modelos escrevem a chamada de ferramenta como texto JSON. Segura o que parece isso até o fim, para não ler em voz alta.
  const show = (t) => { text += t; onText(t); };
  const add = (t) => {
    if (!t) return;
    if (text) return show(t);
    held += t;
    if (held.trim() && !/^\s*[[{<]/.test(held)) { show(held); held = ''; }
  };
  const collect = (list) => list.forEach((t, i) => {
    const name = t.function?.name ?? t.name, args = t.function?.arguments ?? t.arguments;
    if (!name && !args) return;
    const it = (calls[t.index ?? i] ??= { name: '', args: '' });
    if (t.id) it.id = t.id;
    if (name && !it.name) it.name = name;
    if (args) it.args += typeof args === 'string' ? args : JSON.stringify(args);
  });
  const line = (l) => {
    if (!l.startsWith('data:')) return;
    const raw = l.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    let d;
    try { d = JSON.parse(raw); } catch { return; }
    if (d.error || d.errors?.length) throw new Error(d.error?.message ?? 'falha no meio da resposta');
    const c = d.choices?.[0];
    if (!c) { // formato antigo de alguns modelos
      if (d.response != null) add(String(d.response));
      collect(d.tool_calls ?? []);
      return;
    }
    add(c.delta?.content);
    collect(c.delta?.tool_calls ?? []);
    if (c.finish_reason === 'length') cut = true;
  };
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? dec.decode() + '\n' : dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    lines.forEach(line);
    if (!done) continue;
    calls = calls.filter((c) => c?.name);
    if (held) {
      const leaked = calls.length ? [] : callsInText(held);
      if (leaked.length) calls = leaked; else if (!calls.length) show(held);
    }
    return { text, calls, cut };
  }
}
/** Chamadas de ferramentas conhecidas escritas como JSON no texto. */
function callsInText(text) {
  const raw = text.replace(/<\|?[\w/]+\|?>/g, '').replace(/^\s*\[?|\]?\s*$/g, '').trim();
  let list;
  try { list = [JSON.parse(`[${raw}]`)].flat(); } catch { return []; }
  return list.every((c) => FREE_TOOLS.some((t) => t.function.name === c?.name))
    ? list.map((c) => ({ name: c.name, args: JSON.stringify(c.parameters ?? c.arguments ?? {}) })) : [];
}

export async function answerFree({ chat, signal, onText, onStatus, onTool, onStep, send = think }) {
  let text = '';
  for (let step = 0; step < MAX_STEPS; step++) {
    signal?.throwIfAborted();
    onStatus('Pensando');
    let first = true;
    const stream = await send({ messages: [{ role: 'system', content: chat.system }, ...recent(chat.api)], tools: chat.tools }, signal);
    const r = await readStream(stream, (delta) => {
      if (first && text && !/\s$/.test(text)) { text += '\n\n'; onText('\n\n', text); }
      if (first) onStatus('Respondendo');
      first = false;
      text += delta;
      onText(delta, text);
    });
    if (r.calls.length && !r.cut) {
      onStatus('Executando');
      const results = [], asked = [];
      for (const [i, c] of r.calls.entries()) {
        const id = c.id || `chamada_${chat.api.length}_${i}`;
        let input, out;
        try { input = JSON.parse(c.args || '{}'); } catch { out = { error: 'Os dados da ferramenta vieram incompletos. Tente de novo.' }; }
        out ??= await runTool(c.name, input);
        onTool(out);
        asked.push({ id, type: 'function', function: { name: c.name, arguments: input ? JSON.stringify(input) : '{}' } });
        results.push({ role: 'tool', tool_call_id: id, name: c.name, content: out.error ? `Erro: ${out.error}` : JSON.stringify(out.result) });
      }
      chat.api.push({ role: 'assistant', content: r.text, tool_calls: asked }, ...results);
      await onStep?.();
      continue;
    }
    if (!r.text.trim()) {
      if (!step) throw new Error('resposta vazia');
      return { text: text.trim() ? text : 'Feito.', sources: [] };
    }
    chat.api.push({ role: 'assistant', content: r.text });
    if (r.cut) { const more = '\n\n(A resposta foi cortada por ser longa demais. Peça para continuar.)'; text += more; onText(more, text); }
    return { text, sources: [] };
  }
  return { text: text.trim() ? text : 'Precisei de passos demais para esse pedido. Tente dividi-lo.', sources: [] };
}
