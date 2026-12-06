// Biblioteca de movimento (feature 008): Web Animations API sobre os movimentos nomeados de
// ./motion-core.js. Contrato: specs/008-animacoes/contracts/motion-api.md (API) e motion-ui.md
// (atributos na raiz, camada de fantasmas, ganchos de teste); data-model.md › EstadoDeMovimento e
// AnimacaoEmCurso.
//
// Regras (research.md › Decisões 1, 2 e 6):
// - estado final primeiro: quem chama já aplicou o estado no DOM; aqui só se anima de uma aparência
//   invertida até a natural. Nunca `fill: 'forwards'`/`'both'`; com atraso, `fill: 'backwards'`;
// - no máximo uma animação da biblioteca por elemento: uma nova cancela a anterior (sem fila);
// - sem movimento (reduzir, página oculta, suspensão, sem `Element.animate`) nada é criado e tudo
//   resolve na hora;
// - saídas animam um fantasma numa camada fixa (`.motion-layer`), fora do layout e do leitor de tela.
//
// Importável fora do navegador (ex.: testes de `match-ui.js` em Node): sem DOM, nada anima.
import {
  REDUCE_MOTION_KEY,
  TOKENS,
  LIMITS,
  MOTIONS,
  RING_TARGETS,
  motionCategory,
  motionDuration,
  motionEasingName,
  motionKeyframes,
  momentById,
  resolveMotion,
  readReduceMotion,
  staggerDelays,
  flipSchedule,
  listDiff,
} from './motion-core.js';
import { mascot as mascotArt } from './icons.js';

const HAS_DOM = typeof window !== 'undefined' && typeof document !== 'undefined' && !!document.documentElement;
const RING_SELECTOR = RING_TARGETS.join(', ');

/** Resultado de um movimento que não roda (já está no estado final). */
const done = () => ({ finished: Promise.resolve(), cancel() {} });

// ---------- estado efetivo ----------

const state = { os: false, app: false, hidden: false, suspendedUntil: 0 };
let suspendTimer = null;
let mql = null;
let last = null;
const listeners = new Set();
/** Animações em curso: elemento animado → registro (data-model.md › AnimacaoEmCurso). */
const active = new Map();
/** Listas já pintadas por `animateList` (a primeira pintura não anima). */
const seenLists = new WeakSet();

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isSuspended() {
  return state.suspendedUntil > Date.now();
}

function current() {
  return resolveMotion({ osReduce: state.os, appReduce: state.app, hidden: state.hidden, suspended: isSuspended() });
}

function syncRoot() {
  if (!HAS_DOM) return;
  try {
    const root = document.documentElement;
    root.setAttribute('data-motion', state.os || state.app ? 'reduce' : 'full');
    root.setAttribute('data-visible', state.hidden ? 'false' : 'true');
  } catch {
    /* ignorado */
  }
}

function notify() {
  const now = current();
  if (last && last.enabled === now.enabled && last.reason === now.reason) return;
  last = now;
  for (const cb of [...listeners]) {
    try {
      cb({ ...now });
    } catch (err) {
      console.error(err);
    }
  }
}

function osChanged() {
  try {
    state.os = !!(mql && mql.matches);
  } catch {
    state.os = false;
  }
  syncRoot();
  if (state.os) cancelMotion(document);
  notify();
}

function onVisibility() {
  const hidden = document.visibilityState === 'hidden';
  if (hidden === state.hidden) return;
  state.hidden = hidden;
  syncRoot();
  if (hidden) cancelMotion(document);
  else suspendMotion(800);
  notify();
}

function init() {
  if (!HAS_DOM) return;
  try {
    if (typeof window.matchMedia === 'function') mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    mql = null;
  }
  try {
    state.os = !!(mql && mql.matches);
  } catch {
    state.os = false;
  }
  state.app = readReduceMotion(storage()) || window.__juntaaiReduceMotion === true; // theme-boot.js: `#motion=reduce`
  state.hidden = document.visibilityState === 'hidden';
  syncRoot();
  try {
    if (mql && typeof mql.addEventListener === 'function') mql.addEventListener('change', osChanged);
    else if (mql && typeof mql.addListener === 'function') mql.addListener(osChanged);
  } catch {
    /* sem aviso de mudança */
  }
  document.addEventListener('visibilitychange', onVisibility);
  last = current();
}

init();

/** Estado efetivo agora: há movimento? (aparelho, opção do app, página oculta, suspensão) */
export function motionEnabled() {
  return HAS_DOM && current().enabled;
}

/** Avisa mudanças de `{ enabled, reason }`; devolve a função para parar de ouvir. */
export function onMotionChange(cb) {
  if (typeof cb !== 'function') return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Preferências: opção do app e ajuste do aparelho. */
export function reduceMotionPref() {
  return { app: state.app, os: state.os };
}

/** Liga/desliga "Reduzir animações": grava a chave, atualiza `<html data-motion>` e cancela o que roda. */
export function setReduceMotion(on) {
  const value = Boolean(on);
  const s = storage();
  try {
    if (s) {
      if (value) s.setItem(REDUCE_MOTION_KEY, '1');
      else s.removeItem(REDUCE_MOTION_KEY);
    }
  } catch {
    /* armazenamento bloqueado: vale só nesta página */
  }
  state.app = value;
  if (HAS_DOM) window.__juntaaiReduceMotion = value; // o theme-boot.js relê isto quando o ajuste do aparelho muda
  syncRoot();
  cancelMotion(document);
  notify();
}

/**
 * Suspende o movimento por `ms` (página que volta do segundo plano: 800; conexão que volta: 3000,
 * teto) — nenhuma animação nasce até lá ou até `resumeMotion()`.
 */
export function suspendMotion(ms = 800) {
  const until = Date.now() + Math.max(0, Number(ms) || 0);
  if (until <= state.suspendedUntil) return;
  state.suspendedUntil = until;
  if (suspendTimer) clearTimeout(suspendTimer);
  suspendTimer = setTimeout(() => {
    suspendTimer = null;
    notify();
  }, until - Date.now() + 1);
  notify();
}

/** Encerra a suspensão (quem pinta o 1º `state` depois de (re)conectar chama isto). */
export function resumeMotion() {
  state.suspendedUntil = 0;
  if (suspendTimer) {
    clearTimeout(suspendTimer);
    suspendTimer = null;
  }
  notify();
}

// ---------- base ----------

function emit(detail) {
  try {
    document.dispatchEvent(new CustomEvent('juntaai:motion', { detail }));
  } catch {
    /* sem CustomEvent */
  }
}

function finish(rec, how) {
  if (rec.state !== 'running') return;
  rec.state = how;
  if (how === 'canceled') {
    for (const a of rec.anims) {
      try {
        a.cancel();
      } catch {
        /* ignorado */
      }
    }
  }
  if (active.get(rec.el) === rec) {
    active.delete(rec.el);
    if (rec.moment && rec.el.dataset && rec.el.dataset.moment === rec.moment) delete rec.el.dataset.moment;
  }
  if (rec.onEnd) {
    try {
      rec.onEnd(how);
    } catch {
      /* ignorado */
    }
  }
  rec.resolve();
}

/** Cancela (no estado final) a animação da biblioteca em curso neste elemento. */
function stop(el) {
  const rec = active.get(el);
  if (rec) finish(rec, 'canceled');
}

const canAnimate = (el) => HAS_DOM && !!el && typeof el.animate === 'function';

let pseudoOk = null;
function pseudoSupported() {
  if (pseudoOk === null) {
    try {
      pseudoOk = typeof KeyframeEffect !== 'undefined' && 'pseudoElement' in KeyframeEffect.prototype;
    } catch {
      pseudoOk = false;
    }
  }
  return pseudoOk;
}

/**
 * Cria a animação nomeada. `parts`: animações extras do mesmo movimento (`{ target, keyframes,
 * pseudo? }`), canceladas junto. `onEnd(how)`: chamado ao terminar (`'finished'`), ao
 * cancelar (`'canceled'`) ou na hora, se nada nasceu (ex.: tirar o fantasma).
 */
function run(el, name, opts = {}, { parts = [], onEnd = null, origin = null } = {}) {
  const end = () => {
    if (onEnd) {
      try {
        onEnd();
      } catch {
        /* ignorado */
      }
    }
    return done();
  };
  if (!el || !MOTIONS[name]) return end();
  stop(el);
  if (!motionEnabled() || !canAnimate(el)) return end();

  const moment = opts.moment ? momentById(opts.moment) : null;
  const own = moment && moment.motion === name;
  const o = { ...opts };
  if (!o.category && own && moment.category) o.category = moment.category;
  const category = motionCategory(name, o);
  o.category = category;
  let duration = Number.isFinite(opts.duration) ? opts.duration : own && Number.isFinite(moment.duration) ? moment.duration : motionDuration(name, o);
  let delay = Math.max(0, Number(opts.delay) || 0);
  const cap = LIMITS[category];
  if (Number.isFinite(cap)) {
    delay = Math.min(delay, cap);
    duration = Math.min(duration, cap - delay);
  }
  if (!(duration > 0)) return end();
  const easingName = opts.easing || motionEasingName(name, o);
  const easing = TOKENS.ease[easingName] || easingName;
  const keyframes = opts.keyframes || motionKeyframes(name, o);
  const timing = { duration, delay, easing, fill: delay > 0 ? 'backwards' : 'none' };
  const id = `motion:${name}`;

  const anims = [];
  try {
    const a = el.animate(keyframes, timing);
    a.id = id;
    anims.push(a);
    for (const p of parts) {
      if (!p || !canAnimate(p.target)) continue;
      if (p.pseudo && !pseudoSupported()) continue;
      const pa = p.target.animate(p.keyframes, p.pseudo ? { ...timing, pseudoElement: p.pseudo } : timing);
      pa.id = id;
      anims.push(pa);
    }
  } catch {
    for (const a of anims) {
      try {
        a.cancel();
      } catch {
        /* ignorado */
      }
    }
    return end();
  }

  let resolve;
  const finished = new Promise((r) => (resolve = r));
  const rec = { el, name, moment: opts.moment || null, anims, state: 'running', origin, onEnd, resolve, parts: parts.map((p) => p && p.target).filter(Boolean) };
  active.set(el, rec);
  if (rec.moment && el.dataset) el.dataset.moment = rec.moment;
  Promise.all(anims.map((a) => a.finished)).then(
    () => finish(rec, 'finished'),
    () => {
      /* cancelada: `finish(rec, 'canceled')` já cuidou */
    }
  );
  emit({ name, moment: rec.moment, duration, delay, category });
  return { finished, cancel: () => finish(rec, 'canceled') };
}

/**
 * Base: anima `el` com o movimento nomeado `name`. Opções: `moment`, `duration`, `delay`, `easing`
 * (nome de token ou curva), `keyframes`, `category` e as variantes do movimento (`from`, `to`, …).
 * Com movimento desligado, resolve na hora sem criar nada.
 * @returns {{ finished: Promise<void>, cancel(): void }}
 */
export function play(el, name, opts = {}) {
  return run(el, name, opts);
}

/** Cancela (no estado final) tudo o que a biblioteca anima dentro de `rootOrEl` (padrão: a página). */
export function cancelMotion(rootOrEl = HAS_DOM ? document : null) {
  if (!rootOrEl) return;
  const all = rootOrEl === (HAS_DOM ? document : null);
  const inside = (n) => !!n && (n === rootOrEl || (typeof rootOrEl.contains === 'function' && rootOrEl.contains(n)));
  for (const rec of [...active.values()]) {
    if (all || inside(rec.el) || inside(rec.origin) || rec.parts.some(inside)) finish(rec, 'canceled');
  }
}

// ---------- fantasmas ----------

function layer() {
  let l = document.querySelector('body > .motion-layer');
  if (!l) {
    l = document.createElement('div');
    l.className = 'motion-layer';
    l.setAttribute('aria-hidden', 'true');
    document.body.appendChild(l);
  }
  return l;
}

function scrub(node) {
  if (node.nodeType !== 1) return;
  node.removeAttribute('id');
  node.removeAttribute('data-moment');
  node.removeAttribute('name');
  for (const c of node.querySelectorAll('[id]')) c.removeAttribute('id');
  // Sem `name`: um rádio clonado não pode desmarcar o original do mesmo grupo.
  for (const c of node.querySelectorAll('[name]')) c.removeAttribute('name');
}

/**
 * Fantasma de `el` na `.motion-layer`, no retângulo `rect` (padrão: o atual). `context` é o pai que
 * `el` tinha: seus ancestrais viram cascas com `display: contents`, para os seletores descendentes do
 * CSS continuarem valendo no clone. Sempre `aria-hidden` e `inert`.
 */
function makeGhost(el, rect, context) {
  if (!HAS_DOM || !el || !document.body) return null;
  const r = rect || el.getBoundingClientRect();
  const clone = el.cloneNode(true);
  scrub(clone);
  clone.setAttribute('aria-hidden', 'true');
  clone.setAttribute('inert', '');
  clone.classList.add('motion-ghost');
  Object.assign(clone.style, {
    position: 'absolute',
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: '0',
    boxSizing: 'border-box',
    pointerEvents: 'none',
  });
  let node = clone;
  let p = context || null;
  for (let depth = 0; p && p.nodeType === 1 && p !== document.body && p !== document.documentElement && depth < 8; depth++) {
    const shell = p.cloneNode(false);
    scrub(shell);
    shell.removeAttribute('hidden');
    shell.setAttribute('aria-hidden', 'true');
    shell.style.display = 'contents';
    shell.appendChild(node);
    node = shell;
    p = p.parentElement;
  }
  layer().appendChild(node);
  clone._motionRoot = node;
  return clone;
}

function dropGhost(g) {
  if (!g) return;
  const root = g._motionRoot || g;
  const l = root.parentNode;
  root.remove();
  if (l && l.classList && l.classList.contains('motion-layer') && !l.firstChild) l.remove();
}

/** Fantasma de `el` na camada fixa, na posição atual (quem chama anima e remove). */
export function ghost(el) {
  return makeGhost(el, null, el && el.parentElement);
}

// ---------- movimentos de interface ----------

/** Entrada: `from` = below | left | right | pop | bounce | fade | dim. */
export function entrar(el, { from = 'below', ...o } = {}) {
  const opts = { ...o, from };
  if (from === 'dim' && opts.opacity === undefined && el && HAS_DOM) {
    stop(el);
    try {
      const v = parseFloat(getComputedStyle(el).opacity);
      opts.opacity = Number.isFinite(v) ? v : 1;
    } catch {
      opts.opacity = 1;
    }
  }
  return run(el, 'entrar', opts);
}

/**
 * Saída: tira `el` do DOM na hora e anima um fantasma (`to` = below | left | right | fade).
 * `keep: true` deixa `el` no lugar (quem chama o esconde) e só anima o fantasma.
 */
export function sair(el, { to = 'below', ...o } = {}) {
  return leave(el, 'sair', { ...o, to });
}

/** Saída em fantasma (`sair` e `capturar`). */
function leave(el, name, { keep = false, ...o } = {}) {
  if (!el) return done();
  const parent = el.parentElement;
  let g = null;
  stop(el);
  if (motionEnabled() && el.isConnected && canAnimate(el)) {
    const r = el.getBoundingClientRect();
    if (r.width || r.height) g = makeGhost(el, r, parent);
  }
  if (!keep) el.remove();
  if (!g) return done();
  return run(g, name, o, { origin: parent, onEnd: () => dropGhost(g) });
}

/** Seleção (`off: true` = desmarcar); `badge`: selo que aparece junto (opacidade). */
export function selecionar(el, { off = false, badge = null, ...o } = {}) {
  const parts = !off && badge ? [{ target: badge, keyframes: motionKeyframes('selecionar', {}, 'badge') }] : [];
  return run(el, 'selecionar', { ...o, off }, { parts });
}

/** Destaque único (nunca em laço): escala e, nos alvos com `::after` declarado, o anel/brilho. */
export function destacar(el, o = {}) {
  let ring = false;
  try {
    ring = !!el && typeof el.matches === 'function' && el.matches(RING_SELECTOR);
  } catch {
    ring = false;
  }
  const parts = ring ? [{ target: el, pseudo: '::after', keyframes: motionKeyframes('destacar', {}, 'ring') }] : [];
  return run(el, 'destacar', o, { parts });
}

/** Recusa (tremido curto), junto da mensagem de erro. */
export function recusar(el, o = {}) {
  return run(el, 'recusar', o);
}

/** FLIP: `el` já está no lugar novo; anima a partir do retângulo antigo `fromRect`. */
export function deslocar(el, fromRect, { cells = 1, ...o } = {}) {
  if (!el || !fromRect) return done();
  stop(el);
  if (!motionEnabled() || !canAnimate(el)) return done();
  const to = el.getBoundingClientRect();
  const dx = fromRect.left - to.left;
  const dy = fromRect.top - to.top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return done();
  return run(el, 'deslocar', { ...o, cells, dx: Math.round(dx), dy: Math.round(dy) });
}

function all(handles) {
  const list = handles.filter(Boolean);
  return {
    finished: Promise.all(list.map((h) => h.finished)).then(() => {}),
    cancel() {
      for (const h of list) h.cancel();
    },
  };
}

/** Entrada em sequência (lista que aparece): a lista inteira fica parada em ≤ 400 ms. */
export function stagger(els, { moment, from = 'below' } = {}) {
  const list = [...(els || [])].filter(Boolean);
  const delays = staggerDelays(list.length);
  return all(list.map((el, i) => entrar(el, { from, delay: delays[i], category: 'list', moment })));
}

/**
 * Lista com diferença por chave: mede os filhos, roda `rebuild()` (que redesenha o conteúdo),
 * mede de novo e anima entradas (`entrar`), saídas (`sair` em fantasma) e trocas de lugar
 * (`deslocar`). A primeira chamada para um `container` só pinta (linha de base, FR-008); por isso o
 * `container` deve ser o mesmo elemento entre as pinturas. Uma chamada nova durante a anterior
 * cancela tudo e recomeça do estado atual.
 * Opções: `moment` (entradas), `leaveMoment` e `moveMoment` (padrão: `moment`), `from`.
 */
export function animateList(container, keyOf, rebuild, { moment, leaveMoment = moment, moveMoment = moment, from = 'below' } = {}) {
  const key = (el) => {
    try {
      const k = keyOf(el);
      return k === undefined || k === null ? null : String(k);
    } catch {
      return null;
    }
  };
  if (!container) {
    if (typeof rebuild === 'function') rebuild();
    return done();
  }
  const first = !seenLists.has(container);
  seenLists.add(container);
  cancelMotion(container);
  const animate = !first && motionEnabled();
  const before = new Map();
  if (animate) {
    for (const child of container.children) {
      const k = key(child);
      if (k !== null && !before.has(k)) before.set(k, { el: child, rect: child.getBoundingClientRect() });
    }
  }
  if (typeof rebuild === 'function') rebuild();
  if (!animate) return done();
  const after = new Map();
  for (const child of container.children) {
    const k = key(child);
    if (k !== null && !after.has(k)) after.set(k, child);
  }
  const diff = listDiff([...before.keys()], [...after.keys()]);
  const handles = [];
  for (const k of diff.left) {
    const { el, rect } = before.get(k);
    if (el.isConnected) continue; // `rebuild` não tirou o elemento: nada a animar
    if (!rect.width && !rect.height) continue;
    const g = makeGhost(el, rect, container);
    if (g) handles.push(run(g, 'sair', { to: 'fade', list: true, moment: leaveMoment }, { origin: container, onEnd: () => dropGhost(g) }));
  }
  for (const k of diff.entered) handles.push(entrar(after.get(k), { from, moment }));
  for (const k of diff.kept) handles.push(deslocar(after.get(k), before.get(k).rect, { cells: 1, category: 'ui', moment: moveMoment }));
  return all(handles);
}

// ---------- movimentos de jogo (US5: specs 009 a 019) ----------

/** Aplica `curve` a cada trecho entre quadros (a curva do efeito inteiro tiraria os trechos da hora). */
const perSegment = (frames, curve) => frames.map((f) => ({ ...f, easing: f.easing || TOKENS.ease[curve] }));

/**
 * Gravidade: `el` já está na casa final; cai de `rows` linhas acima e assenta. `cell`: passo entre
 * linhas em px (padrão: a altura do próprio `el`; informe-o se a peça for menor que a casa).
 */
export function cair(el, { rows = 1, cell, ...o } = {}) {
  if (!el) return done();
  stop(el);
  if (!motionEnabled() || !canAnimate(el)) return done();
  const opts = { ...o, rows, cell: Number.isFinite(cell) ? cell : el.offsetHeight || el.getBoundingClientRect().height };
  return run(el, 'cair', { ...opts, easing: 'linear', keyframes: perSegment(motionKeyframes('cair', opts), 'fall') });
}

/**
 * `virar`/`revelar`: fotografa a face antiga em fantasmas, aplica a nova (`apply`, sempre chamada uma
 * vez, com ou sem movimento) e anima. O fantasma é parte da animação da peça: some junto com ela.
 */
function flip(name, els, apply, o = {}) {
  const list = (els && els.nodeType ? [els] : [...(els || [])]).filter(Boolean);
  for (const el of list) stop(el);
  const animate = motionEnabled();
  const rects = animate ? list.map((el) => (el.isConnected && canAnimate(el) ? el.getBoundingClientRect() : null)) : [];
  const ghosts = rects.map((r, i) => (r && (r.width || r.height) ? makeGhost(list[i], r, list[i].parentElement) : null));
  try {
    if (typeof apply === 'function') apply();
  } catch (err) {
    ghosts.forEach(dropGhost);
    throw err;
  }
  if (!animate) return done();
  const each = Number.isFinite(o.duration) ? o.duration : motionDuration(name, o);
  const delays = flipSchedule(list.length, { each });
  return all(
    list.map((el, i) => {
      const g = ghosts[i];
      if (!g) return null;
      if (!el.isConnected) {
        dropGhost(g); // `apply` trocou o elemento: nada a animar
        return null;
      }
      return run(
        el,
        name,
        { ...o, duration: each, delay: delays[i], easing: 'linear', keyframes: perSegment(motionKeyframes(name, o), 'move') },
        { parts: [{ target: g, keyframes: perSegment(motionKeyframes(name, o, 'old'), 'move') }], onEnd: () => dropGhost(g) }
      );
    })
  );
}

/**
 * Vira uma ou várias peças de duas faces. `applyFace()` aplica a face nova nos mesmos elementos
 * (estado final) antes do movimento; em sequência, tudo termina em ≤ 600 ms.
 */
export function virar(els, applyFace, o = {}) {
  return flip('virar', els, applyFace, o);
}

/**
 * Revela uma carta/peça. Só chame quando a visão DAQUELE assento já tem o conteúdo (FR-028): o
 * fantasma leva só o que estava na tela (o verso) e `applyContent()` põe o conteúdo no DOM.
 */
export function revelar(el, applyContent, o = {}) {
  return flip('revelar', el, applyContent, o);
}

/** Captura: tira a peça do DOM na hora; um fantasma encolhe e some. `keep` como em `sair`. */
export function capturar(el, o = {}) {
  return leave(el, 'capturar', o);
}

/** Dado: o valor do host já está no DOM; gira duas voltas e para nele (nenhum número falso). */
export function rolarDado(el, o = {}) {
  return run(el, 'rolar-dado', o);
}

/** Contagem em curso por barra: uma nova na mesma barra substitui a anterior. */
const countdowns = new WeakMap();

/**
 * Barra de tempo (a referência é o texto com os segundos). `endsAt` e `now` são do mesmo relógio (o
 * do host, se a visão o informar): vale a diferença entre eles; `total` é a duração cheia em ms.
 * Com movimento, diminui contínua até 0. Sem ele, ou se a animação for cancelada, anda em degraus de
 * 1 s e retoma do tempo restante quando puder: nunca fica vazia antes da hora. `stop()` (chame no
 * `unmount` e quando o relógio parar) deixa a barra onde está.
 * @returns {{ stop(): void }}
 */
export function contarTempo(bar, { endsAt, total, now = Date.now() } = {}) {
  if (!HAS_DOM || !bar) return { stop() {} };
  const previous = countdowns.get(bar);
  if (previous) previous.stop();

  const end = Date.now() + Math.max(0, Number(endsAt) - Number(now) || 0);
  const left = () => Math.max(0, end - Date.now());
  const full = Number(total) > 0 ? Number(total) : left();
  const share = (ms) => (full > 0 ? Math.min(1, ms / full) : 0);
  const paint = (ms) => {
    bar.style.transform = `scaleX(${share(ms)})`;
  };
  let anim = null;
  let timer = null;
  let over = false;
  let unsubscribe = () => {};

  function close(ms) {
    if (over) return;
    over = true;
    unsubscribe();
    clearTimeout(timer);
    if (countdowns.get(bar) === handle) countdowns.delete(bar);
    if (anim) anim.cancel();
    paint(ms);
  }

  function steps() {
    clearTimeout(timer);
    const ms = left();
    if (!ms) return close(0);
    paint(Math.ceil(ms / 1000) * 1000);
    timer = setTimeout(() => {
      if (!bar.isConnected) close(left()); // tela desmontada sem `stop()`
      else if (motionEnabled()) start();
      else steps();
    }, ms % 1000 || 1000);
  }

  function start() {
    clearTimeout(timer);
    const ms = left();
    if (!ms) return close(0);
    paint(0); // estado final primeiro
    let live = true;
    const h = run(
      bar,
      'contar-tempo',
      { from: share(ms), remaining: ms },
      {
        onEnd: (how) => {
          live = false;
          anim = null;
          if (over) return;
          // Fim natural: os relógios da animação e do sistema podem diferir por alguns ms.
          if (how === 'finished' && left() < 1000) close(0);
          else steps();
        },
      }
    );
    if (live) anim = h;
  }

  const handle = { stop: () => close(left()) };
  countdowns.set(bar, handle);
  bar.style.transformOrigin = 'left center';
  bar.style.transition = 'none';
  unsubscribe = onMotionChange(({ enabled }) => {
    if (enabled && !anim && !over) start();
  });
  start();
  return handle;
}

// ---------- celebração ----------

/** Peças de confete (SC-006: no máximo 36). */
const CONFETTI_PIECES = 36;
/** A sobreposição fecha sozinha neste tempo (LIMITS.celebrate). */
const CELEBRATE_MS = LIMITS.celebrate;
/** Celebração aberta agora (só uma por vez). */
let openCelebration = null;

function lowLandscape() {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches;
  } catch {
    return false;
  }
}

function makeEl(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

/**
 * Celebração (motion-api.md › comemorar). Com `mascotEl` (ex.: `img.match-win-mascot` já na tela)
 * faz só o pulo de 560 ms nesse elemento, sem sobreposição. Sem ele, abre a sobreposição
 * `.motion-celebrate` (`role="alert"`) com o mascote "comemorando" (pulo de 560 ms), confete de 36
 * peças nas cores `--confetti-1..4` (quedas de 1,6–2,2 s, atraso ≤ 0,4 s), título e subtítulo; ela
 * fecha sozinha em 3000 ms ou com um toque, que só fecha (não passa para o que está embaixo).
 * `area`: 'full' | 'compact' (padrão: 'compact' em paisagem baixa, para não cobrir a barra de ações).
 * Com movimento desligado, só a faixa estática com o mascote na pose (FR-013).
 * @returns {{ close(): void, el: Element | null }}
 */
export function comemorar({ mascot = true, mascotEl = null, confetti = true, title = '', subtitle = '', area, moment = null } = {}) {
  if (mascotEl) {
    const h = run(mascotEl, 'comemorar', { moment });
    return { close: () => h.cancel(), el: null };
  }
  if (!HAS_DOM || !document.body) return { close() {}, el: null };
  if (openCelebration) openCelebration.close();

  const compact = area === 'compact' || (area !== 'full' && lowLandscape());
  const root = makeEl('div', `motion-celebrate${compact ? ' is-compact' : ''}`);
  root.setAttribute('role', 'alert');
  const stack = makeEl('div', 'motion-celebrate-stack');
  let hop = null;
  if (mascot) {
    hop = mascotArt('mascot motion-celebrate-mascot', 'comemorando', { halo: true });
    stack.append(hop);
  }
  const box = makeEl('div', 'motion-celebrate-box');
  if (title) box.append(makeEl('div', 'motion-celebrate-title', title));
  if (subtitle) box.append(makeEl('div', 'motion-celebrate-sub', subtitle));
  box.append(makeEl('div', 'motion-celebrate-hint small', 'Toque para fechar'));
  stack.append(box);

  const animate = motionEnabled();
  let rain = null;
  if (confetti && animate) {
    rain = makeEl('div', 'motion-confetti');
    rain.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < CONFETTI_PIECES; i++) {
      const piece = makeEl('i', `c${(i % 4) + 1}`);
      // Posição de saída (layout, não cor): espalhadas pela largura, sem passar das bordas.
      piece.style.left = `${Math.min(96, ((i + 0.25 + Math.random() * 0.5) * 100) / CONFETTI_PIECES)}%`;
      rain.append(piece);
    }
    root.append(rain);
  }
  root.append(stack);
  document.body.append(root);

  let timer = null;
  const handle = {
    el: root,
    close() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (openCelebration === handle) openCelebration = null;
      if (!root.isConnected) return;
      cancelMotion(root);
      root.remove();
    },
  };
  openCelebration = handle;
  // Um toque só fecha (exceção do FR-005): o clique não chega ao que está embaixo.
  root.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handle.close();
  });
  timer = setTimeout(() => handle.close(), CELEBRATE_MS);

  if (animate) {
    const img = hop ? hop.querySelector('img') || hop : null;
    if (img) run(img, 'comemorar', { moment });
    if (rain) {
      for (const piece of rain.children) {
        const o = {
          piece: true,
          fall: 1600 + Math.round(Math.random() * 600),
          x: Math.round((Math.random() - 0.5) * 80),
          turn: Math.round((Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 360)),
        };
        run(piece, 'comemorar', { ...o, moment, delay: Math.round(Math.random() * 400), keyframes: motionKeyframes('comemorar', o, 'confetti') });
      }
    }
  }
  return handle;
}
