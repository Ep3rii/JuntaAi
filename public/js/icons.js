// Ícones de interface do JuntaAí: grade 24 px, traço 2 px, pontas arredondadas, cor = currentColor.
// Desenhos próprios (specs/004-identidade-juntaai). Use: h('button', null, icon('plus'), 'Criar sala').

const PATHS = {
  plus: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
  enter: '<path d="M14 4h3a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-3"/><path d="M4 12h10"/><path d="M10.5 8.5 14 12l-3.5 3.5"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.4"/><path d="M16 14.2a4.5 4.5 0 0 1 5 4.8"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1.2"/><rect x="14" y="4" width="6" height="6" rx="1.2"/><rect x="4" y="14" width="6" height="6" rx="1.2"/><path d="M14 14h2v2M20 14v.01M14 20h.01M17 17h3v3h-3z"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  network: '<circle cx="12" cy="12" r="2"/><circle cx="5" cy="6" r="1.6"/><circle cx="19" cy="6" r="1.6"/><circle cx="5" cy="18" r="1.6"/><circle cx="19" cy="18" r="1.6"/><path d="M6.3 7.2 10.5 10.6M17.7 7.2l-4.2 3.4M6.3 16.8l4.2-3.4M17.7 16.8l-4.2-3.4"/>',
  host: '<rect x="8" y="6" width="8" height="14" rx="2"/><path d="M11 17h2"/><path d="M5.5 5.5a8 8 0 0 0 0 9"/><path d="M18.5 5.5a8 8 0 0 1 0 9"/>',
  radar: '<circle cx="12" cy="12" r="1.6"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7"/><path d="M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  games: '<path d="M7 8h10a4 4 0 0 1 4 4v1.5a3 3 0 0 1-5.3 1.9L14.5 14h-5l-1.2 1.4A3 3 0 0 1 3 13.5V12a4 4 0 0 1 4-4z"/><path d="M7.5 10.5v3M6 12h3"/><path d="M16 11h.01M17.5 12.8h.01"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  panel: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h5M8 15h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
  crown: '<path d="M4 8l4 4 4-6 4 6 4-4-1.5 10h-13z"/><path d="M6.5 20h11"/>',
  home: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/><path d="M10 19v-5h4v5"/>',
  door: '<path d="M6 20V5.5A1.5 1.5 0 0 1 7.5 4h9A1.5 1.5 0 0 1 18 5.5V20"/><path d="M4 20h16"/><path d="M14 12h.01"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  warning: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4M12 17h.01"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8"/>',
  sparkles: '<path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z"/><path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  ban: '<circle cx="12" cy="12" r="8"/><path d="M6.4 6.4l11.2 11.2"/>',
  invite: '<rect x="7" y="3.5" width="10" height="17" rx="2.5"/><path d="M11 17.5h2"/><path d="M12 7.5v6M9.5 10.5h5"/>',
  ball: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M8.5 6.5a5 5 0 0 0-2 2"/>',
  clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M10 3h4"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4.5h11l-2.5 4 2.5 4H6"/>',
  notes: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 8.5h6M9 12h6M9 15.5h4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  hourglass: '<path d="M7 4h10M7 20h10"/><path d="M8 4c0 4 8 4 8 8s-8 4-8 8M16 4c0 4-8 4-8 8s8 4 8 8"/>',
  back: '<path d="M19 12H6M11.5 6L5.5 12l6 6"/>',
  edit: '<path d="M15.5 5.5l3 3L9 18l-4 1 1-4z"/><path d="M13.5 7.5l3 3"/>',
  // Aparência (007): disco dividido — metade sol (raios à esquerda), metade lua (cheia à direita).
  theme: '<circle cx="12" cy="12" r="5"/><path d="M12 7a5 5 0 0 1 0 10z" fill="currentColor"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M5.3 5.3l1.4 1.4M5.3 18.7l1.4-1.4"/>',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Ícone SVG inline (decorativo: aria-hidden). Os desenhos são constantes deste módulo,
 * nunca dados vindos da rede.
 * @param {keyof typeof PATHS} name
 * @param {string} [cls]
 */
export function icon(name, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `ic${cls ? ` ${cls}` : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = PATHS[name] || PATHS.sparkles;
  return svg;
}

/** Poses do mascote (specs/006-polimento-central › PoseDoMascote) → arquivo em /icons/. */
export const MASCOT_POSES = {
  padrao: 'mascote.svg',
  procurando: 'mascote-procurando.svg',
  esperando: 'mascote-esperando.svg',
  comemorando: 'mascote-comemorando.svg',
};

/** Artes já pedidas (a referência mantém a imagem na memória da página). */
const preloaded = new Map();

/** Baixa a arte de uma pose antes da hora: a celebração não abre só com o halo, esperando a rede. */
export function preloadMascot(pose) {
  if (typeof Image === 'undefined' || preloaded.has(pose) || !Object.prototype.hasOwnProperty.call(MASCOT_POSES, pose)) return;
  const img = new Image();
  img.src = `/icons/${MASCOT_POSES[pose]}`;
  preloaded.set(pose, img);
}

/**
 * Mascote do JuntaAí (img decorativa) com a classe `pose-<pose>`.
 * Pose desconhecida ou ausente = 'padrao'.
 * Com `{ halo: true }` (feature 007, FR-010), a arte vem dentro de `span.mascot-halo`, que pinta atrás
 * dela um disco `--halo-fill` com anel `--halo-ring` (a arte e as poses não mudam).
 * @param {string} [cls]
 * @param {keyof typeof MASCOT_POSES} [pose]
 * @param {{ halo?: boolean }} [opts]
 * @returns {HTMLElement} a `img`, ou o `span.mascot-halo` que a contém
 */
export function mascot(cls = 'mascot', pose = 'padrao', { halo = false } = {}) {
  const key = Object.prototype.hasOwnProperty.call(MASCOT_POSES, pose) ? pose : 'padrao';
  const img = document.createElement('img');
  img.className = `${cls || 'mascot'} pose-${key}`;
  img.src = `/icons/${MASCOT_POSES[key]}`;
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  if (!halo) return img;
  const wrap = document.createElement('span');
  wrap.className = 'mascot-halo';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.append(img);
  return wrap;
}

/**
 * Bloco colorido com a arte do jogo: usa /games/<id>/icon.svg quando o plugin fornece
 * (opcional) e, se não houver, o `icon` (emoji) declarado nas regras do jogo.
 */
export function gameArt(game, cls = 'game-art') {
  const box = document.createElement('span');
  box.className = cls;
  box.setAttribute('aria-hidden', 'true');
  const fallback = () => {
    box.textContent = game.icon || '🎲';
    box.classList.add('emoji');
  };
  if (!game.id) {
    fallback();
    return box;
  }
  const img = document.createElement('img');
  img.alt = '';
  img.src = `/games/${encodeURIComponent(game.id)}/icon.svg`;
  img.addEventListener('error', () => {
    img.remove();
    fallback();
  });
  box.append(img);
  return box;
}
