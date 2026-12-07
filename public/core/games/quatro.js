/**
 * Quatro em Linha (feature 009): módulo de regras de jogo de turnos
 * (specs/009-quatro-em-linha/contracts/quatro-rules.md) transformado em plugin pela base de
 * partidas (`public/core/match/turn-game.js`).
 *
 * Estado (data-model.md › EstadoQuatro): `cells` (42 casas, linha a linha de cima para baixo, com
 * o índice do assento ou null), `next` (assento da vez; o assento 0, Laranja, sempre começa),
 * `moves` (peças na grade), `last` (`{col, row}` da última peça ou null) e `winCells` (peças das
 * linhas formadas pela última jogada ou null). Sem informação oculta.
 */
import { GameError } from '../errors.js';
import { createTurnBasedGame } from '../match/turn-game.js';

export const COLS = 7;
export const ROWS = 6;
export const CELLS = COLS * ROWS;
/** Peças em linha para vencer. */
export const CONNECT = 4;
/** Horizontal, vertical e as duas diagonais, como [Δlinha, Δcoluna]. */
export const DIRECTIONS = Object.freeze([[0, 1], [1, 0], [1, 1], [1, -1]].map((d) => Object.freeze(d)));

/** Linha da casa livre mais baixa da coluna (-1 se cheia). */
function dropRow(cells, col) {
  let row = ROWS - 1;
  while (row >= 0 && cells[row * COLS + col] !== null) row--;
  return row;
}

/**
 * Sequências de 4 ou mais peças da mesma cor que passam pela peça `{col, row}`, uma por direção.
 * Basta olhar a última peça: a partida termina na primeira linha formada (research.md, Decisão 4).
 */
function linesThrough(cells, { col, row }) {
  const seat = cells[row * COLS + col];
  const lines = [];
  for (const [dr, dc] of DIRECTIONS) {
    const line = [row * COLS + col];
    for (const sign of [1, -1]) {
      let r = row + sign * dr;
      let c = col + sign * dc;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && cells[r * COLS + c] === seat) {
        line.push(r * COLS + c);
        r += sign * dr;
        c += sign * dc;
      }
    }
    if (line.length >= CONNECT) lines.push(line);
  }
  return lines;
}

/** União das linhas, em ordem crescente e sem repetição; null se não há linha. */
function findWinCells(cells, last) {
  const lines = linesThrough(cells, last);
  return lines.length ? [...new Set(lines.flat())].sort((a, b) => a - b) : null;
}

/** Vitória antes de empate: a 42ª peça que forma linha vence. */
function outcome(state) {
  if (state.winCells) {
    return {
      winner: state.cells[state.winCells[0]],
      reason: 'win',
      detail: { winCells: state.winCells.slice(), lines: linesThrough(state.cells, state.last).length },
    };
  }
  if (state.moves === CELLS) return { winner: null, reason: 'draw', detail: { full: true } };
  return null;
}

// ---------- computador ----------

/** Colunas do centro para as bordas. */
const CENTER_ORDER = Object.freeze([3, 2, 4, 1, 5, 0, 6]);

/** Pesos do sorteio do nível fácil, por coluna. */
const EASY_WEIGHTS = Object.freeze([1, 2, 3, 4, 3, 2, 1]);
/** Nível médio: a jogada e a melhor resposta; sorteia entre as que ficam até esta margem da melhor. */
const MEDIUM_DEPTH = 2;
const MEDIUM_MARGIN = 6;
/** Nível difícil: nas primeiras peças da partida, sorteia até esta margem da melhor (variedade). */
const OPENING_PIECES = 4;
const OPENING_MARGIN = 2;
/**
 * Limites da busca do difícil (research.md, Decisão 5). A busca é síncrona e roda no celular host:
 * é o teto de nós, e não um relógio, que limita o tempo. Só aumentar medindo no aparelho de
 * referência.
 */
export const AI_LIMITS = Object.freeze({ maxDepth: 8, maxNodes: 150000 });

/** Vitória na busca = ±(WIN − profundidade): vencer antes, perder depois. */
const WIN = 1000000;
/** Acima disto (em módulo) o valor é de partida decidida, não da avaliação. */
const DECIDED = WIN - CELLS - 1;

/** Para cada casa, os números das janelas de 4 (69 ao todo) que passam por ela. */
const WINDOWS_OF = Array.from({ length: CELLS }, () => []);
let windowCount = 0;
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    for (const [dr, dc] of DIRECTIONS) {
      const endRow = row + (CONNECT - 1) * dr;
      const endCol = col + (CONNECT - 1) * dc;
      if (endRow >= ROWS || endCol < 0 || endCol >= COLS) continue;
      for (let k = 0; k < CONNECT; k++) WINDOWS_OF[(row + k * dr) * COLS + col + k * dc].push(windowCount);
      windowCount++;
    }
  }
}

/**
 * Conteúdo de uma janela = peças minhas + THEIRS × peças do adversário; WINDOW_SCORE dá os pontos
 * de cada conteúdo (janela com as duas cores vale 0).
 */
const THEIRS = CONNECT + 1;
const WINDOW_SCORE = new Array(THEIRS * THEIRS).fill(0);
WINDOW_SCORE[3] = 5;
WINDOW_SCORE[2] = 2;
WINDOW_SCORE[3 * THEIRS] = -4;
WINDOW_SCORE[2 * THEIRS] = -1;
const CENTER_COL = 3;
const CENTER_SCORE = 3;

/** Peso de cada casa na chave da grade: 7 bits por coluna, da casa de baixo para a de cima. */
const KEY_UNIT = Array.from({ length: CELLS }, (_, i) => 2 ** ((i % COLS) * 7 + (ROWS - 1 - Math.floor(i / COLS))));

/**
 * Grade de busca, do ponto de vista do assento `me`: peças por coluna, conteúdo das janelas e
 * avaliação, atualizados a cada peça posta ou tirada. `side` é 1 para `me` e -1 para o adversário.
 *
 * `key` identifica a grade: cada coluna soma a máscara de ocupação e a das peças de `me`, o que dá
 * um número único por conteúdo e cabe nos 49 bits de um inteiro exato. A vez sai do total de peças.
 */
function createBoard(cells, me) {
  const heights = new Array(COLS).fill(0);
  const windows = new Array(windowCount).fill(0);
  const board = { heights, score: 0, key: 0, free: CELLS, drop, undo, wins };

  function change(cell, side, sign) {
    const step = side === 1 ? sign : sign * THEIRS;
    for (const w of WINDOWS_OF[cell]) {
      const before = windows[w];
      windows[w] = before + step;
      board.score += WINDOW_SCORE[before + step] - WINDOW_SCORE[before];
    }
    if (side === 1 && cell % COLS === CENTER_COL) board.score += sign * CENTER_SCORE;
    board.key += sign * (side === 1 ? 2 : 1) * KEY_UNIT[cell];
    board.free -= sign;
  }

  function drop(col, side) {
    change((ROWS - 1 - heights[col]) * COLS + col, side, 1);
    heights[col]++;
  }

  function undo(col, side) {
    heights[col]--;
    change((ROWS - 1 - heights[col]) * COLS + col, side, -1);
  }

  /** A próxima peça de `side` nesta coluna forma quatro em linha? */
  function wins(col, side) {
    if (heights[col] >= ROWS) return false;
    const three = side === 1 ? CONNECT - 1 : (CONNECT - 1) * THEIRS;
    for (const w of WINDOWS_OF[(ROWS - 1 - heights[col]) * COLS + col]) if (windows[w] === three) return true;
    return false;
  }

  for (let row = ROWS - 1; row >= 0; row--) {
    for (let col = 0; col < COLS; col++) {
      const seat = cells[row * COLS + col];
      if (seat !== null) drop(col, seat === me ? 1 : -1);
    }
  }
  return board;
}

/** Depois da peça de `me` nesta coluna, a casa logo acima dá a vitória ao adversário? */
function handsOver(board, col) {
  board.drop(col, 1);
  const gives = board.wins(col, -1);
  board.undo(col, 1);
  return gives;
}

/**
 * Negamax com alfa-beta e tabela de transposição. `root(moves, depth, margin)` devolve `{col, value}`
 * das jogadas a até `margin` pontos da melhor, com valor exato, ou null se estourou `maxNodes` (a
 * contagem soma todas as chamadas).
 */
function createSearch(board, maxNodes) {
  const EXACT = 0;
  const LOWER = 1;
  const UPPER = 2;
  /** Chave da grade → valor × 4 + tipo. Vale para uma profundidade: limpa a cada `root`. */
  const table = new Map();
  let nodes = 0;

  /** Valor para `side`, que está na vez, a `ply` jogadas da raiz e com `depth` por explorar. */
  function negamax(side, depth, ply, alpha, beta) {
    if (++nodes > maxNodes) return 0;
    if (board.free === 0) return 0;
    if (depth === 0) return side * board.score;
    for (let col = 0; col < COLS; col++) if (board.wins(col, side)) return WIN - ply - 1;
    const { key } = board;
    const entry = depth > 1 ? table.get(key) : undefined;
    if (entry !== undefined) {
      const kind = entry & 3;
      const value = entry >> 2;
      if (kind === EXACT || (kind === LOWER && value >= beta) || (kind === UPPER && value <= alpha)) return value;
    }
    let best = -Infinity;
    let floor = alpha;
    for (const col of CENTER_ORDER) {
      if (board.heights[col] >= ROWS) continue;
      board.drop(col, side);
      const value = -negamax(-side, depth - 1, ply + 1, -beta, -floor);
      board.undo(col, side);
      if (nodes > maxNodes) return 0;
      if (value > best) best = value;
      if (best > floor) floor = best;
      if (floor >= beta) break;
    }
    if (depth > 1) table.set(key, best * 4 + (best >= beta ? LOWER : best <= alpha ? UPPER : EXACT));
    return best;
  }

  function root(moves, depth, margin) {
    table.clear();
    const scored = [];
    let best = -Infinity;
    for (const col of moves) {
      board.drop(col, 1);
      // Janela aberta até logo abaixo da margem: quem fica dentro dela sai com o valor exato.
      const value = -negamax(-1, depth - 1, 1, -Infinity, -(best - margin - 1));
      board.undo(col, 1);
      if (nodes > maxNodes) return null;
      scored.push({ col, value });
      if (value > best) best = value;
    }
    return scored.filter((m) => m.value >= best - margin);
  }

  return { root };
}

/** Sorteia um item com um único `random()`. */
const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];

/** Fácil: completa a vitória em metade das vezes; senão sorteia, com peso no centro. Nunca bloqueia. */
function chooseEasy(free, wins, random) {
  if (wins.length && random() < 0.5) return pick(wins, random);
  const others = free.filter((col) => !wins.includes(col));
  const options = others.length ? others : free;
  let ticket = random() * options.reduce((sum, col) => sum + EASY_WEIGHTS[col], 0);
  for (const col of options) {
    ticket -= EASY_WEIGHTS[col];
    if (ticket < 0) return col;
  }
  return options[options.length - 1];
}

/** Médio: olha a jogada e a melhor resposta e sorteia entre as boas. */
function chooseMedium(board, moves, random) {
  return pick(createSearch(board, Infinity).root(moves, MEDIUM_DEPTH, MEDIUM_MARGIN), random).col;
}

/** Difícil: aprofunda enquanto couber no teto de nós e fica com a última profundidade completa. */
function chooseHard(board, moves, random) {
  const search = createSearch(board, AI_LIMITS.maxNodes);
  const margin = CELLS - board.free < OPENING_PIECES ? OPENING_MARGIN : 0;
  const maxDepth = Math.min(AI_LIMITS.maxDepth, board.free);
  let order = moves;
  let options = moves.map((col) => ({ col, value: 0 }));
  for (let depth = 1; depth <= maxDepth; depth++) {
    const found = search.root(order, depth, margin);
    if (!found) break;
    options = found;
    const best = found.reduce((a, b) => (b.value > a.value ? b : a));
    if (Math.abs(best.value) >= DECIDED) break;
    order = [best.col, ...moves.filter((col) => col !== best.col)];
  }
  return pick(options, random).col;
}

/**
 * Escolhe a jogada do computador (contracts/quatro-rules.md › Computador): decide só pelo que
 * `viewFor(state, seat)` mostra, com o `random` recebido e sem relógio. Médio e difícil vencem se
 * podem, bloqueiam a ameaça única e não entregam a vitória na casa de cima se há outra coluna.
 */
function choose(state, seat, level, random) {
  const view = rules.viewFor(state, seat);
  if (outcome(view)) return null;
  const board = createBoard(view.cells, seat);
  const free = CENTER_ORDER.filter((col) => board.heights[col] < ROWS);
  const wins = free.filter((col) => board.wins(col, 1));
  if (level === 'facil') return { col: chooseEasy(free, wins, random) };
  if (wins.length) return { col: pick(wins, random) };
  const threats = free.filter((col) => board.wins(col, -1));
  if (threats.length === 1) return { col: threats[0] };
  const safe = free.filter((col) => !handsOver(board, col));
  const moves = safe.length ? safe : free;
  if (moves.length === 1) return { col: moves[0] };
  return { col: level === 'medio' ? chooseMedium(board, moves, random) : chooseHard(board, moves, random) };
}

export const rules = {
  id: 'quatro',
  seats: 2,
  seatLabels: ['Laranja', 'Amarelo'],

  init() {
    return { cells: new Array(CELLS).fill(null), next: 0, moves: 0, last: null, winCells: null };
  },

  turn(state) {
    return outcome(state) ? null : state.next;
  },

  applyMove(state, seat, move) {
    if (outcome(state)) throw new GameError('A partida já terminou.');
    if (seat !== state.next) throw new GameError('Não é a sua vez.');
    const col = move && typeof move === 'object' ? move.col : undefined;
    if (!Number.isInteger(col) || col < 0 || col >= COLS) throw new GameError('Escolha uma coluna da grade.');
    const row = dropRow(state.cells, col);
    if (row < 0) throw new GameError('Coluna cheia.');
    const cells = state.cells.slice();
    cells[row * COLS + col] = seat;
    const last = { col, row };
    return { cells, next: 1 - seat, moves: state.moves + 1, last, winCells: findWinCells(cells, last) };
  },

  outcome,

  legalMoves(state, seat) {
    if (outcome(state) || seat !== state.next) return [];
    const moves = [];
    for (let col = 0; col < COLS; col++) if (state.cells[col] === null) moves.push({ col });
    return moves;
  },

  /** Sem informação oculta: todos veem o mesmo (cópia, para ninguém mexer no estado). */
  viewFor(state) {
    return {
      cells: state.cells.slice(),
      next: state.next,
      moves: state.moves,
      last: state.last ? { col: state.last.col, row: state.last.row } : null,
      winCells: state.winCells ? state.winCells.slice() : null,
    };
  },

  /** Tela "Como jogar" (data-model.md › "Como jogar"). */
  howTo() {
    return [
      'Dois jogadores se revezam soltando uma peça por vez numa grade de 7 colunas e 6 linhas: um com a cor laranja, o outro com a amarela.',
      'Toque numa coluna: a peça cai até a casa livre mais baixa. Coluna cheia não aceita peça.',
      'Vence quem formar primeiro quatro peças da sua cor em linha: na horizontal, na vertical ou na diagonal.',
      'Se as 42 casas forem preenchidas sem ninguém fazer quatro em linha, a partida empata.',
      'A laranja sempre começa. Na revanche, os jogadores trocam de cor, então quem começa inverte.',
    ];
  },

  /** Adversário computador (contracts/quatro-rules.md › Computador). */
  ai: {
    levels: ['facil', 'medio', 'dificil'],
    choose,
  },
};

// ---------- textos para leitores de tela (também usados pelo cliente) ----------

/** "Coluna 4, 2 casas livres" | "Coluna 4, 1 casa livre" | "Coluna 4, cheia" (`col` de 0 a 6). */
export function columnLabel(state, col) {
  const free = dropRow(state.cells, col) + 1;
  if (free === 0) return `Coluna ${col + 1}, cheia`;
  return `Coluna ${col + 1}, ${free} ${free === 1 ? 'casa livre' : 'casas livres'}`;
}

/** "Laranja jogou na coluna 4, linha 2 de baixo para cima." (da última jogada; '' se não houve). */
export function moveAnnouncement(state, seatLabels) {
  if (!state.last) return '';
  const { col, row } = state.last;
  return `${seatLabels[state.cells[row * COLS + col]]} jogou na coluna ${col + 1}, linha ${ROWS - row} de baixo para cima.`;
}

export const meta = {
  id: 'quatro',
  name: 'Quatro em Linha',
  icon: '🟠',
  description: 'Solte peças na grade 7×6 e forme quatro em linha antes do adversário. Mesas simultâneas, escolha do host ou quem ganha fica.',
  minPlayers: 1,
  maxPlayers: 200,
  playersLabel: 'Em duplas por mesa ou contra o computador',
  shortDescription: 'Solte as peças e forme quatro em linha antes do adversário.',
  color: 'mint',
  options: [],
};

export const create = createTurnBasedGame(rules, meta);
