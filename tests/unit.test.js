import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { answer, BrainError, echoable, newChatConfig, userContent } from '../js/brain.js';
import { calc } from '../js/calc.js';
import { localCommand, parseDuration } from '../js/local.js';
import { plain, render } from '../js/markdown.js';
import { DEFAULT_SETTINGS, exportData, importData, parseBackup, state, withDefaults } from '../js/store.js';
import { aloud, isMale, rankVoices, sentences } from '../js/voice.js';
import { wakeCommand } from '../js/wake.js';

test('calculadora', () => {
  for (const [c, v] of [['2+3*4', 14], ['(2+3)*4', 20], ['2^3^2', 512], ['-2^2', -4], ['0,1+0,2', 0.3], ['1.234,5*2', 2469], ['3.5*2', 7], ['15% * 240', 36], ['200+10%', 220], ['200-10%', 180], ['10 ÷ 4', 2.5]])
    assert.equal(calc(c), v, c);
  for (const c of ['1/0', '2+', '(1', 'alert(1)', '']) assert.throws(() => calc(c), undefined, c);
});

test('markdown escapa HTML e recusa links perigosos', () => {
  const h = render('<img src=x onerror=alert(1)> **oi** [a](javascript:alert(1)) [b](https://x.com/?a="><script>)');
  assert.ok(!/<img|<script|href="javascript/i.test(h), h);
  assert.match(h, /<strong>oi<\/strong>/);
  assert.equal(render('1. a\n2. b\n\n- c'), '<ol><li>a</li><li>b</li></ol><ul><li>c</li></ul>');
  assert.match(render('|a|b|\n|-|-|\n|1|2|'), /<th>a<\/th>.*<td>2<\/td>/);
  assert.match(render('```js\n<b>\n```'), /<pre><code>&lt;b&gt;<\/code><\/pre>/);
  assert.equal(plain('**Oi** [site](https://x.com)'), 'Oi site');
});

test('frases para a voz', () => {
  assert.deepEqual(sentences('Olá, senhor. São 3.5 graus. E a'), [['Olá, senhor.', 'São 3.5 graus.'], 'E a']);
  assert.deepEqual(sentences('```\ncódigo. a'), [[], '```\ncódigo. a']);
});

test('comandos locais', async () => {
  assert.equal(parseDuration('timer de 1 hora e 30 minutos'), 5400);
  assert.equal(parseDuration('timer de cinco minutos'), 300);
  assert.equal(parseDuration('timer de meia hora'), 1800);
  assert.match((await localCommand('Jarvis, que horas são?')).text, /\d\d:\d\d/);
  await localCommand('Nova tarefa: comprar café');
  assert.equal(state.tasks[0].text, 'comprar café');
  assert.match((await localCommand('minhas tarefas')).text, /comprar café/);
  await localCommand('timer de 5 minutos');
  assert.ok(Math.abs(state.timers[0].end - Date.now() - 300000) < 2000);
  assert.equal((await localCommand('quanto é 1.000 * 2,5?')).text, '2.500');
  assert.equal(await localCommand('me conte uma piada'), null);
});

test('backup não leva a chave e volta igual', async () => {
  state.settings = { ...DEFAULT_SETTINGS, accessCode: 'segredo-xyz', serverUrl: 'https://a.workers.dev', userName: 'Ana' };
  const json = exportData();
  assert.ok(!json.includes('segredo-xyz'));
  assert.ok(!json.includes('workers.dev'));
  const tasks = state.tasks;
  state.tasks = [];
  await importData(parseBackup(json.replace('"settings": {', '"settings": {"serverUrl":"https://mal.workers.dev",')));
  assert.deepEqual(state.tasks, tasks);
  assert.equal(state.settings.accessCode, 'segredo-xyz');
  assert.equal(state.settings.serverUrl, 'https://a.workers.dev');
  assert.throws(() => parseBackup('{}'));
  assert.throws(() => parseBackup('x'));
});

test('previsão usa os endereços certos e tenta de novo se a conexão cair', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (u) => {
    urls.push(u);
    if (urls.length === 1) throw new TypeError('queda');
    return Response.json(u.includes('geocoding') ? { results: [{ name: 'Recife', latitude: -8, longitude: -35 }] }
      : { current: { temperature_2m: 29, weather_code: 0 }, daily: { time: ['2026-12-28'], weather_code: [0], temperature_2m_min: [24], temperature_2m_max: [31], precipitation_probability_max: [20] } });
  });
  assert.match((await localCommand('previsão do tempo em Recife')).text, /Recife: 29 °C, céu limpo/);
  assert.equal(urls.length, 3);
  assert.ok(urls[1].startsWith('https://geocoding-api.open-meteo.com/v1/search?'));
  assert.ok(urls[2].startsWith('https://api.open-meteo.com/v1/forecast?'));
});

// Cliente falso: devolve respostas prontas e guarda o que foi enviado.
function fake(...replies) {
  const sent = [];
  return { sent, beta: { messages: { stream(params) {
    sent.push(structuredClone(params));
    const on = {}, r = replies.shift();
    return { on: (k, f) => (on[k] = f), async finalMessage() {
      for (const b of r.content) if (b.type === 'text') on.text(b.text);
      return r;
    } };
  } } } };
}
const text = (t, extra) => ({ type: 'text', text: t, ...extra });
const PAID = { ...DEFAULT_SETTINGS, brain: 'claude-opus-5-6' };
const chatWith = (q) => ({ ...newChatConfig(PAID, []), api: [{ role: 'user', content: userContent(q) }], view: [] });
const run = (chat, client) => answer({ chat, client, settings: PAID, onText() {}, onStatus() {}, onTool() {} });

test('ciclo de ferramentas só acrescenta ao histórico', async () => {
  const think = { type: 'thinking', thinking: '', signature: 'x' };
  const c = fake(
    { stop_reason: 'tool_use', content: [think, { type: 'tool_use', id: 'a', name: 'calcular', input: { conta: '6*7' } }, { type: 'tool_use', id: 'b', name: 'constructor', input: {} }] },
    { stop_reason: 'pause_turn', content: [text('Vou ver.')] },
    { stop_reason: 'end_turn', content: [text('Dá 42.', { citations: [{ type: 'web_search_result_location', url: 'https://x.com', title: 'X' }] })] });
  const chat = chatWith('6*7?');
  const r = await run(chat, c);
  assert.equal(r.text, 'Vou ver.\n\nDá 42.');
  assert.deepEqual(r.sources, [{ url: 'https://x.com', label: 'X' }]);
  assert.deepEqual(chat.api.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'assistant']);
  const [a, b] = chat.api[2].content;
  assert.equal(a.content, '42');
  assert.equal(b.is_error, true);
  c.sent.forEach((p, i) => {
    assert.deepEqual(p.messages, chat.api.slice(0, p.messages.length));
    assert.deepEqual([p.system, p.tools], [c.sent[0].system, c.sent[0].tools], `pedido ${i}`);
  });
});

test('recusa volta o histórico; corte não executa ferramenta', async () => {
  const chat = chatWith('x');
  await assert.rejects(run(chat, fake({ stop_reason: 'refusal', content: [] })), BrainError);
  assert.equal(chat.api.length, 0);
  const chat2 = chatWith('x'), n = state.notes.length;
  await assert.rejects(run(chat2, fake({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'a', name: 'criar_nota', input: { texto: 'cort' } }] })), BrainError);
  assert.equal(state.notes.length, n);
  assert.equal(chat2.api.length, 1);
});

test('troca de modelo: remove raciocínio e chamadas anteriores à troca', () => {
  const out = echoable([{ type: 'thinking' }, text('a'), { type: 'tool_use', id: '1' }, { type: 'server_tool_use', id: '2' }, { type: 'web_search_tool_result', tool_use_id: '2' }, { type: 'server_tool_use', id: '3' }, { type: 'fallback' }, { type: 'thinking' }, text('b')]);
  assert.deepEqual(out.map((b) => b.type), ['text', 'server_tool_use', 'web_search_tool_result', 'fallback', 'thinking', 'text']);
});

test('voz: prefere Ricardo, Felipe e outras masculinas brasileiras', () => {
  const v = (name, lang) => ({ name, lang });
  const all = [v('Samantha', 'en-US'), v('Joana', 'pt-PT'), v('Luciana', 'pt-BR'), v('Reed (Português (Brasil))', 'pt-BR'), v('Felipe (Aprimorada)', 'pt_BR'), v('Ricardo', 'pt-BR')];
  assert.deepEqual(rankVoices(all).map((x) => x.name.split(' ')[0]), ['Ricardo', 'Felipe', 'Reed', 'Luciana', 'Joana']);
  assert.equal(rankVoices(all.slice(0, 3))[0].name, 'Luciana');
  assert.ok(!isMale(v('Daniela', 'pt-BR')));
});
test('"Sr. Luz" não quebra a frase e é lido por extenso', () => {
  assert.deepEqual(sentences('Pois não, Sr. Luz. Já fiz. '), [['Pois não, Sr. Luz.', 'Já fiz.'], '']);
  assert.equal(aloud('Pois não, Sr. Luz. A Dra. Ana ligou.'), 'Pois não, senhor Luz. A doutora Ana ligou.');
});
test('padrões de voz e personalidade, aplicados uma única vez a quem já usava', () => {
  const d = DEFAULT_SETTINGS;
  assert.deepEqual([d.userName, d.rate, d.pitch, d.volume, d.fxVolume, d.speak, d.voiceId], ['Sr. Luz', 0.9, 0.8, 1, 0.15, true, 'aparelho']);
  const old = withDefaults({ userName: 'Luz', rate: 1, speak: false, serverUrl: 'https://a.workers.dev', accessCode: 'c', city: 'Recife', cloudEars: true });
  assert.deepEqual([old.userName, old.rate, old.speak, old.serverUrl, old.accessCode, old.city, old.cloudEars], ['Sr. Luz', 0.9, true, 'https://a.workers.dev', 'c', 'Recife', true]);
  assert.deepEqual([withDefaults({ ...old, rate: 1.2, speak: false }).rate, withDefaults({ ...old, speak: false }).speak], [1.2, false]);
  const { system } = newChatConfig(d, []);
  assert.match(system, /Chame o usuário de "Sr\. Luz", com parcimônia/);
  assert.match(system, /sarcasmo moderado/);
});

test('palavra de ativação', () => {
  for (const t of ['Jarvis', 'Jarvis.', 'Ei, Jarvis!', 'Oi Járvis', 'JARVIS?', 'Bom dia, Jarviz', 'Já vis.', 'Javis', 'Jarbas']) assert.equal(wakeCommand(t), '', t);
  assert.equal(wakeCommand('Jarvis, que horas são?'), 'que horas são?');
  assert.equal(wakeCommand('Tá bom. Jarvis, Jarvis, acenda a luz.'), 'acenda a luz.');
  assert.equal(wakeCommand('Que horas são agora, Jarvis?'), 'Que horas são agora');
  for (const t of ['', 'Que horas são?', 'O jardim é bonito', 'Eu já vi isso', 'Já visitei', 'Chaves', 'serviço', 'Obrigado.']) assert.equal(wakeCommand(t), null, t);
});

test('IA paga gravada só vale se o servidor tiver chave', () => {
  const s = { ...DEFAULT_SETTINGS, brain: 'claude-opus-5-6', serverUrl: 'https://a.workers.dev', accessCode: 'c' };
  assert.equal(withDefaults(s).brain, 'gratis');
  assert.equal(withDefaults({ ...s, apiKey: 'antiga' }).brain, 'gratis');
  assert.equal(withDefaults({ ...s, paidAI: true }).brain, 'claude-opus-5-6');
  assert.deepEqual([withDefaults(s).serverUrl, withDefaults(s).accessCode], ['https://a.workers.dev', 'c']);
});
