// Seletor da marca: substitui a lista nativa do <select> (no Android, um diálogo branco do sistema)
// por uma folha inferior (celular) ou cartão central (>= 720px) com as cores e fontes do JuntaAí.
//
// O <select> real continua no DOM, oculto, e segue sendo a fonte da verdade: o valor vai no
// formulário, `select.value` funciona e os ouvintes de 'change' continuam recebendo o evento.
//
//   import { enhanceSelect, pickerField } from '/js/picker.js';
//   const p = enhanceSelect(select, { label: 'Sorteio automático' }); // coloque p.el no lugar do select
//   const field = pickerField('Padrão', select, choices);             // rótulo + seletor + dica
import { h } from './ui.js';
import { icon } from './icons.js';
import { entrar, cancelMotion, motionEnabled } from './motion.js';
import { TOKENS } from './motion-core.js';

const pickers = new WeakMap();
const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const nativeIndex = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
/** Fechar a lista: `motion-picker-*` do app.css em 1,5 × --dur-fast (180 ms). */
const CLOSE_MS = TOKENS.dur.fast * 1.5;
let seq = 0;

/** Seletor já aprimorado de um <select> (ou undefined). */
export function getPicker(select) {
  return pickers.get(select);
}

/**
 * Aprimora um <select>. Retorna `{ el, trigger, select, sync, open, close, destroy }`:
 * `el` é o invólucro (botão + select oculto) — se o select já estava no DOM, ele é trocado no lugar;
 * senão, insira `el` onde o select iria. Mudanças feitas por código (opções, `disabled`, `value`,
 * `selectedIndex`) aparecem sozinhas; para `option.selected = true` chame `sync()`.
 *
 * opts.label: título da lista (padrão: o texto do <label> que envolve o seletor ou o aria-label).
 */
export function enhanceSelect(select, opts = {}) {
  const existing = pickers.get(select);
  if (existing) return existing;

  const id = `picker-${++seq}`;
  const valueEl = h('span.picker-value', { id: `${id}-value` });
  const trigger = h(
    'button.picker-trigger',
    { type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    valueEl
  );
  const el = h('span.picker');
  if (select.parentNode) select.parentNode.replaceChild(el, select);
  el.append(trigger, select);
  select.classList.add('picker-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  let sheet = null; // { overlay, list, rows, closing }

  const title = () => {
    if (opts.label) return opts.label;
    const label = el.closest('label');
    const span = label && label.querySelector(':scope > span:not(.picker):not(.field-hint)');
    const text = span ? span.textContent.trim() : '';
    return text || select.getAttribute('aria-label') || select.name || 'Escolha uma opção';
  };
  const options = () => Array.from(select.options);
  const selectedOption = () => select.options[nativeIndex.get.call(select)] || null;

  function sync() {
    if (sheet && !sheet.closing && !el.isConnected) close(false);
    const opt = selectedOption();
    valueEl.textContent = opt ? opt.label || opt.text : '';
    trigger.disabled = select.disabled;
    trigger.setAttribute('aria-label', `${title()}: ${valueEl.textContent}`);
    if (select.disabled && sheet) close(false);
    else if (sheet) renderRows();
    el.dispatchEvent(new CustomEvent('picker:sync', { bubbles: false }));
  }

  // Valor definido por código também atualiza o botão.
  Object.defineProperty(select, 'value', {
    configurable: true,
    get: () => nativeValue.get.call(select),
    set: (v) => {
      nativeValue.set.call(select, v);
      sync();
    },
  });
  Object.defineProperty(select, 'selectedIndex', {
    configurable: true,
    get: () => nativeIndex.get.call(select),
    set: (v) => {
      nativeIndex.set.call(select, v);
      sync();
    },
  });
  const observer = new MutationObserver(sync);
  observer.observe(select, { childList: true, subtree: true, attributes: true, characterData: true });
  select.addEventListener('change', sync);

  // ---------- lista ----------

  function renderRows() {
    const current = selectedOption();
    const focusedValue = sheet.list.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    sheet.list.replaceChildren();
    sheet.rows = options().map((opt, i) => {
      const desc = opt.dataset.description;
      const row = h(
        'li.picker-option',
        {
          id: `${id}-opt-${i}`,
          role: 'option',
          tabindex: '-1',
          'aria-selected': String(opt === current),
          'aria-disabled': opt.disabled ? 'true' : null,
          dataset: { value: opt.value },
        },
        h('span.picker-option-text', null, h('span.picker-option-label', null, opt.label || opt.text), desc ? h('span.picker-option-desc', null, desc) : null),
        h('span.picker-check', { 'aria-hidden': 'true' }, icon('check'))
      );
      row.addEventListener('click', () => choose(opt));
      return row;
    });
    sheet.list.append(...sheet.rows);
    if (focusedValue !== null) {
      const again = sheet.rows.find((r) => r.dataset.value === focusedValue);
      if (again) again.focus();
    }
  }

  const enabledRows = () => sheet.rows.filter((r) => r.getAttribute('aria-disabled') !== 'true');

  function move(delta, to) {
    const rows = enabledRows();
    if (!rows.length) return;
    let i = rows.indexOf(document.activeElement);
    if (to === 'first') i = 0;
    else if (to === 'last') i = rows.length - 1;
    else i = i < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, i + delta));
    rows[i].focus();
    rows[i].scrollIntoView({ block: 'nearest' });
  }

  function choose(opt) {
    // Durante a animação de fechar, um toque em outra linha não muda mais o valor.
    if (!sheet || sheet.closing) return;
    if (!el.isConnected) {
      close(false);
      return;
    }
    if (!opt || opt.disabled) return;
    const changed = selectedOption() !== opt;
    close(true);
    if (!changed) return;
    nativeValue.set.call(select, opt.value);
    sync();
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Captura em window: roda antes do Esc dos modais de ui.js (inclusive o Esc sintético que o
  // botão voltar do Android dispara no painel do host), então só a lista do topo fecha.
  function onKey(e) {
    if (!sheet) return;
    // Enquanto fecha, o Esc continua sendo da lista (não vaza para o modal de baixo).
    if (sheet.closing) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    // Campo removido/redesenhado com a lista aberta: fecha a lista órfã.
    if (!el.isConnected) {
      close(false);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close(true);
      return;
    }
    if (!sheet.overlay.contains(e.target) && e.target !== document && e.target !== document.body) return;
    const row = e.target.closest && e.target.closest('.picker-option');
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'Home':
        e.preventDefault();
        move(0, 'first');
        break;
      case 'End':
        e.preventDefault();
        move(0, 'last');
        break;
      case 'Enter':
      case ' ':
        if (row) {
          e.preventDefault();
          choose(options()[sheet.rows.indexOf(row)]);
        }
        break;
      case 'Tab':
        e.preventDefault(); // mantém o foco dentro da lista
        move(e.shiftKey ? -1 : 1);
        break;
      default:
        typeahead(e);
    }
  }

  let typed = '';
  let typedAt = 0;
  function typeahead(e) {
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    const now = Date.now();
    typed = now - typedAt > 700 ? e.key.toLowerCase() : typed + e.key.toLowerCase();
    typedAt = now;
    const hit = enabledRows().find((r) => r.textContent.trim().toLowerCase().startsWith(typed));
    if (hit) {
      hit.focus();
      hit.scrollIntoView({ block: 'nearest' });
    }
  }

  function open() {
    if (sheet || select.disabled) return;
    const titleId = `${id}-title`;
    const list = h('ul.picker-list', { role: 'listbox', 'aria-labelledby': titleId });
    const overlay = h(
      // .modal-overlay: o botão voltar do Android (host.js) trata a lista como um diálogo aberto.
      'div.modal-overlay.picker-overlay',
      { onclick: (e) => e.target === overlay && close(true) },
      h(
        'div.picker-sheet',
        { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
        h('span.picker-grip', { 'aria-hidden': 'true' }),
        h('h2.picker-title', { id: titleId }, title()),
        list
      )
    );
    sheet = { overlay, list, rows: [], closing: false };
    renderRows();
    window.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    // Fundo esmaece (mesma entrada das janelas de ui.js); a folha sobe pelo CSS (motion-picker-up).
    entrar(overlay, { from: 'fade' });
    trigger.setAttribute('aria-expanded', 'true');
    const start = sheet.rows.find((r) => r.getAttribute('aria-selected') === 'true') || enabledRows()[0];
    if (start) {
      start.focus({ preventScroll: true });
      start.scrollIntoView({ block: 'center' });
    }
  }

  function close(returnFocus) {
    if (!sheet || sheet.closing) return;
    const { overlay } = sheet;
    sheet.closing = true;
    // Sai da pilha de "diálogos abertos" (botão voltar) já no início da animação.
    overlay.classList.remove('modal-overlay');
    trigger.setAttribute('aria-expanded', 'false');
    const done = () => {
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      sheet = null;
    };
    cancelMotion(overlay); // a entrada (se ainda corre) termina antes da saída do CSS
    // Sem movimento (aparelho, opção do app, página oculta): fecha na hora.
    if (!motionEnabled()) done();
    else {
      overlay.classList.add('closing');
      setTimeout(done, CLOSE_MS);
    }
    if (returnFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener('click', open);
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open();
    }
  });

  function destroy() {
    close(false);
    observer.disconnect();
    select.removeEventListener('change', sync);
    delete select.value;
    delete select.selectedIndex;
    pickers.delete(select);
  }

  const picker = { el, trigger, select, sync, open, close: () => close(true), destroy };
  pickers.set(select, picker);
  sync();
  return picker;
}

/**
 * Campo pronto: rótulo + seletor da marca + dica abaixo com a `description` da opção escolhida (P13).
 *   pickerField('Padrão de vitória', selectEl, [{ value, label, description }])
 *   pickerField('Cartelas', { name: 'cards', value: 2, choices: [{ value: 1, label: '1' }, …] })
 * `labelText` pode misturar ícone e texto (array). Opções podem trazer a descrição em
 * `data-description`; `choices` (opcional) preenche isso a partir de `description`.
 * Retorna o <label.field>; o seletor fica em getPicker(select).
 */
export function pickerField(labelText, selectOrSpec, choices) {
  let select = selectOrSpec;
  if (!(select instanceof HTMLSelectElement)) {
    const spec = selectOrSpec || {};
    choices = spec.choices || choices || [];
    select = h(
      'select',
      { name: spec.name },
      choices.map((c) => h('option', { value: c.value, selected: String(c.value) === String(spec.value) }, c.label))
    );
  }
  if (choices) {
    for (const opt of select.options) {
      const c = choices.find((x) => String(x.value) === opt.value);
      if (c && c.description) opt.dataset.description = c.description;
    }
  }
  const hint = h('span.field-hint', { 'aria-live': 'polite' });
  const label = h('label.field', null, h('span', null, labelText), select, hint);
  const picker = enhanceSelect(select);
  const syncHint = () => {
    const opt = select.options[select.selectedIndex];
    hint.textContent = (opt && opt.dataset.description) || '';
    hint.hidden = !hint.textContent;
  };
  picker.el.addEventListener('picker:sync', syncHint);
  syncHint();
  picker.sync(); // o título agora vem do rótulo
  return label;
}
