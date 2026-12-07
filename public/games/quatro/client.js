// Quatro em Linha — cliente (host, jogador e "Jogar também" do host).
// Contrato: specs/009-quatro-em-linha/contracts/quatro-board-ui.md. A interface de mesas (modos,
// rodada, placar, fila, espectar, revanche…) vem de /js/match-ui.js; aqui só a grade 7×6.
// Movimento (008): a peça nova cai (`cair`), as casas vencedoras acendem em sequência depois da
// queda (turno-linha-vencedora) e o empate esmaece (turno-empate); só a diferença em relação à
// última pintura desta grade anima.
import { h } from '/js/ui.js';
import { createMatchUI, outcomeText } from '/js/match-ui.js';
import { COLS, ROWS, CELLS, columnLabel, moveAnnouncement } from '/core/games/quatro.js';
import { cair, destacar, entrar, cancelMotion } from '/js/motion.js';

const TEXTS = { draw: 'Grade cheia! Ninguém fez quatro em linha.', win: 'Quatro em linha.' };

/** Destaque da vitória: duração de cada casa e fim da sequência inteira (ms). */
const WIN_EACH = 240;
const WIN_TOTAL = 600;

const EMPTY = Object.freeze({ cells: Object.freeze(new Array(CELLS).fill(null)), moves: 0, last: null, winCells: null });
const boardOf = (table) => (table && table.board) || EMPTY;
/** Posição exata de uma partida: mesa, quem joga e quantas peças já caíram. */
const positionKey = (t) => `${t.id}|${t.seats.map((s) => s.playerId || s.cpuLevel || '').join(',')}|${boardOf(t).moves}`;

export function mount(root, api) {
  return createMatchUI(root, api, { createBoard, texts: TEXTS });
}

/** Índice da casa livre mais baixa da coluna (-1 se cheia). */
function landingCell(cells, col) {
  for (let row = ROWS - 1; row >= 0; row--) if (cells[row * COLS + col] === null) return row * COLS + col;
  return -1;
}

/** Grade 7×6 tocável por coluna, com jogada otimista (desfeita se o host recusar). */
function createBoard() {
  const columns = [];
  const cells = new Array(CELLS);
  for (let col = 0; col < COLS; col++) {
    const btn = h('button.quatro-col', { type: 'button', dataset: { col: String(col) }, onclick: () => onColumn(col) });
    for (let row = 0; row < ROWS; row++) {
      const cell = h('span.quatro-cell', { 'aria-hidden': 'true' });
      cells[row * COLS + col] = cell;
      btn.append(cell);
    }
    columns.push(btn);
  }
  const live = h('p.quatro-live.sr-only', { 'aria-live': 'polite' });
  const el = h('div.quatro-board', { role: 'group', 'aria-label': 'Grade do Quatro em Linha' }, columns, live);

  let table = null;
  let opts = null;
  /** Jogada otimista ainda sem confirmação do host: { cell, seat, key } (`key`: posição em que foi jogada). */
  let pending = null;
  /** Assento mostrado em cada casa na última pintura (null = nada pintado ainda). */
  let shown = null;
  let shownTable = null;
  let shownWin = '';
  let shownDraw = false;
  /** Última jogada e resultado já conhecidos (para anunciar só o que é novo). */
  let knownMove = '';
  let knownResult = '';
  /** Queda mais recente (o destaque da vitória espera a peça pousar). */
  let fall = null;

  function render() {
    const board = boardOf(table);
    const seats = board.cells.slice();
    if (pending && seats[pending.cell] === null) seats[pending.cell] = pending.seat;
    const win = board.winCells || [];
    const playable = Boolean(opts && opts.canMove && !pending);
    const isDraw = Boolean(table && table.outcome && table.outcome.reason === 'draw');
    const tableId = table ? table.id : null;
    // Primeira pintura ou outra mesa no mesmo cartão: mostra o estado atual sem movimento (FR-008).
    const firstPaint = shown === null || tableId !== shownTable;
    // Painel do host com várias mesas: só o cartão da mesa se destaca (match-ui), nada aqui.
    const animate = !firstPaint && !(opts && opts.manyTables);

    const before = shown || EMPTY.cells;
    const changed = seats.map((_, i) => i).filter((i) => seats[i] !== before[i]);
    // A grade mudou: o que ainda se movia termina já no estado final. (A visão que só confirma a
    // jogada otimista não muda nada na tela e deixa a peça terminar de cair.)
    if (firstPaint || changed.length) {
      cancelMotion(el);
      fall = null;
      for (const cell of cells) {
        cell.classList.remove('placed');
        cell.style.removeProperty('--drop');
      }
      for (const i of changed) {
        cells[i].replaceChildren();
        if (seats[i] !== null) cells[i].append(h(`span.quatro-piece.piece-${seats[i] === 0 ? 'a' : 'b'}`));
      }
    }

    el.classList.toggle('playable', playable);
    el.classList.toggle('has-win', win.length > 0);
    el.classList.toggle('is-draw', isDraw);
    const landing = columns.map((_, col) => landingCell(seats, col));
    const last = pending ? pending.cell : board.last ? board.last.row * COLS + board.last.col : -1;
    cells.forEach((cell, i) => {
      cell.classList.toggle('win', win.includes(i));
      cell.classList.toggle('last', i === last);
      cell.classList.toggle('next', playable && landing.includes(i));
      if (cell.firstChild) cell.firstChild.classList.toggle('pending', Boolean(pending && pending.cell === i));
    });
    columns.forEach((btn, col) => {
      btn.disabled = !playable || landing[col] < 0;
      btn.setAttribute('aria-label', columnLabel({ cells: seats }, col));
    });

    // Estado final já aplicado; agora o movimento. Várias peças novas de uma vez = jogadas perdidas
    // numa queda de conexão: nenhuma cai.
    if (animate && changed.length === 1 && seats[changed[0]] !== null) {
      const cell = cells[changed[0]];
      const drop = Math.floor(changed[0] / COLS) + 1;
      cell.classList.add('placed');
      cell.style.setProperty('--drop', String(drop));
      fall = cair(cell.firstChild, { rows: drop, cell: cell.offsetHeight });
    }
    const winKey = win.join(',');
    if (animate && winKey && winKey !== shownWin) {
      const step = Math.min(120, (WIN_TOTAL - WIN_EACH) / (win.length - 1));
      Promise.resolve(fall && fall.finished).then(() => {
        if (shownWin !== winKey || !el.isConnected) return;
        win.forEach((i, k) => destacar(cells[i], { moment: 'turno-linha-vencedora', category: 'game', delay: Math.floor(k * step), duration: WIN_EACH }));
      });
    }
    if (animate && isDraw && !shownDraw) entrar(el, { from: 'dim', moment: 'turno-empate' });

    shown = seats;
    shownTable = tableId;
    shownWin = winKey;
    shownDraw = isDraw;
  }

  /** Leitores de tela: cada jogada aceita e o resultado, só quando surgem com a grade já na tela. */
  function announce(sameTable) {
    const board = boardOf(table);
    const move = board.last ? `${board.moves}:${board.last.col}:${board.last.row}` : '';
    const result = table && table.outcome ? outcomeText(table, opts ? opts.mySeat : null, TEXTS) : '';
    if (!sameTable) live.textContent = '';
    else if (move !== knownMove || result !== knownResult) {
      const parts = [];
      if (move !== knownMove) parts.push(moveAnnouncement(board, table.seats.map((s) => s.label)));
      if (result !== knownResult) parts.push(result);
      live.textContent = parts.filter(Boolean).join(' ');
    }
    knownMove = move;
    knownResult = result;
  }

  async function onColumn(col) {
    if (!opts || !opts.canMove || pending || !table || !table.board) return;
    const cell = landingCell(table.board.cells, col);
    if (cell < 0) return;
    const mine = { cell, seat: opts.mySeat, key: positionKey(table) };
    pending = mine;
    render();
    try {
      // Aceita: a peça fica até a visão nova confirmar a casa (sem piscar).
      await opts.play({ col });
    } catch {
      // Recusada: tira a peça otimista (se ainda é ela); o aviso já apareceu.
      if (pending !== mine) return;
      pending = null;
      render();
    }
  }

  return {
    el,
    update(nextTable, nextOpts) {
      const sameTable = Boolean(table && nextTable && table.id === nextTable.id);
      // A otimista só vale na posição em que foi jogada: sai de cena se não é mais a vez, se a jogada
      // foi confirmada, se a mesa mudou ou se outra partida já começou na mesma mesa ("quem ganha
      // fica" depois de uma queda de conexão).
      if (pending && (!nextTable || !(nextOpts && nextOpts.canMove) || positionKey(nextTable) !== pending.key)) pending = null;
      table = nextTable;
      opts = nextOpts;
      render();
      announce(sameTable);
    },
    destroy() {
      cancelMotion(el);
    },
  };
}
