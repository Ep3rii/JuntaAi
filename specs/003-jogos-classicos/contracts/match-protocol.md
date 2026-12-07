# Contrato: ações e visão dos jogos de turnos

Transporte e envelope seguem `specs/001-central-jogos-bingo/contracts/protocol.md`
(`POST /api/action` com `scope: "game"`; visão em `state.game.view`). Este documento define o que
a base de partidas aceita e devolve para **qualquer** jogo de turnos. Regras de entrada/saída,
rodadas e placar: [data-model.md](../data-model.md).

## Ações do host (`as: "host"`)

| `type` | `payload` | Efeito |
| --- | --- | --- |
| `setMode` | `{mode: 'tables'\|'host'\|'queue'}` | Entre rodadas (ou antes da primeira); no modo `queue`, a qualquer momento (encerra a partida em andamento sem resultado). |
| `startRound` | `{pair?: [idA, idB]}` | Inicia a rodada. `pair` obrigatório no modo `host`: dois jogadores distintos e conectados ("Escolha dois jogadores conectados."). Recusado com menos de 2 humanos ("São necessários 2 jogadores; quem está sozinho pode jogar contra o computador"). |
| `endRound` | — | Encerra as mesas em andamento sem vencedor (`aborted`). |
| `nextInQueue` | — | "Quem ganha fica": encerra a partida parada e chama o próximo (FR-009). |
| `demo` | `{levels: [nivelA, nivelB]}` | Abre a demonstração computador × computador (só na tela do host). |
| `stopDemo` | — | Fecha a demonstração. |

## Ações do jogador (`as: "player"`)

| `type` | `payload` | Efeito |
| --- | --- | --- |
| `move` | `{table, move}` | Jogada (o formato de `move` é do jogo; no Jogo da Velha, `{cell: 0..8}`; no Quatro em Linha, `{col: 0..6}`). |
| `rematch` | `{table}` | Aceita a revanche (modos `tables`/`host`); com os dois aceitos, nova partida com os jogadores trocados de assento. Em mesa `cpu`, basta o aceite do humano. Recusado se alguém da mesa está numa partida em andamento em outra mesa ("Você está jogando em outra mesa." / "O adversário está jogando em outra mesa."). Quando uma partida começa (revanche aceita ou `playCpu`), os pedidos de revanche pendentes desse jogador em outras mesas são cancelados. |
| `playCpu` | `{level}` | Permitido para quem não está sentado numa mesa pvp em andamento: `tables` (quem sobrou ou já terminou), `host` (espectadores), `queue` (quem espera na fila; se a vez dele chegar, a mesa cpu é encerrada sem resultado). Com 1 jogador na sala, é a única opção. |
| `watch` | `{table \| null}` | Espectador escolhe/troca a mesa acompanhada (`null` = lista de mesas) (FR-002b). |
| `claimWin` | `{table}` | Reivindica a vitória após 5 min de desconexão do adversário (FR-009). |
| `resign` | `{table}` | Desiste da partida. |

Exemplo no Quatro em Linha (a peça cai na casa livre mais baixa da coluna; `col: 3` é a "coluna 4" da
tela):

```json
{ "as": "player", "scope": "game", "type": "move", "payload": { "table": "t1", "move": { "col": 3 } } }
```

Toda ação inválida → erro `400` com mensagem em pt-BR (fora da vez, casa ocupada, partida
terminada, ação não permitida no modo atual).

## Visão (`state.game.view`)

Comum ao host e aos jogadores; cada destinatário recebe só o que pode ver. Mesas `kind: 'demo'` só
aparecem na visão do host (FR-010d).

```text
{
  gameId, mode, phase: 'lobby'|'playing'|'between', round,
  howTo: [string],                                         // tela "Como jogar" (FR-010)
  tables: [{
    id, no: número|null,                                    // "Mesa N": fixo enquanto a mesa existe; null na demo
    kind: 'pvp'|'cpu'|'demo',
    seats: [{ index, label, playerId|null, name, cpuLevel|null, connected }],
    turn: índice|null,
    board: <rules.viewFor(state, assentoDoDestinatário | null)>,
    outcome: null | { winner, reason, detail },
    rematch: [ids], spectators: número,
    claimable: { seat, at } | null
  }],
  me: { seat: índice|null, table: id|null, watching: id|null, benched: bool } | null,   // só jogadores
  queue: [{ id, name }],                                   // modo queue
  scoreboard: [{ id, name, w, l, d, vsCpu: {w,l,d} }]
}
```

## Eventos (`ctx.emit`)

| `kind` | Dados | Quando |
| --- | --- | --- |
| `moved` | `{table, seat}` | Jogada aceita (para animação/vibração). |
| `finished` | `{table, outcome}` | Partida terminou. |
| `round` | `{round, mode}` | Nova rodada. |
| `left` | `{table, name}` | Um jogador saiu de uma mesa (motivo exibido na tela). |

## Extensões do contrato de plugins (`game-plugin.md`) — todas opcionais e retrocompatíveis

- `onPlayerStatus(player)` — a central chama **só em transição real** de `connected` (guarda o último
  valor notificado por jogador), **nunca** para um jogador já removido (depois de `onPlayerLeave`) e
  no máximo uma vez por transição, mesmo quando a queda passa por `sweepStale` e pelo fechamento dos
  fluxos. O valor inicial de `connected` vem em `onPlayerJoin`.
- `holdsPlayer(id) → bool` — enquanto `true`, a central não remove o jogador por inatividade.
- `ctx.now()` — relógio injetável (padrão `Date.now`).
- `ctx.session` — objeto por `gameId` mantido pela central enquanto a sala existir, preservado entre
  `endGame`/`startGame` (placar da sessão).
