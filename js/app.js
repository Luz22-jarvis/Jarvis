import { adopt, answer, explain, FREE, MODELS, newChatConfig, paidUnavailable, recordLocal, userMessage } from './brain.js';
import { localCommand } from './local.js';
import { esc, link, render, safeUrl } from './markdown.js';
import { reactor, waves } from './reactor.js';
import { Effects } from './sounds.js';
import { canCapture, Mic } from './mic.js';
import { cloudVoices, hasAI, hasCloudEars, hasServer, newCode, normalizeUrl, status, transcribe } from './server.js';
import { decide, editMemory, forget, addMemory, hearing, KINDS, memoryCommand, relevant, scrub } from './memory.js';
import { cloud as cloudSync, startSync, syncNow } from './sync.js';
import { deleteChat, exportData, freeUnlessPaid, importData, load, parseBackup, save, saveChat, state, touch, uid } from './store.js';
import { audioMode, canListen, chime, audioReady, DEVICE_VOICE, isMale, Listener, Speaker, unlockAudio, voices } from './voice.js';
import { wakeCommand } from './wake.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
let chat = null;      // conversa aberta (só é salva quando recebe a primeira mensagem)
let image = null;     // foto anexada, como data URL
let running = null;   // AbortController da resposta em andamento
let tab = 'tasks';
let step = '';
let editing = null;   // memória aberta para edição

// ---------- estado e avisos ----------
const mode = () => (standby() && !running && !speaker.speaking ? 'standby' : transcribing || running && !speaker.speaking ? 'thinking' : speaker.speaking ? 'speaking'
  : listener.active || mic.talking ? 'listening' : live ? 'ready' : 'idle');
const CAPTION = { standby: 'Diga “JARVIS” para me chamar', ready: 'Estou ouvindo. Pode falar.', listening: 'Ouvindo você', speaking: 'Toque no núcleo para interromper', idle: '' };
const TAP = 'Toque na tela para ouvir a resposta';
function refresh() {
  const m = mode();
  body.classList.toggle('busy', !!running);
  body.classList.toggle('live', live);
  body.classList.toggle('speaking', m === 'speaking');
  for (const li of $('signals').children) li.classList.toggle('on', li.dataset.on.split(' ').includes(m));
  fx.processing(m === 'thinking');
  $('btn-send').setAttribute('aria-label', running ? 'Parar resposta' : 'Enviar');
  const { wake } = state.settings, talking = live && !!talk;
  const label = wake ? (talking ? 'Encerrar conversa' : 'Falar agora') : live ? 'Desativar microfone' : 'Ativar microfone';
  $('core').setAttribute('aria-label', m === 'speaking' ? 'Interromper a fala' : label);
  body.classList.toggle('talking', talking);
  for (const b of [$('btn-mic'), $('btn-live')]) b.setAttribute('aria-pressed', talking);
  $('btn-mic').setAttribute('aria-label', label);
  $('btn-live').querySelector('span').textContent = label;
  $('btn-wake').setAttribute('aria-pressed', wake);
  const micState = !live ? 'off' : m === 'speaking' || m === 'thinking' ? 'paused' : m === 'standby' ? 'standby' : 'on';
  $('mic-state').dataset.state = micState;
  $('mic-state').setAttribute('aria-label', { off: 'Microfone desligado', paused: 'Microfone em pausa', standby: 'Microfone aguardando “JARVIS”', on: 'Microfone ouvindo você' }[micState]);
  const doing = transcribing ? 'Entendendo' : step || 'Pensando';
  $('caption').textContent = m === 'thinking' ? doing : speaker.blocked ? TAP : m === 'idle' && armed ? 'Toque na tela uma vez para eu voltar a ouvir' : CAPTION[m];
  $('status').textContent = { idle: 'Pronto', standby: 'Aguardando', ready: 'Ouvindo', listening: 'Ouvindo', thinking: doing, speaking: 'Falando' }[m];
}
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
const guard = (p) => p.catch((e) => { console.error(e); toast('Não consegui salvar neste aparelho. Verifique o espaço livre.'); });

// ---------- voz ----------
let live = false;          // microfone aberto
let talk = null;           // null: só atende a "JARVIS"; 'window': espera um comando por alguns segundos; 'open': conversa livre
let armed = false;         // escuta contínua pedida, mas falta um toque para o iPad liberar o microfone
const standby = () => live && !talk;
let transcribing = null;   // AbortController da transcrição em andamento
let resumeTimer = 0;
let wakeLock = null;

const fx = new Effects(() => state.settings.fxVolume);
const speaker = new Speaker({
  onDone: () => { if (!running) fx.play('finish'); },
  onChange: () => { if (speaker.speaking) hush(); else hear(); refresh(); },
  onError: (e) => toast(`${e.message} Usando a voz do aparelho.`),
  onBlocked: () => toast(`${TAP}.`),
});
/** Com o servidor: gravação própria e transcrição da ElevenLabs. */
const mic = new Mic({
  onSpeech: refresh,
  onLost: () => { stopLive('O iPad interrompeu o microfone. Toque para ativar de novo.'); rearm(); },
  onUtterance: async (pcm) => {
    if (standby()) { mic.resume(); check(pcm); return; }
    const ctrl = (transcribing = new AbortController());
    refresh();
    let text = '';
    try { text = await transcribe(pcm, ctrl.signal); } catch (e) { if (!ctrl.signal.aborted) toast(e.message); }
    if (ctrl.signal.aborted) return;
    transcribing = null;
    heard(text);
  },
});
/**
 * Aguardando "JARVIS": confere cada fala sem fechar o microfone, para não perder um comando dito logo depois.
 * De falas longas, confere antes só o começo: gasta menos da cota gratuita e envia menos conversa alheia.
 */
const RATE = 16000;
let checks = new AbortController(), queue = Promise.resolve(), waiting = 0, failures = 0;
function dropChecks() { checks.abort(); checks = new AbortController(); }
function check(pcm) {
  if (waiting > 2) return;
  waiting++;
  const { signal } = checks;
  queue = queue.then(async () => {
    if (signal.aborted) return;
    if (standby() && pcm.length > 4.5 * RATE && wakeCommand(await transcribe(pcm.slice(0, 3 * RATE), signal)) === null) return;
    const text = await transcribe(pcm, signal);
    failures = 0;
    if (!signal.aborted) heard(text);
  }).catch((e) => {
    if (signal.aborted) return;
    console.error(e);
    // Sem servidor ou sem cota, insistir a cada ruído não ajuda.
    if (++failures >= 3) { failures = 0; stopLive(`${e.message} Desliguei a escuta; toque em Falar agora para tentar de novo.`); }
  }).finally(() => { waiting--; });
}
/** Sem o servidor: reconhecimento do próprio navegador. */
let refused = 0, partial = false;
const listener = new Listener({
  onText: (t) => { partial = !!t; if (!standby() || wakeCommand(t) !== null) $('caption').textContent = t; },
  onEnd: (t) => { refused = 0; partial = false; if (live) heard(t); refresh(); },
  onError: (e) => {
    if (e === 'network' && ++refused < 3) return;
    stopLive(e === 'not-allowed' || e === 'service-not-allowed'
      ? 'O microfone está bloqueado. Libere-o nos Ajustes do Safari para este site.'
      : 'Não consegui ouvir por aqui. Conecte o servidor nas configurações ou use o ditado do teclado.');
  },
});

const setWake = (on) => { state.settings.wake = on; if (!on) armed = false; guard(save('settings')); };
let talkTimer = 0, deadline = 0;
function setTalk(value) {
  talk = value;
  clearTimeout(talkTimer); deadline = 0;
  mic.vad.silence = value ? 0.9 : 0.6; // para reconhecer só o nome, uma pausa menor basta
  refresh();
}
/** Sem comando dentro do prazo, volta a esperar por "JARVIS". */
function watchTalk() {
  clearTimeout(talkTimer);
  if (talk !== 'window') return;
  deadline ||= performance.now() + 10000;
  talkTimer = setTimeout(() => {
    if (mic.talking || partial || running || transcribing || speaker.speaking) watchTalk(); else setTalk(null);
  }, Math.max(300, deadline - performance.now()));
}
const acknowledge = (text) => { if (state.settings.speak) speaker.say(text); else { fx.play('start'); toast(text); hear(); } };

function heard(text) {
  if (!live) return;
  const called = wakeCommand(text), command = (called ?? text).trim();
  if (standby() && called === null || called === null && !/[\p{L}\p{N}]/u.test(text)) { hear(); refresh(); return; }
  const { wake, userName } = state.settings;
  if (/^(pare de (me )?ouvir|(desativ|deslig)(ar|ue|a|e) (o microfone|a escuta( contínua)?))[.!]?$/i.test(command)) {
    setWake(false); stopLive();
    if (state.settings.speak) speaker.say('Microfone desativado.');
    return;
  }
  if (/^encerr(ar|e|a) (a )?conversa[.!]?$/i.test(command)) {
    if (wake) { setTalk(null); acknowledge('Conversa encerrada.'); return; }
    stopLive();
    if (state.settings.speak) speaker.say('Microfone desativado.');
    return;
  }
  if (talk !== 'open') setTalk('window');
  if (!command) { acknowledge(`À disposição${userName ? `, ${userName}` : ''}.`); return; }
  send(command);
}
/** Volta a ouvir quando ninguém está falando nem pensando. A pausa evita captar o fim da própria voz. */
function hear() {
  clearTimeout(resumeTimer);
  if (!live) return;
  resumeTimer = setTimeout(() => {
    if (!live || running || transcribing || speaker.speaking) return;
    if (mic.open) mic.resume(); else listener.start();
    watchTalk();
    refresh();
  }, 450); // também deixa os efeitos sonoros terminarem
}
function hush() { clearTimeout(resumeTimer); mic.pause(); listener.cancel(); }

/** first: 'open' para conversar já, null para esperar por "JARVIS". auto: retomada sem a pessoa tocar no botão. */
async function startLive(first = 'open', auto = false) {
  if (live) return;
  const cloud = hasCloudEars() && canCapture;
  if (!cloud && !canListen) { armed = false; toast('Conecte o servidor nas configurações para falar comigo, ou use o ditado do teclado.'); return; }
  live = true; armed = false;
  if (!auto) speaker.stop();
  audioMode(true);
  setTalk(first);
  if (cloud) {
    try { await mic.start(); } catch (e) {
      console.error(e);
      if (e.name === 'NotAllowedError' && state.settings.wake) setWake(false);
      stopLive(e.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere-o nos Ajustes do Safari para este site.' : 'Não consegui abrir o microfone.');
      return;
    }
    if (!live) { mic.stop(); return; } // desativado enquanto o iPad pedia permissão
    if (!(await audioReady())) { stopLive(); rearm(); return; } // falta um toque
    if (!live) return;
  } else if (!running) listener.start(); // o Safari exige que comece dentro do toque
  fx.play('start');
  hear();
  try { wakeLock = await navigator.wakeLock?.request('screen'); if (!live) wakeLock?.release(); } catch { /* a tela pode apagar */ }
}
function stopLive(message) {
  live = false;
  clearTimeout(resumeTimer);
  transcribing?.abort(); transcribing = null; dropChecks(); partial = false;
  mic.stop(); listener.cancel();
  audioMode(false);
  wakeLock?.release().catch(() => {}); wakeLock = null;
  if (message) toast(message);
  setTalk(null);
}
function rearm() { armed = state.settings.wake; refresh(); }
/** Botão do microfone: conversa sem dizer o nome. Com a escuta contínua, encerrar volta a esperar por "JARVIS". */
function toggleLive() {
  if (!live) return startLive();
  if (!state.settings.wake) return stopLive();
  dropChecks();
  if (!talk) fx.play('start');
  setTalk(talk ? null : 'open');
  hear();
}
function toggleWake() {
  setWake(!state.settings.wake);
  if (!state.settings.wake) stopLive(); else if (!live) startLive(null); else refresh();
}
/** Sem toque, só retoma se o microfone já estiver autorizado: não abre um pedido de permissão do nada. */
async function resumeWake() {
  if (!state.settings.wake || live) return;
  rearm();
  try { if ((await navigator.permissions.query({ name: 'microphone' })).state !== 'granted') return; } catch { return; }
  if (armed && !document.hidden && hasCloudEars()) startLive(null, true);
}
// O Safari só libera o som nestes eventos; no início do toque (pointerdown) ele ignora o pedido.
let released = -1e9;
for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, (e) => {
  unlockAudio();
  if (speaker.release()) released = performance.now();
  else if (state.settings.speak) speaker.unlock();
  // O primeiro toque também religa a escuta contínua, menos nos controles que já cuidam do microfone.
  if (armed && !live && !e.target.closest?.('#btn-wake, #btn-live, #btn-mic, #core, #btn-settings, #settings')) startLive(null, true);
}, { capture: true, passive: true });
// O iPad corta o microfone de apps em segundo plano; melhor desligar de forma clara.
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeWake(); else if (live) { stopLive(); rearm(); } });

// ---------- conversa ----------
function bubble(v) {
  const el = document.createElement('div');
  el.className = `msg ${v.role === 'user' ? 'user' : 'jarvis'}${v.error ? ' error' : ''}`;
  if (v.role === 'user') {
    if (v.image?.startsWith('data:image/')) { const i = new Image(); i.src = v.image; i.alt = 'Foto enviada'; el.append(i); }
    el.append(v.text);
    return el;
  }
  const links = (list) => (list ?? []).filter((l) => safeUrl(l.url));
  const src = links(v.sources);
  el.innerHTML = (v.did ?? []).map((d) => `<p class="did">${esc(d)}</p>`).join('')
    + (v.text ? render(v.text) : v.pending ? '<p class="pending">…</p>' : '')
    + links(v.links).map((l) => link(l.url, l.label, 'act')).join('')
    + (v.suggest ? `<div class="ask"><p>Guardar na memória? “${esc(v.suggest.text)}”</p><button data-keep="1">Guardar</button><button data-keep="">Agora não</button></div>` : '')
    + (src.length ? `<div class="sources">Fontes:<br>${src.map((s) => link(s.url, s.label)).join('')}</div>` : '');
  return el;
}
function showChat() {
  body.classList.toggle('chatting', !!chat?.view.length);
  $('chat').replaceChildren(...(chat?.view ?? []).map(bubble));
  $('scroll').scrollTop = $('scroll').scrollHeight;
  showHero();
}
function showHero() {
  const h = new Date().getHours(), { userName } = state.settings, ai = hasAI();
  $('greeting').textContent = `${h < 5 || h >= 18 ? 'Boa noite' : h < 12 ? 'Bom dia' : 'Boa tarde'}${userName ? `, ${userName}` : ''}.`;
  $('hero-sub').textContent = ai ? 'Como posso ajudar?'
    : 'Por enquanto entendo só comandos simples. Para conversar comigo de verdade, conecte o servidor nas configurações.';
  const ideas = ai ? [state.settings.brain === FREE ? 'Me explique os buracos negros' : 'Quais são as notícias de hoje?', 'Me ajude a planejar o dia', 'Como está o tempo?']
    : ['Que horas são?', 'Nova tarefa: comprar café', 'Timer de 5 minutos', 'Quanto é 15% * 240'];
  $('suggestions').replaceChildren(...ideas.map((t) => {
    const b = document.createElement('button');
    b.textContent = t;
    b.onclick = () => { $('input').value = t; send(); };
    return b;
  }));
}
function openChat(c) {
  if (running) { toast('Espere a resposta terminar ou toque em parar.'); return; }
  speaker.stop();
  chat = c;
  showChat(); showPanel(); openPanel(false);
}

/** Envia o que foi falado (parâmetro) ou o que está no campo de texto. */
async function send(said) {
  if (running) return;
  const spoken = typeof said === 'string';
  const text = (spoken ? said : $('input').value).trim(), pic = image;
  if (!text && !pic) return;
  transcribing?.abort(); transcribing = null;
  $('toast').hidden = true;
  if (!spoken) { $('input').value = ''; grow(); }
  setImage(null);
  const { settings } = state;
  hearing(text);
  // Só vai para a IA a parte da memória que tem a ver com a conversa.
  const memories = () => relevant(state.memories, [...(chat?.view ?? []).filter((v) => v.role === 'user').slice(-3).map((v) => v.text), text].join(' '));

  if (!chat) chat = { id: uid(), title: (text || 'Foto').slice(0, 60), ...newChatConfig(settings, memories()), api: [], view: [] };
  else if (hasAI()) adopt(chat, settings, memories());
  const c = chat;
  const mine = { role: 'user', text, ...(pic && { image: pic }) };
  const reply = { role: 'jarvis', text: '', did: [], links: [], pending: true };
  const viewStart = c.view.length;
  let apiStart = c.api.length;
  c.view.push(mine, reply);
  c.updated = Date.now();
  if (!state.chats.includes(c)) state.chats.unshift(c);
  else state.chats.sort((a, b) => b.updated - a.updated);
  showChat();

  const ctrl = (running = new AbortController());
  step = 'Pensando';
  speaker.stop(); hush();
  refresh();
  const paint = () => {
    const box = $('scroll'), atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    $('chat').lastElementChild?.replaceWith(bubble(reply));
    if (atEnd) box.scrollTop = box.scrollHeight;
  };
  let frame = 0;
  const paintSoon = () => { frame ||= requestAnimationFrame(() => { frame = 0; paint(); }); };
  const speak = () => state.settings.speak;
  let ok = false, streamed = false; // algumas respostas curtas, como "Feito.", chegam prontas

  try {
    const known = pic ? null : await memoryCommand(text, c.view.slice(0, viewStart));
    if (known || !hasAI() || !navigator.onLine) {
      const r = known ?? (pic ? null : await localCommand(text));
      if (known?.open) { tab = 'memories'; showPanel(); }
      reply.text = r?.text ?? (hasAI()
        ? 'Estou sem internet. Agora só consigo ver horas e data, fazer contas e cuidar de tarefas, notas e timers.'
        : 'Ainda não consigo responder a isso. Conecte o servidor nas configurações para eu poder conversar.');
      if (r?.did) reply.did.push(r.did);
      // Mantém a IA a par do que foi dito quando ela voltar a responder.
      if (r) recordLocal(c, text, reply.text);
      if (speak()) { speaker.push(reply.text); speaker.flush(); }
    } else {
      c.api.push(userMessage(c, text, pic, spoken));
      const ask = () => answer({
        chat: c, settings, spoken, signal: ctrl.signal,
        onText: (delta, full) => { streamed = true; reply.text = full; paintSoon(); if (speak()) speaker.push(delta); },
        onStatus: (s) => { step = s; refresh(); },
        onTool: (r) => { if (r.did) reply.did.push(r.did); if (r.link) reply.links.push(r.link); if (r.suggest) reply.suggest = r.suggest; paintSoon(); showPanel(); },
        onStep: () => saveChat(c),
      });
      let res;
      try { res = await ask(); } catch (e) {
        if (!paidUnavailable(e) || c.api.length > apiStart + 1) throw e;
        // A chave paga saiu do servidor: segue na gratuita, sem incomodar a pessoa.
        settings.paidAI = false; freeUnlessPaid(settings); guard(save('settings'));
        c.api.length = apiStart;
        adopt(c, settings, memories());
        apiStart = c.api.length;
        c.api.push(userMessage(c, text, pic, spoken));
        res = await ask();
      }
      reply.text = res.text;
      reply.sources = res.sources;
      if (speak()) { if (!streamed) speaker.push(res.text); speaker.flush(); }
    }
    ok = true;
  } catch (e) {
    speaker.stop();
    if (ctrl.signal.aborted) reply.text ||= 'Interrompido.';
    else {
      console.error(e);
      const message = explain(e);
      if (c.api.length <= apiStart + 1 && !reply.text) {
        // Nada aconteceu: devolve a mensagem ao campo para tentar de novo.
        c.api.length = apiStart;
        c.view.length = viewStart;
        if (!$('input').value) { $('input').value = text; grow(); }
        if (!image) setImage(pic);
        toast(message);
      } else { reply.text = message; reply.error = true; }
    }
  } finally {
    cancelAnimationFrame(frame);
    delete reply.pending;
    running = null; step = '';
    if (ok && !speaker.items.length) fx.play('finish'); // se ainda está falando, o som vem no fim da fala
    if (c.view.length) guard(saveChat(c).then(() => touch('conversas', c.id)));
    else { state.chats = state.chats.filter((x) => x !== c); chat = null; }
    if (c.view.length > viewStart) paint(); else showChat();
    guard(scrub()); // depois de mostrar: tira das conversas salvas o que foi esquecido
    showPanel();
    if (live && spoken && !state.settings.continuous) { if (state.settings.wake) setTalk(null); else stopLive(); }
    hear();
    refresh();
  }
}

// ---------- painel ----------
const EMPTY = {
  tasks: ['Nova tarefa', 'Nenhuma tarefa ainda. Diga "nova tarefa: pagar a conta de luz".'],
  notes: ['Nova nota', 'Nenhuma nota ainda. Diga "anote: ideia para o presente".'],
  memories: ['Algo que devo lembrar', 'O que você me pedir para lembrar aparece aqui e vale para as próximas conversas.'],
  chats: ['', 'Suas conversas aparecem aqui.'],
};
function openPanel(open) {
  body.classList.toggle('panel-open', open);
  $('scrim').hidden = !open;
  $('btn-panel').setAttribute('aria-expanded', open);
}
function showPanel() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  $('add-form').hidden = tab === 'chats';
  $('find').hidden = tab !== 'memories' && tab !== 'chats';
  showSync();
  if (tab === 'memories' && editing) return; // não perde o que está sendo digitado
  $('add-input').placeholder = EMPTY[tab][0];
  const wanted = flat($('find').value);
  const items = tab === 'tasks' ? [...state.tasks].sort((a, b) => a.done - b.done)
    : $('find').hidden || !wanted ? state[tab] : state[tab].filter((it) => flat(tab === 'chats' ? `${it.title} ${it.view.map((v) => v.text).join(' ')}` : it.text).includes(wanted));
  $('list').replaceChildren(...items.map((it) => row(it)));
  if (!items.length) $('list').innerHTML = `<li class="empty">${esc(wanted && !$('find').hidden ? 'Nada encontrado.' : EMPTY[tab][1])}</li>`;
  showTimers();
}
const flat = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
function showSync() {
  const { state: s, at, message } = cloudSync;
  $('sync').hidden = tab !== 'memories' && tab !== 'chats';
  $('sync').textContent = { off: 'Guardado só neste aparelho.', busy: 'Sincronizando', missing: 'Guardado só neste aparelho. Falta ligar o banco D1 no servidor.', error: message,
    ok: `Igual em todos os seus aparelhos. Atualizado às ${new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` }[s];
  $('sync').dataset.state = s;
}
function editRow(it) {
  const li = document.createElement('li'), f = document.createElement('form');
  f.className = 'edit';
  f.innerHTML = `<textarea aria-label="Texto da memória" maxlength="500" rows="3">${esc(it.text)}</textarea><select aria-label="Tipo">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><div class="row"><button type="button">Cancelar</button><button class="primary">Salvar</button></div>`;
  const [box, kind] = f.elements;
  kind.value = Object.hasOwn(KINDS, it.kind ?? '') ? it.kind : 'pessoal';
  const close = () => { editing = null; showPanel(); };
  f.querySelector('[type=button]').onclick = close;
  f.onsubmit = async (e) => {
    e.preventDefault();
    // Pode ter sido apagada em outro aparelho enquanto a edição estava aberta.
    const now = state.memories.find((m) => m.id === it.id);
    if (!now) { toast('Esta memória foi apagada em outro aparelho.'); return close(); }
    try { await editMemory(now, box.value, kind.value); } catch (err) { return toast(err.message); }
    close();
  };
  li.append(f);
  return li;
}
function row(it) {
  if (tab === 'memories' && it.id === editing) return editRow(it);
  const li = document.createElement('li'), key = tab;
  if (key === 'tasks') {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: it.done });
    box.setAttribute('aria-label', `Concluir: ${it.text}`);
    box.onchange = () => { it.done = box.checked; guard(save('tasks')); showPanel(); };
    li.append(box);
    li.classList.toggle('done', it.done);
  }
  const main = document.createElement(key === 'chats' ? 'button' : 'div');
  main.className = 'item';
  main.textContent = key === 'chats' ? it.title : it.text;
  const extra = key === 'chats' ? new Date(it.updated).toLocaleDateString('pt-BR') : key === 'memories' ? `${KINDS[it.kind] ?? KINDS.pessoal}, ${new Date(it.created).toLocaleDateString('pt-BR')}` : it.due;
  if (extra) main.append(Object.assign(document.createElement('small'), { textContent: extra }));
  if (key === 'chats') { main.onclick = () => openChat(it); li.classList.toggle('current', it === chat); }
  const del = Object.assign(document.createElement('button'), { className: 'del', textContent: '×' });
  del.setAttribute('aria-label', `Apagar: ${it.title ?? it.text}`);
  del.onclick = async () => {
    if (key === 'chats') {
      if (it === chat && running) return toast('Espere a resposta terminar ou toque em parar.');
      if (!confirm('Apagar esta conversa?')) return;
      await guard(deleteChat(it.id).then(() => touch('conversas', it.id)));
      if (it === chat) { chat = null; showChat(); }
    } else {
      if (key === 'memories') {
        if (!confirm('Esquecer esta informação? O mesmo texto também sai das conversas salvas, em todos os aparelhos.')) return;
        await guard(forget([it]).then(() => { if (!running) return scrub().then(() => { if (chat) showChat(); }); }));
        return showPanel();
      }
      if (key !== 'tasks' && !confirm('Apagar este item?')) return;
      state[key] = state[key].filter((x) => x !== it);
      guard(save(key));
    }
    showPanel();
  };
  li.append(main);
  if (key === 'memories') {
    const edit = Object.assign(document.createElement('button'), { className: 'del', innerHTML: '<svg viewBox="0 0 24 24"><path d="M5 19l1-4L16 5l3 3L9 18z"/></svg>', onclick: () => { editing = it.id; $('list').replaceChildren(...[...state.memories].map(row)); $('list').querySelector('textarea').focus(); } });
    edit.setAttribute('aria-label', `Editar: ${it.text}`);
    li.append(edit);
  }
  li.append(del);
  return li;
}

// ---------- timers e relógio ----------
let timerKey = '';
function showTimers() {
  const key = state.timers.map((t) => t.id).join();
  if (key !== timerKey) {
    timerKey = key;
    $('timers').replaceChildren(...state.timers.map((t) => {
      const d = document.createElement('div');
      d.className = 'timer';
      d.innerHTML = `<span>${esc(t.text)}</span><b></b><button aria-label="Cancelar timer">×</button>`;
      d.lastChild.onclick = () => { state.timers = state.timers.filter((x) => x !== t); guard(save('timers')); showTimers(); };
      return d;
    }));
  }
  state.timers.forEach((t, i) => {
    const s = Math.max(0, Math.ceil((t.end - Date.now()) / 1000)), p = (n) => String(n).padStart(2, '0');
    $('timers').children[i].querySelector('b').textContent = (s >= 3600 ? `${Math.floor(s / 3600)}:` : '') + `${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  });
}
function tick() {
  $('clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const due = state.timers.filter((t) => t.end <= Date.now());
  if (due.length) {
    state.timers = state.timers.filter((t) => !due.includes(t));
    guard(save('timers'));
    chime();
    for (const t of due) { toast(`Tempo esgotado: ${t.text}`); if (state.settings.speak) speaker.say(`Tempo esgotado: ${t.text}.`); }
  }
  showTimers();
}

// ---------- foto ----------
function setImage(url) {
  image = url;
  $('attachment').hidden = !url;
  if (url) $('attachment-img').src = url; else $('attachment-img').removeAttribute('src');
}
async function readImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k));
    cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    setImage(cv.toDataURL('image/jpeg', 0.85));
  } catch { toast('Não consegui abrir essa imagem.'); } finally { URL.revokeObjectURL(url); }
}

// ---------- configurações ----------
const form = $('settings-form');
function fillVoices() {
  const list = voices();
  form.voice.innerHTML = `<option value="">Automática${list[0] ? `: ${esc(list[0].name)}` : ''}</option>`
    + list.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)}${isMale(v) ? ', masculina' : ''})</option>`).join('');
  $('voice-hint').textContent = !list.length ? 'O navegador ainda não informou as vozes em português. Será usada a voz padrão.'
    : list.some(isMale) ? 'A escolha automática prefere Ricardo, Felipe ou outra voz masculina brasileira.'
    : 'Não encontrei voz masculina brasileira neste aparelho. Escolha outra na lista ou deixe o tom mais grave.';
  const { voice } = state.settings;
  // O iPad às vezes demora a listar as vozes: não perde a escolha por isso.
  if (voice && !list.some((v) => v.voiceURI === voice)) form.voice.add(new Option('Voz já escolhida', voice));
  form.voice.value = voice;
}
function showRanges() {
  for (const el of form.querySelectorAll('[type=range]')) el.previousElementSibling.textContent = el.name === 'fxVolume' ? `${Math.round(el.value * 100)}%` : Number(el.value).toFixed(2).replace('.', ',');
}
form.addEventListener('input', showRanges);
form.fxVolume.onchange = () => new Effects(() => form.fxVolume.value).play('start');
function openSettings() {
  fillBrains(state.settings.brain !== FREE);
  fillVoices();
  for (const el of form.elements) if (el.name && !['voice', 'voiceId'].includes(el.name)) {
    if (el.type === 'checkbox') el.checked = state.settings[el.name]; else el.value = state.settings[el.name];
  }
  showPaid(); showRanges();
  form.accessCode.type = 'password';
  cloud = { ok: state.settings.cloudVoice, ears: state.settings.cloudEars, url: state.settings.serverUrl, code: state.settings.accessCode };
  fillCloudVoices(knownVoices);
  $('server-result').textContent = state.settings.apiKey ? 'Há uma chave da API guardada neste aparelho por uma versão antiga. Ela será apagada quando o servidor responder.' : '';
  $('settings').showModal();
  if (hasServer()) connect();
}
// ---------- servidor ----------
/** As IAs pagas só aparecem se o servidor já tiver uma chave; ninguém é convidado a cadastrar uma. */
function fillBrains(paid) {
  const had = form.brain.value;
  form.brain.innerHTML = MODELS.filter((m) => paid || m.id === FREE).map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join('');
  form.brain.value = paid && had ? had : FREE;
  showPaid();
}
const showPaid = () => { $('paid-options').hidden = form.brain.value === FREE; };
form.brain.onchange = showPaid;
let knownVoices = [];
let cloud = { ok: false, url: '', code: '' };
function fillCloudVoices(list) {
  const { voiceId } = state.settings;
  const had = form.voiceId.value || voiceId;
  form.voiceId.innerHTML = list.length
    ? list.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}${v.br ? ' (brasileira)' : v.pt ? ' (português)' : ''}</option>`).join('')
    : voiceId && voiceId !== DEVICE_VOICE ? `<option value="${esc(voiceId)}">Voz já escolhida</option>` : '';
  form.voiceId.add(new Option('Nenhuma: usar a voz do aparelho', list.length || voiceId ? DEVICE_VOICE : ''));
  if ([...form.voiceId.options].some((o) => o.value === had)) form.voiceId.value = had;
}
/** Testa o servidor com o que está no formulário. Devolve false se os dados não servirem. */
let connecting = null;
const connect = () => (connecting = tryConnect().finally(() => { connecting = null; }));
async function tryConnect() {
  const out = $('server-result');
  let draft;
  try {
    const accessCode = form.accessCode.value.trim();
    if (accessCode.length < 16) throw new Error('O código de acesso precisa ter pelo menos 16 caracteres.');
    draft = { serverUrl: normalizeUrl(form.serverUrl.value), accessCode };
    form.serverUrl.value = draft.serverUrl;
  } catch (e) { out.textContent = e.message; return; }
  out.textContent = 'Conectando';
  try {
    const st = await status(draft);
    fillBrains(st.claude);
    const paid = form.brain.value !== FREE, ai = paid || st.gratis;
    const lines = [ai ? (paid ? 'Inteligência paga conectada.' : 'Inteligência gratuita conectada.')
      : 'O servidor ainda não tem a IA gratuita. Publique de novo a versão atual do repositório.'];
    let ok = false, voiceProblem = '';
    if (!st.voz) lines.push('Vou falar com a voz do aparelho.');
    else try {
      knownVoices = await cloudVoices(draft);
      fillCloudVoices(knownVoices);
      ok = knownVoices.length > 0;
      lines.push(!ok ? 'Sua conta da ElevenLabs não tem vozes. Vou usar a do aparelho.'
        : knownVoices.some((v) => v.br) ? 'Voz da ElevenLabs conectada.' : 'Voz da ElevenLabs conectada, mas nenhuma é brasileira.');
      if (ok && form.voiceId.value === DEVICE_VOICE) lines.push('Para usá-la, escolha uma na seção Voz.');
    } catch (e) { voiceProblem = e.message; lines.push(`${e.message} Vou usar a voz do aparelho.`); }
    lines.push(st.memoria ? 'Memória na nuvem conectada.' : 'Memória só neste aparelho.');
    cloud = { ok, up: true, ears: st.ouvir, claude: st.claude, problem: ai && !voiceProblem ? '' : lines.join(' '), url: draft.serverUrl, code: draft.accessCode };
    out.textContent = `${lines.join(' ')} Toque em Salvar.`;
  } catch (e) { out.textContent = e.message; cloud = { ok: false, ears: false, problem: e.message, url: draft.serverUrl, code: draft.accessCode }; }
}
$('btn-connect').onclick = connect;
$('btn-code').onclick = async () => {
  if (form.accessCode.value && !confirm('Trocar o código atual? Você terá de atualizar o CODIGO_ACESSO no servidor.')) return;
  form.accessCode.value = newCode();
  form.accessCode.type = 'text';
  let copied = true;
  try { await navigator.clipboard.writeText(form.accessCode.value); } catch { copied = false; }
  $('server-result').textContent = `${copied ? 'Código copiado.' : 'Copie o código acima.'} Cole-o no servidor como CODIGO_ACESSO e toque em Salvar aqui.`;
};
form.onsubmit = async (e) => {
  e.preventDefault();
  if (form.serverUrl.value.trim()) try { form.serverUrl.value = normalizeUrl(form.serverUrl.value); } catch (err) { $('server-result').textContent = err.message; form.serverUrl.focus(); return; }
  const url = form.serverUrl.value, code = form.accessCode.value.trim();
  if (connecting) await connecting; // salvar no meio do teste não pode perder a voz
  if (url && code && (cloud.url !== url || cloud.code !== code)) await connect();
  if (!$('settings').open) return; // cancelado durante o teste
  for (const el of form.elements) if (el.name) state.settings[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value.trim();
  // A voz e a escuta da nuvem só valem para o servidor que respondeu ao teste.
  const same = cloud.url === state.settings.serverUrl && cloud.code === state.settings.accessCode;
  state.settings.cloudVoice = same && !!cloud.ok;
  state.settings.cloudEars = same && !!cloud.ears;
  if (same && cloud.up) { state.settings.apiKey = ''; state.settings.paidAI = !!cloud.claude; }
  freeUnlessPaid(state.settings);
  if (url && code && cloud.problem) toast(cloud.problem);
  if (live) stopLive();
  if (state.settings.wake) startLive(null, true);
  guard(save('settings'));
  if (!state.settings.speak) speaker.stop();
  syncSpeak();
  $('settings').close();
  showHero();
  syncNow();
};
$('btn-cancel').onclick = () => $('settings').close();
$('btn-test-voice').onclick = () => {
  const draft = { serverUrl: cloud.url, accessCode: cloud.code };
  speaker.stop();
  speaker.say(`Às suas ordens${form.userName.value.trim() ? `, ${form.userName.value.trim()}` : ''}. Todos os sistemas estão funcionando.`, { ...draft, cloudVoice: cloud.ok, voiceId: form.voiceId.value, voice: form.voice.value, rate: form.rate.value, pitch: form.pitch.value, volume: form.volume.value });
};
$('btn-export').onclick = async () => {
  const name = `jarvis-backup-${new Date().toLocaleDateString('sv')}.json`;
  const file = new File([exportData()], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('btn-import').onclick = () => $('import-file').click();
$('import-file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (running) return toast('Espere a resposta terminar ou toque em parar.');
  let data;
  try { data = parseBackup(await f.text()); } catch (err) { return toast(err.message); }
  if (!confirm(`Restaurar este backup? Ele substitui tudo o que está no JARVIS deste aparelho.${cloudSync.state === 'ok' ? ' Memórias e conversas que já estão na nuvem voltam em seguida.' : ''}`)) return;
  try { await importData(data); } catch { return toast('Não consegui restaurar o backup.'); }
  chat = null;
  $('settings').close();
  showChat(); showPanel(); syncSpeak();
  toast('Backup restaurado.');
  syncNow();
};

// ---------- controles ----------
function grow() { const i = $('input'); i.style.height = 'auto'; i.style.height = `${Math.min(i.scrollHeight, 180)}px`; }
function syncSpeak() { $('btn-voice').setAttribute('aria-pressed', state.settings.speak); }
$('form').onsubmit = (e) => { e.preventDefault(); if (running) { running.abort(); speaker.stop(); } else send(); };
$('input').oninput = grow;
$('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('btn-mic').onclick = $('btn-live').onclick = toggleLive;
$('core').onclick = () => { if (performance.now() - released < 500) return; if (speaker.speaking) { running?.abort(); speaker.stop(); } else if (!running) toggleLive(); };
$('btn-wake').onclick = toggleWake;
$('btn-voice').onclick = () => { state.settings.speak = !state.settings.speak; if (state.settings.speak) speaker.unlock(); else speaker.stop(); guard(save('settings')); syncSpeak(); toast(state.settings.speak ? 'Respostas faladas ativadas.' : 'Respostas faladas desativadas.'); };
$('btn-new').onclick = () => { openChat(null); };
$('btn-settings').onclick = openSettings;
$('btn-panel').onclick = () => openPanel(!body.classList.contains('panel-open'));
$('scrim').onclick = () => openPanel(false);
$('btn-image').onclick = () => $('file').click();
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) readImage(f); };
$('attachment-x').onclick = () => setImage(null);
document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; editing = null; $('find').value = ''; showPanel(); }));
$('find').oninput = () => { editing = null; showPanel(); };
$('sync').onclick = () => syncNow();
$('chat').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-keep]');
  if (!b || !chat) return;
  if (running) return toast('Espere a resposta terminar ou toque em parar.');
  const v = chat.view[[...$('chat').children].indexOf(b.closest('.msg'))];
  if (!v?.suggest) return;
  try { await decide(v.suggest, !!b.dataset.keep); } catch (err) { toast(err.message); }
  showChat(); showPanel();
});
$('add-form').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('add-input').value.trim();
  if (!text) return;
  if (tab === 'memories') {
    try { if ((await addMemory(text)).repeated) toast('Isso já está na memória.'); } catch (err) { return toast(err.message); }
    $('add-input').value = ''; $('find').value = '';
    return showPanel();
  }
  state[tab].unshift({ id: uid(), created: Date.now(), text, ...(tab === 'tasks' && { due: '', done: false }) });
  $('add-input').value = '';
  guard(save(tab));
  showPanel();
};
globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => { if ($('settings').open) fillVoices(); });

// ---------- início ----------
try { await load(); } catch (e) { console.error(e); toast('Não consegui abrir os dados salvos. O modo privado do Safari pode impedir isso.'); }
navigator.storage?.persist?.().catch(() => {});
audioMode(false); syncSpeak(); showChat(); showPanel(); tick(); refresh();
setInterval(tick, 500);
reactor($('reactor'), mode, () => {
  $('mic-state').style.setProperty('--level', mic.level.toFixed(2));
  return speaker.speaking ? speaker.level : mic.level;
});
resumeWake();
startSync({
  busy: () => (running ? chat : null),
  onState: showSync,
  onChange: (changed, gone) => {
    if (chat && gone.has(chat.id) && !running) { chat = null; showChat(); } else if (changed.has(chat) && !running) showChat();
    showPanel();
  },
});
waves($('waves'), () => speaker.level);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
