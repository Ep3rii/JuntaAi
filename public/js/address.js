// Interpretação do endereço de sala digitado pelo usuário (sem dependências de DOM).

export const DEFAULT_PORT = 8080;

function validHost(host) {
  if (!host || host.length > 253) return false;
  if (/^\d+(\.\d+){3}$/.test(host)) return host.split('.').every((n) => Number(n) <= 255 && String(Number(n)) === n);
  if (/^[\d.]+$/.test(host)) return false; // parece IP, mas incompleto
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(host);
}

function validPort(p) {
  return Number.isInteger(p) && p >= 1 && p <= 65535;
}

/**
 * Aceita "IP", "IP:porta", "nome.local:porta" ou URL completa "http://IP:porta/...".
 * @returns {{host:string, port:number, base:string} | null}  base = "http://host:porta/"
 */
export function parseAddress(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  let host;
  let port;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    if (u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    host = u.hostname;
    port = u.port ? Number(u.port) : 80;
  } else {
    s = s.replace(/\/+$/, '');
    const m = /^([^:/\s]+)(?::(\d{1,5}))?$/.exec(s);
    if (!m) return null;
    host = m[1];
    port = m[2] ? Number(m[2]) : DEFAULT_PORT;
  }
  host = host.toLowerCase();
  if (!validHost(host) || !validPort(port)) return null;
  return { host, port, base: `http://${host}${port === 80 ? '' : `:${port}`}/` };
}

/**
 * URL da tela do jogador servida pelo host, já com o nome, o modo app e o tema escolhido.
 * `theme` entra sempre que é `auto`, `light` ou `dark`: assim a volta ao Automático também chega à
 * sala que já guardou Claro ou Escuro (specs/007-tema-claro-escuro/contracts/appearance-ui.md ›
 * URL do jogador).
 * `reduceMotion: true` (008) acrescenta `#motion=reduce`: o fragmento nunca vai para a rede. Só a opção
 * ligada viaja; assim, entrar de novo não desliga a que o jogador ligou dentro da sala.
 */
export function playerUrl(base, { name, app, theme, reduceMotion } = {}) {
  const qs = new URLSearchParams();
  if (app) qs.set('app', '1');
  if (name) qs.set('name', name);
  if (theme === 'auto' || theme === 'light' || theme === 'dark') qs.set('theme', theme);
  const q = qs.toString();
  return `${base}${q ? `?${q}` : ''}${reduceMotion === true ? '#motion=reduce' : ''}`;
}
