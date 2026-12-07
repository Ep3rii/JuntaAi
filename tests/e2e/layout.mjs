#!/usr/bin/env node
// E2E de layout da feature 005 (navegação em etapas e layout).
// Contrato: specs/005-navegacao-etapas/contracts/layout.md · roteiro: quickstart.md › Automático.
//
// Fora do `npm test` de propósito (o nome nunca termina em `.test.mjs`). Uso:
//
//   npm i --no-save playwright-core        (uma vez; não grava no package.json)
//   node tests/e2e/layout.mjs [--base http://localhost:8080] [--only central,app,catalog,history,rotation,host,player,polimento,quatro,tema,movimento]
//                             [--vp 320x640,740x360] [--timeout 3600] [--temas dark,light]
//
// Sem `--base`, sobe `node server/index.js --port <porta livre>` com tempo limite (o processo filho
// também termina sozinho se este script morrer). Capturas e `results.json` vão para tests/e2e/out/
// (ignorada pelo git). Saída: 0 = tudo OK, 1 = alguma garantia falhou, 2 = erro de infraestrutura.
//
// Alternativa ao `npm i`: `PLAYWRIGHT_CORE=<pasta do pacote playwright-core>` (ex.: cache do npx).
//
// Suíte `polimento` (feature 006): specs/006-polimento-central/quickstart.md › Automático e
// contracts/central-ui.md (SC-002 a SC-006, FR-002, FR-016 e as poses do mascote). Usa viewports
// próprios (ignora `--vp`); capturas `006-*` de Início/Criar/Entrar em 320×640, 360×740, 412×915 e
// 740×360 e `006-pose-*` (procurando, esperando, comemorando).
//
// Desde a 007 (FR-023), as suítes anteriores (`central` … `polimento`) rodam duas vezes: com
// `juntaai.theme = 'dark'` e com `'light'` (`--temas` escolhe); na rodada clara, os resultados levam o
// prefixo `[claro]` e as capturas o sufixo `-light`.
//
// Suíte `tema` (feature 007): specs/007-tema-claro-escuro/quickstart.md › Automático. Roda nas
// viewports 320×640, 360×740 e 740×360 (ou nas de `--vp`), em cada tema gravado (`withTheme`) e pelo
// Automático (`withSystem`); capturas `007-<tela>-<tema>-<vp>.png`. Utilitários: `contrastOf`,
// `checkTextContrast`, `boxesOf`/`sameBoxes`. `--passos temaJogosBingo,temaBarras` roda só os
// passos nomeados da suíte (depuração). Os passos `temaJogos*` (US3) trocam o tema na própria página
// para comparar o mesmo estado nos dois temas (capturas `007-jogos-<tela>-<tema>-<vp>.png`).
//
// Suíte `movimento` (feature 008): specs/008-animacoes/quickstart.md › Automático. Um script de início
// guarda cada evento `juntaai:motion` em `window.__motion` (`{ name, moment, duration, delay,
// category, t }`); utilitários `motionEvents`, `runningAnimations`, `sampleScroll`, `withinLimit` e
// `openRoom` (host + 2 jogadores em contextos separados). Roda uma vez (viewports próprias; `--vp`
// substitui) e cuida do próprio tema. `--passos` também filtra os passos desta suíte. O passo
// `movimentoQuadros` mede os quadros com a CPU 4× mais lenta: rode-o com o computador livre.
//
// Suíte `quatro` (feature 009): specs/009-quatro-em-linha/quickstart.md › 2 e 3. `quatroLayout` roda em
// cada viewport e tema (jogador, "Minha jogada" e miniatura do host; capturas `009-*`);
// `quatroPartida` roda uma vez em 360×740 e `quatroFicha` (cartão em Criar sala e "Como jogar"), uma
// vez por tema em 320×640 e 360×740. `quatroPendente` (jogada otimista × outra partida na mesma mesa)
// roda uma vez. `--passos` também filtra estes quatro. Sem `--vp`, `quatroLayout` inclui ainda os
// celulares deitados 780×360 e 844×390, e os dois jogadores têm apelidos de 20 caracteres.

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIMITS, MOMENTS, momentById } from '../../public/js/motion-core.js';
import { rules as quatroRules, meta as quatroMeta } from '../../public/core/games/quatro.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const OUT = join(HERE, 'out');

// ---------- argumentos ----------

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

/** Viewports do contrato (retrato, tablet, desktop e a faixa de paisagem baixa). */
export const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
  { width: 800, height: 1280 },
  { width: 1280, height: 800 },
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 740, height: 360 },
  { width: 915, height: 412 },
];

/** URLs visitadas no host Node (mesmas rotas do servidor nativo). */
export const PAGES = {
  central: '/central',
  host: '/host',
  player: '/',
};

const SUITES = ['central', 'app', 'catalog', 'history', 'rotation', 'host', 'player', 'polimento', 'quatro', 'tema', 'movimento'];
const only = new Set(String(arg('only', SUITES.join(','))).split(',').map((s) => s.trim()).filter(Boolean));
const viewports = arg('vp')
  ? String(arg('vp'))
      .split(',')
      .map((s) => s.trim().split('x').map(Number))
      .filter(([w, h]) => w > 0 && h > 0)
      .map(([width, height]) => ({ width, height }))
  : VIEWPORTS;
const GLOBAL_TIMEOUT_MS = Number(arg('timeout', 3600)) * 1000;

/**
 * Temas gravados (`juntaai.theme`) em que rodam as suítes anteriores à 007 (FR-023: garantias da
 * 005/006 nos dois temas). `--temas dark` ou `--temas light` roda só um. A suíte `tema` controla o
 * tema por conta própria e ignora esta opção.
 */
const RUN_THEMES = String(arg('temas', 'dark,light'))
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s === 'dark' || s === 'light');
/** Tema gravado da rodada atual (`null` = nenhum, como na suíte `tema`). */
let RUN_THEME = null;
/** `&theme=` que `playerUrl` acrescenta com o tema gravado da rodada (Automático não acrescenta). */
const themeParam = () => (RUN_THEME ? `&theme=${RUN_THEME}` : '');

/** Faixa de paisagem baixa (LS): `(orientation: landscape) and (max-height: 500px)`. */
export const isLS = (vp) => vp.width > vp.height && vp.height <= 500;
const vpName = (vp) => `${vp.width}x${vp.height}`;

// ---------- app simulado ----------

/** Nome de sala com exatamente 40 caracteres (limite do nome da sala). */
export const LONG_ROOM = 'Sala de Wolfgang Amadeus Mozart Albuquer';
if (Array.from(LONG_ROOM).length !== 40) throw new Error('LONG_ROOM precisa ter 40 caracteres');

/** Salas fictícias anunciadas pelo `LocalServer` falso (serviceFound) e respondidas por page.route. */
export const FAKE_ROOMS = [
  { name: LONG_ROOM, host: '10.0.0.21', port: 8080, room: { roomName: LONG_ROOM, players: 3, game: null } },
  {
    name: 'Sala da Bia',
    host: '10.0.0.22',
    port: 8081,
    room: { roomName: 'Sala da Bia', players: 5, game: { id: 'bingo', name: 'Bingo', icon: '🎱' } },
  },
  // Não responde: cartão em "Sem resposta".
  { name: 'Sala do Caio', host: '10.0.0.23', port: 8080, room: null },
];

/**
 * Roda na página antes de qualquer script (page.addInitScript): `window.Capacitor` com
 * `isNativePlatform() === true`, plugin `LocalServer` falso (contrato native-bridge) que anuncia as
 * salas em `startDiscovery()` e plugin `App` falso. `window.__juntaaiSim` expõe `emit()` e o registro
 * de chamadas para os fluxos.
 */
function installSimulatedApp(cfg) {
  const listeners = new Map();
  const calls = [];
  const emit = (plugin, event, data) => {
    for (const cb of (listeners.get(`${plugin}:${event}`) || []).slice()) {
      try {
        cb(data);
      } catch (err) {
        console.error(err);
      }
    }
  };
  const plugin = (name, methods) => {
    const p = {
      async addListener(event, cb) {
        const key = `${name}:${event}`;
        if (!listeners.has(key)) listeners.set(key, []);
        listeners.get(key).push(cb);
        return {
          async remove() {
            const arr = listeners.get(key) || [];
            const i = arr.indexOf(cb);
            if (i >= 0) arr.splice(i, 1);
          },
        };
      },
      async removeAllListeners() {
        for (const key of Array.from(listeners.keys())) if (key.startsWith(`${name}:`)) listeners.delete(key);
      },
    };
    for (const [m, fn] of Object.entries(methods)) {
      p[m] = async (...args) => {
        calls.push({ plugin: name, method: m, args });
        return fn(...args);
      };
    }
    return p;
  };
  let discoveryTimer = null;
  const LocalServer = plugin('LocalServer', {
    startDiscovery() {
      clearTimeout(discoveryTimer);
      discoveryTimer = setTimeout(() => {
        for (const r of cfg.rooms) emit('LocalServer', 'serviceFound', { name: r.name, host: r.host, port: r.port });
      }, cfg.discoveryDelayMs);
    },
    stopDiscovery() {
      clearTimeout(discoveryTimer);
    },
    start(opts) {
      return { port: (opts && opts.port) || 8080, addresses: ['10.0.0.2'], needsLocalNetwork: false };
    },
    stop() {},
    getAddresses() {
      return { addresses: ['10.0.0.2'] };
    },
    respond() {},
    openStream() {},
    streamWrite() {},
    streamClose() {},
  });
  const App = plugin('App', { minimizeApp() {}, exitApp() {} });
  const Plugins = { LocalServer, App };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    Plugins,
    registerPlugin: (name) => Plugins[name] || (Plugins[name] = plugin(name, {})),
  };
  window.__juntaaiSim = { emit, calls, rooms: cfg.rooms };
}

/** Atende `GET http://<sala fictícia>/api/room` (consulta feita pela central no app). */
async function routeFakeRooms(context, rooms = FAKE_ROOMS) {
  await context.route(/^http:\/\/10\.0\.0\.\d+(:\d+)?\/api\/room/, (route) => {
    const url = new URL(route.request().url());
    const r = rooms.find((x) => x.host === url.hostname && String(x.port) === (url.port || '80'));
    if (!r || !r.room) return route.abort('connectionrefused');
    return route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ ok: true, app: 'juntaai', version: '3.1.0', ...r.room }),
    });
  });
}

// ---------- resultados ----------

const results = [];
const pageErrors = [];

function record(name, pass, detail = '') {
  // Rodada clara das suítes anteriores à 007: prefixo para não confundir com a rodada escura.
  if (RUN_THEME === 'light') name = `[claro] ${name}`;
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------- helpers de asserção (contracts/layout.md › Faixa de paisagem baixa) ----------

/** 1. Sem estouro horizontal: `scrollWidth <= clientWidth`; lista até 3 culpados. */
export async function checkNoHorizontalOverflow(page) {
  return page.evaluate(() => {
    const el = document.documentElement;
    const cw = el.clientWidth;
    const sw = Math.max(el.scrollWidth, document.body ? document.body.scrollWidth : 0);
    const culprits = [];
    if (sw > cw) {
      for (const n of document.body.querySelectorAll('*')) {
        const r = n.getBoundingClientRect();
        if (r.width && r.right > cw + 1) {
          culprits.push(`${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${n.classList.length ? `.${Array.from(n.classList).join('.')}` : ''} (right ${Math.round(r.right)})`);
          if (culprits.length >= 3) break;
        }
      }
    }
    return { pass: sw <= cw, detail: `scrollWidth ${sw} / clientWidth ${cw}${culprits.length ? `; ${culprits.join(', ')}` : ''}` };
  });
}

/**
 * 2. Barras fixas/aderentes visíveis somam ≤ `max` da altura. Conta elementos `position: fixed` ou
 * `sticky` visíveis que não estão dentro de outro fixo/aderente e não são sobreposições de tela
 * (altura > 60% da janela: diálogos, véus).
 */
export async function checkFixedBars(page, max = 0.25) {
  return page.evaluate((maxRatio) => {
    const vh = window.innerHeight;
    const bars = [];
    const isPinned = (n) => {
      const p = getComputedStyle(n).position;
      return p === 'fixed' || p === 'sticky';
    };
    for (const n of document.body.querySelectorAll('*')) {
      if (!isPinned(n)) continue;
      let anc = n.parentElement;
      let nested = false;
      while (anc && anc !== document.body) {
        if (isPinned(anc)) {
          nested = true;
          break;
        }
        anc = anc.parentElement;
      }
      if (nested) continue;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = n.getBoundingClientRect();
      const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (!h || !r.width) continue;
      if (h > vh * 0.6) continue;
      bars.push({ el: `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${n.classList.length ? `.${Array.from(n.classList).join('.')}` : ''}`, h: Math.round(h) });
    }
    const total = bars.reduce((s, b) => s + b.h, 0);
    return {
      pass: total <= vh * maxRatio,
      detail: `${total}px de ${vh}px (${Math.round((total / vh) * 100)}%, máx ${Math.round(maxRatio * 100)}%)${bars.length ? `: ${bars.map((b) => `${b.el}=${b.h}`).join(', ')}` : ''}`,
    };
  }, max);
}

/** Avalia se um elemento está inteiro na janela, sem rolar, e não coberto por outro no centro. */
function fullyVisibleInPage(el) {
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const cs = getComputedStyle(el);
  if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') return { pass: false, detail: 'invisível' };
  const inside = r.top >= -0.5 && r.left >= -0.5 && r.bottom <= vh + 0.5 && r.right <= vw + 0.5;
  const cx = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1);
  const cy = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
  const top = document.elementFromPoint(cx, cy);
  const covered = !(top && (top === el || el.contains(top)));
  const box = `[${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}] em ${vw}×${vh}`;
  return { pass: inside && !covered, detail: `${box}${inside ? '' : ' fora da janela'}${covered ? ` coberto por ${top ? top.tagName.toLowerCase() + (top.className ? `.${String(top.className).split(' ').join('.')}` : '') : '?'}` : ''}` };
}

/** 3. Ação principal visível sem rolar (página no topo). `target` é seletor ou Locator. */
export async function checkVisibleWithoutScroll(page, target) {
  const loc = typeof target === 'string' ? page.locator(target) : target;
  if (!(await loc.count())) return { pass: false, detail: 'ausente' };
  await page.evaluate(() => window.scrollTo(0, 0));
  return loc.first().evaluate(fullyVisibleInPage);
}

/** 4. Cartela/tabuleiro + ação juntos: os dois inteiros na janela ao mesmo tempo. */
export async function checkTogether(page, a, b) {
  const la = typeof a === 'string' ? page.locator(a) : a;
  const lb = typeof b === 'string' ? page.locator(b) : b;
  if (!(await la.count()) || !(await lb.count())) return { pass: false, detail: 'ausente' };
  const ra = await la.first().evaluate(fullyVisibleInPage);
  const rb = await lb.first().evaluate(fullyVisibleInPage);
  return { pass: ra.pass && rb.pass, detail: `A ${ra.detail}; B ${rb.detail}` };
}

/** Áreas roláveis sem interseção (retângulos com área comum > 0,5 px²). */
export async function checkDisjoint(page, selectors) {
  return page.evaluate((sels) => {
    const boxes = sels.map((s) => {
      const n = document.querySelector(s);
      return n ? { s, r: n.getBoundingClientRect() } : { s, r: null };
    });
    const missing = boxes.filter((b) => !b.r || !b.r.width || !b.r.height).map((b) => b.s);
    if (missing.length) return { pass: false, detail: `ausente/oculto: ${missing.join(', ')}` };
    const hits = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r;
        const b = boxes[j].r;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 0.5 && h > 0.5) hits.push(`${boxes[i].s} ∩ ${boxes[j].s} (${Math.round(w)}×${Math.round(h)})`);
      }
    }
    return { pass: !hits.length, detail: hits.join('; ') || 'sem interseção' };
  }, selectors);
}

/**
 * Nada de dentro das áreas pinta por cima das barras: amostra pontos sobre cada barra com
 * `elementsFromPoint` e falha se o nó do topo pertence a uma das áreas.
 */
export async function checkBarsNotCovered(page, barSelectors, areaSelectors) {
  return page.evaluate(
    ({ bars, areas }) => {
      const areaEls = areas.map((s) => document.querySelector(s)).filter(Boolean);
      const bad = [];
      for (const s of bars) {
        const bar = document.querySelector(s);
        if (!bar) continue;
        const r = bar.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        for (const fx of [0.1, 0.5, 0.9]) {
          for (const fy of [0.25, 0.75]) {
            const [first] = document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy);
            if (first && areaEls.some((a) => a.contains(first))) bad.push(`${s}@${fx},${fy}`);
          }
        }
      }
      return { pass: !bad.length, detail: bad.length ? `coberto em ${bad.join(', ')}` : 'ok' };
    },
    { bars: barSelectors, areas: areaSelectors }
  );
}

/** A página não rola na vertical (`scrollHeight <= innerHeight`). */
export async function checkNoPageScroll(page) {
  return page.evaluate(() => {
    const sh = document.documentElement.scrollHeight;
    return { pass: sh <= window.innerHeight + 1, detail: `scrollHeight ${sh} / innerHeight ${window.innerHeight}` };
  });
}

/** 5. Alvos de toque visíveis ≥ 44 px nas duas dimensões (dentro de `scope`). */
export async function checkTapTargets(page, scope = 'body', min = 44) {
  return page.evaluate(
    ({ scope, min }) => {
      const root = document.querySelector(scope) || document.body;
      const small = [];
      let total = 0;
      for (const n of root.querySelectorAll('button, [role="button"], a[href], summary, input:not([type="hidden"]), select, textarea')) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = n.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        total++;
        if (r.width < min - 0.5 || r.height < min - 0.5) {
          const label = (n.getAttribute('aria-label') || n.textContent || n.id || n.tagName).trim().slice(0, 24);
          small.push(`"${label}" ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
      }
      return { pass: !small.length, detail: `${small.length}/${total} abaixo de ${min}px${small.length ? `: ${small.slice(0, 4).join(', ')}` : ''}` };
    },
    { scope, min }
  );
}

/** Quantas linhas um elemento de texto ocupa (status da busca: 1 linha; erro até 2). */
export async function textLines(locator) {
  return locator.first().evaluate((n) => {
    const cs = getComputedStyle(n);
    let lh = parseFloat(cs.lineHeight);
    if (!lh) lh = parseFloat(cs.fontSize) * 1.2;
    const padding = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    return Math.round((n.getBoundingClientRect().height - padding) / lh);
  });
}

// ---------- infraestrutura ----------

function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.unref();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

/**
 * Sobe o host Node num processo filho que termina sozinho: tempo limite próprio e saída quando o
 * stdin (pipe com este script) fecha. Resolve com a URL base lida da saída do servidor.
 */
async function startServer(limitMs) {
  const port = await freePort();
  const entry = pathToFileURL(join(ROOT, 'server', 'index.js')).href;
  const boot = [
    `setTimeout(() => process.exit(0), ${limitMs}).unref();`,
    "process.stdin.on('end', () => process.exit(0)); process.stdin.on('error', () => process.exit(0)); process.stdin.resume();",
    `await import(${JSON.stringify(entry)});`,
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', boot, '--', '--port', String(port), '--ip', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const base = await new Promise((ok, fail) => {
    let buf = '';
    const timer = setTimeout(() => fail(new Error(`servidor não iniciou em 15 s:\n${buf}`)), 15000);
    const onData = (d) => {
      buf += d.toString();
      const m = buf.match(/http:\/\/localhost:(\d+)\/host/);
      if (m) {
        clearTimeout(timer);
        ok(`http://localhost:${m[1]}`);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d) => (buf += d.toString()));
    child.on('exit', (code) => {
      clearTimeout(timer);
      fail(new Error(`servidor saiu (código ${code}):\n${buf}`));
    });
  });
  return { base, stop: () => child.kill() };
}

async function loadPlaywright() {
  const tries = [];
  if (process.env.PLAYWRIGHT_CORE) tries.push(pathToFileURL(join(resolve(process.env.PLAYWRIGHT_CORE), 'index.mjs')).href);
  tries.push('playwright-core');
  for (const spec of tries) {
    try {
      const mod = await import(spec);
      return mod.chromium ? mod : mod.default;
    } catch {
      /* tenta o próximo */
    }
  }
  console.error(
    [
      'playwright-core não encontrado.',
      'Instale sem gravar no package.json:   npm i --no-save playwright-core',
      'e, se faltar o navegador:              npx playwright-core install chromium',
      'Ou aponte para uma cópia existente:    PLAYWRIGHT_CORE=<pasta do pacote> node tests/e2e/layout.mjs',
    ].join('\n')
  );
  process.exit(2);
}

// ---------- suítes (quickstart.md › Automático) ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(browser, base, label, vp, { app = false, name = 'Ana', catalogSize = 0, rooms = FAKE_ROOMS, reducedMotion = null } = {}) {
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: vp.width < 800,
    locale: 'pt-BR',
    ...(reducedMotion ? { reducedMotion } : {}),
  });
  await context.addInitScript((n) => {
    try {
      if (n && !localStorage.getItem('juntaai.name')) localStorage.setItem('juntaai.name', n);
    } catch {
      /* ignorado */
    }
  }, name);
  if (RUN_THEME) await withTheme(context, RUN_THEME);
  if (app) {
    await context.addInitScript(installSimulatedApp, { rooms, discoveryDelayMs: 50 });
    await routeFakeRooms(context, rooms);
  }
  if (catalogSize) await routeBigCatalog(context, catalogSize);
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(`[${label}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(m.text())) pageErrors.push(`[${label}] console: ${m.text()}`);
  });
  return { context, page };
}

/**
 * Catálogo simulado (SC-004): troca `/core/games/index.js` por um módulo que reexporta o original e
 * devolve `size` jogos em `catalog()` (cópias dos reais com ids e nomes próprios).
 */
async function routeBigCatalog(context, size) {
  await context.route(/\/core\/games\/index\.js$/, (route) => {
    const orig = '/core/games/index.js?e2e-original';
    route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      body: [
        `import * as real from '${orig}';`,
        `export * from '${orig}';`,
        `export { default } from '${orig}';`,
        'export function catalog() {',
        '  const base = real.catalog();',
        `  return Array.from({ length: ${size} }, (_, i) => {`,
        '    const g = base[i % base.length];',
        '    return i < base.length ? g : { ...g, id: `${g.id}-e2e${i}`, name: `${g.name} ${i + 1}` };',
        '  });',
        '}',
      ].join('\n'),
    });
  });
}

/** Captura em tests/e2e/out/; na rodada clara das suítes anteriores à 007, com o sufixo `-light`. */
const shot = (page, name, fullPage = false) => page.screenshot({ path: join(OUT, `${name}${RUN_THEME === 'light' ? '-light' : ''}.png`), fullPage });

async function commonChecks(page, label, vp) {
  const o = await checkNoHorizontalOverflow(page);
  record(`${label}: sem estouro horizontal`, o.pass, o.detail);
  if (isLS(vp)) {
    const b = await checkFixedBars(page);
    record(`${label}: barras fixas ≤ 25% (LS)`, b.pass, b.detail);
  }
}

const view = (page) => page.evaluate(() => document.body.dataset.view || '');
const waitView = (page, name, timeout = 4000) =>
  page.waitForFunction((n) => document.body.dataset.view === n, name, { timeout }).then(
    () => true,
    () => false
  );

/** Escolhe um jogo na grade de Criar pelo nome. */
const pickGame = (page, name) => page.locator('.app-game', { has: page.locator('.app-game-name', { hasText: new RegExp(`^${name}$`) }) }).first().click();

/** A última carta da grade, com a página rolada até o fim, não fica sob a barra fixa de Criar. */
async function checkGridClearsBar(page) {
  return page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 50));
    const cards = document.querySelectorAll('.app-game');
    const last = cards[cards.length - 1].getBoundingClientRect();
    const bar = document.querySelector('.create-bar').getBoundingClientRect();
    window.scrollTo(0, 0);
    return { pass: last.bottom <= bar.top + 0.5, detail: `última carta até ${Math.round(last.bottom)}px, barra a partir de ${Math.round(bar.top)}px` };
  });
}

/** Início: as duas ações visíveis sem rolar e alvos de toque. */
async function centralStart(page, label, vp, prefix) {
  await commonChecks(page, label, vp);
  for (const sel of ['#create-room', '#join-room']) {
    const r = await checkVisibleWithoutScroll(page, sel);
    record(`${label}: ${sel} visível sem rolar`, r.pass, r.detail);
  }
  const t = await checkTapTargets(page, '.central');
  record(`${label}: alvos de toque ≥ 44px`, t.pass, t.detail);
  await shot(page, prefix);
}

/**
 * Criar sala: barra fixa com #confirm-create e rótulo com o jogo. Desde a 3.2.2 (feature 006, FR-001)
 * sempre há um jogo selecionado ao abrir, então o botão já começa ativo com "Criar sala de <jogo>".
 */
async function centralCreate(page, label, vp, prefix) {
  record(`${label}: etapa Criar`, await waitView(page, 'criar'), await view(page));
  const init = await page.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('.app-game[aria-pressed="true"]'));
    const name = sel.length ? (sel[0].querySelector('.app-game-name') || sel[0]).textContent.trim() : '';
    const btn = document.querySelector('#confirm-create');
    return { count: sel.length, name, label: btn ? btn.innerText.trim() : '', disabled: btn ? btn.disabled : true };
  });
  record(`${label}: um jogo selecionado ao abrir e confirmar ativo`, init.count === 1 && !init.disabled && init.label === `Criar sala de ${init.name}`, `${init.count} selecionado(s), "${init.label}"`);
  await pickGame(page, 'Jogo da Velha');
  await pickGame(page, 'Bingo');
  const pressed = await page.locator('.app-game[aria-pressed="true"]').count();
  const lbl = (await page.locator('#confirm-create').innerText()).trim();
  record(`${label}: seleção única e rótulo "Criar sala de Bingo"`, pressed === 1 && lbl === 'Criar sala de Bingo', `${pressed} selecionado(s), "${lbl}"`);
  await commonChecks(page, label, vp);
  const c = await checkVisibleWithoutScroll(page, '#confirm-create');
  record(`${label}: #confirm-create visível sem rolar`, c.pass, c.detail);
  const g = await checkGridClearsBar(page);
  record(`${label}: grade termina acima da barra fixa`, g.pass, g.detail);
  // Os dois primeiros jogos do catálogo real aparecem sem rolar (também em paisagem baixa); os
  // seguintes, rolando, sem ficar atrás da barra fixa (o catálogo cresce a cada jogo entregue).
  const names = page.locator('.app-game-name');
  for (let i = 0; i < (await names.count()); i++) {
    if (i >= 2) await names.nth(i).evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const r = i < 2 ? await checkVisibleWithoutScroll(page, names.nth(i)) : await names.nth(i).evaluate(fullyVisibleInPage);
    record(`${label}: nome do jogo ${i + 1} visível ${i < 2 ? 'sem rolar' : 'ao rolar até ele'}`, r.pass, r.detail);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const t = await checkTapTargets(page, '.central');
  record(`${label}: alvos de toque ≥ 44px`, t.pass, t.detail);
  await shot(page, prefix);
}

const suites = {
  /** Central no navegador (host Node): Início (com e sem nome), ?aviso=, Criar e Entrar. */
  async central(browser, base, vp) {
    const label = `central ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#create-room', { timeout: 5000 }).catch(() => {});
      const state = await page.locator('.central-hero').getAttribute('data-name-state');
      record(`${label}: cabeçalho com nome ("Olá, Ana")`, state === 'com-nome' && /Olá, Ana/.test(await page.locator('.greeting-text').innerText()), state);
      await centralStart(page, `${label} início`, vp, `central-inicio-${vpName(vp)}`);

      // Criar (navegador: sem "Nome da sala").
      await page.click('#create-room');
      record(`${label} criar: sem #room-name no navegador`, (await page.locator('#room-name').count()) === 0);
      await centralCreate(page, `${label} criar`, vp, `central-criar-${vpName(vp)}`);

      // Seta voltar → Início; Entrar.
      await page.click('.screen-back');
      record(`${label}: seta volta ao Início`, await waitView(page, 'inicio'));
      await page.click('#join-room');
      record(`${label} entrar: etapa Entrar`, await waitView(page, 'entrar'));
      await commonChecks(page, `${label} entrar`, vp);
      for (const sel of ['#join-this-room', '#room-address']) {
        record(`${label} entrar: ${sel} presente`, (await page.locator(sel).count()) === 1);
      }
      const t = await checkTapTargets(page, '.central');
      record(`${label} entrar: alvos de toque ≥ 44px`, t.pass, t.detail);
      await shot(page, `central-entrar-${vpName(vp)}`);

      // ?aviso= (FR-015): faixa no topo, URL limpa, os dois botões visíveis.
      for (const aviso of ['closed', 'kicked']) {
        await page.goto(`${base}${PAGES.central}?aviso=${aviso}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.notice-banner', { timeout: 3000 }).catch(() => {});
        const banner = page.locator('.notice-banner[role="alert"]');
        const okBanner = (await banner.count()) === 1 && (aviso !== 'kicked' || (await banner.evaluate((n) => n.classList.contains('is-error'))));
        record(`${label} aviso=${aviso}: faixa de aviso`, okBanner);
        record(`${label} aviso=${aviso}: URL sem ?aviso`, !new URL(page.url()).search, page.url());
        const bv = await checkVisibleWithoutScroll(page, banner);
        record(`${label} aviso=${aviso}: faixa visível`, bv.pass, bv.detail);
        for (const sel of ['#create-room', '#join-room']) {
          const r = await checkVisibleWithoutScroll(page, sel);
          record(`${label} aviso=${aviso}: ${sel} visível sem rolar`, r.pass, r.detail);
        }
        await commonChecks(page, `${label} aviso=${aviso}`, vp);
        await shot(page, `central-aviso-${aviso}-${vpName(vp)}`);
      }
    } finally {
      await context.close();
    }

    // Sem nome: campo aberto, botões inativos com a dica.
    const empty = await newPage(browser, base, `${label} sem nome`, vp, { name: '' });
    try {
      const p = empty.page;
      await p.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#my-name', { timeout: 5000 }).catch(() => {});
      const s = await p.evaluate(() => ({
        state: document.querySelector('.central-hero').dataset.nameState,
        field: !document.querySelector('.name-field').hidden,
        create: document.querySelector('#create-room').disabled,
        join: document.querySelector('#join-room').disabled,
        hint: document.querySelector('#my-name-hint').textContent,
      }));
      record(`${label} sem nome: campo aberto e botões inativos com a dica`, s.state === 'sem-nome' && s.field && s.create && s.join && /Digite seu nome para continuar/.test(s.hint), JSON.stringify(s));
      await commonChecks(p, `${label} sem nome`, vp);
      await shot(p, `central-sem-nome-${vpName(vp)}`);
      // Digitar e confirmar com Enter: "Olá, Bia" com o lápis; nome salvo só agora.
      await p.fill('#my-name', 'Bia');
      const before = await p.evaluate(() => localStorage.getItem('juntaai.name'));
      await p.press('#my-name', 'Enter');
      const after = await p.evaluate(() => ({ saved: localStorage.getItem('juntaai.name'), state: document.querySelector('.central-hero').dataset.nameState, create: document.querySelector('#create-room').disabled }));
      record(`${label} sem nome: salva só ao confirmar`, !before && after.saved === 'Bia' && after.state === 'com-nome' && !after.create, `antes ${JSON.stringify(before)}, depois ${JSON.stringify(after)}`);
      // Lápis, apagar e confirmar: o nome anterior continua.
      await p.click('#edit-name');
      await p.fill('#my-name', '');
      await p.press('#my-name', 'Enter');
      const kept = await p.evaluate(() => localStorage.getItem('juntaai.name'));
      record(`${label} sem nome: vazio mantém o anterior`, kept === 'Bia', kept);
    } finally {
      await empty.context.close();
    }
  },

  /**
   * Central com o app simulado: nome da sala em Criar, lista de salas (nome de 40 caracteres), status
   * da busca e "voltar" do Android (Entrar → Início → minimizar).
   */
  async app(browser, base, vp) {
    const label = `app ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      const sim = await page.evaluate(() => Boolean(window.__juntaaiSim && window.Capacitor.isNativePlatform()));
      record(`${label}: app simulado ativo`, sim);
      await page.waitForSelector('#create-room', { timeout: 5000 }).catch(() => {});

      // Criar: "Nome da sala" sugerido.
      await page.click('#create-room');
      await page.waitForSelector('#room-name', { timeout: 3000 }).catch(() => {});
      record(`${label} criar: campo #room-name presente`, (await page.locator('#room-name').count()) === 1);
      if (await page.locator('#room-name').count()) {
        const v = await page.inputValue('#room-name');
        record(`${label} criar: nome sugerido "Sala de Ana"`, v === 'Sala de Ana', v);
      }
      await centralCreate(page, `${label} criar`, vp, `app-criar-${vpName(vp)}`);

      // Volta pelo botão do Android (simulado): Criar → Início.
      await page.evaluate(() => window.__juntaaiSim.emit('App', 'backButton', { canGoBack: true }));
      record(`${label}: "voltar" do Android em Criar → Início`, await waitView(page, 'inicio'), await view(page));

      // Entrar: lista de salas.
      await page.click('#join-room');
      record(`${label} entrar: etapa Entrar`, await waitView(page, 'entrar'));
      const cards = page.locator('.room-card');
      await cards.nth(FAKE_ROOMS.length - 1).waitFor({ timeout: 6000 }).catch(() => {});
      await page.waitForFunction((n) => document.body.textContent.includes(n), LONG_ROOM, { timeout: 3000 }).catch(() => {});
      const n = await cards.count();
      record(`${label}: ${FAKE_ROOMS.length} salas fictícias listadas`, n === FAKE_ROOMS.length, `${n} cartões`);
      const longCard = cards.filter({ hasText: LONG_ROOM });
      record(`${label}: sala de 40 caracteres presente`, (await longCard.count()) === 1);
      await commonChecks(page, `${label} entrar`, vp);
      if (await longCard.count()) {
        const t = await longCard.first().evaluate((card) => {
          const title = card.querySelector('.title') || card;
          const cr = card.getBoundingClientRect();
          const tr = title.getBoundingClientRect();
          const ellipsis = getComputedStyle(title).textOverflow === 'ellipsis';
          return {
            pass: cr.right <= document.documentElement.clientWidth + 0.5 && tr.right <= cr.right + 0.5,
            detail: `cartão ${Math.round(cr.left)}–${Math.round(cr.right)}px, título até ${Math.round(tr.right)}px${ellipsis && title.scrollWidth > title.clientWidth ? ', com reticências' : ''}`,
          };
        });
        record(`${label}: cartão da sala longa cabe na largura`, t.pass, t.detail);
      }
      const status = page.locator('.search-status');
      if (await status.count()) {
        await page.waitForFunction(() => /encontrada/.test(document.querySelector('.search-status').textContent), null, { timeout: 4000 }).catch(() => {});
        const text = (await status.first().innerText()).trim();
        record(`${label}: status da busca sem "(s)"`, !!text && !/\(s\)/.test(text), text);
        const lines = await textLines(status);
        record(`${label}: status da busca em 1 linha`, lines <= 1, `${lines} linha(s)`);
      } else {
        record(`${label}: status da busca presente`, false, 'ausente');
      }
      const t = await checkTapTargets(page, '.central');
      record(`${label} entrar: alvos de toque ≥ 44px`, t.pass, t.detail);
      await shot(page, `app-entrar-${vpName(vp)}`);

      // "Voltar" do Android: Entrar → Início (busca para) → minimizar.
      const stopsBefore = await page.evaluate(() => window.__juntaaiSim.calls.filter((c) => c.method === 'stopDiscovery').length);
      await page.evaluate(() => window.__juntaaiSim.emit('App', 'backButton', { canGoBack: true }));
      const backOk = await waitView(page, 'inicio');
      await sleep(100);
      const stopsAfter = await page.evaluate(() => window.__juntaaiSim.calls.filter((c) => c.method === 'stopDiscovery').length);
      record(`${label}: "voltar" do Android em Entrar → Início e a busca para`, backOk && stopsAfter > stopsBefore, `stopDiscovery ${stopsBefore} → ${stopsAfter}`);
      await page.evaluate(() => window.__juntaaiSim.emit('App', 'backButton', { canGoBack: false }));
      await sleep(100);
      const min = await page.evaluate(() => window.__juntaaiSim.calls.some((c) => c.method === 'minimizeApp'));
      record(`${label}: "voltar" do Android no Início minimiza`, min && (await view(page)) === 'inicio');

      // SC-002: do Início, 2 toques até a tela do jogador da sala encontrada (com o nome do início).
      const bia = FAKE_ROOMS[1];
      const navs = [];
      await page.route(`http://${bia.host}:${bia.port}/?**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>jogador</title>' }));
      page.on('request', (r) => {
        if (r.isNavigationRequest()) navs.push(r.url());
      });
      let taps = 0;
      await page.click('#join-room');
      taps++;
      const biaCard = page.locator('.room-card', { hasText: 'Bingo em andamento' });
      await biaCard.waitFor({ timeout: 6000 });
      await biaCard.click();
      taps++;
      await page.waitForURL(new RegExp(`${bia.host.replace(/\./g, '\\.')}:${bia.port}`), { timeout: 5000 }).catch(() => {});
      const target = navs.find((u) => u.includes(`${bia.host}:${bia.port}`)) || '';
      record(`${label}: SC-002 entra na sala em ${taps} toques`, taps <= 2 && target === `http://${bia.host}:${bia.port}/?app=1&name=Ana${themeParam()}`, target);
    } finally {
      await context.close();
    }
  },

  /** SC-004: catálogo simulado com 12 jogos a 360×740 (app simulado, com "Nome da sala"). */
  async catalog(browser, base) {
    const vp = { width: 360, height: 740 };
    const label = `catálogo-12 ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true, catalogSize: 12 });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await page.click('#create-room');
      await waitView(page, 'criar');
      const g = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('.app-game'));
        const tops = cards.map((c) => Math.round(c.getBoundingClientRect().top));
        const firstRow = cards.filter((c, i) => tops[i] === tops[0]).length;
        const grid = document.querySelector('.app-games').getBoundingClientRect();
        return { count: cards.length, cols: firstRow, height: Math.round(grid.height), vh: window.innerHeight };
      });
      record(`${label}: 12 jogos na grade`, g.count === 12, `${g.count}`);
      record(`${label}: ≥ 2 colunas`, g.cols >= 2, `${g.cols} colunas`);
      record(`${label}: grade ≤ 3 alturas de tela`, g.height <= 3 * g.vh, `${g.height}px para ${g.vh}px (${(g.height / g.vh).toFixed(2)}×)`);
      const c = await checkVisibleWithoutScroll(page, '#confirm-create');
      record(`${label}: #confirm-create visível sem rolar`, c.pass, c.detail);
      const eleventh = (await page.locator('.app-game-name').nth(10).innerText()).trim();
      await pickGame(page, eleventh);
      const end = await page.evaluate(async () => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((r) => setTimeout(r, 50));
        const b = document.querySelector('#confirm-create').getBoundingClientRect();
        return { pass: b.top >= 0 && b.bottom <= window.innerHeight, detail: `${Math.round(b.top)}–${Math.round(b.bottom)} de ${window.innerHeight}`, label: document.querySelector('#confirm-create').textContent.trim() };
      });
      record(`${label}: #confirm-create visível com a grade no fim`, end.pass && end.label.includes(eleventh), `${end.detail}, "${end.label}"`);
      const gc = await checkGridClearsBar(page);
      record(`${label}: última carta acima da barra`, gc.pass, gc.detail);
      const o = await checkNoHorizontalOverflow(page);
      record(`${label}: sem estouro horizontal`, o.pass, o.detail);
      await shot(page, `catalogo-12-${vpName(vp)}`);
      await shot(page, `catalogo-12-${vpName(vp)}-inteira`, true);
    } finally {
      await context.close();
    }
  },

  /**
   * Histórico (contracts/central-navigation.md › URL e histórico): pushState ao abrir Criar, rascunho
   * no state, replace ao criar, volta do jogador para Entrar e volta pelo cache do navegador.
   */
  async history(browser, base) {
    const vp = { width: 360, height: 740 };
    const label = `histórico ${vpName(vp)}`;
    {
      const { context, page } = await newPage(browser, base, label, vp);
      try {
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#create-room');
        const len0 = await page.evaluate(() => history.length);
        await page.click('#create-room');
        await waitView(page, 'criar');
        const s1 = await page.evaluate(() => ({ len: history.length, state: history.state, url: location.href }));
        record(`${label}: Criar empilha uma entrada (pushState)`, s1.len === len0 + 1 && s1.state && s1.state.juntaaiView === 'criar' && !new URL(s1.url).search, `${len0} → ${s1.len}, ${JSON.stringify(s1.state)}`);
        await pickGame(page, 'Bingo');
        await sleep(400);
        const draft = await page.evaluate(() => history.state && history.state.draft);
        record(`${label}: rascunho no history.state`, draft && draft.game === 'bingo', JSON.stringify(draft));
        // Recarregar: a etapa e o jogo voltam pelo history.state.
        await page.reload({ waitUntil: 'domcontentloaded' });
        const restored = (await waitView(page, 'criar')) && (await page.locator('.app-game[aria-pressed="true"]').innerText()).includes('Bingo');
        record(`${label}: recarregar mantém Criar com o Bingo`, restored, await view(page));
        // Confirmar: location.replace para o painel (o "voltar" do painel não reabre Criar).
        const navs = [];
        page.on('request', (r) => {
          if (r.isNavigationRequest()) navs.push(r.url());
        });
        await page.click('#confirm-create');
        await page.waitForURL(/\/host/, { timeout: 5000 }).catch(() => {});
        const hostUrl = navs.find((u) => /\/host/.test(u)) || '';
        const len2 = await page.evaluate(() => history.length);
        record(`${label}: confirmar abre /host?game=bingo`, /\/host\?game=bingo$/.test(hostUrl), hostUrl);
        // Criar sala → Bingo → Criar sala de Bingo (o recarregar no meio não conta como toque).
        record(`${label}: SC-001 cria a sala em 3 toques`, /\/host\?game=bingo$/.test(hostUrl), 'Criar sala → Bingo → Criar sala de Bingo');
        record(`${label}: confirmar substitui a entrada (replace)`, len2 === len0 + 1, `history.length ${len2} (início ${len0})`);
        await page.goBack({ waitUntil: 'domcontentloaded' });
        const back = await waitView(page, 'inicio');
        record(`${label}: "voltar" do painel vai ao Início, não a Criar`, back && /\/central/.test(page.url()), `${page.url()} · ${await view(page)}`);
      } finally {
        await context.close();
      }
    }
    // Entrar → tela do jogador → voltar: Entrar volta pelo history.state.
    {
      const { context, page } = await newPage(browser, base, `${label} jogador`, vp);
      try {
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.click('#join-room');
        await waitView(page, 'entrar');
        const navs = [];
        page.on('request', (r) => {
          if (r.isNavigationRequest()) navs.push(r.url());
        });
        await page.click('#join-this-room');
        await page.getByRole('button', { name: /Entrar na sala/ }).first().waitFor({ timeout: 5000 }).catch(() => {});
        const playerNav = navs.find((u) => new URL(u).pathname === '/') || '';
        record(`${label}: Entrar nesta sala abre /?name=Ana`, playerNav.endsWith(`/?name=Ana${themeParam()}`), playerNav);
        await page.goBack({ waitUntil: 'domcontentloaded' });
        record(`${label}: voltar do jogador restaura Entrar`, await waitView(page, 'entrar'), `${page.url()} · ${await view(page)}`);
        await page.goBack({ waitUntil: 'domcontentloaded' });
        record(`${label}: voltar de novo vai ao Início`, await waitView(page, 'inicio'), await view(page));
      } finally {
        await context.close();
      }
    }
    // Cache do navegador (bfcache): o Playwright o desliga por padrão; um Chromium próprio sem essa
    // opção. `pageshow` com `persisted` recarrega a página e a etapa volta pelo history.state.
    let bf = null;
    try {
      bf = await browser._e2eChromium.launch({ headless: true, ignoreDefaultArgs: ['--disable-back-forward-cache'] });
    } catch {
      bf = null;
    }
    {
      const b = bf || browser;
      const { context, page } = await newPage(b, base, `${label} bfcache`, vp);
      try {
        await context.addInitScript(() => {
          addEventListener('pageshow', (e) => {
            if (e.persisted) sessionStorage.setItem('e2e.bfcache', String(Date.now()));
          });
        });
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.click('#join-room');
        await waitView(page, 'entrar');
        await page.click('#join-this-room');
        await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 5000 });
        await page.getByRole('button', { name: /Entrar na sala/ }).first().waitFor({ timeout: 5000 }).catch(() => {});
        await page.goBack({ waitUntil: 'domcontentloaded' });
        await sleep(600);
        await page.waitForLoadState('domcontentloaded');
        let r = await page.evaluate(() => ({
          bf: sessionStorage.getItem('e2e.bfcache'),
          nav: (performance.getEntriesByType('navigation')[0] || {}).type,
          view: document.body.dataset.view,
        }));
        let how = 'cache do navegador real';
        if (!r.bf) {
          // Página não entrou no cache: simula o pageshow persistido e confere a recarga.
          how = 'pageshow persistido simulado';
          await Promise.all([
            page.waitForEvent('load', { timeout: 5000 }),
            page.evaluate(() => {
              sessionStorage.setItem('e2e.bfcache', 'sim');
              dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
            }),
          ]).catch(() => {});
          await page.waitForLoadState('domcontentloaded');
          await sleep(200);
          r = await page.evaluate(() => ({ bf: sessionStorage.getItem('e2e.bfcache'), nav: (performance.getEntriesByType('navigation')[0] || {}).type, view: document.body.dataset.view }));
        }
        record(`${label}: volta pelo cache recarrega e restaura Entrar`, !!r.bf && r.nav === 'reload' && r.view === 'entrar', `${how}; navegação "${r.nav}", etapa "${r.view}"`);
      } finally {
        await context.close();
        if (bf) await bf.close().catch(() => {});
      }
    }
  },

  /** FR-014: girar com o teclado aberto e com um jogo selecionado (simulado pelo tamanho da janela). */
  async rotation(browser, base) {
    const label = 'rotação';
    const fieldVisible = (page, sel) =>
      page.evaluate((s) => {
        const el = document.querySelector(s);
        const vv = window.visualViewport;
        const r = el.getBoundingClientRect();
        return { pass: r.top >= vv.offsetTop - 1 && r.bottom <= vv.offsetTop + vv.height + 1, detail: `campo ${Math.round(r.top)}–${Math.round(r.bottom)}, área ${Math.round(vv.offsetTop)}–${Math.round(vv.offsetTop + vv.height)}` };
      }, sel);
    {
      const { context, page } = await newPage(browser, base, label, { width: 360, height: 740 }, { app: true });
      try {
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.click('#create-room');
        await page.waitForSelector('#room-name');
        await pickGame(page, 'Bingo');
        await page.evaluate(() => {
          window.__e2eNode = document.querySelector('#room-name');
        });
        await page.fill('#room-name', 'Sala do Teste');
        await page.focus('#room-name');
        record(`${label} criar: barra some ao digitar`, await page.evaluate(() => document.body.classList.contains('typing') && getComputedStyle(document.querySelector('.create-bar')).display === 'none'));
        await page.setViewportSize({ width: 360, height: 420 }); // teclado aberto, em pé
        await sleep(300);
        let f = await fieldVisible(page, '#room-name');
        record(`${label} criar: campo visível com teclado (em pé)`, f.pass, f.detail);
        await page.setViewportSize({ width: 740, height: 170 }); // gira com o teclado aberto
        await sleep(400);
        f = await fieldVisible(page, '#room-name');
        record(`${label} criar: campo visível com teclado (paisagem)`, f.pass, f.detail);
        await shot(page, 'rotacao-criar-teclado-paisagem');
        record(`${label} criar: foco mantido ao girar`, await page.evaluate(() => document.activeElement && document.activeElement.id === 'room-name'));
        await page.setViewportSize({ width: 740, height: 200 }); // barra de sugestões muda 30 px
        await sleep(200);
        record(`${label} criar: ajuste pequeno da altura não fecha o campo`, await page.evaluate(() => document.activeElement && document.activeElement.id === 'room-name'));
        await page.setViewportSize({ width: 740, height: 360 }); // teclado fecha
        await sleep(300);
        const st = await page.evaluate(() => ({
          typing: document.body.classList.contains('typing'),
          bar: getComputedStyle(document.querySelector('.create-bar')).display,
          same: window.__e2eNode === document.querySelector('#room-name'),
          val: document.querySelector('#room-name').value,
          sel: (document.querySelector('.app-game[aria-pressed=true]') || {}).textContent || '',
          view: document.body.dataset.view,
        }));
        record(`${label} criar: barra fixa volta depois de girar e fechar o teclado`, !st.typing && st.bar !== 'none', JSON.stringify({ typing: st.typing, bar: st.bar }));
        record(`${label} criar: nada se perde (mesmo nó, nome, jogo, etapa)`, st.same && st.val === 'Sala do Teste' && /Bingo/.test(st.sel) && st.view === 'criar', JSON.stringify({ ...st, sel: st.sel.slice(0, 20) }));
        await shot(page, 'rotacao-criar-paisagem');
        await page.setViewportSize({ width: 360, height: 740 });
        await sleep(300);
        const c = await checkVisibleWithoutScroll(page, '#confirm-create');
        record(`${label} criar: em pé de novo, #confirm-create visível`, c.pass, c.detail);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page } = await newPage(browser, base, `${label} início`, { width: 740, height: 360 }, { app: true });
      try {
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.click('#edit-name');
        await page.fill('#my-name', 'Anabela');
        await page.setViewportSize({ width: 740, height: 170 });
        await sleep(400);
        let f = await fieldVisible(page, '#my-name');
        record(`${label} início: #my-name visível com teclado (paisagem)`, f.pass, f.detail);
        await shot(page, 'rotacao-inicio-teclado-paisagem');
        await page.setViewportSize({ width: 360, height: 420 }); // gira para em pé, ainda digitando
        await sleep(300);
        const mid = await page.evaluate(() => ({ val: document.querySelector('#my-name').value, focus: document.activeElement && document.activeElement.id }));
        record(`${label} início: nome em digitação mantido ao girar`, mid.val === 'Anabela' && mid.focus === 'my-name', JSON.stringify(mid));
        await page.setViewportSize({ width: 360, height: 740 });
        await sleep(300);
        await page.click('#join-room');
        await waitView(page, 'entrar');
        await page.setViewportSize({ width: 740, height: 360 });
        await page.locator('#room-address').evaluate((n) => {
          const d = n.closest('details');
          if (d) d.open = true;
        });
        await page.focus('#room-address');
        await page.setViewportSize({ width: 740, height: 170 });
        await sleep(400);
        f = await fieldVisible(page, '#room-address');
        record(`${label} entrar: #room-address visível com teclado (paisagem)`, f.pass, f.detail);
        await shot(page, 'rotacao-entrar-teclado-paisagem');
      } finally {
        await context.close();
      }
    }
  },

  /** Painel do host: lobby, janelas, seletor, jogo (Bingo e Velha), "Jogar também" e o jogador. */
  async host(browser, base, vp) {
    const H = await newPage(browser, base, `host ${vpName(vp)}`, vp, { name: 'Hostina' });
    const P = await newPage(browser, base, `jogador-jogo ${vpName(vp)}`, vp, { name: 'Bia' });
    try {
      await hostFlow(H.page, P.page, base, vp);
    } finally {
      await H.context.close();
      await P.context.close();
    }
  },

  /** Entrada do jogador (`/` e `/?name=…`, inalterada) e leitor de QR. */
  async player(browser, base, vp) {
    const label = `jogador ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { name: '' });
    try {
      await page.goto(`${base}${PAGES.player}`, { waitUntil: 'domcontentloaded' });
      const btn = page.getByRole('button', { name: /Entrar na sala/ });
      await btn.first().waitFor({ timeout: 5000 }).catch(() => {});
      await commonChecks(page, label, vp);
      const r = await checkVisibleWithoutScroll(page, btn);
      record(`${label}: botão Entrar visível sem rolar`, r.pass, r.detail);
      const t = await checkTapTargets(page, 'form');
      record(`${label}: alvos de toque ≥ 44px no formulário`, t.pass, t.detail);
      await shot(page, `jogador-${vpName(vp)}`);

      // Aberta direto por /?name=… (link do convite e da central): igual à 3.1.0.
      await page.goto(`${base}${PAGES.player}?name=${encodeURIComponent('Zé Bia')}`, { waitUntil: 'domcontentloaded' });
      await btn.first().waitFor({ timeout: 5000 }).catch(() => {});
      const s = await page.evaluate(() => ({
        url: location.href,
        value: (document.querySelector('form input') || {}).value,
        central: Boolean(document.querySelector('#create-room, .central')),
      }));
      record(`${label} ?name=: nome preenchido, URL limpa e sem a central`, s.value === 'Zé Bia' && !new URL(s.url).search && !s.central, JSON.stringify(s));
      const r2 = await checkVisibleWithoutScroll(page, btn);
      record(`${label} ?name=: botão Entrar visível sem rolar`, r2.pass, r2.detail);
    } finally {
      await context.close();
    }
    await qrFlow(browser, base, vp);
  },
};

// ---------- host: jogo, "Jogar também", janelas e seletor ----------

async function cellsMin(page, scope) {
  return page.evaluate((s) => {
    const cells = [...document.querySelectorAll(`${s} .card .cell`)];
    if (!cells.length) return { pass: false, detail: 'sem células' };
    const m = Math.min(...cells.map((c) => Math.min(c.getBoundingClientRect().width, c.getBoundingClientRect().height)));
    return { pass: m >= 43.5, detail: `menor célula ${m.toFixed(1)}px` };
  }, scope);
}

/** Cartão da mesa do Jogo da Velha: nada passa da borda e nenhum nome de jogador some nas reticências. */
async function checkTableCard(page, scope) {
  return page.evaluate((s) => {
    const card = document.querySelector(`${s} .match-table`);
    if (!card) return { pass: false, detail: 'sem mesa' };
    const cr = card.getBoundingClientRect();
    const out = [...card.querySelectorAll('*')].filter((n) => {
      const r = n.getBoundingClientRect();
      return r.width && (r.right > cr.right + 0.5 || r.left < cr.left - 0.5);
    });
    // Nome cortado só é aceito com largura legível (≥ 60 px antes das reticências).
    const seats = [...card.querySelectorAll('.match-seat-name')].map((n) => ({ w: Math.round(n.getBoundingClientRect().width), cut: n.scrollWidth > n.clientWidth + 1 }));
    const names = seats.map((x) => `${x.w}${x.cut ? '…' : ''}`);
    const pass = !out.length && seats.length > 0 && seats.every((x) => !x.cut || x.w >= 60);
    return { pass, detail: `cartão ${Math.round(cr.width)}px; nomes ${names.join('/')}px${out.length ? `; passa da borda: ${out.slice(0, 2).map((n) => n.className || n.tagName).join(', ')}` : ''}` };
  }, scope);
}

async function endAnyGame(page) {
  if (await page.locator('.host-game').count()) {
    await page.locator('.gamebar button.danger').click();
    await page.locator('.confirm-actions button.danger, .confirm-actions button.primary').last().click();
    await page.waitForSelector('#app > .grid-2', { timeout: 5000 });
  }
}

const AREAS = ['.host-pane', '.host-play-pane'];
const BARS = ['.topbar', '.host-game-head .gamebar', '.host-tabs'];

async function hostGameChecks(page, label, vp) {
  record(`${label}: in-game ligado`, await page.evaluate(() => document.body.classList.contains('in-game')));
  let r = await checkNoPageScroll(page);
  record(`${label}: página não rola`, r.pass, r.detail);
  r = await checkNoHorizontalOverflow(page);
  record(`${label}: sem estouro horizontal`, r.pass, r.detail);
  r = await checkTapTargets(page, '.host-game-head');
  record(`${label}: alvos ≥ 44px na barra do jogo`, r.pass, r.detail);
  if (isLS(vp)) {
    const hb = await page.evaluate(() => Math.round(document.querySelector('.host-game-head').getBoundingClientRect().bottom));
    record(`${label}: topo + linha do jogo ≤ 90px (LS)`, hb <= 90, `fundo da linha ${hb}px`);
    r = await page.evaluate(() => {
      const g = document.querySelector('.host-game-head .gamebar').getBoundingClientRect();
      const t = document.querySelector('.host-tabs');
      const tr = t.hidden ? null : t.getBoundingClientRect();
      return { pass: g.height <= 46 && (!tr || Math.abs(tr.top - g.top) < 4), detail: `barra h=${Math.round(g.height)}${tr ? `, abas no topo ${Math.round(tr.top)} vs ${Math.round(g.top)}` : ''}` };
    });
    record(`${label}: barra do jogo e abas numa linha (LS)`, r.pass, r.detail);
    r = await page.evaluate(() => {
      const g = document.querySelector('.host-game-head .gamebar');
      const h1 = g.querySelector('h1').getBoundingClientRect();
      const t = document.querySelector('.host-tabs');
      const tl = t.hidden ? Infinity : t.getBoundingClientRect().left;
      const right = g.getBoundingClientRect().right;
      return {
        pass: g.scrollWidth <= g.clientWidth + 1 && right <= tl + 1 && h1.width >= 30,
        detail: `scroll ${g.scrollWidth}/${g.clientWidth}, barra até ${Math.round(right)}, abas em ${tl === Infinity ? '-' : Math.round(tl)}, título ${Math.round(h1.width)}px`,
      };
    });
    record(`${label}: barra do jogo sem estouro, título visível e abas sem cobrir botões (LS)`, r.pass, r.detail);
  }
  for (const a of AREAS) {
    const vis = await page.locator(a).evaluate((n) => getComputedStyle(n).display !== 'none').catch(() => false);
    if (!vis) continue;
    r = await page.locator(a).evaluate((n) => ({ pass: n.scrollWidth <= n.clientWidth + 1, detail: `${n.scrollWidth}/${n.clientWidth}` }));
    record(`${label}: ${a} sem estouro horizontal`, r.pass, r.detail);
    await page.locator(a).evaluate((n) => {
      n.scrollTop = n.scrollHeight;
    });
    await sleep(80);
    r = await checkBarsNotCovered(page, BARS, AREAS);
    record(`${label}: ${a} rolada até o fim não cobre topo/barra/abas`, r.pass, r.detail);
    r = await checkNoPageScroll(page);
    record(`${label}: ${a} rolada até o fim, página não rola`, r.pass, r.detail);
    await page.locator(a).evaluate((n) => {
      n.scrollTop = 0;
    });
  }
}

/** Ação principal de uma janela inteira na tela e não coberta. */
const modalAction = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { pass: r.bottom <= innerHeight && r.top >= 0 && (top === el || el.contains(top)), detail: `${Math.round(r.top)}–${Math.round(r.bottom)} de ${innerHeight}` };
  });

async function hostFlow(page, pl, base, vp) {
  const v = vpName(vp);
  await page.goto(`${base}${PAGES.host}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.game-card, .host-game', { timeout: 8000 });
  await endAnyGame(page);
  // Lobby.
  await commonChecks(page, `host-lobby ${v}`, vp);
  record(`host-lobby ${v}: in-game desligado`, !(await page.evaluate(() => document.body.classList.contains('in-game'))));
  if (isLS(vp)) {
    const side = await page.evaluate(() => {
      const a = document.querySelector('#app > .grid-2 > .invite').getBoundingClientRect();
      const b = document.querySelector('#app > .grid-2 > .stack').getBoundingClientRect();
      const q = document.querySelector('.invite-card .qr');
      const qr = q && q.getBoundingClientRect();
      return { pass: a.right <= b.left + 1 && (!qr || qr.bottom <= innerHeight), detail: `convite ${Math.round(a.left)}–${Math.round(a.right)}, lista ${Math.round(b.left)}; QR ${qr ? `${Math.round(qr.width)}px até ${Math.round(qr.bottom)}` : '-'}` };
    });
    record(`host-lobby ${v}: QR ao lado da lista e inteiro (LS)`, side.pass, side.detail);
  }
  await shot(page, `host-lobby-${v}`);

  // Sala só com quem joga agora: remove jogadores de viewports anteriores (saem por tempo, ~30 s).
  for (let i = 0; i < 20 && (await page.locator('.kick-btn').count()); i++) {
    await page.locator('.kick-btn').first().click();
    await page.locator('.confirm-actions button.danger').last().click();
    await sleep(250);
  }

  // Jogador entra.
  await pl.goto(`${base}${PAGES.player}`, { waitUntil: 'domcontentloaded' });
  const nameIn = pl.locator('form input').first();
  await nameIn.waitFor({ timeout: 5000 });
  if (!(await nameIn.inputValue())) await nameIn.fill('Bia');
  await pl.getByRole('button', { name: /Entrar na sala/ }).click();
  await sleep(500);

  for (const game of ['Bingo', 'Jogo da Velha']) {
    const g = game === 'Bingo' ? 'bingo' : 'velha';
    // Janela de configuração + seletor.
    await page.locator('.game-card', { hasText: game }).first().click();
    await page.waitForSelector('.modal-overlay:not(.motion-ghost) .modal', { timeout: 3000 });
    const startBtn = page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]');
    let r = await modalAction(startBtn);
    record(`janela ${g} ${v}: botão principal visível sem rolar`, r.pass, r.detail);
    const trig = page.locator('.modal .picker-trigger').first();
    if (await trig.count()) {
      await trig.click();
      await page.waitForSelector('.picker-sheet', { timeout: 2000 });
      await sleep(300);
      r = await page.evaluate(() => {
        const s = document.querySelector('.picker-sheet').getBoundingClientRect();
        const l = document.querySelector('.picker-list').getBoundingClientRect();
        return { pass: s.top >= 0 && s.bottom <= innerHeight && l.height > 40, detail: `cartão ${Math.round(s.left)},${Math.round(s.top)} ${Math.round(s.width)}×${Math.round(s.height)}; lista ${Math.round(l.height)}px` };
      });
      record(`seletor ${g} ${v}: lista visível`, r.pass, r.detail);
      await shot(page, `seletor-${g}-${v}`);
      await page.keyboard.press('Escape');
      await sleep(300);
    }
    await shot(page, `janela-${g}-${v}`);
    await startBtn.click();
    await page.waitForSelector('.host-game', { timeout: 5000 });
    await sleep(600);
    if (g === 'bingo') {
      const draw = page.getByRole('button', { name: /Sortear número/ });
      r = await checkVisibleWithoutScroll(page, draw);
      record(`host-bingo ${v}: "Sortear número" visível sem rolar`, r.pass, r.detail);
      await draw.click().catch(() => {});
      await sleep(300);
    }
    await hostGameChecks(page, `host-${g} ${v} (só painel)`, vp);
    await shot(page, `host-${g}-painel-${v}`);

    // "Jogar também".
    await page.locator('.gamebar button', { hasText: /Jogar também/ }).or(page.locator('.gamebar button[aria-label="Jogar também"]')).first().click();
    await page.waitForSelector('.modal-overlay:not(.motion-ghost) input', { timeout: 3000 });
    const entrar = page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]');
    r = await modalAction(entrar);
    record(`janela jogar ${g} ${v}: "Entrar no jogo" visível`, r.pass, r.detail);
    await entrar.click();
    await page.waitForFunction(() => document.querySelector('.host-split.playing'), null, { timeout: 5000 });
    await sleep(900);
    const side = vp.width >= 1100;
    if (g === 'velha') {
      // Host + Bia: "Começar rodada" forma uma mesa com os dois (tabuleiro no painel e no jogador).
      if (!side) await page.locator('#host-tab-panel').click();
      await page.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
      await page.waitForSelector('.host-play-pane .velha-board', { timeout: 5000 }).catch(() => {});
      await pl.waitForSelector('.velha-board', { timeout: 5000 }).catch(() => {});
      record(`host-velha ${v}: rodada com tabuleiro no host e no jogador`, (await page.locator('.host-play-pane .velha-board').count()) > 0 && (await pl.locator('.velha-board').count()) > 0);
    }
    if (side) {
      r = await checkDisjoint(page, AREAS);
      record(`host-${g} ${v}: lado a lado sem interseção`, r.pass, r.detail);
      await hostGameChecks(page, `host-${g} ${v} (lado a lado)`, vp);
      await shot(page, `host-${g}-lado-a-lado-${v}`);
    } else {
      for (const tab of ['play', 'panel']) {
        await page.locator(tab === 'play' ? '#host-tab-play' : '#host-tab-panel').click();
        await sleep(300);
        await hostGameChecks(page, `host-${g} ${v} (aba ${tab === 'play' ? 'Minha jogada' : 'Painel'})`, vp);
        await shot(page, `host-${g}-aba-${tab === 'play' ? 'jogada' : 'painel'}-${v}`);
      }
      await page.locator('#host-tab-play').click();
      await sleep(200);
      r = await page.evaluate(async () => {
        const pp = document.querySelector('.host-play-pane');
        pp.scrollTop = 120;
        const want = pp.scrollTop;
        document.querySelector('#host-tab-panel').click();
        await new Promise((ok) => setTimeout(ok, 50));
        document.querySelector('#host-tab-play').click();
        await new Promise((ok) => setTimeout(ok, 50));
        return { pass: Math.abs(pp.scrollTop - want) < 2, detail: `${want} → ${pp.scrollTop}` };
      });
      record(`host-${g} ${v}: cada aba guarda a rolagem`, r.pass, r.detail);
    }
    // Jogada embutida.
    await page.locator('.host-play-pane').evaluate((n) => {
      n.scrollTop = 0;
    });
    if (g === 'bingo') {
      if (isLS(vp)) {
        r = await checkTogether(page, '.host-play-pane .card', '.host-play-pane .bingo-btn');
        record(`embutido-bingo ${v}: cartela e BINGO! juntos`, r.pass, r.detail);
        r = await cellsMin(page, '.host-play-pane');
        record(`embutido-bingo ${v}: células ≥ 44px`, r.pass, r.detail);
      }
      record(`embutido-bingo ${v}: celebração fora da área isolada`, await page.evaluate(() => !document.querySelector('.host-play-pane .motion-celebrate, .host-play-pane .motion-confetti')));
    } else if (isLS(vp)) {
      r = await checkTogether(page, '.host-play-pane .velha-board', '.host-play-pane .match-status');
      record(`embutido-velha ${v}: tabuleiro e status juntos`, r.pass, r.detail);
      r = await checkTableCard(page, '.host-play-pane');
      record(`embutido-velha ${v}: cartão da mesa sem cortes`, r.pass, r.detail);
    }

    // Tela de jogo do jogador.
    await sleep(300);
    await pl.evaluate(() => window.scrollTo(0, 0));
    if (g === 'bingo') {
      await pl.waitForSelector('.bingo-player .card', { timeout: 5000 }).catch(() => {});
      if (isLS(vp)) {
        r = await checkTogether(pl, '.bingo-player .card', '.bingo-btn');
        record(`jogador-bingo ${v}: cartela e BINGO! juntos`, r.pass, r.detail);
        r = await cellsMin(pl, '.bingo-player');
        record(`jogador-bingo ${v}: células ≥ 44px`, r.pass, r.detail);
        r = await pl.evaluate(() => {
          const hgt = document.querySelector('.topbar').getBoundingClientRect().height;
          return { pass: hgt <= 53.5, detail: `${hgt}px` };
        });
        record(`jogador-bingo ${v}: topo ≤ 53px (LS)`, r.pass, r.detail);
        r = await checkTapTargets(pl, '.topbar');
        record(`jogador-bingo ${v}: alvos ≥ 44px no topo`, r.pass, r.detail);
      }
      await commonChecks(pl, `jogador-bingo ${v}`, vp);
      // Girar no meio da partida (FR-014): nada é reconstruído.
      if (v === '360x740') {
        const before = await pl.evaluate(() => {
          window.__e2eCard = document.querySelector('.bingo-player .card');
          return document.querySelectorAll('.bingo-player .card .cell.marked, .bingo-player .card .cell[aria-pressed="true"]').length;
        });
        await pl.setViewportSize({ width: 740, height: 360 });
        await sleep(400);
        r = await checkTogether(pl, '.bingo-player .card', '.bingo-btn');
        const same = await pl.evaluate((n) => ({ same: window.__e2eCard === document.querySelector('.bingo-player .card'), marked: document.querySelectorAll('.bingo-player .card .cell.marked, .bingo-player .card .cell[aria-pressed="true"]').length, n }), before);
        record(`jogador-bingo girado 360x740→740x360: mesma cartela e marcações`, same.same && same.marked === same.n, JSON.stringify(same));
        record(`jogador-bingo girado 740x360: cartela e BINGO! juntos`, r.pass, r.detail);
        await shot(pl, 'jogador-bingo-girado-740x360');
        await pl.setViewportSize(vp);
        await sleep(200);
      }
    } else {
      await pl.waitForSelector('.match-ui', { timeout: 5000 }).catch(() => {});
      await sleep(400);
      if (isLS(vp)) {
        r = await checkTogether(pl, '.velha-board', '.match-status');
        record(`jogador-velha ${v}: tabuleiro e status juntos`, r.pass, r.detail);
        r = await checkTableCard(pl, '.match-ui');
        record(`jogador-velha ${v}: cartão da mesa sem cortes`, r.pass, r.detail);
      }
      await commonChecks(pl, `jogador-velha ${v}`, vp);
    }
    await shot(pl, `jogador-${g}-${v}`);
    if (isLS(vp)) {
      await page.evaluate(async () => {
        const m = await import('/js/ui.js');
        m.toast('Aviso de teste', 'info', 4000);
      });
      await sleep(300);
      r = await page.evaluate(() => {
        const t = document.querySelector('.toasts').getBoundingClientRect();
        const head = document.querySelector('.host-game-head') || document.querySelector('.topbar');
        return { pass: t.top < innerHeight / 2 && t.right >= innerWidth - 40 && t.top >= head.getBoundingClientRect().bottom - 1, detail: `${Math.round(t.left)},${Math.round(t.top)} ${Math.round(t.width)}px` };
      });
      record(`aviso ${g} ${v}: canto superior direito, abaixo das barras (LS)`, r.pass, r.detail);
    }
    // Parar de jogar e encerrar o jogo → lobby com rolagem normal.
    await page.locator('.gamebar button', { hasText: /Jogando/ }).or(page.locator('.gamebar button[aria-label^="Jogando"]')).first().click();
    await page.locator('.confirm-actions button').last().click();
    await sleep(300);
    await endAnyGame(page);
    record(`host ${v}: lobby sem in-game e com rolagem (${g})`, await page.evaluate(() => !document.body.classList.contains('in-game') && getComputedStyle(document.body).overflow !== 'hidden'));
  }
}

// ---------- leitor de QR ----------

async function qrFlow(browser, base, vp) {
  const label = `leitor-qr ${vpName(vp)}`;
  const { context, page } = await newPage(browser, base, label, vp);
  try {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    // No navegador o botão só aparece com câmera: abre o leitor pelo módulo.
    const ok = await page.evaluate(async () => {
      try {
        const m = await import('/js/qr-scanner.js');
        m.openScanner({ accept: () => false });
        return true;
      } catch (e) {
        return String(e);
      }
    });
    await page.waitForSelector('.qr-scanner', { timeout: 3000 }).catch(() => {});
    await sleep(500);
    if (!(await page.locator('.qr-scanner').count())) {
      record(`${label}: abriu`, false, String(ok));
      return;
    }
    let r = await checkVisibleWithoutScroll(page, '.qr-cancel');
    record(`${label}: Cancelar visível`, r.pass, r.detail);
    if (isLS(vp)) {
      r = await page.evaluate(() => {
        const b = document.querySelector('.qr-bottom').getBoundingClientRect();
        return { pass: b.left > innerWidth / 2 && b.height > innerHeight * 0.9, detail: `${Math.round(b.left)} ${Math.round(b.width)}×${Math.round(b.height)}` };
      });
      record(`${label}: painel lateral (LS)`, r.pass, r.detail);
    }
    await shot(page, `leitor-qr-${vpName(vp)}`);
  } finally {
    await context.close();
  }
}

// ---------- feature 006: polimento da central (quickstart.md › Automático) ----------

/** Viewports da 006: Início (SC-004) em retrato, mais o tablet em pé; descrições (SC-002) a 320/360/412; Entrar a 360×740. */
export const VP_006 = {
  inicio: [
    { width: 360, height: 740 },
    { width: 412, height: 915 },
    { width: 800, height: 1280 }, // tablet em pé (além do SC-004): mesma regra de vazio
  ],
  criar: [
    { width: 320, height: 640 },
    { width: 360, height: 740 },
    { width: 412, height: 915 },
  ],
  entrar: { width: 360, height: 740 },
};

/** Prazo do SC-003: sem salas, o QR vira a ação principal em até 12 s. */
const EMPTY_DEADLINE_MS = 12000;

/**
 * SC-004: centro vertical dos dois botões do Início (fração da altura) e o maior vazio contínuo na
 * vertical, contando as bordas da tela. Conteúdo = botões, campos, imagens/SVG e elementos com texto
 * próprio, visíveis e dentro da janela (página no topo).
 */
export async function homeLayout(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const vw = document.documentElement.clientWidth;
    const visible = (n) => {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    };
    const centers = ['#create-room', '#join-room'].map((s) => {
      const n = document.querySelector(s);
      if (!n || !visible(n)) return null;
      const r = n.getBoundingClientRect();
      return (r.top + r.height / 2) / vh;
    });
    const spans = [];
    for (const n of document.body.querySelectorAll('*')) {
      const tag = n.tagName.toLowerCase();
      const own = Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim());
      const media = ['button', 'input', 'textarea', 'select', 'img', 'svg', 'canvas', 'video'].includes(tag);
      if (!own && !media) continue;
      if (n.closest('svg') && tag !== 'svg') continue;
      if (!visible(n)) continue;
      const r = n.getBoundingClientRect();
      spans.push([Math.max(0, r.top), Math.min(vh, r.bottom)]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    let gap = 0;
    let at = 0;
    for (const [t, b] of spans) {
      if (t - cursor > gap) {
        gap = t - cursor;
        at = cursor;
      }
      cursor = Math.max(cursor, b);
    }
    if (vh - cursor > gap) {
      gap = vh - cursor;
      at = cursor;
    }
    return { centers, gap, gapRatio: gap / vh, gapAt: Math.round(at), vh };
  });
}

/**
 * SC-005: contraste do texto de um botão contra o fundo do próprio botão, com a opacidade de grupo
 * dos ancestrais e o fundo da página (tela branca no fim). Fundos em gradiente: pior caso entre as
 * cores do gradiente. Resultado: { ratio, detail }.
 */
export async function buttonContrast(locator) {
  return locator.first().evaluate((el) => {
    const parse = (str) => {
      const m = String(str).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const gradientStops = (img) => (String(img).match(/rgba?\([^)]+\)/g) || []).map(parse).filter(Boolean);
    // Premultiplicado: { r, g, b, a } com r,g,b já multiplicados por a.
    const pre = (c) => ({ r: c.r * c.a, g: c.g * c.a, b: c.b * c.a, a: c.a });
    const over = (src, dst) => ({ r: src.r + (1 - src.a) * dst.r, g: src.g + (1 - src.a) * dst.g, b: src.b + (1 - src.a) * dst.b, a: src.a + (1 - src.a) * dst.a });
    const scale = (c, o) => ({ r: c.r * o, g: c.g * o, b: c.b * o, a: c.a * o });
    const chain = [];
    for (let n = el; n; n = n.parentElement) chain.push(n);
    // Cada nível pode ter várias cores de fundo (gradiente): combina todas e fica com o pior caso.
    const bgOptions = chain.map((n) => {
      const cs = getComputedStyle(n);
      const opts = [];
      const base = parse(cs.backgroundColor) || { r: 0, g: 0, b: 0, a: 0 };
      const stops = cs.backgroundImage && cs.backgroundImage !== 'none' ? gradientStops(cs.backgroundImage) : [];
      if (stops.length) for (const s of stops) opts.push(over(pre(s), pre(base)));
      else opts.push(pre(base));
      return { opts, opacity: Number(cs.opacity) };
    });
    const text = parse(getComputedStyle(el).color);
    const lum = (c) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const render = (leaf, picks) => {
      // Do botão até a raiz: grupo(i) = opacidade_i × (conteúdo sobre o fundo_i).
      let g = leaf;
      for (let i = 0; i < chain.length; i++) g = scale(over(g, picks[i]), bgOptions[i].opacity);
      return over(g, { r: 255, g: 255, b: 255, a: 1 });
    };
    // Combinações: só o próprio botão e o primeiro ancestral opaco podem ter gradiente relevante;
    // para limitar, varia cada nível isoladamente mantendo a primeira opção dos demais.
    const firstPicks = bgOptions.map((b) => b.opts[0]);
    let worst = Infinity;
    let worstDetail = '';
    const tryPicks = (picks) => {
      const fg = render(pre(text), picks);
      const bg = render({ r: 0, g: 0, b: 0, a: 0 }, picks);
      const l1 = lum(fg);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < worst) {
        worst = ratio;
        const hex = (c) => `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
        worstDetail = `texto ${hex(fg)} sobre ${hex(bg)}`;
      }
    };
    tryPicks(firstPicks);
    bgOptions.forEach((b, i) => {
      for (let k = 1; k < b.opts.length; k++) tryPicks(firstPicks.map((p, j) => (j === i ? b.opts[k] : p)));
    });
    const cs = getComputedStyle(el);
    return { ratio: worst, detail: `${worst.toFixed(2)}:1 (${worstDetail}; opacity ${cs.opacity}, disabled ${el.disabled})` };
  });
}

/** SC-002: cada `.app-game-desc` em ≤ 2 linhas, sem reticências e sem texto escondido. */
async function checkGameDescs(page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.app-game'));
    if (!cards.length) return { pass: false, detail: 'sem cartões' };
    const bad = [];
    const info = [];
    for (const card of cards) {
      const name = (card.querySelector('.app-game-name') || card).textContent.trim().slice(0, 20);
      const d = card.querySelector('.app-game-desc');
      if (!d) {
        bad.push(`${name}: sem .app-game-desc`);
        continue;
      }
      const cs = getComputedStyle(d);
      let lh = parseFloat(cs.lineHeight);
      if (!lh) lh = parseFloat(cs.fontSize) * 1.2;
      const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const lines = Math.round((d.scrollHeight - pad) / lh);
      const clipped = d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1;
      const ellipsis = /…|\.\.\.$/.test(d.textContent.trim()) || (cs.textOverflow === 'ellipsis' && clipped) || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none' && clipped);
      info.push(`${name}=${lines}`);
      if (lines > 2) bad.push(`${name}: ${lines} linhas`);
      if (clipped) bad.push(`${name}: texto cortado`);
      if (ellipsis) bad.push(`${name}: reticências`);
    }
    return { pass: !bad.length, detail: bad.length ? bad.join('; ') : `linhas ${info.join(', ')}` };
  });
}

/** SC-006: quantos botões `.primary` estão visíveis na janela agora (página no topo). */
async function visiblePrimaries(page) {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const list = [];
    for (const n of document.querySelectorAll('button.primary, .btn.primary')) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (n.closest('[hidden], details:not([open]) > :not(summary)')) continue;
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom <= 0 || r.top >= vh) continue;
      list.push(`${n.id ? `#${n.id}` : ''}"${n.textContent.trim().slice(0, 20)}"`);
    }
    return list;
  });
}

/** Abre Entrar (app simulado) e devolve o instante do clique. */
async function openJoin(page, base) {
  await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#join-room', { timeout: 5000 });
  const t0 = Date.now();
  await page.click('#join-room');
  await waitView(page, 'entrar');
  return t0;
}

async function polimentoBase(browser, base) {
  // Início com nome: botões na metade de baixo, sem vazio grande e selo da rede local.
  for (const vp of VP_006.inicio) {
    const label = `006 início ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#create-room', { timeout: 5000 }).catch(() => {});
      const h = await homeLayout(page);
      const ok = h.centers.every((c) => c !== null && c > 0.5);
      record(`${label}: centro dos botões abaixo de 50% (SC-004)`, ok, h.centers.map((c) => (c === null ? 'invisível' : `${Math.round(c * 100)}%`)).join(' / '));
      record(`${label}: maior vazio contínuo ≤ 25% (SC-004)`, h.gapRatio <= 0.25, `${Math.round(h.gap)}px a partir de ${h.gapAt}px (${Math.round(h.gapRatio * 100)}% de ${h.vh}px)`);
      const badge = page.locator('.net-badge');
      const b = (await badge.count()) ? await checkVisibleWithoutScroll(page, badge) : { pass: false, detail: 'ausente' };
      record(`${label}: selo .net-badge visível`, b.pass, b.detail);
    } finally {
      await context.close();
    }
  }

  // Início sem nome: botões inativos com texto legível (SC-005).
  for (const vp of VP_006.inicio) {
    const label = `006 início sem nome ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { name: '' });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#create-room', { timeout: 5000 }).catch(() => {});
      for (const sel of ['#create-room', '#join-room']) {
        const loc = page.locator(sel);
        if (!(await loc.count())) {
          record(`${label}: ${sel} inativo com contraste ≥ 4,5:1 (SC-005)`, false, 'ausente');
          continue;
        }
        const disabled = await loc.isDisabled();
        const c = await buttonContrast(loc);
        record(`${label}: ${sel} inativo com contraste ≥ 4,5:1 (SC-005)`, disabled && c.ratio >= 4.5, c.detail);
      }
      await shot(page, `006-inicio-sem-nome-${vpName(vp)}`);
    } finally {
      await context.close();
    }
  }

  // Criar (app simulado, com "Nome da sala"): seleção inicial, ordem, descrições e jogadores.
  for (const vp of VP_006.criar) {
    const label = `006 criar ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await page.click('#create-room');
      await waitView(page, 'criar');
      await page.waitForSelector('.app-game', { timeout: 3000 }).catch(() => {});
      const pressed = await page.locator('.app-game[aria-pressed="true"]').count();
      record(`${label}: um jogo selecionado ao abrir (FR-001)`, pressed === 1, `${pressed} selecionado(s)`);
      const order = await page.evaluate(() => {
        const g = document.querySelector('.app-games');
        const n = document.querySelector('#room-name');
        if (!g || !n) return { pass: false, detail: `${g ? '' : '.app-games '}${n ? '' : '#room-name '}ausente` };
        const before = Boolean(g.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
        const gt = g.getBoundingClientRect().top;
        const nt = n.getBoundingClientRect().top;
        return { pass: before && gt < nt, detail: `grade no topo ${Math.round(gt)}px, nome ${Math.round(nt)}px, ordem no DOM ${before ? 'grade → nome' : 'nome → grade'}` };
      });
      record(`${label}: grade antes de #room-name (FR-003)`, order.pass, order.detail);
      const d = await checkGameDescs(page);
      record(`${label}: descrições em ≤ 2 linhas sem reticências (SC-002)`, d.pass, d.detail);
      const velha = page.locator('.app-game', { has: page.locator('.app-game-name', { hasText: /^Jogo da Velha$/ }) });
      if (await velha.count()) {
        const text = (await velha.first().innerText()).replace(/\s+/g, ' ').trim();
        record(`${label}: Jogo da Velha sem "1+ jogadores" (SC-002)`, !/1\s*\+\s*jogador/i.test(text), text.slice(0, 80));
      } else {
        record(`${label}: Jogo da Velha sem "1+ jogadores" (SC-002)`, false, 'cartão ausente');
      }
    } finally {
      await context.close();
    }
  }

  // Entrar sem salas (app simulado): radar → QR principal em ≤ 12 s; no máximo 1 ação principal.
  {
    const vp = VP_006.entrar;
    const label = `006 entrar sem salas ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true, rooms: [] });
    try {
      const t0 = await openJoin(page, base);
      const start = await page.evaluate(() => {
        const s = document.querySelector('#salas');
        const r = document.querySelector('#salas .radar');
        const vis = r && r.getBoundingClientRect().height > 0 && getComputedStyle(r).visibility !== 'hidden';
        return { phase: s ? s.dataset.phase || '' : 'sem #salas', radar: Boolean(vis) };
      });
      record(`${label}: começa em "searching" com .radar visível (FR-009)`, start.phase === 'searching' && start.radar, JSON.stringify(start));
      let p = await visiblePrimaries(page);
      record(`${label}: no máximo 1 ação principal na busca (SC-006)`, p.length <= 1, p.join(', ') || 'nenhuma');
      const reached = await page
        .waitForFunction(() => {
          const s = document.querySelector('#salas');
          const q = document.querySelector('#scan-qr');
          return s && s.dataset.phase === 'empty' && q && q.classList.contains('primary');
        }, null, { timeout: Math.max(0, EMPTY_DEADLINE_MS - (Date.now() - t0)), polling: 200 })
        .then(
          () => true,
          () => false
        );
      const elapsed = Date.now() - t0;
      const st = await page.evaluate(() => ({ phase: (document.querySelector('#salas') || {}).dataset?.phase || '', qr: Boolean(document.querySelector('#scan-qr')), qrPrimary: Boolean(document.querySelector('#scan-qr.primary')) }));
      record(`${label}: "empty" com #scan-qr.primary em ≤ 12 s (SC-003)`, reached, `${(elapsed / 1000).toFixed(1)} s; ${JSON.stringify(st)}`);
      p = await visiblePrimaries(page);
      record(`${label}: no máximo 1 ação principal sem salas (SC-006)`, p.length <= 1, p.join(', ') || 'nenhuma');
      const o = await checkNoHorizontalOverflow(page);
      record(`${label}: sem estouro horizontal`, o.pass, o.detail);
    } finally {
      await context.close();
    }
  }

  // Entrar com salas: lista em destaque, QR secundário.
  {
    const vp = VP_006.entrar;
    const label = `006 entrar com salas ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true });
    try {
      await openJoin(page, base);
      await page.locator('.room-card').first().waitFor({ timeout: 6000 }).catch(() => {});
      await page.waitForFunction(() => (document.querySelector('#salas') || {}).dataset?.phase === 'found', null, { timeout: 3000 }).catch(() => {});
      const st = await page.evaluate(() => {
        const s = document.querySelector('#salas');
        const list = document.querySelector('#salas .rooms-list');
        const lr = list && list.getBoundingClientRect();
        const q = document.querySelector('#scan-qr');
        return {
          phase: s ? s.dataset.phase || '' : 'sem #salas',
          list: Boolean(lr && lr.height > 0 && lr.top < window.innerHeight),
          cards: document.querySelectorAll('.room-card').length,
          qr: Boolean(q),
          qrPrimary: Boolean(q && q.classList.contains('primary')),
        };
      });
      record(`${label}: "found" com .rooms-list visível (FR-011)`, st.phase === 'found' && st.list && st.cards > 0, JSON.stringify(st));
      record(`${label}: #scan-qr secundário (FR-011)`, st.qr && !st.qrPrimary, JSON.stringify({ qr: st.qr, qrPrimary: st.qrPrimary }));
      const p = await visiblePrimaries(page);
      record(`${label}: no máximo 1 ação principal (SC-006)`, p.length <= 1, p.join(', ') || 'nenhuma');
    } finally {
      await context.close();
    }
  }

  // "Reduzir movimento": nenhuma animação rodando no radar (FR-016).
  {
    const vp = VP_006.entrar;
    const label = `006 entrar reduzir movimento ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true, rooms: [], reducedMotion: 'reduce' });
    try {
      await openJoin(page, base);
      await sleep(300);
      const r = await page.evaluate(() => {
        const radar = document.querySelector('.radar');
        if (!radar) return { pass: false, detail: '.radar ausente' };
        const running = radar.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
        const named = [];
        for (const n of [radar, ...radar.querySelectorAll('*')]) {
          for (const pseudo of [null, '::before', '::after']) {
            const cs = getComputedStyle(n, pseudo);
            if (cs.animationName && cs.animationName !== 'none' && cs.animationPlayState !== 'paused' && parseFloat(cs.animationDuration) > 0.01) named.push(`${n.tagName.toLowerCase()}${pseudo || ''}:${cs.animationName}`);
          }
        }
        return { pass: !running.length && !named.length, detail: `${running.length} animação(ões) rodando${named.length ? `; ${named.slice(0, 3).join(', ')}` : ''}` };
      });
      record(`${label}: radar sem animação (FR-016)`, r.pass, r.detail);
    } finally {
      await context.close();
    }
  }
}

/** Viewports das capturas da 006 (T018): três retratos e a paisagem baixa de referência. */
export const VP_006_SHOTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
  { width: 740, height: 360 },
  { width: 568, height: 320 },
];

/**
 * Animações rodando em `sel` (e dentro dele); `sel` nulo = a página toda (suíte `movimento`, 008).
 * Devolve o `id` (WAAPI da biblioteca: `motion:<id>`) ou o nome dos keyframes CSS.
 */
const runningAnimations = (page, sel = null) =>
  page.evaluate((s) => {
    const out = [];
    const anims = s ? [...document.querySelectorAll(s)].flatMap((n) => n.getAnimations({ subtree: true })) : document.getAnimations();
    for (const a of anims) if (a.playState === 'running') out.push(a.id || a.animationName || a.constructor.name);
    return out;
  }, sel);

/** Início, Criar e Entrar (buscando, sem salas e com salas) nos 4 viewports, com as garantias da 005. */
async function polimentoCapturas(browser, base) {
  for (const vp of VP_006_SHOTS) {
    const v = vpName(vp);
    {
      const label = `006 capturas ${v}`;
      const { context, page } = await newPage(browser, base, label, vp, { app: true });
      try {
        await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#create-room', { timeout: 5000 });
        await commonChecks(page, `${label} início`, vp);
        for (const sel of ['#create-room', '#join-room', '.net-badge']) {
          const r = await checkVisibleWithoutScroll(page, sel);
          record(`${label} início: ${sel} visível sem rolar`, r.pass, r.detail);
        }
        await shot(page, `006-inicio-${v}`);
        await page.click('#create-room');
        await waitView(page, 'criar');
        await page.waitForSelector('.app-game', { timeout: 3000 }).catch(() => {});
        await commonChecks(page, `${label} criar`, vp);
        const c = await checkVisibleWithoutScroll(page, '#confirm-create');
        record(`${label} criar: #confirm-create visível sem rolar`, c.pass, c.detail);
        const size = await page.locator('.app-games').getAttribute('data-size');
        record(`${label} criar: catálogo real em data-size="few"`, size === 'few', String(size));
        const t = await checkTapTargets(page, '.central');
        record(`${label} criar: alvos de toque ≥ 44px`, t.pass, t.detail);
        await shot(page, `006-criar-${v}`);
        await page.click('.screen-back');
        await waitView(page, 'inicio');
        await page.click('#join-room');
        await waitView(page, 'entrar');
        await page.locator('.room-card').first().waitFor({ timeout: 6000 }).catch(() => {});
        await page.waitForFunction(() => (document.querySelector('#salas') || {}).dataset?.phase === 'found', null, { timeout: 3000 }).catch(() => {});
        await sleep(400); // entrada suave da lista
        await commonChecks(page, `${label} entrar com salas`, vp);
        const p = await visiblePrimaries(page);
        record(`${label} entrar com salas: no máximo 1 ação principal`, p.length <= 1, p.join(', ') || 'nenhuma');
        const tt = await checkTapTargets(page, '.central');
        record(`${label} entrar com salas: alvos de toque ≥ 44px`, tt.pass, tt.detail);
        await shot(page, `006-entrar-salas-${v}`);
      } finally {
        await context.close();
      }
    }
    {
      const label = `006 capturas ${v} entrar sem salas`;
      const { context, page } = await newPage(browser, base, label, vp, { app: true, rooms: [] });
      try {
        const t0 = await openJoin(page, base);
        const phase = await page.evaluate(() => (document.querySelector('#salas') || {}).dataset?.phase || '');
        record(`${label}: começa em "searching"`, phase === 'searching', phase);
        await commonChecks(page, `${label} (busca)`, vp);
        const r = await checkVisibleWithoutScroll(page, '#salas .radar');
        record(`${label}: radar visível sem rolar`, r.pass, r.detail);
        await sleep(500); // entrada suave do radar terminada (a busca segue em "searching")
        await shot(page, `006-entrar-buscando-${v}`);
        await shot(page, `006-pose-procurando-${v}`);
        const reached = await page
          .waitForFunction(() => (document.querySelector('#salas') || {}).dataset?.phase === 'empty' && document.querySelector('#scan-qr.primary'), null, { timeout: Math.max(0, EMPTY_DEADLINE_MS - (Date.now() - t0)), polling: 200 })
          .then(
            () => true,
            () => false
          );
        record(`${label}: "empty" com QR principal em ≤ 12 s`, reached, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
        await sleep(400); // fim da entrada suave da fase (0,28 s) antes das medidas e da captura
        await commonChecks(page, `${label} (vazio)`, vp);
        const p = await visiblePrimaries(page);
        record(`${label}: no máximo 1 ação principal`, p.length <= 1, p.join(', ') || 'nenhuma');
        const q = await checkVisibleWithoutScroll(page, '#scan-qr');
        record(`${label}: #scan-qr visível sem rolar`, q.pass, q.detail);
        const t = await checkTapTargets(page, '.central');
        record(`${label}: alvos de toque ≥ 44px`, t.pass, t.detail);
        await shot(page, `006-entrar-vazio-${v}`);
        // "Outras formas de entrar": fechado por padrão; abre e mostra o campo de endereço.
        const closed = await page.evaluate(() => {
          const d = document.querySelector('details.other-ways');
          return d ? { has: true, open: d.open, field: Boolean(d.querySelector('#room-address')) } : { has: false };
        });
        record(`${label}: "Outras formas de entrar" com #room-address`, closed.has && closed.field, JSON.stringify(closed));
        if (closed.has) {
          if (!closed.open) await page.locator('details.other-ways > summary').click();
          await sleep(150);
          const f = await checkVisibleWithoutScroll(page, '#room-address').catch(() => ({ pass: false, detail: 'erro' }));
          const op = await page.evaluate(() => document.querySelector('details.other-ways').open);
          record(`${label}: "Outras formas de entrar" abre`, op, `aberto=${op}; campo ${f.detail}`);
          const po = await visiblePrimaries(page);
          record(`${label}: com "Outras formas de entrar" aberto, no máximo 1 ação principal`, po.length <= 1, po.join(', ') || 'nenhuma');
          await shot(page, `006-entrar-outras-formas-${v}`);
        }
      } finally {
        await context.close();
      }
    }
  }
}

/** FR-002: o jogo confirmado volta selecionado na próxima vez (app simulado; host.html trocado por uma página vazia). */
async function polimentoLembrado(browser, base) {
  const vp = { width: 360, height: 740 };
  const label = `006 jogo lembrado ${vpName(vp)}`;
  const { context, page } = await newPage(browser, base, label, vp, { app: true });
  try {
    await context.route(/\/host\.html(\?|$)/, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>host</title><p>host</p>' }));
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    const before = await page.evaluate(() => localStorage.getItem('juntaai.lastGame'));
    await page.click('#create-room');
    await waitView(page, 'criar');
    await pickGame(page, 'Jogo da Velha');
    await pickGame(page, 'Bingo');
    await pickGame(page, 'Jogo da Velha');
    const mid = await page.evaluate(() => localStorage.getItem('juntaai.lastGame'));
    record(`${label}: tocar na grade não grava a preferência`, mid === before, `antes ${before}, depois ${mid}`);
    await Promise.all([page.waitForURL(/\/host\.html\?/, { timeout: 5000 }), page.click('#confirm-create')]);
    const u = new URL(page.url());
    const saved = await page.evaluate(() => localStorage.getItem('juntaai.lastGame'));
    record(`${label}: confirmar grava "velha" e abre o host`, saved === 'velha' && u.searchParams.get('game') === 'velha', `${saved}; ${u.pathname}${u.search}`);
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    await page.click('#create-room');
    await waitView(page, 'criar');
    const st = await page.evaluate(() => {
      const sel = Array.from(document.querySelectorAll('.app-game[aria-pressed="true"]')).map((n) => n.querySelector('.app-game-name').textContent.trim());
      return { sel, label: document.querySelector('#confirm-create').innerText.trim() };
    });
    record(`${label}: Jogo da Velha selecionado na volta (1 toque para criar)`, st.sel.length === 1 && st.sel[0] === 'Jogo da Velha' && st.label === 'Criar sala de Jogo da Velha', JSON.stringify(st));
    // Jogo lembrado que saiu do catálogo: cai no primeiro sem erro.
    await page.evaluate(() => localStorage.setItem('juntaai.lastGame', 'jogo-que-nao-existe'));
    // Sai da central antes: recarregar a mesma URL reabriria Criar pelo history.state (de propósito).
    await page.goto('about:blank');
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    await page.click('#create-room');
    await waitView(page, 'criar');
    const n = await page.locator('.app-game[aria-pressed="true"]').count();
    record(`${label}: jogo lembrado inexistente → um jogo selecionado`, n === 1, `${n}`);
    await shot(page, `006-criar-lembrado-${vpName(vp)}`);
  } finally {
    await context.close();
  }
}

/** Catálogo grande: a grade passa para data-size="many" (cartões compactos). */
async function polimentoCatalogoGrande(browser, base) {
  const vp = { width: 360, height: 740 };
  const label = `006 catálogo-12 ${vpName(vp)}`;
  const { context, page } = await newPage(browser, base, label, vp, { app: true, catalogSize: 12 });
  try {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    await page.click('#create-room');
    await waitView(page, 'criar');
    const size = await page.locator('.app-games').getAttribute('data-size');
    record(`${label}: grade em data-size="many"`, size === 'many', String(size));
    const n = await page.locator('.app-game[aria-pressed="true"]').count();
    record(`${label}: um jogo selecionado`, n === 1, `${n}`);
    const o = await checkNoHorizontalOverflow(page);
    record(`${label}: sem estouro horizontal`, o.pass, o.detail);
    await shot(page, `006-criar-catalogo-12-${vpName(vp)}`);
  } finally {
    await context.close();
  }
}

/**
 * Poses do mascote (US4): "esperando" no host sem jogadores e no lobby do jogador; "comemorando" para
 * quem vence a mesa do Jogo da Velha (e não para quem perde). Host em 1280×800 (lado a lado); jogador
 * em 360×740 e depois 740×360.
 */
async function polimentoPoses(browser, base) {
  const hostVp = { width: 1280, height: 800 };
  const plVp = { width: 360, height: 740 };
  const h = await newPage(browser, base, '006 poses host', hostVp);
  const p = await newPage(browser, base, '006 poses jogador', plVp, { name: 'Bia' });
  const page = h.page;
  const pl = p.page;
  try {
    await page.goto(`${base}${PAGES.host}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.game-card, .host-game', { timeout: 8000 });
    await endAnyGame(page);
    for (let i = 0; i < 20 && (await page.locator('.kick-btn').count()); i++) {
      await page.locator('.kick-btn').first().click();
      await page.locator('.confirm-actions button.danger').last().click();
      await sleep(250);
    }
    await page.waitForSelector('.wait-card .mascot', { timeout: 3000 }).catch(() => {});
    let pose = await page.evaluate(() => Boolean(document.querySelector('.wait-card .mascot.pose-esperando')));
    record('006 pose esperando: host sem jogadores', pose);
    await shot(page, '006-pose-esperando-host-1280x800');
    await page.setViewportSize({ width: 360, height: 740 });
    await sleep(200);
    await page.locator('.wait-card').first().scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, '006-pose-esperando-host-360x740');
    await page.setViewportSize(hostVp);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Jogador entra e espera o host escolher o jogo.
    await pl.goto(`${base}${PAGES.player}`, { waitUntil: 'domcontentloaded' });
    const nameIn = pl.locator('form input').first();
    await nameIn.waitFor({ timeout: 5000 });
    if (!(await nameIn.inputValue())) await nameIn.fill('Bia');
    await pl.getByRole('button', { name: /Entrar na sala/ }).click();
    await pl.waitForSelector('.wait-card .mascot', { timeout: 5000 }).catch(() => {});
    pose = await pl.evaluate(() => Boolean(document.querySelector('.wait-card .mascot.pose-esperando')));
    record('006 pose esperando: jogador no lobby', pose);
    await shot(pl, '006-pose-esperando-jogador-360x740');
    await pl.setViewportSize({ width: 740, height: 360 });
    await sleep(250);
    await commonChecks(pl, '006 pose esperando jogador 740x360', { width: 740, height: 360 });
    await shot(pl, '006-pose-esperando-jogador-740x360');
    await pl.setViewportSize(plVp);

    // Jogo da Velha: host joga também; Bia vence (Bia 0,1,2; host 3,4,8 — sem linha para o host).
    await page.locator('.game-card', { hasText: 'Jogo da Velha' }).first().click();
    await page.waitForSelector('.modal-overlay:not(.motion-ghost) .modal', { timeout: 3000 });
    await page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]').click();
    await page.waitForSelector('.host-game', { timeout: 5000 });
    await page.locator('.gamebar button', { hasText: /Jogar também/ }).or(page.locator('.gamebar button[aria-label="Jogar também"]')).first().click();
    await page.waitForSelector('.modal-overlay:not(.motion-ghost) input', { timeout: 3000 });
    await page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]').click();
    await page.waitForFunction(() => document.querySelector('.host-split.playing'), null, { timeout: 5000 });
    await sleep(600);
    await page.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await page.waitForSelector('.host-play-pane .velha-board', { timeout: 5000 });
    await pl.waitForSelector('.velha-board', { timeout: 5000 });
    const plan = { host: [3, 4, 8], pl: [0, 1, 2] };
    const sides = { host: { pg: page, sel: '.host-play-pane .velha-cell' }, pl: { pg: pl, sel: '.velha-cell' } };
    let moves = 0;
    for (let guard = 0; guard < 60 && moves < 6; guard++) {
      let moved = false;
      for (const k of ['host', 'pl']) {
        const { pg, sel } = sides[k];
        if (!plan[k].length) continue;
        const cell = pg.locator(`${sel}[data-cell="${plan[k][0]}"]:not([disabled])`);
        if (await cell.count()) {
          await cell.first().click();
          plan[k].shift();
          moves++;
          moved = true;
          await sleep(350);
          break;
        }
      }
      if (!moved) await sleep(200);
      if (await pl.locator('.match-turn.won').count()) break;
    }
    await pl.waitForSelector('.match-turn.won', { timeout: 4000 }).catch(() => {});
    pose = await pl.evaluate(() => Boolean(document.querySelector('.match-turn.won .match-win-mascot.pose-comemorando')));
    record('006 pose comemorando: vencedor da mesa (Jogo da Velha)', pose, `${moves} jogadas`);
    const lost = await page.evaluate(() => Boolean(document.querySelector('.host-play-pane .match-win-mascot')));
    record('006 pose comemorando: quem perde não comemora', !lost);
    let r = await checkNoHorizontalOverflow(pl);
    record('006 pose comemorando 360x740: sem estouro horizontal', r.pass, r.detail);
    await pl.waitForFunction(() => !document.querySelector('.toasts > *'), null, { timeout: 8000 }).catch(() => {});
    await pl.evaluate(() => {
      const n = document.querySelector('.match-turn.won');
      if (n) n.scrollIntoView({ block: 'center' });
    });
    await sleep(700); // pulo do mascote (0,56 s) terminado
    await shot(pl, '006-pose-comemorando-360x740');
    await pl.setViewportSize({ width: 740, height: 360 });
    // O aviso temporário da vitória some sozinho; não é uma barra fixa.
    await pl.waitForFunction(() => !document.querySelector('.toasts > *'), null, { timeout: 8000 }).catch(() => {});
    await pl.evaluate(() => window.scrollTo(0, 0));
    await sleep(300);
    r = await checkTogether(pl, '.velha-board', '.match-status');
    record('006 pose comemorando 740x360: tabuleiro e status juntos', r.pass, r.detail);
    await commonChecks(pl, '006 pose comemorando 740x360', { width: 740, height: 360 });
    await shot(pl, '006-pose-comemorando-740x360');
    await shot(page, '006-pose-comemorando-host-1280x800');

    // Limpeza: parar de jogar e encerrar o jogo.
    await page.locator('.gamebar button', { hasText: /Jogando/ }).or(page.locator('.gamebar button[aria-label^="Jogando"]')).first().click();
    await page.locator('.confirm-actions button').last().click();
    await sleep(300);
    await endAnyGame(page);
  } finally {
    await p.context.close();
    await h.context.close();
  }
}

/** FR-016: com "reduzir movimento" nenhum mascote anima (Início e espera no host); sem ele, anima. */
async function polimentoMascoteMovimento(browser, base) {
  const vp = { width: 360, height: 740 };
  for (const rm of ['reduce', 'no-preference']) {
    const label = `006 mascote ${rm === 'reduce' ? 'reduzir movimento' : 'com movimento'} ${vpName(vp)}`;
    const { context, page } = await newPage(browser, base, label, vp, { reducedMotion: rm });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.hero-mascot', { timeout: 5000 }).catch(() => {});
      await sleep(200);
      const hero = await runningAnimations(page, '.hero-mascot');
      await page.goto(`${base}${PAGES.host}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.game-card, .host-game', { timeout: 8000 }).catch(() => {});
      await sleep(200);
      const wait = await runningAnimations(page, '.wait-card .mascot');
      const hasWait = await page.locator('.wait-card .mascot').count();
      if (rm === 'reduce') {
        record(`${label}: Início sem animação no mascote`, !hero.length, hero.join(', ') || 'nenhuma');
        record(`${label}: espera no host sem animação no mascote`, !wait.length, `${hasWait} mascote(s); ${wait.join(', ') || 'nenhuma'}`);
      } else {
        record(`${label}: Início com o mascote animado`, hero.some((n) => n.startsWith('motion-')), hero.join(', ') || 'nenhuma');
        if (hasWait) record(`${label}: espera no host com o mascote animado`, wait.some((n) => n.startsWith('motion-')), wait.join(', ') || 'nenhuma');
      }
    } finally {
      await context.close();
    }
  }
}

async function polimento(browser, base) {
  for (const step of [polimentoBase, polimentoCapturas, polimentoLembrado, polimentoCatalogoGrande, polimentoMascoteMovimento, polimentoPoses]) {
    try {
      await step(browser, base);
    } catch (err) {
      record(`polimento ${step.name}: execução`, false, err.message.split('\n')[0]);
    }
  }
}

suites.polimento = polimento;

// ---------- suíte `tema` (feature 007): specs/007-tema-claro-escuro/quickstart.md › Automático ----------

/** Viewports da suíte `tema` (320×640, 360×740 e a paisagem baixa 740×360); `--vp` substitui. */
export const TEMA_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 740, height: 360 },
];

/** Valores de `--bg` de cada tema (contracts/theme-tokens.md), como o navegador os calcula. */
export const THEME_BG_RGB = { light: 'rgb(244, 241, 234)', dark: 'rgb(20, 27, 45)' };

/**
 * Grava `juntaai.theme` antes de qualquer script da página (inclusive o `theme-boot.js`).
 * `pref` = `'auto' | 'light' | 'dark'`, ou `null` para apagar (primeira abertura).
 */
export async function withTheme(context, pref) {
  await context.addInitScript((p) => {
    try {
      if (p === null) localStorage.removeItem('juntaai.theme');
      else localStorage.setItem('juntaai.theme', p);
    } catch {
      /* ignorado */
    }
  }, pref);
}

/** Modo do sistema (`prefers-color-scheme`) emulado na página. */
export async function withSystem(page, scheme) {
  await page.emulateMedia({ colorScheme: scheme });
}

/**
 * Roda NA PÁGINA (`locator.evaluate(contrastOf)`): contraste WCAG 2.x da cor do texto de `el` contra
 * o primeiro fundo opaco dos ancestrais (fundos translúcidos acima dele são compostos por cima; sem
 * fundo opaco, vale o fundo calculado de `<html>`, ou branco). Mínimo 4,5:1, ou 3:1 para texto
 * ≥ 24 px ou ≥ 18,66 px em negrito (≥ 700). Imagens de fundo (gradientes) não entram.
 * Resultado: `{ ratio, min, pass, fg, bg, size, weight }` (`ratio` null se a cor não for rgb/rgba).
 */
export function contrastOf(el) {
  const parse = (str) => {
    const m = String(str).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const lum = (c) => {
    const f = (v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const layers = [];
  let base = null;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const c = parse(getComputedStyle(n).backgroundColor);
    if (!c || c.a === 0) continue;
    if (c.a >= 1) {
      base = c;
      break;
    }
    layers.push(c);
  }
  if (!base) base = parse(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
  if (base.a < 1) base = over(base, { r: 255, g: 255, b: 255, a: 1 });
  let bg = base;
  for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
  const cs = getComputedStyle(el);
  const text = parse(cs.color);
  const size = parseFloat(cs.fontSize) || 16;
  const weight = Number(cs.fontWeight) || (cs.fontWeight === 'bold' ? 700 : 400);
  const min = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
  const hex = (c) => `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
  if (!text) return { ratio: null, min, pass: true, fg: cs.color, bg: hex(bg), size, weight };
  const fg = text.a < 1 ? over(text, bg) : text;
  const l1 = lum(fg);
  const l2 = lum(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return { ratio, min, pass: ratio >= min - 0.005, fg: hex(fg), bg: hex(bg), size, weight };
}

/**
 * Contraste de todo texto visível dentro de `scope` (elementos com nó de texto próprio não vazio).
 * Resultado: `{ pass, checked, detail }` com até 5 piores casos.
 */
export async function checkTextContrast(page, scope = 'body') {
  return page.evaluate(
    ({ scopeSel, src }) => {
      // eslint-disable-next-line no-new-func
      const contrastOfInPage = new Function(`return (${src});`)();
      const root = document.querySelector(scopeSel);
      if (!root) return { pass: false, checked: 0, detail: `${scopeSel} ausente` };
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const bad = [];
      let checked = 0;
      for (const el of root.querySelectorAll('*')) {
        const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!own) continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        if (el.closest('[aria-hidden="true"], svg')) continue;
        const c = contrastOfInPage(el);
        checked++;
        if (c.ratio !== null && !c.pass) {
          const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.classList.length ? `.${Array.from(el.classList).join('.')}` : ''}`;
          bad.push({ ratio: c.ratio, d: `${name} ${c.ratio.toFixed(2)}:1 < ${c.min} (${c.fg} sobre ${c.bg})` });
        }
      }
      bad.sort((a, b) => a.ratio - b.ratio);
      return { pass: bad.length === 0, checked, detail: `${checked} textos${bad.length ? `; ${bad.length} abaixo: ${bad.slice(0, 5).map((b) => b.d).join(' | ')}` : ''}` };
    },
    { scopeSel: scope, src: contrastOf.toString() }
  );
}

/** Caixas (`getBoundingClientRect`, 0,1 px) dos seletores, para comparar entre os temas. */
export async function boxesOf(page, selectors) {
  return page.evaluate((sels) => {
    const out = {};
    for (const s of sels) {
      const n = document.querySelector(s);
      if (!n) {
        out[s] = null;
        continue;
      }
      const r = n.getBoundingClientRect();
      const k = (v) => Math.round(v * 10) / 10;
      out[s] = { x: k(r.left), y: k(r.top), w: k(r.width), h: k(r.height) };
    }
    return out;
  }, selectors);
}

/** Compara duas leituras de `boxesOf` (diferença ≤ `tol` px em x, y, largura e altura). */
export function sameBoxes(a, b, tol = 0.5) {
  const diffs = [];
  for (const s of Object.keys(a)) {
    const x = a[s];
    const y = b[s];
    if (!x || !y) {
      if (x !== y) diffs.push(`${s}: ${x ? 'só no 1º' : 'só no 2º'}`);
      continue;
    }
    for (const k of ['x', 'y', 'w', 'h']) if (Math.abs(x[k] - y[k]) > tol) diffs.push(`${s}.${k} ${x[k]}≠${y[k]}`);
  }
  return { pass: diffs.length === 0, detail: diffs.slice(0, 6).join(', ') };
}

/** Captura `007-<tela>-<tema>-<vp>.png`. */
const themeShot = (page, tela, tema, vp) => shot(page, `007-${tela}-${tema}-${vpName(vp)}`);

/** Tema aplicado na página: `data-theme`, `data-theme-pref` e fundo calculado do `body`. */
const themeState = (page) =>
  page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    pref: document.documentElement.getAttribute('data-theme-pref'),
    bg: getComputedStyle(document.body).backgroundColor,
  }));

function recordTheme(label, st, theme) {
  record(`${label}: data-theme="${theme}"`, st.theme === theme, `data-theme=${st.theme} pref=${st.pref}`);
  record(`${label}: fundo --bg do tema`, st.bg === THEME_BG_RGB[theme], `${st.bg} (esperado ${THEME_BG_RGB[theme]})`);
}

/** Telas base da suíte: abre cada uma já com a preferência gravada. */
const TEMA_TELAS = {
  async inicio(page, base) {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 }).catch(() => {});
  },
  async host(page, base) {
    await page.goto(`${base}${PAGES.host}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.game-card, .host-game', { timeout: 8000 }).catch(() => {});
    await endAnyGame(page);
  },
  async jogador(page, base) {
    await page.goto(`${base}${PAGES.player}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Entrar na sala/ }).first().waitFor({ timeout: 5000 }).catch(() => {});
  },
};

/** Esqueleto (T001): cada tela base, nos dois temas gravados e pelo Automático, nas 3 viewports. */
async function temaBase(browser, base, vp) {
  const v = vpName(vp);
  for (const [tela, open] of Object.entries(TEMA_TELAS)) {
    for (const theme of ['light', 'dark']) {
      const label = `tema ${tela} ${theme} ${v}`;
      const { context, page } = await newPage(browser, base, label, vp, { name: tela === 'host' ? 'Hostina' : 'Ana' });
      try {
        await withTheme(context, theme);
        await open(page, base);
        recordTheme(label, await themeState(page), theme);
        await commonChecks(page, label, vp);
        await themeShot(page, tela, theme, vp);
      } finally {
        await context.close();
      }
    }
  }
  // Automático: sem preferência gravada, segue o sistema emulado.
  for (const scheme of ['light', 'dark']) {
    const label = `tema inicio auto(${scheme}) ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await withTheme(context, null);
      await withSystem(page, scheme);
      await TEMA_TELAS.inicio(page, base);
      const st = await themeState(page);
      recordTheme(label, st, scheme);
      record(`${label}: data-theme-pref="auto"`, st.pref === 'auto', `pref=${st.pref}`);
    } finally {
      await context.close();
    }
  }
}

// ---------- US1 (T009): escolher claro/escuro/automático (quickstart.md › 1º quadro e Troca ao vivo) ----------

/** Guarda `data-theme` e o fundo calculado no primeiro `requestAnimationFrame` (antes da 1ª pintura). */
function captureFirstFrame() {
  requestAnimationFrame(() => {
    const de = document.documentElement;
    const bgOf = (n) => (n ? getComputedStyle(n).backgroundColor : null);
    const transparent = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
    const htmlBg = bgOf(de);
    window.__firstFrame = { theme: de.getAttribute('data-theme'), bg: transparent(htmlBg) ? bgOf(document.body) : htmlBg };
  });
}

/** Fundo efetivo agora (o de `<html>`, ou o do `body`, que o navegador propaga para a tela). */
const effectiveBg = (page) =>
  page.evaluate(() => {
    const c = getComputedStyle(document.documentElement).backgroundColor;
    return c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c) ? c : getComputedStyle(document.body).backgroundColor;
  });

/** Espera `data-theme` = `theme` por até `ms`; devolve o tempo gasto (ou null se não chegou). */
async function waitTheme(page, theme, ms = 1000) {
  const t0 = Date.now();
  const ok = await page
    .waitForFunction((t) => document.documentElement.getAttribute('data-theme') === t, theme, { timeout: ms })
    .then(
      () => true,
      () => false
    );
  return ok ? Date.now() - t0 : null;
}

/** Elemento visível com alvo ≥ `min` px nas duas dimensões. */
async function targetSize(page, sel, min = 44) {
  const loc = page.locator(sel);
  if (!(await loc.count())) return { pass: false, detail: 'ausente' };
  const r = await loc.first().boundingBox();
  if (!r) return { pass: false, detail: 'invisível' };
  return { pass: r.width >= min - 0.5 && r.height >= min - 0.5, detail: `${Math.round(r.width)}×${Math.round(r.height)}` };
}

/** Jogador entra na sala (lobby) com `name`; devolve se a barra apareceu. */
async function playerJoin(page, base, name) {
  await page.goto(`${base}${PAGES.player}`, { waitUntil: 'domcontentloaded' });
  const nameIn = page.locator('form input').first();
  await nameIn.waitFor({ timeout: 5000 });
  await nameIn.fill(name);
  await page.getByRole('button', { name: /Entrar na sala/ }).click();
  return page
    .waitForSelector('#topbar:not([hidden])', { timeout: 5000 })
    .then(
      () => true,
      () => false
    );
}

/** 1º quadro (SC-001): preferência gravada × sistema, em central, host e jogador. */
async function temaPrimeiroQuadro(browser, base, vp) {
  const v = vpName(vp);
  const casos = [
    { pref: 'dark', sys: 'light', want: 'dark' },
    { pref: 'light', sys: 'dark', want: 'light' },
    { pref: null, sys: 'dark', want: 'dark' },
    { pref: null, sys: 'light', want: 'light' },
  ];
  for (const [tela, open] of Object.entries(TEMA_TELAS)) {
    for (const c of casos) {
      const label = `tema 1º quadro ${tela} ${c.pref || 'sem preferência'}/sistema ${c.sys} ${v}`;
      const { context, page } = await newPage(browser, base, label, vp, { name: tela === 'host' ? 'Hostina' : 'Ana' });
      try {
        await withTheme(context, c.pref);
        await context.addInitScript(captureFirstFrame);
        await withSystem(page, c.sys);
        await open(page, base);
        await page.waitForFunction(() => window.__firstFrame, null, { timeout: 3000 }).catch(() => {});
        const first = await page.evaluate(() => window.__firstFrame || null);
        const final = await themeState(page);
        const bg = await effectiveBg(page);
        record(
          `${label}: 1º quadro já em ${c.want} (SC-001)`,
          first && first.theme === c.want && first.bg === THEME_BG_RGB[c.want] && final.theme === c.want && bg === THEME_BG_RGB[c.want],
          first ? `1º quadro ${first.theme} ${first.bg}; final ${final.theme} ${bg}` : 'sem leitura do 1º quadro'
        );
      } finally {
        await context.close();
      }
    }
  }
}

/** Botão Aparência no Início, no host e no jogador: lugar, nome acessível e alvo. */
async function temaBotao(browser, base, vp) {
  const v = vpName(vp);
  // Início
  {
    const label = `tema aparência início ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await TEMA_TELAS.inicio(page, base);
      const named = page.getByRole('button', { name: 'Aparência', exact: true });
      record(`${label}: um botão "Aparência"`, (await named.count()) === 1, `${await named.count()}`);
      let r = await checkVisibleWithoutScroll(page, '.central-hero #appearance');
      record(`${label}: #appearance visível no .central-hero`, r.pass, r.detail);
      r = await targetSize(page, '#appearance', isLS(vp) ? 44 : 48);
      record(`${label}: alvo ≥ ${isLS(vp) ? 44 : 48} px`, r.pass, r.detail);
      const row = await page.evaluate(() => {
        const b = document.querySelector('.net-badge').getBoundingClientRect();
        const a = document.querySelector('#appearance').getBoundingClientRect();
        const midA = a.top + a.height / 2;
        return { pass: midA >= b.top && midA <= b.bottom && a.left >= b.right - 0.5, detail: `selo ${Math.round(b.left)}–${Math.round(b.right)} y${Math.round(b.top)}; botão x${Math.round(a.left)} y${Math.round(a.top)}` };
      });
      record(`${label}: na linha do selo, à direita`, row.pass, row.detail);
      const acts = await page.evaluate(() => {
        const box = document.querySelector('.home-actions');
        return { n: box ? box.querySelectorAll('button').length : -1, inside: Boolean(box && box.querySelector('#appearance')) };
      });
      record(`${label}: .home-actions com só 2 botões`, acts.n === 2 && !acts.inside, `${acts.n} botões${acts.inside ? ', Aparência dentro' : ''}`);
      await commonChecks(page, label, vp);
    } finally {
      await context.close();
    }
  }
  // Host
  {
    const label = `tema aparência host ${v}`;
    const { context, page } = await newPage(browser, base, label, vp, { name: 'Hostina' });
    try {
      await TEMA_TELAS.host(page, base);
      let r = await checkVisibleWithoutScroll(page, '.topbar #appearance');
      record(`${label}: #appearance visível na .topbar`, r.pass, r.detail);
      const order = await page.evaluate(() => {
        const a = document.querySelector('.topbar #appearance');
        const voice = document.getElementById('voice');
        return Boolean(a && voice && a.compareDocumentPosition(voice) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      record(`${label}: antes de #voice`, order);
      r = await targetSize(page, '.topbar #appearance', 44);
      record(`${label}: alvo ≥ 44 px`, r.pass, r.detail);
      await commonChecks(page, label, vp);
    } finally {
      await context.close();
    }
  }
  // Jogador (nome longo: encurta com reticências antes de empurrar os botões)
  {
    const label = `tema aparência jogador ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      const joined = await playerJoin(page, base, 'Maximiliano Albuquer');
      record(`${label}: entrou na sala`, joined);
      let r = await checkVisibleWithoutScroll(page, '.topbar #appearance');
      record(`${label}: #appearance visível na .topbar`, r.pass, r.detail);
      const order = await page.evaluate(() => {
        const a = document.querySelector('.topbar #appearance');
        const leave = document.getElementById('leave');
        return Boolean(a && leave && a.compareDocumentPosition(leave) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      record(`${label}: antes de #leave`, order);
      r = await targetSize(page, '.topbar #appearance', 44);
      record(`${label}: alvo ≥ 44 px`, r.pass, r.detail);
      const bar = await page.evaluate(() => {
        const t = document.querySelector('.topbar').getBoundingClientRect();
        const out = [...document.querySelectorAll('.topbar > button:not([hidden]), .topbar > #status')].filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width && (r.right > t.right + 0.5 || r.left < t.left - 0.5);
        });
        return { pass: !out.length, detail: out.map((b) => b.id).join(', ') };
      });
      record(`${label}: botões da barra dentro da tela`, bar.pass, bar.detail);
      await commonChecks(page, label, vp);
    } finally {
      await context.close();
    }
  }
}

/** Troca ao vivo (SC-002), radiogroup, Automático ao vivo, armazenamento que lança e `?theme=`. */
async function temaTroca(browser, base, vp) {
  const v = vpName(vp);
  // Início → Aparência → Escuro: 2 toques, sem recarregar, nome digitado mantido.
  {
    const label = `tema troca início ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await withTheme(context, null);
      await withSystem(page, 'light');
      await TEMA_TELAS.inicio(page, base);
      if (await page.locator('#edit-name').isVisible()) await page.locator('#edit-name').click();
      await page.locator('#my-name').fill('Joana Teste');
      await page.evaluate(() => (window.__semRecarregar = 1));
      await page.locator('#appearance').click(); // toque 1
      const dialog = page.locator('.modal[role="dialog"]', { has: page.locator('.theme-options') });
      await dialog.waitFor({ timeout: 2000 }).catch(() => {});
      record(`${label}: janela "Aparência" aberta`, (await dialog.count()) === 1 && (await dialog.getAttribute('aria-label')) === 'Aparência');
      const group = page.locator('div.theme-options[role="radiogroup"]');
      const radios = group.locator('[role="radio"]');
      record(`${label}: radiogroup com 3 opções`, (await group.count()) === 1 && (await radios.count()) === 3, `${await radios.count()}`);
      record(`${label}: Automático marcado`, (await group.locator('[aria-checked="true"]').getAttribute('data-pref').catch(() => null)) === 'auto');
      const heights = await radios.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      record(`${label}: opções com altura ≥ 48 px`, heights.every((x) => x >= 48), heights.join('/'));
      const t0 = Date.now();
      await group.locator('[data-pref="dark"]').click(); // toque 2
      const ms = await waitTheme(page, 'dark', 1000);
      record(`${label}: Escuro aplicado em ≤ 1 s (2 toques)`, ms !== null, ms !== null ? `${Date.now() - t0} ms` : 'não mudou');
      const after = await page.evaluate(() => ({
        marker: window.__semRecarregar === 1,
        name: document.getElementById('my-name').value,
        saved: localStorage.getItem('juntaai.theme'),
        checked: document.querySelector('.theme-option[aria-checked="true"]')?.dataset.pref,
        open: Boolean(document.querySelector('.theme-options')),
      }));
      record(`${label}: sem recarregar e nome mantido`, after.marker && after.name === 'Joana Teste', `marcador ${after.marker}, nome "${after.name}"`);
      record(`${label}: juntaai.theme = dark e janela aberta com Escuro marcado`, after.saved === 'dark' && after.checked === 'dark' && after.open, JSON.stringify(after));
      record(`${label}: fundo do escuro`, (await effectiveBg(page)) === THEME_BG_RGB.dark, await effectiveBg(page));
      // Setas ↑/↓ movem entre as opções.
      await group.locator('[data-pref="dark"]').focus();
      await page.keyboard.press('ArrowUp');
      const up = await page.evaluate(() => ({ checked: document.querySelector('.theme-option[aria-checked="true"]')?.dataset.pref, focus: document.activeElement?.dataset?.pref, theme: document.documentElement.dataset.theme }));
      record(`${label}: ↑ marca Claro`, up.checked === 'light' && up.focus === 'light' && up.theme === 'light', JSON.stringify(up));
      await page.keyboard.press('ArrowDown');
      const down = await page.evaluate(() => document.querySelector('.theme-option[aria-checked="true"]')?.dataset.pref);
      record(`${label}: ↓ volta para Escuro`, down === 'dark', down);
      await sleep(300); // fim das transições de botão já existentes antes da captura
      await themeShot(page, 'aparencia', 'dark', vp);
      // Automático ao vivo: segue o sistema; em Claro/Escuro manual, não.
      await group.locator('[data-pref="auto"]').click();
      record(`${label}: Automático com sistema claro = claro`, (await waitTheme(page, 'light', 1000)) !== null);
      await withSystem(page, 'dark');
      let t = await waitTheme(page, 'dark', 1000);
      record(`${label}: Automático acompanha o sistema escuro em ≤ 1 s`, t !== null, t !== null ? `${t} ms` : 'não mudou');
      const note = await group.locator('[data-pref="auto"] .theme-option-note').textContent();
      record(`${label}: "agora: escuro" no Automático`, /agora: escuro/.test(note || ''), note);
      await withSystem(page, 'light');
      t = await waitTheme(page, 'light', 1000);
      record(`${label}: Automático volta ao claro em ≤ 1 s`, t !== null, t !== null ? `${t} ms` : 'não mudou');
      await group.locator('[data-pref="light"]').click();
      await withSystem(page, 'dark');
      await sleep(600);
      const manual = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, note: document.querySelector('.theme-option[data-pref="auto"] .theme-option-note')?.textContent }));
      record(`${label}: Claro manual não muda com o sistema`, manual.theme === 'light' && /agora: escuro/.test(manual.note || ''), JSON.stringify(manual));
      await sleep(300); // fim das transições de botão já existentes antes da captura
      await themeShot(page, 'aparencia', 'light', vp);
      await page.keyboard.press('Escape');
      await sleep(100);
      // O fantasma da saída (008, .motion-layer) não conta como janela aberta.
      record(`${label}: Esc fecha a janela`, !(await page.evaluate(() => [...document.querySelectorAll('.theme-options')].filter((n) => !n.closest('.motion-layer')).length)));
    } finally {
      await context.close();
    }
  }

  // Jogador: trocar o tema não abre outra conexão SSE.
  {
    const label = `tema troca jogador ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await context.addInitScript(() => {
        const ES = window.EventSource;
        if (!ES) return;
        window.__esCount = 0;
        window.EventSource = class extends ES {
          constructor(...a) {
            super(...a);
            window.__esCount++;
          }
        };
      });
      await playerJoin(page, base, 'Bia');
      await sleep(800);
      const before = await page.evaluate(() => window.__esCount);
      await page.evaluate(() => (window.__semRecarregar = 1));
      await page.locator('.topbar #appearance').click();
      const target = (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark' ? 'light' : 'dark';
      await page.locator(`.theme-option[data-pref="${target}"]`).click();
      const ms = await waitTheme(page, target, 1000);
      record(`${label}: tema trocado em ≤ 1 s`, ms !== null, ms !== null ? `${ms} ms` : 'não mudou');
      await sleep(1200);
      const after = await page.evaluate(() => ({ es: window.__esCount, marker: window.__semRecarregar === 1, lobby: !document.getElementById('topbar').hidden }));
      record(`${label}: mesma conexão SSE e sem recarregar`, after.es === before && after.marker && after.lobby, `EventSource ${before} → ${after.es}`);
    } finally {
      await context.close();
    }
  }

  // Armazenamento que lança: nenhuma falha na página, e o tema troca só na memória.
  {
    const label = `tema armazenamento bloqueado ${v}`;
    const errorsBefore = pageErrors.length;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await context.addInitScript(() => {
        for (const fn of ['getItem', 'setItem']) {
          const orig = Storage.prototype[fn];
          Storage.prototype[fn] = function (key, ...rest) {
            if (key === 'juntaai.theme') throw new Error('armazenamento bloqueado');
            return orig.call(this, key, ...rest);
          };
        }
      });
      await withSystem(page, 'light');
      await TEMA_TELAS.inicio(page, base);
      const st = await themeState(page);
      record(`${label}: abre no Automático (claro)`, st.theme === 'light' && st.pref === 'auto', JSON.stringify(st));
      await page.locator('#appearance').click();
      await page.locator('.theme-option[data-pref="dark"]').click();
      const ms = await waitTheme(page, 'dark', 1000);
      record(`${label}: Escuro aplicado mesmo sem gravar`, ms !== null);
      const errs = pageErrors.slice(errorsBefore).filter((e) => e.startsWith(`[${label}]`));
      record(`${label}: sem erro na página`, errs.length === 0, errs.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }

  // Sala de outro aparelho: `/?app=1&name=…&theme=dark` aplica, grava e limpa a URL.
  {
    const label = `tema url ?theme=dark ${v}`;
    const { context, page } = await newPage(browser, base, label, vp);
    try {
      await withTheme(context, null);
      await withSystem(page, 'light');
      await page.goto(`${base}${PAGES.player}?app=1&name=Rui&theme=dark`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('form input', { timeout: 5000 }).catch(() => {});
      const st = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        saved: localStorage.getItem('juntaai.theme'),
        search: location.search,
      }));
      record(`${label}: escuro aplicado e gravado`, st.theme === 'dark' && st.saved === 'dark', JSON.stringify(st));
      record(`${label}: URL sem theme, app e name`, st.search === '', st.search || '(vazia)');
      // Volta ao Automático no app: `?theme=auto` vence o Escuro guardado nesta origem.
      await page.goto(`${base}${PAGES.player}?app=1&name=Rui&theme=auto`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('form input', { timeout: 5000 }).catch(() => {});
      const st2 = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        pref: document.documentElement.dataset.themePref,
        saved: localStorage.getItem('juntaai.theme'),
        search: location.search,
      }));
      record(
        `${label}: ?theme=auto volta a seguir o aparelho (claro) e grava auto`,
        st2.theme === 'light' && st2.pref === 'auto' && st2.saved === 'auto' && st2.search === '',
        JSON.stringify(st2),
      );
    } finally {
      await context.close();
    }
  }
}

// ---------- US2 (T019): as três cores da marca nos dois temas (quickstart.md › Três cores e Contraste) ----------

/** Cores da marca (contracts/theme-tokens.md › Constantes de marca), como o navegador as calcula. */
export const BRAND_RGB = { navy: 'rgb(20, 27, 45)', orange: 'rgb(255, 106, 61)', sun: 'rgb(255, 194, 74)' };

/**
 * Roda NA PÁGINA: para cada cor da marca, o primeiro elemento visível sem rolar cuja cor calculada
 * (fundo, imagem de fundo, borda com largura ou texto próprio, também em `::before`/`::after` com
 * conteúdo) é exatamente ela, opaca. O conteúdo das `img` (logotipo, mascote, artes) não conta.
 */
function brandColorsInView(want) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const norm = (c) => {
    const m = String(c).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length > 3 && p[3] < 1) return null;
    return `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
  };
  const colorsOf = (cs, ownText) => {
    const out = [cs.backgroundColor];
    for (const s of String(cs.backgroundImage).match(/rgba?\([^)]+\)/g) || []) out.push(s);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') out.push(cs[`border${side}Color`]);
    }
    if (ownText) out.push(cs.color);
    return out.map(norm).filter(Boolean);
  };
  const found = {};
  const visible = (n) => {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    if (n.closest('[hidden]')) return false;
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  };
  const note = (colors, where) => {
    for (const [k, rgb] of Object.entries(want)) if (!found[k] && colors.includes(rgb)) found[k] = where;
  };
  for (const n of [document.body, ...document.body.querySelectorAll('*')]) {
    if (n.tagName === 'IMG' || n.closest('svg')) continue;
    if (!visible(n)) continue;
    const own = Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim());
    const name = `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${n.classList.length ? `.${Array.from(n.classList).join('.')}` : ''}`;
    note(colorsOf(getComputedStyle(n), own), name);
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(n, pseudo);
      if (!ps.content || ps.content === 'none' || ps.display === 'none') continue;
      note(colorsOf(ps, false), `${name}${pseudo}`);
    }
  }
  return found;
}

/** Roda NA PÁGINA: faixa da marca (`::after`) do primeiro cabeçalho visível da tela. */
function brandStripe(sels) {
  for (const sel of sels) {
    const el = Array.from(document.querySelectorAll(sel)).find((n) => n.getBoundingClientRect().width > 0 && !n.closest('[hidden]'));
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const a = getComputedStyle(el, '::after');
    const k = (v) => Math.round(v * 10) / 10;
    return {
      sel,
      on: Boolean(a.content && a.content !== 'none' && a.display !== 'none'),
      height: parseFloat(a.height) || 0,
      image: a.backgroundImage,
      box: { x: k(r.left), y: k(r.top), w: k(r.width), h: k(r.height), top: a.top, bottom: a.bottom, left: a.left, right: a.right, ah: a.height },
    };
  }
  return null;
}

/** Roda NA PÁGINA: mascotes visíveis do seletor e quantos estão dentro de `.mascot-halo` (com halo pintado). */
function mascotHalos(sel) {
  const list = Array.from(document.querySelectorAll(sel)).filter((m) => m.getBoundingClientRect().width > 0);
  const ok = list.filter((m) => {
    const halo = m.closest('.mascot-halo');
    if (!halo) return false;
    const b = getComputedStyle(halo, '::before');
    return b.content !== 'none' && b.backgroundColor !== 'rgba(0, 0, 0, 0)';
  });
  return { n: list.length, ok: ok.length };
}

/** Telas da SC-003: Início, Criar sala, Entrar, lobby do host e lobby do jogador. */
const CORES_TELAS = {
  async inicio(page, base) {
    await TEMA_TELAS.inicio(page, base);
    return { head: ['.central-hero'], mascots: '.central-hero .mascot' };
  },
  async criar(page, base) {
    await TEMA_TELAS.inicio(page, base);
    await page.click('#create-room');
    await waitView(page, 'criar');
    await page.waitForSelector('.app-game', { timeout: 3000 }).catch(() => {});
    return { head: ['.screen-criar .screen-head', '.screen-head'] };
  },
  async entrar(page, base) {
    await openJoin(page, base); // app simulado sem salas: radar "procurando"
    await page.waitForSelector('.radar .mascot', { timeout: 3000 }).catch(() => {});
    return { head: ['.screen-entrar .screen-head', '.screen-head'], mascots: '.radar .mascot' };
  },
  async host(page, base) {
    await TEMA_TELAS.host(page, base);
    // Sem jogadores (sobras de outros passos), o painel mostra a espera com o mascote.
    for (let i = 0; i < 20 && (await page.locator('.kick-btn').count()); i++) {
      await page.locator('.kick-btn').first().click();
      await page.locator('.confirm-actions button.danger').last().click();
      await sleep(250);
    }
    await page.waitForSelector('.wait-card .mascot', { timeout: 3000 }).catch(() => {});
    // Avisos de "saiu da sala" das sobras não entram na conta das barras fixas.
    await page.evaluate(() => {
      document.querySelectorAll('.toast').forEach((t) => t.remove());
      window.scrollTo(0, 0);
    });
    return { head: ['.topbar'], mascots: '.wait-card .mascot' };
  },
  async jogador(page, base) {
    await playerJoin(page, base, 'Cora');
    await page.waitForSelector('.wait-card .mascot', { timeout: 3000 }).catch(() => {});
    return { head: ['.topbar'], mascots: '.wait-card .mascot' };
  },
};

/** Três cores sem rolar, faixa da marca, selo, halo do mascote, contraste e blocos de Criar. */
async function temaCores(browser, base, vp) {
  const v = vpName(vp);
  for (const [tela, open] of Object.entries(CORES_TELAS)) {
    const stripes = {};
    for (const theme of ['light', 'dark']) {
      const label = `tema cores ${tela} ${theme} ${v}`;
      const { context, page } = await newPage(browser, base, label, vp, { app: tela === 'entrar', rooms: [], name: tela === 'host' ? 'Hostina' : 'Ana' });
      try {
        await withTheme(context, theme);
        const spec = await open(page, base);
        await sleep(150);
        // 008: a etapa entra deslizando (≤ 300 ms); a caixa do cabeçalho é medida já parada.
        await page
          .waitForFunction(() => !document.getAnimations().some((x) => String(x.id).startsWith('motion:') && x.playState === 'running'), null, { timeout: 2000 })
          .catch(() => {});
        const found = await page.evaluate(brandColorsInView, BRAND_RGB);
        for (const k of Object.keys(BRAND_RGB)) record(`${label}: ${k} visível sem rolar (SC-003)`, Boolean(found[k]), found[k] || 'nenhum elemento');
        const s = await page.evaluate(brandStripe, spec.head);
        stripes[theme] = s;
        const stripeOk = s && s.on && Math.abs(s.height - 4) < 0.5 && s.image.includes(BRAND_RGB.orange) && s.image.includes(BRAND_RGB.sun);
        record(`${label}: faixa da marca de 4 px em ${s ? s.sel : spec.head[0]} (FR-010)`, Boolean(stripeOk), s ? `${s.on ? 'com' : 'sem'} ::after, ${s.height}px, ${s.image.slice(0, 80)}` : 'cabeçalho ausente');
        if (spec.mascots) {
          const m = await page.evaluate(mascotHalos, spec.mascots);
          record(`${label}: mascote dentro de .mascot-halo`, m.n > 0 && m.ok === m.n, `${m.ok}/${m.n}`);
        }
        if (tela === 'inicio') {
          const badge = await page.locator('.net-badge').evaluate((n) => ({ bg: getComputedStyle(n).backgroundColor, color: getComputedStyle(n).color }));
          record(`${label}: .net-badge com fundo --highlight e texto --highlight-ink`, badge.bg === BRAND_RGB.sun && badge.color === BRAND_RGB.navy, JSON.stringify(badge));
        }
        if (tela === 'criar') await criarChecks(page, label, theme);
        const c = await checkTextContrast(page, 'body');
        record(`${label}: contraste de todo texto visível (SC-004)`, c.pass, c.detail);
        await commonChecks(page, label, vp);
        await themeShot(page, `cores-${tela}`, theme, vp);
      } finally {
        await context.close();
      }
    }
    const a = stripes.light;
    const b = stripes.dark;
    record(
      `tema cores ${tela} ${v}: faixa e cabeçalho com a mesma caixa nos dois temas`,
      Boolean(a && b && JSON.stringify(a.box) === JSON.stringify(b.box)),
      a && b ? `${JSON.stringify(a.box)} / ${JSON.stringify(b.box)}` : 'sem leitura'
    );
  }

  // Botão principal inativo (Início sem nome): --disabled-* com contraste ≥ 4,5:1 nos dois temas.
  for (const theme of ['light', 'dark']) {
    const label = `tema cores inativo ${theme} ${v}`;
    const { context, page } = await newPage(browser, base, label, vp, { name: '' });
    try {
      await withTheme(context, theme);
      await TEMA_TELAS.inicio(page, base);
      const loc = page.locator('#create-room');
      const st = await loc.evaluate((n) => ({
        disabled: n.disabled,
        bg: getComputedStyle(n).backgroundColor,
        color: getComputedStyle(n).color,
        want: { bg: getComputedStyle(document.documentElement).getPropertyValue('--disabled-bg').trim(), ink: getComputedStyle(document.documentElement).getPropertyValue('--disabled-ink').trim() },
      }));
      const hex = (rgb) => `#${(String(rgb).match(/\d+/g) || []).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
      record(`${label}: #create-room inativo com --disabled-bg/--disabled-ink`, st.disabled && hex(st.bg) === st.want.bg.toLowerCase() && hex(st.color) === st.want.ink.toLowerCase(), JSON.stringify(st));
      const c = await buttonContrast(loc);
      record(`${label}: contraste do inativo ≥ 4,5:1`, c.ratio >= 4.5, c.detail);
    } finally {
      await context.close();
    }
  }
}

/** Criar sala: bloco creme com borda visível no claro, selecionado com 3 pistas e botão principal. */
async function criarChecks(page, label, theme) {
  const r = await page.evaluate((th) => {
    const lum = (c) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const rgb = (s) => (String(s).match(/[\d.]+/g) || []).map(Number);
    const ratio = (a, b) => {
      const [l1, l2] = [lum(a), lum(b)];
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bg = rgb(getComputedStyle(document.body).backgroundColor);
    const opaque = (c) => c.length && (c.length < 4 || c[3] >= 1);
    // Borda visível do bloco: a cor da borda ou de um anel em box-shadow (não inset), a melhor.
    const edge = (n) => {
      const cs = getComputedStyle(n);
      const cands = [];
      if (parseFloat(cs.borderTopWidth) > 0) cands.push(cs.borderTopColor);
      for (const part of String(cs.boxShadow).split(/,(?![^(]*\))/)) {
        if (/inset/.test(part)) continue;
        const m = part.match(/rgba?\([^)]+\)/);
        const nums = part.replace(/rgba?\([^)]+\)/, '').trim().split(/\s+/).map(parseFloat);
        // anel: deslocamentos 0, desfoque 0 e expansão > 0
        if (m && nums.length >= 4 && nums[0] === 0 && nums[1] === 0 && nums[2] === 0 && nums[3] > 0) cands.push(m[0]);
      }
      let best = 0;
      let which = '';
      for (const c of cands) {
        const x = rgb(c);
        if (!opaque(x)) continue;
        const q = ratio(x, bg);
        if (q > best) {
          best = q;
          which = c;
        }
      }
      return { best, which };
    };
    const out = {};
    // Bloco creme: o catálogo real não tem jogo creme, então um bloco não selecionado vira creme.
    const plain = document.querySelector('button.app-game[data-color][aria-pressed="false"]');
    if (plain) {
      plain.dataset.color = 'cream';
      out.cream = edge(plain);
    }
    const sel = document.querySelector('button.app-game[aria-pressed="true"]');
    if (sel) {
      const cs = getComputedStyle(sel);
      const check = sel.querySelector('.app-game-check');
      const root = getComputedStyle(document.documentElement);
      out.sel = {
        border: cs.borderTopColor,
        want: root.getPropertyValue('--highlight-text').trim(),
        bgImage: cs.backgroundImage,
        check: check ? Number(getComputedStyle(check).opacity) : 0,
      };
    }
    const p = document.querySelector('#confirm-create');
    if (p) out.primary = { bg: getComputedStyle(p).backgroundColor, color: getComputedStyle(p).color, disabled: p.disabled };
    out.theme = th;
    return out;
  }, theme);
  if (theme === 'light') {
    record(`${label}: bloco creme com borda ≥ 3:1 contra --bg (FR-016)`, Boolean(r.cream && r.cream.best >= 3), r.cream ? `${r.cream.best.toFixed(2)}:1 (${r.cream.which})` : 'sem bloco');
  }
  const hex = (s) => `#${(String(s).match(/\d+/g) || []).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  record(
    `${label}: selecionado com aria-pressed, anel --highlight-text, selo e fundo --highlight-soft`,
    Boolean(r.sel && hex(r.sel.border) === r.sel.want.toLowerCase() && r.sel.check === 1 && /rgba\(255, 194, 74/.test(r.sel.bgImage)),
    JSON.stringify(r.sel || null)
  );
  record(
    `${label}: button.primary com --accent e texto --accent-ink`,
    Boolean(r.primary && !r.primary.disabled && r.primary.bg === BRAND_RGB.orange && r.primary.color === BRAND_RGB.navy),
    JSON.stringify(r.primary || null)
  );
}

// ---------- US3 (T022): contraste, mesmo layout e QR (quickstart.md › Contraste, Mesmo layout e QR) ----------

/** Troca o tema da página aberta sem recarregar (mesmo estado), pela API de `theme.js`. */
async function setThemeNow(page, theme) {
  await page.evaluate(async (t) => {
    const m = await import('/js/theme.js');
    m.setPreference(t);
  }, theme);
  await waitTheme(page, theme, 1000);
  await sleep(80);
}

/** Elementos principais cujas caixas não podem mudar com o tema (SC-006). */
const JOGOS_CAIXAS = [
  '.topbar',
  '#app',
  '.host-pane',
  '.host-game-head',
  '.invite-card',
  'img.qr',
  '.join-url',
  '.wait-card',
  '.ball-stage',
  '.board',
  '.ranking',
  '.winners',
  '.cards',
  '.card',
  '.bingo-btn',
  '.winner-banner',
  '.motion-celebrate-box',
  '.match-ui',
  '.match-status',
  '.match-table',
  '.velha-board',
  '.match-list',
  '.match-queue-list',
  '.match-scoreboard',
  '.offline-banner',
  '.notice-banner',
  '.toasts',
  '.qr-bottom',
  '.qr-waiting',
  '.central .screen-head',
  '#salas',
  '.radar',
  '.room-card',
  '#scan-qr',
  'details.other-ways',
];

/**
 * Mesmo estado nos dois temas: troca o tema na própria página e confere contraste de todo texto
 * visível (SC-004), estouro horizontal, caixas iguais (≤ 0,5 px, SC-006) e captura
 * `007-jogos-<tela>-<tema>-<vp>.png`. `extra(page, theme)` roda verificações próprias da tela.
 */
async function bothThemes(page, tela, vp, { scope = 'body', extra = null } = {}) {
  const v = vpName(vp);
  const boxes = {};
  // Um aviso de passagem (ex.: "Bia entrou") sumiria entre as duas medições: espera ele terminar.
  if (tela !== 'aviso-toast') await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 6000 }).catch(() => {});
  for (const theme of ['light', 'dark']) {
    const label = `tema jogos ${tela} ${theme} ${v}`;
    await setThemeNow(page, theme);
    const c = await checkTextContrast(page, scope);
    record(`${label}: contraste de todo texto visível (SC-004)`, c.pass && c.checked > 0, c.detail);
    const o = await checkNoHorizontalOverflow(page);
    record(`${label}: sem estouro horizontal (SC-006)`, o.pass, o.detail);
    boxes[theme] = await boxesOf(page, JOGOS_CAIXAS);
    if (extra) await extra(page, theme, label);
    await themeShot(page, `jogos-${tela}`, theme, vp);
  }
  const s = sameBoxes(boxes.light, boxes.dark, 0.5);
  const n = Object.values(boxes.light).filter(Boolean).length;
  record(`tema jogos ${tela} ${v}: mesmas caixas nos dois temas (≤ 0,5 px, SC-006)`, s.pass && n > 0, s.detail || `${n} elementos`);
}

/**
 * Roda NA PÁGINA: desenha `img.qr` num canvas com o fundo calculado do próprio elemento (a margem
 * clara) e decodifica com `/js/vendor/jsqr.mjs` (SC-007, parte automática).
 */
async function decodeQr(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('img.qr');
    if (!img) return { ok: false, detail: 'sem img.qr' };
    if (!img.complete) await new Promise((r) => img.addEventListener('load', r, { once: true }));
    const cs = getComputedStyle(img);
    const r = img.getBoundingClientRect();
    const pad = parseFloat(cs.paddingLeft) || 0;
    const w = Math.round(r.width);
    const hh = Math.round(r.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = hh;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = cs.backgroundColor;
    ctx.fillRect(0, 0, w, hh);
    ctx.drawImage(img, pad, pad, w - 2 * pad, hh - 2 * pad);
    const { default: jsQR } = await import('/js/vendor/jsqr.mjs');
    const data = ctx.getImageData(0, 0, w, hh);
    const code = jsQR(data.data, w, hh);
    const url = (document.querySelector('.join-url') || {}).textContent || '';
    return {
      ok: Boolean(code && code.data && code.data.replace(/\/$/, '') === url.trim()),
      bg: cs.backgroundColor,
      detail: code ? `"${code.data}" (endereço "${url.trim()}")` : 'não decodificou',
    };
  });
}

/** Roda NA PÁGINA: X e O com cores diferentes e ≥ 3:1 contra a casa (FR-014). */
function velhaPieces() {
  const lum = (c) => {
    const f = (v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const rgb = (s) => (String(s).match(/[\d.]+/g) || []).map(Number);
  const ratio = (a, b) => {
    const [l1, l2] = [lum(a), lum(b)];
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const out = { a: null, b: null, worst: Infinity, cells: 0 };
  for (const cell of document.querySelectorAll('.velha-cell.mark-a, .velha-cell.mark-b')) {
    if (!cell.getBoundingClientRect().width) continue;
    const cs = getComputedStyle(cell);
    const k = cell.classList.contains('mark-a') ? 'a' : 'b';
    out[k] = cs.color;
    const q = ratio(rgb(cs.color), rgb(cs.backgroundColor));
    out.worst = Math.min(out.worst, q);
    out.cells++;
  }
  return { ...out, worst: out.cells ? Math.round(out.worst * 100) / 100 : null };
}

/** Roda NA PÁGINA: sinal do marcado (anel em ::after) e anel da última bola no tabuleiro do host. */
function bingoSignals() {
  const root = getComputedStyle(document.documentElement);
  const marked = document.querySelector('.card .cell.marked:not(.free)');
  let mark = null;
  if (marked) {
    const cs = getComputedStyle(marked);
    const a = getComputedStyle(marked, '::after');
    mark = { bg: cs.backgroundColor, ring: a.content !== 'none' && a.display !== 'none' ? parseFloat(a.borderTopWidth) : 0, border: cs.borderTopColor };
  }
  const last = document.querySelector('.board-cell.last');
  let ring = null;
  if (last) {
    const cs = getComputedStyle(last);
    ring = { width: parseFloat(cs.outlineWidth), style: cs.outlineStyle, color: cs.outlineColor, want: root.getPropertyValue('--highlight-text').trim() };
  }
  return { mark, ring };
}

const hexOf = (s) => `#${(String(s).match(/\d+/g) || []).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;

/** Host: sala só com quem este passo põe (remove sobras de outros passos). */
async function hostCleanLobby(page) {
  await endAnyGame(page);
  for (let i = 0; i < 20 && (await page.locator('.kick-btn').count()); i++) {
    await page.locator('.kick-btn').first().click();
    await page.locator('.confirm-actions button.danger').last().click();
    await sleep(250);
  }
}

/** Host abre a janela do jogo e começa; `before(page)` mexe nas opções antes de confirmar. */
async function hostStartGame(page, game, before = null) {
  await page.locator('.game-card', { hasText: game }).first().click();
  await page.waitForSelector('.modal-overlay:not(.motion-ghost) .modal', { timeout: 3000 });
  if (before) await before(page);
  await page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]').click();
  await page.waitForSelector('.host-game', { timeout: 5000 });
  await sleep(500);
}

/** Lobby do host (convite com QR), Bingo completo e avisos. */
async function temaJogosBingo(browser, base, vp) {
  const v = vpName(vp);
  const opts = (name) => ({ name, reducedMotion: 'reduce' });
  const host = await newPage(browser, base, `tema jogos host ${v}`, vp, opts('Hostina'));
  const pl = await newPage(browser, base, `tema jogos jogador ${v}`, vp, opts('Bia'));
  try {
    const page = host.page;
    await TEMA_TELAS.host(page, base);
    await hostCleanLobby(page);
    record(`tema jogos jogador ${v}: entrou na sala`, await playerJoin(pl.page, base, 'Bia'));
    await sleep(400);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Lobby do host com o convite (cartão de papel) e QR decodificável nos dois temas.
    await bothThemes(page, 'host-lobby', vp, {
      extra: async (p, theme, label) => {
        const q = await decodeQr(p);
        record(`${label}: QR decodificado com jsQR (SC-007)`, q.ok, q.detail);
        record(`${label}: QR com fundo branco (--qr-bg)`, q.bg === 'rgb(255, 255, 255)', q.bg);
      },
    });
    await bothThemes(pl.page, 'jogador-lobby', vp);

    // Bingo com marcação automática: sorteia até a cartela fechar, BINGO! e vencedor.
    await hostStartGame(page, 'Bingo', async (p) => {
      const auto = p.locator('.modal label', { hasText: 'Marcar números automaticamente' }).locator('input');
      if (await auto.count()) await auto.check().catch(() => {});
    });
    const draw = page.getByRole('button', { name: /Sortear número/ });
    for (let i = 0; i < 6; i++) {
      await draw.click().catch(() => {});
      await sleep(120);
    }
    await pl.page.waitForSelector('.bingo-player .card .cell.marked:not(.free)', { timeout: 3000 }).catch(() => {});
    await page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(page, 'host-bingo', vp, {
      extra: async (p, theme, label) => {
        // FR-003: a Aparência continua alcançável na visão de jogo do host, em qualquer tamanho.
        const ap = await checkVisibleWithoutScroll(p, '.topbar #appearance');
        record(`${label}: #appearance visível na visão de jogo (FR-003)`, ap.pass, ap.detail);
        const ts = await targetSize(p, '.topbar #appearance', 44);
        record(`${label}: #appearance com alvo ≥ 44 px`, ts.pass, ts.detail);
        const s = await p.evaluate(bingoSignals);
        record(
          `${label}: .board-cell.last com anel --highlight-text`,
          Boolean(s.ring && s.ring.width >= 3 && s.ring.style !== 'none' && hexOf(s.ring.color) === s.ring.want.toLowerCase()),
          JSON.stringify(s.ring)
        );
      },
    });
    await pl.page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(pl.page, 'jogador-bingo', vp, {
      extra: async (p, theme, label) => {
        const s = await p.evaluate(bingoSignals);
        record(`${label}: marcado com sinal além da cor (anel ≥ 2 px, FR-013)`, Boolean(s.mark && s.mark.ring >= 2), JSON.stringify(s.mark));
      },
    });
    let ready = false;
    for (let i = 0; i < 75 && !ready; i++) {
      await draw.click().catch(() => {});
      await sleep(80);
      ready = (await pl.page.locator('.bingo-btn.ready').count()) > 0;
    }
    record(`tema jogos bingo ${v}: cartela fechada (BINGO! liberado)`, ready);
    if (ready) {
      await pl.page.locator('.bingo-btn').click();
      await pl.page.waitForSelector('.motion-celebrate', { timeout: 3000 }).catch(() => {});
      // A celebração (008) fecha sozinha em 3 s: uma cópia parada fica na tela para as medidas.
      await pl.page.evaluate(() => {
        const c = document.querySelector('.motion-celebrate');
        if (!c) return;
        const copy = c.cloneNode(true);
        c.remove();
        document.body.append(copy);
      });
      await sleep(200);
      if (await pl.page.locator('.motion-celebrate').count()) {
        await bothThemes(pl.page, 'jogador-bingo-celebracao', vp, {
          scope: '.motion-celebrate',
          extra: async (p, theme, label) => {
            const m = await p.evaluate(mascotHalos, '.motion-celebrate-stack .mascot');
            record(`${label}: mascote "comemorando" dentro de .mascot-halo (US2)`, m.n > 0 && m.ok === m.n, `${m.ok}/${m.n}`);
          },
        });
      }
      await pl.page.evaluate(() => document.querySelectorAll('.motion-celebrate').forEach((n) => n.remove()));
      await pl.page.evaluate(() => window.scrollTo(0, 0));
      await bothThemes(pl.page, 'jogador-bingo-vencedor', vp);
      await page.evaluate(() => document.querySelectorAll('.motion-celebrate').forEach((n) => n.remove()));
      await page.locator('.winners').scrollIntoViewIfNeeded().catch(() => {});
      await bothThemes(page, 'host-bingo-vencedor', vp);
    }

    // Avisos: sucesso e erro no host (toast) e conexão perdida no jogador.
    await page.evaluate(async () => {
      const m = await import('/js/ui.js');
      m.toast('Tudo certo por aqui', 'success', 8000);
      m.toast('Algo deu errado', 'error', 8000);
    });
    await sleep(250);
    await bothThemes(page, 'aviso-toast', vp, { scope: '.toasts' });
    await pl.page.evaluate(() => {
      const b = document.querySelector('.offline-banner');
      if (b) b.hidden = false;
      window.scrollTo(0, 0);
    });
    await bothThemes(pl.page, 'aviso-conexao-perdida', vp, { scope: '.offline-banner' });
    await pl.page.evaluate(() => {
      const b = document.querySelector('.offline-banner');
      if (b) b.hidden = true;
    });

    // Removido: o host remove o jogador (no navegador, volta à entrada com a mensagem).
    await endAnyGame(page);
    await hostCleanLobby(page);
    await pl.page.waitForFunction(() => /removido/i.test(document.body.textContent), null, { timeout: 4000 }).catch(() => {});
    record(`tema jogos aviso removido ${v}: mensagem na tela do jogador`, await pl.page.evaluate(() => /removido/i.test(document.body.textContent)));
    await pl.page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(pl.page, 'aviso-removido', vp);
  } finally {
    await host.context.close();
    await pl.context.close();
  }

  // Sala encerrada e removido, no Início do app (aviso fixo).
  for (const aviso of ['closed', 'kicked']) {
    const { context, page } = await newPage(browser, base, `tema jogos aviso ${aviso} ${v}`, vp, { reducedMotion: 'reduce' });
    try {
      await page.goto(`${base}${PAGES.central}?aviso=${aviso}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.notice-banner', { timeout: 4000 }).catch(() => {});
      record(`tema jogos aviso ${aviso} ${v}: aviso na tela`, (await page.locator('.notice-banner').count()) === 1);
      await bothThemes(page, `aviso-${aviso === 'closed' ? 'sala-encerrada' : 'removido-app'}`, vp);
    } finally {
      await context.close();
    }
  }

  // Leitor de QR simulado (sem câmera: espera/erro sobre o fundo preto do leitor).
  {
    const { context, page } = await newPage(browser, base, `tema jogos leitor-qr ${v}`, vp, { reducedMotion: 'reduce' });
    try {
      await TEMA_TELAS.inicio(page, base);
      await page.evaluate(async () => {
        const m = await import('/js/qr-scanner.js');
        m.openScanner({ accept: () => false });
      });
      await page.waitForSelector('.qr-scanner', { timeout: 3000 }).catch(() => {});
      await sleep(600);
      if (await page.locator('.qr-scanner').count()) await bothThemes(page, 'leitor-qr', vp, { scope: '.qr-scanner' });
      else record(`tema jogos leitor-qr ${v}: abriu`, false);
    } finally {
      await context.close();
    }
  }
}

/** Jogo da Velha: várias mesas, vez, espectador, vitória, revanche, placar, computador e fila. */
async function temaJogosVelha(browser, base, vp) {
  const v = vpName(vp);
  const names = ['Bia', 'Caio', 'Dani', 'Edu', 'Fábio'];
  const host = await newPage(browser, base, `tema velha host ${v}`, vp, { name: 'Hostina', reducedMotion: 'reduce' });
  const players = [];
  try {
    const page = host.page;
    await TEMA_TELAS.host(page, base);
    await hostCleanLobby(page);
    for (const n of names) {
      const p = await newPage(browser, base, `tema velha ${n} ${v}`, vp, { name: n, reducedMotion: 'reduce' });
      players.push({ name: n, ...p });
      await playerJoin(p.page, base, n);
    }
    await sleep(500);
    await hostStartGame(page, 'Jogo da Velha');
    await page.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(900);
    const boards = async (p) => p.page.locator('.match-ui .velha-board').count();
    const seated = [];
    const benched = [];
    // Quem ficou de fora vê o aviso (e pode assistir a uma mesa automaticamente).
    for (const p of players) ((await p.page.evaluate(() => /ficou de fora/i.test(document.body.textContent))) ? benched : seated).push(p);
    record(`tema velha ${v}: duas mesas e um de fora`, seated.length === 4 && benched.length === 1, `${seated.length} sentados, ${benched.length} de fora`);

    // Espectador: quem ficou de fora assiste a uma mesa.
    const spec = benched[0];
    if (spec) {
      await spec.page.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
      await spec.page.waitForSelector('.velha-board', { timeout: 3000 }).catch(() => {});
    }

    // Vez: quem joga primeiro em cada mesa (tabuleiro jogável).
    const turnPage = [];
    for (const p of seated) if (await p.page.locator('.velha-board.playable').count()) turnPage.push(p);
    if (turnPage[0]) {
      await turnPage[0].page.evaluate(() => window.scrollTo(0, 0));
      await bothThemes(turnPage[0].page, 'velha-vez', vp, {
        extra: async (p, theme, label) => {
          const r = await p.evaluate(() => {
            const t = document.querySelector('.match-turn');
            return t ? { text: t.textContent.trim(), icon: Boolean(t.querySelector('svg.ic')) } : null;
          });
          record(`${label}: "sua vez" com ícone além da cor (FR-013)`, Boolean(r && r.icon), JSON.stringify(r));
        },
      });
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(page, 'host-varias-mesas', vp);

    const pieces = async (p, theme, label) => {
      const r = await p.evaluate(velhaPieces);
      record(
        `${label}: X e O com cores diferentes e ≥ 3:1 contra a casa (FR-014)`,
        Boolean(r.a && r.b && r.a !== r.b && r.worst >= 3),
        JSON.stringify(r)
      );
    };
    // X faz a linha de cima nas duas mesas: X 0, O 3, X 1, O 4, X 2.
    for (const cell of [0, 3, 1, 4, 2]) {
      if (cell === 2 && spec) {
        // Espectador com X e O no tabuleiro, antes da jogada final (a rodada termina com ela).
        await spec.page.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
        await sleep(400);
        await spec.page.evaluate(() => window.scrollTo(0, 0));
        await bothThemes(spec.page, 'velha-espectador', vp, { extra: pieces });
      }
      const movers = [];
      for (const p of seated) if (await p.page.locator('.velha-board.playable').count()) movers.push(p);
      for (const p of movers) await p.page.locator(`.velha-board.playable .velha-cell[data-cell="${cell}"]`).click().catch(() => {});
      await sleep(500);
    }
    const winner = [];
    for (const p of seated) if ((await p.page.locator('.velha-cell.win').count()) === 3) winner.push(p);
    record(`tema velha ${v}: linha vencedora nas mesas`, winner.length >= 2, `${winner.length} páginas com 3 casas .win`);
    if (winner[0]) {
      await winner[0].page.evaluate(() => window.scrollTo(0, 0));
      await bothThemes(winner[0].page, 'velha-vitoria', vp, { extra: pieces });
      // Revanche: o vencedor pede; o adversário vê o convite.
      await winner[0].page.getByRole('button', { name: /^Revanche$/ }).first().click().catch(() => {});
      await sleep(500);
      let other = null;
      for (const p of seated) if (!other && p !== winner[0] && (await p.page.getByRole('button', { name: /Aceitar revanche/ }).count())) other = p;
      record(`tema velha ${v}: adversário vê o convite de revanche`, Boolean(other));
      if (other) {
        await other.page.evaluate(() => window.scrollTo(0, 0));
        await bothThemes(other.page, 'velha-revanche', vp, { extra: pieces });
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(page, 'host-placar', vp, {
      extra: async (p, theme, label) => record(`${label}: placar da sessão na tela`, (await p.locator('.match-scoreboard').count()) > 0),
    });

    // Contra o computador: quem ficou de fora joga uma partida.
    if (spec) {
      await spec.page.getByRole('button', { name: 'Jogar contra o computador' }).first().click().catch(() => {});
      const boardOk = await spec.page
        .waitForSelector('.velha-board.playable', { timeout: 4000 })
        .then(() => true)
        .catch(() => false);
      record(`tema velha ${v}: tabuleiro contra o computador jogável`, boardOk);
      // Primeira casa livre (o computador pode ter começado e ocupado o centro).
      const clickErr = boardOk
        ? await spec.page
            .locator('.velha-board.playable .velha-cell:not([disabled])')
            .first()
            .click({ timeout: 3000 })
            .then(() => '')
            .catch((e) => String(e.message).split(/\r?\n/)[0])
        : 'sem tabuleiro';
      record(`tema velha ${v}: jogada contra o computador`, !clickErr, clickErr);
      // Espera o computador responder (pensa 400–900 ms, mais a ida e volta), sem tempo fixo.
      await spec.page
        .waitForFunction(() => document.querySelector('.velha-cell.mark-a') && document.querySelector('.velha-cell.mark-b'), null, { timeout: 5000 })
        .catch(() => {});
      await spec.page.evaluate(() => window.scrollTo(0, 0));
      await bothThemes(spec.page, 'velha-computador', vp, { extra: pieces });
    }

    // Fila do "quem ganha fica": encerra a rodada (se ainda houver), troca o modo e começa.
    const endBtn = page.locator('.host-pane').getByRole('button', { name: 'Encerrar rodada' });
    if (await endBtn.isVisible().catch(() => false)) {
      await endBtn.click();
      await page.locator('.confirm-actions button').last().click().catch(() => {});
      await sleep(500);
    }
    await page.evaluate(() => {
      const sel = document.querySelector('.host-pane select[name="mode"]');
      if (sel) {
        sel.value = 'queue';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await sleep(500);
    await page.locator('.host-pane').getByRole('button', { name: /Começar rodada|Nova rodada/ }).first().click().catch(() => {});
    await page.waitForSelector('.match-queue-list', { timeout: 4000 }).catch(() => {});
    record(`tema velha ${v}: fila na tela do host`, (await page.locator('.match-queue-list li').count()) > 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await bothThemes(page, 'host-fila', vp);
    const queued = [];
    for (const p of players) if (!(await boards(p)) && (await p.page.locator('.match-queue-list').count())) queued.push(p);
    if (queued[0]) {
      await queued[0].page.evaluate(() => window.scrollTo(0, 0));
      await bothThemes(queued[0].page, 'jogador-fila', vp);
    }
    await endAnyGame(page);
    await hostCleanLobby(page);
  } finally {
    await host.context.close();
    for (const p of players) await p.context.close();
  }
}

// ---------- US4 (T030): color-scheme e theme-color acompanham o tema (FR-019) ----------

/** `--bg` de cada tema em hexadecimal (contracts/theme-tokens.md). */
const THEME_HEX = { light: '#f4f1ea', dark: '#141b2d' };

/** Roda NA PÁGINA: `color-scheme` calculado, `theme-color` e `--bg` calculado. */
function barsState() {
  const de = document.documentElement;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  const norm = (s) => {
    const t = String(s || '').trim().toLowerCase();
    const m = t.match(/^#([0-9a-f]{3})$/);
    return m ? `#${m[1].split('').map((c) => c + c).join('')}` : t;
  };
  return {
    theme: de.getAttribute('data-theme'),
    scheme: getComputedStyle(de).colorScheme,
    meta: metas.length ? norm(metas[0].getAttribute('content')) : null,
    metas: metas.length,
    bg: norm(getComputedStyle(de).getPropertyValue('--bg')),
  };
}

/** Central, host e jogador: nos dois temas gravados e depois de trocar pela Aparência. */
async function temaBarras(browser, base, vp) {
  const v = vpName(vp);
  const telas = {
    inicio: (page) => TEMA_TELAS.inicio(page, base),
    host: (page) => TEMA_TELAS.host(page, base),
    jogador: (page) => playerJoin(page, base, 'Gil'),
  };
  const check = (label, st, theme) =>
    record(
      `${label}: color-scheme ${theme} e theme-color = --bg (FR-019)`,
      st.theme === theme && st.scheme === theme && st.metas === 1 && st.meta === st.bg && st.bg === THEME_HEX[theme],
      JSON.stringify(st)
    );
  for (const [tela, open] of Object.entries(telas)) {
    for (const theme of ['light', 'dark']) {
      const label = `tema barras ${tela} ${theme} ${v}`;
      const { context, page } = await newPage(browser, base, label, vp, { name: tela === 'host' ? 'Hostina' : 'Gil' });
      try {
        await withTheme(context, theme);
        await open(page);
        check(label, await page.evaluate(barsState), theme);
        // Troca pela Aparência: os dois acompanham sem recarregar.
        const other = theme === 'light' ? 'dark' : 'light';
        await page.locator('#appearance').first().click();
        const group = page.locator('div.theme-options[role="radiogroup"]');
        await group.waitFor({ timeout: 2000 }).catch(() => {});
        await group.locator(`[data-pref="${other}"]`).click();
        await waitTheme(page, other, 1000);
        await page.keyboard.press('Escape');
        check(`${label} → ${other} pela Aparência`, await page.evaluate(barsState), other);
        // O jogador sai da sala (não fica de sobra para os passos seguintes).
        if (tela === 'jogador') {
          await page.locator('#leave').click().catch(() => {});
          await page.locator('.confirm-actions button').last().click({ timeout: 1500 }).catch(() => {});
          await sleep(300);
        }
      } finally {
        await context.close();
      }
    }
  }
}

// ---------- Polish (T039): Entrar nas três fases, nos dois temas ----------

/**
 * Entrar (app simulado): `searching` (radar), `empty` (sem salas, QR como ação principal) e `found`
 * (cartões das salas), cada fase nos dois temas pela mesma página (`bothThemes`: contraste, estouro,
 * caixas iguais e capturas `007-jogos-entrar-<fase>-<tema>-<vp>.png`).
 */
async function temaEntrar(browser, base, vp) {
  const v = vpName(vp);
  const phase = (page) => page.evaluate(() => (document.querySelector('#salas') || {}).dataset?.phase || '');
  {
    const label = `tema entrar sem salas ${v}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true, rooms: [] });
    try {
      const t0 = await openJoin(page, base);
      await sleep(500); // entrada suave do radar
      record(`${label}: fase "searching"`, (await phase(page)) === 'searching', await phase(page));
      await bothThemes(page, 'entrar-buscando', vp, { scope: '.central' });
      const reached = await page
        .waitForFunction(() => (document.querySelector('#salas') || {}).dataset?.phase === 'empty', null, { timeout: Math.max(0, EMPTY_DEADLINE_MS - (Date.now() - t0)), polling: 200 })
        .then(
          () => true,
          () => false
        );
      record(`${label}: fase "empty" em ≤ 12 s`, reached, await phase(page));
      await sleep(400); // entrada suave da fase
      await bothThemes(page, 'entrar-vazio', vp, { scope: '.central' });
    } finally {
      await context.close();
    }
  }
  {
    const label = `tema entrar com salas ${v}`;
    const { context, page } = await newPage(browser, base, label, vp, { app: true });
    try {
      await openJoin(page, base);
      await page.locator('.room-card').first().waitFor({ timeout: 6000 }).catch(() => {});
      await page.waitForFunction(() => (document.querySelector('#salas') || {}).dataset?.phase === 'found', null, { timeout: 3000 }).catch(() => {});
      await sleep(400); // entrada suave da lista
      record(`${label}: fase "found"`, (await phase(page)) === 'found', await phase(page));
      await bothThemes(page, 'entrar-salas', vp, { scope: '.central' });
    } finally {
      await context.close();
    }
  }
}

/** Passos que bastam numa viewport só (a primeira da lista): não dependem do tamanho da tela. */
const TEMA_UMA_VEZ = new Set([temaPrimeiroQuadro, temaBarras]);

async function tema(browser, base) {
  const list = arg('vp') ? viewports : TEMA_VIEWPORTS;
  // --passos temaJogosBingo,temaBarras: só esses passos (para depurar um trecho da suíte).
  const passos = arg('passos') ? new Set(String(arg('passos')).split(',').map((x) => x.trim())) : null;
  for (const vp of list) {
    for (const step of [temaBase, temaPrimeiroQuadro, temaBotao, temaTroca, temaCores, temaJogosBingo, temaJogosVelha, temaBarras, temaEntrar]) {
      if (TEMA_UMA_VEZ.has(step) && vp !== list[0]) continue;
      if (passos && !passos.has(step.name)) continue;
      try {
        await step(browser, base, vp);
      } catch (err) {
        record(`tema ${step.name} ${vpName(vp)}: execução`, false, err.message.split('\n')[0]);
      }
    }
  }
}

suites.tema = tema;

// ---------- suíte `movimento` (feature 008): specs/008-animacoes/quickstart.md › Automático ----------
//
// Esqueleto (T001): gravação dos eventos `juntaai:motion`, utilitários e abertura de host + 2
// jogadores. Linha de base medida na 3.3.0 (antes da 008): nenhum evento `juntaai:motion` existe e as
// telas não importam `/js/motion.js`, então os momentos do catálogo (T012, T017, T025) falham até as
// histórias os ligarem. O passo `movimentoBiblioteca` confere a fundação (T006–T011) na própria
// página: evento, limite, sentido, cancelamento, modo reduzido e sem rolagem horizontal.

/** Viewports da suíte `movimento` (retrato estreito e paisagem baixa, SC-007); `--vp` substitui. */
export const MOVIMENTO_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 568, height: 320 },
];

/** Script de início: guarda cada `juntaai:motion` em `window.__motion` (com o instante `t`). */
function installMotionRecorder() {
  window.__motion = [];
  document.addEventListener('juntaai:motion', (e) => {
    try {
      window.__motion.push({ ...(e.detail || {}), t: performance.now() });
    } catch {
      /* ignorado */
    }
  });
}

/** Página nova (como `newPage`) com o gravador de eventos instalado antes de qualquer script. */
export async function motionPage(browser, base, label, vp, opts = {}) {
  const out = await newPage(browser, base, label, vp, opts);
  await out.page.addInitScript(installMotionRecorder);
  if (opts.appReduce) {
    await out.page.addInitScript(() => {
      try {
        localStorage.setItem('juntaai.reduceMotion', '1');
      } catch {
        /* ignorado */
      }
    });
  }
  return out;
}

/** Eventos `juntaai:motion` gravados (todos ou só os do momento `moment`). */
export async function motionEvents(page, moment = null) {
  return page.evaluate((m) => (window.__motion || []).filter((e) => !m || e.moment === m), moment);
}

/** Esvazia o registro de eventos da página. */
export async function clearMotionEvents(page) {
  await page.evaluate(() => {
    if (Array.isArray(window.__motion)) window.__motion.length = 0;
  });
}

/**
 * Sem rolagem horizontal durante uma animação (SC-007): roda `trigger()` e amostra
 * `scrollWidth ≤ clientWidth` nas frações `fracs` de `durationMs` (padrão 0 %, 50 % e 100 %).
 * @returns {Promise<{ pass: boolean, detail: string, samples: object[] }>}
 */
export async function sampleScroll(page, trigger, durationMs, fracs = [0, 0.5, 1]) {
  await page.evaluate(() => {
    window.__scrollSamples = [];
  });
  await trigger();
  await page.evaluate(
    ({ durationMs, fracs }) => {
      const take = (frac) => {
        const el = document.documentElement;
        const sw = Math.max(el.scrollWidth, document.body ? document.body.scrollWidth : 0);
        window.__scrollSamples.push({ frac, sw, cw: el.clientWidth });
      };
      for (const f of fracs) {
        if (f === 0) take(0);
        else setTimeout(() => requestAnimationFrame(() => take(f)), Math.max(0, f * durationMs - 8));
      }
    },
    { durationMs, fracs }
  );
  await sleep(durationMs + 120);
  const samples = await page.evaluate(() => window.__scrollSamples || []);
  const bad = samples.filter((s) => s.sw > s.cw);
  return {
    pass: samples.length === fracs.length && !bad.length,
    detail: samples.map((s) => `${Math.round(s.frac * 100)}%: ${s.sw}/${s.cw}`).join(', '),
    samples,
  };
}

/** `delay + duration` de um evento dentro do teto (do momento, se houver; senão da categoria). */
export function withinLimit(ev) {
  const m = ev && ev.moment ? momentById(ev.moment) : null;
  const cap = m && Number.isFinite(m.maxMs) ? m.maxMs : LIMITS[ev && ev.category];
  if (!Number.isFinite(cap)) return true;
  return (Number(ev.delay) || 0) + (Number(ev.duration) || 0) <= cap;
}

/**
 * Sala com o host e 2 jogadores, cada um no próprio contexto (com o gravador de eventos). O host
 * começa sem jogo e sem sobras de outros passos. `opts` vai para `motionPage` (ex.: `reducedMotion`).
 * @returns {Promise<{ host, players, joined: boolean[], close(): Promise<void> }>}
 */
export async function openRoom(browser, base, vp, label, opts = {}, names = ['Ana', 'Bia']) {
  const host = await motionPage(browser, base, `${label} host`, vp, { ...opts, name: 'Hostina' });
  const players = [];
  const joined = [];
  const close = async () => {
    for (const x of [host, ...players]) await x.context.close().catch(() => {});
  };
  try {
    await TEMA_TELAS.host(host.page, base);
    await hostCleanLobby(host.page);
    for (const name of names) {
      const pl = await motionPage(browser, base, `${label} ${name}`, vp, { ...opts, name });
      players.push(pl);
      joined.push(await playerJoin(pl.page, base, name));
    }
  } catch (err) {
    await close();
    throw err;
  }
  return { host, players, joined, close };
}

const MOVIMENTO_TEST_PAGE = PAGES.central;

/** Fundação (T006–T011) na central: biblioteca importável, evento, limite, fantasma e reduzido. */
async function movimentoBiblioteca(browser, base, vp) {
  const v = vpName(vp);
  const { context, page } = await motionPage(browser, base, `movimento biblioteca ${v}`, vp);
  try {
    await page.goto(`${base}${MOVIMENTO_TEST_PAGE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.central', { timeout: 5000 });
    record(`movimento biblioteca ${v}: data-motion="full" antes dos módulos`, (await page.evaluate(() => document.documentElement.dataset.motion)) === 'full');
    record(`movimento biblioteca ${v}: gravador instalado`, await page.evaluate(() => Array.isArray(window.__motion)));

    // Entrada com sentido (central-avancar: 280 ms, de 24 px à direita) dentro do `.central` da
    // própria central (o `main` recorta o eixo x, FR-029): sem rolagem horizontal.
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'mov-probe';
      el.textContent = 'teste';
      document.querySelector('.central').prepend(el);
    });
    const scroll = await sampleScroll(
      page,
      () =>
        page.evaluate(async () => {
          const m = await import('/js/motion.js');
          m.entrar(document.getElementById('mov-probe'), { from: 'right', moment: 'central-avancar' });
        }),
      280
    );
    record(`movimento biblioteca ${v}: entrar sem rolagem horizontal (0/50/100 %)`, scroll.pass, scroll.detail);
    const ev = await motionEvents(page, 'central-avancar');
    record(
      `movimento biblioteca ${v}: evento juntaai:motion de entrar (280 ms, ui, dentro do teto)`,
      ev.length === 1 && ev[0].name === 'entrar' && ev[0].duration === 280 && ev[0].category === 'ui' && withinLimit(ev[0]),
      JSON.stringify(ev)
    );

    // Uma animação por elemento: a nova cancela a anterior; id motion:<nome>; data-moment só durante.
    const one = await page.evaluate(async () => {
      const m = await import('/js/motion.js');
      const el = document.getElementById('mov-probe');
      m.entrar(el, { from: 'below', moment: 'aviso' });
      m.destacar(el, { moment: 'status-conexao' });
      const mine = document.getAnimations().filter((a) => a.effect && a.effect.target === el);
      const out = { ids: mine.map((a) => a.id), moment: el.dataset.moment || null };
      m.cancelMotion(document);
      out.after = document.getAnimations().filter((a) => a.effect && a.effect.target === el && a.playState === 'running').length;
      out.momentAfter = el.dataset.moment || null;
      return out;
    });
    record(
      `movimento biblioteca ${v}: uma animação por elemento, id motion:<nome>, cancelMotion no estado final`,
      one.ids.length === 1 && one.ids[0] === 'motion:destacar' && one.moment === 'status-conexao' && one.after === 0 && one.momentAfter === null,
      JSON.stringify(one)
    );

    // Saída em fantasma na camada fixa (aria-hidden, inert), removido ao fim.
    const exit = await page.evaluate(async () => {
      const m = await import('/js/motion.js');
      const el = document.getElementById('mov-probe');
      const h = m.sair(el, { to: 'left' });
      const g = document.querySelector('.motion-layer .motion-ghost');
      const out = { removed: !el.isConnected, ghost: !!g, hidden: g ? g.closest('[aria-hidden="true"]') !== null && g.hasAttribute('inert') : false };
      await h.finished;
      out.gone = !document.querySelector('.motion-layer .motion-ghost');
      return out;
    });
    record(`movimento biblioteca ${v}: sair tira o elemento e anima um fantasma inerte`, exit.removed && exit.ghost && exit.hidden && exit.gone, JSON.stringify(exit));

    // Opção do app: reduzir na hora, sem recarregar; nada nasce.
    await clearMotionEvents(page);
    const red = await page.evaluate(async () => {
      const m = await import('/js/motion.js');
      const el = document.createElement('div');
      document.body.appendChild(el);
      m.setReduceMotion(true);
      const attr = document.documentElement.dataset.motion;
      const h = m.entrar(el, { from: 'pop' });
      const running = document.getAnimations().filter((a) => a.playState === 'running' && String(a.id).startsWith('motion:')).length;
      await h.finished;
      const stored = localStorage.getItem('juntaai.reduceMotion');
      m.setReduceMotion(false);
      el.remove();
      return { attr, running, stored, enabled: m.motionEnabled(), back: document.documentElement.dataset.motion };
    });
    const redEv = await motionEvents(page);
    record(
      `movimento biblioteca ${v}: setReduceMotion liga data-motion="reduce" e nenhuma animação nasce`,
      red.attr === 'reduce' && red.running === 0 && red.stored === '1' && !redEv.length && red.back === 'full' && red.enabled,
      JSON.stringify({ ...red, events: redEv.length })
    );
  } finally {
    await context.close().catch(() => {});
  }

  // Aparelho pedindo menos movimento e opção gravada: data-motion="reduce" antes do primeiro quadro.
  for (const [how, opts] of [
    ['aparelho', { reducedMotion: 'reduce' }],
    ['opção do app', { appReduce: true }],
  ]) {
    const x = await motionPage(browser, base, `movimento reduzido ${how} ${v}`, vp, opts);
    try {
      await x.page.goto(`${base}${MOVIMENTO_TEST_PAGE}`, { waitUntil: 'domcontentloaded' });
      const out = await x.page.evaluate(async () => {
        const attr = document.documentElement.dataset.motion;
        const m = await import('/js/motion.js');
        const el = document.createElement('div');
        document.body.appendChild(el);
        m.entrar(el, { from: 'right' });
        m.destacar(el);
        await new Promise((r) => setTimeout(r, 50));
        const running = document.getAnimations().filter((a) => a.playState === 'running' && String(a.id).startsWith('motion:')).length;
        return { attr, running, pref: m.reduceMotionPref() };
      });
      const evs = await motionEvents(x.page);
      record(`movimento reduzido (${how}) ${v}: data-motion="reduce", 0 eventos e 0 animações`, out.attr === 'reduce' && out.running === 0 && !evs.length, JSON.stringify({ ...out, events: evs.length }));
    } finally {
      await x.context.close().catch(() => {});
    }
  }
}

/** Host + 2 jogadores em contextos separados (base dos passos do catálogo). */
async function movimentoSala(browser, base, vp) {
  const v = vpName(vp);
  const room = await openRoom(browser, base, vp, `movimento sala ${v}`);
  try {
    record(`movimento sala ${v}: 2 jogadores entraram`, room.joined.length === 2 && room.joined.every(Boolean), JSON.stringify(room.joined));
    for (const [who, page] of [['host', room.host.page], ...room.players.map((p, i) => [`jogador ${i + 1}`, p.page])]) {
      const ok = await page.evaluate(() => Array.isArray(window.__motion) && document.documentElement.dataset.motion === 'full');
      record(`movimento sala ${v}: ${who} com gravador e data-motion="full"`, ok);
    }
  } finally {
    await room.close();
  }
}

// ---------- US1 (T012): central — etapas com sentido, pressionar, seleção, listas e fases ----------

/**
 * Script de início: `window.__libAnims()` lista as animações da biblioteca em curso agora (id,
 * momento, fantasma, classes do alvo, parte `::after` e o primeiro/último `transform`).
 */
function installLibAnims() {
  window.__libAnims = () =>
    document
      .getAnimations()
      .filter((a) => String(a.id).startsWith('motion:') && a.playState === 'running')
      .map((a) => {
        const t = a.effect && a.effect.target;
        const kf = a.effect && typeof a.effect.getKeyframes === 'function' ? a.effect.getKeyframes() : [];
        return {
          id: a.id,
          moment: t && t.dataset ? t.dataset.moment || null : null,
          ghost: Boolean(t && t.closest && t.closest('.motion-layer')),
          cls: t ? String(t.className || t.tagName) : '',
          pseudo: (a.effect && a.effect.pseudoElement) || null,
          first: kf.length ? String(kf[0].transform || '') : '',
          last: kf.length ? String(kf[kf.length - 1].transform || '') : '',
        };
      });
}

/** Página do movimento (gravador + `__libAnims`). */
async function centralMotionPage(browser, base, label, vp, opts = {}) {
  const out = await motionPage(browser, base, label, vp, opts);
  await out.page.addInitScript(installLibAnims);
  return out;
}

/** Espera o próximo `popstate` (depois do da central) enquanto `act()` roda na página. */
const POPSTATE_SNAPSHOT = (act) => `new Promise((resolve) => {
  window.addEventListener('popstate', () => resolve(window.__libAnims()), { once: true });
  (${act})();
})`;

/** Sentido de uma troca de etapa: entradas deslizando de `side` e o fantasma saindo para o lado oposto. */
function stepSense(snap, forward) {
  const enterFrom = forward ? 'translate(24px' : 'translate(-24px';
  const wrongFrom = forward ? 'translate(-24px' : 'translate(24px';
  const ghostTo = forward ? 'translate(-24px' : 'translate(24px';
  const entries = snap.filter((a) => a.id === 'motion:entrar' && !a.ghost);
  const ghosts = snap.filter((a) => a.id === 'motion:sair' && a.ghost);
  const pass = entries.some((a) => a.first.startsWith(enterFrom)) && !entries.some((a) => a.first.startsWith(wrongFrom)) && ghosts.some((a) => a.last.startsWith(ghostTo));
  return { pass, detail: JSON.stringify({ entries: entries.map((a) => a.first || 'fade'), ghosts: ghosts.map((a) => a.last) }) };
}

/** Eventos de um momento: ao menos `min`, todos dentro do teto; devolve o detalhe para o registro. */
async function momentOk(page, moment, min = 1) {
  const evs = await motionEvents(page, moment);
  const bad = evs.filter((e) => !withinLimit(e));
  return {
    pass: evs.length >= min && !bad.length,
    detail: `${evs.length} evento(s)${evs.length ? `: ${[...new Set(evs.map((e) => `${e.name} ${e.delay || 0}+${e.duration}ms ${e.category}`))].slice(0, 4).join(', ')}` : ''}${bad.length ? ` · fora do teto: ${bad.length}` : ''}`,
    events: evs,
  };
}

/** Web (sem app): avançar, voltar (seta e histórico), pressionar, selecionar e a grade de jogos. */
async function movimentoCentral(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento central ${v}: ${s}`;
  const { context, page } = await centralMotionPage(browser, base, `movimento central ${v}`, vp);
  try {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    await sleep(300);
    record(L('primeira etapa ao abrir a página não anima'), (await motionEvents(page)).length === 0, `${(await motionEvents(page)).length} evento(s)`);
    const len0 = await page.evaluate(() => history.length);

    // Avançar (Início → Criar): entrada da direita, fantasma para a esquerda, sem rolagem horizontal.
    let snap = [];
    const fwd = await sampleScroll(
      page,
      async () => {
        snap = await page.evaluate(() => {
          document.getElementById('create-room').click();
          return window.__libAnims();
        });
      },
      300
    );
    record(L('avançar sem rolagem horizontal (0/50/100 %)'), fwd.pass, fwd.detail);
    const fs = stepSense(snap, true);
    record(L('central-avancar: entrar(right) + fantasma sair(left)'), fs.pass, fs.detail);
    const av = await momentOk(page, 'central-avancar', 2);
    record(L('central-avancar: eventos dentro do teto (300 ms)'), av.pass && av.events.some((e) => e.name === 'entrar' && e.duration === 280) && av.events.some((e) => e.name === 'sair'), av.detail);
    const cards = await page.locator('.app-game').count();
    const lj = await momentOk(page, 'central-lista-jogos', cards);
    record(L(`central-lista-jogos: ${cards} entradas, lista parada em ≤ 400 ms`), lj.pass && lj.events.length === cards, lj.detail);
    await sleep(450);
    const idle = await page.evaluate(() => window.__libAnims().length);
    record(L('nada da biblioteca rodando depois de 450 ms'), idle === 0, `${idle} em curso`);
    const s1 = await page.evaluate(() => ({ len: history.length, state: history.state }));
    // Voltar de Criar: a barra fixa não aparece no fantasma da etapa (saltaria do rodapé).
    const bar = await page.evaluate(
      () =>
        new Promise((ok) => {
          window.addEventListener(
            'popstate',
            () => {
              const all = [...document.querySelectorAll('.motion-layer .create-bar')];
              ok({ noFantasma: all.length, visiveis: all.filter((b) => b.getClientRects().length).length });
            },
            { once: true }
          );
          history.back();
        })
    );
    record(L('voltar de Criar: barra fixa fora do fantasma da etapa'), bar.noFantasma === 1 && bar.visiveis === 0, JSON.stringify(bar));
    await sleep(450);
    await page.evaluate(() => document.getElementById('create-room').click());
    await sleep(450);

    record(L('histórico da 005: Criar empilha uma entrada'), s1.len === len0 + 1 && s1.state && s1.state.juntaaiView === 'criar', JSON.stringify(s1));

    // Selecionar outro jogo: estado aplicado na hora; cartão + selo animam.
    await clearMotionEvents(page);
    const sel = await page.evaluate(() => {
      const card = document.querySelector('.app-game[aria-pressed="false"]');
      if (!card) return null;
      card.click();
      const anims = window.__libAnims();
      return { pressed: card.getAttribute('aria-pressed'), anims: anims.map((a) => `${a.id}${a.cls.includes('app-game-check') ? ' selo' : ''}`) };
    });
    const sj = await momentOk(page, 'central-selecionar-jogo');
    record(
      L('central-selecionar-jogo: aria-pressed na hora, cartão e selo animam'),
      sel && sel.pressed === 'true' && sj.pass && sel.anims.includes('motion:selecionar selo'),
      `${JSON.stringify(sel)} · ${sj.detail}`
    );
    await sleep(350);

    // Pressionar: :active escala e esmaece em ≤ 100 ms; botão inativo não anima.
    const press = async (selector) => {
      const box = await page.locator(selector).first().boundingBox();
      if (!box) return null;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await sleep(100);
      const st = await page.evaluate((s) => {
        const cs = getComputedStyle(document.querySelector(s));
        const m = /matrix\(([^,]+),/.exec(cs.transform);
        return { scale: m ? Number(m[1]) : 1, opacity: Number(cs.opacity), transition: cs.transitionProperty };
      }, selector);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      return st;
    };
    const pr = await press('.app-game[aria-pressed="false"]');
    record(
      L('central-pressionar: :active → scale(0.96) e opacidade 0,88 em ≤ 100 ms'),
      pr && Math.abs(pr.scale - 0.96) < 0.006 && Math.abs(pr.opacity - 0.88) < 0.01 && !/filter|background|color|shadow/.test(pr.transition),
      JSON.stringify(pr)
    );
    await page.evaluate(() => {
      const b = document.createElement('button');
      b.id = 'mov-disabled';
      b.type = 'button';
      b.disabled = true;
      b.textContent = 'inativo';
      Object.assign(b.style, { position: 'fixed', top: '50%', left: '50%', zIndex: '200' });
      document.body.appendChild(b);
    });
    const pd = await press('#mov-disabled');
    record(L('central-pressionar: botão inativo não anima'), pd && pd.scale === 1 && Math.abs(pd.opacity - 0.5) < 0.01, JSON.stringify(pd));
    await page.evaluate(() => document.getElementById('mov-disabled').remove());
    await sleep(150);

    // Voltar pela seta da tela: entrada da esquerda, fantasma para a direita.
    await clearMotionEvents(page);
    const back = await sampleScroll(
      page,
      async () => {
        snap = await page.evaluate(POPSTATE_SNAPSHOT(() => document.querySelector('.screen-back').click()));
      },
      300
    );
    record(L('voltar sem rolagem horizontal (0/50/100 %)'), back.pass, back.detail);
    const bs = stepSense(snap, false);
    record(L('central-voltar (seta): entrar(left) + fantasma sair(right)'), bs.pass && (await view(page)) === 'inicio', bs.detail);
    const vo = await momentOk(page, 'central-voltar', 2);
    record(L('central-voltar (seta): eventos dentro do teto'), vo.pass, vo.detail);
    const s2 = await page.evaluate(() => ({ len: history.length, state: history.state }));
    record(L('histórico da 005: voltar mantém a entrada de Criar à frente'), s2.len === len0 + 1 && !(s2.state && s2.state.juntaaiView), JSON.stringify(s2));
    await sleep(350);

    // Voltar por history.back() (gesto/navegador): também "voltar".
    await page.click('#create-room');
    await waitView(page, 'criar');
    await sleep(450);
    await clearMotionEvents(page);
    snap = await page.evaluate(POPSTATE_SNAPSHOT(() => history.back()));
    const hs = stepSense(snap, false);
    record(L('central-voltar (history.back): entrar(left) + fantasma sair(right)'), hs.pass, hs.detail);
    const vh = await momentOk(page, 'central-voltar', 2);
    record(L('central-voltar (history.back): eventos dentro do teto'), vh.pass, vh.detail);
    const s3 = await page.evaluate(() => history.length);
    record(L('histórico da 005: reabrir Criar não acumula entradas'), s3 === len0 + 1, `${len0} → ${s3}`);
    await sleep(350);

    // Recarregar em Criar: a etapa volta sem movimento (linha de base).
    await page.click('#create-room');
    await waitView(page, 'criar');
    await sleep(400);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitView(page, 'criar');
    await sleep(400);
    const re = await motionEvents(page);
    record(L('recarregar em Criar: nada anima (nem a grade)'), (await view(page)) === 'criar' && re.length === 0, `${re.length} evento(s)`);
  } finally {
    await context.close().catch(() => {});
  }

  // SC-004: tocar "Criar sala" e, 60 ms depois, um jogo — o toque vale e a transição termina na hora.
  {
    const { context: c2, page: p2 } = await centralMotionPage(browser, base, `movimento central SC-004 ${v}`, vp);
    try {
      await p2.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await p2.waitForSelector('#create-room', { timeout: 5000 });
      await sleep(200);
      await p2.evaluate(() => document.getElementById('create-room').click());
      await sleep(60);
      const target = await p2.evaluate(() => {
        const vh = window.innerHeight;
        const cards = [...document.querySelectorAll('.app-game[aria-pressed="false"]')];
        const i = cards.findIndex((c) => {
          const r = c.getBoundingClientRect();
          return r.top + r.height / 2 > 0 && r.top + r.height / 2 < vh;
        });
        if (i < 0) return null;
        const r = cards[i].getBoundingClientRect();
        cards[i].dataset.e2eTarget = '1';
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, running: window.__libAnims().length };
      });
      if (!target) record(`movimento central SC-004 ${v}: jogo visível para tocar`, false, 'nenhum cartão na janela');
      else {
        await p2.mouse.click(target.x, target.y);
        const after = await p2.evaluate(() => ({
          pressed: document.querySelector('[data-e2e-target]').getAttribute('aria-pressed'),
          running: window.__libAnims().filter((a) => a.id !== 'motion:selecionar').map((a) => `${a.id} ${a.moment || ''}`),
        }));
        record(
          `movimento central SC-004 ${v}: toque 60 ms depois vale e nada da central fica rodando`,
          target.running > 0 && after.pressed === 'true' && after.running.length === 0,
          JSON.stringify({ duranteTransicao: target.running, ...after })
        );
      }
    } finally {
      await c2.close().catch(() => {});
    }
  }

  // Grade de 12 cartões (catálogo simulado): inteira visível e tocável em ≤ 400 ms.
  {
    const { context: c3, page: p3 } = await centralMotionPage(browser, base, `movimento central 12 jogos ${v}`, vp, { catalogSize: 12 });
    try {
      await p3.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await p3.waitForSelector('#create-room', { timeout: 5000 });
      await sleep(200);
      await p3.evaluate(() => document.getElementById('create-room').click());
      // 400 ms do toque + um quadro (a animação começa no quadro seguinte ao toque).
      await sleep(420);
      const g = await p3.evaluate(() => {
        const cards = [...document.querySelectorAll('.app-game')];
        const running = window.__libAnims().filter((a) => a.id !== 'motion:sair').length;
        const faded = cards.filter((c) => Number(getComputedStyle(c).opacity) < 1).length;
        // Cartões sob a barra fixa de Criar ficam acessíveis rolando (garantia da 005), não contam aqui.
        const bar = document.querySelector('.create-bar');
        const vh = bar ? bar.getBoundingClientRect().top : window.innerHeight;
        let tappable = 0;
        let inView = 0;
        for (const c of cards) {
          const r = c.getBoundingClientRect();
          const cy = r.top + r.height / 2;
          if (cy <= 0 || cy >= vh) continue;
          inView++;
          const hit = document.elementFromPoint(r.left + r.width / 2, cy);
          if (hit && c.contains(hit)) tappable++;
        }
        return { cards: cards.length, running, faded, inView, tappable };
      });
      const ev = await motionEvents(p3, 'central-lista-jogos');
      const ends = ev.map((e) => (e.delay || 0) + e.duration);
      record(
        `movimento central 12 jogos ${v}: grade inteira visível e tocável em ≤ 400 ms`,
        g.cards === 12 && g.running === 0 && g.faded === 0 && g.inView > 0 && g.tappable === g.inView && ev.length === 12 && Math.max(...ends) <= 400,
        `${JSON.stringify(g)} · ${ev.length} eventos, fim ${Math.max(0, ...ends)} ms`
      );
    } finally {
      await c3.close().catch(() => {});
    }
  }
}

/** App simulado: fases de Entrar, salas (entrada em sequência e sala nova), radar e "voltar" do Android. */
async function movimentoCentralApp(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento central app ${v}: ${s}`;
  const { context, page } = await centralMotionPage(browser, base, `movimento central app ${v}`, vp, { app: true });
  try {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#join-room', { timeout: 5000 });
    await sleep(200);
    await page.click('#join-room');
    await waitView(page, 'entrar');
    await page.locator('.room-card').nth(FAKE_ROOMS.length - 1).waitFor({ timeout: 6000 }).catch(() => {});
    await sleep(450);
    const fe = await momentOk(page, 'central-fase-entrar');
    record(L('central-fase-entrar: bloco da fase nova aparece (fade) dentro do teto'), fe.pass && fe.events.every((e) => e.name === 'entrar'), fe.detail);
    const ls = await momentOk(page, 'central-lista-salas');
    record(L('central-lista-salas: salas entram em sequência, lista parada em ≤ 400 ms'), ls.pass, ls.detail);
    const idle = await page.evaluate(() => window.__libAnims().length);
    record(L('nada da biblioteca rodando depois da fase found'), idle === 0, `${idle} em curso`);

    // Sala nova (atualização da busca): só ela entra; as já pintadas não repetem a entrada.
    await clearMotionEvents(page);
    await page.evaluate(() => window.__juntaaiSim.emit('LocalServer', 'serviceFound', { name: 'Sala Nova', host: '10.0.0.29', port: 8090 }));
    await page.waitForFunction(() => document.querySelectorAll('.room-card').length >= 4, null, { timeout: 3000 }).catch(() => {});
    await sleep(700);
    const nw = (await motionEvents(page, 'central-lista-salas')).filter((e) => e.name === 'entrar');
    const cards = await page.locator('.room-card').count();
    record(L('central-lista-salas: sala nova anima sozinha (animateList)'), cards === FAKE_ROOMS.length + 1 && nw.length === 1 && nw.every(withinLimit), `${cards} cartões · ${nw.length} entrada(s)`);

    // Sala que não responde: a rolagem até o endereço só é suave com movimento.
    const scrolls = await page.evaluate(async () => {
      const m = await import('/js/motion.js');
      const orig = Element.prototype.scrollIntoView;
      const seen = [];
      Element.prototype.scrollIntoView = function (o) {
        if (this.matches('form')) seen.push(o && o.behavior);
      };
      const realFetch = window.fetch;
      window.fetch = () => Promise.reject(new Error('sem resposta'));
      const out = [];
      for (const reduce of [false, true]) {
        m.setReduceMotion(reduce);
        seen.length = 0;
        const card = [...document.querySelectorAll('.room-card')].find((c) => /Sem resposta/.test(c.textContent));
        if (card) card.click();
        for (let i = 0; i < 60 && !seen.length; i++) await new Promise((r) => setTimeout(r, 100));
        out.push(seen[0] || null);
      }
      m.setReduceMotion(false);
      window.fetch = realFetch;
      Element.prototype.scrollIntoView = orig;
      return out;
    });
    record(L('sala sem resposta: rolagem suave só com movimento'), scrolls[0] === 'smooth' && scrolls[1] === 'auto', JSON.stringify(scrolls));

    // "Voltar" do Android: sempre com sentido "voltar".
    await clearMotionEvents(page);
    const snap = await page.evaluate(POPSTATE_SNAPSHOT(() => window.__juntaaiSim.emit('App', 'backButton', { canGoBack: true })));
    const bs = stepSense(snap, false);
    record(L('central-voltar ("voltar" do Android): entrar(left) + fantasma sair(right)'), bs.pass && (await view(page)) === 'inicio', bs.detail);
    const vo = await momentOk(page, 'central-voltar', 2);
    record(L('central-voltar ("voltar" do Android): eventos dentro do teto'), vo.pass, vo.detail);
  } finally {
    await context.close().catch(() => {});
  }

  // Procurando: radar e mascote no laço `aguardar`; a 1ª pintura de Entrar não anima a fase.
  const { context: c2, page: p2 } = await centralMotionPage(browser, base, `movimento central radar ${v}`, vp, { app: true, rooms: [] });
  try {
    await openJoin(p2, base);
    await sleep(400);
    const css = await runningAnimations(p2, '.radar');
    record(
      L('central-radar: ondas e mascote no laço motion-aguardar-*'),
      css.includes('motion-aguardar-radar') && css.includes('motion-aguardar-mascote'),
      [...new Set(css)].join(', ') || 'nenhuma'
    );
    const fe = await motionEvents(p2, 'central-fase-entrar');
    record(L('abrir Entrar: a primeira fase aparece sem movimento'), fe.length === 0, `${fe.length} evento(s)`);
    const qr = await p2.evaluate(() => {
      const b = document.getElementById('scan-qr');
      return b ? getComputedStyle(b).transitionProperty : null;
    });
    record(L('#scan-qr troca de classe na hora (só transform/opacity em transição)'), qr === null || !/color|background|border|shadow|filter|all/.test(qr), String(qr));
  } finally {
    await c2.close().catch(() => {});
  }
}

// ---------- US2 (T017): Bingo, partidas por turnos e Jogo da Velha ----------

/** Esvazia o registro de eventos de várias páginas. */
async function clearAllMotion(pages) {
  for (const p of pages) await clearMotionEvents(p).catch(() => {});
}

/** Eventos de um momento com um nome de movimento (ex.: só os `comemorar`). */
async function namedEvents(page, moment, name) {
  return (await motionEvents(page, moment)).filter((e) => !name || e.name === name);
}

/** Todos os eventos `comemorar` (pulo do mascote e confete) da página. */
async function celebrations(page) {
  return (await motionEvents(page)).filter((e) => e.name === 'comemorar');
}

/** Roda NA PÁGINA: nomes das animações CSS em curso nos elementos de `sel`. */
function cssAnimationNames(sel) {
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    for (const a of el.getAnimations()) if (a.animationName && a.playState === 'running') out.push(a.animationName);
  }
  return out;
}

/** Reabre a página (primeira pintura com o jogo em andamento, ainda sem toque: nada vibra nem reclama). */
async function reopen(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
}

/** Retângulos se cruzam? */
const intersects = (a, b) => Boolean(a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);

/** Bingo: sorteio, histórico, marcar/desmarcar, recusa, pronto, vitória e anúncio (US2). */
async function movimentoBingo(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento bingo ${v}: ${s}`;
  const room = await openRoom(browser, base, vp, `movimento bingo ${v}`);
  const host = room.host.page;
  const [pa, pb] = room.players.map((p) => p.page);
  const pages = [host, pa, pb];
  try {
    for (const p of pages) await p.evaluate(installLibAnims);
    // 1ª rodada: marcação manual (marcar, desmarcar e recusa).
    await hostStartGame(host, 'Bingo', async (p) => {
      const auto = p.locator('.modal label', { hasText: 'Marcar números automaticamente' }).locator('input');
      if (await auto.count()) await auto.uncheck().catch(() => {});
    });
    await pa.waitForSelector('.bingo-player', { timeout: 5000 });
    await sleep(400);
    record(L('abrir o jogo: a primeira pintura não anima'), !(await motionEvents(pa)).some((e) => /^bingo-/.test(e.moment || '')), JSON.stringify((await motionEvents(pa)).map((e) => e.moment)));
    const draw = host.getByRole('button', { name: /Sortear número/ });
    await draw.click();
    await sleep(700);
    await clearAllMotion(pages);
    await draw.click();
    await sleep(700);
    for (const [who, p] of [
      ['host', host],
      ['jogador', pa],
    ]) {
      const so = await momentOk(p, 'bingo-sorteio');
      record(L(`bingo-sorteio (${who}): entrar(bounce) 450 ms ≤ 600`), so.pass && so.events.every((e) => e.name === 'entrar' && e.duration === 450), so.detail);
      const hi = await momentOk(p, 'bingo-historico');
      record(L(`bingo-historico (${who}): entrar(left) 200 ms ≤ 300`), hi.pass && hi.events.every((e) => e.name === 'entrar'), hi.detail);
    }
    // Primeira pintura com o sorteio em andamento (página reaberta): nada anima.
    await reopen(pb);
    await pb.waitForSelector('.bingo-player .ball-stage .ball', { timeout: 6000 }).catch(() => {});
    await sleep(800);
    const reopened = (await motionEvents(pb)).filter((e) => /^bingo-/.test(e.moment || ''));
    record(L('reabrir com o sorteio em andamento: sem replay da bola'), (await pb.locator('.bingo-player').count()) === 1 && reopened.length === 0, `${reopened.length} evento(s)`);
    await pb.evaluate(installLibAnims);

    // Marcar e desmarcar uma casa já sorteada (classe na hora; depois o movimento).
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      found = await pa.evaluate(() => {
        const drawn = new Set([...document.querySelectorAll('.board.mini .board-cell.on')].map((c) => c.textContent.trim()));
        const cell = [...document.querySelectorAll('.bingo-player .card button.cell:not(.free):not(.marked)')].find((c) => drawn.has(c.textContent.trim()));
        if (cell) cell.dataset.e2e = 'marcar';
        return Boolean(cell);
      });
      if (!found) {
        await draw.click().catch(() => {});
        await sleep(250);
      }
    }
    record(L('há uma casa sorteada na cartela para marcar'), found);
    if (found) {
      await clearMotionEvents(pa);
      const cell = pa.locator('[data-e2e="marcar"]');
      await cell.click();
      const marked = await cell.evaluate((c) => c.classList.contains('marked'));
      const mk = await momentOk(pa, 'bingo-marcar');
      record(L('bingo-marcar: classe marked na hora + selecionar 160 ms'), marked && mk.pass && mk.events.every((e) => e.name === 'selecionar' && e.duration === 160), mk.detail);
      await sleep(400);
      await cell.click();
      const unmarked = await cell.evaluate((c) => !c.classList.contains('marked'));
      const um = await momentOk(pa, 'bingo-desmarcar');
      record(L('bingo-desmarcar: selecionar(off) 120 ms'), unmarked && um.pass && um.events.every((e) => e.name === 'selecionar' && e.duration === 120), um.detail);
      await sleep(400);
    }

    // BINGO! recusado: tremido junto do aviso, sem rolagem horizontal.
    await clearMotionEvents(pa);
    const shake = await sampleScroll(pa, () => pa.locator('.bingo-btn').click(), 700, [0, 0.25, 0.5, 0.75, 1]);
    const rc = await momentOk(pa, 'bingo-recusa');
    record(L('bingo-recusa: recusar 300 ms junto do aviso de erro'), rc.pass && rc.events.every((e) => e.name === 'recusar') && (await pa.locator('.toast').count()) > 0, rc.detail);
    record(L('tremido sem rolagem horizontal'), shake.pass, shake.detail);
    record(L('recusa sem celebração'), (await celebrations(pa)).length === 0);

    // 2ª rodada: marcação automática até alguém fechar a cartela (pronto → vitória).
    await endAnyGame(host);
    await hostStartGame(host, 'Bingo', async (p) => {
      const auto = p.locator('.modal label', { hasText: 'Marcar números automaticamente' }).locator('input');
      if (await auto.count()) await auto.check().catch(() => {});
    });
    await pa.waitForSelector('.bingo-player', { timeout: 5000 });
    await pb.waitForSelector('.bingo-player', { timeout: 5000 });
    let winner = null;
    for (let i = 0; i < 80 && !winner; i++) {
      await draw.click().catch(() => {});
      await sleep(90);
      if (await pa.locator('.bingo-btn.ready').count()) winner = pa;
      else if (await pb.locator('.bingo-btn.ready').count()) winner = pb;
    }
    record(L('cartela fechada (BINGO! pronto)'), Boolean(winner));
    if (!winner) return;
    const other = winner === pa ? pb : pa;
    await sleep(200);
    const pulse = await winner.evaluate(cssAnimationNames, '.bingo-btn.ready');
    record(L('bingo-pronto: laço motion-pulsar só em .bingo-btn.ready'), pulse.includes('motion-pulsar'), JSON.stringify(pulse));
    await clearAllMotion(pages);

    // Vitória: celebração no vencedor (36 peças, role="alert" uma vez), sem rolagem horizontal.
    // O botão pulsa sem parar (laço): clique sem esperar o elemento ficar parado.
    const conf = await sampleScroll(winner, () => winner.locator('.bingo-btn').click({ force: true }), 1200);
    const st = await winner.evaluate(() => {
      const c = document.querySelectorAll('.motion-celebrate');
      const el = c[0];
      const box = el ? el.querySelector('.motion-celebrate-box') : null;
      const btn = document.querySelector('.bingo-btn');
      const r = (n) => (n ? n.getBoundingClientRect().toJSON() : null);
      return {
        n: c.length,
        alert: el ? el.getAttribute('role') : null,
        alerts: document.querySelectorAll('[role="alert"].motion-celebrate').length,
        pieces: el ? el.querySelectorAll('.motion-confetti i').length : 0,
        mascot: el ? Boolean(el.querySelector('.mascot.pose-comemorando')) : false,
        compact: el ? el.classList.contains('is-compact') : false,
        box: r(box),
        btn: r(btn),
        ready: Boolean(document.querySelector('.bingo-btn.ready')),
      };
    });
    record(L('bingo-vitoria: .motion-celebrate com role="alert" (uma), mascote comemorando'), st.n === 1 && st.alert === 'alert' && st.alerts === 1 && st.mascot, JSON.stringify({ n: st.n, alert: st.alert, mascot: st.mascot }));
    record(L('bingo-vitoria: confete de 36 peças'), st.pieces === 36, String(st.pieces));
    const vi = await momentOk(winner, 'bingo-vitoria', 37);
    record(L('bingo-vitoria: pulo 560 ms + quedas ≤ 2,6 s, tudo ≤ 3 s'), vi.pass && vi.events.filter((e) => e.name === 'comemorar').length === 37 && vi.events.some((e) => e.duration === 560), vi.detail);
    record(L('confete sem rolagem horizontal'), conf.pass, conf.detail);
    record(L('BINGO! pronto para de pulsar com o fim da rodada'), !st.ready && !(await winner.evaluate(cssAnimationNames, '.bingo-btn')).includes('motion-pulsar'));
    if (isLS(vp)) {
      record(L('paisagem baixa: celebração compact sem cobrir a barra de ações'), st.compact && !intersects(st.box, st.btn), JSON.stringify({ compact: st.compact, box: st.box, btn: st.btn }));
    }
    // Um toque só fecha (não passa para o que está embaixo); o toque seguinte vale.
    const tap = await winner.evaluate(() => {
      const c = document.querySelector('.motion-celebrate');
      if (!c) return null;
      // Borda esquerda (recuo do main): embaixo não há botão inativo, que nem receberia o clique.
      const x = 4;
      const y = Math.round(window.innerHeight / 2);
      const under = document.elementsFromPoint(x, y).find((n) => !c.contains(n) && n !== c);
      window.__tapThrough = 0;
      if (under) under.addEventListener('click', () => window.__tapThrough++, true);
      return { x, y, under: under ? under.tagName : null };
    });
    if (tap) {
      await winner.mouse.click(tap.x, tap.y);
      await sleep(150);
      const after1 = await winner.evaluate(() => ({ open: document.querySelectorAll('.motion-celebrate').length, through: window.__tapThrough }));
      await winner.mouse.click(tap.x, tap.y);
      await sleep(150);
      const through2 = await winner.evaluate(() => window.__tapThrough);
      record(L('um toque fecha a celebração e não passa para baixo; o seguinte vale'), after1.open === 0 && after1.through === 0 && through2 >= 1, JSON.stringify({ ...after1, through2, under: tap.under }));
    } else record(L('celebração aberta para o toque'), false);

    // Os outros: anúncio discreto (jogador na faixa, host no painel), sem confete.
    await sleep(300);
    const an = await momentOk(other, 'bingo-anuncio', 2);
    record(L('bingo-anuncio (outro jogador): entrar + destacar na .winner-banner'), an.pass && an.events.some((e) => e.name === 'entrar') && an.events.some((e) => e.name === 'destacar'), an.detail);
    record(L('outro jogador: sem celebração nem confete'), (await other.locator('.motion-celebrate').count()) === 0 && (await celebrations(other)).length === 0);
    const ha = await momentOk(host, 'bingo-anuncio', 2);
    record(L('bingo-anuncio (host): entrar + destacar no section.panel.winners'), ha.pass && (await host.locator('section.panel.winners:not([hidden])').count()) === 1, ha.detail);
    record(L('host: BINGO! sem celebração nem confete'), (await host.locator('.motion-celebrate').count()) === 0 && (await celebrations(host)).length === 0);

    for (const [who, evs] of [
      ['outro jogador', an.events],
      ['host', ha.events],
    ]) {
      const span = Math.max(...evs.map((e) => e.t + (e.delay || 0) + e.duration)) - Math.min(...evs.map((e) => e.t));
      record(L(`bingo-anuncio (${who}): do começo ao fim ≤ 300 ms, sem fila`), span <= 316, `${Math.round(span)} ms`);
    }
    // Leitor de tela: host e quem não venceu ouvem o vencedor uma vez; o vencedor tem o role="alert".
    const wName = winner === pa ? 'Ana' : 'Bia';
    const live = [];
    for (const p of [host, other, winner]) live.push(await p.evaluate(() => [...document.querySelectorAll('body > .bingo-live[role="status"]')].map((n) => n.textContent)));
    const said = `BINGO! ${wName} venceu!`;
    record(L('leitor de tela: vencedor anunciado no host e no outro jogador'), JSON.stringify(live) === JSON.stringify([[said], [said], ['']]), JSON.stringify(live));

    // Fecha sozinha em 3 s (biblioteca, na página do outro jogador).
    const auto = await other.evaluate(async () => {
      const m = await import('/js/motion.js');
      m.comemorar({ title: 'Teste', confetti: false, area: 'full' });
      await new Promise((r) => setTimeout(r, 2500));
      const at2500 = document.querySelectorAll('.motion-celebrate').length;
      await new Promise((r) => setTimeout(r, 600));
      return { at2500, at3100: document.querySelectorAll('.motion-celebrate').length };
    });
    record(L('celebração fecha sozinha em ≤ 3 s'), auto.at2500 === 1 && auto.at3100 === 0, JSON.stringify(auto));
    await endAnyGame(host);
    await sleep(300);
    record(L('fim do jogo: nenhuma região viva sobra'), (await host.locator('.bingo-live').count()) + (await other.locator('.bingo-live').count()) === 0);
  } finally {
    await room.close();
  }
}

/** Página de quem joga agora (tabuleiro jogável no próprio cartão). */
const MINE_PLAYABLE = '.match-table:not(.watching) .velha-board.playable';

/** Roda NA PÁGINA: a casa `c` dentro de `sel` (cartão próprio, assistido ou do host) tem marca? */
function hasMark({ sel, c }) {
  const el = document.querySelector(`${sel} .velha-cell[data-cell="${c}"]`);
  return Boolean(el && el.textContent.trim());
}

/**
 * Jogo da Velha com 3 jogadores (uma mesa e um de fora que assiste): início, jogadas (jogador,
 * adversário, espectador e host), "Sua vez", linha vencedora, resultado, revanche, empate,
 * pensando, encerrado pelo host e abandono (US2).
 */
async function movimentoVelha(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento velha ${v}: ${s}`;
  const names = ['Ana', 'Bia', 'Caio'];
  const room = await openRoom(browser, base, vp, `movimento velha ${v}`, {}, names);
  const host = room.host.page;
  const players = room.players.map((p, i) => ({ name: names[i], page: p.page }));
  const pages = [host, ...players.map((p) => p.page)];
  try {
    for (const p of pages) await p.evaluate(installLibAnims);
    await hostStartGame(host, 'Jogo da Velha');
    await sleep(400);
    await clearAllMotion(pages);
    await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(1000);
    const seated = [];
    const benched = [];
    for (const p of players) ((await p.page.locator('.match-table:not(.watching) .velha-board').count()) ? seated : benched).push(p);
    record(L('uma mesa e um jogador de fora'), seated.length === 2 && benched.length === 1, `${seated.length} sentados`);
    if (seated.length !== 2) return;
    for (const p of [...seated.map((x) => x.page), host]) {
      const ti = await momentOk(p, 'turno-inicio', 2);
      record(L(`turno-inicio: entrar(fade) no tabuleiro + destacar no assento da vez (${p === host ? 'host' : 'jogador'})`), ti.pass && ti.events.some((e) => e.name === 'entrar') && ti.events.some((e) => e.name === 'destacar'), ti.detail);
    }
    const spec = benched[0];
    await spec.page.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
    await spec.page.waitForSelector('.match-table.watching .velha-board', { timeout: 3000 }).catch(() => {});
    await sleep(300);

    const mover = async () => {
      for (const p of seated) if (await p.page.locator(MINE_PLAYABLE).count()) return p;
      return null;
    };
    const firstStarter = (await mover())?.name;
    /** Jogada na casa `cell` por quem está na vez; mede quanto a marca leva para aparecer nos outros. */
    const play = async (cell, measure = false) => {
      const a = await mover();
      if (!a) return null;
      const b = seated.find((p) => p !== a);
      await clearAllMotion(pages);
      const t0 = Date.now();
      await a.page.locator(`${MINE_PLAYABLE} .velha-cell[data-cell="${cell}"]`).click();
      const seen = async (page, sel) =>
        page.waitForFunction(hasMark, { sel, c: cell }, { timeout: 3000, polling: 16 }).then(
          () => Date.now() - t0,
          () => Infinity
        );
      const ms = { adversario: await seen(b.page, '.match-table:not(.watching)') };
      if (measure) {
        ms.espectador = await seen(spec.page, '.match-table.watching');
        ms.host = await seen(host, '.host-pane .match-table');
      }
      await sleep(450);
      return { a, b, ms };
    };

    // 1ª jogada: marca entra em todos; "Sua vez" uma vez no adversário; SC-005 (< 1 s).
    const m1 = await play(0, true);
    if (!m1) return record(L('primeira jogada'), false);
    for (const [who, page] of [
      ['jogador', m1.a.page],
      ['adversário', m1.b.page],
      ['espectador', spec.page],
      ['host', host],
    ]) {
      const tj = await momentOk(page, 'turno-jogada', 1);
      record(L(`turno-jogada (${who}): entrar(pop) 220 ms ≤ 250`), tj.pass && tj.events.length === 1 && tj.events[0].name === 'entrar' && tj.events[0].duration === 220, tj.detail);
    }
    record(L('SC-005: marca no adversário, no espectador e no host em < 1 s'), Object.values(m1.ms).every((x) => x < 1000), JSON.stringify(m1.ms));
    const sv = await namedEvents(m1.b.page, 'turno-sua-vez', 'destacar');
    const svA = await namedEvents(m1.a.page, 'turno-sua-vez');
    record(L('turno-sua-vez: um destacar por troca no adversário, nenhum em quem jogou'), sv.length === 1 && svA.length === 0, `${sv.length}/${svA.length}`);
    const loops = await m1.b.page.evaluate(cssAnimationNames, '.match-turn, .match-table');
    record(L('turno-sua-vez: nenhum laço no "Sua vez"'), loops.length === 0, JSON.stringify(loops));

    // Primeira pintura com a partida em andamento (espectador reabre): nada anima.
    await play(3);
    await reopen(spec.page);
    await spec.page.waitForSelector('.match-table.watching .velha-board, .match-list button', { timeout: 6000 }).catch(() => {});
    await sleep(900);
    const re = (await motionEvents(spec.page)).filter((e) => /^turno-/.test(e.moment || ''));
    record(L('reabrir com a partida em andamento: nada anima'), re.length === 0, `${re.length} evento(s)`);
    await spec.page.evaluate(installLibAnims);
    if (!(await spec.page.locator('.match-table.watching').count())) {
      await spec.page.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
      await spec.page.waitForSelector('.match-table.watching .velha-board', { timeout: 3000 }).catch(() => {});
      await sleep(300);
    }
    // "Ver todas as mesas" e "Assistir" de novo, com a partida em andamento: nada anima (FR-008).
    await sleep(900);
    await clearMotionEvents(spec.page);
    await spec.page.getByRole('button', { name: 'Ver todas as mesas' }).first().click().catch(() => {});
    const unwatched = await spec.page.waitForSelector('.match-table.watching', { state: 'detached', timeout: 3000 }).then(
      () => true,
      () => false
    );
    await spec.page.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
    await spec.page.waitForSelector('.match-table.watching .velha-board', { timeout: 3000 }).catch(() => {});
    await sleep(400);
    const rw = (await motionEvents(spec.page)).filter((e) => /^turno-/.test(e.moment || ''));
    const rwMarks = await spec.page.evaluate(() => [...document.querySelectorAll('.match-table.watching .velha-cell')].filter((c) => c.textContent.trim()).length);
    record(L('"Assistir" a partida em andamento: estado atual sem turno-inicio nem turno-jogada'), unwatched && rw.length === 0 && rwMarks === 2, `${rw.length} evento(s), ${rwMarks} marcas, voltou à lista: ${unwatched}`);
    record(L('espectador volta a assistir depois de reabrir'), (await spec.page.locator('.match-table.watching .velha-board').count()) === 1);

    // Linha vencedora (3 destaques, fim ≤ 600 ms) e resultado só no vencedor.
    await play(1);
    await play(4);
    const win = await play(2);
    await sleep(500);
    const W = win ? win.a : null;
    const Lr = win ? win.b : null;
    if (W) {
      // O espectador volta à lista de mesas quando a partida termina (003, FR-002b): sem tabuleiro.
      for (const [who, page] of [
        ['vencedor', W.page],
        ['perdedor', Lr.page],
        ['host', host],
      ]) {
        const evs = await namedEvents(page, 'turno-linha-vencedora', 'destacar');
        const t0 = Math.min(...evs.map((e) => e.t));
        const end = Math.max(...evs.map((e) => e.t + (e.delay || 0) + e.duration)) - t0;
        const wins = await page.locator('.velha-cell.win').count();
        record(L(`turno-linha-vencedora (${who}): 3 destaques, fim ≤ 600 ms, casas win`), evs.length === 3 && end <= 600 && evs.every(withinLimit) && wins >= 3, `${evs.length} evento(s), fim ${Math.round(end)} ms, ${wins} casas`);
      }
      const cw = await celebrations(W.page);
      record(L('turno-resultado: só o pulo de 560 ms no vencedor (sem confete)'), cw.length === 1 && cw[0].moment === 'turno-resultado' && cw[0].duration === 560 && (await W.page.locator('.motion-celebrate, .motion-confetti').count()) === 0, JSON.stringify(cw));
      const none = [];
      for (const page of [Lr.page, spec.page, host]) none.push((await celebrations(page)).length);
      record(L('turno-resultado: perdedor, espectador e host sem celebração'), none.every((n) => n === 0), JSON.stringify(none));
      record(L('vencedor com o mascote comemorando'), (await W.page.locator('.match-turn.won .match-win-mascot.pose-comemorando').count()) === 1);

      // Revanche: fantasma do tabuleiro antigo + entrada do novo + destaque de quem começa.
      await clearAllMotion(pages);
      await W.page.getByRole('button', { name: /^Revanche$/ }).first().click().catch(() => {});
      await Lr.page.getByRole('button', { name: /Aceitar revanche/ }).first().click({ timeout: 3000 }).catch(() => {});
      await sleep(900);
      for (const [who, page] of [
        ['vencedor', W.page],
        ['perdedor', Lr.page],
      ]) {
        const evs = await motionEvents(page, 'turno-revanche');
        const ok = evs.some((e) => e.name === 'sair') && evs.some((e) => e.name === 'entrar') && evs.some((e) => e.name === 'destacar') && evs.every(withinLimit);
        record(L(`turno-revanche (${who}): sair(fade) + entrar(fade) + destacar`), ok, `${evs.length}: ${[...new Set(evs.map((e) => e.name))].join(', ')}`);
      }
      const starter = await mover();
      record(L('revanche: quem começa é invertido (e está em destaque)'), Boolean(starter && starter.name !== firstStarter), `${firstStarter} → ${starter ? starter.name : '—'}`);

      // Empate: o tabuleiro esmaece (entrar dim) uma vez; ninguém comemora.
      const drawSeq = [0, 4, 8, 2, 6, 3, 5, 7, 1];
      for (const c of drawSeq.slice(0, -1)) await play(c);
      await clearAllMotion(pages);
      await play(drawSeq[drawSeq.length - 1]);
      await sleep(400);
      for (const [who, page] of [
        ['jogador', W.page],
        ['jogador', Lr.page],
        ['host', host],
      ]) {
        const evs = await namedEvents(page, 'turno-empate', 'entrar');
        const dim = await page.evaluate(() => {
          const b = document.querySelector('.velha-board.is-draw');
          return b ? Number(getComputedStyle(b).opacity) : null;
        });
        record(L(`turno-empate (${who}): entrar(dim) até a opacidade natural (0,6)`), evs.length === 1 && dim !== null && Math.abs(dim - 0.6) < 0.01, `${evs.length} evento(s), opacidade ${dim}`);
        record(L(`empate sem celebração (${who})`), (await celebrations(page)).length === 0);
      }
    } else record(L('linha vencedora'), false, 'sem vencedor');

    // Pensando (contra o computador): laço CSS dos três pontos.
    await spec.page.getByRole('button', { name: 'Jogar contra o computador' }).first().click().catch(() => {});
    let think = [];
    for (let i = 0; i < 40 && !think.length; i++) {
      if (await spec.page.locator(MINE_PLAYABLE).count()) {
        await spec.page.locator(`${MINE_PLAYABLE} .velha-cell:not([disabled])`).first().click().catch(() => {});
      }
      await sleep(50);
      think = await spec.page.evaluate(cssAnimationNames, '.match-thinking i');
    }
    record(L('turno-pensando: laço motion-aguardar-pensando nos pontos'), think.includes('motion-aguardar-pensando'), JSON.stringify(think));

    // Encerrado pelo host no meio (aborted): ninguém comemora.
    if (W) {
      await W.page.getByRole('button', { name: /^Revanche$/ }).first().click().catch(() => {});
      await Lr.page.getByRole('button', { name: /Aceitar revanche/ }).first().click({ timeout: 3000 }).catch(() => {});
      await sleep(700);
      await play(4);
    }
    await clearAllMotion(pages);
    await endAnyGame(host);
    await sleep(900);
    const ab = [];
    for (const page of pages) ab.push((await celebrations(page)).length);
    record(L('aborted (host encerra): 0 confete e 0 pulo do mascote'), ab.every((n) => n === 0), JSON.stringify(ab));

    // Abandono: o adversário sai no meio; o vencedor vê o motivo e um destaque, sem pulo.
    await hostStartGame(host, 'Jogo da Velha');
    await sleep(400);
    await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(1000);
    const now = [];
    for (const p of players) if (await p.page.locator('.match-table:not(.watching) .velha-board').count()) now.push(p);
    if (now.length === 2) {
      seated.splice(0, seated.length, ...now);
      const m = await play(4);
      const stay = m ? m.a : now[0];
      const leave = now.find((p) => p !== stay);
      await clearAllMotion(pages);
      await leave.page.locator('#leave').click();
      await leave.page.locator('.confirm-actions button.danger').last().click().catch(() => {});
      await stay.page.waitForFunction(() => /saiu da partida/.test(document.body.textContent), null, { timeout: 4000 }).catch(() => {});
      await sleep(500);
      const txt = await stay.page.evaluate(() => /saiu da partida/.test(document.body.textContent));
      const hi = await namedEvents(stay.page, 'turno-resultado', 'destacar');
      const cel = await celebrations(stay.page);
      record(L('abandono: motivo no texto + destacar no resultado, sem pulo nem confete (FR-027)'), txt && hi.length === 1 && cel.length === 0, JSON.stringify({ txt, destacar: hi.length, comemorar: cel.length }));
    } else record(L('abandono: nova mesa'), false, `${now.length} sentados`);
    await endAnyGame(host).catch(() => {});
  } finally {
    await room.close();
  }
}

/** Painel do host com 4 mesas: cada jogada só destaca o cartão (turno-cartao-mesa). */
async function movimentoMesas(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento mesas ${v}: ${s}`;
  const names = ['Ana', 'Bia', 'Caio', 'Dani', 'Edu', 'Fábio', 'Gil', 'Hugo'];
  const room = await openRoom(browser, base, vp, `movimento mesas ${v}`, {}, names);
  const host = room.host.page;
  try {
    await hostStartGame(host, 'Jogo da Velha');
    await sleep(400);
    await clearMotionEvents(host);
    await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(1200);
    const tables = await host.locator('.host-pane .match-table').count();
    record(L('4 mesas no painel do host'), tables === 4, String(tables));
    let moved = 0;
    for (const p of room.players) {
      const loc = p.page.locator(`${MINE_PLAYABLE} .velha-cell[data-cell="4"]:not([disabled])`);
      if (await loc.count()) {
        await loc.click().catch(() => {});
        moved++;
      }
    }
    await sleep(900);
    const evs = await motionEvents(host);
    const card = evs.filter((e) => e.moment === 'turno-cartao-mesa');
    const other = evs.filter((e) => e.moment !== 'turno-cartao-mesa' && /^turno-/.test(e.moment || ''));
    record(
      L(`turno-cartao-mesa: ${moved} jogada(s) → só destacar por cartão`),
      moved === 4 && card.length === moved && card.every((e) => e.name === 'destacar' && withinLimit(e)) && other.length === 0,
      `${card.length} destaque(s); outros: ${[...new Set(other.map((e) => e.moment))].join(', ') || 'nenhum'}`
    );
    await endAnyGame(host);
  } finally {
    await room.close();
  }
}

// ---------- US3 (T025): reduzir animações — o percurso sem movimento e o interruptor ----------

/** Os dois caminhos do modo reduzido (FR-010/FR-011): ajuste do aparelho e opção do app. */
const REDUZIR_MODOS = [
  ['aparelho', { reducedMotion: 'reduce' }],
  ['opção do app', { appReduce: true }],
];

const MOTION_NOTE_APP = 'Telas e jogos trocam na hora, sem movimento.';
const MOTION_NOTE_OS = 'O aparelho já pede menos movimento.';

/** Roda NA PÁGINA: animações em curso (CSS e biblioteca) e fantasmas na camada de saídas. */
function stillness() {
  const running = document
    .getAnimations()
    .filter((a) => a.playState === 'running')
    .map((a) => a.id || a.animationName || a.constructor.name);
  return { running, ghosts: document.querySelectorAll('.motion-layer > *').length };
}

/** Roda `act()`, espera 50 ms e lê o que ainda se move na página (SC-003). */
async function quietAfter(page, act) {
  await act();
  await sleep(50);
  return page.evaluate(stillness);
}

const isQuiet = (q) => Boolean(q && !q.running.length && !q.ghosts);
const quietDetail = (q) => (q ? `${q.running.length ? `rodando: ${[...new Set(q.running)].join(', ')}` : 'nada rodando'}${q.ghosts ? ` · ${q.ghosts} fantasma(s)` : ''}` : 'sem leitura');

/** Roda NA PÁGINA: estado do interruptor da seção `movimento` (null se a janela não está aberta). */
function motionSwitchState() {
  const input = document.getElementById('reduce-motion');
  if (!input) return null;
  const row = input.closest('label.switch-row');
  const note = document.getElementById('reduce-motion-note');
  const sections = [...document.querySelectorAll('.modal .appearance-section')].map((s) => s.dataset.section);
  const r = row ? row.getBoundingClientRect() : null;
  return {
    sections,
    inExtra: Boolean(input.closest('.appearance-extra')),
    type: input.type,
    role: input.getAttribute('role'),
    checked: input.checked,
    disabled: input.disabled,
    describedby: input.getAttribute('aria-describedby'),
    note: note ? note.textContent.trim() : null,
    noteClass: note ? note.className : '',
    label: row ? row.textContent.replace(/\s+/g, ' ').trim() : null,
    rowH: r ? Math.round(r.height) : 0,
    motion: document.documentElement.dataset.motion,
    stored: (() => {
      try {
        return localStorage.getItem('juntaai.reduceMotion');
      } catch {
        return 'bloqueado';
      }
    })(),
  };
}

/** Central sem movimento: etapas, seleção e listas trocam na hora; radar parado com texto. */
async function reduzidoCentral(browser, base, vp, how, opts) {
  const v = vpName(vp);
  const L = (s) => `movimento reduzido (${how}) ${v}: ${s}`;
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido central ${how} ${v}`, vp, opts);
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await sleep(300);
      const attr = await page.evaluate(() => document.documentElement.dataset.motion);
      const q0 = await page.evaluate(stillness);
      record(L('Início: data-motion="reduce" e nada rodando (mascote na pose)'), attr === 'reduce' && isQuiet(q0), `${attr} · ${quietDetail(q0)}`);

      let q = await quietAfter(page, () => page.evaluate(() => document.getElementById('create-room').click()));
      const cr = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.app-game')];
        return { view: document.body.dataset.view, cards: cards.length, faded: cards.filter((c) => Number(getComputedStyle(c).opacity) < 1).length };
      });
      record(L('Início → Criar: etapa e grade completas na hora, nada rodando em 50 ms'), isQuiet(q) && cr.view === 'criar' && cr.cards > 0 && cr.faded === 0, `${JSON.stringify(cr)} · ${quietDetail(q)}`);

      q = await quietAfter(page, () => page.evaluate(() => document.querySelector('.app-game[aria-pressed="false"]').click()));
      const pressed = await page.locator('.app-game[aria-pressed="true"]').count();
      record(L('selecionar jogo: anel/selo na hora, nada rodando em 50 ms'), isQuiet(q) && pressed === 1, `${pressed} marcado(s) · ${quietDetail(q)}`);

      q = await quietAfter(page, () => page.evaluate(() => document.querySelector('.screen-back').click()));
      record(L('voltar (seta): Início na hora, nada rodando em 50 ms'), isQuiet(q) && (await view(page)) === 'inicio', `${await view(page)} · ${quietDetail(q)}`);

      q = await quietAfter(page, () => page.evaluate(() => document.getElementById('join-room').click()));
      record(L('Início → Entrar: etapa na hora, nada rodando em 50 ms'), isQuiet(q) && (await view(page)) === 'entrar', `${await view(page)} · ${quietDetail(q)}`);
      q = await quietAfter(page, () => page.evaluate(() => history.back()));
      record(L('voltar (histórico): Início na hora, nada rodando em 50 ms'), isQuiet(q) && (await view(page)) === 'inicio', `${await view(page)} · ${quietDetail(q)}`);

      const evs = await motionEvents(page);
      record(L('central: 0 eventos juntaai:motion'), evs.length === 0, `${evs.length} evento(s): ${[...new Set(evs.map((e) => e.moment))].join(', ')}`);
    } finally {
      await context.close().catch(() => {});
    }
  }

  // App simulado procurando (sem salas): radar parado + texto de status.
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido radar ${how} ${v}`, vp, { ...opts, app: true, rooms: [] });
    try {
      await openJoin(page, base);
      await sleep(400);
      const st = await page.evaluate(() => {
        const radar = document.querySelector('.radar');
        const r = radar && !radar.hidden ? radar.getBoundingClientRect() : null;
        const status = document.querySelector('.search-status');
        return {
          radar: Boolean(r && r.width > 0 && r.height > 0),
          mascot: Boolean(document.querySelector('.radar .mascot.pose-procurando')),
          status: status ? status.textContent.trim() : '',
        };
      });
      const q = await page.evaluate(stillness);
      record(L('central-radar: radar parado (sem laço) + texto de status'), st.radar && st.mascot && st.status.length > 0 && isQuiet(q), `${JSON.stringify(st)} · ${quietDetail(q)}`);
    } finally {
      await context.close().catch(() => {});
    }
  }

  // App simulado com salas: a lista aparece completa, sem entrada em sequência.
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido salas ${how} ${v}`, vp, { ...opts, app: true });
    try {
      await openJoin(page, base);
      await page.locator('.room-card').nth(FAKE_ROOMS.length - 1).waitFor({ timeout: 6000 }).catch(() => {});
      await sleep(50);
      const q = await page.evaluate(stillness);
      const cards = await page.evaluate(() => {
        const list = [...document.querySelectorAll('.room-card')];
        return { n: list.length, faded: list.filter((c) => Number(getComputedStyle(c).opacity) < 1).length };
      });
      const evs = await motionEvents(page);
      record(
        L('central-lista-salas / fase: lista completa na hora, 0 eventos, nada rodando'),
        cards.n === FAKE_ROOMS.length && cards.faded === 0 && isQuiet(q) && evs.length === 0,
        `${JSON.stringify(cards)} · ${evs.length} evento(s) · ${quietDetail(q)}`
      );
    } finally {
      await context.close().catch(() => {});
    }
  }
}

/** Sala sem movimento: lobby, Bingo (sorteio, pronto, vitória) e Velha (jogadas, linha, resultado). */
async function reduzidoSala(browser, base, vp, how, opts) {
  const v = vpName(vp);
  const L = (s) => `movimento reduzido (${how}) ${v}: ${s}`;
  const room = await openRoom(browser, base, vp, `movimento reduzido sala ${how} ${v}`, opts);
  const host = room.host.page;
  const [pa, pb] = room.players.map((p) => p.page);
  const pages = [host, pa, pb];
  const allQuiet = async () => {
    const out = [];
    for (const p of pages) out.push(await p.evaluate(stillness));
    return out;
  };
  try {
    record(L('sala: 2 jogadores entraram'), room.joined.every(Boolean), JSON.stringify(room.joined));
    await sleep(300);

    // Acesso à Aparência (T028): ≥ 44 px no host e no jogador (navegador).
    for (const [who, p] of [
      ['host.html', host],
      ['play.html', pa],
    ]) {
      const t = await targetSize(p, '#appearance', 44);
      record(L(`#appearance com ≥ 44 px (${who})`), t.pass, t.detail);
    }

    // Lobby esperando: mascote na pose + "Aguardando…", sem laço.
    const lobby = await pa.evaluate(() => ({
      mascot: Boolean(document.querySelector('.mascot.pose-esperando')),
      text: /Aguardando/.test(document.body.textContent),
    }));
    const ql = await pa.evaluate(stillness);
    record(L('lobby-esperando: mascote parado + texto "Aguardando…"'), lobby.mascot && lobby.text && isQuiet(ql), `${JSON.stringify(lobby)} · ${quietDetail(ql)}`);

    // Bingo com marcação automática: sorteio, pronto e vitória.
    await hostStartGame(host, 'Bingo', async (p) => {
      const auto = p.locator('.modal label', { hasText: 'Marcar números automaticamente' }).locator('input');
      if (await auto.count()) await auto.check().catch(() => {});
    });
    await pa.waitForSelector('.bingo-player', { timeout: 5000 });
    await pb.waitForSelector('.bingo-player', { timeout: 5000 });
    await sleep(300);
    const draw = host.getByRole('button', { name: /Sortear número/ });
    let qs = [];
    for (let i = 0; i < 2; i++) {
      await draw.click();
      await sleep(50);
      qs = await allQuiet();
    }
    const balls = [];
    for (const p of [host, pa]) balls.push(await p.evaluate(() => (document.querySelector('.ball-stage .ball') || {}).textContent || '').then((t) => t.replace(/\s+/g, ' ').trim()));
    const recent = await pa.locator('.recent > *').count();
    record(
      L('bingo-sorteio/histórico: bola nova e histórico na hora, nada rodando em 50 ms'),
      qs.every(isQuiet) && balls.every(Boolean) && recent > 0,
      `bolas ${JSON.stringify(balls)}, histórico ${recent} · ${qs.map(quietDetail).join(' | ')}`
    );

    let winner = null;
    for (let i = 0; i < 80 && !winner; i++) {
      await draw.click().catch(() => {});
      await sleep(60);
      if (await pa.locator('.bingo-btn.ready').count()) winner = pa;
      else if (await pb.locator('.bingo-btn.ready').count()) winner = pb;
    }
    record(L('cartela fechada (BINGO! pronto)'), Boolean(winner));
    if (winner) {
      const other = winner === pa ? pb : pa;
      await sleep(100);
      const pulse = await winner.evaluate(cssAnimationNames, '.bingo-btn.ready');
      record(L('bingo-pronto: estado "pronto" visível, sem laço'), pulse.length === 0 && (await winner.locator('.bingo-btn.ready').count()) === 1, JSON.stringify(pulse));
      const qw = await quietAfter(winner, () => winner.locator('.bingo-btn').click({ force: true }));
      const cel = await winner.evaluate(() => {
        const c = document.querySelector('.motion-celebrate');
        return {
          n: document.querySelectorAll('.motion-celebrate').length,
          mascot: Boolean(c && c.querySelector('.mascot.pose-comemorando')),
          confetti: document.querySelectorAll('.motion-confetti').length,
        };
      });
      record(L('bingo-vitoria: faixa estática + mascote comemorando, sem confete nem movimento'), cel.n === 1 && cel.mascot && cel.confetti === 0 && isQuiet(qw), `${JSON.stringify(cel)} · ${quietDetail(qw)}`);
      await sleep(250);
      const banner = await other.evaluate(() => {
        const b = document.querySelector('.winner-banner');
        return Boolean(b && !b.hidden && b.textContent.trim());
      });
      const panel = await host.locator('section.panel.winners:not([hidden])').count();
      const qa = await allQuiet();
      record(L('bingo-anuncio: faixa (jogador) e painel (host) visíveis, nada rodando'), banner && panel === 1 && qa.every(isQuiet), `faixa ${banner}, painel ${panel} · ${qa.map(quietDetail).join(' | ')}`);
      await winner.evaluate(() => document.querySelector('.motion-celebrate')?.click());
    }
    await endAnyGame(host);
    await sleep(300);

    // Jogo da Velha: jogadas, "Sua vez", linha vencedora e resultado.
    await hostStartGame(host, 'Jogo da Velha');
    await sleep(300);
    await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(800);
    const seated = [];
    for (const p of [pa, pb]) if (await p.locator('.match-table:not(.watching) .velha-board').count()) seated.push(p);
    record(L('Velha: uma mesa com os 2 jogadores'), seated.length === 2, `${seated.length} sentados`);
    if (seated.length === 2) {
      const mover = async () => {
        for (const p of seated) if (await p.locator(MINE_PLAYABLE).count()) return p;
        return null;
      };
      let last = null;
      let moves = 0;
      let quiet = true;
      const qd = [];
      for (const cell of [0, 3, 1, 4, 2]) {
        const a = await mover();
        if (!a) break;
        const b = seated.find((p) => p !== a);
        await a.locator(`${MINE_PLAYABLE} .velha-cell[data-cell="${cell}"]`).click();
        await b.waitForFunction(hasMark, { sel: '.match-table:not(.watching)', c: cell }, { timeout: 3000 }).catch(() => {});
        await sleep(50);
        const q = await allQuiet();
        if (!q.every(isQuiet)) {
          quiet = false;
          qd.push(`casa ${cell}: ${q.map(quietDetail).join(' | ')}`);
        }
        if (moves === 0) {
          const turn = await b.evaluate(() => (document.querySelector('.match-turn') || {}).textContent || '');
          record(L('turno-sua-vez: texto "Sua vez" na hora'), /Sua vez/i.test(turn), turn.trim());
        }
        moves++;
        last = { a, b };
      }
      record(L('turno-jogada: marca na casa na hora, nada rodando em 50 ms (5 jogadas)'), moves === 5 && quiet, qd.join(' · ') || `${moves} jogadas`);
      if (last) {
        await sleep(100);
        const W = last.a;
        const Lr = last.b;
        const won = await W.evaluate(() => ({
          win: document.querySelectorAll('.velha-cell.win').length,
          text: ((document.querySelector('.match-turn') || {}).textContent || '').trim(),
          mascot: document.querySelectorAll('.match-turn.won .match-win-mascot.pose-comemorando').length,
          celebrate: document.querySelectorAll('.motion-celebrate, .motion-confetti').length,
        }));
        record(L('turno-linha-vencedora/resultado (vencedor): casas win, texto e mascote comemorando'), won.win >= 3 && won.text.length > 0 && won.mascot === 1 && won.celebrate === 0, JSON.stringify(won));
        for (const [who, p] of [
          ['perdedor', Lr],
          ['host', host],
        ]) {
          const n = await p.locator('.velha-cell.win').count();
          record(L(`turno-linha-vencedora (${who}): casas win visíveis`), n >= 3, String(n));
        }
        const qf = await allQuiet();
        record(L('Velha: nada rodando depois do resultado'), qf.every(isQuiet), qf.map(quietDetail).join(' | '));
      }
    }
    await endAnyGame(host).catch(() => {});
    await sleep(300);

    const counts = [];
    for (const p of pages) counts.push((await motionEvents(p)).length);
    record(L('sala: 0 eventos juntaai:motion em host e jogadores (SC-003)'), counts.every((n) => n === 0), JSON.stringify(counts));

    // Mudar a opção no jogador não derruba a conexão (só com a opção do app: no aparelho, travada).
    if (opts.appReduce) {
      await pa.evaluate(() => {
        window.__semRecarregar = 1;
      });
      await pa.click('#appearance');
      await pa.waitForSelector('#reduce-motion', { timeout: 3000 });
      await pa.click('label.switch-row');
      const offSt = await pa.evaluate(motionSwitchState);
      await pa.click('label.switch-row');
      const onSt = await pa.evaluate(motionSwitchState);
      await pa.keyboard.press('Escape');
      await sleep(300);
      const alive = await pa.evaluate(() => ({
        same: window.__semRecarregar === 1,
        topbar: Boolean(document.querySelector('#topbar:not([hidden])')),
      }));
      const listed = await host.evaluate(() => /Ana/.test(document.body.textContent));
      record(
        L('jogador: interruptor desliga e liga na hora, sem recarregar nem cair da sala'),
        offSt && !offSt.checked && offSt.motion === 'full' && onSt && onSt.checked && onSt.motion === 'reduce' && alive.same && alive.topbar && listed,
        JSON.stringify({ off: offSt && offSt.motion, on: onSt && onSt.motion, ...alive, listed })
      );
    }
  } finally {
    await room.close();
  }
}

/** Interruptor da folha Aparência: no meio de uma transição, ao reabrir, com o aparelho e sem armazenamento. */
async function reduzidoInterruptor(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento reduzido interruptor ${v}: ${s}`;
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido interruptor ${v}`, vp);
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await sleep(300);
      const t = await targetSize(page, '#appearance', 44);
      record(L('#appearance com ≥ 44 px (index.html)'), t.pass, t.detail);

      await page.click('#appearance');
      await page.waitForSelector('#reduce-motion', { timeout: 3000 });
      const st = await page.evaluate(motionSwitchState);
      await shot(page, `008-aparencia-movimento-${v}`);
      record(
        L('folha Aparência: seção movimento depois de tema, interruptor role=switch desligado'),
        st && st.sections.join(',') === 'tema,movimento' && st.inExtra && st.type === 'checkbox' && st.role === 'switch' && !st.checked && !st.disabled && st.label === 'Reduzir animações',
        JSON.stringify(st)
      );
      record(
        L('nota ligada por aria-describedby e linha com ≥ 44 px'),
        st && st.describedby === 'reduce-motion-note' && st.note === MOTION_NOTE_APP && /\bsmall\b/.test(st.noteClass) && /\bmuted\b/.test(st.noteClass) && st.rowH >= 44,
        JSON.stringify({ describedby: st && st.describedby, note: st && st.note, cls: st && st.noteClass, rowH: st && st.rowH })
      );

      // Ligar no meio de uma transição (Início → Criar atrás da janela): tudo para no estado final.
      const mid = await page.evaluate(async () => {
        window.__semRecarregar = 1;
        document.getElementById('create-room').click();
        await new Promise((r) => setTimeout(r, 60));
        const before = window.__libAnims().length;
        document.getElementById('reduce-motion').click();
        const after = window.__libAnims().length;
        const cards = [...document.querySelectorAll('.app-game')];
        return {
          before,
          after,
          ghosts: document.querySelectorAll('.motion-layer > *').length,
          view: document.body.dataset.view,
          faded: cards.filter((c) => Number(getComputedStyle(c).opacity) < 1).length,
          modal: Boolean(document.querySelector('.modal #reduce-motion')),
          same: window.__semRecarregar === 1,
        };
      });
      const st2 = await page.evaluate(motionSwitchState);
      record(
        L('ligar no meio da transição: cancela no estado final, sem recarregar nem fechar a folha'),
        mid.before > 0 && mid.after === 0 && mid.ghosts === 0 && mid.view === 'criar' && mid.faded === 0 && mid.modal && mid.same && st2 && st2.checked && st2.motion === 'reduce' && st2.stored === '1',
        JSON.stringify({ ...mid, motion: st2 && st2.motion, stored: st2 && st2.stored })
      );
      await clearMotionEvents(page);
      await page.keyboard.press('Escape');
      const q = await quietAfter(page, () => page.evaluate(() => document.querySelector('.screen-back').click()));
      record(L('depois de ligar: voltar troca na hora, 0 eventos'), isQuiet(q) && (await motionEvents(page)).length === 0, quietDetail(q));

      // Reabrir a página: a escolha continua (antes do primeiro quadro) e pode ser desligada.
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      const early = await page.evaluate(() => document.documentElement.dataset.motion);
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await page.click('#appearance');
      await page.waitForSelector('#reduce-motion', { timeout: 3000 });
      const re = await page.evaluate(motionSwitchState);
      record(L('reabrir: data-motion="reduce" desde o início e interruptor ligado'), early === 'reduce' && re && re.checked && !re.disabled && re.note === MOTION_NOTE_APP, JSON.stringify({ early, checked: re && re.checked, disabled: re && re.disabled }));
      await page.click('label.switch-row');
      const off = await page.evaluate(motionSwitchState);
      record(L('desligar: data-motion="full", chave apagada, folha aberta'), off && !off.checked && off.motion === 'full' && off.stored === null, JSON.stringify(off && { checked: off.checked, motion: off.motion, stored: off.stored }));
      await page.keyboard.press('Escape');
      await sleep(400);
      await clearMotionEvents(page);
      await page.evaluate(() => document.getElementById('create-room').click());
      await sleep(400);
      const back = await motionEvents(page, 'central-avancar');
      record(L('desligado de novo: a central volta a animar'), back.length > 0, `${back.length} evento(s)`);
    } finally {
      await context.close().catch(() => {});
    }
  }

  // Aparelho reduzindo: interruptor ligado e travado com a nota; acompanha a mudança do ajuste.
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido aparelho folha ${v}`, vp, { reducedMotion: 'reduce' });
    try {
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      await page.click('#appearance');
      await page.waitForSelector('#reduce-motion', { timeout: 3000 });
      const st = await page.evaluate(motionSwitchState);
      await shot(page, `008-aparencia-movimento-aparelho-${v}`);
      record(L('aparelho reduzindo: #reduce-motion checked + disabled com a nota do aparelho'), st && st.checked && st.disabled && st.note === MOTION_NOTE_OS && st.motion === 'reduce', JSON.stringify(st && { checked: st.checked, disabled: st.disabled, note: st.note }));
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await sleep(150);
      const freed = await page.evaluate(motionSwitchState);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await sleep(150);
      const locked = await page.evaluate(motionSwitchState);
      record(
        L('folha aberta acompanha o ajuste do aparelho (onMotionChange)'),
        freed && !freed.checked && !freed.disabled && freed.note === MOTION_NOTE_APP && freed.motion === 'full' && locked && locked.checked && locked.disabled && locked.motion === 'reduce',
        JSON.stringify({ livre: freed && [freed.checked, freed.disabled, freed.motion], travado: locked && [locked.checked, locked.disabled, locked.motion] })
      );
    } finally {
      await context.close().catch(() => {});
    }
  }

  // localStorage que lança: a tela abre, o interruptor vale nesta página e nada quebra.
  {
    const { context, page } = await centralMotionPage(browser, base, `movimento reduzido sem armazenamento ${v}`, vp);
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    try {
      await page.addInitScript(() => {
        try {
          Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() {
              throw new Error('armazenamento bloqueado');
            },
          });
        } catch {
          /* ignorado */
        }
      });
      await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#create-room', { timeout: 5000 });
      const attr = await page.evaluate(() => document.documentElement.dataset.motion);
      await page.click('#appearance');
      await page.waitForSelector('#reduce-motion', { timeout: 3000 });
      await page.click('label.switch-row');
      const st = await page.evaluate(motionSwitchState);
      // A janela abriu com o movimento ainda ligado (modal() anima, T031): conta só o que vem depois.
      const opening = (await motionEvents(page)).map((e) => e.name);
      await clearMotionEvents(page);
      await page.keyboard.press('Escape');
      // Sem armazenamento não há nome guardado: a tela continua usável (digitar o nome libera os
      // botões) e a biblioteca não anima nesta página. (Seguir para Criar sem armazenamento é
      // assunto da central, fora desta verificação.)
      const q = await quietAfter(page, async () => {
        if (await page.locator('#my-name').isVisible().catch(() => false)) await page.fill('#my-name', 'Ana');
        await page.evaluate(async () => {
          const m = await import('/js/motion.js');
          m.destacar(document.getElementById('create-room'));
        });
      });
      const usable = await page.evaluate(() => ({
        create: Boolean(document.getElementById('create-room')) && !document.getElementById('create-room').disabled,
        modal: Boolean(document.querySelector('.modal')),
      }));
      const after = (await motionEvents(page)).length;
      record(
        L('localStorage que lança: tela abre, interruptor vale na página, sem erro'),
        attr === 'full' && st && st.checked && st.motion === 'reduce' && st.stored === 'bloqueado' && isQuiet(q) && usable.create && !usable.modal && !errs.length && after === 0,
        JSON.stringify({ attr, motion: st && st.motion, checked: st && st.checked, stored: st && st.stored, abrir: opening, depois: after, ...usable, quiet: quietDetail(q), errs: errs.slice(0, 3) })
      );
    } finally {
      await context.close().catch(() => {});
    }
  }
}

/** US3 (T025): o percurso do catálogo nos dois modos reduzidos + o interruptor. */
async function movimentoReduzido(browser, base, vp) {
  for (const [how, opts] of REDUZIR_MODOS) {
    await reduzidoCentral(browser, base, vp, how, opts);
    await reduzidoSala(browser, base, vp, how, opts);
  }
  await reduzidoInterruptor(browser, base, vp);
}

// ---------- US4 (T030): lobby, avisos, status, ida/volta do jogo e reconexão sem replay ----------

/** Roda NA PÁGINA: guarda em `window.__targets` cada elemento que recebe `data-moment` (alvo do momento). */
function installMomentTargets() {
  if (window.__targets) return;
  window.__targets = [];
  new MutationObserver((list) => {
    for (const m of list) {
      const t = m.target;
      if (t.nodeType !== 1 || !t.dataset || !t.dataset.moment) continue;
      window.__targets.push({
        moment: t.dataset.moment,
        tag: t.tagName.toLowerCase(),
        cls: String(t.className || ''),
        id: t.id || null,
        key: t.dataset.key || null,
        ghost: Boolean(t.closest('.motion-layer')),
        inApp: Boolean(t.parentElement && t.parentElement.id === 'app'),
      });
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-moment'] });
}

/** Alvos gravados de um momento (e esvazia o registro, se `clear`). */
async function momentTargets(page, moment, clear = false) {
  return page.evaluate(
    ({ moment, clear }) => {
      const out = (window.__targets || []).filter((t) => t.moment === moment);
      if (clear && window.__targets) window.__targets.length = 0;
      return out;
    },
    { moment, clear }
  );
}

/** Esvazia eventos e alvos gravados das páginas. */
async function clearLobbyRecords(pages) {
  for (const p of pages) {
    await clearMotionEvents(p).catch(() => {});
    await p.evaluate(() => window.__targets && (window.__targets.length = 0)).catch(() => {});
  }
}

/** Roda NA PÁGINA: entra na sala só pela API (sem fluxo de eventos); devolve `{ pid, id, name }`. */
async function botJoin(name) {
  const res = await fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  return res.json();
}

/** Roda NA PÁGINA: o jogador `pid` sai da sala. */
async function botLeave(pid) {
  await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ as: 'player', pid, scope: 'lobby', type: 'leave' }) });
}

/**
 * Roda NA PÁGINA: a partir de agora, espera a lista `sel` chegar a `want` itens e mede quanto
 * depois disso a última animação da biblioteca termina (FR-019). Lê com `window.__burst`.
 */
function watchBurst({ sel, want }) {
  const b = (window.__burst = { t0: null, t1: null, n: 0 });
  const deadline = performance.now() + 8000;
  const tick = () => {
    const now = performance.now();
    b.n = document.querySelectorAll(sel).length;
    if (b.t0 === null && b.n >= want) b.t0 = now;
    if (b.t0 !== null) {
      const running = document.getAnimations().some((a) => String(a.id).startsWith('motion:') && a.playState === 'running');
      if (!running && !document.querySelector('.motion-layer > *')) {
        b.t1 = now;
        return;
      }
    }
    if (now < deadline) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Script de início: registra os `EventSource` da página. `window.__dropStreams()` derruba os fluxos
 * abertos como uma queda de rede (o `setOffline` do navegador não corta um fluxo já aberto) e
 * `window.__delayFirstState = ms` atrasa a primeira mensagem do próximo fluxo (as seguintes esperam
 * na fila, na ordem).
 */
function installStreamTap() {
  const Orig = window.EventSource;
  if (!Orig || window.__dropStreams) return;
  const live = new Set();
  class Tapped extends Orig {
    constructor(...args) {
      super(...args);
      live.add(this);
      let handler = null;
      let first = true;
      let queue = null;
      Object.defineProperty(this, 'onmessage', { configurable: true, get: () => handler, set: (fn) => (handler = fn) });
      Orig.prototype.addEventListener.call(this, 'message', (e) => {
        if (!handler) return;
        if (queue) return queue.push(e);
        const delay = first ? Number(window.__delayFirstState) || 0 : 0;
        first = false;
        if (!delay) return handler.call(this, e);
        window.__delayFirstState = 0;
        queue = [e];
        setTimeout(() => {
          const q = queue;
          queue = null;
          for (const m of q) if (handler) handler.call(this, m);
        }, delay);
      });
    }
    close() {
      live.delete(this);
      super.close();
    }
  }
  window.EventSource = Tapped;
  window.__dropStreams = () => {
    for (const es of [...live]) {
      live.delete(es);
      Orig.prototype.close.call(es);
      if (es.onerror) es.onerror(new Event('error'));
    }
  };
}

/** Roda NA PÁGINA: simula a página oculta (`hidden = true`) ou visível de novo (`hidden = false`). */
function simulateHidden(hidden) {
  if (hidden) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  } else {
    delete document.visibilityState;
    delete document.hidden;
  }
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Roda NA PÁGINA: estado das animações CSS do mascote de espera (nomes e se estão pausadas). */
function waitLoopState() {
  const el = document.querySelector('.wait-card .mascot.pose-esperando');
  const anims = el ? el.getAnimations().filter((a) => a.animationName) : [];
  return { visible: document.documentElement.dataset.visible, names: anims.map((a) => a.animationName), states: anims.map((a) => a.playState) };
}

/** Roda NA PÁGINA: texto da bola atual do Bingo (cartão do jogador). */
const ballText = () => {
  const b = document.querySelector('.bingo-player .ball-stage .ball');
  return b ? b.textContent.trim() : null;
};

/** Roda NA PÁGINA: marcas do tabuleiro da Velha em `sel` (string de 9 casas, "." = vazia). */
function velhaMarks(sel) {
  const cells = [...document.querySelectorAll(`${sel} .velha-cell`)];
  return cells.length ? cells.map((c) => c.textContent.trim() || '.').join('') : null;
}

/** Movimento ainda rodando (biblioteca) ou fantasmas na página? */
const busyMotion = () => document.getAnimations().some((a) => String(a.id).startsWith('motion:') && a.playState === 'running') || Boolean(document.querySelector('.motion-layer > *'));

/**
 * SC-008 num jogo: `away(page)` tira o jogador da conversa, `act()` muda o jogo enquanto isso,
 * `back(page)` o traz de volta; depois, nenhum evento dos momentos `moments` e `same()` confirma o
 * estado atual na tela.
 */
async function noReplay(L, label, page, { away, act, back, moments, same }) {
  await away(page);
  await act();
  await clearLobbyRecords([page]);
  await back(page);
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    ok = await same().catch(() => false);
    if (!ok) await sleep(150);
  }
  await sleep(900);
  const evs = (await motionEvents(page)).filter((e) => moments.includes(e.moment));
  record(L(`${label}: estado atual na tela`), ok);
  record(L(`${label}: 0 eventos ${moments.join('/')} no retorno`), evs.length === 0, `${evs.length} evento(s)${evs.length ? `: ${evs.map((e) => e.moment).join(', ')}` : ''}`);
}

/**
 * US4: entradas e saídas no lobby (host e jogador), contador, rajada de 8 entradas (FR-019), avisos,
 * status da conexão, ida e volta do jogo (sem celebração), laço de espera e reconexão sem replay
 * (SC-008: rede caída, primeiro `state` atrasado e página oculta).
 */
async function movimentoLobby(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento lobby ${v}: ${s}`;
  const opened = [];
  const open = async (label, opts) => {
    const x = await centralMotionPage(browser, base, `movimento lobby ${v} ${label}`, vp, opts);
    await x.page.addInitScript(installStreamTap);
    opened.push(x);
    return x;
  };
  try {
    const H = await open('host', { name: 'Hostina' });
    const hp = H.page;
    await TEMA_TELAS.host(hp, base);
    await hostCleanLobby(hp);
    await hp.evaluate(installMomentTargets);
    await sleep(400);

    // lobby-esperando (host sem jogadores): laço do mascote.
    const hWait = await hp.evaluate(cssAnimationNames, '.wait-card .mascot.pose-esperando');
    record(L('lobby-esperando (host sem jogadores): mascote em laço'), hWait.includes('motion-aguardar-mascote'), JSON.stringify(hWait));

    // O único jogador sai (1 → 0): o nome sai em fantasma e a espera aparece.
    const solo = await hp.evaluate(botJoin, 'Solo');
    await hp.waitForSelector('#app ul.players > li[data-key]', { timeout: 3000 }).catch(() => {});
    await sleep(600);
    await clearLobbyRecords([hp]);
    await hp.evaluate(botLeave, solo.pid);
    await sleep(700);
    const soloOut = await namedEvents(hp, 'lobby-sai', 'sair');
    const soloTg = await momentTargets(hp, 'lobby-sai');
    const empty = await hp.evaluate(() => ({
      oculta: document.querySelector('#app ul.players').hidden,
      espera: document.querySelectorAll('#app .wait-card').length,
      sobras: document.querySelectorAll('.motion-layer').length,
    }));
    record(L('lobby-sai (host): o último jogador também sai em fantasma'), soloOut.length === 1 && soloTg.some((t) => t.ghost) && empty.oculta && empty.espera === 1 && empty.sobras === 0, `${soloOut.length} evento(s) · ${JSON.stringify(empty)}`);

    // Jogador A entra: no host, o item novo entra (li[data-key]) e o contador destaca uma vez.
    await clearLobbyRecords([hp]);
    const A = await open('Ana', { name: 'Ana' });
    const pa = A.page;
    const joinedA = await playerJoin(pa, base, 'Ana');
    await pa.evaluate(installMomentTargets);
    await sleep(700);
    record(L('Ana entrou'), joinedA);
    let ev = await momentOk(hp, 'lobby-entra');
    let tg = await momentTargets(hp, 'lobby-entra');
    record(L('lobby-entra (host): entrar(below) no li[data-key] ≤ 300 ms'), ev.pass && ev.events.every((e) => e.name === 'entrar') && tg.length > 0 && tg.every((t) => t.tag === 'li' && t.key), `${ev.detail} · alvos ${JSON.stringify(tg.map((t) => `${t.tag}[${t.key ? 'key' : '-'}]`))}`);
    let cnt = await namedEvents(hp, 'lobby-contador', 'destacar');
    tg = await momentTargets(hp, 'lobby-contador');
    record(L('lobby-contador (host): um destacar no contador'), cnt.length === 1 && cnt.every(withinLimit) && tg.every((t) => /\bcount\b/.test(t.cls)), `${cnt.length} evento(s) · ${JSON.stringify(tg.map((t) => t.cls))}`);
    const aFirst = (await motionEvents(pa)).filter((e) => /^lobby-/.test(e.moment || ''));
    record(L('primeira pintura do lobby do jogador: nada anima'), aFirst.length === 0, `${aFirst.length} evento(s)`);
    const aWait = await pa.evaluate(cssAnimationNames, '.wait-card .mascot.pose-esperando');
    record(L('lobby-esperando (jogador): mascote em laço'), aWait.includes('motion-aguardar-mascote'), JSON.stringify(aWait));

    // Jogador B entra: chip novo no lobby de A e contador de A (um destacar).
    await clearLobbyRecords([hp, pa]);
    const B = await open('Bia', { name: 'Bia' });
    const pb = B.page;
    const joinedB = await playerJoin(pb, base, 'Bia');
    await pb.evaluate(installMomentTargets);
    await sleep(700);
    record(L('Bia entrou'), joinedB);
    for (const [who, page, item] of [
      ['host', hp, 'li'],
      ['jogador', pa, 'span'],
    ]) {
      ev = await momentOk(page, 'lobby-entra');
      tg = await momentTargets(page, 'lobby-entra');
      record(L(`lobby-entra (${who}): entrar(below) no item com data-key`), ev.pass && ev.events.every((e) => e.name === 'entrar') && tg.length > 0 && tg.every((t) => t.tag === item && t.key), `${ev.detail} · ${JSON.stringify(tg.map((t) => t.cls))}`);
      cnt = await namedEvents(page, 'lobby-contador', 'destacar');
      record(L(`lobby-contador (${who}): um destacar por mudança`), cnt.length === 1 && cnt.every(withinLimit), `${cnt.length} evento(s)`);
    }

    // Saída (lobby-sai): fantasma do item sai em 160 ms; contador destaca uma vez.
    const bot = await hp.evaluate(botJoin, 'Caio');
    await sleep(700);
    await clearLobbyRecords([hp, pa]);
    await hp.evaluate(botLeave, bot.pid);
    await sleep(120);
    const ghostNow = await hp.evaluate(() => document.querySelectorAll('.motion-layer .motion-ghost').length);
    await sleep(600);
    for (const [who, page] of [
      ['host', hp],
      ['jogador', pa],
    ]) {
      ev = await momentOk(page, 'lobby-sai');
      tg = await momentTargets(page, 'lobby-sai');
      const sairs = ev.events.filter((e) => e.name === 'sair');
      record(L(`lobby-sai (${who}): sair(fade) 160 ms em fantasma ≤ 300 ms`), ev.pass && sairs.length === 1 && sairs[0].duration === 160 && tg.some((t) => t.ghost), `${ev.detail} · fantasma: ${tg.some((t) => t.ghost)}`);
      cnt = await namedEvents(page, 'lobby-contador', 'destacar');
      record(L(`lobby-sai (${who}): contador com um destacar`), cnt.length === 1, `${cnt.length}`);
      const left = await page.evaluate(() => ({ ghosts: document.querySelectorAll('.motion-layer > *').length, caio: [...document.querySelectorAll('[data-key]')].some((n) => /Caio/.test(n.textContent)) }));
      record(L(`lobby-sai (${who}): item fora da lista e fantasma removido`), !left.caio && left.ghosts === 0, JSON.stringify(left));
    }
    record(L('lobby-sai: fantasma na camada durante a saída (host)'), ghostNow >= 1, `${ghostNow}`);

    // Rajada: 8 entradas em 2 s → lista completa e parada em ≤ 400 ms depois da última (FR-019).
    const baseN = await hp.evaluate(() => document.querySelectorAll('#app ul.players > li[data-key]').length);
    await hp.evaluate(watchBurst, { sel: '#app ul.players > li[data-key]', want: baseN + 8 });
    await pa.evaluate(watchBurst, { sel: '.chips > .chip[data-key]', want: baseN + 8 });
    const bots = [];
    const t0 = Date.now();
    for (let i = 0; i < 8; i++) {
      bots.push(await hp.evaluate(botJoin, `Rajada ${i + 1}`));
      if (i < 7) await sleep(240);
    }
    const spent = Date.now() - t0;
    await sleep(1500);
    for (const [who, page] of [
      ['host', hp],
      ['jogador', pa],
    ]) {
      const b = await page.evaluate(() => window.__burst);
      const ms = b && b.t0 !== null && b.t1 !== null ? Math.round(b.t1 - b.t0) : null;
      record(L(`rajada de 8 entradas em ${(spent / 1000).toFixed(1)} s (${who}): lista completa e parada em ≤ 400 ms`), spent <= 2000 && ms !== null && ms <= 400, `${b ? b.n : 0}/${baseN + 8} itens; parada em ${ms} ms`);
    }
    for (const b of bots) await hp.evaluate(botLeave, b.pid);
    await sleep(800);

    // aviso: toast() entra (entrar below 200) e sai (sair below 160), sem sobras.
    await clearLobbyRecords([pa]);
    await pa.evaluate(async () => {
      const m = await import('/js/ui.js');
      m.toast('Aviso de teste', 'info', 400);
    });
    await sleep(900);
    ev = await momentOk(pa, 'aviso', 2);
    const inn = ev.events.filter((e) => e.name === 'entrar');
    const out = ev.events.filter((e) => e.name === 'sair');
    tg = await momentTargets(pa, 'aviso');
    const leftover = await pa.evaluate(() => document.querySelectorAll('.toasts > .toast, .motion-layer > *').length);
    record(
      L('aviso: entrar(below) 200 ms e sair(below) 160 ms no .toast, sem sobras'),
      ev.pass && inn.length === 1 && inn[0].duration === 200 && out.length === 1 && out[0].duration === 160 && tg.every((t) => /\btoast\b/.test(t.cls)) && leftover === 0,
      `${ev.detail} · sobras ${leftover}`
    );

    // lobby-esperando com a página oculta: laço pausado (data-visible="false") e volta ao mostrar.
    await pa.evaluate(simulateHidden, true);
    await sleep(100);
    const hidden = await pa.evaluate(waitLoopState);
    await pa.evaluate(simulateHidden, false);
    await sleep(100);
    const shown = await pa.evaluate(waitLoopState);
    record(
      L('página oculta: data-visible="false" e laço do mascote pausado; visível: volta a rodar'),
      hidden.visible === 'false' && hidden.states.length > 0 && hidden.states.every((s) => s === 'paused') && shown.visible === 'true' && shown.states.every((s) => s === 'running'),
      JSON.stringify({ hidden, shown })
    );

    // Reconexão pintada com a página oculta (ou ocultada antes do quadro): a volta mantém os 800 ms
    // sem movimento. O quadro fica preso enquanto oculta, como no navegador.
    for (const when of ['antes', 'depois']) {
      await sleep(1000);
      const kept = await pa.evaluate(
        async ({ when, hide }) => {
          const ui = await import('/js/ui.js');
          const m = await import('/js/motion.js');
          const setHidden = new Function(`return (${hide})`)();
          const raf = window.requestAnimationFrame;
          const caf = window.cancelAnimationFrame;
          const queue = new Map();
          let id = 0;
          window.requestAnimationFrame = (cb) => (queue.set(++id, cb), id);
          window.cancelAnimationFrame = (n) => queue.delete(n);
          try {
            const before = m.motionEnabled();
            if (when === 'antes') setHidden(true);
            ui.awaitFirstPaint('e2e');
            ui.firstPaintDone('e2e');
            if (when === 'depois') setHidden(true);
            setHidden(false);
            for (const cb of [...queue.values()]) cb(performance.now());
            const back = m.motionEnabled();
            await new Promise((r) => setTimeout(r, 900));
            return { before, back, later: m.motionEnabled() };
          } finally {
            window.requestAnimationFrame = raf;
            window.cancelAnimationFrame = caf;
          }
        },
        { when, hide: simulateHidden.toString() }
      );
      record(L(`página oculta ${when} do estado pintado: a volta fica 800 ms sem movimento`), kept.before && !kept.back && kept.later, JSON.stringify(kept));
    }

    // status-conexao: queda e volta da rede → um destacar no #status em cada mudança (depois da
    // suspensão de 800 ms da página que voltou a ficar visível).
    await sleep(1000);
    await clearLobbyRecords([pa]);
    await A.context.setOffline(true);
    await pa.evaluate(() => window.__dropStreams());
    const wentOff = await pa.waitForSelector('#status[data-state="offline"]', { timeout: 8000 }).then(
      () => true,
      () => false
    );
    await sleep(400);
    const offEv = await namedEvents(pa, 'status-conexao', 'destacar');
    await A.context.setOffline(false);
    const cameBack = await pa.waitForSelector('#status[data-state="online"]', { timeout: 10000 }).then(
      () => true,
      () => false
    );
    await sleep(400);
    const allEv = await namedEvents(pa, 'status-conexao', 'destacar');
    tg = await momentTargets(pa, 'status-conexao');
    record(L('status-conexao: queda e volta detectadas'), wentOff && cameBack, `offline ${wentOff}, online ${cameBack}`);
    record(L('status-conexao: um destacar no #status por mudança'), offEv.length === 1 && allEv.length === 2 && allEv.every(withinLimit) && tg.every((t) => t.id === 'status'), `${offEv.length} → ${allEv.length} · ${JSON.stringify(tg.map((t) => t.id))}`);

    // ida-jogo e volta-lobby: mesma entrada no host e nos jogadores; volta sem celebração.
    await clearLobbyRecords([hp, pa, pb]);
    // Barra BINGO! (fixa em retrato) medida a cada quadro da entrada: não sai do rodapé.
    await pa.evaluate(() => {
      window.__bar = [];
      const tick = () => {
        const bar = document.querySelector('.claim-bar');
        if (bar && getComputedStyle(bar).position === 'fixed' && document.querySelector('[data-moment="ida-jogo"]')) {
          const r = bar.getBoundingClientRect();
          window.__bar.push({ left: r.left, right: r.right, bottom: r.bottom });
        }
        if (window.__bar) requestAnimationFrame(tick);
      };
      tick();
    });
    await hostStartGame(hp, 'Bingo');
    await pa.waitForSelector('.bingo-player', { timeout: 5000 }).catch(() => {});
    await sleep(300);
    if (!isLS(vp)) {
      const bar = await pa.evaluate(() => {
        const list = window.__bar;
        const off = list.filter((r) => Math.abs(r.bottom - window.innerHeight) > 1 || Math.abs(r.left) > 1 || Math.abs(r.right - document.documentElement.clientWidth) > 1);
        return { quadros: list.length, fora: off.length, exemplo: off[0] || null };
      });
      record(L('ida-jogo: barra BINGO! fixa no rodapé durante a entrada'), bar.quadros > 0 && bar.fora === 0, JSON.stringify(bar));
    }
    await pa.evaluate(() => {
      window.__bar = null;
    });
    for (const [who, page] of [
      ['host', hp],
      ['Ana', pa],
      ['Bia', pb],
    ]) {
      ev = await momentOk(page, 'ida-jogo');
      tg = await momentTargets(page, 'ida-jogo');
      record(L(`ida-jogo (${who}): entrar(fade) 280 ms no conteúdo de #app`), ev.pass && ev.events.length === 1 && ev.events[0].name === 'entrar' && ev.events[0].duration === 280 && tg.every((t) => t.inApp), `${ev.detail} · ${JSON.stringify(tg.map((t) => t.cls || t.tag))}`);
    }
    await shot(pa, `008-lobby-ida-jogo-${v}`);
    await clearLobbyRecords([hp, pa, pb]);
    await endAnyGame(hp);
    await pa.waitForSelector('.wait-card', { timeout: 5000 }).catch(() => {});
    await sleep(500);
    for (const [who, page] of [
      ['host', hp],
      ['Ana', pa],
      ['Bia', pb],
    ]) {
      ev = await momentOk(page, 'volta-lobby');
      tg = await momentTargets(page, 'volta-lobby');
      const party = await celebrations(page);
      const lobbyAnim = (await motionEvents(page)).filter((e) => e.moment === 'lobby-entra' || e.moment === 'lobby-contador');
      record(
        L(`volta-lobby (${who}): entrar(below) 280 ms, sem celebração e sem reanimar a lista`),
        ev.pass && ev.events.length === 1 && ev.events[0].duration === 280 && tg.every((t) => t.inApp) && party.length === 0 && lobbyAnim.length === 0,
        `${ev.detail} · celebrações ${party.length} · lista ${lobbyAnim.length}`
      );
    }
    const hostList = await hp.evaluate(() => document.querySelectorAll('#app ul.players > li[data-key]').length);
    const chips = await pa.evaluate(() => document.querySelectorAll('#app .chips > .chip[data-key]').length);
    record(L('volta-lobby: listas completas no host e no jogador'), hostList === 2 && chips === 2, `host ${hostList}, jogador ${chips}`);

    // SC-008 no Bingo: B fora (rede, 1º state atrasado, página oculta) enquanto o host sorteia.
    await hostStartGame(hp, 'Bingo');
    await pb.waitForSelector('.bingo-player', { timeout: 5000 }).catch(() => {});
    const draw = hp.getByRole('button', { name: /Sortear número/ });
    await draw.click();
    await sleep(700);
    const drawTwice = async () => {
      await draw.click();
      await sleep(400);
      await draw.click();
      await sleep(600);
    };
    const sameBall = async () => {
      const [x, y] = [await pa.evaluate(ballText), await pb.evaluate(ballText)];
      return Boolean(x) && x === y;
    };
    const offline = async () => {
      await B.context.setOffline(true);
      await pb.evaluate(() => window.__dropStreams());
      await pb.waitForSelector('#status[data-state="offline"]', { timeout: 8000 }).catch(() => {});
    };
    const online = async () => {
      await B.context.setOffline(false);
      await pb.waitForSelector('#status[data-state="online"]', { timeout: 10000 }).catch(() => {});
    };
    const bingoMoments = ['bingo-sorteio', 'bingo-historico'];
    await noReplay(L, 'SC-008 Bingo (rede caída)', pb, { away: offline, act: drawTwice, back: online, moments: bingoMoments, same: sameBall });

    // Primeiro `state` depois da volta atrasado 1,5 s: a suspensão segura até ele ser pintado.
    let delayed = 0;
    const slow = async (route) => {
      delayed++;
      await sleep(1500);
      await route.continue().catch(() => {});
    };
    await noReplay(L, 'SC-008 Bingo (1º state atrasado 1,5 s)', pb, {
      away: async () => {
        await offline();
        await B.context.route(/\/api\/events/, slow);
      },
      act: drawTwice,
      back: online,
      moments: bingoMoments,
      same: sameBall,
    });
    await B.context.unroute(/\/api\/events/, slow);
    record(L('SC-008 Bingo: a volta passou pela rota atrasada'), delayed >= 1, `${delayed} pedido(s)`);

    // Fluxo aberto (online) e o primeiro `state` só 1,5 s depois: a suspensão vale até a pintura.
    let gap = null;
    await noReplay(L, 'SC-008 Bingo (online antes do 1º state, +1,5 s)', pb, {
      away: offline,
      act: drawTwice,
      back: async (p) => {
        const before = await p.evaluate(ballText);
        await p.evaluate(() => (window.__delayFirstState = 1500));
        const t0 = Date.now();
        await online();
        const tOnline = Date.now() - t0;
        await p.waitForFunction((b) => {
          const el = document.querySelector('.bingo-player .ball-stage .ball');
          return el && el.textContent.trim() !== b;
        }, before, { timeout: 8000, polling: 50 }).catch(() => {});
        gap = Date.now() - t0 - tOnline;
      },
      moments: bingoMoments,
      same: sameBall,
    });
    record(L('SC-008 Bingo: o 1º state chegou ≥ 1 s depois do online'), gap !== null && gap >= 1000, `${gap} ms`);

    await noReplay(L, 'SC-008 Bingo (página oculta → visível)', pb, {
      away: (p) => p.evaluate(simulateHidden, true),
      act: async () => {
        await drawTwice();
        const st = await pb.evaluate(() => ({ visible: document.documentElement.dataset.visible, running: document.getAnimations().filter((a) => a.playState === 'running').length }));
        record(L('SC-008 Bingo (oculta): data-visible="false" e nada rodando enquanto oculta'), st.visible === 'false' && st.running === 0, JSON.stringify(st));
      },
      back: (p) => p.evaluate(simulateHidden, false),
      moments: bingoMoments,
      same: sameBall,
    });

    // SC-008 na Velha: três jogadores (uma mesa e quem fica de fora assiste); o espectador sai.
    await endAnyGame(hp);
    const C = await open('Caio', { name: 'Caio' });
    const pc = C.page;
    record(L('Caio entrou'), await playerJoin(pc, base, 'Caio'));
    await hostStartGame(hp, 'Jogo da Velha');
    await hp.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(1000);
    const people = [
      ['Ana', pa],
      ['Bia', pb],
      ['Caio', pc],
    ];
    const seated = [];
    const bench = [];
    for (const [n, p] of people) ((await p.locator('.match-table:not(.watching) .velha-board').count()) ? seated : bench).push([n, p]);
    record(L('Velha: uma mesa e um de fora'), seated.length === 2 && bench.length === 1, `${seated.map((x) => x[0]).join(', ')}`);
    if (seated.length === 2 && bench.length === 1) {
      const spec = bench[0][1];
      const specCtx = opened.find((x) => x.page === spec).context;
      await spec.getByRole('button', { name: 'Assistir' }).first().click().catch(() => {});
      await spec.waitForSelector('.match-table.watching .velha-board', { timeout: 3000 }).catch(() => {});
      await sleep(400);
      const playOne = async (cell) => {
        for (const [, p] of seated) {
          if (await p.locator(MINE_PLAYABLE).count()) {
            await p.locator(`${MINE_PLAYABLE} .velha-cell[data-cell="${cell}"]`).click();
            await sleep(500);
            return true;
          }
        }
        return false;
      };
      const ref = seated[0][1];
      const sameBoard = async () => {
        const [x, y] = [await ref.evaluate(velhaMarks, '.match-table:not(.watching)'), await spec.evaluate(velhaMarks, '.match-table.watching')];
        return Boolean(x) && x === y && /[^.]/.test(x);
      };
      await noReplay(L, 'SC-008 Velha (espectador sem rede, duas jogadas)', spec, {
        away: async () => {
          await specCtx.setOffline(true);
          await spec.evaluate(() => window.__dropStreams());
          await spec.waitForSelector('#status[data-state="offline"]', { timeout: 8000 }).catch(() => {});
        },
        act: async () => {
          await playOne(0);
          await playOne(4);
        },
        back: async () => {
          await specCtx.setOffline(false);
          await spec.waitForSelector('#status[data-state="online"]', { timeout: 10000 }).catch(() => {});
        },
        moments: ['turno-jogada', 'turno-sua-vez', 'turno-inicio'],
        same: sameBoard,
      });
      await noReplay(L, 'SC-008 Velha (espectador com a página oculta)', spec, {
        away: (p) => p.evaluate(simulateHidden, true),
        act: async () => {
          await playOne(1);
          await playOne(5);
        },
        back: (p) => p.evaluate(simulateHidden, false),
        moments: ['turno-jogada', 'turno-sua-vez', 'turno-inicio'],
        same: sameBoard,
      });
    }
    await endAnyGame(hp);
    await sleep(600);
    record(L('sem movimento preso no fim'), !(await hp.evaluate(busyMotion)));
  } finally {
    for (const x of opened) await x.context.close().catch(() => {});
  }
}

// ---------- US5 (T035): amostras da biblioteca para os jogos 009–019 (quickstart › Automático 9) ----------

/**
 * Script de início: `window.__amostra`, tabuleiro 8×8 de teste (casas de 36 px) só para a suíte.
 * As medidas pausam a animação e a levam a um instante exato (`at`), sem depender do relógio.
 */
function installSamples() {
  const CELL = 36;
  const S = {
    CELL,
    lib: () => import('/js/motion.js'),
    board() {
      const old = document.getElementById('amostra');
      if (old) old.remove();
      const b = document.createElement('div');
      b.id = 'amostra';
      b.style.cssText = `position:fixed;left:8px;top:8px;width:${CELL * 8}px;height:${CELL * 8}px;z-index:60;display:grid;grid-template-columns:repeat(8,${CELL}px);grid-template-rows:repeat(8,${CELL}px);background:var(--card)`;
      for (let i = 0; i < 64; i++) b.append(document.createElement('div'));
      document.body.append(b);
      return b;
    },
    piece(i, face = 'A') {
      const p = document.createElement('div');
      p.className = 'amostra-peca';
      p.textContent = face;
      p.style.cssText = `box-sizing:border-box;width:${CELL}px;height:${CELL}px;border-radius:50%;border:2px solid var(--accent);display:grid;place-items:center`;
      document.getElementById('amostra').children[i].append(p);
      return p;
    },
    rect(el) {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    },
    anims: () => document.getAnimations().filter((a) => String(a.id).startsWith('motion:') && a.playState !== 'finished'),
    /** Pausa tudo o que a biblioteca anima e leva ao instante `ms` (contado desde o início, com atraso). */
    at(ms) {
      for (const a of S.anims()) {
        a.pause();
        a.currentTime = ms;
      }
    },
    /** Solta o que estava pausado. */
    go() {
      for (const a of S.anims()) a.play();
    },
    /** Escala X da peça (largura na tela / largura própria). */
    sx: (el) => el.getBoundingClientRect().width / CELL,
    ghosts: () => [...document.querySelectorAll('.motion-layer .motion-ghost')],
  };
  window.__amostra = S;
}

const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

/** Cada movimento da US5 com o movimento ligado: duração, sentido, estado final primeiro e capturas. */
async function amostrasLigadas(browser, base, vp) {
  const v = vpName(vp);
  const L = (t) => `movimento amostras ${v}: ${t}`;
  const { context, page } = await motionPage(browser, base, `movimento amostras ${v}`, vp);
  try {
    await page.addInitScript(installSamples);
    await page.goto(`${base}${MOVIMENTO_TEST_PAGE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.central', { timeout: 5000 });
    await sleep(500);
    const one = async (name) => {
      const evs = (await motionEvents(page)).filter((e) => e.name === name);
      return { evs, ok: evs.length > 0 && evs.every((e) => e.category === 'game' && withinLimit(e)), total: Math.max(0, ...evs.map((e) => e.delay + e.duration)) };
    };
    /** Solta a animação pausada, espera o fim e confere que nada ficou para trás. */
    const settle = () =>
      page.evaluate(async () => {
        const S = window.__amostra;
        S.go();
        await window.__h.finished;
        return { left: S.anims().length, ghosts: S.ghosts().length, moment: document.querySelectorAll('#amostra [data-moment]').length };
      });
    const clean = (s) => s.left === 0 && s.ghosts === 0 && s.moment === 0;

    // deslocar: 1 e 7 casas; sai de A, chega a B, tabuleiro do mesmo tamanho.
    for (const cells of [1, 7]) {
      await clearMotionEvents(page);
      const r = await page.evaluate(async (cells) => {
        const S = window.__amostra;
        const m = await S.lib();
        const b = S.board();
        const p = S.piece(0);
        const from = S.rect(p);
        b.children[cells].append(p);
        const to = S.rect(p);
        const size = S.rect(b);
        window.__h = m.deslocar(p, from, { cells });
        S.at(0);
        const start = S.rect(p);
        S.at(120);
        return { from, to, start, mid: S.rect(p), size, during: S.rect(b), scroll: [document.documentElement.scrollWidth, document.documentElement.clientWidth], inB: p.parentElement === b.children[cells] };
      }, cells);
      if (cells === 7) await shot(page, `008-amostra-deslocar-${v}`);
      const end = await settle();
      const e = await one('deslocar');
      record(
        L(`deslocar ${cells} casa(s): de A a B em ${Math.min(400, 180 + 40 * cells)} ms, tabuleiro sem mudar de tamanho`),
        e.ok && e.evs.length === 1 && e.total === Math.min(400, 180 + 40 * cells) && r.inB && near(r.start.left, r.from.left) && r.mid.left > r.from.left && r.mid.left < r.to.left && JSON.stringify(r.size) === JSON.stringify(r.during) && r.scroll[0] <= r.scroll[1] && clean(end),
        JSON.stringify({ total: e.total, from: r.from.left, start: r.start.left, mid: r.mid.left, to: r.to.left, end })
      );
    }

    // cair: 1 e 6 linhas; desce da linha de saída até a casa, proporcional e ≤ 500 ms; assenta no fim.
    const falls = [];
    for (const rows of [1, 6]) {
      await clearMotionEvents(page);
      const r = await page.evaluate(async (rows) => {
        const S = window.__amostra;
        const m = await S.lib();
        S.board();
        const p = S.piece(rows * 8);
        const to = S.rect(p);
        window.__h = m.cair(p, { rows });
        const d = window.__motion.at(-1) ? window.__motion.at(-1).duration : 0;
        const tops = [0, 0.3, 0.6, 0.82].map((f) => {
          S.at(d * f);
          return S.rect(p).top;
        });
        S.at(d * 0.91);
        const squash = S.rect(p).height;
        S.at(d * 0.5);
        return { to, tops, squash, cell: S.CELL };
      }, rows);
      if (rows === 6) await shot(page, `008-amostra-cair-${v}`);
      const end = await settle();
      const e = await one('cair');
      falls.push(e.total);
      const [a, b, c, d] = r.tops;
      record(
        L(`cair ${rows} linha(s): ${160 + 45 * rows} ms, acelera até a casa e assenta`),
        e.ok && e.evs.length === 1 && e.total === 160 + 45 * rows && e.total <= 500 && near(a, r.to.top - rows * r.cell) && a < b && b < c && c < d && b - a < c - b && near(d, r.to.top) && near(r.squash, r.cell * 0.94, 0.5) && clean(end),
        JSON.stringify({ total: e.total, tops: r.tops, to: r.to.top, squash: r.squash, end })
      );
    }
    record(L('cair: duração proporcional à distância'), falls[1] > falls[0], falls.join(' < '));

    // virar: 1 e 8 peças; face nova no DOM desde o início, a antiga só no fantasma; total ≤ 600 ms.
    for (const n of [1, 8]) {
      await clearMotionEvents(page);
      const r = await page.evaluate(async (n) => {
        const S = window.__amostra;
        const m = await S.lib();
        S.board();
        const ps = Array.from({ length: n }, (_, i) => S.piece(24 + i, 'A'));
        let calls = 0;
        window.__h = m.virar(ps, () => {
          calls++;
          for (const p of ps) p.textContent = 'B';
        });
        const faces = ps.map((p) => p.textContent).join('');
        const g = S.ghosts();
        const old = g.map((x) => x.textContent).join('');
        const inert = g.every((x) => x.hasAttribute('inert') && x.closest('.motion-layer[aria-hidden="true"]'));
        const same = g.every((x, i) => Math.abs(x.getBoundingClientRect().left - 8 - i * S.CELL) < 1);
        const pair = () => [S.sx(g[0]), S.sx(ps[0])];
        const out = { calls, faces, old, inert, same };
        if (!g.length) return out;
        S.at(0);
        out.t0 = pair();
        S.at(75);
        out.t75 = pair();
        S.at(150);
        out.t150 = pair();
        S.at(225);
        out.t225 = pair();
        // A última da sequência ainda mostra a face antiga enquanto espera a vez.
        if (n > 1) {
          S.at(200);
          out.lastWaits = [S.sx(g[n - 1]), S.sx(ps[n - 1])];
        }
        return out;
      }, n);
      if (n === 8) await shot(page, `008-amostra-virar-${v}`);
      const end = await settle();
      const e = await one('virar');
      const p = (x, g, f) => Array.isArray(x) && near(x[0], g, 0.05) && near(x[1], f, 0.05);
      record(
        L(`virar ${n} peça(s): face nova no DOM desde o início, troca no meio, total ≤ 600 ms`),
        e.ok &&
          e.evs.length === n &&
          e.evs.every((x) => x.duration === 300) &&
          e.total <= 600 &&
          r.calls === 1 &&
          r.faces === 'B'.repeat(n) &&
          r.old === 'A'.repeat(n) &&
          r.inert &&
          r.same &&
          p(r.t0, 1, 0) &&
          r.t75[0] > 0 &&
          r.t75[0] < 1 &&
          near(r.t75[1], 0, 0.05) &&
          p(r.t150, 0, 0) &&
          near(r.t225[0], 0, 0.05) &&
          r.t225[1] > 0 &&
          (n === 1 || p(r.lastWaits, 1, 0)) &&
          clean(end),
        JSON.stringify({ total: e.total, n: e.evs.length, ...r, end })
      );
    }

    // Uma virada nova na mesma peça cancela a anterior, com o fantasma dela.
    const again = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      S.board();
      const p = S.piece(0, 'A');
      m.virar(p, () => (p.textContent = 'B'));
      const h = m.virar([p], () => (p.textContent = 'C'));
      const out = { ghosts: S.ghosts().map((g) => g.textContent).join(''), face: p.textContent };
      h.cancel();
      out.after = S.ghosts().length + S.anims().length;
      let threw = false;
      try {
        m.virar([p], () => {
          throw new Error('teste');
        });
      } catch {
        threw = true;
      }
      out.threw = threw && S.ghosts().length === 0;
      return out;
    });
    record(L('virar de novo cancela a anterior; cancelar (ou erro ao aplicar a face) não deixa fantasma'), again.ghosts === 'B' && again.face === 'C' && again.after === 0 && again.threw, JSON.stringify(again));

    // capturar: fora do DOM na hora; o fantasma encolhe e some.
    await clearMotionEvents(page);
    const cap = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const b = S.board();
      const p = S.piece(27);
      const was = S.rect(p);
      window.__h = m.capturar(p);
      const out = { removed: !p.isConnected && !b.querySelector('.amostra-peca'), ghosts: S.ghosts().length };
      const g = S.ghosts()[0];
      if (!g) return out;
      S.at(0);
      const r = S.rect(g);
      out.inPlace = Math.abs(r.left - was.left) < 1 && Math.abs(r.top - was.top) < 1 && Math.abs(r.width - was.width) < 1;
      S.at(160);
      out.mid = [S.sx(g), Number(getComputedStyle(g).opacity)];
      return out;
    });
    await shot(page, `008-amostra-capturar-${v}`);
    const capEnd = await settle();
    const capEv = await one('capturar');
    record(
      L('capturar: peça fora do DOM na hora; fantasma encolhe e some em 240 ms'),
      capEv.ok && capEv.evs.length === 1 && capEv.total === 240 && cap.removed && cap.ghosts === 1 && cap.inPlace && cap.mid[0] < 1 && cap.mid[0] > 0.6 && cap.mid[1] < 1 && clean(capEnd),
      JSON.stringify({ total: capEv.total, ...cap, capEnd })
    );

    // rolarDado: o número do host está no DOM do primeiro ao último quadro (nenhum número falso).
    await clearMotionEvents(page);
    const die = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      S.board();
      const p = S.piece(27, '5');
      p.style.borderRadius = '6px';
      const seen = new Set([p.textContent]);
      const t0 = performance.now();
      const h = m.rolarDado(p);
      let frames = 0;
      let turned = 0;
      let on = true;
      const tick = () => {
        if (!on) return;
        frames++;
        seen.add(p.textContent);
        if (getComputedStyle(p).transform !== 'none') turned++;
        requestAnimationFrame(tick);
      };
      tick();
      await h.finished;
      on = false;
      const ms = performance.now() - t0;
      const out = { seen: [...seen], frames, turned, ms: Math.round(ms), still: getComputedStyle(p).transform };
      window.__h = m.rolarDado(p);
      S.at(140);
      return out;
    });
    await shot(page, `008-amostra-rolar-dado-${v}`);
    const dieEnd = await settle();
    const dieEv = await one('rolar-dado');
    record(
      L('rolarDado: gira ≤ 600 ms e só o número do host aparece, desde o primeiro quadro'),
      dieEv.ok && dieEv.total === 560 && die.seen.join() === '5' && die.turned > 0 && die.still === 'none' && clean(dieEnd),
      JSON.stringify({ total: dieEv.total, ...die, dieEnd })
    );

    // revelar: o conteúdo entra no DOM na hora; o fantasma só tem o verso (FR-028).
    await clearMotionEvents(page);
    const rev = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      S.board();
      const p = S.piece(27, '?');
      window.__h = m.revelar(p, () => (p.textContent = '7'));
      const out = { face: p.textContent, ghosts: S.ghosts().map((g) => g.textContent).join('|') };
      S.at(60);
      return out;
    });
    await shot(page, `008-amostra-revelar-${v}`);
    const revEnd = await settle();
    const revEv = await one('revelar');
    record(
      L('revelar: conteúdo no DOM desde o início, fantasma só com o verso, 300 ms'),
      revEv.ok && revEv.evs.length === 1 && revEv.total === 300 && rev.face === '7' && rev.ghosts === '?' && clean(revEnd),
      JSON.stringify({ total: revEv.total, ...rev, revEnd })
    );

    // contarTempo: barra contínua; cancelada, volta aos degraus e retoma do tempo restante.
    const bar = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const b = S.board();
      const el = document.createElement('div');
      el.id = 'amostra-barra';
      el.style.cssText = 'grid-column:1 / -1;width:200px;height:12px;background:var(--accent)';
      b.prepend(el);
      const left0 = S.rect(el).left;
      const w = () => el.getBoundingClientRect().width / 200;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      // Relógio do host adiantado 1 h: vale a diferença `endsAt - now`.
      const total = 8000;
      const t0 = Date.now();
      const now = t0 + 3600000;
      const h = m.contarTempo(el, { endsAt: now + 6000, total, now });
      window.__bar = h;
      const want = () => (6000 - (Date.now() - t0)) / total;
      const samples = [];
      while (Date.now() - t0 < 500) {
        await new Promise((r) => requestAnimationFrame(r));
        samples.push([w(), want()]);
      }
      const out = {
        n: samples.length,
        distinct: new Set(samples.map((s) => s[0].toFixed(4))).size,
        down: samples.every((s, i) => !i || s[0] <= samples[i - 1][0] + 1e-6),
        err: Math.max(...samples.map((s) => Math.abs(s[0] - s[1]))),
        left: Math.abs(S.rect(el).left - left0) < 0.5,
      };
      m.cancelMotion(document);
      out.step = w();
      out.stepWant = Math.ceil((want() * total) / 1000) / 8;
      await wait(1200);
      out.resumed = S.anims().some((a) => a.effect.target === el);
      out.resumedErr = Math.abs(w() - want());
      // Reduzir ligado: degraus; desligado: contínua outra vez, do tempo restante.
      m.setReduceMotion(true);
      out.reduced = [S.anims().length, w(), Math.ceil((want() * total) / 1000) / 8];
      m.setReduceMotion(false);
      out.back = S.anims().some((a) => a.effect.target === el);
      out.backErr = Math.abs(w() - want());
      return out;
    });
    await shot(page, `008-amostra-contar-tempo-${v}`);
    record(L('contarTempo: barra diminui contínua, da esquerda, no tempo do host'), bar.n > 5 && bar.distinct > bar.n / 2 && bar.down && bar.err < 0.02 && bar.left, JSON.stringify(bar));
    record(L('contarTempo cancelada: degrau de 1 s (nunca vazia) e retoma do tempo restante'), near(bar.step, bar.stepWant, 0.01) && bar.resumed && bar.resumedErr < 0.02, JSON.stringify(bar));
    record(L('contarTempo com reduzir ligado e desligado: degrau, depois contínua'), bar.reduced[0] === 0 && near(bar.reduced[1], bar.reduced[2], 0.01) && bar.back && bar.backErr < 0.02, JSON.stringify(bar));

    const ends = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const el = document.getElementById('amostra-barra');
      const w = () => el.getBoundingClientRect().width / 200;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.__bar.stop();
      const a = w();
      await wait(1150);
      const out = { held: a > 0 && a === w(), running: S.anims().length };
      m.contarTempo(el, { endsAt: Date.now() + 300, total: 1000 });
      const seen = [];
      const t0 = Date.now();
      while (Date.now() - t0 < 600) {
        await new Promise((r) => requestAnimationFrame(r));
        seen.push(w());
      }
      out.end = seen.at(-1);
      out.max = Math.max(...seen);
      out.runningEnd = S.anims().length;
      return out;
    });
    record(L('contarTempo: stop() para onde está; no fim fica vazia, sem voltar'), ends.held && ends.running === 0 && ends.end === 0 && ends.max <= 0.32 && ends.runningEnd === 0, JSON.stringify(ends));

    // Tema trocado no meio de destacar: o cartão passa às cores do tema novo sem parar o movimento. O
    // anel usa uma cor da marca, igual nos dois temas; trocar o token no meio prova que ele o segue.
    const tone = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const t = await import('/js/theme.js');
      t.setPreference('dark');
      const card = document.createElement('div');
      card.className = 'match-table';
      card.textContent = 'mesa';
      card.style.cssText = 'position:fixed;left:8px;top:8px;width:200px;height:80px;z-index:61';
      document.body.append(card);
      const ref = document.createElement('i');
      ref.style.color = 'var(--motion-ring)';
      document.body.append(ref);
      const ring = () => getComputedStyle(card, '::after').borderTopColor;
      const token = () => getComputedStyle(ref).color;
      const face = () => `${getComputedStyle(card).color} ${getComputedStyle(card).backgroundColor}`;
      window.__h = m.destacar(card);
      S.at(140);
      const out = { dark: [ring(), token(), face()] };
      t.setPreference('light');
      out.light = [ring(), token(), face()];
      document.documentElement.style.setProperty('--motion-ring', 'var(--ok)');
      out.swapped = [ring(), token()];
      document.documentElement.style.removeProperty('--motion-ring');
      out.running = S.anims().length;
      out.opacity = Number(getComputedStyle(card, '::after').opacity);
      return out;
    });
    await shot(page, `008-amostra-destacar-tema-${v}`);
    record(
      L('tema trocado no meio de destacar usa a cor nova'),
      tone.dark[0] === tone.dark[1] && tone.light[0] === tone.light[1] && tone.dark[2] !== tone.light[2] && tone.swapped[0] === tone.swapped[1] && tone.swapped[0] !== tone.light[0] && tone.running === 2 && tone.opacity > 0,
      JSON.stringify(tone)
    );
  } finally {
    await context.close().catch(() => {});
  }
}

/** Os mesmos movimentos com reduzir ligado: nada roda, estado final na hora; a barra anda em degraus. */
async function amostrasReduzidas(browser, base, vp, how, opts) {
  const v = vpName(vp);
  const L = (t) => `movimento amostras reduzido (${how}) ${v}: ${t}`;
  const { context, page } = await motionPage(browser, base, `movimento amostras reduzido ${how} ${v}`, vp, opts);
  try {
    await page.addInitScript(installSamples);
    await page.goto(`${base}${MOVIMENTO_TEST_PAGE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.central', { timeout: 5000 });
    const r = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const b = S.board();
      const slid = S.piece(0);
      const from = S.rect(slid);
      b.children[7].append(slid);
      const fell = S.piece(48);
      const flipped = Array.from({ length: 8 }, (_, i) => S.piece(24 + i, 'A'));
      const taken = S.piece(16);
      const die = S.piece(17, '5');
      const card = S.piece(18, '?');
      let faces = 0;
      const all = [
        m.deslocar(slid, from, { cells: 7 }),
        m.cair(fell, { rows: 6 }),
        m.virar(flipped, () => {
          faces++;
          for (const p of flipped) p.textContent = 'B';
        }),
        m.capturar(taken),
        m.rolarDado(die),
        m.revelar(card, () => (card.textContent = '7')),
      ];
      const out = {
        running: document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.id || a.animationName),
        ghosts: S.ghosts().length,
        faces,
        text: [flipped.map((p) => p.textContent).join(''), die.textContent, card.textContent].join(','),
        gone: !taken.isConnected,
        natural: [slid, fell, die, card, ...flipped].every((p) => {
          const c = getComputedStyle(p);
          const a = S.rect(p);
          const q = S.rect(p.parentElement);
          return c.transform === 'none' && c.opacity === '1' && Math.abs(a.left - q.left) < 1 && Math.abs(a.top - q.top) < 1;
        }),
      };
      await Promise.all(all.map((h) => h.finished));
      return out;
    });
    await shot(page, `008-amostra-reduzido-${how === 'aparelho' ? 'aparelho' : 'app'}-${v}`);
    const bar = await page.evaluate(async () => {
      const S = window.__amostra;
      const m = await S.lib();
      const el = document.createElement('div');
      el.style.cssText = 'grid-column:1 / -1;width:200px;height:12px;background:var(--accent)';
      S.board().prepend(el);
      const t0 = Date.now();
      const h = m.contarTempo(el, { endsAt: t0 + 2500, total: 5000 });
      const changes = [];
      while (Date.now() - t0 < 2800) {
        const w = Math.round((el.getBoundingClientRect().width / 200) * 100) / 100;
        if (!changes.length || changes.at(-1)[0] !== w) changes.push([w, Date.now() - t0]);
        await new Promise((r) => requestAnimationFrame(r));
      }
      h.stop();
      return { changes, running: S.anims().length };
    });
    const evs = await motionEvents(page);
    record(
      L('nada roda e o estado final está visível'),
      !r.running.length && r.ghosts === 0 && r.faces === 1 && r.text === 'BBBBBBBB,5,7' && r.gone && r.natural && !evs.length,
      JSON.stringify({ ...r, events: evs.length })
    );
    // 2,5 s de 5 s: "3 s" → "2 s" → "1 s" → vazia só no fim.
    const wantAt = [0, 500, 1500, 2500];
    record(
      L('contarTempo em degraus de 1 s, vazia só no fim'),
      bar.running === 0 && bar.changes.map((c) => c[0]).join() === '0.6,0.4,0.2,0' && bar.changes.every((c, i) => c[1] >= wantAt[i] - 5 && c[1] < wantAt[i] + 250),
      JSON.stringify(bar)
    );
  } finally {
    await context.close().catch(() => {});
  }
}

async function movimentoAmostras(browser, base, vp) {
  await amostrasLigadas(browser, base, vp);
  for (const [how, opts] of REDUZIR_MODOS) await amostrasReduzidas(browser, base, vp, how, opts);
}

// ---------- T039: quadros (indicativo de SC-006) ----------

/** CPU da página medida: 4× mais lenta (CDP), para lembrar um Android intermediário. */
const QUADROS_CPU = 4;
const QUADROS_MIN_FPS = 55;
const QUADROS_MAX_MS = 100;

/** Roda NA PÁGINA: guarda o instante de cada quadro em \`window.__frames\`. */
function installFrameMeter() {
  if (window.__frames) return;
  window.__frames = [];
  const tick = (t) => {
    window.__frames.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Roda NA PÁGINA: intervalos entre quadros enquanto os movimentos de \`moments\` rodaram, do quadro em
 * que a troca foi pintada (inclui o trabalho de montar a tela) até o fim do último.
 */
function framesDuring(moments) {
  const evs = (window.__motion || []).filter((e) => moments.includes(e.moment));
  if (!evs.length) return [];
  const from = Math.min(...evs.map((e) => e.t));
  const to = Math.max(...evs.map((e) => e.t + (e.delay || 0) + e.duration));
  const f = window.__frames;
  const out = [];
  for (let i = 1; i < f.length; i++) if (f[i] > from && f[i - 1] < to) out.push(f[i] - f[i - 1]);
  return out;
}

/**
 * Central (avançar/voltar), sorteio do Bingo, jogada e linha vencedora do Jogo da Velha com a CPU
 * desacelerada: média ≥ 55 quadros/s e nenhum intervalo > 100 ms. Cada momento é repetido e a média
 * vale para o conjunto (uma transição de 280 ms tem só ~17 quadros).
 */
async function movimentoQuadros(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento quadros ${v} (CPU ${QUADROS_CPU}×): ${s}`;
  const samples = new Map();
  const slow = async ({ context, page }) => {
    await page.evaluate(installFrameMeter);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: QUADROS_CPU });
    return () => cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
  };
  const take = async (what, page, moments) => {
    const list = await page.evaluate(framesDuring, moments);
    samples.set(what, [...(samples.get(what) || []), list]);
  };
  const report = (what, want) => {
    const runs = (samples.get(what) || []).filter((r) => r.length);
    const all = runs.flat();
    const fps = all.length ? (1000 * all.length) / all.reduce((a, b) => a + b, 0) : 0;
    const max = all.length ? Math.max(...all) : Infinity;
    record(
      L(`${what}: média ≥ ${QUADROS_MIN_FPS} quadros/s, nenhum intervalo > ${QUADROS_MAX_MS} ms`),
      runs.length >= want && fps >= QUADROS_MIN_FPS && max <= QUADROS_MAX_MS,
      `${fps.toFixed(1)} quadros/s, maior intervalo ${max.toFixed(1)} ms, ${all.length} quadros em ${runs.length} amostra(s)`
    );
  };

  const central = await motionPage(browser, base, `movimento quadros central ${v}`, vp);
  try {
    const { page } = central;
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#create-room', { timeout: 5000 });
    await slow(central);
    await sleep(800);
    for (let i = 0; i < 4; i++) {
      for (const [what, moments, act] of [
        ['avançar', ['central-avancar', 'central-lista-jogos'], () => document.getElementById('create-room').click()],
        ['voltar', ['central-voltar'], () => history.back()],
      ]) {
        await clearMotionEvents(page);
        await page.evaluate(act);
        await sleep(800);
        await take(what, page, moments);
      }
    }
    report('avançar', 4);
    report('voltar', 4);
  } finally {
    await central.context.close().catch(() => {});
  }

  const room = await openRoom(browser, base, vp, `movimento quadros sala ${v}`);
  const host = room.host.page;
  const pages = room.players.map((p) => p.page);
  try {
    // Uma página lenta por vez: o que se mede é o aparelho, não o computador com 3 telas lentas.
    await hostStartGame(host, 'Bingo');
    await pages[0].waitForSelector('.bingo-player', { timeout: 5000 });
    const draw = host.getByRole('button', { name: /Sortear número/ });
    await draw.click();
    await sleep(700);
    for (const [who, x] of [
      ['host', room.host],
      ['jogador', room.players[0]],
    ]) {
      const restore = await slow(x);
      await sleep(500);
      for (let i = 0; i < 4; i++) {
        await clearMotionEvents(x.page);
        await draw.click();
        await sleep(900);
        await take(`sorteio do Bingo (${who})`, x.page, ['bingo-sorteio', 'bingo-historico']);
      }
      await restore();
      report(`sorteio do Bingo (${who})`, 4);
    }
    await endAnyGame(host);

    await slow(room.players[0]);
    for (let round = 0; round < 3; round++) {
      await hostStartGame(host, 'Jogo da Velha');
      await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
      await pages[0].waitForSelector('.velha-board', { timeout: 5000 });
      await sleep(900);
      for (const cell of [0, 3, 1, 4, 2]) {
        await clearMotionEvents(pages[0]);
        for (const p of pages) {
          const c = p.locator(`${MINE_PLAYABLE} .velha-cell[data-cell="${cell}"]`);
          if (!(await c.count())) continue;
          await c.click();
          break;
        }
        await sleep(1000);
        if (cell === 2) await take('linha vencedora', pages[0], ['turno-jogada', 'turno-linha-vencedora']);
        else await take('jogada', pages[0], ['turno-jogada', 'turno-sua-vez']);
      }
      await endAnyGame(host);
    }
    report('jogada', 12);
    report('linha vencedora', 3);
  } finally {
    await room.close();
  }
}

/** "Reduzir animações" ligada na central chega à sala (outra origem no app) em `#motion=reduce`. */
async function movimentoEntrarReduzido(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento entrar reduzido ${v}: ${s}`;
  const read = (page) => page.evaluate(() => ({ motion: document.documentElement.dataset.motion, key: localStorage.getItem('juntaai.reduceMotion'), url: location.search + location.hash }));
  const { context, page } = await motionPage(browser, base, `movimento entrar reduzido ${v}`, vp, {});
  try {
    await page.goto(`${base}/?app=1#motion=reduce`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('form input', { timeout: 5000 });
    const s = await read(page);
    const pref = await page.evaluate(async () => (await import('/js/motion.js')).reduceMotionPref().app);
    record(L('#motion=reduce vale, fica gravado e sai da URL'), s.motion === 'reduce' && s.key === '1' && s.url === '' && pref, JSON.stringify({ ...s, pref }));
    await page.evaluate(async () => (await import('/js/motion.js')).setReduceMotion(false));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('form input', { timeout: 5000 });
    const off = await read(page);
    record(L('desligada na sala: recarregar não religa'), off.motion === 'full' && off.key === null, JSON.stringify(off));
  } finally {
    await context.close().catch(() => {});
  }
  // Central do app: tocar numa sala leva a opção ligada.
  const app = await motionPage(browser, base, `movimento entrar app ${v}`, vp, { app: true, appReduce: true });
  try {
    await openJoin(app.page, base);
    await app.page.locator('.room-card', { hasText: /lobby|em andamento/ }).first().waitFor({ timeout: 6000 });
    const went = app.page.waitForRequest((r) => r.isNavigationRequest() && /[?&]app=1/.test(r.url()), { timeout: 5000 }).catch(() => null);
    await app.context.route(/[?&]app=1/, (route) => route.fulfill({ contentType: 'text/html', body: '<title>sala</title>' }));
    await app.page.locator('.room-card', { hasText: /lobby|em andamento/ }).first().click();
    const req = await went;
    await app.page.waitForURL(/[?&]app=1/, { timeout: 5000 }).catch(() => {});
    record(L('tocar numa sala no app: URL com #motion=reduce, fora do que vai para a rede'), /#motion=reduce$/.test(app.page.url()) && Boolean(req) && !/motion/.test(new URL(req.url()).search), new URL(app.page.url()).hash);
  } finally {
    await app.context.close().catch(() => {});
  }
}

/** Host em "Jogar também" que faz BINGO!: uma celebração no próprio aparelho, que fecha em 3 s. */
async function movimentoHostVence(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `movimento host vence ${v}: ${s}`;
  const room = await openRoom(browser, base, vp, `movimento host vence ${v}`, {}, []);
  const host = room.host.page;
  try {
    await host.getByRole('button', { name: 'Jogar também' }).first().click();
    await host.locator('.modal form input').first().fill('Hostina');
    await host.getByRole('button', { name: 'Entrar no jogo' }).click();
    await host.waitForSelector('.modal-overlay', { state: 'detached', timeout: 4000 }); // janela e fantasma dela
    await hostStartGame(host, 'Bingo', async (p) => {
      const auto = p.locator('.modal label', { hasText: 'Marcar números automaticamente' }).locator('input');
      if (await auto.count()) await auto.check().catch(() => {});
    });
    // Cliques pelo DOM: em tela estreita o painel e a jogada ficam em abas.
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      await host.evaluate(() => document.querySelector('.draw-panel button.primary').click());
      await sleep(90);
      ready = (await host.locator('.host-play-pane .bingo-btn.ready').count()) > 0;
    }
    await host.evaluate(() => document.querySelector('.host-play-pane .bingo-btn').click());
    await host.waitForSelector('body > .motion-celebrate', { timeout: 3000 }).catch(() => {});
    const n = await host.locator('.motion-celebrate').count();
    await host.waitForSelector('.motion-celebrate', { state: 'detached', timeout: 3300 }).catch(() => {});
    const after = await host.locator('.motion-celebrate').count();
    record(L('uma celebração no body, fechada em ≤ 3 s'), ready && n === 1 && after === 0 && (await namedEvents(host, 'bingo-vitoria', 'comemorar')).length > 0, JSON.stringify({ ready, n, after }));
    await endAnyGame(host);
    await hostCleanLobby(host);
  } finally {
    await room.close();
  }
}

/** Passos da suíte `movimento` (as histórias acrescentam os seus). */
const MOVIMENTO_PASSOS = [movimentoBiblioteca, movimentoSala, movimentoCentral, movimentoCentralApp, movimentoBingo, movimentoHostVence, movimentoVelha, movimentoMesas, movimentoEntrarReduzido, movimentoReduzido, movimentoLobby, movimentoAmostras, movimentoQuadros];

async function movimento(browser, base) {
  const list = arg('vp') ? viewports : MOVIMENTO_VIEWPORTS;
  const passos = arg('passos') ? new Set(String(arg('passos')).split(',').map((x) => x.trim())) : null;
  for (const vp of list) {
    for (const step of MOVIMENTO_PASSOS) {
      if (passos && !passos.has(step.name)) continue;
      try {
        await step(browser, base, vp);
      } catch (err) {
        record(`movimento ${step.name} ${vpName(vp)}: execução`, false, err.message.split('\n')[0]);
      }
    }
  }
}

suites.movimento = movimento;

/** Catálogo de momentos (para os passos das histórias): `MOMENTS` de motion-core.js. */
export { MOMENTS };

// ---------- suíte `quatro` (feature 009): specs/009-quatro-em-linha/quickstart.md › 2 e 3 ----------

/** Grade do próprio jogador (nunca a da mesa assistida). */
const QUATRO_MINE = '.match-table:not(.watching) .quatro-board';

/** Roda NA PÁGINA: peças da grade `sel`, linha a linha de cima para baixo (L, A ou "."). */
function quatroGrid(sel) {
  const board = document.querySelector(sel);
  if (!board) return null;
  const cols = [...board.querySelectorAll('.quatro-col')].map((c) => [...c.querySelectorAll('.quatro-cell')]);
  return [0, 1, 2, 3, 4, 5].map((r) => cols.map((c) => (c[r].querySelector('.piece-a') ? 'L' : c[r].querySelector('.piece-b') ? 'A' : '.')).join(''));
}

/**
 * Roda NA PÁGINA: medidas da grade `sel`. Colunas ≥ 44 px, dentro da janela e da altura inteira da
 * grade (alvo de toque), sem vão entre elas; peças redondas e dentro da casa.
 */
function quatroMeasure(sel) {
  const board = document.querySelector(sel);
  if (!board) return { pass: false, detail: 'sem grade' };
  const vw = document.documentElement.clientWidth;
  const br = board.getBoundingClientRect();
  const cols = [...board.querySelectorAll('.quatro-col')].map((c) => c.getBoundingClientRect());
  const cells = [...board.querySelectorAll('.quatro-cell')].map((c) => c.getBoundingClientRect());
  const min = Math.min(...cols.map((c) => c.width));
  const gap = Math.max(...cols.slice(1).map((c, i) => Math.abs(c.left - cols[i].right)));
  const inside = cols.every((c) => c.left >= -0.5 && c.right <= vw + 0.5);
  const tall = cols.every((c) => br.height - c.height <= 11);
  const round = [...board.querySelectorAll('.quatro-piece')].every((p) => {
    const r = p.getBoundingClientRect();
    const c = p.parentElement.getBoundingClientRect();
    return r.width > 8 && Math.abs(r.width - r.height) < 1 && r.left >= c.left && r.right <= c.right && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5;
  });
  return {
    pass: cols.length === 7 && cells.length === 42 && min >= 44 - 0.01 && gap < 0.6 && inside && tall && round,
    detail: `coluna ${min.toFixed(1)}px, casa ${cells[0].width.toFixed(1)}×${cells[0].height.toFixed(1)}, grade ${Math.round(br.width)}×${Math.round(br.height)}${inside ? '' : ', fora da janela'}${gap < 0.6 ? '' : `, vão ${gap}`}${tall ? '' : ', coluna baixa'}${round ? '' : ', peça fora do formato'}`,
  };
}

/** Roda NA PÁGINA: peça × casa ≥ 3:1, as duas cores diferentes e o anel da amarela na cor da casa. */
function quatroColors(sel) {
  const rgb = (s) => (String(s).match(/[\d.]+/g) || []).map(Number);
  const lum = (s) => {
    const f = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    const c = rgb(s);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const one = (cls) => {
    const p = document.querySelector(`${sel} .${cls}`);
    if (!p) return null;
    const cs = getComputedStyle(p);
    return { color: cs.backgroundColor, image: cs.backgroundImage, cell: getComputedStyle(p.parentElement, '::before').backgroundColor };
  };
  const a = one('piece-a');
  const b = one('piece-b');
  if (!a || !b) return { pass: false, detail: 'faltam peças' };
  const [ra, rb] = [ratio(a.color, a.cell), ratio(b.color, b.cell)];
  const ring = b.image.includes('radial-gradient') && b.image.includes(getComputedStyle(document.querySelector(`${sel} .quatro-cell:not(.win)`), '::before').backgroundColor);
  return { pass: ra >= 3 && rb >= 3 && a.color !== b.color && a.image === 'none' && ring, detail: `laranja ${ra.toFixed(2)}:1, amarela ${rb.toFixed(2)}:1, anel ${ring}` };
}

/** Quem está na vez (entre `pages`) joga na coluna `col`; espera a vez passar ou a partida acabar. */
async function quatroDrop(pages, col) {
  for (let i = 0; i < 60; i++) {
    for (const p of pages) {
      const btn = p.locator(`${QUATRO_MINE}.playable .quatro-col[data-col="${col}"]:not([disabled])`);
      if (!(await btn.count())) continue;
      await btn.click();
      await p.waitForFunction((s) => !document.querySelector(`${s} .quatro-piece.pending`), QUATRO_MINE, { timeout: 4000 });
      return p;
    }
    await sleep(50);
  }
  throw new Error(`ninguém pôde jogar na coluna ${col + 1}`);
}

/** Celulares deitados entre 760 e 900 px de largura: só para `quatroLayout`. */
const QUATRO_EXTRA = [
  { width: 780, height: 360 },
  { width: 844, height: 390 },
];
/** Apelidos no limite de 20 caracteres (host e jogador). */
const QUATRO_LONG = ['Hostina Vasconcellos', 'Maximiliano Teixeira'];

/**
 * Roda NA PÁGINA, no cartão de mesa `sel`: grade, assentos e resultado dentro do cartão (a grade em
 * pé pode ir até a borda da janela); rótulo "Laranja"/"Amarelo" inteiro e sem nada por cima.
 */
function quatroCard(sel) {
  const card = document.querySelector(sel);
  if (!card) return { pass: false, detail: 'sem mesa' };
  const bad = [];
  const cr = card.getBoundingClientRect();
  const b = card.querySelector('.quatro-board').getBoundingClientRect();
  if (b.left < -0.5 || b.right > document.documentElement.clientWidth + 0.5) bad.push(`grade ${b.left.toFixed(1)}–${b.right.toFixed(1)}`);
  for (const n of card.querySelectorAll('.match-seats, .match-seat, .match-turn')) {
    const r = n.getBoundingClientRect();
    if (r.left < cr.left - 0.5 || r.right > cr.right + 0.5) bad.push(`${n.className} fora do cartão`);
  }
  const seats = [...card.querySelectorAll('.match-seat')];
  for (const seat of seats) {
    if (seat.scrollWidth > seat.clientWidth) bad.push(`assento ${seat.scrollWidth}/${seat.clientWidth}`);
    const label = seat.querySelector('.match-seat-label');
    if (label.scrollWidth > label.clientWidth) bad.push(`rótulo ${label.scrollWidth}/${label.clientWidth}`);
    const lr = label.getBoundingClientRect();
    for (const n of seat.children) {
      const r = n.getBoundingClientRect();
      if (n !== label && r.width && r.left < lr.right - 0.5 && r.top < lr.bottom - 0.5) bad.push(`${n.className} sobre o rótulo`);
    }
  }
  return { pass: seats.length === 2 && !bad.length, detail: bad.join('; ') || seats.map((x) => `${Math.round(x.getBoundingClientRect().width)}px`).join('/') };
}

/** Layout (SC-006) do jogador e de "Minha jogada" do host, numa partida entre os dois. */
async function quatroLayout(browser, base, vp) {
  const v = vpName(vp);
  const H = await newPage(browser, base, `quatro host ${v}`, vp, { name: QUATRO_LONG[0] });
  const P = await newPage(browser, base, `quatro jogador ${v}`, vp, { name: QUATRO_LONG[1] });
  const page = H.page;
  const pl = P.page;
  try {
    await TEMA_TELAS.host(page, base);
    await hostCleanLobby(page);
    await playerJoin(pl, base, QUATRO_LONG[1]);
    await hostStartGame(page, 'Quatro em Linha');
    await page.locator('.gamebar button', { hasText: /Jogar também/ }).or(page.locator('.gamebar button[aria-label="Jogar também"]')).first().click();
    await page.locator('.modal-overlay:not(.motion-ghost) button[type=submit]').click();
    await page.waitForFunction(() => document.querySelector('.host-split.playing'), null, { timeout: 5000 });
    await sleep(700);
    const side = vp.width >= 1100;
    if (!side) await page.locator('#host-tab-panel').click();
    await page.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await pl.waitForSelector(QUATRO_MINE, { timeout: 5000 });
    await page.waitForSelector('.host-pane .quatro-board', { timeout: 5000 });
    let r = await checkNoHorizontalOverflow(page);
    record(`quatro painel ${v}: sem estouro horizontal`, r.pass, r.detail);
    r = await page.locator('.host-pane').evaluate((n) => ({ pass: n.scrollWidth <= n.clientWidth + 1, detail: `${n.scrollWidth}/${n.clientWidth}` }));
    record(`quatro painel ${v}: .host-pane sem estouro horizontal`, r.pass, r.detail);
    r = await page.evaluate(() => {
      const b = document.querySelector('.host-pane .quatro-board');
      return getComputedStyle(b).pointerEvents === 'none' && [...b.querySelectorAll('.quatro-col')].every((c) => c.disabled);
    });
    record(`quatro painel ${v}: miniatura não tocável`, r);
    await page.locator('.host-pane .quatro-board').scrollIntoViewIfNeeded();
    await shot(page, `009-painel-${v}`);
    if (!side) await page.locator('#host-tab-play').click();

    const both = [page, pl];
    for (const col of [3, 3, 2, 3, 6]) await quatroDrop(both, col);
    await sleep(600);
    const places = [
      ['jogador', pl, ''],
      ['minha jogada', page, '.host-play-pane '],
    ];
    const toTop = (p) =>
      p.evaluate(() => {
        window.scrollTo(0, 0);
        const pane = document.querySelector('.host-play-pane');
        if (pane) pane.scrollTop = 0;
      });
    /** Rótulos, nomes e grade no cartão de `places`; com `panel`, também na miniatura do host. */
    const cardChecks = async (moment, list = places, panel = true) => {
      for (const [who, p, scope] of list) {
        r = await p.evaluate(quatroCard, `${scope}.match-ui.is-player .match-table:not(.watching)`);
        record(`quatro ${who} ${moment} ${v}: assentos com rótulo inteiro, dentro do cartão`, r.pass, r.detail);
      }
      if (!panel) return;
      if (!side) await page.locator('#host-tab-panel').click();
      await page.waitForSelector('.host-pane .quatro-board', { state: 'visible', timeout: 3000 });
      await sleep(400);
      r = await page.evaluate(quatroCard, '.host-pane .match-table');
      record(`quatro painel ${moment} ${v}: assentos com rótulo inteiro, dentro do cartão`, r.pass, r.detail);
      await page.locator('.host-pane .match-table').first().scrollIntoViewIfNeeded();
      await shot(page, `009-painel-${moment}-${v}`);
      if (!side) await page.locator('#host-tab-play').click();
      await sleep(400);
    };
    /** Celular deitado: o botão de revanche inteiro na tela, sem rolar. */
    const rematchVisible = async (moment, name, list = places) => {
      if (!isLS(vp)) return;
      for (const [who, p, scope] of list) {
        await toTop(p);
        await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => {});
        const btn = p.locator(`${scope}.match-table:not(.watching) .match-table-actions button`, { hasText: name });
        r = (await btn.count()) ? await btn.first().evaluate(fullyVisibleInPage) : { pass: false, detail: 'ausente' };
        record(`quatro ${who} ${moment} ${v}: botão de revanche visível sem rolar (LS)`, r.pass, r.detail);
      }
    };
    const checks = async (moment) => {
      for (const [who, p, scope] of places) {
        const L = (s) => `quatro ${who} ${moment} ${v}: ${s}`;
        const board = `${scope}${QUATRO_MINE}`;
        await toTop(p);
        // Avisos de passagem cobririam a grade.
        await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => {});
        // Em pé, "Minha jogada" (abaixo da barra do jogo e das abas) e o resultado com mascote e botões
        // podem passar da dobra: basta a grade caber inteira depois de rolar.
        if (!isLS(vp) && (scope || moment === 'vitoria')) await p.locator(board).scrollIntoViewIfNeeded();
        r = await p.evaluate(quatroMeasure, board);
        record(L('7 colunas ≥ 44 px, na altura da grade'), r.pass, r.detail);
        r = await p.locator(board).evaluate(fullyVisibleInPage);
        record(L('grade inteira visível'), r.pass, r.detail);
        await commonChecks(p, L('página'), vp);
        if (scope) {
          r = await p.locator('.host-play-pane').evaluate((n) => ({ pass: n.scrollWidth <= n.clientWidth + 1, detail: `${n.scrollWidth}/${n.clientWidth}` }));
          record(L('área sem estouro horizontal'), r.pass, r.detail);
        }
        if (isLS(vp)) {
          r = await checkTogether(p, board, `${scope}.match-table:not(.watching) .match-turn`);
          record(L('grade e indicador de vez juntos sem rolar (LS)'), r.pass, r.detail);
          r = await checkTableCard(p, scope.trim() || '.match-ui');
          record(L('cartão da mesa sem cortes (LS)'), r.pass, r.detail);
        }
        const small = await p.evaluate((s) => {
          const bad = [...document.querySelectorAll(`${s}.match-ui button:not(.quatro-col)`)].map((b) => b.getBoundingClientRect()).filter((b) => b.width && (b.width < 43.5 || b.height < 43.5));
          return bad.map((b) => `${Math.round(b.width)}×${Math.round(b.height)}`);
        }, scope);
        record(L('botões fora da grade ≥ 44 px'), small.length === 0, small.join(', '));
        r = await p.evaluate(quatroColors, board);
        record(L('peças ≥ 3:1 e com marca de forma'), r.pass, r.detail);
        await shot(p, `009-${who.replace(' ', '-')}-${moment}-${v}`);
      }
    };
    await checks('vez');
    await cardChecks('vez');
    // Laranja junta as colunas 3 a 7 na última linha: uma linha de cinco.
    let winner = null;
    for (const col of [6, 4, 6, 5]) winner = await quatroDrop(both, col);
    await sleep(1200);
    const wins = [];
    for (const [, p, scope] of places) wins.push(await p.locator(`${scope}${QUATRO_MINE} .quatro-cell.win`).count());
    record(`quatro ${v}: 5 casas vencedoras nos dois aparelhos (linha de 5)`, wins.every((n) => n === 5), wins.join('/'));
    await checks('vitoria');
    await cardChecks('vitoria');
    await rematchVisible('vitoria', /^Revanche$/);

    // Revanche pedida por quem perdeu: o vencedor vê "Aceitar revanche de…". Nela quem começa troca,
    // e a mesma sequência dá a vitória ao outro: os dois aparelhos passam pelos dois resultados.
    const [won, lost] = places[0][1] === winner ? places : [places[1], places[0]];
    const actions = ([, p, scope]) => p.locator(`${scope}.match-table:not(.watching) .match-table-actions button`);
    await actions(lost).filter({ hasText: /^Revanche$/ }).click();
    await actions(won).filter({ hasText: /Aceitar revanche/ }).waitFor({ timeout: 3000 });
    await rematchVisible('pedido de revanche', /Aceitar revanche/, [won]);
    await actions(won).filter({ hasText: /Aceitar revanche/ }).click();
    await sleep(900);
    for (const col of [3, 3, 2, 3, 6, 6, 4, 6, 5]) winner = await quatroDrop(both, col);
    await sleep(1200);
    record(`quatro ${v}: na revanche vence o outro aparelho`, winner === lost[1]);
    await cardChecks('segunda vitoria', places, false);
    await rematchVisible('segunda vitoria', /^Revanche$/);
    await shot(winner, `009-segunda-vitoria-${v}`);
    await actions(won).filter({ hasText: /^Revanche$/ }).click();
    await actions(lost).filter({ hasText: /Aceitar revanche/ }).waitFor({ timeout: 3000 });
    await rematchVisible('segundo pedido de revanche', /Aceitar revanche/, [lost]);

    // O jogador fecha a página: "desconectado" no cartão de "Minha jogada" e no painel.
    await pl.goto('about:blank');
    await page.waitForSelector('.host-play-pane .match-seat.away', { timeout: 15000 });
    await cardChecks('desconectado', [places[1]]);
    await endAnyGame(page);
  } finally {
    await H.context.close();
    await P.context.close();
  }
}

/** Partida completa: gravidade, recusas, anúncios, movimento, revanche, empate e "quem ganha fica". */
async function quatroPartida(browser, base, vp, opts = {}) {
  const v = vpName(vp);
  const still = opts.reducedMotion === 'reduce' || Boolean(opts.appReduce);
  const L = (s) => `quatro partida${opts.appReduce ? ' (reduzir no app)' : still ? ' (reduzir no sistema)' : ''} ${v}: ${s}`;
  const t0 = Date.now();
  const room = await openRoom(browser, base, vp, `quatro partida ${v}`, opts, ['Ana', 'Bia', 'Caio']);
  const host = room.host.page;
  const people = room.players.map((p) => p.page);
  const pages = [host, ...people];
  const falls = async (p) => (await motionEvents(p)).filter((e) => e.name === 'cair');
  try {
    await hostStartGame(host, 'Quatro em Linha');
    await host.locator('.host-pane').getByRole('button', { name: 'Começar rodada' }).click();
    await sleep(900);
    const seated = [];
    let spec = null;
    for (const p of people) {
      if (await p.locator(QUATRO_MINE).count()) seated.push(p);
      else spec = p;
    }
    record(L('uma mesa e um espectador'), seated.length === 2 && Boolean(spec));
    const starter = (await seated[0].locator(`${QUATRO_MINE}.playable`).count()) ? seated[0] : seated[1];
    const other = seated.find((p) => p !== starter);
    const label = await starter.locator('.match-turn').first().innerText();
    record(L('Laranja começa e vê a própria cor'), /Sua vez \(Laranja\)/.test(label), label);
    const off = await other.locator(`${QUATRO_MINE} .quatro-col:not([disabled])`).count();
    record(L('fora da vez: nenhuma coluna tocável'), off === 0, `${off}`);

    // Espectador volta à lista e abre a mesa com a partida em andamento: grade atual, parada.
    await quatroDrop(seated, 3);
    await sleep(600);
    record(L('primeira jogada em menos de 1 min (SC-005)'), Date.now() - t0 < 60000, `${Date.now() - t0} ms`);
    if (await spec.locator('.match-table.watching').count()) await spec.getByRole('button', { name: 'Ver todas as mesas' }).first().click();
    await spec.waitForSelector('.match-table.watching', { state: 'detached', timeout: 3000 });
    await clearMotionEvents(spec);
    await spec.getByRole('button', { name: 'Assistir' }).first().click();
    await spec.waitForSelector('.match-table.watching .quatro-board', { timeout: 3000 });
    await sleep(500);
    record(L('espectador no meio da partida: estado atual sem movimento'), (await falls(spec)).length === 0 && (await spec.locator('.quatro-cell.placed').count()) === 0 && (await spec.evaluate(quatroGrid, '.match-table.watching .quatro-board'))[5] === '...L...');

    // Toque duplo do segundo jogador: uma jogada só, em cima da peça do primeiro; todos veem cair.
    await clearAllMotion(pages);
    await other.evaluate((s) => {
      const btn = document.querySelector(`${s} .quatro-col[data-col="3"]`);
      btn.click();
      btn.click();
    }, QUATRO_MINE);
    await sleep(700);
    const want = ['.......', '.......', '.......', '.......', '...A...', '...L...'];
    for (const [p, sel] of [[starter, QUATRO_MINE], [other, QUATRO_MINE], [spec, '.match-table.watching .quatro-board'], [host, '.host-pane .quatro-board']]) {
      const ev = await falls(p);
      record(L(`gravidade e toque duplo = uma jogada (${sel.slice(0, 22)})`), JSON.stringify(await p.evaluate(quatroGrid, sel)) === JSON.stringify(want) && ev.length === (still ? 0 : 1) && ev.every((e) => e.duration <= 500), ev.map((e) => `cair ${e.duration} ms`).join(', '));
    }
    const live = await starter.locator(`${QUATRO_MINE} .quatro-live`).textContent();
    record(L('leitor de tela anuncia a jogada do adversário'), live === 'Amarelo jogou na coluna 4, linha 2 de baixo para cima.', live);
    const names = await starter.locator(`${QUATRO_MINE} .quatro-col`).evaluateAll((n) => n.map((x) => x.getAttribute('aria-label')));
    record(L('rótulo das colunas'), names[3] === 'Coluna 4, 4 casas livres' && names[0] === 'Coluna 1, 6 casas livres', names.join('; '));

    // Reabrir no meio da partida: nada cai.
    await reopen(other);
    await other.waitForSelector(QUATRO_MINE, { timeout: 6000 });
    await sleep(700);
    record(L('reabrir a página: nada cai'), (await falls(other)).length === 0 && JSON.stringify(await other.evaluate(quatroGrid, QUATRO_MINE)) === JSON.stringify(want));

    // Coluna cheia: inativa na tela e, por pedido direto, recusada com a mensagem.
    let sent = null;
    const spy = (req) => {
      if (/\/api\/action$/.test(req.url()) && req.method() === 'POST') {
        const body = req.postDataJSON();
        if (body.type === 'move') sent = body;
      }
    };
    starter.on('request', spy);
    for (const col of [3, 3, 3, 3]) await quatroDrop(seated, col);
    starter.off('request', spy);
    await sleep(300);
    const full = await starter.evaluate((s) => {
      const b = document.querySelector(`${s} .quatro-col[data-col="3"]`);
      return { off: b.disabled, label: b.getAttribute('aria-label'), others: document.querySelectorAll(`${s} .quatro-col:not([disabled])`).length };
    }, QUATRO_MINE);
    record(L('coluna cheia inativa; as outras seguem tocáveis'), full.off && full.others === 6 && full.label === 'Coluna 4, cheia', JSON.stringify(full));
    const gridBefore = JSON.stringify(await starter.evaluate(quatroGrid, QUATRO_MINE));
    const refused = await starter.evaluate(async (body) => {
      const res = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, error: (await res.json()).error };
    }, { ...sent, payload: { ...sent.payload, move: { col: 3 } } });
    await sleep(300);
    const gridAfter = JSON.stringify(await starter.evaluate(quatroGrid, QUATRO_MINE));
    record(
      L('coluna cheia por pedido direto: recusada, grade e vez iguais'),
      refused.status === 400 && refused.error === 'Coluna cheia.' && gridBefore === gridAfter && (await starter.locator(`${QUATRO_MINE}.playable`).count()) === 1,
      JSON.stringify(refused)
    );

    // Diagonal do Amarelo (colunas 4 a 7, descendo): destaque, motivo em todos e mascote no vencedor.
    for (const col of [5, 5, 4, 6, 4]) await quatroDrop(seated, col);
    await sleep(500);
    await clearAllMotion(pages);
    await quatroDrop(seated, 4);
    await sleep(1300);
    for (const [who, p, sel, text] of [
      ['vencedor', other, QUATRO_MINE, /^Você venceu! Quatro em linha\.$/],
      ['perdedor', starter, QUATRO_MINE, /^Você perdeu\. Quatro em linha\.$/],
      ['host', host, '.host-pane .quatro-board', /^\S+ venceu \(Amarelo\)\. Quatro em linha\.$/],
    ]) {
      const r = await p.evaluate((s) => {
        const b = document.querySelector(s);
        const card = b.closest('.match-table');
        const dim = b.querySelector('.quatro-cell:not(.win) .quatro-piece');
        return { wins: b.querySelectorAll('.quatro-cell.win .piece-b').length, dim: Number(getComputedStyle(dim).opacity), text: card.querySelector('.match-turn').innerText.trim(), live: b.querySelector('.quatro-live').textContent, mascot: card.querySelectorAll('.match-win-mascot.pose-comemorando').length };
      }, sel);
      record(L(`diagonal destacada e motivo no texto (${who})`), r.wins === 4 && r.dim < 0.5 && text.test(r.text) && r.live.endsWith(r.text), JSON.stringify(r));
      record(L(`mascote comemorando só no vencedor (${who})`), r.mascot === (p === other ? 1 : 0));
      const evs = await namedEvents(p, 'turno-linha-vencedora', 'destacar');
      const end = evs.length ? Math.max(...evs.map((e) => e.t + e.delay + e.duration)) - Math.min(...evs.map((e) => e.t)) : 0;
      record(L(`destaque em sequência ≤ 600 ms (${who})`), evs.length === (still ? 0 : 4) && end <= 602 && evs.every(withinLimit), `${evs.length} evento(s), fim ${Math.round(end)} ms`);
    }
    const listed = await spec.locator('.match-list').innerText().catch(() => '');
    record(L('lista do espectador com o motivo'), /venceu \(Amarelo\)\. Quatro em linha\./.test(listed), listed.replace(/\s+/g, ' ').slice(0, 80));
    await shot(other, `009-diagonal-${still ? 'reduzido-' : ''}${v}`);
    if (still) return;

    // Revanche: quem começou antes não começa; depois, grade cheia.
    const rematch = async () => {
      await other.getByRole('button', { name: /^Revanche$/ }).first().click();
      await starter.getByRole('button', { name: /Aceitar revanche/ }).first().click({ timeout: 3000 });
      await sleep(900);
    };
    await rematch();
    record(L('revanche: grade limpa e quem começa invertido'), (await other.locator(`${QUATRO_MINE}.playable`).count()) === 1 && (await starter.locator(`${QUATRO_MINE} .quatro-piece`).count()) === 0);
    await clearAllMotion(pages);
    for (const col of quatroDrawSequence()) await quatroDrop(seated, col);
    await sleep(700);
    for (const [who, p, sel] of [['jogador', starter, QUATRO_MINE], ['jogador', other, QUATRO_MINE], ['host', host, '.host-pane .quatro-board']]) {
      const r = await p.evaluate((s) => {
        const b = document.querySelector(s);
        return { opacity: Number(getComputedStyle(b).opacity), draw: b.classList.contains('is-draw'), text: b.closest('.match-table').querySelector('.match-turn').innerText.trim() };
      }, sel);
      const evs = await namedEvents(p, 'turno-empate', 'entrar');
      record(L(`grade cheia: empate esmaecido (${who})`), r.draw && Math.abs(r.opacity - 0.6) < 0.01 && r.text === 'Grade cheia! Ninguém fez quatro em linha.' && evs.length === 1, JSON.stringify(r));
    }

    // "Quem ganha fica" com 3 jogadores: o vencedor fica e quem esperava entra sozinho.
    await host.evaluate(() => {
      const s = document.querySelector('.host-pane select[name="mode"]');
      s.value = 'queue';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await sleep(500);
    await host.locator('.host-pane').getByRole('button', { name: /Começar rodada|Nova rodada/ }).click();
    await sleep(900);
    const isSeated = (p) => p.evaluate((s) => Boolean(document.querySelector(s)) && !document.querySelector('.match-queue-list li.me'), QUATRO_MINE);
    const first = [];
    for (const p of people) if (await isSeated(p)) first.push(p);
    const waiting = people.find((p) => !first.includes(p));
    let winner = null;
    for (const col of [0, 1, 0, 1, 0, 1, 0]) winner = await quatroDrop(first, col);
    const entered = await waiting.waitForSelector(QUATRO_MINE, { timeout: 12000 }).then(
      () => true,
      () => false
    );
    await sleep(500);
    const loser = first.find((p) => p !== winner);
    record(L('quem ganha fica: vencedor fica, o próximo entra, o perdedor espera'), first.length === 2 && entered && (await isSeated(winner)) && !(await isSeated(loser)));
    record(L('quem ganha fica: grade limpa para a nova dupla'), (await winner.locator(`${QUATRO_MINE} .quatro-piece`).count()) === 0);
  } finally {
    await endAnyGame(host).catch(() => {});
    await room.close();
  }
}

/** Cartão em Criar sala (FR-023) e "Como jogar" aberto durante uma partida (FR-022). */
async function quatroFicha(browser, base, vp) {
  const v = vpName(vp);
  const L = (s) => `quatro ficha ${v}: ${s}`;
  const C = await newPage(browser, base, `quatro criar ${v}`, vp);
  try {
    const page = C.page;
    await TEMA_TELAS.inicio(page, base);
    await page.click('#create-room');
    const card = page.locator('.app-game', { hasText: 'Quatro em Linha' });
    await card.waitFor({ timeout: 5000 });
    await sleep(700);
    await card.scrollIntoViewIfNeeded();
    const info = await card.evaluate((n) => {
      const img = n.querySelector('img');
      const desc = document.getElementById(n.getAttribute('aria-describedby'));
      return { color: n.dataset.color, players: n.querySelector('.app-game-players').textContent.trim(), art: Boolean(img && img.naturalWidth && /\/games\/quatro\/icon\.svg$/.test(img.src)), full: desc ? desc.textContent : '' };
    });
    record(L('cartão menta com a arte e a faixa de jogadores'), info.color === 'mint' && info.art && info.players === 'Em duplas por mesa ou contra o computador', JSON.stringify(info));
    // O que o leitor de tela recebe de fato: árvore de acessibilidade do navegador.
    const cdp = await C.context.newCDPSession(page);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const ax = nodes.find((n) => n.role?.value === 'button' && /Quatro em Linha/.test(n.name?.value || ''));
    record(L('descrição completa chega ao leitor de tela'), Boolean(ax) && ax.description?.value === quatroMeta.description && info.full === quatroMeta.description, ax?.description?.value);
    const r = await checkGameDescs(page);
    record(L('descrições em até 2 linhas, sem corte'), r.pass, r.detail);
    await commonChecks(page, L('Criar sala'), vp);
    await card.click();
    const btn = await page.locator('.confirm-label').evaluate((n) => ({ text: n.textContent, pass: n.scrollWidth <= n.clientWidth, detail: `${n.scrollWidth}/${n.clientWidth}px, ${getComputedStyle(n).fontSize}` }));
    record(L('botão com o nome do jogo inteiro'), btn.pass && btn.text === 'Criar sala de Quatro em Linha', btn.detail);
    await shot(page, `009-criar-${v}`);
    // Jogo lembrado fora da primeira linha, no menor celular deitado: já abre à vista.
    await page.evaluate(() => {
      localStorage.setItem('juntaai.lastGame', 'quatro');
      history.replaceState(null, ''); // sem a etapa Criar guardada: abre no Início
    });
    await page.setViewportSize({ width: 568, height: 320 });
    await TEMA_TELAS.inicio(page, base);
    await page.click('#create-room');
    await sleep(700);
    const last = await page.locator('.app-game[aria-pressed="true"]').evaluate(fullyVisibleInPage);
    record(L('lembrado em 568x320: selecionado e visível sem rolar'), last.pass && (await page.locator('#confirm-create').innerText()).includes('Quatro em Linha'), last.detail);
  } finally {
    await C.context.close();
  }

  const room = await openRoom(browser, base, vp, `quatro como jogar ${v}`, {}, ['Ana']);
  try {
    const page = room.players[0].page;
    await hostStartGame(room.host.page, 'Quatro em Linha');
    await page.getByRole('button', { name: 'Jogar contra o computador' }).click();
    await page.waitForSelector(QUATRO_MINE, { timeout: 5000 });
    await page.locator('.match-howto').click();
    const modal = page.locator('.modal-overlay:not(.motion-ghost) .modal');
    await modal.waitFor({ timeout: 3000 });
    await sleep(500);
    const topics = await modal.locator('.match-howto-list li').allInnerTexts();
    record(L('"Como jogar" com os 5 tópicos durante a partida'), JSON.stringify(topics) === JSON.stringify(quatroRules.howTo()), `${topics.length} tópicos`);
    await commonChecks(page, L('"Como jogar"'), vp);
    await shot(page, `009-como-jogar-${v}`);
    await modal.getByRole('button', { name: 'Entendi' }).click();
    await page.waitForSelector('.modal-overlay:not(.motion-ghost)', { state: 'detached', timeout: 3000 });
    record(L('fechar "Como jogar" volta à partida'), (await page.locator(QUATRO_MINE).count()) === 1);
  } finally {
    await endAnyGame(room.host.page).catch(() => {});
    await room.close();
  }
}

/**
 * Jogada otimista (cliente real, visões simuladas): continua numa visão da mesma posição e some quando
 * a visão seguinte já é outra partida na mesma mesa ("quem ganha fica" depois de uma queda de conexão).
 */
async function quatroPendente(browser, base, vp) {
  const { context, page } = await newPage(browser, base, 'quatro pendente', vp);
  try {
    await page.goto(`${base}${PAGES.central}`, { waitUntil: 'domcontentloaded' });
    const out = await page.evaluate(async () => {
      const { mount } = await import('/games/quatro/client.js');
      const run = async (moves, rival) => {
        const root = document.createElement('div');
        document.body.append(root);
        const ui = mount(root, { role: 'player', me: { id: 'eu' }, send: async () => ({}), toast() {}, vibrate() {} });
        const view = (n, other) => {
          const cells = new Array(42).fill(null);
          for (let i = 0; i < n; i++) cells[(5 - Math.floor(i / 2)) * 7 + (i % 2)] = i % 2;
          const seat = (index, playerId, label) => ({ index, playerId, label, name: playerId, cpuLevel: null, connected: true });
          const table = { id: 't1', kind: 'match', seats: [seat(0, 'eu', 'Laranja'), seat(1, other, 'Amarelo')], turn: 0, outcome: null, spectators: 0, claimable: null, board: { cells, moves: n, last: null, winCells: null } };
          return { phase: 'playing', mode: 'queue', round: 1, tables: [table], me: { seat: 0, table: 't1', watching: null, benched: false }, queue: [], scoreboard: [], howTo: [] };
        };
        const state = () => `${root.querySelectorAll('.quatro-piece').length} peça(s), ${root.querySelectorAll('.pending').length} pendente(s), ${root.querySelectorAll('.quatro-col:not([disabled])').length} coluna(s)`;
        ui.update(view(moves, 'bia'));
        root.querySelector('.quatro-col[data-col="0"]').click();
        await new Promise((r) => setTimeout(r, 50));
        ui.update(view(moves, 'bia'));
        const same = state();
        ui.update(view(0, rival));
        const next = state();
        ui.unmount();
        root.remove();
        return { same, next };
      };
      return { vitoria: await run(6, 'bia'), abertura: await run(0, 'caio') };
    });
    record('quatro pendente: visão da mesma posição mantém a jogada otimista', out.vitoria.same === '7 peça(s), 1 pendente(s), 0 coluna(s)' && out.abertura.same === '1 peça(s), 1 pendente(s), 0 coluna(s)', JSON.stringify(out));
    for (const [k, x] of Object.entries(out)) record(`quatro pendente (${k}): outra partida na mesma mesa começa limpa e tocável`, x.next === '0 peça(s), 0 pendente(s), 7 coluna(s)', x.next);
  } finally {
    await context.close();
  }
}

/** 42 colunas que enchem a grade sem nenhuma linha. */
function quatroDrawSequence() {
  for (;;) {
    let state = quatroRules.init({});
    const cols = [];
    for (;;) {
      const calm = quatroRules.legalMoves(state, state.next).filter((m) => !quatroRules.applyMove(state, state.next, m).winCells);
      if (!calm.length) break;
      const move = calm[Math.floor(Math.random() * calm.length)];
      cols.push(move.col);
      state = quatroRules.applyMove(state, state.next, move);
    }
    if (cols.length === 42) return cols;
  }
}

/**
 * Layout em cada viewport e tema; ficha e "Como jogar", uma vez por tema; a partida completa, uma vez (primeiro tema e primeira viewport),
 * com movimento, com "reduzir movimento" do sistema e com "Reduzir animações" do app.
 */
suites.quatro = async (browser, base, vp) => {
  const passos = arg('passos') ? new Set(String(arg('passos')).split(',').map((x) => x.trim())) : null;
  if (!passos || passos.has('quatroLayout')) await quatroLayout(browser, base, vp);
  if (vp !== viewports[0]) return;
  if (!arg('vp') && (!passos || passos.has('quatroLayout'))) for (const size of QUATRO_EXTRA) await quatroLayout(browser, base, size);
  if (RUN_THEME === RUN_THEMES[0] && (!passos || passos.has('quatroPendente'))) await quatroPendente(browser, base, { width: 360, height: 740 });
  if (!passos || passos.has('quatroFicha')) for (const size of [{ width: 320, height: 640 }, { width: 360, height: 740 }]) await quatroFicha(browser, base, size);
  if (RUN_THEME !== RUN_THEMES[0] || (passos && !passos.has('quatroPartida'))) return;
  for (const opts of [{}, { reducedMotion: 'reduce' }, { appReduce: true }]) await quatroPartida(browser, base, { width: 360, height: 740 }, opts);
};

// ---------- execução ----------

/** Suítes que rodam uma vez só (viewport próprio). */
const ONCE = new Set(['catalog', 'history', 'rotation', 'polimento', 'tema', 'movimento']);

async function main() {
  const watchdog = setTimeout(() => {
    console.error(`TEMPO ESGOTADO (${GLOBAL_TIMEOUT_MS / 1000} s)`);
    process.exit(2);
  }, GLOBAL_TIMEOUT_MS);
  mkdirSync(OUT, { recursive: true });
  const { chromium } = await loadPlaywright();
  let server = null;
  let browser = null;
  let code = 0;
  try {
    const given = arg('base');
    if (given) server = { base: String(given).replace(/\/$/, ''), stop() {} };
    else server = await startServer(GLOBAL_TIMEOUT_MS + 5000);
    console.log(`Host: ${server.base}`);
    try {
      browser = await chromium.launch({ headless: true });
    } catch (err) {
      console.error(`Não foi possível abrir o Chromium: ${err.message}\nInstale com: npx playwright-core install chromium`);
      return 2;
    }
    browser._e2eChromium = chromium;
    for (const suite of SUITES) {
      if (!only.has(suite)) continue;
      const list = ONCE.has(suite) ? [null] : viewports;
      // As suítes anteriores à 007 rodam em cada tema de `--temas`; `tema` e `movimento` cuidam do próprio tema.
      const themes = suite === 'tema' || suite === 'movimento' ? [null] : RUN_THEMES;
      for (const theme of themes) {
        RUN_THEME = theme;
        if (theme) console.log(`\n== ${suite} · juntaai.theme = '${theme}' ==`);
        for (const vp of list) {
          try {
            await suites[suite](browser, server.base, vp);
          } catch (err) {
            record(`${suite}${vp ? ` ${vpName(vp)}` : ''}: execução`, false, err.message.split('\n')[0]);
          }
        }
      }
      RUN_THEME = null;
    }
    record('sem erros de página', !pageErrors.length, pageErrors.slice(0, 5).join(' | '));
    const failed = results.filter((r) => !r.pass);
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ base: server.base, viewports, results, pageErrors }, null, 2) + '\n');
    console.log(`\n${results.length - failed.length} OK, ${failed.length} FAIL · capturas em ${OUT}`);
    if (failed.length) console.log(`Falhas:\n${failed.map((f) => `  - ${f.name}${f.detail ? ` — ${f.detail}` : ''}`).join('\n')}`);
    code = failed.length ? 1 : 0;
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    code = 2;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.stop();
    clearTimeout(watchdog);
  }
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code));
}
