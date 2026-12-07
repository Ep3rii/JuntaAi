// Etapa "Criar sala" da central: nome da sala (só no app), escolha do jogo e confirmação.
// Montada pela casca (central.js) como { el, title, enter, leave, pause, resume }.
// Modelo: specs/005-navegacao-etapas/data-model.md › RascunhoDeSala; research.md › Decisões 4 e 5.
// 006: jogo lembrado (juntaai.lastGame), grade antes do nome, cor e textos curtos por jogo
// (specs/006-polimento-central/contracts/central-ui.md › Criar sala).
import { h } from './ui.js';
import { icon, gameArt } from './icons.js';
import { listen, haptic } from './platform.js';
import { catalog } from '../core/games/index.js';
import { MAX_ROOM_NAME } from '../core/hub.js';
import { initialGame, suggestedRoomName, finalRoomName, createTarget, playersText, gameColor, LAST_GAME_KEY } from './central-nav.js';
import { createDiscovery } from './rooms-discovery.js';
import { readSeenRooms } from './central-join.js';
import { selecionar, stagger, cancelMotion } from './motion.js';

/** Duração da busca curta de nomes anunciados (sem consultar as salas). */
export const NAME_SEARCH_MS = 3000;

/** Espera depois da última tecla antes de gravar o rascunho no histórico. */
const DRAFT_DELAY_MS = 300;

/**
 * Quadros de `selecionar` no cartão de jogo: a escala padrão (1,25, pensada para casas pequenas)
 * cobriria os vizinhos na grade (e a de `off`, 0,9, encolheria demais); no cartão, um toque leve. O selo aparece por opacidade (`badge`).
 */
const SELECT_CARD_FRAMES = [{ transform: 'scale(1.05)' }, { transform: 'none' }];
const DESELECT_CARD_FRAMES = [{ transform: 'scale(0.97)' }, { transform: 'none' }];

/** Até quantos jogos a grade usa cartões largos (uma coluna no celular em pé). */
const FEW_GAMES = 4;

/** Último jogo usado ao criar sala neste aparelho (armazenamento indisponível = nenhum). */
function readLastGame() {
  try {
    return localStorage.getItem(LAST_GAME_KEY);
  } catch {
    return null;
  }
}

function writeLastGame(id) {
  try {
    localStorage.setItem(LAST_GAME_KEY, id);
  } catch {
    /* ignorado: sem armazenamento, a próxima abertura seleciona o primeiro jogo */
  }
}

/**
 * @param {{ native: boolean, server: object|null, getName: () => string, saveDraft: (draft: object) => void }} ctx
 */
export function createCreateView(ctx) {
  const NATIVE = ctx.native;
  const games = catalog();
  const byId = new Map(games.map((g) => [g.id, g]));
  const gameButtons = new Map();
  /** Selo de selecionado de cada cartão (aparece junto da seleção, 008). */
  const gameChecks = new Map();
  /** Texto escondido "selecionado" de cada cartão (entra no nome acessível). */
  const gameStates = new Map();

  /** RascunhoDeSala: { room, roomTouched, game }. */
  let selected = null;
  let roomTouched = false;
  let active = false;
  let searchTimer = null;
  let draftTimer = null;

  // ---------- nome da sala (só no app: o host Node não recebe nome de sala) ----------

  const discovery = NATIVE
    ? createDiscovery({
        server: ctx.server,
        listen,
        probe: false,
        onChange: () => {
          if (active && !roomTouched) refreshSuggestion();
        },
      })
    : null;

  const knownNames = () => [...readSeenRooms(), ...(discovery ? discovery.knownNames() : [])];
  const suggestion = () => suggestedRoomName(ctx.getName(), knownNames());

  const roomInput = NATIVE
    ? h('input', {
        id: 'room-name',
        maxlength: MAX_ROOM_NAME,
        autocomplete: 'off',
        autocapitalize: 'sentences',
        enterkeyhint: 'done',
        'aria-describedby': 'room-name-hint',
      })
    : null;

  /** Enquanto o usuário não editou, a sugestão acompanha os nomes que chegam da rede. */
  function refreshSuggestion() {
    if (!roomInput) return;
    const s = suggestion();
    roomInput.placeholder = s;
    if (!roomTouched && roomInput.value !== s) {
      roomInput.value = s;
      saveDraft();
    }
  }

  function startNameSearch() {
    if (!discovery) return;
    discovery.restart();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(stopNameSearch, NAME_SEARCH_MS);
  }

  function stopNameSearch() {
    clearTimeout(searchTimer);
    searchTimer = null;
    if (discovery) discovery.stop();
  }

  if (roomInput) {
    roomInput.addEventListener('input', () => {
      roomTouched = true;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraft, DRAFT_DELAY_MS);
    });
    roomInput.addEventListener('blur', saveDraft);
    roomInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        roomInput.blur();
      }
    });
  }

  const roomField = roomInput
    ? h(
        'section.panel.room-name-panel',
        { 'aria-label': 'Nome da sala' },
        h('label.field', { for: 'room-name' }, h('span', null, icon('host'), 'Nome da sala')),
        roomInput,
        h('p.field-hint', { id: 'room-name-hint' }, 'É o nome que a galera vê na lista de salas por perto.')
      )
    : null;

  // ---------- jogo e confirmação ----------

  const confirmLabel = h('span.confirm-label');
  const confirmBtn = h(
    'button.primary.big.block',
    { type: 'button', id: 'confirm-create', 'aria-describedby': 'confirm-create-hint', onclick: confirm },
    icon('plus'),
    confirmLabel
  );
  // Só aparece com o botão inativo (catálogo vazio): diz o que falta (FR-008).
  const confirmHint = h('p.action-hint', { id: 'confirm-create-hint', hidden: true });

  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = null;
    if (!active) return;
    const draft = { game: selected };
    if (roomInput) Object.assign(draft, { room: roomInput.value, roomTouched });
    ctx.saveDraft(draft);
  }

  function render() {
    for (const [id, btn] of gameButtons) {
      const on = id === selected;
      btn.setAttribute('aria-pressed', String(on));
      gameStates.get(id).textContent = on ? ' (selecionado)' : '';
    }
    const g = selected && byId.get(selected);
    confirmLabel.textContent = g ? `Criar sala de ${g.name}` : 'Escolha um jogo';
    confirmBtn.disabled = !g;
    confirmHint.textContent = g ? '' : 'Nenhum jogo disponível para criar uma sala.';
    confirmHint.hidden = Boolean(g);
  }

  function select(id) {
    const prev = selected;
    selected = id;
    // Estado final primeiro (aria-pressed, rótulo, rascunho); o movimento só confirma a troca (008).
    render();
    saveDraft();
    if (prev === id) return;
    const btn = gameButtons.get(id);
    // Escala leve no cartão (sem mudar o tamanho na grade) e o selo aparecendo junto.
    selecionar(btn, { moment: 'central-selecionar-jogo', badge: gameChecks.get(id), keyframes: SELECT_CARD_FRAMES });
    if (prev && gameButtons.has(prev)) selecionar(gameButtons.get(prev), { off: true, keyframes: DESELECT_CARD_FRAMES });
  }

  function confirm() {
    const g = selected && byId.get(selected);
    if (!g) return;
    haptic();
    const roomName = NATIVE ? finalRoomName(roomInput.value, { name: ctx.getName(), knownNames: knownNames() }) : undefined;
    stopNameSearch();
    // Lembrado só ao confirmar (tocar na grade para olhar não muda a preferência — FR-002).
    writeLastGame(g.id);
    // replace: o "voltar" a partir do painel nunca reabre uma página que cria sala.
    location.replace(createTarget({ native: NATIVE, gameId: g.id, roomName }));
  }

  const grid = h(
    'div.app-games',
    // Poucos jogos: cartões largos (cabe a descrição curta em 2 linhas a 320 px); muitos: grade de
    // 2+ colunas da 005.
    { role: 'group', 'aria-labelledby': 'jogos-title', dataset: { size: games.length <= FEW_GAMES ? 'few' : 'many' } },
    games.map((g, i) => {
      const players = g.playersLabel || playersText(g);
      const full = g.description || '';
      const short = g.shortDescription || full;
      const descId = `game-desc-${g.id}`;
      const state = h('span.sr-only');
      const check = h('span.app-game-check', { 'aria-hidden': 'true' }, icon('check'));
      const btn = h(
        'button.app-game',
        {
          type: 'button',
          'aria-pressed': 'false',
          dataset: { color: gameColor(g, i) },
          title: full || null,
          // Descrição completa para leitores de tela quando o cartão mostra a curta.
          'aria-describedby': full && full !== short ? descId : null,
          onclick: () => select(g.id),
        },
        check,
        gameArt(g),
        h('span.app-game-name', null, g.name),
        state,
        players ? h('span.app-game-players', null, icon('users'), players) : null,
        short ? h('span.app-game-desc', null, short) : null,
        full && full !== short ? h('span', { id: descId, hidden: true }, full) : null
      );
      gameButtons.set(g.id, btn);
      gameStates.set(g.id, state);
      gameChecks.set(g.id, check);
      return btn;
    })
  );

  const el = h(
    'div.screen-body',
    null,
    // 006: a grade vem antes do nome da sala (FR-003) — o jogo é a decisão principal.
    h('section.section.games-section', { 'aria-labelledby': 'jogos-title' }, h('h2', { id: 'jogos-title' }, icon('games'), 'Escolha o jogo'), grid),
    roomField,
    // Barra fixa embaixo, sempre visível (SC-004).
    h('div.create-bar', null, h('div.create-bar-inner', null, confirmHint, confirmBtn))
  );

  return {
    el,
    title: 'Criar sala',
    /** `animate`: a etapa entrou por navegação (não na primeira pintura nem ao restaurar). */
    enter(state, { animate = false } = {}) {
      active = true;
      const draft = (state && state.draft) || {};
      // Rascunho no histórico (voltar/girar) vence o jogo lembrado; sem rascunho, o último criado.
      selected = draft.game && byId.has(draft.game) ? draft.game : initialGame(games, readLastGame());
      if (roomInput) {
        roomTouched = Boolean(draft.roomTouched);
        roomInput.value = roomTouched && typeof draft.room === 'string' ? draft.room : '';
        refreshSuggestion();
        startNameSearch();
      }
      // O rascunho restaurado já aparece selecionado, sem `selecionar` (linha de base da etapa).
      render();
      // Catálogo maior que a tela: o jogo já selecionado aparece sem rolar (006, US1 cenário 2).
      // O primeiro já está no topo: sem medir a página bem no começo da transição (008, SC-006).
      if (selected && selected !== games[0].id) gameButtons.get(selected).scrollIntoView({ block: 'nearest', behavior: 'instant' });
      if (animate) stagger([...grid.children], { moment: 'central-lista-jogos' });
    },
    leave() {
      if (draftTimer) saveDraft();
      cancelMotion(el);
      active = false;
      stopNameSearch();
    },
    /** Página oculta: para a busca curta. */
    pause() {
      stopNameSearch();
    },
    /** Página visível de novo ou permissão de rede local concedida: refaz a busca curta. */
    resume() {
      if (active) startNameSearch();
    },
  };
}
