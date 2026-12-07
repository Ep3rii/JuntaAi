/**
 * Catálogo de jogos da central (compartilhado entre o host Node.js e o host do app).
 * Para adicionar um jogo:
 * 1. crie public/core/games/<id>.js seguindo specs/001-central-jogos-bingo/contracts/game-plugin.md;
 * 2. crie public/games/<id>/client.js (+ style.css);
 * 3. registre-o abaixo.
 */
import * as bingo from './bingo.js';
import * as velha from './velha.js';
import * as quatro from './quatro.js';

const plugins = [bingo, velha, quatro];

export const games = {};
for (const plugin of plugins) {
  if (!plugin || !plugin.meta || !plugin.meta.id || typeof plugin.create !== 'function') {
    throw new Error('Plugin de jogo inválido.');
  }
  if (!/^[a-z0-9-]+$/.test(plugin.meta.id)) throw new Error(`id de jogo inválido: ${plugin.meta.id}`);
  games[plugin.meta.id] = plugin;
}

/** Metadados públicos para a central (lista de jogos). */
export function catalog() {
  return Object.values(games).map((g) => ({
    id: g.meta.id,
    name: g.meta.name,
    icon: g.meta.icon,
    description: g.meta.description,
    minPlayers: g.meta.minPlayers,
    maxPlayers: g.meta.maxPlayers,
    // Opcionais (feature 006): a central usa valores padrão quando ausentes.
    playersLabel: g.meta.playersLabel,
    shortDescription: g.meta.shortDescription,
    color: g.meta.color,
  }));
}

export default games;
