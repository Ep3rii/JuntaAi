// Jogo da Velha — cliente (host, jogador e "Jogar também" do host).
// Contrato: specs/001-central-jogos-bingo/contracts/game-plugin.md. A interface de mesas (modos,
// rodada, placar, fila, espectar, revanche…) vem de /js/match-ui.js; aqui só o tabuleiro 3×3.
// Movimento (008, contracts/motion-ui.md › Partidas por turnos): a casa nova entra (turno-jogada),
// a linha vencedora acende em sequência (turno-linha-vencedora) e o empate esmaece (turno-empate);
// só a diferença em relação à última pintura deste tabuleiro anima.
import { h } from '/js/ui.js';
import { createMatchUI } from '/js/match-ui.js';
import { entrar, destacar, cancelMotion } from '/js/motion.js';

/** Linha vencedora: atrasos de cada casa (ms) e duração de cada destaque (fim em 480 ms ≤ 600). */
const WIN_STEP = [0, 120, 240];
const WIN_EACH = 240;

export function mount(root, api) {
  return createMatchUI(root, api, { createBoard, texts: { draw: 'Deu velha! Ninguém completou uma linha.' } });
}

/** Rótulo acessível de uma casa: "linha 1, coluna 2, vazia" (", linha vencedora" quando for o caso). */
function cellLabel(i, mark, inWinLine = false) {
  const pos = `linha ${Math.floor(i / 3) + 1}, coluna ${(i % 3) + 1}`;
  return `${pos}, ${mark ? mark : 'vazia'}${inWinLine ? ', linha vencedora' : ''}`;
}

/** Tabuleiro 3×3 com jogada otimista (desfeita se o servidor recusar). */
function createBoard() {
  const cells = [];
  // Grupo rotulado com botões comuns (cada casa diz linha, coluna e marca): sem o papel "grid",
  // que exigiria navegação por setas que o tabuleiro não implementa.
  const el = h('div.velha-board', { role: 'group', 'aria-label': 'Tabuleiro do Jogo da Velha' });
  for (let r = 0; r < 3; r++) {
    const row = h('div.velha-row');
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c;
      const btn = h('button.velha-cell', { type: 'button', dataset: { cell: String(i) }, 'aria-label': cellLabel(i, ''), onclick: () => onCell(i) });
      cells.push(btn);
      row.append(btn);
    }
    el.append(row);
  }

  let table = null;
  let opts = null;
  /** Jogada otimista ainda sem resposta: { cell, seat }. */
  let pending = null;
  /** Marca mostrada em cada casa na última pintura (para animar só as marcas novas). */
  let shown = null;
  let lastTableId = null;
  /** Linha vencedora e empate já pintados (animam só quando aparecem). */
  let shownWin = '';
  let shownDraw = false;

  function markOf(seatIndex) {
    if (seatIndex === null || seatIndex === undefined || !table) return '';
    const seat = table.seats[seatIndex];
    return seat ? seat.label : '';
  }

  function render() {
    const board = table && table.board ? table.board : { cells: new Array(9).fill(null), winLine: null };
    const win = new Set(board.winLine || []);
    const interactive = Boolean(opts && opts.canMove && !pending);
    const isDraw = Boolean(table && table.outcome && table.outcome.reason === 'draw');
    el.classList.toggle('playable', interactive);
    el.classList.toggle('has-win', win.size > 0);
    el.classList.toggle('is-draw', isDraw);
    // Outra mesa no mesmo cartão (ou primeira pintura): nada de animar o que já estava lá (FR-008).
    const tableId = table ? table.id : null;
    const firstPaint = shown === null || tableId !== lastTableId;
    if (firstPaint) cancelMotion(el);
    // Painel do host com várias mesas: só o cartão da mesa se destaca (match-ui), nada aqui.
    const quiet = Boolean(opts && opts.manyTables);
    const marks = [];
    const placed = [];
    cells.forEach((btn, i) => {
      const optimistic = pending && pending.cell === i && board.cells[i] === null;
      const seat = optimistic ? pending.seat : board.cells[i];
      const mark = markOf(seat);
      marks.push(mark);
      if (mark && !firstPaint && shown[i] !== mark) placed.push(btn);
      btn.textContent = mark;
      btn.className = 'velha-cell';
      if (mark) btn.classList.add(`mark-${seat === 0 ? 'a' : 'b'}`);
      if (optimistic) btn.classList.add('pending');
      if (win.has(i)) btn.classList.add('win');
      const free = board.cells[i] === null && !optimistic;
      btn.disabled = !(interactive && free);
      btn.setAttribute('aria-label', cellLabel(i, mark, win.has(i)));
    });
    const winKey = (board.winLine || []).join(',');
    const drawNow = isDraw;
    const animate = !firstPaint && !quiet;
    // Estado final já aplicado; agora o movimento (mesmo caminho para jogador, adversário,
    // computador, espectador e host — FR-025/FR-026).
    if (animate) {
      const pops = new Map(placed.map((btn) => [btn, entrar(btn, { from: 'pop', moment: 'turno-jogada' })]));
      if (winKey && winKey !== shownWin) {
        // Cada casa da linha acende uma vez (0/120/240 ms, 240 ms cada); a casa que fechou a linha
        // termina a entrada primeiro (220 ms) e acende por último.
        const line = (board.winLine || []).map((i) => cells[i]);
        const order = [...line.filter((c) => !pops.has(c)), ...line.filter((c) => pops.has(c))];
        order.forEach((cell, k) => {
          const lit = () => {
            if (cell.classList.contains('win')) destacar(cell, { moment: 'turno-linha-vencedora', category: 'game', delay: pops.has(cell) ? 0 : WIN_STEP[k] || 0, duration: WIN_EACH });
          };
          if (pops.has(cell)) pops.get(cell).finished.then(lit);
          else lit();
        });
      }
      if (drawNow && !shownDraw) entrar(el, { from: 'dim', moment: 'turno-empate' });
    }
    shown = marks;
    shownWin = winKey;
    shownDraw = drawNow;
    lastTableId = tableId;
  }

  async function onCell(i) {
    if (!opts || !opts.canMove || pending || !table || !table.board || table.board.cells[i] !== null) return;
    const move = { cell: i };
    pending = { cell: i, seat: opts.mySeat };
    const sentFor = table.id;
    render();
    try {
      // Aceita: a marca fica até a visão nova confirmar a casa (sem piscar).
      await opts.play(move);
    } catch {
      // Recusada (ex.: fora da vez): desfaz a marca otimista; o aviso já apareceu.
      if (table && table.id === sentFor) pending = null;
      render();
    }
  }

  return {
    el,
    update(nextTable, nextOpts) {
      // Uma visão nova com a casa já ocupada confirma a jogada otimista.
      if (pending && nextTable && nextTable.board && nextTable.board.cells[pending.cell] !== null) pending = null;
      // Mesa trocada, ou não é mais a vez (partida terminou por outro motivo): descarta.
      if (pending && (!nextTable || !table || nextTable.id !== table.id || !(nextOpts && nextOpts.canMove))) pending = null;
      table = nextTable;
      opts = nextOpts;
      render();
    },
  };
}
