// Feature 008 (animações), T005: lint dos CSS de public/ (exceto public/js/vendor/).
// Regras: specs/008-animacoes/contracts/motion-ui.md › Regras de CSS (research.md › Decisão 13):
// - transition/transition-property/animation só sobre transform e opacity;
// - @keyframes só com transform/opacity e com prefixo `motion-` (animation-name também);
// - durações e atrasos só por token (`var(--dur-*)` ou `calc()` de um token); literal só `0.001ms`
//   no bloco reduzido;
// - curvas só por token (`var(--ease-*)`);
// - `infinite` só nos laços permitidos, dentro de `@media (prefers-reduced-motion: no-preference)`
//   e de `:root[data-motion="full"]`.
// EXCECOES lista as violações herdadas da 3.3.0 (geradas pela primeira execução deste lint e
// conferidas com research.md › Estado atual). O teste falha se aparecer violação nova OU se uma
// exceção listada deixar de existir (quem migra um trecho tira a linha daqui no mesmo commit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');

/** Laços permitidos (FR-006): radar (ondas), mascote procurando/esperando, pensando, BINGO! pronto, onda do Início. */
const LOOP_SELECTORS = ['.radar', '.mascot.pose-procurando', '.mascot.pose-esperando', '.match-thinking i', '.bingo-btn.ready', '.hero-mascot'];

const ALLOWED_PROPS = new Set(['transform', 'opacity']);
const KEYFRAME_PROPS = new Set(['transform', 'opacity', 'animation-timing-function']);
const EASING_WORDS = new Set(['ease', 'linear', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end']);
const ANIMATION_WORDS = new Set([
  ...EASING_WORDS,
  'infinite',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'none',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'initial',
  'inherit',
  'unset',
]);

// ---------- leitura ----------

function cssFiles(dir = PUBLIC, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (relative(PUBLIC, p).replace(/\\/g, '/') === 'js/vendor') continue;
      cssFiles(p, out);
    } else if (e.name.endsWith('.css')) out.push(p);
  }
  return out.sort();
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * Analisador mínimo: devolve as regras `{ selector, media: string[], keyframes: string|null, decls }`.
 * `media` = preâmbulos dos @media/@supports em volta; `keyframes` = nome quando dentro de @keyframes.
 */
export function parseCss(src) {
  const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const keyframes = [];
  let i = 0;
  function block(media, kf) {
    let buf = '';
    while (i < css.length) {
      const c = css[i];
      if (c === '{') {
        i++;
        const prelude = clean(buf);
        buf = '';
        if (/^@(-webkit-)?keyframes\b/.test(prelude)) {
          const name = prelude.split(/\s+/)[1];
          keyframes.push(name);
          block(media, name);
        } else if (/^@(media|supports|layer|container)\b/.test(prelude)) {
          block([...media, prelude], kf);
        } else if (/^@/.test(prelude)) {
          block(media, kf); // @font-face e afins: declarações sem movimento
        } else {
          const start = i;
          let depth = 1;
          while (i < css.length && depth) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}') depth--;
            i++;
          }
          const body = css.slice(start, i - 1);
          const decls = [];
          for (const part of splitTop(body, ';')) {
            const k = part.indexOf(':');
            if (k < 0) continue;
            decls.push({ prop: part.slice(0, k).trim().toLowerCase(), value: clean(part.slice(k + 1).replace(/!important/i, '')) });
          }
          rules.push({ selector: prelude, media, keyframes: kf, decls });
        }
      } else if (c === '}') {
        i++;
        return;
      } else if (c === ';' && /^\s*@/.test(buf)) {
        buf = ''; // @import/@charset
        i++;
      } else {
        buf += c;
        i++;
      }
    }
  }
  block([], null);
  return { rules, keyframes };
}

/** Divide no separador fora de parênteses. */
function splitTop(s, sep) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === sep && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Palavras de um valor, mantendo funções `f(...)` inteiras. */
function tokens(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of value) {
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (/\s/.test(c) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

const isTime = (t) => /^-?\d*\.?\d+m?s$/i.test(t);
const isTokenTime = (t) => /^var\(--dur-[\w-]+\)$/.test(t) || (/^calc\(/.test(t) && /var\(--dur-/.test(t) && !/\d*\.?\d+m?s\b/.test(t.replace(/var\([^)]*\)/g, '')));
const isEasing = (t) => EASING_WORDS.has(t) || /^(cubic-bezier|steps)\(/.test(t) || /^var\(--ease-[\w-]+\)$/.test(t);

/** Curva escrita à mão (palavra ou função) em vez de `var(--ease-*)`. */
const isLiteralEasing = (t) => isEasing(t) && !/^var\(/.test(t);

const inReduced = (r) => r.media.some((m) => /prefers-reduced-motion:\s*reduce/.test(m)) || /data-motion="reduce"/.test(r.selector);

// ---------- verificação ----------

/** Lista de violações `arquivo › seletor › problema` (únicas). */
export function lint(file, src) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const { rules, keyframes } = parseCss(src);
  const out = new Set();
  const add = (sel, what) => out.add(`${rel} › ${clean(sel)} › ${what}`);

  for (const name of keyframes) if (!/^motion-/.test(name)) add(`@keyframes ${name}`, 'nome sem prefixo motion-');

  for (const r of rules) {
    if (r.keyframes) {
      for (const d of r.decls) {
        if (!KEYFRAME_PROPS.has(d.prop)) add(`@keyframes ${r.keyframes}`, `quadro com ${d.prop}`);
        else if (d.prop === 'animation-timing-function' && isLiteralEasing(d.value)) add(`@keyframes ${r.keyframes}`, `curva literal ${d.value}`);
      }
      continue;
    }
    const reduced = inReduced(r);
    const checkTime = (t, what) => {
      if (isTokenTime(t)) return;
      if (isTime(t) && reduced && /^0?\.001ms$/i.test(t)) return;
      add(r.selector, `${what} literal ${t}`);
    };
    for (const d of r.decls) {
      const v = d.value;
      if (v === 'none' || v === 'initial' || v === 'unset' || v === 'inherit') continue;
      if (/^(transition|animation)(-timing-function)?$/.test(d.prop)) {
        for (const item of splitTop(v, ',')) for (const t of tokens(item.trim())) if (isLiteralEasing(t)) add(r.selector, `curva literal ${t}`);
      }
      if (d.prop === 'transition') {
        for (const item of splitTop(v, ',')) {
          let prop = null;
          for (const t of tokens(item.trim())) {
            if (isTime(t) || /^(var|calc)\(/.test(t)) {
              if (!isEasing(t)) checkTime(t, 'duração');
            } else if (!isEasing(t) && prop === null) prop = t;
          }
          prop = prop || 'all';
          if (!ALLOWED_PROPS.has(prop)) add(r.selector, `transition de ${prop}`);
        }
      } else if (d.prop === 'transition-property') {
        for (const p of splitTop(v, ',').map((x) => x.trim())) if (!ALLOWED_PROPS.has(p)) add(r.selector, `transition de ${p}`);
      } else if (d.prop === 'transition-duration' || d.prop === 'transition-delay' || d.prop === 'animation-duration' || d.prop === 'animation-delay') {
        for (const t of splitTop(v, ',').map((x) => x.trim())) checkTime(t, d.prop.endsWith('delay') ? 'atraso' : 'duração');
      } else if (d.prop === 'animation') {
        for (const item of splitTop(v, ',')) {
          for (const t of tokens(item.trim())) {
            if (isTime(t) || /^(var|calc)\(/.test(t)) {
              if (!isEasing(t)) checkTime(t, 'duração');
            } else if (t === 'infinite') {
              checkInfinite(r, add);
            } else if (!ANIMATION_WORDS.has(t) && !isEasing(t) && !/^\d+(\.\d+)?$/.test(t) && !/^motion-/.test(t)) {
              add(r.selector, `animation ${t} sem prefixo motion-`);
            }
          }
        }
      } else if (d.prop === 'animation-name') {
        for (const t of splitTop(v, ',').map((x) => x.trim())) if (t !== 'none' && !/^motion-/.test(t)) add(r.selector, `animation ${t} sem prefixo motion-`);
      } else if (d.prop === 'animation-iteration-count') {
        if (/\binfinite\b/.test(v)) checkInfinite(r, add);
      }
    }
  }
  return [...out];
}

function checkInfinite(r, add) {
  const allowed = LOOP_SELECTORS.some((s) => r.selector.includes(s));
  const guarded = r.media.some((m) => /prefers-reduced-motion:\s*no-preference/.test(m)) && splitTop(r.selector, ',').every((s) => /:root\[data-motion="full"\]/.test(s));
  if (!allowed) add(r.selector, 'infinite fora dos laços permitidos');
  else if (!guarded) add(r.selector, 'infinite sem no-preference e :root[data-motion="full"]');
}

function allViolations() {
  return cssFiles().flatMap((f) => lint(f, readFileSync(f, 'utf8')));
}

/**
 * Violações herdadas (3.3.0). Cada migração (T016, T020, T023, T024, polimento) tira daqui as
 * linhas que resolveu. Lista final esperada: vazia (FR-032).
 */
const EXCECOES = [];

test('lint: nenhuma violação nova nos CSS de public/', () => {
  const allowed = new Set(EXCECOES);
  const fresh = allViolations().filter((v) => !allowed.has(v));
  assert.deepEqual(fresh, [], `violações novas:\n${fresh.join('\n')}`);
});

test('lint: toda exceção listada ainda existe (tire da lista o que já foi migrado)', () => {
  const now = new Set(allViolations());
  const gone = EXCECOES.filter((v) => !now.has(v));
  assert.deepEqual(gone, [], `exceções resolvidas, remova de EXCECOES:\n${gone.join('\n')}`);
  assert.equal(new Set(EXCECOES).size, EXCECOES.length, 'exceções repetidas');
});

test('lint reconhece os casos do contrato', () => {
  const f = join(PUBLIC, 'x.css');
  const v = (css) => lint(f, css).map((s) => s.split(' › ').slice(1).join(' › ')).sort();
  const same = (got, want) => assert.deepEqual(got, [...want].sort());
  same(v('.a { transition: transform var(--dur-press) var(--ease-move), opacity var(--dur-press); }'), []);
  same(v('.a { transition: background 0.3s ease; }'), ['.a › curva literal ease', '.a › duração literal 0.3s', '.a › transition de background']);
  same(v('.a { transition: filter var(--dur-fast); }'), ['.a › transition de filter']);
  same(v('.a { transition: var(--dur-fast); }'), ['.a › transition de all']);
  same(v('.a { transition-property: box-shadow; }'), ['.a › transition de box-shadow']);
  same(v('.a { transition: none; animation: none; }'), []);
  same(v('@keyframes motion-x { from { opacity: 0; transform: scale(0.9); } }'), []);
  same(v('@keyframes fade { from { background: red; } }'), ['@keyframes fade › nome sem prefixo motion-', '@keyframes fade › quadro com background']);
  same(v('.a { animation: motion-x var(--dur-base) var(--ease-enter); }'), []);
  same(v('.a { animation: motion-x var(--dur-base) cubic-bezier(0.2, 0.6, 0.35, 1); }'), ['.a › curva literal cubic-bezier(0.2, 0.6, 0.35, 1)']);
  same(v('.a { transition-timing-function: var(--ease-move), steps(4, end); }'), ['.a › curva literal steps(4, end)']);
  same(v('@keyframes motion-x { 50% { opacity: 0; animation-timing-function: linear; } }'), ['@keyframes motion-x › curva literal linear']);
  same(v('.a { animation: fade 0.2s ease; }'), ['.a › curva literal ease', '.a › duração literal 0.2s', '.a › animation fade sem prefixo motion-']);
  same(v('.a { animation-delay: calc(var(--dur-game-max) / 3); }'), []);
  same(v('.a { animation-delay: 0.9s; }'), ['.a › atraso literal 0.9s']);
  same(v('@media (prefers-reduced-motion: reduce) { * { animation-duration: 0.001ms !important; } }'), []);
  same(v(':root[data-motion="reduce"] * { transition-duration: 0.001ms !important; }'), []);
  same(v('.a { animation-duration: 0.001ms; }'), ['.a › duração literal 0.001ms']);
  same(
    v('@media (prefers-reduced-motion: no-preference) { :root[data-motion="full"] .bingo-btn.ready { animation: motion-pulsar var(--dur-base) var(--ease-move) infinite alternate; } }'),
    []
  );
  same(v('@media (prefers-reduced-motion: no-preference) { .bingo-btn.ready { animation: motion-pulsar var(--dur-base) infinite; } }'), [
    '.bingo-btn.ready › infinite sem no-preference e :root[data-motion="full"]',
  ]);
  same(v('@media (prefers-reduced-motion: no-preference) { :root[data-motion="full"] .x { animation: motion-y var(--dur-base) infinite; } }'), [
    ':root[data-motion="full"] .x › infinite fora dos laços permitidos',
  ]);
});
