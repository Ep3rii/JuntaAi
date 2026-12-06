/**
 * API da sala independente de transporte. Usada por:
 *  - server/app.js (host Node.js: módulo `http`);
 *  - public/js/native-host.js (host no app Android: plugin nativo LocalServer);
 *  - transporte local do painel do host no app (chamadas em processo).
 *
 * ApiRequest  = { method, path, query: URLSearchParams, headers: {[lowercase]: string},
 *                 body: string, remoteAddress: string, local?: boolean }
 * ApiResponse = { status, headers, body: string }
 *             | { status: 200, sse: true, open(stream) => detach }
 *   stream    = { send(obj), close(), destroy() }
 */
import { Hub } from './hub.js';
import { GameError } from './errors.js';
import defaultGames from './games/index.js';
import qrcode from './vendor/qrcode.mjs';

export const VERSION = '3.4.0';
export const MAX_BODY = 16 * 1024;
export const HEARTBEAT_MS = 15000;
/** Sem sinal (ping/ação) do jogador por este tempo => conexão considerada morta. */
export const STALE_MS = 35000;
/** Desconectado por mais tempo que isso sai da sala (lobby / durante um jogo). */
export const REMOVE_AFTER = { lobby: 60000, game: 5 * 60000 };

const KEY_MAX_FAILS = 10;
const KEY_WINDOW_MS = 60000;
const KEY_BLOCK_MS = 60000;

export function isLoopbackAddress(a) {
  a = String(a || '');
  return a === '::1' || a === '::ffff:127.0.0.1' || a.startsWith('127.') || a.startsWith('::ffff:127.');
}

/** Comparação em tempo constante (não vaza o tamanho do prefixo correto). */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function randomKey() {
  const buf = new Uint8Array(3);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function json(status, obj, extraHeaders) {
  return {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
    body: JSON.stringify(obj),
  };
}

function hostnameOf(hostHeader) {
  const h = String(hostHeader || '').toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.split(':')[0];
}

/**
 * @param {object} [opts]
 * @param {string} [opts.hostKey]
 * @param {boolean} [opts.trustLoopback=true]
 * @param {object} [opts.games]
 * @param {() => number} [opts.random]
 * @param {string} [opts.roomName]
 * @param {() => string[]} [opts.joinUrls]  URLs de entrada anunciadas
 * @param {(msg: string) => void} [opts.log]
 */
export function createApi(opts = {}) {
  const hostKey = opts.hostKey || randomKey();
  const trustLoopback = opts.trustLoopback !== false;
  const log = opts.log || (() => {});
  const joinUrls = opts.joinUrls || (() => []);
  const hub = new Hub({ games: opts.games || defaultGames, random: opts.random, log, roomName: opts.roomName });

  // ---------- privilégio de host ----------

  const keyFailures = new Map(); // endereço -> { count, since, blockedUntil }

  function keyMatches(req, key) {
    if (!key) return false;
    const ip = req.remoteAddress || '';
    const now = Date.now();
    let rec = keyFailures.get(ip);
    if (rec && rec.blockedUntil > now) return false;
    if (safeEqual(String(key), hostKey)) {
      keyFailures.delete(ip);
      return true;
    }
    if (!rec || now - rec.since > KEY_WINDOW_MS) rec = { count: 0, since: now, blockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= KEY_MAX_FAILS) rec.blockedUntil = now + KEY_BLOCK_MS;
    keyFailures.set(ip, rec);
    if (keyFailures.size > 1000) keyFailures.clear();
    return false;
  }

  /**
   * Loopback só vale como host se o cabeçalho Host também for local: impede que uma página de
   * outro site, aberta no aparelho host, use DNS rebinding para se passar pelo host.
   */
  function isTrustedLocal(req) {
    if (req.local === true) return true;
    if (!trustLoopback || !isLoopbackAddress(req.remoteAddress)) return false;
    const name = hostnameOf(req.headers.host);
    return name === 'localhost' || name === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(name);
  }

  function isHostRequest(req, key) {
    return isTrustedLocal(req) || keyMatches(req, key);
  }

  /** POSTs exigem JSON e mesma origem (bloqueia CSRF de outros sites). */
  function checkPostOrigin(req) {
    if (req.local === true) return;
    const type = String(req.headers['content-type'] || '').toLowerCase();
    if (!type.startsWith('application/json')) throw new GameError('Envie os dados como JSON.', 415);
    const origin = req.headers.origin;
    if (origin === undefined) return;
    let originHost = '';
    try {
      originHost = origin === 'null' ? '' : new URL(origin).host;
    } catch {
      originHost = '';
    }
    if (!originHost || originHost.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
      throw new GameError('Origem não permitida.', 403);
    }
  }

  function parseBody(req) {
    const raw = req.body || '';
    if (raw.length > MAX_BODY) throw new GameError('Requisição muito grande.', 413);
    if (!raw) return {};
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new GameError('JSON inválido.');
    }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }

  // ---------- SSE ----------

  function events(req) {
    const q = req.query;
    if (q.get('as') === 'host') {
      if (!isHostRequest(req, q.get('key'))) return json(403, { ok: false, error: 'Chave de host inválida.' });
      return { status: 200, sse: true, open: (stream) => hub.attachHost(stream) };
    }
    const pid = q.get('pid');
    return { status: 200, sse: true, open: (stream) => hub.attachPlayer(pid, stream) };
  }

  // ---------- roteamento ----------

  function route(req) {
    const key = `${req.method} ${req.path}`;
    switch (key) {
      case 'GET /api/info': {
        const isHost = isHostRequest(req, req.query.get('key'));
        const urls = joinUrls();
        return json(200, {
          ok: true,
          isHost,
          joinUrl: urls[0] || null,
          urls,
          hostKey: isHost ? hostKey : null,
          roomName: hub.roomName,
          version: VERSION,
        });
      }
      case 'GET /api/room': {
        // Informação pública para a lista de salas do app (CORS liberado; sem dados sensíveis).
        const lobby = hub.lobby();
        return json(
          200,
          {
            ok: true,
            app: 'juntaai',
            roomName: hub.roomName,
            game: hub.active ? { id: hub.active.id, name: hub.active.plugin.meta.name, icon: hub.active.plugin.meta.icon } : null,
            players: lobby.players.length,
            version: VERSION,
          },
          { 'Access-Control-Allow-Origin': '*' }
        );
      }
      case 'GET /api/qr.svg': {
        const text = req.query.get('text') || '';
        if (!text || text.length > 512) return json(400, { ok: false, error: 'Texto inválido.' });
        return { status: 200, headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' }, body: qrSvg(text) };
      }
      case 'GET /api/events':
        return events(req);
      case 'POST /api/ping': {
        checkPostOrigin(req);
        const body = parseBody(req);
        return json(200, { ok: true, known: hub.touch(body.pid) });
      }
      case 'POST /api/join': {
        checkPostOrigin(req);
        const body = parseBody(req);
        const player = hub.join(body.name, body.pid);
        return json(200, { ok: true, pid: player.pid, name: player.name, id: player.id });
      }
      case 'POST /api/action': {
        checkPostOrigin(req);
        const body = parseBody(req);
        let actor;
        if (body.as === 'host') {
          if (!isHostRequest(req, body.key)) throw new GameError('Ação permitida apenas para o host.', 403);
          actor = { role: 'host' };
        } else {
          const player = hub.playerByPid(body.pid);
          if (!player) throw new GameError('Você não está na sala. Entre novamente.', 401);
          hub.touch(player.pid);
          actor = { role: 'player', player };
        }
        const result = hub.action(actor, body.scope, body.type, body.payload);
        return json(200, result === undefined ? { ok: true } : { ok: true, result });
      }
      default:
        return json(404, { ok: false, error: 'Rota não encontrada.' });
    }
  }

  /** Trata uma requisição. Nunca lança: erros viram respostas JSON. */
  function handle(req) {
    try {
      return route(req);
    } catch (err) {
      if (err instanceof GameError) return json(err.status, { ok: false, error: err.message });
      log(`erro interno: ${err && err.stack}`);
      return json(500, { ok: false, error: 'Erro interno do servidor.' });
    }
  }

  const sweeper = setInterval(() => hub.sweepStale(STALE_MS, Date.now(), opts.removeAfter || REMOVE_AFTER), 5000);
  if (sweeper.unref) sweeper.unref();

  return {
    hub,
    hostKey,
    handle,
    isHostRequest,
    close() {
      clearInterval(sweeper);
      hub.close();
    },
  };
}

export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  return qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}
