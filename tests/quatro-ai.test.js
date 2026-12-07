// Computador do Quatro em Linha (specs/009-quatro-em-linha/contracts/quatro-rules.md › Computador;
// research.md, Decisões 5 e 6). T018: táticas e contrato; T019: séries com semente fixa (SC-004).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, AI_LIMITS } from '../public/core/games/quatro.js';
import { seeded } from './match-fixtures.js';

// ---------- ajudantes ----------

const STRONG = ['medio', 'dificil'];
const SEEDS = 20;

/**
 * Grade a partir de texto, de cima para baixo: L = Laranja (0), A = Amarelo (1), . = vazia. Linhas
 * do topo podem faltar. A vez sai da contagem de peças; recusa peça no ar e contagem impossível.
 */
function grid(...lines) {
  const rows = [...new Array(6 - lines.length).fill('.......'), ...lines];
  const cells = [...rows.join('')].map((ch) => ({ L: 0, A: 1, '.': null })[ch]);
  assert.equal(cells.length, 42);
  assert.ok(cells.every((c, i) => c === null || i >= 35 || cells[i + 7] !== null), 'sem peça no ar');
  const orange = cells.filter((c) => c === 0).length;
  const yellow = cells.filter((c) => c === 1).length;
  assert.ok(orange === yellow || orange === yellow + 1, `peças alternadas (${orange} × ${yellow})`);
  return { cells, next: orange === yellow ? 0 : 1, moves: orange + yellow, last: null, winCells: null };
}

const mirror = (lines) => lines.map((line) => [...line].reverse().join(''));

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const legalCols = (state) => rules.legalMoves(state, state.next).map((m) => m.col);

/** Colunas em que `seat` venceria se jogasse agora (conferidas pelas regras, não pela IA). */
function immediateWins(state, seat) {
  const asSeat = { ...state, next: seat };
  return legalCols(asSeat).filter((col) => rules.applyMove(asSeat, seat, { col }).winCells);
}

/** A jogada dá ao adversário a vitória na casa logo acima? */
function handsOver(state, col) {
  const after = rules.applyMove(state, state.next, { col });
  return immediateWins(after, after.next).includes(col);
}

/** Nome, linhas da grade e coluna certa; cada caso roda também espelhado. */
function eachPosition(list, fn) {
  for (const [name, lines, col] of list) {
    fn(name, deepFreeze(grid(...lines)), col);
    fn(`${name} (espelhada)`, deepFreeze(grid(...mirror(lines))), 6 - col);
  }
}

// O espelho troca a diagonal ↗ pela ↘ e a borda esquerda pela direita.
const WIN_POSITIONS = [
  ['horizontal na borda', ['A......', 'LLL.AA.'], 3],
  ['horizontal com a casa do meio vazia', ['LL.L...', 'ALALAAA'], 2],
  ['vertical na borda', ['L......', 'L.....A', 'L..A..A'], 0],
  ['vertical até o topo', ['......L', '......L', '......L', '......A', 'A.....A'], 6],
  ['diagonal, casa de cima', ['..LA...', '.LAL...', 'LALA..A'], 3],
  ['diagonal, casa de baixo na borda', ['...L...', '..LA...', '.LAL...', '.ALA..A'], 0],
];

const BLOCK_POSITIONS = [
  ['horizontal na borda', ['LLL.A.A'], 3],
  ['horizontal com a casa do meio vazia', ['LL.LA.A'], 2],
  ['vertical na borda', ['L......', 'L......', 'L.A...A'], 0],
  ['vertical até o topo', ['......L', '......L', '......L', '......A', '......A'], 6],
  ['diagonal, casa de cima', ['..LA...', '.LAL...', 'LALA...'], 3],
  ['diagonal, casa de baixo na borda', ['...L...', '..LA...', '.LAL...', '.ALA...'], 0],
];

const BOTH_POSITIONS = [
  ['vence na vertical com ameaça horizontal em outra coluna', ['L......', 'L......', 'LAAA...'], 0],
  ['vence na horizontal com ameaça vertical em outra coluna', ['......A', '......A', 'LLL...A'], 3],
];

/** Aqui a coluna é a que entrega a vitória ao adversário. */
const HANDS_POSITIONS = [
  ['horizontal na segunda linha', ['..L....', 'AAA....', 'LAL..L.'], 3],
  ['diagonal na segunda linha', ['...A...', '..AL...', '..LAL..', 'A.ALL..'], 1],
];

// ---------- T018: táticas ----------

test('ai: três níveis e limites de busca registrados (research.md, Decisão 5 › Valores finais)', () => {
  assert.deepEqual(rules.ai.levels, ['facil', 'medio', 'dificil']);
  assert.deepEqual({ ...AI_LIMITS }, { maxDepth: 8, maxNodes: 150000 });
});

test('ai: médio e difícil completam a vitória imediata (100%)', () => {
  eachPosition(WIN_POSITIONS, (name, state, col) => {
    assert.deepEqual(immediateWins(state, state.next), [col], `posição: ${name}`);
    for (const level of STRONG) {
      for (let seed = 0; seed < SEEDS; seed++) {
        assert.deepEqual(rules.ai.choose(state, state.next, level, seeded(seed)), { col }, `${level}: ${name}`);
      }
    }
  });
});

test('ai: médio e difícil bloqueiam a ameaça única (100%)', () => {
  eachPosition(BLOCK_POSITIONS, (name, state, col) => {
    assert.deepEqual(immediateWins(state, state.next), [], `posição sem vitória própria: ${name}`);
    assert.deepEqual(immediateWins(state, 1 - state.next), [col], `posição com uma ameaça: ${name}`);
    for (const level of STRONG) {
      for (let seed = 0; seed < SEEDS; seed++) {
        assert.deepEqual(rules.ai.choose(state, state.next, level, seeded(seed)), { col }, `${level}: ${name}`);
      }
    }
  });
});

test('ai: com vitória própria e ameaça do adversário, médio e difícil vencem', () => {
  eachPosition(BOTH_POSITIONS, (name, state, col) => {
    assert.deepEqual(immediateWins(state, state.next), [col], `posição: ${name}`);
    const threats = immediateWins(state, 1 - state.next);
    assert.ok(threats.length === 1 && threats[0] !== col, `posição com ameaça em outra coluna: ${name}`);
    for (const level of STRONG) {
      for (let seed = 0; seed < SEEDS; seed++) {
        assert.deepEqual(rules.ai.choose(state, state.next, level, seeded(seed)), { col }, `${level}: ${name}`);
      }
    }
  });
});

test('ai: médio e difícil não entregam a vitória na casa de cima quando há outra coluna', () => {
  eachPosition(HANDS_POSITIONS, (name, state, col) => {
    assert.deepEqual(immediateWins(state, state.next), [], `posição: ${name}`);
    assert.deepEqual(immediateWins(state, 1 - state.next), [], `posição sem ameaça: ${name}`);
    assert.ok(handsOver(state, col), `a coluna entrega: ${name}`);
    for (const level of STRONG) {
      for (let seed = 0; seed < SEEDS; seed++) {
        assert.notEqual(rules.ai.choose(state, state.next, level, seeded(seed)).col, col, `${level}: ${name}`);
      }
    }
  });
});

test('ai: as mesmas táticas em posições sorteadas', () => {
  const random = seeded(90);
  const seen = { win: 0, block: 0, hands: 0 };
  for (let i = 0; i < 1500; i++) {
    let state = rules.init({});
    const target = 6 + Math.floor(random() * 34);
    while (state.moves < target && !rules.outcome(state)) {
      const cols = legalCols(state);
      state = rules.applyMove(state, state.next, { col: cols[Math.floor(random() * cols.length)] });
    }
    if (rules.outcome(state)) continue;
    const cols = legalCols(state);
    const wins = immediateWins(state, state.next);
    const threats = immediateWins(state, 1 - state.next);
    const safe = cols.filter((col) => !handsOver(state, col));
    let allowed = cols;
    if (wins.length) {
      allowed = wins;
      seen.win++;
    } else if (threats.length === 1) {
      allowed = threats;
      seen.block++;
    } else if (safe.length && safe.length < cols.length) {
      allowed = safe;
      seen.hands++;
    }
    for (const level of i % 5 === 0 ? STRONG : ['medio']) {
      const { col } = rules.ai.choose(state, state.next, level, random);
      assert.ok(allowed.includes(col), `${level} jogou ${col}, esperado ${allowed} em ${JSON.stringify(state.cells)}`);
    }
  }
  assert.ok(seen.win > 10 && seen.block > 10 && seen.hands > 10, JSON.stringify(seen));
});

test('ai: difícil acha a vitória forçada (três abertas na horizontal)', () => {
  const state = deepFreeze(grid('..AA...', '..LL...'));
  for (let seed = 0; seed < SEEDS; seed++) {
    const { col } = rules.ai.choose(state, 0, 'dificil', seeded(seed));
    const after = rules.applyMove(state, 0, { col });
    assert.equal(immediateWins(after, 0).length, 2, `coluna ${col} cria duas ameaças`);
  }
});

test('ai: fácil completa a vitória em 40–60% e só bloqueia por acaso', () => {
  const trials = 1000;
  const random = seeded(77);
  const count = (state, col) => {
    let hits = 0;
    for (let i = 0; i < trials; i++) if (rules.ai.choose(state, state.next, 'facil', random).col === col) hits++;
    return hits / trials;
  };
  eachPosition(WIN_POSITIONS, (name, state, col) => {
    const rate = count(state, col);
    assert.ok(rate >= 0.4 && rate <= 0.6, `${name}: completou ${rate}`);
  });
  eachPosition(BLOCK_POSITIONS, (name, state, col) => {
    const rate = count(state, col);
    assert.ok(rate > 0 && rate < 0.4, `${name}: bloqueou ${rate}`);
  });
});

// ---------- T018: contrato ----------

test('ai: partida terminada devolve null (vitória e grade cheia)', () => {
  let won = rules.init({});
  for (const col of [0, 1, 0, 1, 0, 1, 0]) won = rules.applyMove(won, won.next, { col });
  let full = grid('AALAL.L', 'LALALAL', 'ALALALA', 'ALALALA', 'LALALAL', 'LALALAL');
  full = rules.applyMove(full, full.next, { col: 5 });
  assert.equal(rules.outcome(full).reason, 'draw');
  for (const level of rules.ai.levels) {
    for (const state of [won, full]) {
      for (const seat of [0, 1]) assert.equal(rules.ai.choose(state, seat, level, seeded(1)), null, level);
    }
  }
});

test('ai: só {col} legal, sem mudar o estado; mesma jogada pela visão e com os mesmos sorteios', () => {
  for (const level of rules.ai.levels) {
    const random = seeded(31);
    let state = deepFreeze(rules.init({}));
    while (!rules.outcome(state)) {
      const seat = state.next;
      const seed = Math.floor(random() * 1e6);
      const move = rules.ai.choose(state, seat, level, seeded(seed));
      assert.deepEqual(Object.keys(move), ['col']);
      assert.ok(legalCols(state).includes(move.col), `${level}: coluna ${move.col}`);
      assert.deepEqual(rules.ai.choose(rules.viewFor(state, seat), seat, level, seeded(seed)), move, level);
      state = deepFreeze(rules.applyMove(state, seat, move));
    }
  }
});

// ---------- T019: séries com semente fixa ----------

/** Maior duração de `ai.choose` por nível, em todas as séries do arquivo. */
const slowest = { facil: 0, medio: 0, dificil: 0 };

/**
 * Uma partida (`levels[i]` no assento i). Jogada fora de `legalMoves` falha o teste: a jogada de
 * reserva do `cpu.js` nunca seria usada.
 */
function playGame(levels, random) {
  let state = rules.init({});
  const cols = [];
  while (!rules.outcome(state)) {
    const seat = rules.turn(state);
    const level = levels[seat];
    const t0 = performance.now();
    const move = rules.ai.choose(state, seat, level, random);
    slowest[level] = Math.max(slowest[level], performance.now() - t0);
    assert.ok(move && legalCols(state).includes(move.col), `${level}: jogada ilegal ${JSON.stringify(move)}`);
    cols.push(move.col);
    state = rules.applyMove(state, seat, move);
  }
  return { winner: rules.outcome(state).winner, line: cols.join('') };
}

/** N partidas; os níveis trocam de assento a cada uma. `wins[0]` é de `a`, `wins[1]`, de `b`. */
function series(a, b, n, seed) {
  const random = seeded(seed);
  const wins = [0, 0];
  for (let i = 0; i < n; i++) {
    const swapped = i % 2;
    const { winner } = playGame(swapped ? [b, a] : [a, b], random);
    if (winner !== null) wins[swapped ? 1 - winner : winner]++;
  }
  return { wins, decided: wins[0] + wins[1] };
}

for (const [strong, weak, n, seed] of [
  ['medio', 'facil', 200, 2024],
  ['dificil', 'medio', 40, 7],
  ['dificil', 'facil', 40, 99],
]) {
  test(`ai: ${strong} × ${weak} — ${strong} vence ≥ 70% das decididas (N = ${n})`, (t) => {
    const { wins, decided } = series(strong, weak, n, seed);
    t.diagnostic(`${strong} ${wins[0]} × ${wins[1]} ${weak}, ${n - decided} empates`);
    assert.ok(decided > 0, 'há partidas decididas');
    assert.ok(wins[0] / decided >= 0.7, `${strong} venceu ${wins[0]} de ${decided}`);
  });
}

test('ai: fácil × fácil — vitórias dos dois assentos (N = 100)', () => {
  const random = seeded(3);
  const wins = [0, 0];
  for (let i = 0; i < 100; i++) {
    const { winner } = playGame(['facil', 'facil'], random);
    if (winner !== null) wins[winner]++;
  }
  assert.ok(wins[0] > 0 && wins[1] > 0, `vitórias por assento: ${wins}`);
});

for (const [level, games, min] of [['medio', 20, 10], ['dificil', 10, 3]]) {
  test(`ai: variedade — ${games} partidas ${level} × ${level} com ≥ ${min} sequências distintas`, (t) => {
    const lines = new Set();
    for (let seed = 1; seed <= games; seed++) lines.add(playGame([level, level], seeded(seed * 1009)).line);
    t.diagnostic(`${lines.size} sequências distintas`);
    assert.ok(lines.size >= min, `${lines.size} sequências distintas`);
  });
}

test('ai: nenhuma escolha das séries passa de 1 100 ms (meta do difícil: ≤ 300 ms)', (t) => {
  t.diagnostic(`maior ai.choose (ms): ${JSON.stringify(slowest, (k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))}`);
  assert.ok(slowest.dificil > 0, 'as séries rodaram');
  for (const [level, ms] of Object.entries(slowest)) assert.ok(ms < 2000 - 900, `${level}: ${ms.toFixed(1)} ms`);
});
