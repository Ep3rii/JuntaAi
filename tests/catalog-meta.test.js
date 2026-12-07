// Metadados dos jogos no catálogo (feature 006: specs/006-polimento-central/data-model.md ›
// JogoDoCatalogo). T004: playersLabel, shortDescription e color; description completa preservada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../public/core/games/index.js';

const COLORS = ['sun', 'orange', 'cream', 'mint'];
// Mesma regra de gameColor (central-nav.js): cor válida do jogo, senão ciclo pela posição.
const effectiveColor = (game, index) => (COLORS.includes(game.color) ? game.color : COLORS[index % COLORS.length]);

const list = catalog();

test('catálogo não vazio', () => {
  assert.ok(list.length > 0);
});

for (const game of list) {
  test(`${game.id}: playersLabel não vazio`, () => {
    assert.equal(typeof game.playersLabel, 'string');
    assert.ok(game.playersLabel.trim().length > 0);
  });

  test(`${game.id}: shortDescription é uma frase de até 90 caracteres terminando em ponto`, () => {
    const s = game.shortDescription;
    assert.equal(typeof s, 'string');
    assert.equal(s, s.trim(), 'sem espaços nas pontas');
    assert.ok(s.length > 0 && s.length <= 90, `até 90 caracteres (${s.length}): "${s}"`);
    assert.ok(s.endsWith('.'), 'termina em ponto');
    assert.ok(!s.includes('…') && !s.includes('...'), 'sem reticências');
    assert.equal(s.slice(0, -1).match(/[.!?](\s|$)/), null, 'uma única frase');
  });

  test(`${game.id}: color está na paleta`, () => {
    assert.ok(COLORS.includes(game.color), `cor "${game.color}" fora de ${COLORS.join(', ')}`);
  });

  test(`${game.id}: description completa continua presente`, () => {
    assert.equal(typeof game.description, 'string');
    assert.ok(game.description.trim().length > 0);
  });
}

test('Jogo da Velha não usa "1+" no playersLabel', () => {
  const velha = list.find((g) => g.id === 'velha');
  assert.ok(velha, 'velha está no catálogo');
  assert.ok(!velha.playersLabel.includes('1+'), `playersLabel: "${velha.playersLabel}"`);
});

test('Quatro em Linha: faixa de jogadores, descrição curta e cor menta, diferente dos vizinhos (009)', () => {
  const index = list.findIndex((g) => g.id === 'quatro');
  assert.deepEqual(list.slice(0, 3).map((g) => g.id), ['bingo', 'velha', 'quatro']);
  const game = list[index];
  assert.equal(game.name, 'Quatro em Linha');
  assert.equal(game.playersLabel, 'Em duplas por mesa ou contra o computador');
  assert.ok(!game.playersLabel.includes('1+'));
  assert.equal(game.shortDescription, 'Solte as peças e forme quatro em linha antes do adversário.');
  assert.ok(game.shortDescription.length <= 90);
  assert.notEqual(game.description, game.shortDescription, 'o leitor de tela recebe a descrição completa');
  assert.equal(game.color, 'mint');
  assert.deepEqual(list.slice(0, index).map((g) => g.color), ['sun', 'orange']);
});

test('jogos vizinhos no catálogo (grade de 2 colunas) não repetem a cor', () => {
  const colors = list.map((g, i) => effectiveColor(g, i));
  for (let i = 0; i < colors.length; i += 1) {
    // Mesma linha (par/ímpar) e mesma coluna na linha seguinte.
    if (i % 2 === 0 && i + 1 < colors.length) {
      assert.notEqual(colors[i], colors[i + 1], `${list[i].id} e ${list[i + 1].id} na mesma linha`);
    }
    if (i + 2 < colors.length) {
      assert.notEqual(colors[i], colors[i + 2], `${list[i].id} e ${list[i + 2].id} na mesma coluna`);
    }
  }
  // Vizinhos em sequência também diferem.
  for (let i = 1; i < colors.length; i += 1) assert.notEqual(colors[i], colors[i - 1]);
});
