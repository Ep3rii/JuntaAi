// P7 — o host também joga no mesmo aparelho.
// O painel do host entra na própria sala como mais um jogador (mesmo transporte do painel: rede no
// navegador, em processo no app). O servidor trata esse jogador como qualquer outro: valida as
// jogadas normalmente (no Bingo, confere o BINGO; nos jogos de turnos, ele senta numa mesa).
import { h, fill, toast, vibrate, awaitFirstPaint, firstPaintDone } from './ui.js';
import { cancelMotion } from './motion.js';
import { mascot } from './icons.js';
import { post, connect } from './net.js';
import { createGameSlot } from './games.js';

const PID_STORE = 'juntaai.hostPlayerPid';

/**
 * @param {object} opts
 * @param {HTMLElement} opts.root            onde a tela do jogador é montada
 * @param {(playing: boolean) => void} opts.onChange  avisado quando entra/sai do jogo
 */
export function createHostPlayer({ root, onChange, persist = true }) {
  // No app, a sala vive dentro da página do painel: recarregar cria uma sala nova, então não há o
  // que retomar (persist=false). No navegador (host Node), a sala continua e o jogador volta.
  if (!persist) sessionStorage.removeItem(PID_STORE);
  let pid = sessionStorage.getItem(PID_STORE) || null;
  let retryTimer = null;
  let me = null;
  let lobby = null;
  let conn = null;
  let hasGame = false;
  /** A conexão caiu desde o último `online` (a volta suspende o movimento até pintar). */
  let wasOffline = true;
  const PAINT_KEY = 'host-player';

  const waiting = h('div.panel.host-play-wait', null);
  const slotEl = h('div');
  root.append(waiting, slotEl);

  const slot = createGameSlot(slotEl, (gameId) => ({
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
    // Tela do jogador embutida no painel do host: o painel já faz a narração e os anúncios. A vitória
    // do próprio host comemora por aqui, como em qualquer aparelho de vencedor.
    embedded: true,
  }));

  function renderWaiting() {
    waiting.hidden = hasGame;
    if (hasGame) return;
    fill(
      waiting,
      mascot('mascot', 'esperando', { halo: true }),
      h('p', null, me ? `Você está na sala como ${me.name}.` : 'Entrando na sala…'),
      h('p.muted.small', null, 'Quando o jogo começar, sua tela de jogo aparece aqui.')
    );
  }

  /** Fecha o que o jogo deixou animando (movimento e celebração) antes de desmontá-lo. */
  function leaveGameUi() {
    cancelMotion(slotEl);
    for (const c of document.querySelectorAll('body > .motion-celebrate')) c.click(); // o toque só fecha
  }

  function stop(message) {
    clearTimeout(retryTimer);
    if (conn) conn.close();
    conn = null;
    pid = null;
    me = null;
    if (hasGame) leaveGameUi();
    hasGame = false;
    wasOffline = true;
    firstPaintDone(PAINT_KEY);
    sessionStorage.removeItem(PID_STORE);
    slot.set(null);
    renderWaiting();
    if (message) toast(message, 'info');
    onChange(false);
  }

  function onMessage(msg) {
    switch (msg.type) {
      case 'state': {
        me = msg.you;
        lobby = msg.lobby;
        const had = hasGame;
        hasGame = Boolean(msg.game);
        if (had && !hasGame) leaveGameUi();
        slot.set(msg.game || null);
        renderWaiting();
        // Ida ao jogo e volta ao lobby: esta área fica dentro do conteúdo do painel, que já entra com
        // `ida-jogo`/`volta-lobby` (host.js); animar aqui também somaria dois movimentos.
        // Primeiro `state` depois de (re)conectar já pintado: o movimento volta no próximo quadro.
        firstPaintDone(PAINT_KEY);
        break;
      }
      case 'event':
        slot.event(msg.gameId, msg.event);
        break;
      case 'unknown':
        stop('Você não está mais jogando nesta sala.');
        break;
      case 'kicked':
        stop('Seu jogador foi removido da sala.');
        break;
      case 'closed':
        stop();
        break;
      default:
        break;
    }
  }

  function onStatus(state) {
    // Conexão (re)aberta: sem movimento até pintar o estado completo (não repete o que passou).
    if (state === 'online' && wasOffline) {
      wasOffline = false;
      awaitFirstPaint(PAINT_KEY);
    } else if (state === 'offline') wasOffline = true;
    // Conexão caiu (ex.: aparelho suspenso): tenta de novo enquanto ainda estiver jogando.
    if (state === 'offline' && pid) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (pid) open();
      }, 2000);
    }
  }

  function open() {
    clearTimeout(retryTimer);
    if (conn) conn.close();
    conn = connect({ as: 'player', pid, onMessage, onStatus });
  }

  return {
    get playing() {
      return Boolean(pid);
    },
    get name() {
      return me ? me.name : null;
    },
    /** Entra na sala como jogador com o nome informado. */
    async join(name) {
      const res = await post('/api/join', { name, pid: pid || undefined });
      pid = res.pid;
      sessionStorage.setItem(PID_STORE, pid);
      renderWaiting();
      open();
      onChange(true);
      return res.name;
    },
    /** Sai da sala como jogador (o painel do host continua). */
    async leave() {
      if (pid) {
        try {
          await post('/api/action', { as: 'player', pid, scope: 'lobby', type: 'leave' });
        } catch {
          /* sai localmente mesmo assim */
        }
      }
      stop();
    },
    /** Retoma o jogador depois de recarregar o painel (mesma aba). */
    resume() {
      if (!pid) return false;
      renderWaiting();
      open();
      onChange(true);
      return true;
    },
  };
}
