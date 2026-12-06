// Feature 008 (animações), T004: estado efetivo do movimento, leitura da opção "Reduzir animações"
// e aplicação de `<html data-motion>` antes do primeiro quadro.
// Contratos: specs/008-animacoes/data-model.md › EstadoDeMovimento e PreferenciaReduzirAnimacoes;
// contracts/motion-ui.md › Atributos na raiz. Por decisão de T002 (plan.md › Summary), o script
// clássico do <head> é o `public/js/theme-boot.js` da 007, estendido com o bloco de movimento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { resolveMotion, readReduceMotion, REDUCE_MOTION_KEY } from '../public/js/motion-core.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BOOT = join(ROOT, 'public', 'js', 'theme-boot.js');

// ---------- resolveMotion ----------

test('resolveMotion: 16 combinações, motivo na ordem os, app, hidden, suspended', () => {
  const B = [false, true];
  let n = 0;
  for (const osReduce of B) {
    for (const appReduce of B) {
      for (const hidden of B) {
        for (const suspended of B) {
          n++;
          const out = resolveMotion({ osReduce, appReduce, hidden, suspended });
          const enabled = !osReduce && !appReduce && !hidden && !suspended;
          const reason = osReduce ? 'os' : appReduce ? 'app' : hidden ? 'hidden' : suspended ? 'suspended' : null;
          assert.deepEqual(out, { enabled, reason }, JSON.stringify({ osReduce, appReduce, hidden, suspended }));
        }
      }
    }
  }
  assert.equal(n, 16);
  assert.deepEqual(resolveMotion(), { enabled: true, reason: null });
});

// ---------- readReduceMotion ----------

function storage(initial = {}, { throws = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(k) {
      if (throws) throw new Error('bloqueado');
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      if (throws) throw new Error('bloqueado');
      data.set(k, String(v));
    },
    removeItem(k) {
      if (throws) throw new Error('bloqueado');
      data.delete(k);
    },
  };
}

test('readReduceMotion: "1" liga; ausente, "0", "true" e armazenamento que lança desligam', () => {
  assert.equal(readReduceMotion(storage({ [REDUCE_MOTION_KEY]: '1' })), true);
  assert.equal(readReduceMotion(storage()), false);
  assert.equal(readReduceMotion(storage({ [REDUCE_MOTION_KEY]: '0' })), false);
  assert.equal(readReduceMotion(storage({ [REDUCE_MOTION_KEY]: 'true' })), false);
  assert.equal(readReduceMotion(storage({ [REDUCE_MOTION_KEY]: '1' }, { throws: true })), false);
  assert.equal(readReduceMotion(null), false);
  assert.equal(readReduceMotion(undefined), false);
});

// ---------- script do <head> ----------

/** `matchMedia` falso: `reduce` vale para `(prefers-reduced-motion: reduce)`; `fire()` muda e avisa. */
function fakeMatchMedia(reduce, { legacy = false } = {}) {
  const state = { reduce: Boolean(reduce) };
  const lists = [];
  function matchMedia(query) {
    const listeners = new Set();
    const q = String(query);
    const mql = {
      media: q,
      get matches() {
        if (/prefers-reduced-motion:\s*reduce/.test(q)) return state.reduce;
        if (/prefers-reduced-motion:\s*no-preference/.test(q)) return !state.reduce;
        return false;
      },
      addListener: (cb) => listeners.add(cb),
      removeListener: (cb) => listeners.delete(cb),
      _listeners: listeners,
    };
    if (!legacy) {
      mql.addEventListener = (type, cb) => type === 'change' && listeners.add(cb);
      mql.removeEventListener = (type, cb) => type === 'change' && listeners.delete(cb);
    }
    lists.push(mql);
    return mql;
  }
  matchMedia.fire = (next) => {
    state.reduce = Boolean(next);
    for (const mql of lists) for (const cb of [...mql._listeners]) cb({ matches: mql.matches, media: mql.media });
  };
  return matchMedia;
}

function fakeDocument() {
  const attrs = new Map();
  const root = {
    style: {},
    dataset: {},
    setAttribute: (n, v) => attrs.set(n, String(v)),
    getAttribute: (n) => (attrs.has(n) ? attrs.get(n) : null),
    removeAttribute: (n) => attrs.delete(n),
  };
  return { root, documentElement: root, querySelector: () => null };
}

/** Roda o script clássico num contexto `node:vm`; `local: 'throws'` faz o acesso lançar. */
function runBoot({ local = storage(), matchMedia, document = fakeDocument(), hash = '' } = {}) {
  const sandbox = { document, URLSearchParams, location: { search: '', href: 'http://localhost/', pathname: '/', hash } };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  if (local === 'throws') {
    Object.defineProperty(sandbox, 'localStorage', {
      get() {
        throw new Error('bloqueado');
      },
    });
  } else if (local) {
    sandbox.localStorage = local;
  }
  if (matchMedia) sandbox.matchMedia = matchMedia;
  vm.createContext(sandbox);
  let threw = null;
  try {
    vm.runInContext(readFileSync(BOOT, 'utf8'), sandbox, { filename: 'theme-boot.js' });
  } catch (err) {
    threw = err;
  }
  return { threw, window: sandbox, motion: () => document.root.getAttribute('data-motion') };
}

test('boot: data-motion = reduce se aparelho ou app pedem; senão full', () => {
  for (const os of [false, true]) {
    for (const app of [false, true]) {
      const out = runBoot({ local: storage(app ? { [REDUCE_MOTION_KEY]: '1' } : {}), matchMedia: fakeMatchMedia(os) });
      assert.equal(out.threw, null);
      assert.equal(out.motion(), os || app ? 'reduce' : 'full', `os=${os} app=${app}`);
    }
  }
  // Valor estranho na chave = desligada.
  assert.equal(runBoot({ local: storage({ [REDUCE_MOTION_KEY]: 'true' }), matchMedia: fakeMatchMedia(false) }).motion(), 'full');
});

test('boot: nunca lança (sem localStorage, localStorage que lança, sem matchMedia, matchMedia que lança)', () => {
  let out = runBoot({ local: null, matchMedia: undefined });
  assert.equal(out.threw, null);
  assert.equal(out.motion(), 'full');
  out = runBoot({ local: 'throws', matchMedia: fakeMatchMedia(false) });
  assert.equal(out.threw, null);
  assert.equal(out.motion(), 'full');
  out = runBoot({ local: storage({ [REDUCE_MOTION_KEY]: '1' }, { throws: true }), matchMedia: fakeMatchMedia(true) });
  assert.equal(out.threw, null);
  assert.equal(out.motion(), 'reduce', 'aparelho reduz mesmo com armazenamento bloqueado');
  out = runBoot({
    matchMedia: () => {
      throw new Error('quebrado');
    },
  });
  assert.equal(out.threw, null);
  assert.equal(out.motion(), 'full');
});

test('boot: acompanha a mudança do ajuste do aparelho (addEventListener e addListener)', () => {
  for (const legacy of [false, true]) {
    const mm = fakeMatchMedia(false, { legacy });
    const local = storage();
    const out = runBoot({ local, matchMedia: mm });
    assert.equal(out.motion(), 'full');
    mm.fire(true);
    assert.equal(out.motion(), 'reduce', `legacy=${legacy}`);
    mm.fire(false);
    assert.equal(out.motion(), 'full');
    // Com a opção do app ligada depois, a volta do aparelho mantém reduce.
    local.setItem(REDUCE_MOTION_KEY, '1');
    mm.fire(false);
    assert.equal(out.motion(), 'reduce');
  }
});

test('boot: #motion=reduce (vindo da central do app) liga e grava a opção; outro valor é ignorado', () => {
  let local = storage();
  let out = runBoot({ local, matchMedia: fakeMatchMedia(false), hash: '#motion=reduce' });
  assert.equal(out.motion(), 'reduce');
  assert.equal(local.data.get(REDUCE_MOTION_KEY), '1');
  for (const blocked of ['throws', storage({}, { throws: true }), null]) {
    const mm = fakeMatchMedia(false);
    out = runBoot({ local: blocked, matchMedia: mm, hash: '#motion=reduce' });
    assert.equal(out.threw, null);
    assert.equal(out.motion(), 'reduce', 'vale na página mesmo sem armazenamento');
    // Desligada na sala (setReduceMotion): a mudança do aparelho não a religa.
    out.window.__juntaaiReduceMotion = false;
    mm.fire(false);
    assert.equal(out.motion(), 'full');
  }
  for (const hash of ['', '#motion=full', '#motion=reduce&x=1', '#x']) {
    local = storage();
    out = runBoot({ local, matchMedia: fakeMatchMedia(false), hash });
    assert.equal(out.motion(), 'full', hash);
    assert.equal(local.data.size, 0, hash);
  }
  // Sem o fragmento, a escolha feita dentro da sala continua.
  local = storage({ [REDUCE_MOTION_KEY]: '1' });
  assert.equal(runBoot({ local, matchMedia: fakeMatchMedia(false) }).motion(), 'reduce');
});

test('boot: continua script clássico, sem rede, e lê a chave do movimento', () => {
  const src = readFileSync(BOOT, 'utf8');
  assert.doesNotMatch(src, /^\s*(import|export)\s/m);
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|EventSource|sendBeacon/);
  assert.match(src, /juntaai\.reduceMotion/);
  assert.match(src, /prefers-reduced-motion: reduce/);
});

test('páginas carregam o script do <head> antes do app.css', () => {
  for (const page of ['index.html', 'host.html', 'play.html']) {
    const html = readFileSync(join(ROOT, 'public', page), 'utf8');
    const boot = html.indexOf('<script src="/js/theme-boot.js"></script>');
    const css = html.indexOf('/css/app.css');
    assert.ok(boot > 0 && css > boot, `${page}: theme-boot.js antes do app.css`);
    assert.ok(html.indexOf('</head>') > boot, `${page}: no <head>`);
  }
});
