// Feature 008 (animações), T003: núcleo do movimento sem DOM (public/js/motion-core.js).
// Contratos: specs/008-animacoes/data-model.md (TokenDeMovimento, Limite, MovimentoNomeado,
// MomentoAnimado) e contracts/motion-api.md / motion-ui.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REDUCE_MOTION_KEY,
  TOKENS,
  tokenList,
  LIMITS,
  MOTIONS,
  MOMENTS,
  RING_TARGETS,
  motionCategory,
  motionDuration,
  motionEasingName,
  motionKeyframes,
  momentById,
  staggerDelays,
  slideDuration,
  dropDuration,
  flipSchedule,
  listDiff,
  stepDirection,
} from '../public/js/motion-core.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

// ---------- tokens × :root do app.css ----------

/** Declarações de todos os blocos cujo seletor é exatamente `:root` (fora de @media). */
function rootDecls() {
  const css = read('public/css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const decls = new Map();
  const re = /(^|[}\s])(:root)\s*\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    for (const part of m[3].split(';')) {
      const i = part.indexOf(':');
      if (i < 0) continue;
      const name = part.slice(0, i).trim();
      if (name.startsWith('--')) decls.set(name, part.slice(i + 1).trim());
    }
  }
  return decls;
}

const norm = (v) => String(v).replace(/\s+/g, ' ').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').replace(/\s*,\s*/g, ', ').trim();

test('REDUCE_MOTION_KEY', () => {
  assert.equal(REDUCE_MOTION_KEY, 'juntaai.reduceMotion');
});

test('TOKENS: 7 durações e 6 curvas com nome, variável CSS e valor do contrato', () => {
  assert.deepEqual({ ...TOKENS.dur }, { press: 80, fast: 120, base: 200, long: 280, game: 320, gameMax: 600, celebrate: 2400 });
  assert.deepEqual({ ...TOKENS.ease }, {
    enter: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
    move: 'cubic-bezier(0.4, 0, 0.2, 1)',
    bounce: 'cubic-bezier(0.3, 1.45, 0.5, 1)',
    fall: 'cubic-bezier(0.55, 0, 1, 0.45)',
    linear: 'linear',
  });
  const list = tokenList();
  assert.equal(list.length, 13);
  assert.deepEqual(
    list.map((t) => t.css),
    ['--dur-press', '--dur-fast', '--dur-base', '--dur-long', '--dur-game', '--dur-game-max', '--dur-celebrate', '--ease-enter', '--ease-exit', '--ease-move', '--ease-bounce', '--ease-fall', '--ease-linear']
  );
  assert.equal(new Set(list.map((t) => t.name)).size, 13, 'nomes únicos');
});

test('TOKENS iguais às variáveis do :root de public/css/app.css', () => {
  const decls = rootDecls();
  for (const t of tokenList()) {
    assert.ok(decls.has(t.css), `${t.css} ausente no :root`);
    const want = typeof t.value === 'number' ? `${t.value}ms` : t.value;
    assert.equal(norm(decls.get(t.css)), norm(want), t.css);
  }
});

test('tokens de cor do movimento só por referência a tokens do tema (FR-009)', () => {
  const decls = rootDecls();
  assert.equal(decls.get('--motion-glow'), 'var(--highlight)');
  assert.equal(decls.get('--motion-ring'), 'var(--accent)');
  // --confetti-1..4 vêm dos blocos de tema da 007 (mesmos nomes, ordem sol/laranja/creme/menta).
  const css = read('public/css/app.css');
  for (const n of [1, 2, 3, 4]) assert.match(css, new RegExp(`--confetti-${n}:`), `--confetti-${n}`);
});

// ---------- limites ----------

test('LIMITS conforme data-model.md › Limite', () => {
  assert.deepEqual({ ...LIMITS }, { press: 100, ui: 300, list: 400, game: 600, celebrate: 3000, loop: Infinity });
});

// ---------- movimentos nomeados ----------

const IDS = ['entrar', 'sair', 'pressionar', 'selecionar', 'destacar', 'recusar', 'deslocar', 'cair', 'virar', 'capturar', 'rolar-dado', 'revelar', 'contar-tempo', 'comemorar', 'aguardar', 'pulsar'];
const GHOSTS = ['sair', 'capturar', 'virar', 'revelar'];
const FRAME_KEYS = new Set(['transform', 'opacity', 'offset', 'easing']);

const isNatural = (f) => (f.transform === undefined || f.transform === 'none') && (f.opacity === undefined || f.opacity === 1);
const isInvisible = (f) => f.opacity === 0 || /scale(X|Y)?\(0\)/.test(String(f.transform || ''));

test('MOTIONS: os 16 ids, únicos', () => {
  assert.deepEqual(Object.keys(MOTIONS).sort(), [...IDS].sort());
});

test('MOTIONS: categoria em LIMITS, curva é token, reduced = final, ghost só nos 4', () => {
  for (const [id, m] of Object.entries(MOTIONS)) {
    assert.ok(Object.hasOwn(LIMITS, m.category), `${id}: categoria ${m.category}`);
    assert.equal(m.reduced, 'final', `${id}: reduced`);
    assert.equal(m.ghost, GHOSTS.includes(id), `${id}: ghost`);
    assert.ok(Array.isArray(m.props) && m.props.length && m.props.every((p) => p === 'transform' || p === 'opacity'), `${id}: props`);
    assert.ok(Array.isArray(m.variants) && m.variants.length, `${id}: variantes`);
    for (const v of m.variants) {
      assert.ok(Object.hasOwn(TOKENS.ease, motionEasingName(id, v)), `${id} ${JSON.stringify(v)}: curva`);
      assert.ok(Object.hasOwn(LIMITS, motionCategory(id, v)), `${id} ${JSON.stringify(v)}: categoria`);
    }
  }
});

test('MOTIONS: duração (com atraso) ≤ teto da categoria em todas as variantes', () => {
  for (const [id, m] of Object.entries(MOTIONS)) {
    for (const v of m.variants) {
      const d = motionDuration(id, v);
      assert.ok(Number.isFinite(d) && d >= 0, `${id}: duração ${d}`);
      const cap = LIMITS[motionCategory(id, v)];
      assert.ok(d + (v.delay || 0) <= cap, `${id} ${JSON.stringify(v)}: ${d} + ${v.delay || 0} > ${cap}`);
    }
  }
  // Funções nos extremos.
  for (let c = 0; c <= 20; c++) assert.ok(motionDuration('deslocar', { cells: c }) <= LIMITS.game);
  for (let r = 0; r <= 20; r++) assert.ok(motionDuration('cair', { rows: r }) <= LIMITS.game);
  assert.equal(motionDuration('entrar', { from: 'pop' }), 220);
  assert.equal(motionDuration('entrar', { from: 'bounce' }), 450);
  assert.equal(motionCategory('entrar', { from: 'bounce' }), 'game');
  assert.equal(motionDuration('entrar', {}), 200);
  assert.equal(motionDuration('entrar', { long: true }), 280);
  assert.equal(motionDuration('sair', {}), 120);
  assert.equal(motionDuration('sair', { list: true }), 160);
  assert.equal(motionDuration('selecionar', {}), 160);
  assert.equal(motionDuration('selecionar', { off: true }), 120);
  assert.equal(motionDuration('destacar', {}), 280);
  assert.equal(motionDuration('destacar', { category: 'game' }), 240);
  assert.equal(motionDuration('recusar', {}), 300);
  assert.equal(motionDuration('virar', {}), 300);
  assert.equal(motionDuration('capturar', {}), 240);
  assert.equal(motionDuration('rolar-dado', {}), 560);
  assert.equal(motionDuration('revelar', {}), 300);
  assert.equal(motionDuration('comemorar', {}), 560);
  assert.equal(motionDuration('pressionar', {}), 80);
  assert.equal(motionDuration('pulsar', {}), 900);
});

test('MOTIONS: quadros só com transform/opacity/offset/easing; último quadro natural ou invisível', () => {
  for (const [id, m] of Object.entries(MOTIONS)) {
    for (const v of m.variants) {
      const label = `${id} ${JSON.stringify(v)}`;
      const frames = motionKeyframes(id, v);
      assert.ok(frames.length >= 2, `${label}: ao menos 2 quadros`);
      const parts = Object.keys(m.parts || {});
      for (const part of [null, ...parts]) {
        for (const f of part ? motionKeyframes(id, v, part) : frames) {
          for (const k of Object.keys(f)) assert.ok(FRAME_KEYS.has(k), `${label}${part ? ` (${part})` : ''}: propriedade ${k}`);
          if (f.transform !== undefined) assert.ok(m.props.includes('transform'), `${label}: transform fora de props`);
          if (f.opacity !== undefined) assert.ok(m.props.includes('opacity') || part, `${label}: opacity fora de props`);
        }
      }
      const last = frames[frames.length - 1];
      // Estados de CSS (pressionar = :active) e laços não têm "fim"; dim termina na opacidade natural
      // lida do elemento; contar-tempo termina em scaleX(0), o estado já aplicado na barra.
      if (m.css || (id === 'entrar' && v.from === 'dim') || id === 'contar-tempo') continue;
      const ghostMain = m.ghost && !(m.parts && m.parts.old);
      if (ghostMain) assert.ok(isInvisible(last), `${label}: fantasma termina invisível`);
      else assert.ok(isNatural(last), `${label}: último quadro natural (${JSON.stringify(last)})`);
      if (m.parts && m.parts.old) {
        const old = motionKeyframes(id, v, 'old');
        assert.ok(isInvisible(old[old.length - 1]), `${label}: face antiga termina invisível`);
      }
    }
  }
  const dim = motionKeyframes('entrar', { from: 'dim', opacity: 0.6 });
  assert.deepEqual(dim[dim.length - 1], { opacity: 0.6 });
  const bar = motionKeyframes('contar-tempo', { from: 0.5, remaining: 1000 });
  assert.deepEqual(bar, [{ transform: 'scaleX(0.5)' }, { transform: 'scaleX(0)' }]);
  const ring = motionKeyframes('destacar', {}, 'ring');
  assert.equal(ring[ring.length - 1].opacity, 0, 'anel volta à opacidade 0 declarada no CSS');
  const piece = motionKeyframes('comemorar', { piece: true }, 'confetti');
  assert.ok(isInvisible(piece[piece.length - 1]), 'confete termina invisível');
});

test('MOTIONS: sentidos de entrar e sair', () => {
  assert.match(motionKeyframes('entrar', { from: 'right' })[0].transform, /translate\(24px/);
  assert.match(motionKeyframes('entrar', { from: 'left' })[0].transform, /translate\(-24px/);
  assert.match(motionKeyframes('entrar', { from: 'below' })[0].transform, /12px/);
  assert.equal(motionKeyframes('entrar', { from: 'fade' })[0].transform, undefined);
  assert.match(motionKeyframes('sair', { to: 'left' }).at(-1).transform, /-24px/);
  assert.match(motionKeyframes('sair', { to: 'right' }).at(-1).transform, /\(24px/);
  assert.match(motionKeyframes('deslocar', { dx: 10, dy: -5 })[0].transform, /translate\(10px, -5px\)/);
  assert.match(motionKeyframes('cair', { rows: 3, cell: 40 })[0].transform, /translateY\(-120px\)/);
});

test('RING_TARGETS conforme motion-ui.md › Regras de CSS', () => {
  assert.deepEqual([...RING_TARGETS], ['.match-table', '.match-turn', '.velha-cell', '.count', '#status', '.winner-banner', '.winners']);
});

// ---------- catálogo de momentos ----------

/** Ids do catálogo copiados de contracts/motion-ui.md (lidos do próprio contrato). */
function contractMomentIds() {
  const md = read('specs/008-animacoes/contracts/motion-ui.md');
  const start = md.indexOf('## Catálogo de momentos animados');
  const ids = [];
  for (const line of md.slice(start).split('\n')) {
    const m = /^\| `([a-z0-9-]+)` \|/.exec(line);
    if (m) ids.push(m[1]);
  }
  return ids;
}

test('MOMENTS: os 33 momentos do contrato, mesma lista e ordem, ids únicos', () => {
  const ids = MOMENTS.map((m) => m.id);
  assert.equal(ids.length, 33);
  assert.equal(new Set(ids).size, 33);
  assert.deepEqual(ids, contractMomentIds());
  const areas = {};
  for (const m of MOMENTS) areas[m.area] = (areas[m.area] || 0) + 1;
  assert.deepEqual(areas, { central: 8, lobby: 8, bingo: 8, turnos: 9 });
});

test('MOMENTS: movimento existe, teto respeitado, campos de texto preenchidos', () => {
  for (const m of MOMENTS) {
    assert.ok(MOTIONS[m.motion], `${m.id}: movimento ${m.motion}`);
    const category = m.category || MOTIONS[m.motion].category;
    assert.ok(Object.hasOwn(LIMITS, category), `${m.id}: categoria`);
    if (category === 'loop') {
      assert.equal(m.maxMs, null, `${m.id}: laço sem teto`);
    } else {
      assert.ok(Number.isFinite(m.maxMs) && m.maxMs > 0 && m.maxMs <= LIMITS[category], `${m.id}: maxMs ${m.maxMs} ≤ ${LIMITS[category]}`);
      if (m.duration !== undefined) assert.ok(m.duration <= m.maxMs, `${m.id}: duração ≤ máx.`);
    }
    for (const k of ['trigger', 'target', 'reducedShows']) assert.ok(typeof m[k] === 'string' && m[k].trim(), `${m.id}: ${k}`);
  }
  assert.equal(momentById('bingo-sorteio').motion, 'entrar');
  assert.equal(momentById('nada'), null);
});

// ---------- cálculos ----------

test('staggerDelays: último + 200 ≤ 400 para n = 1..200; passo de 40 quando cabe', () => {
  assert.deepEqual(staggerDelays(0), []);
  assert.deepEqual(staggerDelays(1), [0]);
  assert.deepEqual(staggerDelays(4), [0, 40, 80, 120]);
  for (let n = 1; n <= 200; n++) {
    const d = staggerDelays(n);
    assert.equal(d.length, n);
    assert.ok(d.at(-1) + 200 <= 400, `n=${n}`);
    for (let i = 1; i < n; i++) assert.ok(d[i] >= d[i - 1], `n=${n} crescente`);
  }
});

test('slideDuration ≤ 400 e dropDuration ≤ 500 (0..20)', () => {
  for (let c = 0; c <= 20; c++) {
    assert.equal(slideDuration(c), Math.min(400, 180 + 40 * c));
    assert.ok(slideDuration(c) <= 400);
    assert.equal(dropDuration(c), Math.min(500, 160 + 45 * c));
    assert.ok(dropDuration(c) <= 500);
  }
  assert.equal(slideDuration(-3), 180);
  assert.equal(dropDuration(Number.NaN), 160);
});

test('flipSchedule: último + 300 ≤ 600 para n = 1..64', () => {
  assert.deepEqual(flipSchedule(3), [0, 60, 120]);
  for (let n = 1; n <= 64; n++) {
    const d = flipSchedule(n);
    assert.equal(d.length, n);
    assert.ok(d.at(-1) + 300 <= 600, `n=${n}`);
  }
});

test('listDiff: vazio→cheio, cheio→vazio, reordenação, repetidas ignoradas', () => {
  assert.deepEqual(listDiff([], ['a', 'b']), { entered: ['a', 'b'], left: [], kept: [] });
  assert.deepEqual(listDiff(['a', 'b'], []), { entered: [], left: ['a', 'b'], kept: [] });
  assert.deepEqual(listDiff(['a', 'b', 'c'], ['c', 'a', 'b']), { entered: [], left: [], kept: ['c', 'a', 'b'] });
  assert.deepEqual(listDiff(['a', 'a', 'b'], ['b', 'c', 'c']), { entered: ['c'], left: ['a'], kept: ['b'] });
  assert.deepEqual(listDiff(undefined, null), { entered: [], left: [], kept: [] });
});

test('stepDirection: início→criar/entrar avança, volta, mesma etapa none', () => {
  assert.equal(stepDirection('inicio', 'criar'), 'forward');
  assert.equal(stepDirection('inicio', 'entrar'), 'forward');
  assert.equal(stepDirection('criar', 'inicio'), 'back');
  assert.equal(stepDirection('entrar', 'inicio'), 'back');
  assert.equal(stepDirection('criar', 'criar'), 'none');
  assert.equal(stepDirection('inicio', 'inicio'), 'none');
  assert.equal(stepDirection(null, 'criar'), 'none');
  assert.equal(stepDirection('criar', 'outra'), 'none');
});
