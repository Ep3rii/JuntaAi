// Núcleo do movimento (feature 008), sem DOM: tokens, limites, movimentos nomeados, catálogo de
// momentos e os cálculos usados por /js/motion.js. Testado com `node --test`
// (tests/motion-core.test.js, tests/motion-prefs.test.js).
// Contratos: specs/008-animacoes/contracts/motion-api.md e motion-ui.md; data-model.md.
//
// Regras de todos os movimentos: só `transform` e `opacity`; o último quadro do elemento real é a
// aparência natural (estado final primeiro); fantasmas terminam invisíveis.

/** Chave local da opção "Reduzir animações" (`"1"` = ligada; ausente ou outro valor = desligada). */
export const REDUCE_MOTION_KEY = 'juntaai.reduceMotion';

/**
 * Tokens de duração (ms) e de curva; espelhados no `:root` de public/css/app.css como
 * `--dur-<nome>` / `--ease-<nome>` (`gameMax` → `--dur-game-max`). research.md › Decisão 3.
 */
export const TOKENS = Object.freeze({
  dur: Object.freeze({ press: 80, fast: 120, base: 200, long: 280, game: 320, gameMax: 600, celebrate: 2400 }),
  ease: Object.freeze({
    enter: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
    move: 'cubic-bezier(0.4, 0, 0.2, 1)',
    bounce: 'cubic-bezier(0.3, 1.45, 0.5, 1)',
    fall: 'cubic-bezier(0.55, 0, 1, 0.45)',
    linear: 'linear',
  }),
});

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Lista plana dos tokens (data-model.md › TokenDeMovimento): `{ name, css, value }`. */
export function tokenList() {
  return [
    ...Object.entries(TOKENS.dur).map(([name, value]) => ({ name, css: `--dur-${kebab(name)}`, value })),
    ...Object.entries(TOKENS.ease).map(([name, value]) => ({ name, css: `--ease-${kebab(name)}`, value })),
  ];
}

/** Tetos por categoria (ms, incluindo o atraso). `loop` não tem teto. data-model.md › Limite. */
export const LIMITS = Object.freeze({ press: 100, ui: 300, list: 400, game: 600, celebrate: 3000, loop: Infinity });

/**
 * Alvos de `destacar` que declaram o anel/brilho `::after` no CSS (motion-ui.md › Regras de CSS);
 * nos demais, `destacar` faz só a escala.
 */
export const RING_TARGETS = Object.freeze(['.match-table', '.match-turn', '.velha-cell', '.count', '#status', '.winner-banner', '.winners']);

// ---------- quadros ----------

const NATURAL = 'none';
const ENTER_FROM = {
  below: 'translate(0, 12px)',
  left: 'translate(-24px, 0)',
  right: 'translate(24px, 0)',
  pop: 'scale(0.6)',
  bounce: 'scale(0.4)',
};
const EXIT_TO = {
  below: 'translate(0, 12px) scale(0.9)',
  left: 'translate(-24px, 0)',
  right: 'translate(24px, 0)',
};
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp01 = (v) => Math.min(1, Math.max(0, num(v, 1)));

/** Face antiga (fantasma) e face nova de `virar`/`revelar`: 0–50 % some, 50–100 % aparece. */
const FLIP_OLD = [
  { transform: NATURAL, offset: 0 },
  { transform: 'scaleX(0)', offset: 0.5 },
  { transform: 'scaleX(0)', offset: 1 },
];
const FLIP_NEW = [
  { transform: 'scaleX(0)', offset: 0 },
  { transform: 'scaleX(0)', offset: 0.5 },
  { transform: NATURAL, offset: 1 },
];

/**
 * Movimentos nomeados (data-model.md › MovimentoNomeado; tabela em motion-api.md).
 * - `category`: teto em `LIMITS`; `categoryFor(o)` quando depende das opções.
 * - `duration`: ms ou `(o) => ms`; `easing`: nome de curva ou `(o) => nome`.
 * - `keyframes`: `(o) => quadros` do elemento animado (o próprio ou o fantasma, se `ghost`).
 * - `parts`: quadros de partes extras (`ring` = `::after` de `destacar`, `old` = face antiga de
 *   `virar`/`revelar`, `badge` = selo de `selecionar`, `confetti` = peça do confete).
 * - `variants`: opções que os testes percorrem (todas as variantes do contrato).
 * - `css: true`: existe só como CSS (pressionar, aguardar, pulsar); está aqui para o catálogo.
 * - `reduced: 'final'`: com movimento reduzido, nada roda e o estado final fica visível.
 */
export const MOTIONS = Object.freeze({
  entrar: {
    category: 'ui',
    categoryFor: (o = {}) => o.category || (o.from === 'bounce' ? 'game' : 'ui'),
    duration: (o = {}) => {
      if (o.from === 'pop') return 220;
      if (o.from === 'bounce') return 450;
      if (o.from === 'dim' || o.long || o.category === 'game') return TOKENS.dur.long;
      return TOKENS.dur.base;
    },
    easing: (o = {}) => (o.from === 'pop' || o.from === 'bounce' ? 'bounce' : 'enter'),
    props: ['transform', 'opacity'],
    keyframes: (o = {}) => {
      const from = o.from || 'below';
      if (from === 'fade') return [{ opacity: 0 }, { opacity: 1 }];
      if (from === 'dim') return [{ opacity: 1 }, { opacity: clamp01(o.opacity ?? 0.6) }];
      return [
        { opacity: 0, transform: ENTER_FROM[from] || ENTER_FROM.below },
        { opacity: 1, transform: NATURAL },
      ];
    },
    variants: [
      { from: 'below' },
      { from: 'left' },
      { from: 'right' },
      { from: 'pop' },
      { from: 'bounce' },
      { from: 'fade' },
      { from: 'dim', opacity: 0.6 },
      { from: 'right', long: true },
      { from: 'below', category: 'game' },
    ],
    ghost: false,
    reduced: 'final',
  },
  sair: {
    category: 'ui',
    duration: (o = {}) => (o.list ? 160 : TOKENS.dur.fast),
    easing: 'exit',
    props: ['transform', 'opacity'],
    keyframes: (o = {}) => {
      const to = o.to || 'below';
      if (to === 'fade') return [{ opacity: 1 }, { opacity: 0 }];
      return [
        { opacity: 1, transform: NATURAL },
        { opacity: 0, transform: EXIT_TO[to] || EXIT_TO.below },
      ];
    },
    variants: [{ to: 'below' }, { to: 'left' }, { to: 'right' }, { to: 'fade' }, { to: 'fade', list: true }],
    ghost: true,
    reduced: 'final',
  },
  pressionar: {
    category: 'press',
    duration: TOKENS.dur.press,
    easing: 'move',
    props: ['transform', 'opacity'],
    // Estado `:active` do CSS (button:not(:disabled):active); o retorno é a mesma transição ao soltar.
    keyframes: () => [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(0.96)', opacity: 0.88 },
    ],
    variants: [{}],
    ghost: false,
    css: true,
    reduced: 'final',
  },
  selecionar: {
    category: 'ui',
    duration: (o = {}) => (o.off ? TOKENS.dur.fast : 160),
    easing: 'bounce',
    props: ['transform', 'opacity'],
    keyframes: (o = {}) => [{ transform: o.off ? 'scale(0.9)' : 'scale(1.25)' }, { transform: NATURAL }],
    parts: { badge: () => [{ opacity: 0 }, { opacity: 1 }] },
    variants: [{}, { off: true }],
    ghost: false,
    reduced: 'final',
  },
  destacar: {
    category: 'ui',
    duration: (o = {}) => (o.category === 'game' ? 240 : TOKENS.dur.long),
    easing: 'move',
    props: ['transform', 'opacity'],
    keyframes: () => [
      { transform: NATURAL, offset: 0 },
      { transform: 'scale(1.04)', offset: 0.5 },
      { transform: NATURAL, offset: 1 },
    ],
    // Anel/brilho (`::after`, declarado com opacity 0 no CSS): acende e apaga.
    parts: {
      ring: () => [
        { opacity: 0, offset: 0 },
        { opacity: 1, offset: 0.5 },
        { opacity: 0, offset: 1 },
      ],
    },
    variants: [{}, { category: 'game' }],
    ghost: false,
    reduced: 'final',
  },
  recusar: {
    category: 'ui',
    duration: 300,
    easing: 'move',
    props: ['transform'],
    keyframes: () => [
      { transform: NATURAL },
      { transform: 'translateX(-8px)' },
      { transform: 'translateX(8px)' },
      { transform: 'translateX(-6px)' },
      { transform: 'translateX(6px)' },
      { transform: NATURAL },
    ],
    variants: [{}],
    ghost: false,
    reduced: 'final',
  },
  deslocar: {
    category: 'game',
    duration: (o = {}) => slideDuration(o.cells ?? 1),
    easing: 'move',
    props: ['transform'],
    keyframes: (o = {}) => [{ transform: `translate(${num(o.dx)}px, ${num(o.dy)}px)` }, { transform: NATURAL }],
    variants: [
      { dx: 48, dy: 0, cells: 1 },
      { dx: 0, dy: -336, cells: 7 },
      { dx: 0, dy: 0, cells: 0 },
      { dx: 960, dy: 960, cells: 20 },
    ],
    ghost: false,
    reduced: 'final',
  },
  cair: {
    category: 'game',
    duration: (o = {}) => dropDuration(o.rows ?? 1),
    easing: 'fall',
    props: ['transform'],
    keyframes: (o = {}) => [
      { transform: `translateY(${-Math.max(0, num(o.rows, 1)) * Math.max(0, num(o.cell, 44))}px)`, offset: 0 },
      { transform: NATURAL, offset: 0.82, easing: 'ease-out' },
      { transform: 'scaleY(0.94)', offset: 0.91, easing: 'ease-out' },
      { transform: NATURAL, offset: 1 },
    ],
    variants: [{ rows: 1 }, { rows: 6, cell: 44 }, { rows: 0 }, { rows: 20 }],
    ghost: false,
    reduced: 'final',
  },
  virar: {
    category: 'game',
    duration: 300,
    easing: 'move',
    props: ['transform'],
    keyframes: () => FLIP_NEW.map((f) => ({ ...f })),
    parts: { old: () => FLIP_OLD.map((f) => ({ ...f })) },
    variants: [{}],
    ghost: true,
    reduced: 'final',
  },
  capturar: {
    category: 'game',
    duration: 240,
    easing: 'exit',
    props: ['transform', 'opacity'],
    keyframes: () => [
      { transform: NATURAL, opacity: 1 },
      { transform: 'scale(0.6)', opacity: 0 },
    ],
    variants: [{}],
    ghost: true,
    reduced: 'final',
  },
  'rolar-dado': {
    category: 'game',
    duration: 560,
    easing: 'move',
    props: ['transform'],
    // Duas voltas que terminam no próprio valor (já no DOM): de -720° até a posição natural.
    keyframes: () => [
      { transform: 'rotate(-720deg) scale(1)', offset: 0 },
      { transform: 'rotate(-360deg) scale(1.1)', offset: 0.5 },
      { transform: NATURAL, offset: 1 },
    ],
    variants: [{}],
    ghost: false,
    reduced: 'final',
  },
  revelar: {
    category: 'game',
    duration: 300,
    easing: 'move',
    props: ['transform'],
    keyframes: () => FLIP_NEW.map((f) => ({ ...f })),
    parts: { old: () => FLIP_OLD.map((f) => ({ ...f })) },
    variants: [{}],
    ghost: true,
    reduced: 'final',
  },
  'contar-tempo': {
    category: 'loop',
    duration: (o = {}) => Math.max(0, num(o.remaining, 0)),
    easing: 'linear',
    props: ['transform'],
    // A barra já tem scaleX(0) aplicado (estado final); anima do restante até 0.
    keyframes: (o = {}) => [{ transform: `scaleX(${clamp01(o.from ?? 1)})` }, { transform: 'scaleX(0)' }],
    variants: [{ from: 1, remaining: 20000 }, { from: 0.25, remaining: 5000 }, { from: 0, remaining: 0 }],
    ghost: false,
    reduced: 'final',
  },
  comemorar: {
    category: 'celebrate',
    // Pulo do mascote 560 ms; peça de confete cai em 1,6–2,2 s (atraso ≤ 0,4 s: tudo ≤ 2,6 s).
    duration: (o = {}) => (o.piece ? Math.min(2200, Math.max(1600, num(o.fall, 2200))) : 560),
    easing: (o = {}) => (o.piece ? 'linear' : 'bounce'),
    props: ['transform', 'opacity'],
    // Pulo do mascote.
    keyframes: () => [
      { transform: NATURAL, offset: 0 },
      { transform: 'translateY(-14px)', offset: 0.4 },
      { transform: NATURAL, offset: 1 },
    ],
    // Peça de confete (elemento só decorativo, removido ao fim): termina invisível.
    parts: {
      confetti: (o = {}) => [
        { transform: `translate(${num(o.x)}px, -10vh) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${num(o.x)}px, 110vh) rotate(${num(o.turn, 540)}deg)`, opacity: 0 },
      ],
    },
    variants: [{}, { piece: true, fall: 1600, delay: 0 }, { piece: true, fall: 2200, delay: 400 }],
    ghost: false,
    reduced: 'final',
  },
  aguardar: {
    category: 'loop',
    duration: (o = {}) => ({ radar: 2700, mascote: 4200, pensando: 1000 })[o.kind] || 2700,
    easing: 'move',
    props: ['transform', 'opacity'],
    keyframes: (o = {}) =>
      o.kind === 'mascote'
        ? [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-4deg)' }, { transform: 'rotate(0deg)' }]
        : o.kind === 'pensando'
          ? [{ opacity: 0.3 }, { opacity: 1 }, { opacity: 0.3 }]
          : [
              { transform: 'scale(0.3)', opacity: 0.8 },
              { transform: 'scale(1)', opacity: 0 },
            ],
    variants: [{ kind: 'radar' }, { kind: 'mascote' }, { kind: 'pensando' }],
    ghost: false,
    css: true,
    reduced: 'final',
  },
  pulsar: {
    category: 'loop',
    duration: 900,
    easing: 'move',
    props: ['transform'],
    keyframes: () => [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }],
    variants: [{}],
    ghost: false,
    css: true,
    reduced: 'final',
  },
});

/** Categoria efetiva de um movimento com as opções dadas. */
export function motionCategory(name, o = {}) {
  const m = MOTIONS[name];
  if (!m) return null;
  if (o.category && LIMITS[o.category] !== undefined) return o.category;
  return typeof m.categoryFor === 'function' ? m.categoryFor(o) : m.category;
}

/** Duração padrão (ms) de um movimento com as opções dadas (sem `o.duration` explícito). */
export function motionDuration(name, o = {}) {
  const m = MOTIONS[name];
  if (!m) return 0;
  return Math.max(0, num(typeof m.duration === 'function' ? m.duration(o) : m.duration, 0));
}

/** Nome do token de curva de um movimento com as opções dadas. */
export function motionEasingName(name, o = {}) {
  const m = MOTIONS[name];
  if (!m) return 'linear';
  return typeof m.easing === 'function' ? m.easing(o) : m.easing;
}

/** Quadros do elemento animado (ou de uma parte: `ring`, `old`, `badge`, `confetti`). */
export function motionKeyframes(name, o = {}, part = null) {
  const m = MOTIONS[name];
  if (!m) return [];
  const fn = part ? m.parts && m.parts[part] : m.keyframes;
  return typeof fn === 'function' ? fn(o) : [];
}

// ---------- estado efetivo e preferência ----------

/**
 * Estado efetivo (data-model.md › EstadoDeMovimento): basta um pedir menos movimento.
 * @returns {{ enabled: boolean, reason: 'os' | 'app' | 'hidden' | 'suspended' | null }}
 */
export function resolveMotion({ osReduce = false, appReduce = false, hidden = false, suspended = false } = {}) {
  const reason = osReduce ? 'os' : appReduce ? 'app' : hidden ? 'hidden' : suspended ? 'suspended' : null;
  return { enabled: reason === null, reason };
}

/** Lê a opção do app; armazenamento ausente ou que lança → desligada. */
export function readReduceMotion(storage) {
  try {
    return Boolean(storage) && storage.getItem(REDUCE_MOTION_KEY) === '1';
  } catch {
    return false;
  }
}

// ---------- cálculos ----------

/** Distribui `n` atrasos (passo `step`) comprimidos para que o último + `item` ≤ `total`. */
function spread(n, step, item, total) {
  const count = Math.max(0, Math.floor(num(n, 0)));
  if (!count) return [];
  const room = Math.max(0, total - item);
  const s = count > 1 ? Math.min(step, room / (count - 1)) : 0;
  const out = [];
  for (let i = 0; i < count; i++) out.push(Math.min(room, Math.floor(i * s)));
  return out;
}

/** Atrasos da entrada em sequência (listas): último atraso + `item` ≤ `total`. */
export function staggerDelays(n, { step = 40, item = 200, total = 400 } = {}) {
  return spread(n, step, item, total);
}

/** Duração de `deslocar` por casas: min(400, 180 + 40 × casas). */
export function slideDuration(cells) {
  return Math.min(400, 180 + 40 * Math.max(0, num(cells, 0)));
}

/** Duração de `cair` por linhas: min(500, 160 + 45 × linhas). */
export function dropDuration(rows) {
  return Math.min(500, 160 + 45 * Math.max(0, num(rows, 0)));
}

/** Atrasos de `virar` em sequência: último + `each` ≤ `total`. */
export function flipSchedule(n, { each = 300, step = 60, total = 600 } = {}) {
  return spread(n, step, each, total);
}

/** Diferença entre duas listas de chaves (repetidas contam uma vez, na primeira posição). */
export function listDiff(prevKeys = [], nextKeys = []) {
  const prev = [...new Set(prevKeys || [])];
  const next = [...new Set(nextKeys || [])];
  const p = new Set(prev);
  const n = new Set(next);
  return {
    entered: next.filter((k) => !p.has(k)),
    left: prev.filter((k) => !n.has(k)),
    kept: next.filter((k) => p.has(k)),
  };
}

/** Nível de cada etapa da central (início 0; criar/entrar 1). */
export const STEP_LEVEL = Object.freeze({ inicio: 0, criar: 1, entrar: 1 });

/** Sentido da troca de etapa: maior nível = avançar. Etapa desconhecida ou mesma → 'none'. */
export function stepDirection(fromView, toView) {
  const a = STEP_LEVEL[fromView];
  const b = STEP_LEVEL[toView];
  if (a === undefined || b === undefined || a === b) return 'none';
  return b > a ? 'forward' : 'back';
}

// ---------- catálogo de momentos (contracts/motion-ui.md › Catálogo de momentos animados) ----------

const M = (id, area, motion, maxMs, trigger, target, reducedShows, extra = {}) => Object.freeze({ id, area, motion, maxMs, trigger, target, reducedShows, ...extra });

/**
 * Momentos animados. `category` (quando diferente da do movimento) escolhe o teto; `duration`
 * (quando o contrato fixa uma) vale só para o movimento principal (`motion`) do momento.
 * Laços (`category` 'loop') têm `maxMs: null`.
 */
export const MOMENTS = Object.freeze([
  // Central (US1)
  M('central-avancar', 'central', 'entrar', 300, 'Início → Criar/Entrar', 'etapa nova; fantasma da anterior (.motion-layer > *)', 'etapa nova na hora', { duration: 280 }),
  M('central-voltar', 'central', 'entrar', 300, 'botão da tela, gesto, "voltar" do Android', 'etapa nova; fantasma (.motion-layer > *)', 'etapa nova na hora', { duration: 280 }),
  M('central-pressionar', 'central', 'pressionar', 100, 'pointerdown em botão/cartão ativo', 'button:not(:disabled):active', 'retorno instantâneo (escurece, sem transição)'),
  M('central-selecionar-jogo', 'central', 'selecionar', 300, 'tocar outro jogo em Criar', '.app-game[aria-pressed=true] e .app-game-check', 'anel, selo e aria-pressed'),
  M('central-lista-jogos', 'central', 'entrar', 400, 'Criar entra', '.app-games > *', 'grade completa', { category: 'list' }),
  M('central-lista-salas', 'central', 'entrar', 400, 'fase found ou sala nova', '.room-card', 'lista completa', { category: 'list' }),
  M('central-fase-entrar', 'central', 'entrar', 300, '#salas[data-phase] muda', '.radar, .join-help, .rooms-list', 'bloco certo; #scan-qr troca de classe na hora', { duration: 200 }),
  M('central-radar', 'central', 'aguardar', null, 'fase searching', '.radar e .mascot.pose-procurando', 'radar parado + texto de status'),
  // Lobby, avisos e status (US4)
  M('lobby-entra', 'lobby', 'entrar', 300, 'jogador novo no state', 'chip (jogador) / li (host) com data-key', 'nome na lista'),
  M('lobby-sai', 'lobby', 'sair', 300, 'jogador some/é removido', 'fantasma do item (.motion-layer > *); vizinhos', 'lista atualizada', { duration: 160 }),
  M('lobby-contador', 'lobby', 'destacar', 300, 'número de jogadores muda', '.count, contador do host', 'número novo'),
  M('aviso', 'lobby', 'entrar', 300, 'toast()', '.toast', 'aviso aparece e some', { duration: 200 }),
  M('status-conexao', 'lobby', 'destacar', 300, 'setStatus() muda o estado', '#status', 'cor/rótulo do estado'),
  M('ida-jogo', 'lobby', 'entrar', 300, 'state passa a ter game', '#app > *', 'tela do jogo', { duration: 280 }),
  M('volta-lobby', 'lobby', 'entrar', 300, 'state sem game (fim ou encerrado pelo host)', 'lobby (#app > *)', 'lobby', { duration: 280 }),
  M('lobby-esperando', 'lobby', 'aguardar', null, 'lobby sem jogo / host sem jogadores', '.mascot.pose-esperando', 'mascote parado + texto "Aguardando…"'),
  // Bingo (US2)
  M('bingo-sorteio', 'bingo', 'entrar', 600, 'current muda (não na 1ª pintura)', '.ball-stage > .ball', 'bola nova', { category: 'game', duration: 450 }),
  M('bingo-historico', 'bingo', 'entrar', 300, 'current muda (não na 1ª pintura)', 'primeiro item de .recent', 'histórico', { duration: 200 }),
  M('bingo-marcar', 'bingo', 'selecionar', 200, 'tocar casa desmarcada', '.cell.marked', 'casa marcada', { duration: 160 }),
  M('bingo-desmarcar', 'bingo', 'selecionar', 200, 'tocar casa marcada', '.cell', 'casa desmarcada', { duration: 120 }),
  M('bingo-pronto', 'bingo', 'pulsar', null, 'cartela completa com marcação automática', '.bingo-btn.ready', 'botão com estado "pronto" (borda/rótulo)'),
  M('bingo-vitoria', 'bingo', 'comemorar', 3000, 'evento winner do próprio jogador', '.motion-celebrate', 'faixa estática + mascote comemorando'),
  M('bingo-anuncio', 'bingo', 'entrar', 300, 'evento winner de outro jogador (jogador) ou de qualquer jogador (host)', '.winner-banner / section.panel.winners', 'faixa/painel do vencedor', { duration: 200 }),
  M('bingo-recusa', 'bingo', 'recusar', 300, "send('claim') recusado", '.bingo-btn', 'aviso de erro'),
  // Partidas por turnos e Jogo da Velha (US2)
  M('turno-inicio', 'turnos', 'entrar', 300, 'mesa nova num cartão (não na 1ª pintura da página)', '.match-board; assento da vez', 'tabuleiro e "Vez de…"', { duration: 280 }),
  M('turno-jogada', 'turnos', 'entrar', 250, 'casa passa de vazia a ocupada', '.velha-cell', 'marca na casa', { duration: 220 }),
  M('turno-linha-vencedora', 'turnos', 'destacar', 600, 'winLine aparece', '.velha-cell.win', 'casas com win', { category: 'game', duration: 240 }),
  M('turno-empate', 'turnos', 'entrar', 300, "outcome.reason = 'draw'", '.velha-board.is-draw', 'tabuleiro esmaecido', { duration: 280 }),
  M('turno-sua-vez', 'turnos', 'destacar', 300, 'passa a ser a vez do jogador', '.match-turn', 'texto "Sua vez"'),
  M('turno-resultado', 'turnos', 'comemorar', 600, 'outcome do próprio jogador vencedor (normal ou resign)', 'img.match-win-mascot', 'mascote comemorando + texto', { duration: 560 }),
  M('turno-revanche', 'turnos', 'entrar', 300, 'mesma mesa recomeça (tabuleiro limpo)', 'fantasma do tabuleiro antigo; tabuleiro novo; assento de quem começa', 'tabuleiro limpo + "Vez de…"', { duration: 280 }),
  M('turno-pensando', 'turnos', 'aguardar', null, 'vez do computador', '.match-thinking i', '"pensando…" em texto'),
  M('turno-cartao-mesa', 'turnos', 'destacar', 300, 'jogada numa mesa, painel do host com ≥ 2 mesas', '.match-table', 'marca na casa', { category: 'game', duration: 240 }),
]);

/** Momento por id (ou `null`). */
export function momentById(id) {
  return MOMENTS.find((m) => m.id === id) || null;
}
