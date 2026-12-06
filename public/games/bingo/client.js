// Bingo — cliente (host e jogador). Contrato: specs/001-central-jogos-bingo/contracts/game-plugin.md
// Movimento (008, specs/008-animacoes/contracts/motion-ui.md › Bingo): estado final primeiro e só
// a diferença em relação à última pintura anima (a primeira pintura nunca anima, FR-008).
import { h, clear, fill, modal, avatar } from '/js/ui.js';
import { icon, preloadMascot } from '/js/icons.js';
import { enhanceSelect, pickerField } from '/js/picker.js';
import { entrar, destacar, selecionar, recusar, comemorar, cancelMotion } from '/js/motion.js';

const LETTERS = ['B', 'I', 'N', 'G', 'O'];
const CENTER = 12;
const AUTO_CHOICES = [0, 3, 5, 8, 10, 15, 20, 30, 45, 60];

const letterOf = (n) => LETTERS[Math.floor((n - 1) / 15)];

function ball(n, size = '') {
  if (!n) return h(`div.ball.empty${size ? `.${size}` : ''}`, { 'aria-label': 'Nenhum número sorteado' }, h('span.num', null, '?'));
  const l = letterOf(n);
  return h(
    `div.ball.l-${l}${size ? `.${size}` : ''}`,
    { 'aria-label': `${l} ${n}` },
    h('span.inner', null, h('span.letter', null, l), h('span.num', null, String(n)))
  );
}

/** Miniatura 5×5 do padrão de vitória. */
function patternPreview(view) {
  const cells = new Set(view.patternCells || [0, 1, 2, 3, 4]);
  return h(
    'div.pattern-mini',
    { 'aria-hidden': 'true', title: view.patternLabel },
    Array.from({ length: 25 }, (_, i) => h(`span${cells.has(i) ? '.on' : ''}`))
  );
}

/** Cartela somente leitura (vencedores no host). */
function staticCard(numbers, cells) {
  const win = new Set(cells || []);
  return h(
    'div.card.static',
    null,
    LETTERS.map((l) => h(`div.head.l-${l}`, null, l)),
    numbers.map((n, i) =>
      h(`div.cell${win.has(i) ? '.win' : ''}${i === CENTER ? '.free' : ''}`, null, i === CENTER ? '★' : String(n))
    )
  );
}

/**
 * Bola nova (bingo-sorteio) e a anterior entrando no histórico (bingo-historico). Só quando o
 * `current` mudou depois da primeira pintura.
 */
function animateDraw(stage, recent) {
  const b = stage.querySelector('.ball');
  if (b && !b.classList.contains('empty')) entrar(b, { from: 'bounce', moment: 'bingo-sorteio' });
  if (recent.firstElementChild) entrar(recent.firstElementChild, { from: 'left', moment: 'bingo-historico' });
}

/**
 * Anúncio discreto do vencedor (bingo-anuncio): o conteúdo entra enquanto a faixa/painel destaca, uma
 * vez (ao mesmo tempo, sem fila: ≤ 300 ms).
 */
function announce(el) {
  for (const child of el.children) entrar(child, { from: 'below', moment: 'bingo-anuncio' });
  destacar(el, { moment: 'bingo-anuncio' });
}

/**
 * Região viva invisível com o vencedor, para o leitor de tela (uma vez por vitória). Fica no body: o
 * painel do host pode estar oculto atrás da aba "Minha jogada". Não pode ser a faixa nem o painel:
 * eles são redesenhados e repetiriam o anúncio.
 */
function winnerLive() {
  const el = h('div.sr-only.bingo-live', { role: 'status', 'aria-live': 'polite', style: { position: 'fixed', top: '0', left: '0' } });
  document.body.append(el);
  return el;
}

/** Seletor de padrão com a explicação da opção escolhida abaixo (rótulos curtos cabem em 320 px). */
function patternField(sel, patterns) {
  return pickerField('Padrão de vitória', sel, patterns);
}

export function mount(root, api) {
  preloadMascot('comemorando');
  return api.role === 'host' ? mountHost(root, api) : mountPlayer(root, api);
}

// =====================================================================
// HOST
// =====================================================================

function mountHost(root, api) {
  let view = null;
  /** Linha de base (data-model.md › LinhaDeBase): `painted` falso = primeira pintura, nada anima. */
  let painted = false;
  let lastCurrent = null;
  let recentKey = null;
  let winnersShown = 0;
  let winnersKey = null;
  const live = winnerLive();

  const stage = h('div.ball-stage', { 'aria-live': 'polite' });
  const recent = h('div.recent');
  const counter = h('p.counter');
  const drawBtn = h('button.primary.block.big', { type: 'button' }, icon('ball'), 'Sortear número');
  const autoSel = h(
    'select',
    { 'aria-label': 'Sorteio automático' },
    AUTO_CHOICES.map((s) => h('option', { value: s }, s ? `A cada ${s} s` : 'Desligado'))
  );
  // Seletor da marca no lugar da lista nativa; o <select> oculto segue como fonte da verdade.
  const autoPicker = enhanceSelect(autoSel, { label: 'Sorteio automático' });
  const newRoundBtn = h('button', { type: 'button' }, icon('refresh'), 'Nova rodada');
  const patternInfo = h('div.pattern-info');

  const winnersPanel = h('section.panel.winners', { hidden: true });
  const board = h('div.board');
  const boardCells = new Map();
  LETTERS.forEach((l, r) => {
    board.append(h(`div.board-letter.l-${l}`, null, l));
    for (let c = 1; c <= 15; c++) {
      const n = r * 15 + c;
      const cell = h('div.board-cell', null, String(n));
      boardCells.set(n, cell);
      board.append(cell);
    }
  });
  const playersList = h('ul.players.ranking');
  const logList = h('ol.log');

  root.append(
    h(
      'div.grid-2.bingo-host',
      null,
      h(
        'div.stack',
        null,
        h(
          'section.panel.draw-panel',
          null,
          stage,
          recent,
          counter,
          drawBtn,
          h('label.field', { style: { marginTop: '12px' } }, h('span', null, icon('clock'), 'Sorteio automático'), autoPicker.el),
          h('div.row', { style: { marginTop: '12px' } }, patternInfo, h('div', { style: { marginLeft: 'auto' } }, newRoundBtn))
        ),
        winnersPanel
      ),
      h(
        'div.stack',
        null,
        h('section.panel', null, h('h2', null, icon('grid'), 'Números sorteados'), board),
        h('section.panel', null, h('h2', null, icon('flag'), 'Quem está perto'), playersList),
        h('section.panel', null, h('details', null, h('summary', null, h('strong', null, 'Registro da rodada')), logList))
      )
    )
  );

  async function send(type, payload, btn) {
    if (btn) btn.disabled = true;
    try {
      return await api.send(type, payload);
    } catch (err) {
      api.toast(err.message, 'error');
      return null;
    } finally {
      if (btn) btn.disabled = false;
      if (view) update(view);
    }
  }

  drawBtn.addEventListener('click', () => send('draw', {}, drawBtn));
  /** Mostra no seletor o intervalo que vale no servidor. */
  function syncAuto(v) {
    if (!AUTO_CHOICES.includes(v.autoDrawSec) && !autoSel.querySelector(`option[value="${v.autoDrawSec}"]`)) {
      autoSel.append(h('option', { value: v.autoDrawSec }, `A cada ${v.autoDrawSec} s`));
    }
    autoSel.value = String(v.autoDrawSec);
  }
  autoSel.addEventListener('change', async () => {
    const ok = await send('setAuto', { seconds: Number(autoSel.value) });
    // Falhou: volta ao valor do servidor mesmo com o foco ainda no seletor.
    if (ok === null && view) syncAuto(view);
  });
  newRoundBtn.addEventListener('click', () => {
    const submitBtn = h('button.primary.block.big', { type: 'submit' }, 'Começar nova rodada');
    const sel = h('select', { name: 'pattern' }, view.patterns.map((p) => h('option', { value: p.value, selected: p.value === view.pattern }, p.label)));
    const form = h(
      'form.stack',
      null,
      h('p.muted', null, 'Todos recebem novas cartelas e o sorteio recomeça.'),
      patternField(sel, view.patterns),
      submitBtn
    );
    const close = modal('Nova rodada', form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submitBtn.disabled) return;
      const ok = await send('newRound', { pattern: sel.value }, submitBtn);
      if (ok) close();
    });
  });

  function update(v) {
    view = v;
    // Bola atual e histórico: só redesenha o que mudou (uma pintura repetida não corta a animação).
    const drew = painted && v.current !== lastCurrent;
    if (!painted || v.current !== lastCurrent) {
      lastCurrent = v.current;
      cancelMotion(stage);
      fill(stage, ball(v.current, 'xl'));
    }
    const rk = v.drawn.slice(-6, -1).join(',');
    if (rk !== recentKey) {
      recentKey = rk;
      cancelMotion(recent);
      fill(recent,
        v.drawn
          .slice(-6, -1)
          .reverse()
          .map((n) => ball(n, 'sm'))
      );
    }
    if (drew && v.current) animateDraw(stage, recent);
    counter.textContent = `${v.drawn.length} de ${v.total} números · Rodada ${v.round}`;

    const finished = v.phase === 'finished';
    const exhausted = v.drawn.length >= v.total;
    drawBtn.disabled = finished || exhausted;
    fill(drawBtn, icon(finished ? 'trophy' : 'ball'), finished ? 'Rodada encerrada' : exhausted ? 'Todos os números sorteados' : 'Sortear número');
    syncAuto(v); // o seletor da marca mostra o valor do servidor mesmo com a lista aberta
    autoSel.disabled = finished || exhausted;
    fill(patternInfo, patternPreview(v), h('div', null, h('div.muted.small', null, 'Padrão'), h('strong', null, v.patternLabel)));

    // Tabuleiro
    const drawn = new Set(v.drawn);
    for (const [n, cell] of boardCells) {
      cell.classList.toggle('on', drawn.has(n));
      cell.classList.toggle('last', n === v.current);
    }

    // Vencedores: no host, o BINGO! é um anúncio discreto no painel (bingo-anuncio), sem confete.
    winnersPanel.hidden = !v.winners.length;
    if (!v.winners.length) live.textContent = '';
    // Só redesenha quando muda (uma pintura repetida não corta o anúncio).
    const wk = JSON.stringify([v.round, v.winners]);
    if (v.winners.length && wk !== winnersKey) {
      fill(winnersPanel, 
        h('h2', null, icon('trophy'), 'BINGO!'),
        v.winners.map((w) =>
          h('div.winner', null, h('div.winner-name', null, avatar(w.name), w.name), w.numbers ? staticCard(w.numbers, w.cells) : null)
        ),
        h('p.muted.small', null, 'Toque em "Nova rodada" para jogar de novo.')
      );
    }
    winnersKey = wk;
    if (painted && v.winners.length > winnersShown) announce(winnersPanel);
    winnersShown = v.winners.length;

    // Ranking
    clear(playersList);
    if (!v.players.length) playersList.append(h('li.empty', null, 'Nenhum jogador na sala.'));
    for (const p of v.players) {
      const badge =
        p.missing === null
          ? h('span.badge', null, 'sem cartela')
          : p.missing === 0
            ? h('span.badge.hot', null, 'BINGO!')
            : p.missing === 1
              ? h('span.badge.warm', null, 'falta 1 🔥')
              : h('span.badge', null, `faltam ${p.missing}`);
      playersList.append(
        h(
          'li',
          { style: { opacity: p.connected ? 1 : 0.6 } },
          avatar(p.name),
          h('span.name', null, p.name, p.connected ? null : h('span.muted.small', null, ' · desconectado')),
          h('span', { class: `dot${p.connected ? ' on' : ''}` }),
          badge
        )
      );
    }

    fill(logList, v.log.map((e) => h('li', null, h('time', null, new Date(e.at).toLocaleTimeString('pt-BR')), ' ', e.text)));
    painted = true;
  }

  return {
    update,
    onEvent(ev) {
      if (ev.kind === 'draw') {
        api.speak(`${ev.label.replace(' ', ', ')}`);
      } else if (ev.kind === 'winner') {
        api.speak(`Bingo! ${ev.name} venceu!`);
        live.textContent = `BINGO! ${ev.name} venceu!`;
      } else if (ev.kind === 'badClaim') {
        api.toast(`${ev.name} pediu BINGO, mas a cartela não está completa.`, 'error');
      }
    },
    unmount() {
      autoPicker.destroy();
      live.remove();
      cancelMotion(root);
    },
  };
}

// =====================================================================
// JOGADOR
// =====================================================================

function mountPlayer(root, api) {
  let view = null;
  /** Linha de base (data-model.md › LinhaDeBase): `painted` falso = primeira pintura, nada anima. */
  let painted = false;
  let lastCurrent = null;
  let recentKey = null;
  let bannerShown = false;
  let bannerKey = null;
  /** No painel do host (embutido), quem anuncia é o painel. */
  const live = api.embedded ? null : winnerLive();
  /** Celebração aberta (`comemorar`), fechada por rodada nova, sala encerrada ou `unmount`. */
  let party = null;
  const closeParty = () => {
    if (party) party.close();
    party = null;
  };
  let cardsKey = '';
  let cardEls = []; // [{ cells: HTMLElement[], missing: HTMLElement }]
  let claimLock = false;

  const stage = h('div.ball-stage.compact', { 'aria-live': 'polite' });
  const info = h('div.status-info');
  const recent = h('div.recent');
  const banner = h('div.winner-banner', { hidden: true });
  const cardsBox = h('div.cards');
  const miniBoard = h('div.board.mini');
  const miniCells = new Map();
  LETTERS.forEach((l, r) => {
    miniBoard.append(h(`div.board-letter.l-${l}`, null, l));
    for (let c = 1; c <= 15; c++) {
      const n = r * 15 + c;
      const cell = h('div.board-cell', null, String(n));
      miniCells.set(n, cell);
      miniBoard.append(cell);
    }
  });
  const claimBtn = h('button.bingo-btn', { type: 'button' }, 'BINGO!');

  root.append(
    h(
      'div.bingo-player',
      null,
      h('section.panel.status-bar', null, stage, h('div.status-text', null, info, recent)),
      banner,
      cardsBox,
      h('details.panel.all-drawn', null, h('summary', null, 'Ver todos os números sorteados'), miniBoard),
      h('div.claim-bar', null, claimBtn)
    )
  );

  claimBtn.addEventListener('click', async () => {
    if (claimLock) return;
    claimLock = true;
    claimBtn.disabled = true;
    try {
      await api.send('claim', {});
    } catch (err) {
      api.vibrate([80, 60, 80]);
      api.toast(err.message, 'error');
      recusar(claimBtn, { moment: 'bingo-recusa' });
    } finally {
      setTimeout(() => {
        claimLock = false;
        if (view) update(view);
      }, 3000);
    }
  });

  function buildCards(v) {
    clear(cardsBox);
    cardEls = v.cards.map((card, ci) => {
      const missing = h('div.card-missing');
      const cells = card.numbers.map((n, i) => {
        if (i === CENTER) return h('div.cell.free.marked', { 'aria-label': 'Casa livre' }, '★');
        const cell = h('button.cell', { type: 'button', 'aria-pressed': 'false' }, String(n));
        cell.addEventListener('click', () => toggle(ci, i, cell));
        return cell;
      });
      const el = h(
        'div.card-wrap',
        null,
        v.cards.length > 1 ? h('div.card-title.muted.small', null, `Cartela ${ci + 1}`) : null,
        h('div.card', null, LETTERS.map((l) => h(`div.head.l-${l}`, null, l)), cells),
        missing
      );
      cardsBox.append(el);
      return { cells, missing };
    });
  }

  async function toggle(ci, i, cell) {
    if (view.autoMark) return;
    const wasMarked = cell.classList.contains('marked');
    cell.classList.toggle('marked', !wasMarked); // otimista
    cell.setAttribute('aria-pressed', String(!wasMarked));
    // Estado final primeiro (classe aplicada); depois o retorno do toque.
    selecionar(cell, wasMarked ? { off: true, moment: 'bingo-desmarcar' } : { moment: 'bingo-marcar' });
    try {
      await api.send('mark', { card: ci, cell: i });
    } catch (err) {
      cell.classList.toggle('marked', wasMarked);
      cell.setAttribute('aria-pressed', String(wasMarked));
      api.vibrate(60);
      api.toast(err.message, 'error');
    }
  }

  function update(v) {
    view = v;
    const drew = painted && v.current !== lastCurrent;
    if (!painted || v.current !== lastCurrent) {
      lastCurrent = v.current;
      cancelMotion(stage);
      fill(stage, ball(v.current, 'lg'));
    }
    fill(info, 
      h('div', null, h('strong', null, v.patternLabel)),
      h('div.muted.small', null, `${v.drawn.length}/${v.total} sorteados · Rodada ${v.round}`)
    );
    const rk = v.drawn.slice(-6, -1).join(',');
    if (rk !== recentKey) {
      recentKey = rk;
      cancelMotion(recent);
      fill(recent,
        v.drawn
          .slice(-6, -1)
          .reverse()
          .map((n) => ball(n, 'xs'))
      );
    }
    if (drew && v.current) animateDraw(stage, recent);

    const key = `${v.round}|${v.cards.map((c) => c.numbers.join(',')).join('|')}`;
    if (key !== cardsKey) {
      cardsKey = key;
      buildCards(v);
    }
    const drawn = new Set(v.drawn);
    v.cards.forEach((card, ci) => {
      const els = cardEls[ci];
      if (!els) return;
      const marks = new Set(card.marks);
      const win = new Set(card.winningCells || []);
      card.numbers.forEach((n, i) => {
        if (i === CENTER) return;
        const cell = els.cells[i];
        const marked = marks.has(i);
        cell.classList.toggle('marked', marked);
        cell.setAttribute('aria-pressed', String(marked));
        cell.classList.toggle('win', win.has(i));
        cell.classList.toggle('just', n === v.current && v.autoMark);
        cell.disabled = v.autoMark;
        cell.classList.toggle('drawn-hint', v.autoMark && drawn.has(n));
      });
      els.cells[CENTER].classList.toggle('win', win.has(CENTER));
      els.missing.textContent = v.autoMark
        ? card.missing === 0
          ? '✅ Completa! Peça BINGO!'
          : card.missing === 1
            ? '🔥 Falta 1!'
            : `Faltam ${card.missing}`
        : '';
    });
    if (!v.cards.length) cardsBox.replaceChildren(h('p.empty', null, 'Aguardando cartelas…'));

    for (const [n, cell] of miniCells) cell.classList.toggle('on', drawn.has(n));

    const finished = v.phase === 'finished';
    banner.hidden = !finished;
    const iWon = finished && v.winners.some((w) => w.isYou);
    if (!finished && live) live.textContent = '';
    const title = iWon ? '🏆 Você fez BINGO!' : `🏆 BINGO de ${v.winners.map((w) => w.name).join(', ')}`;
    // Só redesenha quando muda (uma pintura repetida não corta o anúncio).
    if (finished && bannerKey !== title) {
      bannerKey = title;
      fill(banner, 
        h('div.title', null, title),
        h('div.muted.small', null, 'Aguarde o host iniciar a próxima rodada.')
      );
    }
    // Vitória de outro jogador: anúncio discreto na faixa (a celebração é só do vencedor).
    if (painted && finished && !bannerShown && !iWon) announce(banner);
    bannerShown = finished;
    // Estado novo que contradiz a celebração (rodada nova): fecha.
    if (!finished) closeParty();
    const ready = v.autoMark && v.cards.some((c) => c.missing === 0);
    claimBtn.disabled = claimLock || finished || !v.cards.length;
    claimBtn.classList.toggle('ready', ready && !finished);
    painted = true;
  }

  return {
    update,
    onEvent(ev) {
      if (ev.kind === 'draw') {
        api.vibrate(40);
      } else if (ev.kind === 'winner') {
        const me = api.me;
        if (me && ev.playerId === me.id) {
          api.vibrate([100, 50, 100, 50, 300]);
          // Também no "Jogar também": o painel do host só anuncia, e este é o aparelho do vencedor.
          party = comemorar({ title: 'BINGO!', subtitle: 'Você venceu! 🎉', moment: 'bingo-vitoria' });
        } else if (live) live.textContent = `BINGO! ${ev.name} venceu!`;
        // Vitória de outro: o anúncio discreto vem da faixa do vencedor (update).
      } else if (ev.kind === 'round') {
        closeParty();
        api.toast('Nova rodada! Suas cartelas foram renovadas.', 'success');
        api.vibrate(120);
      }
    },
    unmount() {
      closeParty();
      if (live) live.remove();
      cancelMotion(root);
    },
  };
}
