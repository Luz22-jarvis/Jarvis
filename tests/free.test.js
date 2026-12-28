import assert from 'node:assert/strict';
import test from 'node:test';
import { adopt, answer, FREE, newChatConfig, userMessage } from '../js/brain.js';
import { readStream, recent } from '../js/free.js';
import { hasAI } from '../js/server.js';
import { DEFAULT_SETTINGS } from '../js/store.js';

// Corta em pedaços de 7 bytes, no meio de linhas e de letras acentuadas.
const stream = (...events) => { const b = new TextEncoder().encode(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''));
  return new ReadableStream({ start(c) { for (let i = 0; i < b.length; i += 7) c.enqueue(b.slice(i, i + 7)); c.close(); } }); };
const delta = (d, finish_reason = null) => ({ choices: [{ delta: d, finish_reason }] });
const tool = (index, id, name, args) => delta({ tool_calls: [{ index, id, function: { name, arguments: args } }] });
const start = (q) => { const chat = { ...newChatConfig(DEFAULT_SETTINGS, []), api: [], view: [] }; chat.api.push(userMessage(chat, q)); return chat; };
const run = (chat, replies, sent = []) => answer({ chat, settings: DEFAULT_SETTINGS, onText() {}, onStatus() {}, onTool() {}, send: async (b) => { sent.push(structuredClone(b)); return stream(...replies.shift()); } });

test('a IA gratuita é o padrão e só vale com o servidor', () => {
  assert.equal(newChatConfig(DEFAULT_SETTINGS, []).model, FREE);
  assert.equal(hasAI({ ...DEFAULT_SETTINGS, apiKey: 'x' }), false);
  assert.match(newChatConfig(DEFAULT_SETTINGS, []).system, /não acessa a internet/);
});
test('lê o fluxo nos dois formatos', async () => {
  let seen = '';
  const r = await readStream(stream(delta({ content: 'Olá, ' }), delta({ reasoning_content: 'segredo' }), delta({ content: 'você é ótimo.' }, 'stop'), '[DONE]'), (t) => { seen += t; });
  assert.deepEqual([r, seen], [{ text: 'Olá, você é ótimo.', calls: [], cut: false }, 'Olá, você é ótimo.']);
  const old = await readStream(stream({ response: 'Oi' }, { response: '', tool_calls: [{ name: 'calcular', arguments: { conta: '1+1' } }] }), () => {});
  assert.deepEqual([old.text, old.calls], ['Oi', [{ name: 'calcular', args: '{"conta":"1+1"}' }]]);
  await assert.rejects(readStream(stream({ error: { message: 'x' } }), () => {}));
});
test('entende chamada escrita como texto, sem mostrá-la', async () => {
  let seen = '';
  const read = (...t) => { seen = ''; return readStream(stream(...t.map((x) => ({ response: x }))), (x) => { seen += x; }); };
  for (const t of [['{"name": "calcular", ', '"parameters": {"conta": "2+2"}}'], ['<|python_start|>[{"name":"calcular","arguments":{"conta":"2+2"}}]<|python_end|>']]) {
    const r = await read(...t);
    assert.deepEqual([r.calls.map((c) => [c.name, c.args]), r.text, seen], [[['calcular', '{"conta":"2+2"}']], '', '']);
  }
  const plain = await read('{"name": "ou', 'tra coisa"}');
  assert.deepEqual([plain.calls, seen], [[], '{"name": "outra coisa"}']);
});
test('usa ferramentas e continua a resposta', async () => {
  const chat = start('6*7?'), sent = [];
  const r = await run(chat, [[tool(0, 'a', 'calcular', '{"con'), tool(0, undefined, undefined, 'ta":"6*7"}'), tool(1, 'b', 'calcular', '{quebrado'), delta({}, 'tool_calls')], [delta({ content: 'Dá 42.' }, 'stop')]], sent);
  assert.equal(r.text, 'Dá 42.');
  assert.deepEqual(chat.api.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'assistant']);
  assert.match(chat.api[2].content, /42/);
  assert.match(chat.api[3].content, /^Erro/);
  assert.equal(sent[0].messages[0].role, 'system');
  assert.equal(sent[0].tools[0].type, 'function');
  assert.equal(chat.api[1].tool_calls[1].function.arguments, '{}');
});
test('resposta vazia é erro e não suja a conversa', async () => {
  const chat = start('oi');
  await assert.rejects(run(chat, [[delta({}, 'stop')]]));
  assert.equal(chat.api.length, 1);
});
test('histórico recente começa por uma pergunta e só leva a foto atual', () => {
  const api = [];
  for (let i = 0; i < 20; i++) api.push({ role: 'user', content: [{ type: 'text', text: `p${i}` }, { type: 'image_url' }] }, { role: 'assistant', content: '' }, { role: 'tool', content: '' });
  const r = recent(api);
  assert.ok(r.length <= 24 && r[0].role === 'user');
  assert.equal(JSON.stringify(r).split('image_url').length - 1, 1);
});
test('trocar de IA no meio mantém o assunto no formato certo', () => {
  const chat = start('x');
  chat.view = [{ role: 'user', text: 'oi' }, { role: 'jarvis', text: 'olá' }, { role: 'user', text: 'b' }, { role: 'jarvis', text: 'falhou', error: true }];
  const paid = { ...DEFAULT_SETTINGS, brain: 'claude-opus-5-6' };
  adopt(chat, paid, []);
  assert.equal(chat.model, 'claude-opus-5-6');
  assert.deepEqual(chat.api, [{ role: 'user', content: [{ type: 'text', text: 'oi' }] }, { role: 'assistant', content: [{ type: 'text', text: 'olá' }] }]);
  adopt(chat, DEFAULT_SETTINGS, []);
  assert.deepEqual(chat.api.map((m) => m.content), ['oi', 'olá']);
});
