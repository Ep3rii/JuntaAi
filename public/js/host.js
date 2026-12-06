// Painel do host: convite (QR), jogadores, catálogo e jogo ativo.
import { icon, mascot, gameArt } from './icons.js';
import { h, clear, fill, add, toast, setStatus, firstPaintDone, modal, speak, keepAwake, vibrate, voiceEnabled, setVoiceEnabled, avatar, confirmDialog } from './ui.js';
import { entrar, destacar, animateList, cancelMotion } from './motion.js';
import { post, getInfo, connect, setTransport } from './net.js';
import { createGameSlot } from './games.js';
import { qrSvg } from '../core/api.js';
import { isNative, getAppPlugin, listen, defaultRoomName, savedName } from './platform.js';
import { createHostPlayer } from './host-player.js';
import { pickerField } from './picker.js';
import { startNativeHost, stopNativeHost } from './native-host.js';
import { initTheme } from './theme.js';
import { appearanceButton } from './appearance.js';

// 007: tema da página e botão Aparência na barra, antes da voz.
initTheme();
{
  const voice = document.getElementById('voice');
  if (voice) voice.before(appearanceButton());
}

const app = document.getElementById('app');
const KEY_STORE = 'juntaai.hostKey';
const URL_STORE = 'juntaai.joinUrl';
const IP_STORE = 'juntaai.manualIp';

const params = new URLSearchParams(location.search);
let key = params.get('key') || sessionStorage.getItem(KEY_STORE) || '';

/** ?game=<id>: abre a configuração desse jogo assim que o painel carregar (uma vez). */
const wantedGame = params.get('game');
let autoSetupPending = Boolean(wantedGame);

/** ?room=<nome>: nome da sala escolhido na central (app Android). */
const wantedRoomName = (params.get('room') || '').trim();

if (params.has('key') || params.has('game')) {
  // Tira a chave da barra de endereço e o ?game= (recarregar não reabre a configuração do jogo).
  // Os demais parâmetros (ex.: ?room=) continuam.
  const rest = new URLSearchParams(params);
  rest.delete('key');
  rest.delete('game');
  const qs = rest.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
}

/** No app Android o próprio aparelho é o servidor da sala. */
const NATIVE = isNative();
let nativeHost = null;

let info = null;
let lobby = null;
let gameActive = null; // id do jogo ativo
let conn = null;
/** Algum `state` já foi pintado nesta página (linha de base da ida ao jogo / volta ao lobby). */
let painted = false;

// Elementos persistentes (para não perder foco/rolagem a cada atualização).
const lobbyView = h('div.grid-2');
const invitePanel = h('section.panel.invite');
const playersPanel = h('section.panel');
const catalogPanel = h('section.panel');
const playBtnLobby = h('button.block', { type: 'button', onclick: () => togglePlay() });
const playPanel = h(
  'section.panel',
  null,
  h('h2', null, icon('games'), 'Você também joga?'),
  h('p.muted.small', { style: { marginTop: 0 } }, 'Entre na sala como jogador neste mesmo aparelho. O painel do host continua aqui.'),
  playBtnLobby
);
lobbyView.append(invitePanel, h('div.stack', null, playPanel, playersPanel, catalogPanel));

const gameTitle = h('h1');
const playerCount = h('button.chip', { type: 'button', onclick: () => openPlayersModal(), title: 'Ver e remover jogadores' });
const playBtnGame = h('button', { type: 'button', onclick: () => togglePlay() });
// Abas ligadas às áreas (aria-controls ↔ aria-labelledby). Rótulos em `.btn-label` para a faixa
// de paisagem baixa poder mostrar só o ícone (o nome acessível vem do aria-label).
const tabPanel = h(
  'button.tab',
  { type: 'button', role: 'tab', id: 'host-tab-panel', 'aria-controls': 'game-slot', 'aria-label': 'Painel', onclick: () => setTab('panel') },
  icon('panel'),
  h('span.btn-label', null, 'Painel')
);
const tabPlay = h(
  'button.tab',
  { type: 'button', role: 'tab', id: 'host-tab-play', 'aria-controls': 'host-play', 'aria-label': 'Minha jogada', onclick: () => setTab('play') },
  icon('games'),
  h('span.btn-label', null, 'Minha jogada')
);
const tabs = h('div.host-tabs', { role: 'tablist', 'aria-label': 'Painel ou sua jogada', hidden: true }, tabPanel, tabPlay);
const hostPane = h('div.host-pane', { id: 'game-slot', role: 'tabpanel', 'aria-labelledby': 'host-tab-panel' });
const playPane = h('div.host-play-pane', { id: 'host-play', role: 'tabpanel', 'aria-labelledby': 'host-tab-play' });
const split = h('div.host-split', { dataset: { tab: 'panel' } }, hostPane, playPane);
const gameView = h(
  'div.host-game',
  null,
  // Cabeçalho fixo da visão de jogo: barra do jogo + abas (uma linha só na faixa LS).
  h(
    'div.host-game-head',
    null,
    h(
      'div.gamebar',
      null,
      gameTitle,
      playerCount,
      playBtnGame,
      h('button', { type: 'button', onclick: openInviteModal, 'aria-label': 'Convidar', title: 'Convidar' }, icon('qr'), h('span.btn-label', null, 'Convidar')),
      h(
        'button.danger',
        { type: 'button', onclick: endGame, 'aria-label': 'Encerrar jogo', title: 'Encerrar jogo' },
        icon('flag'),
        h('span.btn-label', null, 'Encerrar jogo')
      )
    ),
    tabs
  ),
  split
);
const slot = createGameSlot(hostPane, (gameId) => ({
  role: 'host',
  me: null,
  send: (type, payload) => action('game', type, payload).then((d) => d.result),
  toast,
  lobby: () => lobby,
  vibrate,
  speak,
  gameId,
}));

// ---------- P7: o host também joga ----------

const hostPlayer = createHostPlayer({ root: playPane, onChange: syncPlay, persist: !NATIVE });

/** Posição de rolagem de cada área (na visão de jogo cada área rola sozinha; esconder zera). */
const paneScroll = { panel: 0, play: 0 };
const paneOf = (tab) => (tab === 'play' ? playPane : hostPane);

function setTab(tab) {
  const prev = split.dataset.tab;
  if (prev && prev !== tab) paneScroll[prev] = paneOf(prev).scrollTop;
  split.dataset.tab = tab;
  tabPanel.setAttribute('aria-selected', String(tab === 'panel'));
  tabPlay.setAttribute('aria-selected', String(tab === 'play'));
  tabPanel.tabIndex = tab === 'panel' ? 0 : -1;
  tabPlay.tabIndex = tab === 'play' ? 0 : -1;
  if (prev !== tab) paneOf(tab).scrollTop = paneScroll[tab];
}

// Setas trocam de aba (padrão de abas do WAI-ARIA).
tabs.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
  e.preventDefault();
  const next = e.key === 'Home' ? 'panel' : e.key === 'End' ? 'play' : split.dataset.tab === 'panel' ? 'play' : 'panel';
  setTab(next);
  (next === 'panel' ? tabPanel : tabPlay).focus();
});

/**
 * Única troca de conteúdo de #app: liga `in-game` no <body> só para a visão de jogo (página com a
 * altura da tela e as áreas rolando sozinhas) e desliga para lobby, sala encerrada, chave, erro e
 * "Criando a sala…" (rolagem normal da página).
 */
function showContent(node, { game = false, moment = null } = {}) {
  // 008: o que animava no conteúdo anterior termina no estado final antes da troca.
  cancelMotion(app);
  document.body.classList.toggle('in-game', game);
  fill(app, node);
  // Ida ao jogo e volta ao lobby: mesma entrada para todos os jogos (`ida-jogo` | `volta-lobby`). O jogo
  // entra só por opacidade: um `transform` tiraria do lugar as barras fixas dele (como no jogador).
  if (moment) entrar(node, { from: moment === 'ida-jogo' ? 'fade' : 'below', moment });
}

function syncPlay(playing) {
  split.classList.toggle('playing', playing);
  tabs.hidden = !playing;
  if (!playing) setTab('panel');
  fill(playBtnLobby, icon(playing ? 'check' : 'games'), playing ? 'Jogando — sair do jogo' : 'Jogar também');
  fill(playBtnGame, icon(playing ? 'check' : 'games'), h('span.btn-label', null, playing ? 'Jogando' : 'Jogar também'));
  playBtnGame.title = playing ? 'Você está jogando neste aparelho. Toque para parar.' : 'Jogar também neste aparelho';
  playBtnGame.setAttribute('aria-label', playing ? 'Jogando — parar de jogar' : 'Jogar também');
  playBtnLobby.classList.toggle('primary', !playing);
}

async function togglePlay() {
  if (hostPlayer.playing) {
    if (!(await confirmDialog('Parar de jogar?', 'Você sai da sala como jogador; o painel do host continua.', { confirmLabel: 'Parar de jogar' }))) return;
    hostPlayer.leave();
    return;
  }
  const input = h('input', {
    maxlength: 20,
    autocomplete: 'nickname',
    placeholder: 'Seu apelido',
    value: savedName() || '',
    'aria-label': 'Seu apelido',
    required: true,
  });
  const submit = h('button.primary.block.big', { type: 'submit' }, 'Entrar no jogo');
  const form = h(
    'form.stack',
    null,
    h('p.muted', { style: { margin: 0 } }, 'Você vai aparecer na lista de jogadores e jogar como todos.'),
    h('label.field', null, h('span', null, 'Seu apelido'), input),
    submit
  );
  const close = modal([icon('games'), 'Jogar também'], form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return input.focus();
    submit.disabled = true;
    try {
      const finalName = await hostPlayer.join(name);
      close();
      if (gameActive) setTab('play');
      toast(`Você está jogando como ${finalName}.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
      submit.disabled = false;
    }
  });
  setTimeout(() => input.focus(), 50);
}

syncPlay(false);

// ---------- ações ----------

function action(scope, type, payload) {
  return post('/api/action', { as: 'host', key: key || undefined, scope, type, payload });
}

async function endGame() {
  if (!(await confirmDialog('Encerrar o jogo?', 'O jogo atual termina e todos voltam ao lobby.', { confirmLabel: 'Encerrar jogo', danger: true }))) return;
  try {
    await action('lobby', 'endGame');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function kick(player) {
  if (!(await confirmDialog(`Remover ${player.name}?`, `${player.name} sai da sala.`, { confirmLabel: 'Remover', danger: true }))) return;
  try {
    await action('lobby', 'kick', { playerId: player.id });
    toast(`${player.name} foi removido.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- convite ----------

function portSuffix() {
  if (nativeHost) return nativeHost.port === 80 ? '' : `:${nativeHost.port}`;
  return location.port && location.port !== '80' ? `:${location.port}` : '';
}

/** QR gerado aqui mesmo (no app, /api/qr.svg cairia no servidor de assets do próprio app). */
function qrDataUrl(text) {
  try {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(text))}`;
  } catch {
    return null;
  }
}

function currentJoinUrl() {
  const manual = localStorage.getItem(IP_STORE);
  if (manual) return `http://${manual}${portSuffix()}/`;
  const saved = localStorage.getItem(URL_STORE);
  if (saved && info.urls.includes(saved)) return saved;
  return info.joinUrl;
}

function hostLink(url) {
  return url ? `${url}host?key=${encodeURIComponent(info.hostKey || key)}` : null;
}

/** Lembra se "Outros endereços e opções" estava aberto entre redesenhos do convite. */
let inviteMoreOpen = false;

function inviteContent() {
  const url = currentJoinUrl();
  const box = h('div');
  if (url) {
    const qr = qrDataUrl(url);
    add(
      box,
      h(
        'div.invite-card',
        null,
        qr ? h('img.qr', { src: qr, alt: `QR code para ${url}` }) : null,
        h('p.small', { style: { margin: '0 0 6px', fontWeight: 700 } }, 'Aponte a câmera para entrar pelo navegador'),
        h('div.join-url', null, url.replace(/\/$/, ''))
      ),
      h('p.muted.small', null, 'Todos na mesma Wi‑Fi (ou no hotspot deste aparelho). Quem tem o app vê a sala sozinha na lista.')
    );
  } else {
    box.append(
      h('p', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, icon('warning'), 'Não foi possível detectar o endereço deste aparelho na rede.'),
      h(
        'p.muted.small',
        null,
        NATIVE
          ? 'Ligue o Wi‑Fi ou o roteador (hotspot) deste celular. Se preferir, informe o IP manualmente abaixo.'
          : 'Informe o IP manualmente abaixo (veja em Configurações › Wi‑Fi › detalhes da rede).'
      )
    );
  }

  const ipInput = h('input', {
    inputmode: 'decimal',
    placeholder: 'ex.: 192.168.0.10',
    value: localStorage.getItem(IP_STORE) || '',
    'aria-label': 'IP deste aparelho',
  });
  const details = h(
    'details.more',
    {
      // Trocar o endereço redesenha o convite: mantém a seção aberta para quem acabou de usá-la.
      open: !url || inviteMoreOpen,
      ontoggle: (e) => {
        inviteMoreOpen = e.currentTarget.open;
      },
    },
    h('summary', null, 'Outros endereços e opções'),
    info.urls.length > 1
      ? pickerField(
          'Endereço anunciado',
          h(
            'select',
            {
              onchange: (e) => {
                const wrap = e.target.closest('.invite') || invitePanel;
                localStorage.setItem(URL_STORE, e.target.value);
                localStorage.removeItem(IP_STORE);
                refreshInvite();
                // O convite é redesenhado: devolve o foco ao seletor novo (contrato do picker).
                const t = wrap.querySelector('.picker-trigger');
                if (t) t.focus({ preventScroll: true });
              },
            },
            info.urls.map((u) => h('option', { value: u, selected: u === url }, u))
          )
        )
      : null,
    h(
      'form',
      {
        style: { marginTop: '10px' },
        onsubmit: (e) => {
          e.preventDefault();
          const v = ipInput.value.trim();
          if (v && !/^[\w.-]+$/.test(v)) return toast('IP inválido.', 'error');
          if (v) localStorage.setItem(IP_STORE, v);
          else localStorage.removeItem(IP_STORE);
          refreshInvite();
        },
      },
      h('label.field', null, h('span', null, 'IP manual (deixe vazio para automático)')),
      h('div.row', null, h('div.grow', null, ipInput), h('button', { type: 'submit' }, 'Usar'))
    ),
    h(
      'p.muted.small',
      null,
      'Controlar o painel de outro aparelho: chave de host ',
      h('strong', null, info.hostKey || key),
      url ? [' — abra ', h('code', null, hostLink(url))] : null
    )
  );
  box.append(details);
  return box;
}

let inviteModalWrap = null;

function refreshInvite() {
  fill(invitePanel, h('h2', null, icon('invite'), 'Convide a galera'), inviteContent());
  if (inviteModalWrap) fill(inviteModalWrap, inviteContent());
}

function openInviteModal() {
  inviteModalWrap = h('div.invite', null, inviteContent());
  modal([icon('invite'), 'Convide a galera'], inviteModalWrap, {
    onClose: () => {
      inviteModalWrap = null;
    },
  });
}

// ---------- jogadores e catálogo ----------

/** Item da lista de jogadores (`li[data-key=<id>]`, chave das entradas e saídas animadas). */
function playerItem(p) {
  return h(
    'li',
    { dataset: { key: p.id } },
    avatar(p.name),
    h('span.name', null, p.name, p.connected ? null : h('span.muted.small', null, ' · desconectado')),
    h('span', { class: `dot${p.connected ? ' on' : ''}`, title: p.connected ? 'Conectado' : 'Desconectado' }),
    h(
      'button.kick-btn',
      { type: 'button', title: `Remover ${p.name} da sala`, 'aria-label': `Remover ${p.name} da sala`, onclick: () => kick(p) },
      icon('ban'),
      'Remover'
    )
  );
}

function emptyPlayers() {
  return h('div.empty.wait-card', null, mascot('mascot', 'esperando', { halo: true }), h('p', { style: { margin: 0 } }, 'Ninguém entrou ainda. Mostre o QR code!'));
}

/** Lista de jogadores com o botão de remover (janela "Jogadores" durante o jogo). */
function playersList(players) {
  if (!players.length) return emptyPlayers();
  return h('ul.players', null, players.map(playerItem));
}

let playersModalBody = null;

function openPlayersModal() {
  playersModalBody = h('div', null, playersList(lobby ? lobby.players : []));
  modal([icon('users'), 'Jogadores na sala'], playersModalBody, {
    onClose: () => {
      playersModalBody = null;
    },
  });
}

// Lista do lobby: elementos persistentes (animateList compara com a última pintura do mesmo `ul`).
const playersCount = h('span.count');
const playersEmpty = emptyPlayers();
let playersUl = h('ul.players');
fill(playersPanel, h('h2', null, icon('users'), 'Jogadores ', playersCount), playersUl);
/** Último número de jogadores pintado (`null` = primeira pintura: nada anima). */
let lastPlayerCount = null;

/** Volta ao lobby: a lista recomeça a linha de base (o lobby inteiro já entra com `volta-lobby`). */
function resetPlayersBaseline() {
  const fresh = h('ul.players');
  playersUl.replaceWith(fresh);
  playersUl = fresh;
}

function renderPlayers() {
  const players = lobby.players;
  const n = players.length;
  fill(playerCount, icon('users'), `${players.filter((p) => p.connected).length}/${n}`);
  playerCount.setAttribute('aria-label', `Jogadores: ${n}. Toque para ver ou remover.`);
  playersCount.textContent = String(n);
  const rebuild = () => {
    // Sem jogadores: a espera com o mascote (fora do DOM quando há jogadores, para o laço não existir).
    // Aqui dentro, e não antes: o último a sair é medido com a lista ainda visível (lobby-sai).
    if (n === 0 && !playersEmpty.isConnected) playersUl.before(playersEmpty);
    else if (n > 0) playersEmpty.remove();
    playersUl.hidden = n === 0;
    fill(playersUl, players.map(playerItem));
  };
  animateList(playersUl, (li) => li.dataset.key, rebuild, { moment: 'lobby-entra', leaveMoment: 'lobby-sai' });
  // Contador: um `destacar` por mudança do número (nunca na primeira pintura).
  if (lastPlayerCount !== null && lastPlayerCount !== n) {
    for (const el of [playersCount, playerCount]) if (el.isConnected) destacar(el, { moment: 'lobby-contador' });
  }
  lastPlayerCount = n;
  if (playersModalBody) fill(playersModalBody, playersList(players));
}

function renderCatalog() {
  fill(catalogPanel, 
    h('h2', null, icon('games'), 'Escolha um jogo'),
    h(
      'div.catalog',
      null,
      lobby.games.map((g) =>
        h(
          'button.game-card',
          { type: 'button', onclick: () => openGameSetup(g) },
          gameArt(g),
          h('span.title', null, g.name),
          h('span.desc', null, g.description)
        )
      ),
      h(
        'div.game-card.soon.btn',
        { 'aria-disabled': 'true' },
        h('span.game-art.soon-art', { 'aria-hidden': 'true' }, icon('sparkles')),
        h('span.title', null, 'Mais jogos em breve'),
        h('span.desc', null, 'Novos jogos chegam à central como plugins.')
      )
    )
  );
}

/** Seletor da marca (picker.js) com rótulo e, se as opções tiverem `description`, a explicação da escolhida logo abaixo. */
export function selectField(label, select, choices) {
  return pickerField(label, select, choices);
}

function optionField(spec) {
  if (spec.type === 'boolean') {
    return h('label.check', null, h('input', { type: 'checkbox', name: spec.key, checked: Boolean(spec.default) }), spec.label);
  }
  if (spec.type === 'select') {
    const select = h(
      'select',
      { name: spec.key },
      spec.choices.map((c) => h('option', { value: c.value, selected: c.value === spec.default }, c.label))
    );
    return selectField(spec.label, select, spec.choices);
  }
  return h(
    'label.field',
    null,
    h('span', null, spec.label),
    h('input', { type: 'number', name: spec.key, value: spec.default, min: spec.min, max: spec.max, inputmode: 'numeric' })
  );
}

function openGameSetup(game) {
  const connected = lobby.players.length;
  const form = h('form.stack', null, game.options.map(optionField));
  const warn =
    connected < game.minPlayers ? h('p.muted.small', null, `Este jogo precisa de pelo menos ${game.minPlayers} jogador(es).`) : null;
  const start = h('button.primary.block.big', { type: 'submit' }, `Iniciar ${game.name}`);
  add(form, warn, start);
  const close = modal(game.name, form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const options = {};
    for (const spec of game.options) {
      const el = form.elements[spec.key];
      if (spec.type === 'boolean') options[spec.key] = el.checked;
      else if (spec.type === 'number') options[spec.key] = Number(el.value);
      else options[spec.key] = el.value;
    }
    start.disabled = true;
    try {
      await action('lobby', 'startGame', { gameId: game.id, options });
      close();
    } catch (err) {
      toast(err.message, 'error');
      start.disabled = false;
    }
  });
}

// ---------- mensagens do servidor ----------

function onMessage(msg) {
  if (msg.type === 'state') {
    lobby = msg.lobby;
    renderPlayers();
    if (msg.game) {
      if (gameActive !== msg.game.id) {
        // Primeira pintura (abrir/recarregar o painel com jogo em andamento): sem movimento.
        const animate = painted;
        gameActive = msg.game.id;
        gameTitle.textContent = msg.game.name;
        showContent(gameView, { game: true, moment: animate ? 'ida-jogo' : null });
      }
      slot.set(msg.game);
    } else {
      if (gameActive !== null || !app.contains(lobbyView)) {
        const back = gameActive !== null && painted;
        gameActive = null;
        slot.set(null);
        if (back) {
          // Lista nova (sem reanimar quem entrou durante o jogo), já pintada com o estado atual.
          resetPlayersBaseline();
          renderPlayers();
        }
        renderCatalog();
        showContent(lobbyView, { moment: back ? 'volta-lobby' : null });
      }
      if (autoSetupPending) {
        autoSetupPending = false;
        const g = lobby.games.find((x) => x.id === wantedGame);
        if (g) openGameSetup(g);
      }
    }
    if (msg.game) autoSetupPending = false;
    painted = true;
    // Primeiro `state` depois de (re)conectar já pintado: o movimento volta no próximo quadro.
    firstPaintDone('status');
  } else if (msg.type === 'event') {
    slot.event(msg.gameId, msg.event);
  } else if (msg.type === 'toast') {
    toast(msg.message, msg.level);
  } else if (msg.type === 'closed') {
    // Servidor encerrou a sala (ex.: host Node.js parado).
    slot.set(null);
    gameActive = null;
    showContent(
      h(
        'div.hero',
        null,
        mascot('mascot', 'padrao', { halo: true }),
        h('h1', null, 'Sala encerrada'),
        h('p.muted', null, 'O servidor da sala foi fechado. Os jogadores foram avisados.'),
        h('button.primary.block', { type: 'button', onclick: () => location.replace('/') }, 'Voltar')
      )
    );
  }
}

// ---------- autenticação do host ----------

function showKeyForm(error) {
  const input = h('input', { autocomplete: 'off', autocapitalize: 'characters', placeholder: 'Chave exibida no console do host', 'aria-label': 'Chave de host' });
  showContent(
    h(
      'div.hero',
      null,
      mascot('mascot', 'padrao', { halo: true }),
      h('h1', null, 'Painel do host'),
      h('p.muted', null, 'Este aparelho não é o host. Para controlar a sala daqui, informe a chave de host mostrada no aparelho que está rodando o servidor.'),
      error ? h('p', { style: { color: 'var(--danger-text)' } }, error) : null,
      h(
        'form.stack',
        {
          onsubmit: (e) => {
            e.preventDefault();
            key = input.value.trim().toUpperCase();
            boot();
          },
        },
        input,
        h('button.primary.block', { type: 'submit' }, 'Entrar como host'),
        h('a.btn.block', { href: '/', style: { width: '100%' } }, 'Entrar como jogador')
      )
    )
  );
  input.focus();
}

async function boot() {
  try {
    info = await getInfo(key);
  } catch {
    showContent(h('p.empty', null, 'Não foi possível falar com o servidor. Tentando de novo…'));
    setTimeout(boot, 2500);
    return;
  }
  if (!info.isHost) {
    sessionStorage.removeItem(KEY_STORE);
    showKeyForm(key ? 'Chave inválida.' : null);
    return;
  }
  if (key) sessionStorage.setItem(KEY_STORE, key);
  refreshInvite();
  keepAwake();
  hostPlayer.resume();
  if (conn) conn.close();
  let wasOffline = false;
  conn = connect({
    as: 'host',
    key,
    onMessage,
    onStatus: (s) => {
      setStatus(s);
      // Servidor pode ter reiniciado: nova chave e, talvez, novos endereços.
      if (s === 'online' && wasOffline) {
        getInfo(key)
          .then((i) => {
            if (i.isHost) {
              info = i;
              refreshInvite();
            }
          })
          .catch(() => {});
      }
      wasOffline = s === 'offline';
    },
    onClosed: async () => {
      try {
        const i = await getInfo(key);
        if (!i.isHost) {
          conn.close();
          sessionStorage.removeItem(KEY_STORE);
          showKeyForm('Chave inválida ou servidor reiniciado. Informe a chave atual.');
        }
      } catch {
        /* servidor fora do ar: continua tentando */
      }
    },
  });
}

// ---------- app Android: sala neste aparelho ----------

let closing = false;
let closeAsk = null; // pergunta "Fechar a sala?" aberta

async function closeRoom(ask = true) {
  if (closing) return;
  if (ask) {
    if (closeAsk) return closeAsk.dismiss(); // voltar de novo com a pergunta aberta: cancela
    closeAsk = confirmDialog('Fechar a sala?', 'Os jogadores serão desconectados.', { confirmLabel: 'Fechar sala', danger: true });
    const ok = await closeAsk;
    closeAsk = null;
    if (!ok || closing) return;
  }
  closing = true;
  if (conn) conn.close();
  conn = null;
  try {
    await stopNativeHost();
  } catch {
    /* ignorado */
  }
  location.replace('/'); // não deixa o painel (que cria a sala) no histórico
}

function setupNativeChrome() {
  const statusEl = document.getElementById('status');
  const btn = h('button.danger.compact', { type: 'button', id: 'close-room', onclick: () => closeRoom() }, 'Fechar sala');
  statusEl.parentNode.insertBefore(btn, statusEl);

  // Botão voltar do Android: fecha um diálogo aberto ou pergunta se deve fechar a sala.
  const backHandle = listen(getAppPlugin(), 'backButton', () => {
    // Fantasmas de janelas fechando (.motion-ghost, 008) não contam como diálogo aberto.
    const overlay = document.querySelector('.modal-overlay:not(.motion-ghost)');
    if (overlay) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return;
    }
    closeRoom();
  });
  window.addEventListener('pagehide', () => {
    backHandle.then((hd) => hd.remove());
    if (!closing) {
      closing = true;
      stopNativeHost().catch(() => {});
    }
  });
}

async function bootNative() {
  showContent(h('p.empty', null, 'Criando a sala…'));
  try {
    nativeHost = await startNativeHost({
      roomName: wantedRoomName || defaultRoomName(),
      // "Fechar sala" na notificação do Android: fecha como o botão do painel, sem perguntar.
      onCloseRequested: () => closeRoom(false),
      onAddressesChange: () => {
        if (!info) return;
        getInfo()
          .then((i) => {
            info = i;
            refreshInvite();
          })
          .catch(() => {});
      },
    });
    // O host vê o nome com que a sala aparece para os jogadores ("Sala de Ana").
    const sub = document.querySelector('.topbar .sub');
    if (sub) {
      sub.textContent = nativeHost.api.hub.roomName;
      sub.title = nativeHost.api.hub.roomName;
    }
  } catch (err) {
    showContent(
      h(
        'div.hero',
        null,
        mascot('mascot', 'padrao', { halo: true }),
        h('h1', null, 'Não foi possível criar a sala'),
        h('p.muted', null, err && err.message ? err.message : 'Erro desconhecido.'),
        h(
          'div.stack',
          null,
          h('button.primary.block', { type: 'button', onclick: () => bootNative() }, 'Tentar de novo'),
          h('button.block', { type: 'button', onclick: () => location.replace('/') }, 'Voltar à central')
        )
      )
    );
    return;
  }
  setTransport(nativeHost.transport);
  boot();
  if (nativeHost.needsLocalNetwork) {
    toast('Permita o acesso à rede local (Dispositivos próximos) nas configurações do app para outros celulares encontrarem a sala.', 'error', 8000);
  }
}

// ---------- voz ----------

const voiceBtn = document.getElementById('voice');
function syncVoice() {
  const on = voiceEnabled();
  fill(voiceBtn, icon(on ? 'volume' : 'mute'));
  voiceBtn.setAttribute('aria-pressed', String(on));
  voiceBtn.title = on ? 'Narração ligada' : 'Narração desligada';
  voiceBtn.hidden = !('speechSynthesis' in window);
}
voiceBtn.addEventListener('click', () => {
  setVoiceEnabled(!voiceEnabled());
  syncVoice();
  if (voiceEnabled()) speak('Narração ligada');
});
syncVoice();

if (NATIVE) {
  setupNativeChrome();
  bootNative();
} else {
  boot();
}
