# Contrato: movimento nas telas (3.4.0)

Complementa [central-ui.md](../../006-polimento-central/contracts/central-ui.md) (006),
[central-navigation.md](../../005-navegacao-etapas/contracts/central-navigation.md) e
[layout.md](../../005-navegacao-etapas/contracts/layout.md) (005), que continuam valendo, e
[match-protocol.md](../../003-jogos-classicos/contracts/match-protocol.md) (003), que **não muda**.
A API está em [motion-api.md](./motion-api.md).

## Tokens CSS (`:root` em `public/css/app.css`)

```css
--dur-press: 80ms;  --dur-fast: 120ms;  --dur-base: 200ms;  --dur-long: 280ms;
--dur-game: 320ms;  --dur-game-max: 600ms;  --dur-celebrate: 2400ms;
--ease-enter: cubic-bezier(0.2, 0.8, 0.2, 1);   --ease-exit: cubic-bezier(0.4, 0, 1, 1);
--ease-move: cubic-bezier(0.4, 0, 0.2, 1);      --ease-bounce: cubic-bezier(0.3, 1.45, 0.5, 1);
--ease-fall: cubic-bezier(0.55, 0, 1, 0.45);   --ease-linear: linear;
--motion-glow: var(--highlight);  --motion-ring: var(--accent);
/* --confetti-1..4: já declarados por tema nos blocos da 007; não redeclarar aqui */
```

Valores idênticos a `TOKENS` de `motion-core.js` (teste). A 007 pode redefinir as cores-base por
tema; os nomes acima não mudam.

## Atributos na raiz

| Atributo | Valores | Quem escreve | Efeito |
| --- | --- | --- | --- |
| `html[data-motion]` | `full` \| `reduce` | `theme-boot.js` (antes do 1º quadro) e `setReduceMotion()` | `reduce`: mesmo bloco do `prefers-reduced-motion: reduce` (durações 0,001 ms, 1 iteração); laços só existem com `full` **e** `no-preference`. |
| `html[data-visible]` | `true` \| `false` | `motion.js` (`visibilitychange`) | `false`: `animation-play-state: paused` nos laços. |

`theme-boot.js` (da 007, com um bloco de movimento; não existe `prefs-boot.js`) é um script **clássico**
(sem `type="module"`), incluído no `<head>` de `index.html`, `host.html` e `play.html`, antes de
`app.css`; nunca lança (armazenamento ou `matchMedia` ausentes → `full` se o aparelho não pedir
redução).

## Regras de CSS (verificadas por `tests/motion-css.test.js`)

- `transition`/`animation` só sobre `transform` e `opacity` (inclui `@keyframes`: só essas
  propriedades). Sem transição de cor, fundo, borda, sombra ou filtro.
- Curvas só por token (`var(--ease-*)`).
- Durações e atrasos por token (`var(--dur-*)` ou `calc()` de um token, ex.: ondas do radar com
  `calc(var(--dur-…) / 3)`); literal só `0.001ms` no bloco reduzido.
- `infinite` só em: `.radar` (ondas), `.mascot.pose-procurando`, `.mascot.pose-esperando`,
  `.match-thinking i`, `.bingo-btn.ready`, onda do Início — todos dentro de
  `@media (prefers-reduced-motion: no-preference)` e `:root[data-motion="full"]`.
- Keyframes com prefixo `motion-` (ex.: `motion-aguardar-radar`, `motion-pulsar`).
- Pressionar: `button:not(:disabled):active` (inclui os cartões tocáveis, que já são botões:
  `button.app-game`, `button.room-card`, casas do Bingo e da Velha) → `transform: scale(0.96)` e
  `opacity: 0.88` em `var(--dur-press)`, no próprio elemento (sem `::after`, que as casas do Bingo
  já usam para a marca). Botões inativos não animam.
- Anel/brilho de `destacar`: `::after` com `opacity: 0`, `pointer-events: none` e cor
  `--motion-ring`/`--motion-glow`, declarado só em `.match-table`, `.match-turn`, `.velha-cell`,
  `.count`, `#status`, `.winner-banner` e `.winners`; nos demais alvos, `destacar` faz só a escala.
- `.central-page main { overflow-x: hidden; overflow-x: clip; }` durante e fora das transições. É no
  `main`, e não em `.central`: a seta de voltar passa 10 px da borda de `.central`, e o corte ali
  tiraria o toque dessa faixa.
- `.motion-layer { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 90; }`
  (abaixo dos avisos, 100; acima do conteúdo); filhos com `aria-hidden="true"` e `inert`. Quem procura
  uma janela aberta usa `.modal-overlay:not(.motion-ghost)`.
- `.motion-celebrate` é filho direto de `body` (z-index 90), fora da `.motion-layer`: precisa receber o
  toque que fecha e ter `role="alert"`. No modo compacto (paisagem baixa) vira um cartão no canto
  superior esquerdo, sem escurecer o fundo.
- Sem rolagem horizontal em 320 px e paisagem baixa durante qualquer movimento (FR-029).

## Folha "Aparência" (compartilhada com a 007)

- Botão `button.icon-btn#appearance` (ícone, `aria-label="Aparência"`, `aria-haspopup="dialog"`,
  alvo ≥ 44 px) no cabeçalho do Início (`index.html`, ao lado do selo/topo, sem competir com
  `.home-actions`), na `topbar` de `play.html` e na `topbar` de `host.html`.
- Abre `modal('Aparência', …)` com as seções registradas em ordem (`tema` = 10 pela 007,
  `movimento` = 20 por esta feature).
- Seção `movimento`:
  - `label.switch-row` (altura ≥ 44 px) > `input#reduce-motion[type=checkbox][role=switch]` + texto
    "Reduzir animações";
  - `p.small.muted#reduce-motion-note`: "Telas e jogos trocam na hora, sem movimento." ou, com o
    ajuste do aparelho ligado, "O aparelho já pede menos movimento." (`aria-describedby` do
    interruptor);
  - ajuste do aparelho ligado → `checked` e `disabled` (FR-012);
  - mudar o interruptor → `setReduceMotion(on)` na hora, sem fechar a folha nem recarregar.

## Armazenamento local

| Chave | Valor | Escrita |
| --- | --- | --- |
| `juntaai.reduceMotion` | `"1"` (ligada) ou ausente | interruptor da folha Aparência; `theme-boot.js` com `#motion=reduce` |

Entrar numa sala pela central leva a opção ligada em `#motion=reduce` (`playerUrl`; o fragmento não vai
para a rede): `theme-boot.js` grava a chave antes do 1º quadro e `play.html` limpa a URL. Desligada não
viaja: entrar de novo não apaga a escolha feita dentro da sala.

## Ganchos para os testes

- Cada animação da biblioteca: `animation.id = "motion:<id>"` e evento `juntaai:motion` no
  `document` com `{ name, moment, duration, delay, category }`.
- Elementos animados recebem `data-moment="<id do momento>"` durante a animação (removido ao fim).
- Nenhum gancho existe só para teste em produção além desses dois (custo desprezível).

## Catálogo de momentos animados

`MOMENTS` em `motion-core.js`; o E2E percorre todos (SC-001) e os repete com movimento reduzido
(SC-003). "Reduzido" = o que continua visível sem movimento (FR-013).

### Central (US1)

| Id | Gatilho | Alvo | Movimento | Máx. | Reduzido |
| --- | --- | --- | --- | --- | --- |
| `central-avancar` | Início → Criar/Entrar | etapa nova; fantasma da anterior | `entrar(right)` 280 + `sair(left)` 120 | 300 | etapa nova na hora |
| `central-voltar` | botão da tela, gesto, "voltar" do Android | etapa nova; fantasma | `entrar(left)` 280 + `sair(right)` 120 | 300 | idem |
| `central-pressionar` | `pointerdown` em botão/cartão ativo | o próprio | `pressionar` (CSS) | 100 | retorno instantâneo (escurece, sem transição) |
| `central-selecionar-jogo` | tocar outro jogo em Criar | `.app-game[aria-pressed=true]` e selo `.app-game-check` | `selecionar` | 300 | anel, selo e `aria-pressed` |
| `central-lista-jogos` | Criar entra | `.app-games > *` | `stagger` (`entrar(below)`) | 400 (lista) | grade completa |
| `central-lista-salas` | fase `found` ou sala nova | `.room-card` novos | `stagger` / `animateList` | 400 | lista completa |
| `central-fase-entrar` | `#salas[data-phase]` muda | bloco da fase nova (`.radar`, `.join-help`, `.rooms-list`) | `entrar(fade)` 200 (+ `sair(fade)` 120 do bloco anterior) | 300 | bloco certo; `#scan-qr` troca de classe na hora |
| `central-radar` | fase `searching` | `.radar` e mascote `pose-procurando` | `aguardar` (laço) | — | radar parado + texto de status |

As partes da etapa (`.screen-head` e os filhos de `.screen-body`) é que deslizam, não a `section`
inteira: um `transform` nela tiraria a barra fixa do lugar. Partes fixas (barra de Criar) entram só com
`fade` e não aparecem no fantasma da etapa que sai. `central-selecionar-jogo` usa quadros próprios no cartão (`scale(1.05)`; no desmarcado,
`scale(0.97)`), porque os da biblioteca, feitos para casas pequenas, cobririam os vizinhos.

### Lobby, avisos e status (US4)

| Id | Gatilho | Alvo | Movimento | Máx. | Reduzido |
| --- | --- | --- | --- | --- | --- |
| `lobby-entra` | jogador novo no `state` | chip (jogador) / `li` (host) com `data-key=<id>` | `animateList` → `entrar(below)` | 300 | nome na lista |
| `lobby-sai` | jogador some/é removido | fantasma do item; vizinhos | `sair(fade)` 160 + `deslocar` dos vizinhos | 300 | lista atualizada |
| `lobby-contador` | número de jogadores muda | `.count`, contador do host | `destacar` | 300 | número novo |
| `aviso` | `toast()` | `.toast` | `entrar(below)` 200 / `sair(below)` 160 | 300 | aviso aparece e some |
| `status-conexao` | `setStatus()` muda o estado | `#status` | `destacar` | 300 | cor/rótulo do estado |
| `ida-jogo` | `state` passa a ter `game` | conteúdo do jogo (`#app > *`) | `entrar(fade)` 280 | 300 | tela do jogo |
| `volta-lobby` | `state` sem `game` (fim ou encerrado pelo host) | lobby | `entrar(below)` 280, sem celebração | 300 | lobby |
| `lobby-esperando` | lobby sem jogo / host sem jogadores | `.mascot.pose-esperando` | `aguardar` (laço) | — | mascote parado + texto "Aguardando…" |

O contêiner do jogo nunca leva `transform` (`ida-jogo` é só `fade`): jogos podem ter barras fixas, como
a do BINGO!, que sairiam do lugar.

Sem replay: ao (re)conectar, `awaitFirstPaint(chave)` suspende o movimento e `firstPaintDone(chave)`
(`ui.js`) o libera no quadro seguinte ao primeiro `state` pintado por **todas** as conexões da página
(o painel do host tem duas: `status` e `host-player`), com teto de 3 s; com a
página oculta, libera na hora, para não cortar depois os 800 ms da volta. "Jogar também" não tem entrada
própria: fica dentro do conteúdo do painel, que já entra. `modal()` também usa `entrar`/`sair`, sem
momento.

### Bingo (US2)

| Id | Gatilho | Alvo | Movimento | Máx. | Reduzido |
| --- | --- | --- | --- | --- | --- |
| `bingo-sorteio` | `current` muda (não na 1ª pintura) | `.ball-stage > .ball` | `entrar(bounce)` 450 | 600 | bola nova |
| `bingo-historico` | idem | primeiro item de `.recent` | `entrar(left)` 200 | 300 | histórico |
| `bingo-marcar` | tocar casa desmarcada | `.cell.marked` | `selecionar` 160 | 200 | casa marcada |
| `bingo-desmarcar` | tocar casa marcada | `.cell` | `selecionar(off)` 120 | 200 | casa desmarcada |
| `bingo-pronto` | cartela completa com marcação automática | `.bingo-btn.ready` | `pulsar` (laço) | — | botão com estado "pronto" (borda/rótulo) |
| `bingo-vitoria` | evento `winner` do próprio jogador (só no aparelho do vencedor, inclusive o do host em "Jogar também") | sobreposição `.motion-celebrate` (substitui `.bingo-celebrate`/`.confetti`) | `comemorar` | 3000 | faixa estática + mascote `comemorando` |
| `bingo-anuncio` | evento `winner` de outro jogador (jogador) ou de qualquer jogador (host) | `.winner-banner` (jogador) / `section.panel.winners` (host) | `entrar(below)` 200 no conteúdo + `destacar` na faixa/painel, ao mesmo tempo | 300 | faixa/painel do vencedor |
| `bingo-recusa` | `send('claim')` recusado | `.bingo-btn` | `recusar` 300 | 300 | aviso de erro |

Leitor de tela: o vencedor ouve o `role="alert"` da celebração; host e demais jogadores, a região
`.bingo-live` (`role="status"`, no `body`), preenchida uma vez no evento `winner`.

### Partidas por turnos e Jogo da Velha (US2)

| Id | Gatilho | Alvo | Movimento | Máx. | Reduzido |
| --- | --- | --- | --- | --- | --- |
| `turno-inicio` | partida nova num cartão (não na 1ª pintura da página, nem ao assistir a uma já em andamento, FR-008) | `.match-board`; assento da vez | `entrar(fade)` 280 + `destacar` | 300 | tabuleiro e "Vez de…" |
| `turno-jogada` | casa passa de vazia a ocupada (inclui computador, espectador e host) | `.velha-cell` nova | `entrar(pop)` 220 | 250 | marca na casa |
| `turno-linha-vencedora` | `winLine` aparece | `.velha-cell.win` | `destacar` × 3 (0/120/240, 240 cada) | 600 | casas com `win` |
| `turno-empate` | `outcome.reason = 'draw'` | `.velha-board.is-draw` | `entrar(dim)` 280 (opacidade 1 → 0,6 natural do `.is-draw`) | 300 | tabuleiro esmaecido |
| `turno-sua-vez` | passa a ser a vez do jogador | `.match-turn` | `destacar` (uma vez) | 300 | texto "Sua vez" |
| `turno-resultado` | `outcome` do próprio jogador vencedor (motivo normal ou `resign`) | `img.match-win-mascot` | `comemorar({ mascotEl, confetti: false })` (só o pulo, 560) | 600 | mascote `comemorando` + texto |
| `turno-revanche` | mesma mesa recomeça (tabuleiro limpo) | fantasma do tabuleiro antigo; tabuleiro novo; assento de quem começa | `sair(fade)` 120 + `entrar(fade)` 280 + `destacar` | 300 | tabuleiro limpo + "Vez de…" |
| `turno-pensando` | vez do computador | `.match-thinking i` | `aguardar` (laço) | — | "pensando…" em texto |
| `turno-cartao-mesa` | jogada numa mesa, painel do host com ≥ 2 mesas | `.match-table` (anel `::after`) | `destacar` 240 | 300 | marca na casa |

Encerrado pelo host no meio (`aborted`): nenhuma celebração; `volta-lobby`. Vitória por `abandono`
ou `claimed` (ausente > 5 min): texto com o motivo + `destacar` no resultado, mascote parado, sem
`comemorar` (FR-027). Perdedor e `draw`: sem celebração.
