// Aplicativo do jogador: entrada com apelido, lobby e jogo ativo.
import { h, clear, fill, toast, setStatus, firstPaintDone, vibrate, avatar, confirmDialog } from './ui.js';
import { entrar, destacar, animateList, cancelMotion } from './motion.js';
import { icon, mascot } from './icons.js';
import { post, getInfo, connect } from './net.js';
import { createGameSlot } from './games.js';
import { initTheme } from './theme.js';
import { appearanceButton } from './appearance.js';

// 007: tema da página (o theme-boot.js já aplicou o ?theme= da URL) e Aparência antes de Sair.
initTheme();
document.getElementById('leave').before(appearanceButton());

const app = document.getElementById('app');
const topbar = document.getElementById('topbar');
const meName = document.getElementById('me-name');
const PID = 'juntaai.pid';
const NAME = 'juntaai.name';

// Modo app (?app=1): a página foi aberta pela central do app Android.
const APP_FLAG = 'juntaai.app';
const CENTRAL_URL = 'http://localhost/';
const params = new URLSearchParams(location.search);
if (params.get('app') === '1') sessionStorage.setItem(APP_FLAG, '1');
const appMode = sessionStorage.getItem(APP_FLAG) === '1';
const prefillName = (params.get('name') || '').trim().slice(0, 20);
// `theme` (007) e `#motion=reduce` (008) também saem da barra de endereço; nada recarrega (e recarregar
// não religa "Reduzir animações" depois de desligada na sala).
if (params.has('app') || params.has('name') || params.has('theme') || location.hash === '#motion=reduce') history.replaceState(null, '', location.pathname);

let pid = localStorage.getItem(PID);
let me = null;
let lobby = null;
let conn = null;
let gameActive = null;
let isHostDevice = false;

const gameSlotEl = h('div');
const slot = createGameSlot(gameSlotEl, (gameId) => ({
  role: 'player',
  get me() {
    return me;
  },
  send: (type, payload) =>
    post('/api/action', { as: 'player', pid, scope: 'game', type, payload }).then((d) => d.result),
  toast,
  lobby: () => lobby,
  vibrate,
  speak: () => {},
  gameId,
}));

// ---------- entrada ----------

function showJoin(message) {
  if (conn) conn.close();
  conn = null;
  leaveGameUi();
  slot.set(null);
  gameActive = null;
  cancelMotion(app);
  topbar.hidden = true;
  const input = h('input', {
    name: 'name',
    maxlength: 20,
    autocomplete: 'nickname',
    enterkeyhint: 'go',
    placeholder: 'Seu apelido',
    value: prefillName || localStorage.getItem(NAME) || '',
    'aria-label': 'Seu apelido',
    required: true,
  });
  const btn = h('button.primary.block.big', { type: 'submit' }, 'Entrar na sala');
  const form = h(
    'form.stack',
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return input.focus();
        btn.disabled = true;
        try {
          const res = await post('/api/join', { name, pid: pid || undefined });
          pid = res.pid;
          localStorage.setItem(PID, pid);
          localStorage.setItem(NAME, res.name);
          startSession();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      },
    },
    input,
    btn
  );
  fill(app, 
    h(
      'div.hero',
      null,
      mascot('mascot', 'padrao', { halo: true }),
      h('h1.wordmark', null, 'Junta', h('span', null, 'Aí')),
      h('p.muted', null, 'Diga como a galera te chama e entre na sala.'),
      message ? h('p', { role: 'alert', style: { color: 'var(--accent-text)' } }, message) : null,
      form,
      appMode
        ? h('button.block', { type: 'button', style: { marginTop: '12px' }, onclick: () => location.replace(CENTRAL_URL) }, icon('home'), 'Voltar à central')
        : null,
      isHostDevice && !appMode
        ? h('p.small', { style: { marginTop: '24px' } }, 'Este aparelho é o host. ', h('a', { href: '/host' }, 'Abrir painel do host →'))
        : null
    )
  );
  if (!input.value) input.focus();
}

// ---------- sessão ----------

function startSession() {
  topbar.hidden = false;
  fill(app, h('p.empty', null, 'Conectando…'));
  gameActive = undefined;
  if (conn) conn.close();
  conn = connect({ as: 'player', pid, onMessage, onStatus });
}

// ---------- conexão perdida ----------

/** Sem conexão por mais que isso: avisa e oferece sair (o host pode ter fechado o app). */
const LOST_AFTER_MS = 15000;
let lostTimer = null;
const lostBanner = h(
  'div.offline-banner',
  { role: 'alert', hidden: true },
  h('span', null, 'Sem conexão com a sala. Tentando reconectar…'),
  h(
    'div.row',
    { style: { justifyContent: 'center', marginTop: '6px' } },
    h('button.compact', { type: 'button', onclick: () => leaveRoom(false) }, appMode ? [icon('home'), 'Voltar à central'] : 'Sair da sala')
  )
);
document.body.insertBefore(lostBanner, document.getElementById('app'));

function onStatus(state) {
  setStatus(state);
  if (state === 'online') {
    clearTimeout(lostTimer);
    lostTimer = null;
    lostBanner.hidden = true;
  } else if (!lostTimer && lostBanner.hidden) {
    lostTimer = setTimeout(() => {
      lostTimer = null;
      if (conn) lostBanner.hidden = false;
    }, LOST_AFTER_MS);
  }
}

function resetConnectionUi() {
  clearTimeout(lostTimer);
  lostTimer = null;
  lostBanner.hidden = true;
}

/**
 * Leva o jogador de volta à central do app com um aviso (`aviso` = closed | kicked | left).
 * Fora do app (navegador) fica na tela de entrada desta sala com a mensagem.
 */
function exitWithNotice(aviso, message) {
  pid = null;
  localStorage.removeItem(PID);
  resetConnectionUi();
  if (conn) conn.close();
  conn = null;
  if (appMode) {
    location.replace(`${CENTRAL_URL}?aviso=${encodeURIComponent(aviso)}`);
    return;
  }
  showJoin(message);
}

/** Sai da sala (avisa o host se possível) e volta para a central (app) ou para a entrada. */
async function leaveRoom(notify = true) {
  if (notify && pid) {
    try {
      await post('/api/action', { as: 'player', pid, scope: 'lobby', type: 'leave' });
    } catch {
      /* mesmo se falhar, sai localmente */
    }
  }
  if (conn) conn.close();
  conn = null;
  pid = null;
  localStorage.removeItem(PID);
  resetConnectionUi();
  if (appMode) location.replace(`${CENTRAL_URL}?aviso=left`);
  else showJoin();
}

// ---------- lobby (elementos persistentes: o movimento compara com a última pintura) ----------

const lobbyGreeting = h('h2', { style: { justifyContent: 'center' } });
const lobbyWaitText = h('p.muted');
const lobbyCount = h('span.count');
let lobbyChips = h('div.chips');
const lobbyView = h(
  'div.stack',
  null,
  h('section.panel.wait-card', null, mascot('mascot', 'esperando', { halo: true }), lobbyGreeting, lobbyWaitText),
  h('section.panel', null, h('h2', null, icon('users'), 'Na sala ', lobbyCount), lobbyChips)
);
/** Último número de jogadores pintado (`null` = primeira pintura: nada anima). */
let lastCount = null;

/** Nova linha de base do lobby (primeira pintura da sessão ou volta do jogo): nada anima na lista. */
function resetLobbyBaseline() {
  const fresh = h('div.chips');
  lobbyChips.replaceWith(fresh);
  lobbyChips = fresh;
  lastCount = null;
}

function playerChip(p) {
  return h(`span.chip${p.connected ? '' : '.off'}`, { dataset: { key: p.id } }, avatar(p.name), p.id === me.id ? `${p.name} (você)` : p.name);
}

function renderLobby() {
  const players = lobby.players;
  lobbyGreeting.textContent = `Olá, ${me.name}!`;
  lobbyWaitText.textContent = lobby.hostConnected ? 'Aguardando o host escolher um jogo…' : 'Aguardando o host se conectar…';
  lobbyCount.textContent = String(players.length);
  animateList(lobbyChips, (c) => c.dataset.key, () => fill(lobbyChips, players.map(playerChip)), { moment: 'lobby-entra', leaveMoment: 'lobby-sai' });
  // Contador: um `destacar` por mudança do número (nunca na primeira pintura).
  if (lastCount !== null && lastCount !== players.length) destacar(lobbyCount, { moment: 'lobby-contador' });
  lastCount = players.length;
}

/** Fecha o que o jogo deixou animando (movimento e celebração) antes de desmontá-lo. */
function leaveGameUi() {
  cancelMotion(gameSlotEl);
  for (const c of document.querySelectorAll('body > .motion-celebrate')) c.click(); // o toque só fecha
}

function onMessage(msg) {
  switch (msg.type) {
    case 'state': {
      me = msg.you;
      lobby = msg.lobby;
      meName.textContent = me.name;
      // `gameActive === undefined`: primeira pintura da sessão (entrar, recarregar) — nada anima.
      const first = gameActive === undefined;
      if (msg.game) {
        if (gameActive !== msg.game.id) {
          if (gameActive) leaveGameUi();
          gameActive = msg.game.id;
          cancelMotion(app);
          fill(app, gameSlotEl);
          // Ida ao jogo: a mesma entrada para todos os jogos. Só opacidade: um `transform` aqui viraria
          // a referência das barras fixas do jogo (BINGO!), que sairiam do rodapé durante a entrada.
          if (!first) entrar(gameSlotEl, { from: 'fade', moment: 'ida-jogo' });
          vibrate(80);
        }
        slot.set(msg.game);
      } else {
        if (gameActive !== null) {
          const back = !first;
          if (gameActive) leaveGameUi();
          gameActive = null;
          slot.set(null);
          cancelMotion(app);
          resetLobbyBaseline();
          renderLobby();
          fill(app, lobbyView);
          // Volta ao lobby (fim do jogo ou encerrado pelo host): entrada, sem celebração.
          if (back) entrar(lobbyView, { from: 'below', moment: 'volta-lobby' });
        } else renderLobby();
      }
      // Primeiro `state` depois de (re)conectar já pintado: o movimento volta no próximo quadro.
      firstPaintDone('status');
      break;
    }
    case 'event':
      slot.event(msg.gameId, msg.event);
      break;
    case 'toast':
      toast(msg.message, msg.level);
      break;
    case 'unknown':
      pid = null;
      localStorage.removeItem(PID);
      resetConnectionUi();
      showJoin('Você não está mais na sala (ela foi reiniciada ou você ficou muito tempo desconectado). Entre novamente.');
      break;
    case 'kicked':
      vibrate([80, 60, 80]);
      exitWithNotice('kicked', 'Você foi removido da sala pelo host.');
      break;
    case 'closed':
      vibrate([80, 60, 80]);
      exitWithNotice('closed', 'O host encerrou a sala.');
      break;
    default:
      break;
  }
}

const centralBtn = document.getElementById('central');
centralBtn.hidden = !appMode;
centralBtn.addEventListener('click', async () => {
  if (pid && !(await confirmDialog('Sair da sala?', 'Você volta para a central.', { confirmLabel: 'Sair', danger: true }))) return;
  leaveRoom(true);
});

document.getElementById('leave').addEventListener('click', async () => {
  if (!(await confirmDialog('Sair da sala?', '', { confirmLabel: 'Sair', danger: true }))) return;
  leaveRoom(true);
});

// ---------- botão "voltar" ----------

// Uma entrada extra no histórico faz o "voltar" (botão do Android ou do navegador) cair aqui em vez
// de sair da página direto: perguntamos antes e, se confirmar, saímos da sala de verdade.
const BACK_GUARD = { juntaaiGuard: true };
function armBackGuard() {
  if (!history.state || !history.state.juntaaiGuard) history.pushState(BACK_GUARD, '');
}
let backAsk = null; // pergunta "Sair da sala?" aberta pelo voltar
window.addEventListener('popstate', async () => {
  if (!pid) {
    // Fora de uma sala: o "voltar" segue normal (no app, volta para a central).
    if (appMode) location.replace(CENTRAL_URL);
    else history.back();
    return;
  }
  // Rearma já: um segundo "voltar" com a pergunta aberta cai aqui de novo (e cancela) em vez de sair da página.
  armBackGuard();
  if (backAsk) return backAsk.dismiss();
  // Esc, tocar fora e o X também cancelam; um modal aberto por baixo fica como estava.
  backAsk = confirmDialog('Sair da sala?', 'O host deixará de ver você como jogador.', { confirmLabel: 'Sair', danger: true });
  const ok = await backAsk;
  backAsk = null;
  if (ok) leaveRoom(true);
});
armBackGuard();

(async function boot() {
  try {
    const info = await getInfo();
    isHostDevice = Boolean(info.isHost);
  } catch {
    /* segue sem a informação */
  }
  if (pid) startSession();
  else showJoin();
})();
