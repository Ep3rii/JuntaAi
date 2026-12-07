// Quatro em Linha — regras (specs/009-quatro-em-linha/contracts/quatro-rules.md; data-model.md).
// T003: estado, gravidade, recusas (SC-002), vitória/empate e peças destacadas (SC-003);
// T004: textos para leitores de tela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, COLS, ROWS, CELLS, CONNECT, DIRECTIONS, columnLabel, moveAnnouncement } from '../public/core/games/quatro.js';
import { GameError } from '../public/core/errors.js';
import { seeded } from './match-fixtures.js';

// ---------- ajudantes ----------

const at = (row, col) => row * 7 + col;

/** As 69 janelas de 4 casas, montadas sem usar o módulo (conferência independente). */
const WINDOWS = [];
for (let row = 0; row < 6; row++) {
  for (let col = 0; col < 7; col++) {
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const endRow = row + 3 * dr;
      const endCol = col + 3 * dc;
      if (endRow > 5 || endCol < 0 || endCol > 6) continue;
      WINDOWS.push([0, 1, 2, 3].map((k) => at(row + k * dr, col + k * dc)));
    }
  }
}

/** Casas de todas as janelas de uma só cor (união ordenada), ou null. */
function alignedCells(cells) {
  const found = new Set();
  for (const w of WINDOWS) {
    if (cells[w[0]] !== null && w.every((i) => cells[i] === cells[w[0]])) w.forEach((i) => found.add(i));
  }
  return found.size ? [...found].sort((a, b) => a - b) : null;
}

const obeysGravity = (cells) => cells.every((c, i) => c === null || i >= 35 || cells[i + 7] !== null);

/** Estado em andamento com estas casas; recusa posição impossível (peça no ar ou linha pronta). */
function stateOf(cells, next) {
  assert.ok(obeysGravity(cells), 'posição de teste sem peça no ar');
  assert.equal(alignedCells(cells), null, 'posição de teste sem linha pronta');
  return { cells, next, moves: cells.filter((c) => c !== null).length, last: null, winCells: null };
}

/**
 * Grade a partir de texto, de cima para baixo: L = Laranja (0), A = Amarelo (1), . = vazia. Linhas
 * do topo podem faltar. A vez sai da contagem de peças.
 */
function grid(...lines) {
  const rows = [...new Array(6 - lines.length).fill('.......'), ...lines];
  const cells = [...rows.join('')].map((ch) => ({ L: 0, A: 1, '.': null })[ch]);
  assert.equal(cells.length, 42);
  const orange = cells.filter((c) => c === 0).length;
  const yellow = cells.filter((c) => c === 1).length;
  assert.ok(orange === yellow || orange === yellow + 1, `peças alternadas (${orange} × ${yellow})`);
  return stateOf(cells, orange === yellow ? 0 : 1);
}

/** Joga uma sequência de colunas a partir da grade vazia, alternando os assentos. */
function play(cols) {
  let state = rules.init({});
  for (const col of cols) state = rules.applyMove(state, rules.turn(state), { col });
  return state;
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Confere que `fn` lança GameError com a mensagem exata (pt-BR). */
function refuses(fn, message) {
  assert.throws(fn, (e) => e instanceof GameError && e.status === 400 && e.message === message);
}

const FINISHED = 'A partida já terminou.';
const NOT_YOUR_TURN = 'Não é a sua vez.';
const BAD_COLUMN = 'Escolha uma coluna da grade.';
const FULL_COLUMN = 'Coluna cheia.';

const wonState = () => play([0, 1, 0, 1, 0, 1, 0]);
const beforeDraw = () => grid('AALAL.L', 'LALALAL', 'ALALALA', 'ALALALA', 'LALALAL', 'LALALAL');

// ---------- constantes e estado inicial ----------

test('constantes: 7 colunas, 6 linhas, 42 casas, 4 em linha, 4 direções', () => {
  assert.equal(COLS, 7);
  assert.equal(ROWS, 6);
  assert.equal(CELLS, 42);
  assert.equal(CONNECT, 4);
  assert.deepEqual(DIRECTIONS.map((d) => [...d]), [[0, 1], [1, 0], [1, 1], [1, -1]]);
});

test('init: grade vazia, Laranja (assento 0) começa, sem sorteio', () => {
  const noDraw = () => assert.fail('init não sorteia');
  const s = rules.init({}, noDraw);
  assert.deepEqual(s, { cells: new Array(42).fill(null), next: 0, moves: 0, last: null, winCells: null });
  assert.equal(rules.id, 'quatro');
  assert.equal(rules.seats, 2);
  assert.deepEqual(rules.seatLabels, ['Laranja', 'Amarelo']);
  assert.equal(rules.turn(s), 0);
  assert.equal(rules.outcome(s), null);
});

// ---------- gravidade ----------

test('gravidade: a peça ocupa a casa livre mais baixa da coluna', () => {
  let s = rules.init({});
  for (let k = 0; k < 6; k++) {
    const seat = k % 2;
    s = rules.applyMove(s, seat, { col: 4 });
    assert.equal(s.cells[at(5 - k, 4)], seat);
    assert.deepEqual(s.last, { col: 4, row: 5 - k });
    assert.equal(s.moves, k + 1);
    assert.equal(s.next, 1 - seat);
    assert.equal(rules.turn(s), 1 - seat);
    assert.equal(s.winCells, null);
    assert.equal(s.cells.filter((c) => c !== null).length, k + 1, 'nenhuma outra casa muda');
  }
  const bottom = play([0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(bottom.cells.slice(35), [0, 1, 0, 1, 0, 1, 0]);
});

// ---------- recusas (SC-002) ----------

test('coluna ausente, não inteira ou fora de 0..6 é recusada', () => {
  const s = rules.init({});
  const bad = [undefined, null, 3, '3', {}, { cell: 3 }, { col: undefined }, { col: null }, { col: '3' }, { col: 1.5 }, { col: NaN }, { col: Infinity }, { col: [3] }, { col: -1 }, { col: 7 }, { col: 42 }];
  for (const move of bad) refuses(() => rules.applyMove(s, 0, move), BAD_COLUMN);
});

test('coluna cheia é recusada e a vez não muda', () => {
  const s = deepFreeze(play([2, 2, 2, 2, 2, 2]));
  refuses(() => rules.applyMove(s, 0, { col: 2 }), FULL_COLUMN);
  assert.equal(rules.turn(s), 0);
  assert.doesNotThrow(() => rules.applyMove(s, 0, { col: 3 }));
});

test('fora da vez é recusado; dois toques seguidos: o segundo é "Não é a sua vez."', () => {
  const s = rules.init({});
  refuses(() => rules.applyMove(s, 1, { col: 0 }), NOT_YOUR_TURN);
  refuses(() => rules.applyMove(s, null, { col: 0 }), NOT_YOUR_TURN);
  const once = rules.applyMove(s, 0, { col: 3 });
  refuses(() => rules.applyMove(once, 0, { col: 3 }), NOT_YOUR_TURN);
  // O primeiro toque encheu a coluna: ainda assim o segundo é "fora da vez", não "coluna cheia".
  const filled = play([3, 3, 3, 3, 3, 3]);
  refuses(() => rules.applyMove(filled, 1, { col: 3 }), NOT_YOUR_TURN);
});

test('ordem da validação: terminada, vez, coluna válida, coluna cheia', () => {
  const won = wonState();
  for (const seat of [0, 1]) {
    for (const move of [{ col: 5 }, { col: 9 }, null]) refuses(() => rules.applyMove(won, seat, move), FINISHED);
  }
  const before = beforeDraw();
  const draw = rules.applyMove(before, 1, { col: 5 });
  refuses(() => rules.applyMove(draw, draw.next, { col: 0 }), FINISHED);
  refuses(() => rules.applyMove(rules.init({}), 1, { col: 9 }), NOT_YOUR_TURN);
  refuses(() => rules.applyMove(before, 1, { col: 7 }), BAD_COLUMN);
  refuses(() => rules.applyMove(before, 1, { col: 0 }), FULL_COLUMN);
});

// ---------- vitória (SC-003) ----------

/** Cada caso: grade antes da jogada, coluna jogada, peças destacadas e direções com linha. */
const WINS = [
  ['horizontal na borda esquerda', grid('AAA....', 'LLL....'), 3, [35, 36, 37, 38], 1],
  ['horizontal na borda direita', grid('....AAA', '....LLL'), 3, [38, 39, 40, 41], 1],
  ['horizontal do Amarelo na segunda linha', grid('AAA....', 'LLAL.LL'), 3, [28, 29, 30, 31], 1],
  ['vertical na borda direita', grid('A.....L', 'A.....L', 'A.....L'), 6, [20, 27, 34, 41], 1],
  ['diagonal que desce para a direita', grid('AL.....', 'LAL....', 'AAAL..L'), 0, [14, 22, 30, 38], 1],
  ['diagonal que sobe para a direita', grid('.....LA', '....LAL', 'L..LAAA'), 6, [20, 26, 32, 38], 1],
  ['cinco em linha', grid('AA.AA..', 'LL.LL..'), 2, [35, 36, 37, 38, 39], 1],
  ['sete em linha', grid('AAA.AAA', 'LLL.LLL'), 3, [35, 36, 37, 38, 39, 40, 41], 1],
  ['linha dupla (horizontal e diagonal)', grid('L......', 'AL.....', 'AAL...A', 'LLL..AA'), 3, [14, 22, 30, 35, 36, 37, 38], 2],
  ['linha tripla (horizontal e as duas diagonais)', grid('L.....L', 'AL...LA', 'AAL.LAA', 'LLL.AAA'), 3, [14, 20, 22, 26, 30, 32, 35, 36, 37, 38], 3],
];

for (const [name, before, col, winCells, lines] of WINS) {
  test(`vitória: ${name}`, () => {
    const seat = before.next;
    assert.equal(rules.outcome(before), null);
    const s = rules.applyMove(before, seat, { col });
    assert.deepEqual(s.winCells, winCells);
    assert.deepEqual(rules.outcome(s), { winner: seat, reason: 'win', detail: { winCells, lines } });
    assert.equal(rules.turn(s), null, 'ninguém mais joga');
    assert.deepEqual(rules.legalMoves(s, 0), []);
    assert.deepEqual(rules.legalMoves(s, 1), []);
  });
}

test('vitória em cada uma das 69 janelas de 4 casas, para as duas cores', () => {
  assert.equal(WINDOWS.length, 69);
  // Apoio sob a janela: padrão sem mais de duas peças iguais seguidas em nenhuma direção.
  const filler = (i, phase) => (Math.floor(Math.floor(i / 7) / 2) + (i % 7) + phase) % 2;
  for (const seat of [0, 1]) {
    for (const w of WINDOWS) {
      let tested = 0;
      for (const phase of [0, 1]) {
        const full = new Array(42).fill(null);
        for (const top of w) for (let i = top + 7; i < 42; i += 7) full[i] = filler(i, phase);
        for (const i of w) full[i] = seat;
        for (const lastCell of w) {
          if (lastCell >= 7 && full[lastCell - 7] !== null) continue; // não é o topo da coluna
          const cells = full.slice();
          cells[lastCell] = null;
          if (alignedCells(cells)) continue; // o apoio já fechava uma linha
          const s = rules.applyMove(stateOf(cells, seat), seat, { col: lastCell % 7 });
          assert.deepEqual(s.winCells, alignedCells(full), `janela ${w}, última ${lastCell}`);
          assert.ok(w.every((i) => s.winCells.includes(i)));
          assert.equal(rules.outcome(s).winner, seat);
          tested++;
        }
      }
      assert.ok(tested > 0, `janela ${w} testada para o assento ${seat}`);
    }
  }
});

test('três em linha e linha que dá a volta na borda não vencem', () => {
  assert.equal(rules.outcome(play([0, 0, 1, 1, 2])), null);
  // Casas 33, 34, 35 e 36 são seguidas no vetor, mas ficam em linhas diferentes da grade.
  const before = grid('.....LL', 'L....AA');
  const s = rules.applyMove({ ...before, next: 0 }, 0, { col: 1 });
  assert.deepEqual([33, 34, 35, 36].map((i) => s.cells[i]), [0, 0, 0, 0]);
  assert.equal(s.winCells, null);
  assert.equal(rules.outcome(s), null);
});

// ---------- empate e 42ª peça ----------

test('42ª peça sem linha: empate com a grade cheia', () => {
  const before = beforeDraw();
  assert.equal(before.moves, 41);
  assert.equal(rules.outcome(before), null);
  const s = rules.applyMove(before, 1, { col: 5 });
  assert.equal(s.moves, 42);
  assert.equal(s.winCells, null);
  assert.deepEqual(rules.outcome(s), { winner: null, reason: 'draw', detail: { full: true } });
  assert.equal(rules.turn(s), null);
  assert.deepEqual(rules.legalMoves(s, s.next), []);
});

test('42ª peça que forma linha é vitória, não empate', () => {
  const before = grid('LLAAA.L', 'LALALAL', 'ALALALA', 'ALALALA', 'LALALAL', 'LALALAL');
  const s = rules.applyMove(before, 1, { col: 5 });
  assert.equal(s.moves, 42);
  assert.deepEqual(rules.outcome(s), { winner: 1, reason: 'win', detail: { winCells: [2, 3, 4, 5], lines: 1 } });
});

// ---------- imutabilidade, jogadas legais e visão ----------

test('applyMove não muda o estado recebido (aceita ou recusa) e não usa sorteio', (t) => {
  t.mock.method(Math, 'random', () => assert.fail('applyMove não sorteia'));
  const s = deepFreeze(play([3, 3, 3, 3, 3, 3, 0]));
  const snapshot = structuredClone(s);
  const next = rules.applyMove(s, 1, deepFreeze({ col: 0 }));
  assert.notEqual(next, s);
  assert.notEqual(next.cells, s.cells);
  refuses(() => rules.applyMove(s, 1, { col: 3 }), FULL_COLUMN);
  refuses(() => rules.applyMove(s, 0, { col: 1 }), NOT_YOUR_TURN);
  refuses(() => rules.applyMove(s, 1, { col: 8 }), BAD_COLUMN);
  assert.deepEqual(s, snapshot);
});

test('outcome devolve cópia das peças destacadas', () => {
  const won = wonState();
  const snapshot = structuredClone(won);
  rules.outcome(won).detail.winCells.push(99);
  assert.deepEqual(won, snapshot);
});

test('legalMoves: colunas livres da esquerda para a direita, só para quem está na vez', () => {
  assert.deepEqual(rules.legalMoves(rules.init({}), 0), [0, 1, 2, 3, 4, 5, 6].map((col) => ({ col })));
  assert.deepEqual(rules.legalMoves(rules.init({}), 1), []);
  assert.deepEqual(rules.legalMoves(rules.init({}), null), []);
  assert.deepEqual(rules.legalMoves(play([2, 2, 2, 2, 2, 2]), 0), [0, 1, 3, 4, 5, 6].map((col) => ({ col })));
});

test('200 posições aleatórias: legalMoves × applyMove, gravidade, peças e linhas coerentes', () => {
  const random = seeded(909);
  let positions = 0;
  let fullColumns = 0;
  let finished = 0;
  while (positions < 200) {
    let s = rules.init({});
    for (;;) {
      positions++;
      for (const seat of [0, 1]) {
        const legal = rules.legalMoves(s, seat).map((m) => m.col);
        const accepted = [];
        for (let col = 0; col < 7; col++) {
          try {
            rules.applyMove(s, seat, { col });
            accepted.push(col);
          } catch (e) {
            assert.ok(e instanceof GameError);
            if (e.message === FULL_COLUMN) fullColumns++;
          }
        }
        assert.deepEqual(legal, accepted);
      }
      assert.ok(obeysGravity(s.cells));
      assert.equal(s.moves, s.cells.filter((c) => c !== null).length);
      assert.deepEqual(s.winCells, alignedCells(s.cells));
      if (rules.outcome(s)) {
        finished++;
        break;
      }
      const moves = rules.legalMoves(s, s.next);
      s = rules.applyMove(s, s.next, moves[Math.floor(random() * moves.length)]);
    }
  }
  assert.ok(finished > 0 && fullColumns > 0, 'a amostra inclui fim de partida e coluna cheia');
});

test('viewFor: igual para os dois assentos e espectadores, sempre cópia', () => {
  for (const state of [rules.init({}), play([3, 3, 0]), wonState()]) {
    const snapshot = structuredClone(state);
    for (const seat of [0, 1, null]) {
      const v = rules.viewFor(state, seat);
      assert.deepEqual(v, snapshot);
      v.cells[0] = 1;
      v.next = 9;
      if (v.last) v.last.col = 9;
      if (v.winCells) v.winCells.push(99);
      assert.deepEqual(state, snapshot, 'mexer na visão não altera o estado');
    }
  }
});

// ---------- textos para leitores de tela (T004; research.md Decisão 11) ----------

test('columnLabel: número da coluna na tela e casas livres', () => {
  assert.equal(columnLabel(rules.init({}), 0), 'Coluna 1, 6 casas livres');
  assert.equal(columnLabel(rules.init({}), 6), 'Coluna 7, 6 casas livres');
  assert.equal(columnLabel(play([3, 3, 3, 3]), 3), 'Coluna 4, 2 casas livres');
  assert.equal(columnLabel(play([3, 3, 3, 3, 3]), 3), 'Coluna 4, 1 casa livre');
  assert.equal(columnLabel(play([3, 3, 3, 3, 3, 3]), 3), 'Coluna 4, cheia');
  assert.equal(columnLabel(rules.viewFor(play([3, 3, 3, 3]), null), 3), 'Coluna 4, 2 casas livres');
});

test('moveAnnouncement: quem jogou, coluna e linha contada de baixo', () => {
  const say = (s) => moveAnnouncement(s, rules.seatLabels);
  assert.equal(say(rules.init({})), '', 'sem jogada, nada a anunciar');
  assert.equal(say(play([0])), 'Laranja jogou na coluna 1, linha 1 de baixo para cima.');
  assert.equal(say(play([0, 3, 3])), 'Laranja jogou na coluna 4, linha 2 de baixo para cima.');
  assert.equal(say(play([6, 6, 6, 6, 6, 6])), 'Amarelo jogou na coluna 7, linha 6 de baixo para cima.');
  assert.equal(say(wonState()), 'Laranja jogou na coluna 1, linha 4 de baixo para cima.', 'também na jogada que vence');
});

// ---------- "Como jogar" (T028; FR-022; data-model.md › "Como jogar") ----------

test('howTo: cinco tópicos curtos em pt-BR, com as regras essenciais', () => {
  const topics = rules.howTo({});
  assert.equal(topics.length, 5);
  for (const t of topics) assert.ok(t === t.trim() && t.endsWith('.') && t.length <= 200, `tópico curto: "${t}"`);
  const [turns, gravity, win, draw, first] = topics;
  assert.match(turns, /uma peça por vez.*7 colunas e 6 linhas.*laranja.*amarela/);
  assert.match(gravity, /Toque numa coluna.*cai até a casa livre mais baixa.*Coluna cheia não aceita peça/);
  assert.match(win, /quatro peças.*em linha.*horizontal.*vertical.*diagonal/);
  assert.match(draw, /42 casas.*empata/);
  assert.match(first, /laranja sempre começa.*revanche.*trocam de cor/);
});

test('howTo: aceita opções ausentes e devolve uma lista nova a cada chamada', () => {
  assert.deepEqual(rules.howTo(), rules.howTo({}));
  rules.howTo().push('mexido');
  assert.equal(rules.howTo().length, 5);
});
