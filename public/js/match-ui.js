// Interface comum de mesas dos jogos de turnos (feature 003, research.md Decisão 7).
// Desenha lista de mesas, "de quem é a vez", placar, fila, espectar/trocar de mesa, revanche,
// reivindicar vitória, desistir, "Como jogar" (view.howTo), convite contra o computador (playCpu),
// "pensando…" e os controles do host (modo, rodada, dupla, demonstração). O cliente de cada
// jogo desenha só o tabuleiro. Visão: specs/003-jogos-classicos/contracts/match-protocol.md.
//
//   import { createMatchUI } from '/js/match-ui.js';
//   export function mount(root, api) {
//     return createMatchUI(root, api, { createBoard, texts: { draw: 'Deu velha!' } });
//   }
//
// `createBoard()` devolve `{ el, update(table, opts), destroy?() }`. Em `update`, `opts` traz
// `{ mySeat, canMove, play(move), manyTables }`: `play` envia a jogada e devolve uma Promise que
// rejeita em caso de erro (o aviso já foi mostrado); o tabuleiro pode marcar a jogada antes
// (otimista) e desfazer na rejeição. `update` é chamado de novo a cada visão nova. `manyTables`
// (painel do host com 2 ou mais mesas): o tabuleiro não anima; só o cartão da mesa se destaca.
//
// Movimento (008, specs/008-animacoes/contracts/motion-ui.md › Partidas por turnos): início da
// partida, "Sua vez", resultado, revanche e destaque do cartão no painel do host, sempre pela
// diferença em relação à última pintura de cada cartão (linha de base por cartão; a primeira
// pintura da página não anima, FR-008).
import { h, fill, toast as localToast, vibrate as localVibrate, confirmDialog, avatar, modal } from './ui.js';
import { icon, mascot, preloadMascot } from './icons.js';
import { pickerField, getPicker } from './picker.js';
import { entrar, sair, destacar, comemorar, cancelMotion } from './motion.js';

/** Motivos de fim com vitória "normal" para a celebração (FR-027: abandono e ausência não pulam). */
const QUIET_WIN = new Set(['abandono', 'claimed']);
const NO_WIN = new Set(['draw', 'aborted']);

export const MODE_CHOICES = [
  { value: 'tables', label: 'Mesas simultâneas', description: 'O sorteio forma as duplas e todas as mesas jogam ao mesmo tempo.' },
  { value: 'host', label: 'Escolha do host', description: 'Você escolhe os dois jogadores; os outros assistem.' },
  { value: 'queue', label: 'Quem ganha fica', description: 'Uma mesa só: o vencedor fica e o próximo da fila entra.' },
];

/** Níveis do computador (data-model.md › Assento.cpuLevel), com a descrição do seletor. */
export const CPU_CHOICES = [
  { value: 'facil', label: 'Fácil', description: 'Bom para aprender: joga sem muita estratégia.' },
  { value: 'medio', label: 'Médio', description: 'Um desafio equilibrado: evita os erros mais óbvios.' },
  { value: 'dificil', label: 'Difícil', description: 'Joga o melhor que sabe. Boa sorte!' },
];

const MODE_LABEL = Object.fromEntries(MODE_CHOICES.map((m) => [m.value, m.label]));
const CPU_LEVEL = { facil: 'fácil', medio: 'médio', dificil: 'difícil' };

const levelSelect = (name, value) =>
  h('select', { name }, CPU_CHOICES.map((c) => h('option', { value: c.value, selected: c.value === value }, c.label)));

const inProgress = (t) => Boolean(t && t.board && !t.outcome);

/** Nome exibido de um assento (jogador ou computador). */
export function seatName(seat) {
  if (!seat) return '—';
  if (seat.cpuLevel) return `Computador (${CPU_LEVEL[seat.cpuLevel] || seat.cpuLevel})`;
  return seat.name || '—';
}

/**
 * Rótulos amigáveis das mesas: "Mesa 1", "Mesa 2"… (demonstração à parte). Devolve
 * `labels(view) → Map(id → rótulo)`; o número de cada mesa fica fixo durante a rodada (mesas que
 * saem ou entram não renumeram as outras) e recomeça quando `view.round` muda.
 */
export function createTableLabeler() {
  const numbers = new Map();
  let round;
  let next = 1;
  return function labels(view) {
    if (view.round !== round) {
      round = view.round;
      numbers.clear();
      next = 1;
    }
    const map = new Map();
    for (const t of view.tables) {
      if (t.kind === 'demo') {
        map.set(t.id, 'Demonstração');
        continue;
      }
      // O número vem do host (igual em todos os aparelhos); o contador local é só reserva.
      if (Number.isInteger(t.no)) {
        map.set(t.id, `Mesa ${t.no}`);
        continue;
      }
      if (!numbers.has(t.id)) numbers.set(t.id, next++);
      map.set(t.id, `Mesa ${numbers.get(t.id)}`);
    }
    return map;
  };
}

/**
 * Mesa terminada (fora da mesa atual do jogador) em que outro jogador pediu revanche a `myId`:
 * continua visível mesmo depois que o jogador começou outra partida (ex.: contra o computador).
 */
export function pendingRematchTable(view, myId) {
  if (!view || !myId || view.mode === 'queue') return null;
  const current = view.me ? view.me.table : null;
  return (
    view.tables.find(
      (t) =>
        t.id !== current &&
        t.kind !== 'demo' &&
        t.outcome &&
        t.outcome.reason !== 'aborted' &&
        t.seats.some((s) => s.playerId === myId) &&
        !t.rematch.includes(myId) &&
        t.rematch.some((id) => id !== myId)
    ) || null
  );
}

/**
 * Texto do resultado de uma mesa, do ponto de vista de quem olha (`mySeat` ou null). `texts` do jogo
 * (opcionais): `draw` troca o texto do empate; `win` acrescenta o motivo à vitória normal
 * (`reason: 'win'`), ex.: "Você venceu! Quatro em linha.".
 */
export function outcomeText(table, mySeat, texts = {}) {
  const o = table.outcome;
  if (!o) return '';
  const seats = table.seats;
  const winner = o.winner === null || o.winner === undefined ? null : seats[o.winner];
  const losers = seats.filter((s) => !winner || s.index !== winner.index);
  const loserName = losers.map(seatName).join(' e ');
  const iWon = mySeat !== null && mySeat !== undefined && winner && winner.index === mySeat;
  const iLost = mySeat !== null && mySeat !== undefined && winner && winner.index !== mySeat;
  const winText = winner ? (iWon ? 'Você venceu!' : iLost ? `${seatName(winner)} venceu.` : `${seatName(winner)} venceu (${winner.label}).`) : '';
  switch (o.reason) {
    case 'draw':
      return texts.draw || 'Empate!';
    case 'resign':
      return iLost ? `Você desistiu. ${winText}` : `${loserName} desistiu. ${winText}`;
    case 'abandono':
      return `${loserName} saiu da partida. ${winText}`;
    case 'claimed':
      return iWon ? 'Você venceu: o adversário não voltou a tempo.' : `${winText} O adversário ficou ausente por mais de 5 minutos.`;
    case 'aborted':
      return 'Partida encerrada sem resultado.';
    default: {
      const text = iLost ? 'Você perdeu.' : winText || 'Partida encerrada.';
      return winner && o.reason === 'win' && texts.win ? `${text} ${texts.win}` : text;
    }
  }
}

/** O assento `mySeat` venceu a mesa? (mascote "comemorando", em qualquer jogo de turnos). */
export function isWinner(table, mySeat) {
  const o = table.outcome;
  return mySeat !== null && mySeat !== undefined && Boolean(o) && o.reason !== 'aborted' && o.winner === mySeat;
}

/** A área de foco mostra ao menos um cartão de mesa (com tabuleiro)? Define a classe `has-board`. */
export function hasBoard(focusEl) {
  return Boolean(focusEl && focusEl.querySelector('.match-table'));
}

/** Texto de "de quem é a vez". */
export function turnText(table, mySeat) {
  if (!table.board) return 'A partida vai começar…';
  if (table.outcome) return '';
  if (table.turn === null || table.turn === undefined) return '';
  const seat = table.seats[table.turn];
  if (mySeat !== null && mySeat !== undefined && table.turn === mySeat) return `Sua vez (${seat.label})`;
  if (seat && seat.cpuLevel) return `${seatName(seat)} pensando…`;
  return `Vez de ${seatName(seat)} (${seat ? seat.label : ''})`;
}

/**
 * Monta a interface de mesas em `root` e devolve o objeto do contrato de cliente
 * (`update`, `onEvent`, `unmount`).
 */
export function createMatchUI(root, api, { createBoard, texts = {} } = {}) {
  if (typeof createBoard !== 'function') throw new Error('createMatchUI: createBoard é obrigatório.');
  const isHost = api.role === 'host';
  const embedded = Boolean(api.embedded);
  preloadMascot('comemorando');
  const toast = (msg, level) => (api.toast ? api.toast(msg, level) : localToast(msg, level));
  const vibrate = (p) => (api.vibrate ? api.vibrate(p) : localVibrate(p));

  let view = null;
  let disposed = false;
  /** A página já pintou uma visão? Antes disso nada anima (FR-008). */
  let painted = false;
  /** Fase e partida (`matchKey`) de cada mesa na visão anterior, com ou sem cartão na tela. */
  let seen = new Map();
  /** Cartões de mesa já montados, por chave (preservam o tabuleiro e o foco entre visões). */
  const cards = new Map();

  async function send(type, payload) {
    try {
      return await api.send(type, payload || {});
    } catch (err) {
      toast(err && err.message ? err.message : 'Não foi possível concluir a ação.', 'error');
      throw err;
    }
  }
  const sendQuiet = (type, payload) => send(type, payload).catch(() => {});

  // ---------------- confirmações ligadas ao estado ----------------

  /** Confirmação aberta: `{ dialog, holds }` (`holds()` diz se a ação ainda faz sentido). */
  let pendingConfirm = null;

  /**
   * Abre `confirmDialog` com uma pré-condição: se uma visão nova a desfizer (ex.: o adversário
   * desistiu antes), o diálogo fecha sozinho; e, ao confirmar, ela é conferida de novo na visão
   * mais recente antes de enviar. Resolve true só se confirmou e a pré-condição ainda vale.
   */
  async function ask(title, body, opts, holds) {
    dismissConfirm();
    const dialog = confirmDialog(title, body, opts);
    const entry = { dialog, holds };
    pendingConfirm = entry;
    const ok = await dialog;
    if (pendingConfirm === entry) pendingConfirm = null;
    return Boolean(ok && !disposed && view && holds());
  }

  function dismissConfirm() {
    if (!pendingConfirm) return;
    const { dialog } = pendingConfirm;
    pendingConfirm = null;
    dialog.dismiss();
  }

  /** Fecha a confirmação aberta se a visão nova desfez a pré-condição. */
  function recheckConfirm() {
    if (pendingConfirm && !pendingConfirm.holds()) dismissConfirm();
  }

  const findTable = (id) => (view ? view.tables.find((t) => t.id === id) || null : null);
  /** Assento do jogador local numa mesa (pelo id; na falta dele, pela visão `me`). */
  function mySeatAt(table) {
    if (!table) return null;
    const myId = api.me ? api.me.id : null;
    if (myId) {
      const s = table.seats.find((x) => x.playerId === myId);
      return s ? s.index : null;
    }
    return view && view.me && view.me.table === table.id ? view.me.seat : null;
  }

  // ---------------- estrutura ----------------

  const statusText = h('div.match-status-text', { 'aria-live': 'polite' });
  const howToBtn = h(
    'button.compact.ghost.match-howto',
    { type: 'button', hidden: true, onclick: openHowTo, 'aria-haspopup': 'dialog' },
    icon('notes'),
    'Como jogar'
  );
  const statusEl = h('div.match-status', null, statusText, howToBtn);
  const noticeEl = h('div.match-notice', { hidden: true, role: 'status' });
  const cpuEl = isHost ? null : h('section.panel.match-cpu', { hidden: true });
  const controlsEl = isHost ? h('section.panel.match-controls') : null;
  const focusEl = h('div.match-focus');
  const tablesEl = h('section.panel.match-tables', { hidden: true });
  const queueEl = h('section.panel.match-queue', { hidden: true });
  const scoreEl = h('section.panel.match-score', { hidden: true });

  const wrap = h(
    `div.match-ui${isHost ? '.is-host' : '.is-player'}${embedded ? '.is-embedded' : ''}`,
    null,
    statusEl,
    noticeEl,
    cpuEl,
    controlsEl,
    focusEl,
    tablesEl,
    h('div.match-side', null, queueEl, scoreEl)
  );
  root.append(wrap);

  // ---------------- controles do host (montados uma vez: o seletor não fecha a cada visão) ----------------

  let modeSel = null;
  let pairA = null;
  let pairB = null;
  let pairBox = null;
  let startBtn = null;
  let endBtn = null;
  let nextBtn = null;
  let controlsHint = null;
  let modeBusy = false;
  let demoA = null;
  let demoB = null;
  let demoStartBtn = null;
  let demoStopBtn = null;
  let demoSummary = null;
  let demoFields = null;
  let demoBox = null;
  let lastDemoId = null;

  if (isHost) {
    modeSel = h('select', { name: 'mode' }, MODE_CHOICES.map((m) => h('option', { value: m.value }, m.label)));
    const modeField = pickerField('Modo de partida', modeSel, MODE_CHOICES);
    modeSel.addEventListener('change', onModeChange);

    pairA = h('select', { name: 'pairA' });
    pairB = h('select', { name: 'pairB' });
    pairBox = h(
      'div.match-pair',
      { hidden: true },
      h('p.small.muted', null, 'Escolha quem joga esta partida; os outros assistem.'),
      h('div.match-pair-fields', null, pickerField('Jogador 1', pairA), pickerField('Jogador 2', pairB))
    );

    startBtn = h('button.primary.big', { type: 'button', onclick: onStart }, icon('play'), 'Começar rodada');
    endBtn = h('button.danger', { type: 'button', onclick: onEndRound }, icon('flag'), 'Encerrar rodada');
    nextBtn = h('button', { type: 'button', onclick: onNextInQueue }, icon('users'), 'Chamar o próximo da fila');
    controlsHint = h('p.small.muted.match-hint');

    // Demonstração computador × computador (FR-010d): só na tela do host, não conta no placar.
    demoA = levelSelect('demoA', 'medio');
    demoB = levelSelect('demoB', 'dificil');
    demoStartBtn = h('button', { type: 'button', onclick: onDemoStart }, icon('sparkles'), 'Iniciar demonstração');
    demoStopBtn = h('button.ghost', { type: 'button', onclick: onDemoStop }, icon('close'), 'Fechar demonstração');
    demoSummary = h('p.small.match-demo-summary', { hidden: true });
    demoFields = h(
      'div.match-demo-fields',
      null,
      pickerField('Primeiro a jogar', demoA, CPU_CHOICES),
      pickerField('Segundo a jogar', demoB, CPU_CHOICES)
    );
    demoBox = h(
      'details.match-demo',
      null,
      h('summary', null, icon('sparkles'), 'Demonstração: computador × computador'),
      h('p.small.muted', null, 'Escolha o nível de cada lado. A partida aparece só aqui na sua tela e não conta no placar.'),
      demoFields,
      demoSummary,
      h('div.row.match-actions', null, demoStartBtn, demoStopBtn)
    );

    controlsEl.append(
      h('h2', null, icon('grid'), 'Partidas'),
      modeField,
      pairBox,
      h('div.row.match-actions', null, startBtn, endBtn, nextBtn),
      controlsHint,
      demoBox
    );
  }

  // ---------------- convite "Jogar contra o computador" (jogador; montado uma vez) ----------------

  let cpuLevelSel = null;
  let cpuBtn = null;
  let cpuText = null;
  let cpuBusy = false;

  if (cpuEl) {
    cpuLevelSel = levelSelect('cpuLevel', 'facil');
    cpuBtn = h('button.primary', { type: 'button', onclick: onPlayCpu }, icon('sparkles'), 'Jogar contra o computador');
    cpuText = h('p.small.muted.match-cpu-text');
    cpuEl.append(
      h('h2', null, icon('sparkles'), 'Contra o computador'),
      cpuText,
      h('div.match-cpu-fields', null, pickerField('Nível', cpuLevelSel, CPU_CHOICES), cpuBtn)
    );
  }

  async function onPlayCpu() {
    if (!view || cpuBusy) return;
    cpuBusy = true;
    cpuBtn.disabled = true;
    try {
      await send('playCpu', { level: cpuLevelSel.value });
    } catch {
      /* aviso já mostrado */
    } finally {
      cpuBusy = false;
      cpuBtn.disabled = false;
    }
  }

  function demoTable() {
    return view ? view.tables.find((t) => t.kind === 'demo') || null : null;
  }

  async function onDemoStart() {
    if (!view) return;
    demoStartBtn.disabled = true;
    try {
      // Uma demonstração por vez: a anterior (já terminada) sai antes da nova.
      if (demoTable()) await send('stopDemo');
      await send('demo', { levels: [demoA.value, demoB.value] });
    } catch {
      /* aviso já mostrado */
    } finally {
      demoStartBtn.disabled = false;
      if (view) renderDemo();
    }
  }

  function onDemoStop() {
    sendQuiet('stopDemo');
  }

  /** Painel da demonstração: níveis de cada lado e iniciar/fechar. */
  function renderDemo() {
    const demo = demoTable();
    const running = inProgress(demo);
    demoFields.hidden = running;
    demoStartBtn.hidden = running;
    fill(demoStartBtn, icon('sparkles'), demo ? 'Nova demonstração' : 'Iniciar demonstração');
    demoStopBtn.hidden = !demo;
    demoSummary.hidden = !demo;
    if (demo) {
      const sides = demo.seats.map((s) => `${s.label}: ${seatName(s)}`).join(' × ');
      demoSummary.textContent = running ? `Em andamento — ${sides}` : `${sides}. ${outcomeText(demo, null, texts)}`;
    }
    // Demonstração nova: abre o painel (o host vê os níveis de cada lado); depois, o host decide.
    if (demo && demo.id !== lastDemoId) demoBox.open = true;
    lastDemoId = demo ? demo.id : null;
  }

  async function onModeChange() {
    if (!view || modeBusy) return;
    const mode = modeSel.value;
    if (mode === view.mode) return;
    if (view.mode === 'queue' && view.phase === 'playing') {
      const ok = await ask(
        'Trocar o modo agora?',
        'A partida em andamento termina sem resultado.',
        { confirmLabel: 'Trocar modo', danger: true },
        () => view.mode === 'queue' && view.phase === 'playing'
      );
      if (!ok) {
        if (view) modeSel.value = view.mode;
        return;
      }
    }
    modeBusy = true;
    try {
      await send('setMode', { mode });
    } catch {
      if (view) modeSel.value = view.mode;
    } finally {
      modeBusy = false;
    }
  }

  async function onStart() {
    if (!view) return;
    const payload = {};
    if (view.mode === 'host') {
      if (!pairA.value || !pairB.value || pairA.value === pairB.value) {
        toast('Escolha dois jogadores diferentes para a partida.', 'error');
        return;
      }
      payload.pair = [pairA.value, pairB.value];
    }
    startBtn.disabled = true;
    try {
      await send('startRound', payload);
    } catch {
      /* aviso já mostrado */
    } finally {
      startBtn.disabled = false;
      if (view) renderControls();
    }
  }

  async function onEndRound() {
    const ok = await ask(
      'Encerrar a rodada?',
      'As partidas em andamento terminam sem vencedor e não contam no placar.',
      { confirmLabel: 'Encerrar rodada', danger: true },
      () => view.phase === 'playing'
    );
    if (ok) sendQuiet('endRound');
  }

  /** Mesa em andamento do "quem ganha fica" (ou null). */
  function queueTableNow() {
    return view && view.mode === 'queue' ? view.tables.find((t) => t.kind === 'pvp' && inProgress(t)) || null : null;
  }
  /** Identidade da partida: a mesa e quem está sentado (o vencedor fica e o próximo entra). */
  const matchKey = (t) => (t ? `${t.id}|${t.seats.map((s) => s.playerId || s.cpuLevel || '').join(',')}` : null);

  async function onNextInQueue() {
    const key = matchKey(queueTableNow());
    if (!key) return;
    const ok = await ask(
      'Chamar o próximo da fila?',
      'A partida parada termina sem resultado e o próximo da fila entra.',
      { confirmLabel: 'Chamar o próximo' },
      () => view.phase === 'playing' && matchKey(queueTableNow()) === key
    );
    if (ok) sendQuiet('nextInQueue');
  }

  /** Mantém as opções de um seletor de jogador sem perder a escolha atual. */
  function syncPlayerOptions(sel, players, fallbackIndex) {
    const current = sel.value;
    const wanted = players.map((p) => p.id);
    const same = sel.options.length === wanted.length && wanted.every((id, i) => sel.options[i].value === id && sel.options[i].textContent === players[i].name);
    if (!same) {
      fill(sel, players.map((p) => h('option', { value: p.id }, p.name)));
    }
    if (wanted.includes(current)) sel.value = current;
    else if (players[fallbackIndex]) sel.value = players[fallbackIndex].id;
    else if (players[0]) sel.value = players[0].id;
  }

  function connectedPlayers() {
    const lobby = api.lobby ? api.lobby() : null;
    return lobby && Array.isArray(lobby.players) ? lobby.players.filter((p) => p.connected !== false) : [];
  }

  function renderControls() {
    if (!isHost || !view) return;
    if (!modeBusy && modeSel.value !== view.mode) modeSel.value = view.mode;
    // Troca de modo: entre rodadas; no "quem ganha fica", a qualquer momento.
    modeSel.disabled = view.phase === 'playing' && view.mode !== 'queue';
    const playing = view.phase === 'playing';
    const players = connectedPlayers();
    const showPair = view.mode === 'host' && !playing;
    pairBox.hidden = !showPair;
    if (showPair) {
      syncPlayerOptions(pairA, players, 0);
      syncPlayerOptions(pairB, players, 1);
      if (pairA.value === pairB.value && players.length > 1) {
        const other = players.find((p) => p.id !== pairA.value);
        if (other) pairB.value = other.id;
      }
    }
    startBtn.hidden = playing;
    fill(startBtn, icon('play'), view.phase === 'lobby' ? 'Começar rodada' : 'Nova rodada');
    startBtn.disabled = players.length < 2;
    endBtn.hidden = !playing;
    const queueTable = view.mode === 'queue' ? view.tables.find((t) => t.kind === 'pvp' && inProgress(t)) : null;
    nextBtn.hidden = !(queueTable && queueTable.claimable);
    let hint = '';
    if (players.length < 2) hint = 'São necessários 2 jogadores conectados para começar; quem está sozinho pode jogar contra o computador.';
    else if (playing && view.mode !== 'queue') hint = 'Para trocar o modo, encerre a rodada (ou espere todas as mesas terminarem).';
    else if (view.phase === 'between') hint = 'Rodada terminada. Confira o placar e comece a próxima quando quiser.';
    controlsHint.textContent = hint;
    controlsHint.hidden = !hint;
    renderDemo();
  }

  // ---------------- cartão de mesa ----------------

  function makeCard(key) {
    const title = h('h3.match-table-title');
    const meta = h('span.match-table-meta');
    const seatsEl = h('div.match-seats');
    const turnEl = h('p.match-turn', { 'aria-live': 'polite' });
    const boardHolder = h('div.match-board');
    const actionsEl = h('div.row.match-table-actions');
    const el = h('article.match-table', { dataset: { key } }, h('div.match-table-head', null, title, meta), seatsEl, turnEl, boardHolder, actionsEl);
    const board = createBoard();
    boardHolder.append(board.el);
    // `base`: linha de base do movimento deste cartão (mesa, fase e tabuleiro da última pintura).
    return { key, el, title, meta, seatsEl, turnEl, boardHolder, actionsEl, board, sig: '', seatsSig: '', base: null };
  }

  function cardFor(key) {
    let c = cards.get(key);
    if (!c) {
      c = makeCard(key);
      cards.set(key, c);
    }
    c.used = true;
    return c;
  }

  function dropUnusedCards() {
    for (const [key, c] of cards) {
      if (c.used) {
        c.used = false;
        continue;
      }
      if (c.board.destroy) c.board.destroy();
      cancelMotion(c.el);
      c.el.remove();
      cards.delete(key);
    }
  }

  function seatChip(table, seat, mySeat) {
    const isTurn = inProgress(table) && table.turn === seat.index;
    const winner = table.outcome && table.outcome.winner === seat.index;
    const cls = ['match-seat'];
    const thinking = isTurn && Boolean(seat.cpuLevel);
    if (isTurn) cls.push('turn');
    if (thinking) cls.push('thinking');
    if (winner) cls.push('winner');
    if (mySeat === seat.index) cls.push('me');
    if (!seat.connected) cls.push('away');
    return h(
      'span',
      { class: cls.join(' ') },
      h('span.match-seat-label', null, seat.label),
      seat.cpuLevel ? icon('sparkles') : avatar(seat.name || '?'),
      h('span.match-seat-name', null, seatName(seat), mySeat === seat.index ? ' (você)' : ''),
      !seat.connected && !seat.cpuLevel ? h('span.match-seat-away', null, 'desconectado') : null,
      thinking ? h('span.match-thinking', { 'aria-hidden': 'true', title: 'pensando…' }, h('i'), h('i'), h('i')) : null,
      winner ? icon('trophy') : null
    );
  }

  /** Fase de uma mesa para o movimento: sem tabuleiro, jogando ou terminada. */
  const phaseOf = (t) => (!t.board ? 'wait' : t.outcome ? 'over' : 'play');

  /**
   * Atualiza um cartão. `role`: 'mine' (o jogador está sentado), 'watch' (espectador) ou 'host'.
   * `manyTables`: painel do host com 2 ou mais mesas (só o cartão se destaca a cada jogada).
   */
  function renderCard(card, table, label, role, { manyTables = false } = {}) {
    const mySeat = role === 'mine' ? mySeatAt(table) : null;
    card.title.textContent = label;
    const metaParts = [];
    if (table.kind === 'cpu') metaParts.push('contra o computador');
    if (table.spectators) metaParts.push(`${table.spectators} assistindo`);
    card.meta.textContent = metaParts.join(' · ');
    card.el.classList.toggle('finished', Boolean(table.outcome));
    card.el.classList.toggle('demo', table.kind === 'demo');
    card.el.classList.toggle('cpu-thinking', inProgress(table) && Boolean(table.seats[table.turn] && table.seats[table.turn].cpuLevel));
    const myTurn = mySeat !== null && inProgress(table) && table.turn === mySeat;
    card.el.classList.toggle('my-turn', myTurn);
    // Só redesenha os assentos quando mudam (um destaque em curso não é cortado por outra visão).
    const seatsSig = JSON.stringify([
      table.turn,
      inProgress(table),
      table.outcome ? table.outcome.winner : null,
      mySeat,
      table.seats.map((s) => [s.label, s.name, s.cpuLevel, s.connected]),
    ]);
    if (card.seatsSig !== seatsSig) {
      card.seatsSig = seatsSig;
      fill(card.seatsEl, table.seats.map((s, i) => [i ? h('span.match-vs', null, '×') : null, seatChip(table, s, mySeat)]));
    }

    // Linha de base do movimento: o que este cartão mostrou na última pintura.
    const prev = card.base && card.base.table === table.id ? card.base : null;
    const phase = phaseOf(table);
    const boardSig = table.board ? JSON.stringify(table.board) : '';
    const animate = painted && !disposed;
    // Cartão novo de uma partida que já corria na visão anterior ("Assistir", trocar de mesa): mostra o
    // estado atual sem movimento (FR-008). Só partida nova (ou a mesa com outros jogadores) é início.
    const before = seen.get(table.id);
    const ongoing = Boolean(before) && before.phase === 'play' && before.key === matchKey(table);
    const starting = animate && !manyTables && phase === 'play' && (prev ? prev.phase === 'wait' : !ongoing);
    const rematch = animate && !manyTables && phase === 'play' && prev && prev.phase === 'over';
    const finishedNow = animate && prev && prev.phase === 'play' && phase === 'over';
    const moved = animate && manyTables && prev && prev.boardSig && boardSig && prev.boardSig !== boardSig;
    card.base = { table: table.id, phase, boardSig };
    // Revanche: o tabuleiro antigo sai como fantasma antes de o novo ser pintado.
    if (rematch) sair(card.boardHolder, { to: 'fade', keep: true, moment: 'turno-revanche' });

    let turn = table.outcome ? outcomeText(table, mySeat, texts) : turnText(table, mySeat);
    if (role === 'mine' && inProgress(table)) {
      const away = table.seats.find((s) => s.index !== mySeat && s.playerId && !s.connected);
      if (away && !table.claimable) turn += ` — ${seatName(away)} desconectou; se não voltar em 5 minutos, você pode reivindicar a vitória.`;
    }
    // Vitória do próprio jogador: mascote "comemorando" ao lado do resultado.
    const iWon = isWinner(table, mySeat);
    // Só reescreve quando muda: cada atualização da sala redesenha o cartão, e um mascote novo
    // repetiria o pulo (e a região "viva" anunciaria o resultado de novo).
    // "Sua vez" (007, FR-013): além do preenchimento amarelo-sol, um ícone de jogada.
    const sig = `${iWon}|${myTurn}|${turn}`;
    if (card.sig !== sig) {
      card.sig = sig;
      if (iWon) {
        card.winMascot = card.winMascot || mascot('mascot match-win-mascot', 'comemorando', { halo: true });
        fill(card.turnEl, card.winMascot, h('span', null, turn));
      } else if (myTurn) fill(card.turnEl, icon('play'), h('span', null, turn));
      else card.turnEl.textContent = turn;
    }
    card.turnEl.classList.toggle('result', Boolean(table.outcome));
    card.turnEl.classList.toggle('won', iWon);

    const canMove = role === 'mine' && inProgress(table) && table.turn === mySeat;
    card.board.update(table, {
      mySeat,
      canMove,
      play: (move) => send('move', { table: table.id, move }),
      manyTables,
    });

    fill(card.actionsEl, cardActions(table, role, mySeat));
    card.actionsEl.hidden = !card.actionsEl.firstChild;

    // Movimento depois do estado final (texto, assentos e tabuleiro já pintados).
    const turnSeat = () => card.seatsEl.querySelector('.match-seat.turn');
    if (starting) {
      entrar(card.boardHolder, { from: 'fade', moment: 'turno-inicio' });
      destacar(turnSeat(), { moment: 'turno-inicio' });
    } else if (rematch) {
      entrar(card.boardHolder, { from: 'fade', moment: 'turno-revanche' });
      destacar(turnSeat(), { moment: 'turno-revanche' });
    }
    if (finishedNow && iWon) {
      const reason = table.outcome.reason;
      if (QUIET_WIN.has(reason)) {
        // Vitória por abandono/ausência: o motivo no texto e um destaque, mascote parado (FR-027).
        destacar(card.turnEl, { moment: 'turno-resultado' });
      } else if (!NO_WIN.has(reason) && card.winMascot) {
        // Vitória normal ou por desistência: só o pulo do mascote que já está na tela.
        const img = card.winMascot.querySelector('.match-win-mascot') || card.winMascot;
        comemorar({ mascotEl: img, confetti: false, moment: 'turno-resultado' });
      }
    }
    if (moved) destacar(card.el, { moment: 'turno-cartao-mesa' });
  }

  function cardActions(table, role, mySeat) {
    const out = [];
    if (role === 'mine') {
      const opponents = table.seats.filter((s) => s.index !== mySeat);
      const oppName = opponents.map(seatName).join(' e ');
      if (inProgress(table)) {
        if (table.claimable && table.claimable.seat !== mySeat) {
          out.push(
            h('button.primary', { type: 'button', onclick: () => onClaim(table, oppName) }, icon('trophy'), 'Reivindicar vitória')
          );
        }
        out.push(h('button.ghost', { type: 'button', onclick: () => onResign(table) }, icon('flag'), 'Desistir'));
      } else if (table.outcome && view.mode !== 'queue' && table.outcome.reason !== 'aborted' && table.kind !== 'demo') {
        const myId = api.me ? api.me.id : null;
        const humans = table.seats.filter((s) => s.playerId);
        const mineAccepted = myId && table.rematch.includes(myId);
        const others = humans.filter((s) => s.playerId !== myId);
        const otherAccepted = others.some((s) => table.rematch.includes(s.playerId));
        const otherGone = others.some((s) => !s.connected);
        // Revanche pedida numa mesa antiga enquanto o jogador está em outra partida (ex.: contra o
        // computador): fica à vista, mas só dá para aceitar depois de terminar a partida atual.
        const current = view.me && view.me.table !== table.id ? findTable(view.me.table) : null;
        const busyElsewhere = inProgress(current);
        if (mineAccepted) {
          out.push(h('button', { type: 'button', disabled: true }, icon('hourglass'), `Aguardando ${others.map(seatName).join(' e ') || 'o adversário'}…`));
        } else if (busyElsewhere && otherAccepted && !otherGone) {
          out.push(
            h('button', { type: 'button', disabled: true }, icon('refresh'), `${others.map(seatName).join(' e ')} pediu revanche: termine a partida atual para aceitar`)
          );
        } else if (!otherGone && !busyElsewhere) {
          out.push(
            h(
              'button.primary',
              { type: 'button', onclick: () => sendQuiet('rematch', { table: table.id }) },
              icon('refresh'),
              otherAccepted ? `Aceitar revanche de ${others.map(seatName).join(' e ')}` : 'Revanche'
            )
          );
        }
      }
    } else if (role === 'watch') {
      out.push(h('button', { type: 'button', onclick: () => sendQuiet('watch', { table: null }) }, icon('grid'), 'Ver todas as mesas'));
    } else if (role === 'host' && table.kind === 'demo') {
      out.push(h('button.ghost', { type: 'button', onclick: onDemoStop }, icon('close'), 'Fechar demonstração'));
    } else if (role === 'host' && table.claimable && inProgress(table)) {
      const away = table.seats[table.claimable.seat];
      out.push(h('span.chip.match-away', null, icon('clock'), `${seatName(away)} ausente há mais de 5 min`));
    }
    return out;
  }

  async function onResign(table) {
    const id = table.id;
    const ok = await ask('Desistir da partida?', 'O adversário vence esta partida.', { confirmLabel: 'Desistir', danger: true }, () => {
      const t = findTable(id);
      return inProgress(t) && mySeatAt(t) !== null;
    });
    if (ok) sendQuiet('resign', { table: id });
  }

  async function onClaim(table, oppName) {
    const id = table.id;
    const ok = await ask('Reivindicar a vitória?', `${oppName} está desconectado há mais de 5 minutos.`, { confirmLabel: 'Reivindicar vitória' }, () => {
      const t = findTable(id);
      const seat = mySeatAt(t);
      return inProgress(t) && seat !== null && Boolean(t.claimable) && t.claimable.seat !== seat;
    });
    if (ok) sendQuiet('claimWin', { table: id });
  }

  // ---------------- seções ----------------

  let statusKey = null;

  function renderStatus() {
    const parts = [];
    if (view.round) parts.push(`Rodada ${view.round}`);
    parts.push(MODE_LABEL[view.mode] || view.mode);
    let headline;
    if (view.phase === 'lobby') headline = isHost ? 'Escolha o modo e comece a rodada' : 'Aguardando o host começar a rodada';
    else if (view.phase === 'between') headline = 'Rodada terminada';
    else headline = 'Rodada em andamento';
    // Só reescreve a região aria-live quando o texto muda (senão o leitor de tela repete a cada visão).
    const key = `${headline}
${parts.join(' · ')}`;
    if (key !== statusKey) {
      statusKey = key;
      fill(statusText, h('strong', null, headline), h('span.muted.small', null, parts.join(' · ')));
    }
    howToBtn.hidden = !(Array.isArray(view.howTo) && view.howTo.length);
  }

  // ---------------- "Como jogar" (FR-010): jogador, espectador e host ----------------

  let closeHowTo = null;

  function openHowTo() {
    if (!view || closeHowTo) return;
    const topics = Array.isArray(view.howTo) ? view.howTo : [];
    const ok = h('button.primary', { type: 'button', onclick: () => closeHowTo && closeHowTo() }, icon('check'), 'Entendi');
    closeHowTo = modal(
      [icon('notes'), 'Como jogar'],
      h('div.match-howto-body', null, h('ul.match-howto-list', null, topics.map((t) => h('li', null, t))), h('div.confirm-actions', null, ok)),
      {
        onClose: () => {
          closeHowTo = null;
          if (howToBtn.isConnected) howToBtn.focus({ preventScroll: true });
        },
      }
    );
    ok.focus({ preventScroll: true });
  }

  function playerNotice(myTable) {
    const me = view.me;
    if (!me) return '';
    if (myTable && inProgress(myTable)) return '';
    if (view.phase === 'lobby') return 'Quando o host começar a rodada, sua mesa aparece aqui.';
    if (view.phase === 'playing') {
      if (view.mode === 'queue') {
        const pos = api.me ? view.queue.findIndex((q) => q.id === api.me.id) : -1;
        if (pos === 0) return 'Você é o próximo da fila. Enquanto isso, assista à partida.';
        if (pos > 0) return `Você é o ${pos + 1}º da fila. Enquanto isso, assista à partida.`;
      }
      if (me.benched) return 'Você ficou de fora nesta rodada; na próxima, tem prioridade no sorteio. Enquanto isso, assista a uma mesa ou jogue contra o computador.';
      if (!myTable && view.mode === 'host') return 'O host escolheu quem joga agora. Assista à partida.';
      if (!myTable) return 'Assista a uma mesa enquanto a rodada acontece.';
    }
    if (view.phase === 'between' && !myTable) return 'Rodada terminada. Aguarde o host começar a próxima.';
    return '';
  }

  /**
   * Convite para jogar contra o computador: para quem não está numa partida em andamento
   * (sobrou, assiste, espera na fila ou já terminou) e, antes da primeira rodada, para quem está
   * sozinho na sala (contracts/match-protocol.md › playCpu).
   */
  function renderCpuInvite(myTable) {
    let text = '';
    if (view.me && !inProgress(myTable)) {
      const alone = connectedPlayers().length < 2;
      if (view.phase === 'lobby') {
        if (alone) text = 'Você está sozinho na sala. Jogue contra o computador enquanto os outros não chegam.';
      } else if (myTable && myTable.kind === 'cpu') {
        text = 'Quer outra? Escolha o nível e jogue de novo contra o computador.';
      } else if (alone) {
        text = 'Você está sozinho na sala. Jogue contra o computador enquanto os outros não chegam.';
      } else if (view.phase === 'playing') {
        text = 'Sem adversário agora? Jogue contra o computador enquanto a rodada acontece.';
      } else {
        text = 'Enquanto a próxima rodada não começa, jogue contra o computador.';
      }
    }
    cpuText.textContent = text;
    cpuEl.hidden = !text;
  }

  function renderPlayer(labels) {
    const me = view.me || { seat: null, table: null, watching: null, benched: false };
    const myTable = me.table ? view.tables.find((t) => t.id === me.table) : null;
    const watched = me.watching ? view.tables.find((t) => t.id === me.watching) : null;
    const playing = inProgress(myTable);

    const notice = playerNotice(myTable);
    noticeEl.textContent = notice;
    noticeEl.hidden = !notice;
    renderCpuInvite(myTable);

    const focusCards = [];
    if (myTable) {
      const c = cardFor(`mine:${myTable.id}`);
      renderCard(c, myTable, labels.get(myTable.id), 'mine');
      focusCards.push(c.el);
    }
    // Revanche pedida pelo adversário numa mesa antiga (o jogador já foi para outra partida).
    const rematchTable = pendingRematchTable(view, api.me ? api.me.id : null);
    if (rematchTable) {
      const c = cardFor(`mine:${rematchTable.id}`);
      renderCard(c, rematchTable, labels.get(rematchTable.id), 'mine');
      focusCards.push(c.el);
    }
    if (!playing && watched && (!myTable || watched.id !== myTable.id) && (!rematchTable || watched.id !== rematchTable.id)) {
      const c = cardFor(`watch:${watched.id}`);
      renderCard(c, watched, `Assistindo: ${labels.get(watched.id)}`, 'watch');
      c.el.classList.add('watching');
      focusCards.push(c.el);
    }
    syncChildren(focusEl, focusCards);

    // Lista de mesas: para quem não está jogando agora (escolher ou trocar a mesa acompanhada).
    const others = view.tables.filter((t) => t.kind !== 'demo' && (!myTable || t.id !== myTable.id) && t !== rematchTable);
    tablesEl.hidden = playing || !others.length;
    if (!tablesEl.hidden) {
      fill(
        tablesEl,
        h('h2', null, icon('grid'), 'Mesas'),
        h(
          'ul.match-list',
          null,
          others.map((t) => {
            const isWatched = watched && watched.id === t.id;
            const status = t.outcome ? outcomeText(t, null, texts) : turnText(t, null);
            return h(
              `li${isWatched ? '.watched' : ''}`,
              null,
              h(
                'div.match-list-text',
                null,
                h('strong', null, labels.get(t.id), ': ', t.seats.map(seatName).join(' × ')),
                h('span.small.muted', null, status)
              ),
              isWatched
                ? h('span.chip', null, icon('check'), 'Assistindo')
                : h('button.compact', { type: 'button', onclick: () => sendQuiet('watch', { table: t.id }) }, icon('play'), 'Assistir')
            );
          })
        )
      );
    }
  }

  function renderHost(labels) {
    renderControls();
    noticeEl.hidden = true;
    // Várias mesas no painel: cada jogada só destaca o cartão da mesa (turno-cartao-mesa).
    const manyTables = view.tables.length >= 2;
    const list = view.tables.map((t) => {
      const c = cardFor(`host:${t.id}`);
      renderCard(c, t, labels.get(t.id), 'host', { manyTables });
      return c.el;
    });
    if (!list.length) {
      list.push(
        h(
          'p.empty.match-empty',
          null,
          view.phase === 'lobby' ? 'Nenhuma mesa ainda. Escolha o modo e toque em "Começar rodada".' : 'Nenhuma mesa nesta rodada.'
        )
      );
    }
    focusEl.classList.add('match-grid');
    syncChildren(focusEl, list);
    tablesEl.hidden = true;
  }

  function renderQueue() {
    const show = view.mode === 'queue' && view.phase !== 'lobby';
    queueEl.hidden = !show;
    if (!show) return;
    const myId = api.me ? api.me.id : null;
    fill(
      queueEl,
      h('h2', null, icon('users'), 'Fila'),
      view.queue.length
        ? h(
            'ol.match-queue-list',
            null,
            view.queue.map((q) => h(`li${q.id === myId ? '.me' : ''}`, null, avatar(q.name), h('span', null, q.name, q.id === myId ? ' (você)' : '')))
          )
        : h('p.small.muted', null, 'Ninguém na fila.')
    );
  }

  function renderScore() {
    // Embutido no painel do host: o placar já aparece ao lado, no painel.
    const rows = view.scoreboard || [];
    const show = !embedded && rows.length > 0;
    scoreEl.hidden = !show;
    if (!show) return;
    const myId = api.me ? api.me.id : null;
    const anyCpu = rows.some((r) => r.vsCpu && r.vsCpu.w + r.vsCpu.l + r.vsCpu.d > 0);
    fill(
      scoreEl,
      h('h2', null, icon('trophy'), 'Placar da sessão'),
      h(
        'table.match-scoreboard',
        null,
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col' }, 'Jogador'),
            h('th', { scope: 'col', title: 'Vitórias' }, 'V'),
            h('th', { scope: 'col', title: 'Derrotas' }, 'D'),
            h('th', { scope: 'col', title: 'Empates' }, 'E'),
            anyCpu ? h('th', { scope: 'col', title: 'Contra o computador (V/D/E)' }, 'PC') : null
          )
        ),
        h(
          'tbody',
          null,
          rows.map((r) =>
            h(
              `tr${r.id === myId ? '.me' : ''}`,
              null,
              h('th', { scope: 'row' }, r.name, r.id === myId ? ' (você)' : ''),
              h('td', null, String(r.w)),
              h('td', null, String(r.l)),
              h('td', null, String(r.d)),
              anyCpu ? h('td', null, r.vsCpu ? `${r.vsCpu.w}/${r.vsCpu.l}/${r.vsCpu.d}` : '0/0/0') : null
            )
          )
        )
      )
    );
  }

  /** Deixa `parent` com exatamente `children`, na ordem, sem remontar quem já está no lugar. */
  function syncChildren(parent, children) {
    for (const node of Array.from(parent.childNodes)) if (!children.includes(node)) node.remove();
    children.forEach((node, i) => {
      if (parent.childNodes[i] !== node) parent.insertBefore(node, parent.childNodes[i] || null);
    });
  }

  // ---------------- contrato do cliente ----------------

  let lastTurnKey; // undefined até a primeira visão
  const tableLabels = createTableLabeler();

  function update(next) {
    if (disposed || !next) return;
    view = next;
    const labels = tableLabels(view);
    renderStatus();
    if (isHost) renderHost(labels);
    else renderPlayer(labels);
    dropUnusedCards();
    // Classe para o layout com o tabuleiro ao lado das informações (o CSS dos jogos não depende
    // de :has(), que WebViews antigas ignoram).
    wrap.classList.toggle('has-board', hasBoard(focusEl));
    renderQueue();
    renderScore();
    recheckConfirm();

    // Vibra (e destaca "Sua vez" uma vez, turno-sua-vez) quando passa a ser a vez do jogador.
    if (!isHost) {
      const t = view.me && view.me.table ? view.tables.find((x) => x.id === view.me.table) : null;
      const key = t && inProgress(t) && t.turn === view.me.seat ? `${t.id}:${JSON.stringify(t.board)}` : null;
      // Na primeira visão (ex.: reabriu a página) só registra, sem vibrar.
      if (key && key !== lastTurnKey && lastTurnKey !== undefined) {
        vibrate(40);
        const card = cards.get(`mine:${t.id}`);
        if (card) destacar(card.turnEl, { moment: 'turno-sua-vez' });
      }
      lastTurnKey = key;
    }
    seen = new Map(view.tables.map((t) => [t.id, { phase: phaseOf(t), key: matchKey(t) }]));
    painted = true;
  }

  function onEvent(ev) {
    if (disposed || !ev || !view) return;
    const myTable = !isHost && view.me ? view.me.table : null;
    switch (ev.kind) {
      case 'left':
        // No painel do host com "Jogar também", o próprio painel já mostra o aviso.
        if (!embedded) toast(`${ev.name} saiu da mesa.`, 'info');
        break;
      case 'round':
        if (!isHost && !embedded) toast(`Rodada ${ev.round} começou: ${MODE_LABEL[ev.mode] || ev.mode}.`, 'info');
        break;
      case 'finished':
        if (myTable && ev.table === myTable) {
          const o = ev.outcome || {};
          const mySeat = view.me.seat;
          if (o.winner !== null && o.winner !== undefined && o.winner === mySeat) vibrate([60, 60, 120]);
          else vibrate(80);
        }
        break;
      default:
        break;
    }
  }

  function unmount() {
    disposed = true;
    dismissConfirm();
    if (closeHowTo) closeHowTo();
    // Seletores da marca criados aqui: fecha a folha aberta e solta os observadores.
    for (const sel of wrap.querySelectorAll('select')) {
      const p = getPicker(sel);
      if (p) p.destroy();
    }
    cancelMotion(wrap);
    for (const c of cards.values()) if (c.board.destroy) c.board.destroy();
    cards.clear();
    wrap.remove();
  }

  return { update, onEvent, unmount };
}
