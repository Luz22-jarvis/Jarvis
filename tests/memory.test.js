import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../worker/index.js';
import { hasSecret, redact } from '../js/secrets.js';
import { DEFAULT_SETTINGS, cleanChat, state } from '../js/store.js';
import { addMemory, asked, hearing, memoryCommand, NO_SECRETS, relevant, scrub, searchChats, suggest } from '../js/memory.js';
import { runTool } from '../js/tools.js';

const SITE = 'https://luz22-jarvis.github.io', CODE = 'codigo-de-teste-1234';
/** O mínimo do D1 sobre SQLite: batch é uma transação. */
export function d1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql) => ({ sql, args: [], bind(...args) { return { ...this, args }; } });
  return { db, prepare, async batch(list) {
    db.exec('BEGIN');
    try { const out = list.map((s) => ({ results: db.prepare(s.sql).all(...s.args) })); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
}
const server = (DB) => async (body, { code = CODE, origin = SITE } = {}) => worker.fetch(new Request('https://j.x.workers.dev/memoria', { method: 'POST', body: JSON.stringify(body), headers: { origin, authorization: `Bearer ${code}` } }), { ALLOWED_ORIGIN: SITE, CODIGO_ACESSO: CODE, DB });
const mem = (id, atualizado, text) => ({ tipo: 'memorias', id, atualizado, dados: text === null ? null : { text, kind: 'pessoal', created: 1 } });

test('segredos: reconhece senhas, chaves e cartões, e deixa frases comuns em paz', () => {
  for (const t of ['minha senha é abc123', 'A senha do Wi-Fi é girassol', 'senha: girassol', 'meu PIN é 4821', 'senha do banco 998877', `use ${'sk-ant-api03-'}${'a1B2'.repeat(8)}`, 'chave de API: xyz987',
    'minha chave da API da ElevenLabs é qwerty12', `AIza${'x'.repeat(35)}`, `ghp_${'a'.repeat(36)}`, 'cartão 4111 1111 1111 1111', `CODIGO_ACESSO=${CODE}`, 'aB3'.repeat(12), 'o código de acesso é jk29dkw'])
    assert.ok(hasSecret(t), t);
  for (const t of ['Gosto de café sem açúcar', 'Preciso trocar minha senha do e-mail', 'Uma senha forte é importante', 'A chave do carro fica na gaveta', 'Meu aniversário é 14 de março', 'Nasci em 2010 e moro em Recife',
    'Meu telefone é 81 99999-1234', 'veja https://exemplo.com/aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU', 'Meu personagem favorito é o Token', 'Conte até 1234567890123'])
    assert.equal(redact(t), t);
  assert.equal(redact('minha senha é abc123, ok?'), 'minha senha é [dado sigiloso removido] ok?');
  assert.ok(hasSecret(`o código é ${CODE}`, [CODE]));
  const c = cleanChat({ title: 'senha: abc123', model: 'gratis', view: [{ role: 'user', text: 'senha: abc123' }], api: [{ role: 'user', content: 'senha: abc123' }] });
  assert.doesNotMatch(JSON.stringify(c), /abc123/);
});

test('servidor: exige código e banco; cria as tabelas; sincroniza; a mudança mais nova vence', async () => {
  const DB = d1(), call = server(DB), json = async (...a) => (await call(...a)).json();
  assert.equal((await call({ desde: 0, mudancas: [] }, { code: 'errado' })).status, 401);
  assert.equal((await call({ desde: 0, mudancas: [] }, { origin: 'https://mal.com' })).status, 403);
  assert.equal((await (await server(undefined)({ desde: 0, mudancas: [] })).json()).error.type, 'jarvis_banco');
  assert.equal((await call({ desde: 'x', mudancas: [] })).status, 400);
  const a = await json({ desde: 0, mudancas: [mem('a', 100, 'Gosto de chá'), mem('b', 100, "Aspas ' e \" e ; DROP TABLE itens")] });
  assert.deepEqual([a.versao, a.mais, a.itens.length], [2, false, 2]);
  assert.equal(a.itens[1].dados.text, "Aspas ' e \" e ; DROP TABLE itens");
  assert.deepEqual((await json({ desde: a.versao, mudancas: [] })).itens, []);
  const old = await json({ desde: a.versao, mudancas: [mem('a', 50, 'versão velha')] });
  assert.deepEqual(old.itens, []);
  const b = await json({ desde: a.versao, mudancas: [mem('a', 200, 'Gosto de café'), mem('b', 200, null)] });
  assert.deepEqual(b.itens.map((i) => i.dados?.text), ['Gosto de café', undefined]);
  assert.equal(DB.db.prepare("SELECT dados FROM itens WHERE id = 'b'").get().dados, null); // apagado de verdade
  const again = await json({ desde: b.versao, mudancas: [mem('b', 150, 'ressuscitar')] });
  assert.deepEqual(again.itens, []);
  assert.equal((await json({ desde: 99, mudancas: [] })).reiniciar, true);
});

test('servidor: recusa segredo na memória, limpa o histórico e pagina', async () => {
  const DB = d1(), call = server(DB), json = async (...a) => (await call(...a)).json();
  const r = await json({ desde: 0, mudancas: [mem('s', 1, 'minha senha é abc123'), mem('k', 1, `código ${CODE}`), { tipo: 'outro', id: 'x', atualizado: 1, dados: {} }, mem('../x', 1, 'oi'),
    { tipo: 'conversas', id: 'c', atualizado: 1, dados: { title: 'Oi', updated: 1, view: [{ role: 'user', text: `senha: abc123 e ${CODE}` }] } }] });
  assert.deepEqual(r.recusados, ['s', 'k', 'x', '../x']);
  assert.doesNotMatch(JSON.stringify(DB.db.prepare('SELECT * FROM itens').all()), /abc123|codigo-de-teste/);
  for (let i = 0; i < 2; i++) await json({ desde: 0, mudancas: Array.from({ length: 50 }, (_, n) => mem(`m${i}-${n}`, 5, `Fato ${n}`)) });
  let since = 0, seen = 0, rounds = 0, p;
  do { p = await json({ desde: since, mudancas: [] }); since = p.versao; seen += p.itens.length; rounds++; } while (p.mais);
  assert.deepEqual([seen, rounds], [101, 2]);
  assert.equal((await call({ desde: 0, mudancas: [mem('g', 1, 'x'.repeat(2_000_000))] })).status, 413);
});

test('comandos: lembrar, consultar e esquecer', async () => {
  Object.assign(state, { settings: { ...DEFAULT_SETTINGS, accessCode: CODE }, memories: [], chats: [] });
  const past = (u, j = 'Certo.') => [{ role: 'user', text: u }, { role: 'jarvis', text: j }];
  const texts = () => state.memories.map((m) => m.text);
  assert.match((await memoryCommand('Lembre-se disso.')).text, /O que devo lembrar/);
  assert.match((await memoryCommand('Eu moro em Recife')).text, /Guardado/);
  assert.match((await memoryCommand('JARVIS, lembre-se disso', past('Gosto de café sem açúcar.'))).text, /Guardado/);
  assert.deepEqual([state.memories[0].text, state.memories[0].kind], ['Gosto de café sem açúcar', 'preferencia']);
  assert.match((await memoryCommand('guarde isso', past('Qual a capital da Austrália?', 'É Camberra.'))).did, /É Camberra/);
  assert.match((await memoryCommand('lembra disso', past('gosto de café sem açúcar'))).text, /já estava/);
  assert.match((await memoryCommand('Lembre-se de que sou alérgico a camarão')).did, /Sou alérgico a camarão/);
  const all = await memoryCommand('O que você lembra sobre mim?');
  assert.ok(all.open && texts().every((t) => all.text.includes(t)));
  assert.match((await memoryCommand('o que você lembra sobre minhas alergias a camarões')).text, /camarão/);
  // "essa informação" logo após falar de uma só
  assert.match((await memoryCommand('esqueça essa informação')).text, /Esqueci.*camarão/);
  // sem contexto, pergunta qual
  assert.match((await memoryCommand('esqueça essa informação')).text, /Qual delas/);
  assert.match((await memoryCommand('a segunda')).text, /Esqueci/);
  assert.equal(state.memories.length, 2);
  assert.match((await memoryCommand('esqueça que moro em Recife')).text, /Esqueci/);
  assert.deepEqual(texts(), ['É Camberra.']);
  assert.match((await memoryCommand('esqueça tudo sobre mim')).text, /Confirma/);
  assert.match((await memoryCommand('não')).text, /mantive/);
  await memoryCommand('esqueça tudo sobre mim');
  assert.match((await memoryCommand('sim')).text, /Apaguei|esqueci/i);
  assert.equal(state.memories.length, 0);
  assert.equal((await memoryCommand('lembre-se que minha senha é abc123')).text, NO_SECRETS);
  assert.equal((await memoryCommand('lembre-se disso', past('minha senha é abc123'))).text, NO_SECRETS);
  assert.equal(state.memories.length, 0);
  for (const t of ['que horas são', 'esquece', 'esquece isso', 'lembre-me de pagar a conta amanhã', 'me lembre de ligar', 'você se lembra de Pelé?', 'sim', 'apague a tarefa', 'lembre-se de comprar leite', 'salve isso em uma nota', 'apague as luzes'])
    assert.equal(await memoryCommand(t, past('oi')), null, t);
});

test('a IA só guarda com autorização', async () => {
  Object.assign(state, { memories: [], chats: [] });
  for (const [t, yes] of [['lembre que gosto de azul', true], ['guarde isso', true], ['não esqueça disso', true], ['eu gosto de azul', false], ['o que você lembra de mim?', false], ['você lembra?', false]]) { hearing(t); assert.equal(asked(), yes, t); }
  hearing('eu gosto de azul');
  const r = await runTool('lembrar', { texto: 'Gosta de azul' });
  assert.equal(state.memories.length, 0);
  assert.equal(r.suggest.text, 'Gosta de azul');
  const past = [{ role: 'user', text: 'eu gosto de azul' }, { role: 'jarvis', text: 'Quer que eu guarde isso?', suggest: r.suggest }];
  assert.match((await memoryCommand('sim', past)).text, /Guardado/);
  assert.equal(state.memories.length, 1);
  suggest('Outra coisa');
  assert.equal(await memoryCommand('sim', [{ role: 'user', text: 'a' }, { role: 'jarvis', text: 'Deseja a previsão?' }]), null);
  assert.equal(state.memories.length, 1);
  assert.equal((await runTool('lembrar', { texto: 'senha: abc123' })).error, NO_SECRETS);
});

test('recupera o que tem a ver com o assunto, dentro do limite', () => {
  const few = [{ id: '1', text: 'Um fato' }];
  assert.equal(relevant(few, 'qualquer coisa'), few);
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, text: `Fato comum número ${i} sobre viagens` }));
  many.push({ id: 'x', text: 'Sou alérgico a camarão' }, { id: 'p', text: 'Prefiro respostas curtas', kind: 'preferencia' });
  const got = relevant(many, 'posso comer camarões hoje?');
  assert.ok(got.some((m) => m.id === 'x') && got.some((m) => m.id === 'p'));
  assert.ok(got.reduce((n, m) => n + m.text.length, 0) <= 2400);
});

test('esquecer também limpa as conversas salvas', async () => {
  const chat = { id: 'c1', title: 'Eu moro em Recife', model: 'gratis', updated: 1, api: [], view: [{ role: 'user', text: 'Oi, eu  moro em recife.' }, { role: 'jarvis', text: 'Bela cidade.', did: ['Guardado na memória: Eu moro em Recife'] }] };
  Object.assign(state, { memories: [], chats: [chat] });
  await addMemory('Eu moro em Recife');
  assert.equal(searchChats('recife').length, 1);
  await memoryCommand('esqueça que moro em Recife');
  await scrub();
  assert.doesNotMatch(JSON.stringify(chat), /recife/i);
  assert.ok(chat.stale);
  assert.equal(searchChats('recife').length, 0);
});
