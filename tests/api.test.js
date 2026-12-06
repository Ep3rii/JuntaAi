// Testes da API compartilhada (public/core/api.js) usada diretamente, sem HTTP,
// do transporte local do painel do host e da ponte com o plugin nativo (falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../public/core/api.js';
import { createLocalTransport, startNativeHost } from '../public/js/native-host.js';
import { parseAddress, playerUrl } from '../public/js/address.js';

const KEY = 'APIKEY';

function req(method, path, { query = '', headers = {}, body, remoteAddress = '10.0.0.9', local } = {}) {
  return {
    method,
    path,
    query: new URLSearchParams(query),
    headers,
    body: body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body),
    remoteAddress,
    local,
  };
}

const JSON_HEADERS = { 'content-type': 'application/json', host: '10.0.0.5:8080' };
const parse = (out) => JSON.parse(out.body);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function fakeStream() {
  const messages = [];
  return {
    messages,
    closed: false,
    send(obj) {
      messages.push(JSON.parse(JSON.stringify(obj)));
    },
    close() {
      this.closed = true;
    },
    destroy() {
      this.closed = true;
    },
  };
}

function newApi(extra) {
  return createApi({ hostKey: KEY, trustLoopback: false, roomName: 'Sala Teste', ...extra });
}

test('local:true tem privilégio de host sem chave e sem JSON content-type', async (t) => {
  const api = newApi();
  t.after(() => api.close());

  const info = parse(api.handle(req('GET', '/api/info', { local: true })));
  assert.equal(info.isHost, true);
  assert.equal(info.hostKey, KEY);

  const out = api.handle(
    req('POST', '/api/action', { local: true, body: { as: 'host', scope: 'lobby', type: 'startGame', payload: { gameId: 'bingo' } } })
  );
  assert.equal(out.status, 200, out.body);
  assert.equal(api.hub.active.id, 'bingo');

  // Sem local: exige JSON e, sem chave, nega o host.
  const noJson = api.handle(req('POST', '/api/action', { body: { as: 'host', scope: 'lobby', type: 'endGame' } }));
  assert.equal(noJson.status, 415);
  const noKey = api.handle(req('POST', '/api/action', { headers: JSON_HEADERS, body: { as: 'host', scope: 'lobby', type: 'endGame' } }));
  assert.equal(noKey.status, 403);
  const remoteInfo = parse(api.handle(req('GET', '/api/info')));
  assert.equal(remoteInfo.isHost, false);
  assert.equal(remoteInfo.hostKey, null);
});

test('local:true ignora a checagem de Origin', async (t) => {
  const api = newApi();
  t.after(() => api.close());
  const out = api.handle(
    req('POST', '/api/join', { local: true, headers: { origin: 'http://evil.example', host: 'localhost' }, body: { name: 'Ana' } })
  );
  assert.equal(out.status, 200);
  const blocked = api.handle(
    req('POST', '/api/join', { headers: { ...JSON_HEADERS, origin: 'http://evil.example' }, body: { name: 'Bia' } })
  );
  assert.equal(blocked.status, 403);
});

test('/api/room é público, com CORS e sem a chave de host', async (t) => {
  const api = newApi();
  t.after(() => api.close());
  let out = api.handle(req('GET', '/api/room'));
  assert.equal(out.status, 200);
  assert.equal(out.headers['Access-Control-Allow-Origin'], '*');
  let room = parse(out);
  assert.equal(room.app, 'juntaai');
  assert.equal(room.roomName, 'Sala Teste');
  assert.equal(room.game, null);
  assert.equal(room.players, 0);
  assert.ok(!out.body.includes(KEY), 'não pode vazar a chave');
  assert.ok(!('hostKey' in room));

  api.handle(req('POST', '/api/join', { headers: JSON_HEADERS, body: { name: 'Ana' } }));
  api.handle(req('POST', '/api/action', { local: true, body: { as: 'host', scope: 'lobby', type: 'startGame', payload: { gameId: 'bingo' } } }));
  out = api.handle(req('GET', '/api/room'));
  room = parse(out);
  assert.equal(room.players, 1);
  assert.equal(room.game.id, 'bingo');
  assert.ok(!out.body.includes(KEY));
});

test('SSE via open(stream) entrega o estado e respeita permissões', async (t) => {
  const api = newApi();
  t.after(() => api.close());

  const denied = api.handle(req('GET', '/api/events', { query: 'as=host' }));
  assert.equal(denied.status, 403);
  assert.ok(!denied.sse);

  const hostOut = api.handle(req('GET', '/api/events', { query: `as=host&key=${KEY}` }));
  assert.equal(hostOut.sse, true);
  const hostStream = fakeStream();
  const detach = hostOut.open(hostStream);
  assert.equal(typeof detach, 'function');
  assert.equal(hostStream.messages[0].type, 'state');
  assert.equal(hostStream.messages[0].lobby.players.length, 0);

  const join = parse(api.handle(req('POST', '/api/join', { headers: JSON_HEADERS, body: { name: 'Ana' } })));
  const playerOut = api.handle(req('GET', '/api/events', { query: `pid=${join.pid}` }));
  const playerStream = fakeStream();
  playerOut.open(playerStream);
  assert.equal(playerStream.messages[0].type, 'state');
  assert.equal(playerStream.messages[0].you.name, 'Ana');

  await tick(5);
  const last = hostStream.messages.at(-1);
  assert.equal(last.lobby.players.length, 1);
  assert.equal(last.lobby.players[0].connected, true);

  const unknown = fakeStream();
  api.handle(req('GET', '/api/events', { query: 'pid=nao-existe' })).open(unknown);
  assert.equal(unknown.messages[0].type, 'unknown');
  assert.equal(unknown.closed, true);
  detach();
});

test('transporte local: post/getInfo/connect como net.js', async (t) => {
  const api = newApi();
  t.after(() => api.close());
  const local = createLocalTransport(api);

  const info = await local.getInfo();
  assert.equal(info.isHost, true);

  const joined = await local.post('/api/join', { name: 'Caio' });
  assert.equal(joined.ok, true);
  await assert.rejects(local.post('/api/action', { as: 'player', pid: 'x', scope: 'lobby', type: 'leave' }), (err) => {
    assert.equal(err.status, 401);
    assert.match(err.message, /não está na sala/);
    return true;
  });

  const events = [];
  let syncCalls = 0;
  const conn = local.connect({
    as: 'host',
    onMessage: (m) => events.push(['msg', m]),
    onStatus: (s) => events.push(['status', s]),
  });
  syncCalls = events.length;
  assert.equal(syncCalls, 0, 'entrega deve ser assíncrona');
  await tick(5);
  assert.deepEqual(events[0], ['status', 'online']);
  assert.equal(events[1][0], 'msg');
  assert.equal(events[1][1].type, 'state');

  // A mensagem entregue é uma cópia (não compartilha objetos com o núcleo).
  events[1][1].lobby.players.push({ fake: true });
  await local.post('/api/action', { as: 'host', scope: 'lobby', type: 'startGame', payload: { gameId: 'bingo' } });
  await tick(5);
  const last = events.at(-1)[1];
  assert.equal(last.game.id, 'bingo');
  assert.equal(last.lobby.players.length, 1);

  conn.close();
  const before = events.length;
  await local.post('/api/action', { as: 'host', scope: 'lobby', type: 'endGame' });
  await tick(5);
  assert.equal(events.length, before, 'nada chega depois de close()');
});

/** Plugin LocalServer falso, conforme specs/002-app-android/contracts/native-bridge.md. */
function fakeLocalServer({ port = 8081, addresses = ['192.168.0.7'] } = {}) {
  const listeners = {};
  const calls = [];
  const responses = new Map();
  const streams = new Map(); // id -> { data: string[], closed }
  let addrs = addresses;
  const record = (name, arg) => calls.push([name, arg]);
  return {
    calls,
    responses,
    streams,
    setAddresses(list) {
      addrs = list;
    },
    emit(event, data) {
      for (const cb of listeners[event] || []) cb(data);
    },
    listenerCount(event) {
      return (listeners[event] || []).length;
    },
    async addListener(event, cb) {
      (listeners[event] ||= []).push(cb);
      return {
        remove: async () => {
          listeners[event] = (listeners[event] || []).filter((x) => x !== cb);
        },
      };
    },
    async start(opts) {
      record('start', opts);
      return { port, addresses: addrs };
    },
    async stop() {
      record('stop');
    },
    async getAddresses() {
      return { addresses: addrs };
    },
    async respond(opts) {
      record('respond', opts);
      responses.set(opts.id, opts);
    },
    async openStream({ id }) {
      record('openStream', { id });
      streams.set(id, { data: [], closed: false });
    },
    async streamWrite({ id, data }) {
      const s = streams.get(id);
      if (!s || s.closed) throw new Error('fluxo fechado');
      s.data.push(data);
    },
    async streamClose({ id }) {
      record('streamClose', { id });
      const s = streams.get(id);
      if (s) s.closed = true;
    },
  };
}

function sseMessages(stream) {
  return stream.data
    .filter((d) => d.startsWith('data: '))
    .map((d) => JSON.parse(d.slice(6).trim()));
}

test('ponte nativa: request -> api.handle -> respond / openStream (plugin falso)', async () => {
  const server = fakeLocalServer();
  const changes = [];
  const host = await startNativeHost({
    server,
    roomName: 'Sala de Ana',
    onAddressesChange: (list, port) => changes.push([list, port]),
    log: () => {},
  });
  try {
    assert.deepEqual(server.calls.find((c) => c[0] === 'start')[1], { port: 8080, serviceName: 'Sala de Ana' });
    assert.equal(host.port, 8081);
    assert.equal(server.listenerCount('request'), 1);

    // Requisição comum (com cabeçalhos em caixa mista e endereço "/ip").
    server.emit('request', {
      id: 'r1',
      method: 'GET',
      path: '/api/info',
      query: '',
      headers: { Host: '192.168.0.7:8081' },
      body: '',
      remoteAddress: '/192.168.0.20',
    });
    await tick(5);
    const info = JSON.parse(server.responses.get('r1').body);
    assert.equal(server.responses.get('r1').status, 200);
    assert.equal(info.isHost, false);
    assert.equal(info.joinUrl, 'http://192.168.0.7:8081/');
    assert.equal(info.roomName, 'Sala de Ana');

    server.emit('request', {
      id: 'r2',
      method: 'POST',
      path: '/api/join',
      query: '',
      headers: { 'Content-Type': 'application/json', Host: '192.168.0.7:8081', Origin: 'http://192.168.0.7:8081' },
      body: JSON.stringify({ name: 'Bia' }),
      remoteAddress: '192.168.0.20',
    });
    await tick(5);
    const joined = JSON.parse(server.responses.get('r2').body);
    assert.equal(joined.ok, true);

    // SSE do jogador.
    server.emit('request', {
      id: 's1',
      method: 'GET',
      path: '/api/events',
      query: `pid=${joined.pid}`,
      headers: { host: '192.168.0.7:8081' },
      body: '',
      remoteAddress: '192.168.0.20',
    });
    await tick(10);
    assert.ok(server.streams.has('s1'));
    assert.ok(!server.responses.has('s1'));
    const stream = server.streams.get('s1');
    assert.equal(stream.data[0], 'retry: 2000\n\n');
    const first = sseMessages(stream)[0];
    assert.equal(first.type, 'state');
    assert.equal(first.you.name, 'Bia');
    assert.ok(stream.data.every((d) => d.endsWith('\n\n')));

    // O painel (transporte local) vê o jogador conectado e inicia o jogo.
    const panel = [];
    const conn = host.transport.connect({ as: 'host', onMessage: (m) => panel.push(m), onStatus: () => {} });
    await tick(5);
    assert.equal(panel.at(-1).lobby.players[0].connected, true);
    await host.transport.post('/api/action', { as: 'host', scope: 'lobby', type: 'startGame', payload: { gameId: 'bingo' } });
    await tick(10);
    assert.equal(sseMessages(stream).at(-1).game.id, 'bingo');

    // Cliente desconectou: streamClosed desanexa o fluxo do hub.
    server.emit('streamClosed', { id: 's1' });
    await tick(10);
    assert.equal(panel.at(-1).lobby.players[0].connected, false);

    // Jogador desconhecido: recebe "unknown" e o fluxo é fechado pelo JS.
    server.emit('request', { id: 's2', method: 'GET', path: '/api/events', query: 'pid=zzz', headers: {}, body: '', remoteAddress: '192.168.0.30' });
    await tick(10);
    assert.equal(sseMessages(server.streams.get('s2'))[0].type, 'unknown');
    assert.equal(server.streams.get('s2').closed, true);

    // Endereços mudaram (ex.: hotspot ligado).
    server.setAddresses(['192.168.43.1']);
    await host.refreshAddresses();
    assert.deepEqual(changes, [[['192.168.43.1'], 8081]]);
    const info2 = await host.transport.getInfo();
    assert.equal(info2.joinUrl, 'http://192.168.43.1:8081/');
    conn.close();
  } finally {
    await host.stop();
  }
  assert.ok(server.calls.some((c) => c[0] === 'stop'));
  assert.equal(server.listenerCount('request'), 0);
  assert.equal(server.listenerCount('streamClosed'), 0);
});

test('ponte nativa: falha ao iniciar o servidor rejeita e limpa ouvintes', async () => {
  const server = fakeLocalServer();
  server.start = async () => {
    throw new Error('Porta ocupada');
  };
  await assert.rejects(startNativeHost({ server, log: () => {} }), /Porta ocupada/);
  assert.equal(server.listenerCount('request'), 0);
});

test('endereço digitado: IP, IP:porta e URL', () => {
  assert.deepEqual(parseAddress('192.168.0.10'), { host: '192.168.0.10', port: 8080, base: 'http://192.168.0.10:8080/' });
  assert.equal(parseAddress(' 192.168.0.10:8081 ').base, 'http://192.168.0.10:8081/');
  assert.equal(parseAddress('http://192.168.0.10:8082/').base, 'http://192.168.0.10:8082/');
  assert.equal(parseAddress('http://192.168.0.10/').base, 'http://192.168.0.10/');
  assert.equal(parseAddress('meu-pc.local').base, 'http://meu-pc.local:8080/');
  for (const bad of ['', '   ', '300.1.1.1', '192.168.0', '1.2.3.4:0', '1.2.3.4:70000', 'https://1.2.3.4/', 'ftp://x', 'a b', 'javascript:alert(1)', 'http://u:p@1.2.3.4/']) {
    assert.equal(parseAddress(bad), null, bad);
  }
  assert.equal(playerUrl('http://1.2.3.4:8080/', { name: 'Ana Maria', app: true }), 'http://1.2.3.4:8080/?app=1&name=Ana+Maria');
  assert.equal(playerUrl('/', {}), '/');
});

test('playerUrl leva o tema escolhido, inclusive o Automático (007)', () => {
  const base = 'http://1.2.3.4:8080/';
  assert.equal(playerUrl(base, { name: 'Ana', app: true, theme: 'dark' }), `${base}?app=1&name=Ana&theme=dark`);
  assert.equal(playerUrl(base, { name: 'Ana', app: true, theme: 'light' }), `${base}?app=1&name=Ana&theme=light`);
  assert.equal(playerUrl('/', { theme: 'dark' }), '/?theme=dark');
  assert.equal(playerUrl('/', { name: 'Bia', theme: 'light' }), '/?name=Bia&theme=light');
  // Automático também vai na URL: a sala que guardou Claro/Escuro volta a seguir o aparelho.
  assert.equal(playerUrl(base, { name: 'Ana', app: true, theme: 'auto' }), `${base}?app=1&name=Ana&theme=auto`);
  assert.equal(playerUrl('/', { theme: 'auto' }), '/?theme=auto');
  for (const theme of [undefined, null, '', 'Dark', 'Auto', 'blue', 1, {}]) {
    assert.equal(playerUrl(base, { name: 'Ana', app: true, theme }), `${base}?app=1&name=Ana`, String(theme));
    assert.equal(playerUrl('/', { theme }), '/', String(theme));
  }
  // Casos anteriores à 007 continuam iguais.
  assert.equal(playerUrl(base, { name: 'Ana Maria', app: true }), `${base}?app=1&name=Ana+Maria`);
  assert.equal(playerUrl(base), base);
});

test('playerUrl leva "Reduzir animações" ligada no fragmento, que não vai para a rede (008)', () => {
  const base = 'http://1.2.3.4:8080/';
  const url = playerUrl(base, { name: 'Ana', app: true, theme: 'dark', reduceMotion: true });
  assert.equal(url, `${base}?app=1&name=Ana&theme=dark#motion=reduce`);
  assert.doesNotMatch(new URL(url).search, /motion/);
  assert.equal(playerUrl('/', { reduceMotion: true }), '/#motion=reduce');
  // Desligada não viaja: não apaga a escolha feita dentro da sala.
  for (const reduceMotion of [false, undefined, null, '1', 1]) {
    assert.equal(playerUrl(base, { name: 'Ana', app: true, reduceMotion }), `${base}?app=1&name=Ana`, String(reduceMotion));
  }
});
