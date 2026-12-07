// Interface de mesas (public/js/match-ui.js): funções puras usadas pela tela.
// Rótulos estáveis das mesas e revanche pendente fora da mesa atual do jogador.
import test from 'node:test';
import assert from 'node:assert/strict';

// picker.js lê descritores de HTMLSelectElement ao carregar; no Node basta um esqueleto.
globalThis.HTMLSelectElement ??= class HTMLSelectElement {};
const { createTableLabeler, pendingRematchTable, hasBoard, outcomeText, isWinner } = await import('../public/js/match-ui.js');

const t = (id, kind = 'pvp') => ({ id, kind });

test('rótulos: numeração estável na rodada, mesmo quando mesas saem ou entram', () => {
  const labels = createTableLabeler();
  let map = labels({ round: 1, tables: [t('a'), t('b'), t('c')] });
  assert.equal(map.get('a'), 'Mesa 1');
  assert.equal(map.get('b'), 'Mesa 2');
  assert.equal(map.get('c'), 'Mesa 3');
  // A mesa "a" saiu (ex.: partida contra o computador trocada) e uma nova entrou.
  map = labels({ round: 1, tables: [t('b'), t('c'), t('d', 'cpu')] });
  assert.equal(map.get('b'), 'Mesa 2');
  assert.equal(map.get('c'), 'Mesa 3');
  assert.equal(map.get('d'), 'Mesa 4');
});

test('rótulos: demonstração à parte e recomeço a cada rodada', () => {
  const labels = createTableLabeler();
  let map = labels({ round: 1, tables: [t('x', 'demo'), t('a'), t('b')] });
  assert.equal(map.get('x'), 'Demonstração');
  assert.equal(map.get('a'), 'Mesa 1');
  assert.equal(map.get('b'), 'Mesa 2');
  map = labels({ round: 2, tables: [t('x', 'demo'), t('c'), t('d')] });
  assert.equal(map.get('x'), 'Demonstração');
  assert.equal(map.get('c'), 'Mesa 1');
  assert.equal(map.get('d'), 'Mesa 2');
});

const seat = (index, playerId, extra = {}) => ({ index, label: index ? 'O' : 'X', playerId, cpuLevel: null, name: playerId, connected: true, ...extra });
const finished = (id, ids, rematch, extra = {}) => ({
  id,
  kind: 'pvp',
  seats: ids.map((p, i) => seat(i, p)),
  turn: null,
  board: { cells: [] },
  outcome: { winner: 0, reason: 'line' },
  rematch,
  ...extra,
});

test('revanche pendente: mesa terminada em que o adversário pediu revanche, fora da mesa atual', () => {
  const t1 = finished('t1', ['ana', 'bia'], ['bia']);
  const cpu = { id: 't2', kind: 'cpu', seats: [seat(0, 'ana'), seat(1, null, { cpuLevel: 'facil' })], turn: 0, board: { cells: [] }, outcome: null, rematch: [] };
  const view = { mode: 'tables', tables: [t1, cpu], me: { table: 't2', seat: 0 } };
  assert.equal(pendingRematchTable(view, 'ana'), t1);
  // Para quem pediu, nada a mostrar (já está aguardando).
  assert.equal(pendingRematchTable({ ...view, me: { table: 't1', seat: 1 } }, 'bia'), null);
});

test('revanche pendente: ignora a própria mesa, demonstração, partida abortada e o modo fila', () => {
  const t1 = finished('t1', ['ana', 'bia'], ['bia']);
  assert.equal(pendingRematchTable({ mode: 'tables', tables: [t1], me: { table: 't1', seat: 0 } }, 'ana'), null);
  const aborted = finished('t1', ['ana', 'bia'], ['bia'], { outcome: { winner: null, reason: 'aborted' } });
  assert.equal(pendingRematchTable({ mode: 'tables', tables: [aborted], me: { table: null } }, 'ana'), null);
  assert.equal(pendingRematchTable({ mode: 'queue', tables: [t1], me: { table: null } }, 'ana'), null);
  const demo = finished('t1', ['ana', 'bia'], ['bia'], { kind: 'demo' });
  assert.equal(pendingRematchTable({ mode: 'tables', tables: [demo], me: { table: null } }, 'ana'), null);
  const nobody = finished('t1', ['ana', 'bia'], []);
  assert.equal(pendingRematchTable({ mode: 'tables', tables: [nobody], me: { table: null } }, 'ana'), null);
});

test('has-board: só quando a área de foco tem um cartão de mesa (layout sem :has())', () => {
  const focus = (n) => ({ querySelector: (sel) => (sel === '.match-table' && n > 0 ? {} : null) });
  assert.equal(hasBoard(focus(0)), false);
  assert.equal(hasBoard(focus(1)), true);
  assert.equal(hasBoard(focus(3)), true);
  assert.equal(hasBoard(null), false);
});

// ---------- texto do resultado e mascote (feature 009, T010) ----------

const QUATRO = { draw: 'Grade cheia! Ninguém fez quatro em linha.', win: 'Quatro em linha.' };
const ended = (outcome, labels = ['Laranja', 'Amarelo']) => ({
  id: 't1',
  kind: 'pvp',
  seats: [seat(0, 'ana', { name: 'Ana', label: labels[0] }), seat(1, 'bia', { name: 'Bia', label: labels[1] })],
  outcome,
});
/** Texto visto pelo assento 0, pelo assento 1 e por quem assiste (ou o host). */
const views = (table, texts) => [0, 1, null].map((s) => outcomeText(table, s, texts));

test('texts.win: acrescenta o motivo para vencedor, perdedor e espectador/host', () => {
  assert.deepEqual(views(ended({ winner: 0, reason: 'win' }), QUATRO), [
    'Você venceu! Quatro em linha.',
    'Você perdeu. Quatro em linha.',
    'Ana venceu (Laranja). Quatro em linha.',
  ]);
});

test('texts.draw: o texto do jogo no empate, igual para todos', () => {
  assert.deepEqual(views(ended({ winner: null, reason: 'draw' }), QUATRO), Array(3).fill(QUATRO.draw));
});

test('texts.win não muda desistência, abandono, reivindicação nem encerramento', () => {
  for (const outcome of [
    { winner: 0, reason: 'resign' },
    { winner: 0, reason: 'abandono' },
    { winner: 0, reason: 'claimed' },
    { winner: null, reason: 'aborted' },
  ]) {
    const table = ended(outcome);
    assert.deepEqual(views(table, QUATRO), views(table, { draw: QUATRO.draw }), outcome.reason);
  }
});

test('sem texts.win: textos do Jogo da Velha como antes', () => {
  const velha = { draw: 'Deu velha! Ninguém completou uma linha.' };
  const at = (outcome) => views(ended(outcome, ['X', 'O']), velha);
  assert.deepEqual(at({ winner: 0, reason: 'win' }), ['Você venceu!', 'Você perdeu.', 'Ana venceu (X).']);
  assert.deepEqual(at({ winner: null, reason: 'draw' }), Array(3).fill(velha.draw));
  assert.deepEqual(at({ winner: 0, reason: 'resign' }), ['Bia desistiu. Você venceu!', 'Você desistiu. Ana venceu.', 'Bia desistiu. Ana venceu (X).']);
  assert.deepEqual(at({ winner: 0, reason: 'abandono' }), ['Bia saiu da partida. Você venceu!', 'Bia saiu da partida. Ana venceu.', 'Bia saiu da partida. Ana venceu (X).']);
  assert.deepEqual(at({ winner: 0, reason: 'claimed' }), [
    'Você venceu: o adversário não voltou a tempo.',
    'Ana venceu. O adversário ficou ausente por mais de 5 minutos.',
    'Ana venceu (X). O adversário ficou ausente por mais de 5 minutos.',
  ]);
  assert.deepEqual(at({ winner: null, reason: 'aborted' }), Array(3).fill('Partida encerrada sem resultado.'));
});

test('mascote "comemorando": para o vencedor de qualquer jogo de turnos, e só para ele', () => {
  const who = (table) => [0, 1, null].map((s) => isWinner(table, s));
  for (const labels of [['X', 'O'], ['Laranja', 'Amarelo']]) {
    for (const reason of ['win', 'resign', 'abandono', 'claimed']) {
      assert.deepEqual(who(ended({ winner: 1, reason }, labels)), [false, true, false], `${labels[0]} ${reason}`);
    }
    for (const reason of ['draw', 'aborted']) assert.deepEqual(who(ended({ winner: null, reason }, labels)), [false, false, false], reason);
    assert.deepEqual(who(ended(null, labels)), [false, false, false], 'em andamento');
  }
});
