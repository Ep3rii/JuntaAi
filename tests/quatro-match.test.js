// Quatro em Linha na base de partidas (feature 009, T009): três modos, cores, revanche, fila,
// recusas, espectador, encerramento, reconexão (relógio simulado), saída de jogador e carga com
// 8 jogadores em 4 mesas na central real (SC-007). Computador (T020): níveis, placar separado,
// demonstração, jogada de reserva nunca usada e ausência do jogador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Hub } from '../public/core/hub.js';
import * as quatro from '../public/core/games/quatro.js';
import { GameError } from '../public/core/errors.js';
import { QUEUE_NEXT_MS } from '../public/core/match/tables.js';
import { RECONNECT_MS } from '../public/core/match/turn-game.js';
import { DEMO_STEP_MS, THINK_MAX_MS } from '../public/core/match/cpu.js';
import { seeded, setupGame, joinPlayer, leavePlayer, setConnected, host, act, tablesOf, tableOf, seatIds, scoreOf, player, HOST } from './match-fixtures.js';

const { rules } = quatro;

/** Laranja faz quatro na coluna 1. */
const ORANGE_WINS = [0, 1, 0, 1, 0, 1, 0];
/** Amarelo faz quatro na coluna 2. */
const YELLOW_WINS = [0, 1, 0, 1, 0, 1, 6, 1];

/** 42 colunas que enchem a grade sem nenhuma linha (procuradas com semente fixa). */
function drawSequence() {
  const random = seeded(5);
  for (let tries = 0; tries < 5000; tries++) {
    let state = rules.init({});
    const cols = [];
    for (;;) {
      const calm = rules.legalMoves(state, state.next).filter((m) => !rules.applyMove(state, state.next, m).winCells);
      if (!calm.length) break;
      const move = calm[Math.floor(random() * calm.length)];
      cols.push(move.col);
      state = rules.applyMove(state, state.next, move);
    }
    if (cols.length === 42) return cols;
  }
  throw new Error('nenhuma sequência de empate encontrada');
}
const DRAW = drawSequence();

const drop = (game, id, table, col) => act(game, id, 'move', { table, move: { col } });

/** Joga a sequência de colunas na mesa, sempre por quem está na vez. */
function playCols(game, tableId, cols) {
  for (const col of cols) {
    const t = tableOf(game, tableId);
    drop(game, t.seats[t.turn].playerId, tableId, col);
  }
}

/** Primeira rodada de uma sessão: `{ctx, game, id, orange, yellow}` da primeira mesa. */
function start(ids = ['a', 'b'], { mode = 'tables', payload = {}, ...ctxOpts } = {}) {
  const s = setupGame(ids, { create: quatro.create, ...ctxOpts });
  if (mode !== 'tables') host(s.game, 'setMode', { mode });
  host(s.game, 'startRound', payload);
  const [t] = tablesOf(s.game);
  const [orange, yellow] = seatIds(t);
  return { ...s, id: t.id, orange, yellow };
}

const queueIds = (game) => game.view(HOST).queue.map((q) => q.id);

/** A recusa chega como erro 400 com a mensagem exata e não muda a mesa. */
function refused(game, tableId, fn, message) {
  const before = JSON.stringify(tableOf(game, tableId));
  assert.throws(fn, (e) => e instanceof GameError && e.status === 400 && e.message === message);
  assert.equal(JSON.stringify(tableOf(game, tableId)), before, 'a mesa não muda');
}

// ---------- modos ----------

test('mesas simultâneas: 4 jogadores em 2 mesas, grade vazia e Laranja começando', () => {
  const { game } = start(['a', 'b', 'c', 'd']);
  const tables = tablesOf(game);
  assert.equal(tables.length, 2);
  assert.deepEqual(tables.flatMap(seatIds).sort(), ['a', 'b', 'c', 'd']);
  for (const t of tables) {
    assert.deepEqual(t.seats.map((s) => s.label), ['Laranja', 'Amarelo']);
    assert.equal(t.turn, 0);
    assert.deepEqual(t.board, rules.init({}));
  }
});

test('cores sorteadas na primeira partida; o Laranja (next 0) sempre começa', () => {
  const oranges = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const { game, id, orange } = start(['a', 'b'], { random: seeded(seed) });
    assert.equal(tableOf(game, id).board.next, 0);
    oranges.add(orange);
  }
  assert.deepEqual([...oranges].sort(), ['a', 'b']);
});

test('escolha do host: joga a dupla escolhida; vitória com as casas e no placar', () => {
  const { game, id, orange, yellow } = start(['a', 'b', 'c'], { mode: 'host', payload: { pair: ['a', 'c'] } });
  assert.deepEqual([orange, yellow].sort(), ['a', 'c']);
  playCols(game, id, ORANGE_WINS);
  const t = tableOf(game, id);
  const winCells = [14, 21, 28, 35];
  assert.deepEqual(t.outcome, { winner: 0, reason: 'win', detail: { winCells, lines: 1 } });
  assert.deepEqual(t.board.winCells, winCells);
  assert.equal(t.turn, null);
  assert.equal(scoreOf(game, orange).w, 1);
  assert.equal(scoreOf(game, yellow).l, 1);
});

test('grade cheia sem linha: empate para os dois', () => {
  const { game, id, orange, yellow } = start();
  playCols(game, id, DRAW);
  assert.deepEqual(tableOf(game, id).outcome, { winner: null, reason: 'draw', detail: { full: true } });
  for (const p of [orange, yellow]) assert.equal(scoreOf(game, p).d, 1);
});

test('revanche: troca as cores, então quem começou antes não começa', () => {
  const { game, id, orange, yellow } = start();
  playCols(game, id, ORANGE_WINS);
  act(game, yellow, 'rematch', { table: id });
  act(game, orange, 'rematch', { table: id });
  const t = tableOf(game, id);
  assert.deepEqual(seatIds(t), [yellow, orange]);
  assert.equal(t.turn, 0);
  assert.deepEqual(t.board, rules.init({}));
});

test('quem ganha fica: o vencedor, de qualquer cor, fica e o próximo da fila entra', () => {
  for (const [cols, seat] of [[ORANGE_WINS, 0], [YELLOW_WINS, 1]]) {
    const { ctx, game, id, orange, yellow } = start(['a', 'b', 'c', 'd'], { mode: 'queue' });
    const [winner, loser] = seat === 0 ? [orange, yellow] : [yellow, orange];
    playCols(game, id, cols);
    assert.equal(tableOf(game, id).outcome.winner, seat);
    assert.deepEqual(queueIds(game), ['c', 'd', loser]);
    ctx.advance(QUEUE_NEXT_MS);
    const t = tableOf(game, id);
    assert.deepEqual(seatIds(t).sort(), [winner, 'c'].sort());
    assert.deepEqual(t.board, rules.init({}));
    assert.equal(scoreOf(game, winner).w, 1);
  }
});

test('quem ganha fica: o empate manda os dois para o fim da fila', () => {
  const { ctx, game, id, orange, yellow } = start(['a', 'b', 'c', 'd'], { mode: 'queue' });
  playCols(game, id, DRAW);
  assert.deepEqual(queueIds(game), ['c', 'd', orange, yellow]);
  ctx.advance(QUEUE_NEXT_MS);
  assert.deepEqual(seatIds(tableOf(game, id)).sort(), ['c', 'd']);
  assert.deepEqual(queueIds(game), [orange, yellow]);
});

test('quem ganha fica: quem entra na sala durante a partida vai para o fim da fila', () => {
  const { ctx, game, id, yellow } = start(['a', 'b', 'c'], { mode: 'queue' });
  playCols(game, id, [3]);
  joinPlayer(ctx, game, 'e');
  assert.deepEqual(queueIds(game), ['c', 'e']);
  playCols(game, id, [0, 3, 0, 3, 0, 3]); // Laranja fecha a coluna 4
  assert.deepEqual(queueIds(game), ['c', 'e', yellow]);
});

// ---------- recusas ----------

test('recusas chegam como erro 400 com a mensagem e não mudam a mesa', () => {
  const { game, id, orange, yellow } = start();
  refused(game, id, () => drop(game, yellow, id, 3), 'Não é a sua vez.');
  for (const move of [undefined, null, {}, { col: 7 }, { col: -1 }, { col: '3' }, { col: 1.5 }]) {
    refused(game, id, () => act(game, orange, 'move', { table: id, move }), 'Escolha uma coluna da grade.');
  }
  playCols(game, id, [3, 3, 3, 3, 3, 3]);
  refused(game, id, () => drop(game, orange, id, 3), 'Coluna cheia.');
  playCols(game, id, [0, 1, 0, 1, 0, 1, 0]);
  refused(game, id, () => drop(game, yellow, id, 5), 'Esta partida já terminou.'); // a base recusa antes das regras
});

test('jogadas quase simultâneas e toque duplo: só a do assento da vez é aceita', () => {
  const { game, id, orange, yellow } = start();
  refused(game, id, () => drop(game, yellow, id, 2), 'Não é a sua vez.');
  drop(game, orange, id, 2);
  refused(game, id, () => drop(game, orange, id, 2), 'Não é a sua vez.');
  const t = tableOf(game, id);
  assert.equal(t.board.moves, 1);
  assert.deepEqual(t.board.last, { col: 2, row: 5 });
  drop(game, yellow, id, 2);
  assert.deepEqual(tableOf(game, id).board.last, { col: 2, row: 4 });
});

// ---------- espectador, encerramento, reconexão e saída ----------

test('espectador, jogadores e host veem a mesma grade', () => {
  const { game, id, orange, yellow } = start(['a', 'b', 'c'], { mode: 'host', payload: { pair: ['a', 'b'] } });
  playCols(game, id, [3, 3, 2]);
  const boardFor = (viewer) => game.view(viewer).tables.find((t) => t.id === id).board;
  const expected = boardFor(HOST);
  assert.equal(expected.moves, 3);
  for (const p of [orange, yellow, 'c']) assert.deepEqual(boardFor(player(p)), expected, p);
  assert.throws(() => drop(game, 'c', id, 0), GameError, 'quem assiste não joga');
});

test('host encerra no meio: todas as mesas sem resultado e nada no placar', () => {
  const { game } = start(['a', 'b', 'c', 'd']);
  for (const t of tablesOf(game)) playCols(game, t.id, [3, 2]);
  host(game, 'endRound');
  assert.deepEqual(tablesOf(game).map((t) => [t.outcome.winner, t.outcome.reason]), Array(2).fill([null, 'aborted']));
  for (const p of ['a', 'b', 'c', 'd']) {
    const { w, l, d } = scoreOf(game, p);
    assert.equal(w + l + d, 0, p);
  }
});

test('reconexão: volta em menos de 5 min continua; depois, o adversário reivindica', () => {
  const { ctx, game, id, orange, yellow } = start();
  playCols(game, id, [3]);
  setConnected(ctx, game, yellow, false);
  ctx.advance(RECONNECT_MS - 1000);
  assert.equal(tableOf(game, id).claimable, null);
  setConnected(ctx, game, yellow, true);
  ctx.advance(RECONNECT_MS);
  drop(game, yellow, id, 3);
  assert.equal(tableOf(game, id).board.moves, 2, 'a partida continua de onde parou');
  setConnected(ctx, game, yellow, false);
  assert.throws(() => act(game, orange, 'claimWin', { table: id }), GameError);
  ctx.advance(RECONNECT_MS);
  act(game, orange, 'claimWin', { table: id });
  const { outcome } = tableOf(game, id);
  assert.deepEqual([outcome.winner, outcome.reason], [0, 'claimed']);
  assert.equal(scoreOf(game, orange).w, 1);
});

test('jogador sai ou é removido no meio: vitória do adversário por abandono', () => {
  const { ctx, game, id, orange, yellow } = start();
  playCols(game, id, [3, 2]);
  leavePlayer(ctx, game, orange);
  const { outcome } = tableOf(game, id);
  assert.deepEqual([outcome.winner, outcome.reason], [1, 'abandono']);
  assert.equal(scoreOf(game, yellow).w, 1);
});

// ---------- computador (T020; FR-011, FR-016) ----------

const LEVELS = ['facil', 'medio', 'dificil'];
const row = (game, id) => {
  const { w, l, d, vsCpu } = scoreOf(game, id);
  return { pvp: [w, l, d], cpu: [vsCpu.w, vsCpu.l, vsCpu.d] };
};
const cpuTableOf = (game, id) => tablesOf(game).find((t) => t.kind === 'cpu' && seatIds(t).includes(id));

/**
 * Registra cada resposta de `ai.choose`, já conferida como legal. Com resposta legal e síncrona, o
 * `cpu.js` não chega à jogada sorteada de reserva.
 */
function watchChoices(t) {
  const { choose } = rules.ai;
  const choices = [];
  t.mock.method(rules.ai, 'choose', (state, seat, level, random) => {
    const move = choose(state, seat, level, random);
    assert.ok(rules.legalMoves(state, seat).some((m) => m.col === move?.col), `${level}: resposta legal`);
    choices.push({ level, seat, col: move.col });
    return move;
  });
  return choices;
}

/** Joga a mesa até o fim; a cada lance do computador, confere que a peça é a que ele escolheu. */
function playCpuTable(ctx, game, tableId, choices, { wait = THINK_MAX_MS, human = () => 0 } = {}) {
  let cpuMoves = 0;
  for (let guard = 0; guard < 43; guard++) {
    const t = tableOf(game, tableId);
    if (t.outcome) {
      assert.ok(['win', 'draw'].includes(t.outcome.reason));
      return cpuMoves;
    }
    const seat = t.seats[t.turn];
    if (seat.playerId) {
      const legal = rules.legalMoves(t.board, t.turn);
      drop(game, seat.playerId, tableId, legal[Math.floor(human() * legal.length)].col);
      continue;
    }
    const asked = choices.length;
    ctx.advance(wait);
    assert.equal(choices.length, asked + 1, 'uma escolha por lance');
    const { board } = tableOf(game, tableId);
    assert.equal(board.moves, t.board.moves + 1);
    assert.deepEqual(choices.at(-1), { level: seat.cpuLevel, seat: seat.index, col: board.last.col });
    cpuMoves++;
  }
  throw new Error('a partida não terminou');
}

for (const level of LEVELS) {
  test(`sozinho contra o computador (${level}): partidas completas sem jogada de reserva, só em "vs. computador"`, (t) => {
    const choices = watchChoices(t);
    const { ctx, game } = setupGame(['a'], { create: quatro.create });
    act(game, 'a', 'playCpu', { level });
    const { id, seats } = cpuTableOf(game, 'a');
    assert.deepEqual(seats.map((s) => s.cpuLevel).sort(), [level, null].sort());
    const human = seeded(11);
    const starts = [];
    for (const n of [1, 2]) {
      starts.push(seatIds(tableOf(game, id))[0]);
      assert.ok(playCpuTable(ctx, game, id, choices, { human }) >= 3);
      const r = row(game, 'a');
      assert.deepEqual(r.pvp, [0, 0, 0]);
      assert.equal(r.cpu.reduce((x, y) => x + y), n);
      if (n === 1) act(game, 'a', 'rematch', { table: id });
    }
    assert.deepEqual(starts.sort(), ['a', null], 'na revanche, quem começa troca');
    assert.equal(game.view(HOST).scoreboard.length, 1, 'o computador não entra no placar');
  });

  test(`quem sobrou nas mesas simultâneas joga contra o computador (${level})`, (t) => {
    const choices = watchChoices(t);
    const { ctx, game, id, orange, yellow } = start(['a', 'b', 'c']);
    const out = ['a', 'b', 'c'].find((p) => p !== orange && p !== yellow);
    act(game, out, 'playCpu', { level });
    assert.throws(() => act(game, orange, 'playCpu', { level }), GameError, 'quem está jogando não abre outra mesa');
    playCpuTable(ctx, game, cpuTableOf(game, out).id, choices);
    assert.equal(tableOf(game, id).board.moves, 0, 'a mesa entre pessoas não muda');
    playCols(game, id, ORANGE_WINS);
    assert.deepEqual(row(game, orange), { pvp: [1, 0, 0], cpu: [0, 0, 0] });
    assert.deepEqual(row(game, out).pvp, [0, 0, 0]);
    assert.equal(row(game, out).cpu.reduce((x, y) => x + y), 1);
  });

  test(`quem espera na fila joga contra o computador (${level}) até chegar a vez`, (t) => {
    const choices = watchChoices(t);
    const { ctx, game, id } = start(['a', 'b', 'c'], { mode: 'queue' });
    act(game, 'c', 'playCpu', { level });
    const cpuId = cpuTableOf(game, 'c').id;
    assert.deepEqual(queueIds(game), ['c'], 'continua na fila');
    ctx.advance(THINK_MAX_MS);
    if (tableOf(game, cpuId).board.moves === 0) {
      drop(game, 'c', cpuId, 3);
      ctx.advance(THINK_MAX_MS);
    }
    assert.equal(choices.at(-1).level, level, 'o computador jogou');
    playCols(game, id, ORANGE_WINS);
    ctx.advance(QUEUE_NEXT_MS);
    assert.equal(ctx.events('finished').find((e) => e.table === cpuId).outcome.reason, 'aborted');
    assert.ok(seatIds(tableOf(game, id)).includes('c'), 'entrou na mesa da fila');
    assert.deepEqual(row(game, 'c'), { pvp: [0, 0, 0], cpu: [0, 0, 0] });
  });
}

test('demonstração: cada par de níveis joga até o fim, só na visão do host e fora do placar', (t) => {
  const choices = watchChoices(t);
  for (const levels of [['dificil', 'medio'], ['facil', 'dificil'], ['medio', 'facil']]) {
    const { ctx, game } = setupGame(['a', 'b'], { create: quatro.create });
    const score = JSON.stringify(game.view(HOST).scoreboard);
    assert.throws(() => act(game, 'a', 'demo', { levels }), (e) => e instanceof GameError && e.status === 403);
    host(game, 'demo', { levels });
    const [demo] = tablesOf(game);
    assert.equal(demo.kind, 'demo');
    assert.deepEqual(demo.seats.map((s) => s.cpuLevel), levels);
    playCpuTable(ctx, game, demo.id, choices, { wait: DEMO_STEP_MS });
    assert.deepEqual(game.view(player('a')).tables, []);
    assert.equal(ctx.emitted.every((e) => e.to === 'host'), true, 'eventos só para o host');
    assert.equal(JSON.stringify(game.view(HOST).scoreboard), score);
  }
});

test('contra o computador: ausente por mais de 5 min, a partida termina sem resultado no placar', () => {
  const { ctx, game } = setupGame(['a'], { create: quatro.create });
  act(game, 'a', 'playCpu', { level: 'medio' });
  const { id } = cpuTableOf(game, 'a');
  ctx.advance(THINK_MAX_MS);
  drop(game, 'a', id, 3);
  setConnected(ctx, game, 'a', false);
  ctx.advance(RECONNECT_MS - 1);
  assert.equal(tableOf(game, id).outcome, null, 'antes de 5 min a partida espera');
  ctx.advance(1);
  const { winner, reason } = tableOf(game, id).outcome;
  assert.deepEqual([winner, reason], [null, 'aborted']);
  assert.deepEqual(row(game, 'a'), { pvp: [0, 0, 0], cpu: [0, 0, 0] });
});

// ---------- carga (SC-007) ----------

test('8 jogadores em 4 mesas: cada jogada monta e difunde as 9 visões em < 1 s', (t) => {
  const hub = new Hub({ games: { quatro }, random: seeded(7) });
  // Fluxo falso que serializa como o servidor real (SSE envia JSON).
  const stream = () => ({ last: null, close() {}, send(m) { this.last = JSON.parse(JSON.stringify(m)); } });
  const hostStream = stream();
  try {
    hub.attachHost(hostStream);
    const players = Array.from({ length: 8 }, (_, i) => {
      const p = hub.join(`Jogador ${i + 1}`);
      const s = stream();
      hub.attachPlayer(p.pid, s);
      return { p, s };
    });
    hub.startGame('quatro', {});
    hub.action(HOST, 'game', 'setMode', { mode: 'tables' });
    hub.action(HOST, 'game', 'startRound', {});
    const running = () => hub.active.instance.view(HOST).tables.filter((x) => !x.outcome);
    assert.equal(running().length, 4);
    const random = seeded(99);
    const times = [];
    for (let guard = 0; guard < 42 && running().length; guard++) {
      for (const table of running()) {
        const actor = players.find((x) => x.p.id === table.seats[table.turn].playerId).p;
        const legal = rules.legalMoves(table.board, table.turn);
        const move = legal[Math.floor(random() * legal.length)];
        const t0 = performance.now();
        hub.action({ role: 'player', player: actor }, 'game', 'move', { table: table.id, move });
        hub.flush();
        times.push(performance.now() - t0);
        for (const { s } of [{ s: hostStream }, ...players]) {
          const seen = s.last.game.view.tables.find((x) => x.id === table.id);
          assert.equal(seen.board.moves, table.board.moves + 1, 'todos recebem a jogada');
        }
      }
    }
    assert.equal(running().length, 0, 'as 4 partidas terminaram');
    const worst = Math.max(...times);
    assert.ok(worst < 1000, `pior jogada ${worst.toFixed(1)} ms`);
    t.diagnostic(`jogadas=${times.length} pior=${worst.toFixed(2)}ms`);
  } finally {
    hub.close();
  }
});
