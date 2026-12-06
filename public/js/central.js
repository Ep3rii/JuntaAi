// Central (tela inicial do app): casca com três etapas — Início, Criar sala e Entrar na sala —
// guiadas pelo histórico do navegador. Contrato: specs/005-navegacao-etapas/contracts/central-navigation.md.
// Cada etapa é um módulo { el, title, enter(state), leave(), pause?(), resume?() }.
import { h, fill } from './ui.js';
import { icon, mascot } from './icons.js';
import { isNative, getLocalServer, getAppPlugin, listen, NAME_KEY, savedName, haptic } from './platform.js';
import { scannerOpen, closeScanner } from './qr-scanner.js';
import { viewFromState, backAction, commitName, canProceed, MAX_NAME } from './central-nav.js';
import { createCreateView } from './central-create.js';
import { createJoinView } from './central-join.js';
import { initTheme } from './theme.js';
import { appearanceButton } from './appearance.js';
import { entrar, sair, cancelMotion } from './motion.js';
import { stepDirection } from './motion-core.js';

// 007: tema da página (o theme-boot.js já decidiu antes da 1ª pintura; aqui ligam os ouvintes).
initTheme();

const NATIVE = isNative();
const app = document.getElementById('app');
const server = NATIVE ? getLocalServer() : null;
const appPlugin = NATIVE ? getAppPlugin() : null;
const listenerHandles = [];

// ---------- contexto compartilhado pelas etapas ----------

const ctx = {
  native: NATIVE,
  server,
  getName: () => savedName(),
  /** Guarda o rascunho da etapa atual no histórico (sobrevive a girar, recarregar e bfcache). */
  saveDraft(draft) {
    const state = history.state && typeof history.state === 'object' ? history.state : {};
    if (!state.juntaaiView) return;
    history.replaceState({ ...state, draft }, '', location.pathname);
  },
};

// ---------- Início: cabeçalho do nome (sem-nome / com-nome / editando) + dois caminhos ----------
// data-model.md › PerfilLocal: o nome é salvo só ao confirmar (Concluir/Enter ou perder o foco).

const nameInput = h('input', {
  id: 'my-name',
  maxlength: MAX_NAME,
  autocomplete: 'nickname',
  autocapitalize: 'words',
  enterkeyhint: 'done',
  placeholder: 'Como a galera te chama?',
  value: savedName(),
  'aria-describedby': 'my-name-hint',
});
const nameHint = h('p.field-hint', { id: 'my-name-hint' });
// Concluir: o mousedown não tira o foco do campo; o clique tira (e o blur confirma).
const nameDone = h(
  'button.icon-btn.name-done',
  { type: 'button', 'aria-label': 'Concluir', onmousedown: (e) => e.preventDefault(), onclick: () => finishEditing() },
  icon('check')
);
const nameField = h(
  'div.name-field',
  null,
  h('label.field', { for: 'my-name' }, h('span', null, icon('user'), 'Seu nome')),
  h('div.name-row', null, nameInput, nameDone),
  nameHint
);

const greetingName = h('strong.greeting-name');
const editBtn = h('button.icon-btn.edit-name', { type: 'button', id: 'edit-name', 'aria-label': 'Editar nome', onclick: startEditing }, icon('edit'));
const greeting = h('div.greeting', null, h('p.greeting-text', null, 'Olá, ', greetingName), editBtn);

/** true enquanto o campo está aberto com um nome já salvo (estado "editando"). */
let editing = false;

// 006 (contracts/central-ui.md › Início): selo da rede local → mascote → saudação/nome em cima; as
// ações ficam embaixo, onde o polegar alcança.
const hero = h(
  'header.central-hero',
  null,
  // 007: Aparência na linha do selo, à direita (fora de .home-actions, que continua com 2 ações).
  h('div.hero-badge-row', null, h('p.net-badge', null, icon('network'), 'Rede local · sem internet'), appearanceButton()),
  h(
    'div.hero-top',
    null,
    mascot('mascot hero-mascot', 'padrao', { halo: true }),
    h('div.hero-text', null, h('h1.wordmark', null, 'Junta', h('span', null, 'Aí')), h('p', null, 'Jogos em grupo no celular, na mesma rede.'))
  ),
  h('div.hero-name', null, greeting, nameField)
);

/** Mostra o estado do cabeçalho conforme o nome salvo e a edição em curso. */
function renderName() {
  const saved = savedName();
  const hasName = canProceed(saved);
  if (!hasName) editing = false;
  const open = editing || !hasName;
  hero.dataset.nameState = !hasName ? 'sem-nome' : editing ? 'editando' : 'com-nome';
  nameField.hidden = !open;
  greeting.hidden = open;
  greetingName.textContent = saved;
  updateStartButtons();
}

/** Salva o nome só ao confirmar; vazio mantém o anterior (commitName). */
function confirmName() {
  const name = commitName(nameInput.value, savedName());
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignorado */
  }
  nameInput.value = name;
  if (canProceed(name)) editing = false;
  renderName();
  return name;
}

/** Concluir (teclado ou botão): confirma e leva o foco para o lápis. */
function finishEditing() {
  if (document.activeElement === nameInput) nameInput.blur();
  else confirmName();
  if (!greeting.hidden) editBtn.focus({ preventScroll: true });
}

function startEditing() {
  editing = true;
  nameInput.value = savedName();
  renderName();
  nameInput.focus();
  nameInput.select();
}

nameInput.addEventListener('input', updateStartButtons);
nameInput.addEventListener('blur', confirmName);
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    finishEditing();
  } else if (e.key === 'Escape' && canProceed(savedName())) {
    // Desiste da edição: volta ao nome salvo.
    nameInput.value = savedName();
    finishEditing();
  }
});

/** Com o campo em foco, tocar num botão não tira o foco antes do clique (o cabeçalho mudaria de altura). */
const keepFocus = (e) => {
  if (document.activeElement === nameInput) e.preventDefault();
};
const createBtn = h(
  'button.primary.big.block',
  {
    type: 'button',
    id: 'create-room',
    'aria-describedby': 'my-name-hint',
    onmousedown: keepFocus,
    onclick: () => {
      haptic();
      startFlow('criar');
    },
  },
  icon('plus'),
  'Criar sala'
);
const joinBtn = h(
  'button.big.block.join-btn',
  {
    type: 'button',
    id: 'join-room',
    'aria-describedby': 'my-name-hint',
    onmousedown: keepFocus,
    onclick: () => {
      haptic();
      startFlow('entrar');
    },
  },
  icon('enter'),
  'Entrar na sala'
);

/** Dica ao lado dos botões inativos: diz o que falta (FR-008). */
const actionHint = h('p.action-hint', { hidden: true }, icon('user'), 'Digite seu nome para começar');

function updateStartButtons() {
  const ok = canProceed(nameField.hidden ? savedName() : commitName(nameInput.value, savedName()));
  createBtn.disabled = !ok;
  joinBtn.disabled = !ok;
  actionHint.hidden = ok;
  nameHint.textContent = ok ? 'Aparece para a galera e dá nome à sua sala.' : 'Digite seu nome para continuar';
}

function startFlow(view) {
  if (document.activeElement === nameInput) nameInput.blur();
  if (!canProceed(confirmName())) {
    nameInput.focus();
    return;
  }
  go(view);
}

const noticeSlot = h('div.notice-slot');

const inicioView = {
  el: h('div.screen-body', null, noticeSlot, hero, h('div.home-actions.start-actions', null, actionHint, createBtn, joinBtn)),
  title: null,
  enter() {
    renderName();
  },
  leave() {
    editing = false;
  },
};

// ---------- roteador ----------

const views = {
  inicio: inicioView,
  criar: createCreateView(ctx),
  entrar: createJoinView(ctx),
};

/** Moldura de cada etapa: seta "voltar" + título (Início não tem). */
const screens = {};
for (const [name, view] of Object.entries(views)) {
  const title = view.title ? h('h1.screen-title', { tabindex: '-1' }, view.title) : null;
  screens[name] = {
    title,
    el: h(
      'section.screen',
      { class: `screen-${name}`, dataset: { view: name } },
      view.title
        ? h(
            'header.screen-head',
            null,
            h('button.icon-btn.screen-back', { type: 'button', 'aria-label': 'Voltar', onclick: screenBack }, icon('back')),
            title
          )
        : null,
      view.el
    ),
  };
}

const root = h('div.central');
fill(app, root);

let currentName = null;
let backPending = false;
let backTimer = null;

/**
 * Partes da etapa que entram (008, central-avancar/central-voltar): o cabeçalho e cada bloco do
 * corpo. A etapa inteira não leva `transform`: a barra fixa de Criar (`.create-bar`) passaria a se
 * posicionar pela etapa durante a entrada; por isso os blocos fixos só aparecem por opacidade.
 */
function stepParts(section) {
  const parts = [];
  for (const child of section.children) {
    if (child.classList.contains('screen-body')) parts.push(...child.children);
    else parts.push(child);
  }
  return parts.filter((el) => !el.hidden && el.getClientRects().length);
}

/** Entrada da etapa nova (já no DOM) e saída da anterior em fantasma, no sentido da navegação. */
function animateStep(prevEl, nextEl, dir) {
  const forward = dir === 'forward';
  const moment = forward ? 'central-avancar' : 'central-voltar';
  if (prevEl) sair(prevEl, { to: forward ? 'left' : 'right', keep: true, moment });
  return () => {
    for (const part of stepParts(nextEl)) {
      const fixed = getComputedStyle(part).position === 'fixed';
      entrar(part, { from: fixed ? 'fade' : forward ? 'right' : 'left', moment });
    }
  };
}

/**
 * Mostra a etapa `name` (sem mexer no histórico). `back`: veio do "voltar" (seta, gesto, histórico ou
 * Android), sempre com sentido "voltar". A primeira etapa da página não anima (FR-008).
 */
function show(name, state = null, { focus = false, back = false } = {}) {
  if (name !== 'inicio' && !canProceed(savedName())) name = 'inicio';
  // Uma troca nova finaliza a anterior (sem fila, FR-007).
  cancelMotion(root);
  const from = currentName;
  if (from && from !== name) views[from].leave();
  const changed = from !== name;
  currentName = name;
  // Atributo na página (sem :has()): o CSS ajusta a barra fixa e os avisos de cada etapa.
  document.body.dataset.view = name;
  if (changed) {
    const dir = !from ? 'none' : back ? 'back' : stepDirection(from, name);
    const animate = dir !== 'none';
    // Fantasma da etapa anterior antes de ela sair do DOM; a etapa nova entra já no estado final.
    const enter = animate ? animateStep(screens[from].el, screens[name].el, dir) : null;
    fill(root, screens[name].el);
    window.scrollTo(0, 0);
    views[name].enter(state, { animate });
    if (enter) enter();
  }
  if (focus && screens[name].title) screens[name].title.focus({ preventScroll: true });
}

// Tocar na central durante uma transição a finaliza na hora: o toque vale no estado final (US1 AS3).
root.addEventListener('pointerdown', () => cancelMotion(root), true);

/** Início → Criar/Entrar: uma entrada acima do Início, nunca mais. */
function go(name) {
  const state = { juntaaiView: name };
  if (history.state && history.state.juntaaiView) history.replaceState(state, '', location.pathname);
  else history.pushState(state, '', location.pathname);
  show(name, state, { focus: true });
}

/** Volta para o Início pelo histórico (trava contra toque duplo até o popstate). */
function historyBack() {
  if (backPending) return;
  backPending = true;
  clearTimeout(backTimer);
  backTimer = setTimeout(() => (backPending = false), 1000);
  history.back();
}

/** Seta da tela: decide pelo history.state, nunca por canGoBack. */
function screenBack() {
  if (history.state && history.state.juntaaiView) historyBack();
  else {
    history.replaceState(null, '', location.pathname);
    show('inicio', null, { back: true });
  }
}

window.addEventListener('popstate', (e) => {
  backPending = false;
  clearTimeout(backTimer);
  show(viewFromState(e.state, { hasName: canProceed(savedName()) }), e.state, { back: true });
});

// ---------- aviso ao voltar de uma sala (?aviso=closed|kicked|left) ----------

{
  const AVISOS = {
    closed: ['A sala foi encerrada pelo host.', 'info'],
    kicked: ['Você foi removido da sala pelo host.', 'error'],
    left: ['Você saiu da sala.', 'info'],
  };
  const params = new URLSearchParams(location.search);
  const aviso = AVISOS[params.get('aviso')];
  if (params.has('aviso')) history.replaceState(null, '', location.pathname);
  if (aviso) {
    const banner = h(
      'div.notice-banner',
      { role: 'alert', class: aviso[1] === 'error' ? 'is-error' : null },
      h('span', null, aviso[0]),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar aviso', onclick: () => banner.remove() }, icon('close'))
    );
    // Só o aviso fixo no topo do Início: um aviso temporário embaixo cobriria os dois botões (FR-015).
    noticeSlot.append(banner);
  }
}

// ---------- carga: a etapa volta pelo history.state (recarga, bfcache, volta do jogador) ----------

{
  const state = history.state;
  const initial = viewFromState(state, { hasName: canProceed(savedName()) });
  if (state && state.juntaaiView && initial === 'inicio') history.replaceState(null, '', location.pathname);
  show(initial, initial === 'inicio' ? null : state);
}

// ---------- teclado: barra fixa some enquanto se digita ----------

document.addEventListener('focusin', (e) => {
  if (e.target instanceof HTMLInputElement) document.body.classList.add('typing');
});
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!(document.activeElement instanceof HTMLInputElement)) document.body.classList.remove('typing');
  }, 0);
});
// Fechar o teclado pelo botão "voltar" não tira o foco do campo: quando a área visível volta ao
// tamanho cheio, tiramos o foco para a barra fixa reaparecer. Girar o aparelho muda a largura:
// a "altura cheia" recomeça da nova orientação, sem tirar o foco nem confirmar um nome pela metade.
// Nada é reconstruído aqui: só a classe `typing` e a rolagem até o campo (FR-014).
if (window.visualViewport) {
  const vv = window.visualViewport;
  /** Maior altura vista em cada largura (retrato e paisagem têm a sua). */
  const fullByWidth = new Map();
  const widthKey = () => Math.round(vv.width);
  let lastWidth = widthKey();
  let lastHeight = vv.height;
  fullByWidth.set(lastWidth, vv.height);
  let keepTimer = 0;
  vv.addEventListener('resize', () => {
    const height = vv.height;
    const w = widthKey();
    const grew = height - lastHeight;
    lastHeight = height;
    const full = Math.max(fullByWidth.get(w) || 0, height);
    fullByWidth.set(w, full);
    const el = document.activeElement;
    const editing = el instanceof HTMLInputElement;
    const rotated = Math.abs(w - lastWidth) > 1;
    if (rotated) {
      // Girou: sem campo em edição a barra fixa volta já; com o teclado aberto, espera ele fechar.
      lastWidth = w;
      if (!editing) document.body.classList.remove('typing');
    } else if (editing && grew > 60 && height >= full - 60) {
      // A área visível voltou ao tamanho cheio (teclado fechado pelo "voltar"): sai do campo.
      el.blur();
      return;
    }
    // Teclado aberto (ou girou com ele aberto — a altura cheia da nova largura ainda é desconhecida):
    // o campo em edição continua à vista (006: o nome da sala fica abaixo da grade).
    if (editing && (rotated || height < full - 60)) {
      clearTimeout(keepTimer);
      keepTimer = setTimeout(() => {
        if (document.activeElement === el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }, 120);
    }
  });
}

// ---------- ciclo de vida da página ----------

document.addEventListener('visibilitychange', () => {
  const view = views[currentName];
  if (document.visibilityState === 'visible') {
    if (view.resume) view.resume();
  } else if (view.pause) view.pause();
});

// Android 17+: o app pede a permissão de rede local ao abrir; quando concedida, busca de novo.
window.addEventListener('localnetworkgranted', () => {
  const view = views[currentName];
  if (view.resume) view.resume();
});

if (appPlugin) {
  listenerHandles.push(
    listen(appPlugin, 'backButton', () => {
      const action = backAction({
        view: currentName,
        scannerOpen: scannerOpen(),
        modalOpen: Boolean(document.querySelector('.modal-overlay:not(.motion-ghost)')),
      });
      if (action === 'closeScanner') closeScanner();
      else if (action === 'closeModal') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      else if (action === 'back') historyBack();
      else if (appPlugin.minimizeApp) appPlugin.minimizeApp();
      else appPlugin.exitApp();
    })
  );
}

window.addEventListener('pagehide', () => {
  // Para a busca e solta os ouvintes do plugin; voltar pelo cache recarrega a página.
  if (currentName) views[currentName].leave();
  for (const p of listenerHandles.splice(0)) p.then((hd) => hd.remove());
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
