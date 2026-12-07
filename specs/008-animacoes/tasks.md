---
description: "Lista de tarefas da feature 008 (animações na interface e nos jogos)"
---

# Tasks: Animações na interface e nos jogos

**Input**: Design documents from `/specs/008-animacoes/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/motion-api.md](./contracts/motion-api.md),
[contracts/motion-ui.md](./contracts/motion-ui.md), [quickstart.md](./quickstart.md)

**Tests**: incluídos e **escritos antes** da implementação — a constituição (princípio VI) pede
`node --test` para a lógica nova sem DOM (`motion-core.js`: tokens, limites, catálogo, cálculos;
preferência e estado efetivo; lint dos CSS). Os momentos do catálogo, os limites medidos, o modo
reduzido, os toques, a latência, o layout, o "sem replay" e os quadros por segundo são medidos pela
suíte nova `movimento` em `tests/e2e/layout.mjs` (Playwright, fora do `npm test`, como na 005/006).
Nenhuma regra de jogo, IA ou protocolo muda: `tests/velha-ai.test.js` (taxa de vitória dos níveis
da 003) e os testes de protocolo continuam como estão e precisam continuar verdes.

**Organization**: por história da spec — **US1** Central (P1), **US2** Jogos atuais (P1), **US3**
Reduzir animações (P1), **US4** Lobby, avisos e status (P2), **US5** Biblioteca para 009–019 (P2).
O mecanismo de redução (ajuste do aparelho e chave `juntaai.reduceMotion`) fica na fundação, então
toda história já nasce respeitando "reduzir movimento"; a US3 entrega o interruptor e a verificação
completa do modo reduzido.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: história da spec atendida (US1–US5)

## Path Conventions

Projeto único: telas e bibliotecas do cliente em `public/js/`, estilos em `public/css/app.css` e
`public/games/<id>/style.css`, clientes dos jogos em `public/games/<id>/client.js`, testes em
`tests/` (`node --test`), E2E em `tests/e2e/layout.mjs` (capturas em `tests/e2e/out/`). Nada muda em
`public/core/` (exceto a constante `VERSION` de `public/core/api.js`, em T044), `server/` nem em
`android/app/src/main/java/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: base de medição do E2E e acerto com a feature 007 sobre a folha Aparência.

- [X] T001 Criar o esqueleto da suíte `movimento` em `tests/e2e/layout.mjs` (sem mudar as suítes existentes): registrar `movimento` em `suites`/`SUITES` e no comentário de uso (`--only movimento`); script de início (`addInitScript`) que guarda cada evento `juntaai:motion` (`{ name, moment, duration, delay, category, t }`) em `window.__motion`; ajudantes `motionEvents(page, moment)`, `runningAnimations(page, root)` (`document.getAnimations()` filtrado por `playState === 'running'`), `sampleScroll(page, frações)` (`scrollWidth ≤ clientWidth` em 0 %, 50 % e 100 % de uma animação) e abertura de host + 2 jogadores em contextos separados. Rodar contra a 3.2.2 e anotar as falhas esperadas (linha de base: nenhum evento existe ainda).
- [X] T002 [P] Acerto com a 007 antes de criar arquivos compartilhados: se `public/js/appearance.js` e `public/js/theme-boot.js` da 007 já existirem, a 008 **estende** `theme-boot.js` (em vez de criar `prefs-boot.js`) e acrescenta `registerAppearanceSection()` ao `appearance.js` existente, montando a seção Movimento no `div.appearance-extra`; se não existirem, a 008 cria `prefs-boot.js` e `appearance.js` como no plano, já com o lugar da seção `tema`. Registrar o caminho escolhido em `specs/008-animacoes/plan.md` › Summary (uma linha) para T009, T026 e T027 seguirem.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: núcleo sem DOM testado, tokens no CSS, atributo `data-motion` antes do primeiro quadro,
lint dos CSS e a base da biblioteca (`play`, fantasmas, cancelamento, suspensão, evento de teste).

**⚠️ CRITICAL**: nenhuma história começa antes desta fase.

- [X] T003 [P] Testes em `tests/motion-core.test.js` (novo, escrever antes): `TOKENS` conforme [data-model.md](./data-model.md) › TokenDeMovimento.name, TokenDeMovimento.css e TokenDeMovimento.value (7 durações e 6 curvas, inclusive `linear` ↔ `--ease-linear`), comparados com as variáveis lidas do `:root` de `public/css/app.css` (mesmo nome e mesmo valor); `LIMITS` conforme data-model.md › Limite.categoria e Limite.teto; `MOTIONS` com os 16 ids de data-model.md › MovimentoNomeado.id (únicos), MovimentoNomeado.category (existe em `LIMITS`), MovimentoNomeado.duration (≤ teto da categoria, inclusive as funções nos extremos), MovimentoNomeado.easing (é um token de curva), MovimentoNomeado.props e MovimentoNomeado.keyframes (percorrer os quadros de todas as variantes: só `transform`/`opacity`/`offset`/`easing`; com `ghost = false`, último quadro natural — sem deslocamento, escala 1, opacidade 1 —, exceto `entrar` variante `dim` e `contar-tempo`; com `ghost = true` e na parte "face antiga" de `virar`/`revelar`, último quadro invisível — `opacity 0` ou escala 0 no eixo), MovimentoNomeado.ghost (`true` só em `sair`, `capturar`, `virar`, `revelar`) e MovimentoNomeado.reduced (`'final'`); `MOMENTS` com os 33 momentos de [contracts/motion-ui.md](./contracts/motion-ui.md) conforme data-model.md › MomentoAnimado.id (únicos, mesma lista do contrato), MomentoAnimado.area, MomentoAnimado.motion (existe em `MOTIONS`), MomentoAnimado.maxMs (≤ teto da categoria; laços sem teto), MomentoAnimado.trigger, MomentoAnimado.target e MomentoAnimado.reducedShows (não vazios); `staggerDelays(n)` com último atraso + 200 ≤ 400 para n = 1..200; `slideDuration` ≤ 400 e `dropDuration` ≤ 500 (fórmulas de [motion-api.md](./contracts/motion-api.md), casas/linhas 0..20); `flipSchedule(n)` com último + 300 ≤ 600 para n = 1..64; `listDiff` (vazio→cheio, cheio→vazio, reordenação, chaves repetidas ignoradas); `stepDirection` (início→criar/entrar `forward`, volta `back`, mesma etapa `none`); `REDUCE_MOTION_KEY === 'juntaai.reduceMotion'`.
- [X] T004 [P] Testes em `tests/motion-prefs.test.js` (novo, escrever antes): `resolveMotion` nas 16 combinações de `osReduce`, `appReduce`, `hidden`, `suspended`, conforme [data-model.md](./data-model.md) › EstadoDeMovimento.enabled e EstadoDeMovimento.reason (ordem `os`, `app`, `hidden`, `suspended`); `readReduceMotion(storage)` conforme data-model.md › PreferenciaReduzirAnimacoes.reduceMotion (`"1"` → ligada; ausente, `"0"`, `"true"` → desligada; `getItem` que lança → desligada sem erro); o script clássico `public/js/prefs-boot.js` carregado em `node:vm` com `document`, `localStorage` e `matchMedia` falsos grava o atributo de data-model.md › EstadoDeMovimento (saída `<html data-motion>`: `reduce` se aparelho ou app; senão `full`), nunca lança (sem `localStorage`, sem `matchMedia`) e atualiza o atributo quando o `matchMedia` falso muda.
- [X] T005 [P] Lint em `tests/motion-css.test.js` (novo, escrever antes): para todo `.css` de `public/` (exceto `public/js/vendor/`), as regras de [contracts/motion-ui.md](./contracts/motion-ui.md) › Regras de CSS — `transition`/`transition-property`/`animation` só sobre `transform` e `opacity`; `@keyframes` só com essas propriedades e com prefixo `motion-`; durações só `var(--dur-*)` (literal só `0.001ms` no bloco reduzido); `infinite` só em `.radar`, `.mascot.pose-procurando`, `.mascot.pose-esperando`, `.match-thinking i`, `.bingo-btn.ready` e na onda do Início, sempre dentro de `@media (prefers-reduced-motion: no-preference)` **e** `:root[data-motion="full"]`. Começa com uma lista `EXCECOES` explícita das violações atuais da 3.2.2 (por arquivo e seletor), gerada pela primeira execução do próprio lint contra a 3.2.2 e conferida com [research.md](./research.md) › Estado atual (a tabela é guia, não lista fechada); atrasos (`animation-delay`, `transition-delay`) seguem a mesma regra das durações (token ou `calc()` de token); o teste falha se aparecer violação nova **ou** se uma exceção listada não existir mais (força a remoção da lista na migração).
- [X] T006 Implementar `public/js/motion-core.js` (novo, sem DOM; depois de T003 e T004): `REDUCE_MOTION_KEY`, `TOKENS` (data-model.md › TokenDeMovimento.name, TokenDeMovimento.css, TokenDeMovimento.value; valores de research.md › Decisão 3), `LIMITS` (data-model.md › Limite.categoria, Limite.teto), `MOTIONS` com os 16 movimentos e variantes da tabela de [motion-api.md](./contracts/motion-api.md) (data-model.md › MovimentoNomeado.id, MovimentoNomeado.category, MovimentoNomeado.duration, MovimentoNomeado.easing, MovimentoNomeado.props, MovimentoNomeado.keyframes, MovimentoNomeado.ghost, MovimentoNomeado.reduced; `keyframes` pode ser função de opções, como `from`/`to`/`cells`/`rows`), `resolveMotion` (data-model.md › EstadoDeMovimento.enabled, EstadoDeMovimento.reason), `readReduceMotion` (data-model.md › PreferenciaReduzirAnimacoes.reduceMotion), `staggerDelays`, `slideDuration`, `dropDuration`, `flipSchedule`, `listDiff` e `stepDirection` (`VIEWS`: início 0, criar/entrar 1). Sem imports de DOM; exportado como módulo ES.
- [X] T007 Catálogo `MOMENTS` em `public/js/motion-core.js` (depois de T006): os 33 momentos de [contracts/motion-ui.md](./contracts/motion-ui.md) › Catálogo de momentos animados (central 8, lobby/avisos/status 8, Bingo 8, turnos 9), cada um com data-model.md › MomentoAnimado.id, MomentoAnimado.area, MomentoAnimado.motion, MomentoAnimado.maxMs, MomentoAnimado.trigger, MomentoAnimado.target e MomentoAnimado.reducedShows copiados do contrato; `npm test` com T003 verde.
- [X] T008 Tokens e regras globais em `public/css/app.css` (depois de T006): no `:root`, `--dur-*`, `--ease-*`, `--motion-glow`, `--motion-ring` e `--confetti-1..4` com os valores de [motion-ui.md](./contracts/motion-ui.md) › Tokens CSS (cores só por `var()` de tokens da 004/007, nenhuma cor literal nova — FR-009); o bloco global de `prefers-reduced-motion: reduce` passa a valer também para `:root[data-motion="reduce"]` (durações `0.001ms`, uma iteração); `:root[data-visible="false"] *` com `animation-play-state: paused`; `.motion-layer` (fixa, `inset: 0`, `overflow: hidden`, `pointer-events: none`, `z-index: 90`, abaixo dos avisos); `.central { overflow-x: hidden; overflow-x: clip; }`. T003 (igualdade CSS × JS) passa.
- [X] T009 [P] Preferência antes do primeiro quadro (depois de T002 e T006): criar `public/js/prefs-boot.js` (script **clássico**, sem `type="module"`, sem imports; ou estender `public/js/theme-boot.js` se T002 assim decidiu) que lê `juntaai.reduceMotion` (data-model.md › PreferenciaReduzirAnimacoes.reduceMotion) e `matchMedia('(prefers-reduced-motion: reduce)')`, grava o atributo de data-model.md › EstadoDeMovimento (saída `<html data-motion>`), ouve a mudança do ajuste do aparelho e nunca lança; incluir `<script src="/js/prefs-boot.js"></script>` no `<head>` de `public/index.html`, `public/host.html` e `public/play.html`, **antes** do `<link>` de `app.css`. T004 passa.
- [X] T010 Base da biblioteca em `public/js/motion.js` (novo; depois de T006 e T008): `motionEnabled()`, `onMotionChange(cb)`, `reduceMotionPref()`, `setReduceMotion(on)` (grava ou remove a chave, atualiza `data-motion`, chama `cancelMotion(document)`), `suspendMotion(ms = 800)` e `resumeMotion()` (data-model.md › EstadoDeMovimento, transições `suspended`: suspensão por conexão dura até `resumeMotion()`, com teto de 3000 ms), `visibilitychange` → atributo de data-model.md › EstadoDeMovimento (saída `<html data-visible>`) + cancelamento ao ocultar + `suspendMotion(800)` ao voltar; `play(el, name, opts)` conforme data-model.md › AnimacaoEmCurso.el (no máximo uma por elemento: cancela a anterior no estado final, sem fila — FR-007), AnimacaoEmCurso.name (`animation.id = "motion:<id>"`), AnimacaoEmCurso.moment (`data-moment` durante a animação, removido ao fim) e AnimacaoEmCurso.state (`running → finished | canceled`; `finished` nunca rejeita); evento `juntaai:motion` no `document` com `{ name, moment, duration, delay, category }`; sem movimento (reduzido, oculto, suspenso ou sem `Element.animate`) resolve na hora sem criar nada; `cancelMotion(rootOrEl)`; `ghost(el)` conforme data-model.md › AnimacaoEmCurso.ghost (clone na `.motion-layer` criada sob demanda no `<body>`, posicionado por `getBoundingClientRect()`, `aria-hidden="true"`, `inert`, removido em `finish`/`cancel`). Nunca usar `fill: 'forwards'`/`'both'`; com `delay > 0`, `fill: 'backwards'` (data-model.md › MovimentoNomeado.keyframes); teto de cada chamada = data-model.md › Limite.teto da categoria (valores maiores são reduzidos ao teto).
- [X] T011 Movimentos de interface em `public/js/motion.js` (depois de T010): `entrar` (`below`, `left`, `right`, `pop`, `bounce`, `fade`, `dim`), `sair` (tira o elemento do DOM na hora e anima o fantasma), `selecionar` (com `off`), `destacar` (uma vez: escala no elemento e, só nos alvos com `::after` declarado em motion-ui.md › Regras de CSS, anel/brilho com `--motion-glow`/`--motion-ring`), `recusar`, `deslocar` (FLIP a partir do retângulo antigo, `slideDuration`), `stagger(els)` (`staggerDelays`, itens tocáveis desde o primeiro quadro) e `animateList(container, keyOf, rebuild)` (mede antes, roda `rebuild()`, mede depois; `listDiff` → `entrar` nos novos, `deslocar` nos que mudaram de lugar, `sair` em fantasma nos que saíram; chamada nova durante a anterior cancela e recomeça do estado atual). Cada função segue data-model.md › MovimentoNomeado.keyframes e MovimentoNomeado.duration do respectivo id e aceita `{ moment }`.

**Checkpoint**: `npm test` verde (com as exceções do lint listadas); `motion.js` importável no
navegador; com `data-motion="reduce"` nenhuma chamada cria animação.

---

## Phase 3: User Story 1 - Central com transições e resposta ao toque (Priority: P1) 🎯 MVP

**Goal**: etapas com sentido, toque que vale durante a transição, pressão em ≤ 100 ms, seleção de
jogo, listas em sequência e fases de Entrar suaves.

**Independent Test**: Início → Criar → voltar → Entrar → voltar; tocar botões e escolher jogos;
conferir sentido, duração e que nenhum toque se perde (spec › US1).

### Tests for User Story 1 ⚠️

> Escrever antes e confirmar que falham.

- [X] T012 [P] [US1] Na suíte `movimento` de `tests/e2e/layout.mjs`: momentos `central-avancar`, `central-voltar` (seta da tela, `history.back()` e evento de "voltar" do Android simulado como na 005), `central-pressionar`, `central-selecionar-jogo`, `central-lista-jogos`, `central-lista-salas` (app simulado com salas), `central-fase-entrar` e `central-radar` conforme data-model.md › MomentoAnimado.target e MomentoAnimado.maxMs (cada um gera evento `juntaai:motion` ou animação CSS `motion-*` no alvo; `delay + duration` ≤ teto); sentido de `entrar` (`right` ao avançar, `left` ao voltar); SC-004: tocar "Criar sala" e, 60 ms depois, um jogo da grade → seleção vale no primeiro toque e nenhuma animação da central fica rodando; `:active` aplica escala em ≤ 100 ms e botão `disabled` não anima; grade de 12 cartões (catálogo simulado) inteira visível e tocável em ≤ 400 ms; histórico da 005 inalterado; `sampleScroll` sem rolagem horizontal durante avançar/voltar em 320×640 e 568×320.

### Implementation for User Story 1

- [X] T013 [US1] Em `public/js/central.js`: `show(name)` calcula o sentido com `stepDirection(from, to)`, aplica a etapa nova no DOM primeiro e então chama `entrar(nova, { from: 'right' | 'left', moment: 'central-avancar' | 'central-voltar' })` + `sair` do fantasma da anterior para o lado oposto; `popstate` e o "voltar" do Android sempre com sentido "voltar"; `pointerdown` na central ou nova chamada de `show()` chama `cancelMotion()` (US1 AS3); primeira etapa ao abrir a página não anima (data-model.md › LinhaDeBase.last); histórico da 005 intocado.
- [X] T014 [P] [US1] Em `public/js/central-create.js`: ao entrar em Criar, `stagger(.app-games > *, { moment: 'central-lista-jogos' })`; ao trocar de jogo, `selecionar(novo, { moment: 'central-selecionar-jogo' })` no cartão e no selo `.app-game-check` e `selecionar(anterior, { off: true })`, sem mudar tamanho dos cartões nem `aria-pressed`/rascunho da 005/006 (estado aplicado antes); restauração do rascunho não anima (data-model.md › LinhaDeBase.last).
- [X] T015 [P] [US1] Em `public/js/central-join.js`: troca de `#salas[data-phase]` com `entrar(blocoNovo, { from: 'fade', moment: 'central-fase-entrar' })` + `sair(blocoAnterior, { to: 'fade' })`; `#scan-qr` troca de classe na hora (sem transição); fase `found` pela primeira vez → `stagger` nas salas; atualizações periódicas (8 s) com `animateList(.rooms-list, sala => chave, rebuild, { moment: 'central-lista-salas' })`, animando só salas novas (data-model.md › LinhaDeBase.last guarda as chaves pintadas); `cancelMotion` em `leave`/`pause`.
- [X] T016 [US1] Em `public/css/app.css` (depois de T008): pressionar conforme [motion-ui.md](./contracts/motion-ui.md) (`button:not(:disabled):active` → `transform: scale(0.96)` e `opacity: 0.88` no próprio elemento, em `var(--dur-press)`; sem `::after`, para não colidir com a marca `.cell.marked::after` do Bingo; os cartões tocáveis `button.app-game` e `button.room-card` já são botões); remover as transições de `filter`, `background`, `border-color` e `box-shadow` de botões e cartões da central (estado muda na hora); selo `.app-game-check` por `opacity`; `juntaai-pop` do selo e `juntaai-fade-in` das fases de Entrar saem (viram chamadas de T014/T015); laços `juntaai-*` → `motion-aguardar-radar`, `motion-aguardar-mascote` (`.mascot.pose-procurando`, `.mascot.pose-esperando`) e onda do Início com tokens, dentro de `no-preference` **e** `:root[data-motion="full"]`; tirar de `EXCECOES` em `tests/motion-css.test.js` as entradas resolvidas. T012 passa.

**Checkpoint**: US1 testável sozinha (T012 verde; `npm test` verde).

---

## Phase 4: User Story 2 - Jogos atuais animados: Bingo, Jogo da Velha e a partida (Priority: P1)

**Goal**: sorteio, carimbo, BINGO! pulsando, celebração ≤ 3 s, recusa; jogada, linha vencedora,
empate, "Sua vez", resultado, revanche, pensando e destaque por mesa no painel.

**Independent Test**: host + 2 jogadores: rodada de Bingo até um BINGO! confirmado e partida de Jogo
da Velha até a vitória e a revanche, com um espectador (spec › US2).

### Tests for User Story 2 ⚠️

- [X] T017 [US2] Na suíte `movimento` de `tests/e2e/layout.mjs` (depois de T012, mesmo arquivo): momentos `bingo-sorteio`, `bingo-historico`, `bingo-marcar`, `bingo-desmarcar`, `bingo-pronto`, `bingo-vitoria`, `bingo-anuncio`, `bingo-recusa`, `turno-inicio`, `turno-jogada` (jogador, adversário, espectador e host), `turno-linha-vencedora` (3 eventos, fim ≤ 600 ms), `turno-empate`, `turno-sua-vez` (um evento por troca, nenhum laço), `turno-resultado` (só no vencedor), `turno-revanche` (assento de quem começa invertido em destaque), `turno-pensando` (contra o computador) e `turno-cartao-mesa` (4 mesas: só `destacar` por cartão) conforme data-model.md › MomentoAnimado.target e MomentoAnimado.maxMs; celebração fecha em ≤ 3 s e com um toque (o toque só fecha); host não abre celebração no BINGO! (só `bingo-anuncio` no `section.panel.winners`); 0 confete e 0 pulo do mascote por `abandono`, `claimed` e por "encerrar" do host (`aborted`) (FR-027); empate gera `turno-empate` (`entrar(dim)`); primeira pintura do Bingo e da Velha sem evento (abrir com sorteio/partida em andamento); SC-005: jogada no jogador A → marca no B, no espectador e no host em < 1 s; `sampleScroll` sem rolagem horizontal durante confete e tremido em 320×640 e 568×320, e celebração `compact` não cobre a barra de ações em paisagem baixa.

### Implementation for User Story 2

- [X] T018 [US2] Celebração na biblioteca (depois de T011 e T016): `comemorar({ mascot, mascotEl, confetti, title, subtitle, area })` em `public/js/motion.js` — com `mascotEl`, só o pulo de 560 ms nesse elemento (sem sobreposição); sem ele, sobreposição `.motion-celebrate` com `role="alert"` (uma vez), mascote `mascot(..., 'comemorando')` com pulo de 560 ms, confete de 36 peças com cores `--confetti-1..4`, quedas de 1,6–2,2 s com atraso ≤ 0,4 s, fecha sozinha em 3000 ms ou com um toque (esse toque só fecha, não passa para baixo — exceção do FR-005), `area: 'compact'` em paisagem baixa, `close()` idempotente; com movimento desligado mostra só a faixa estática com o mascote na pose (FR-013). Estilos `.motion-celebrate` e das peças em `public/css/app.css` (só `transform`/`opacity`, cores por token). Duração conforme data-model.md › MovimentoNomeado.duration de `comemorar` e data-model.md › Limite.teto (`celebrate`).
- [X] T019 [P] [US2] Em `public/games/bingo/client.js` (depois de T018): linha de base da bola começa `null` e a primeira pintura não anima (corrige o replay; data-model.md › LinhaDeBase.last); `current` novo → `entrar(.ball, { from: 'bounce', moment: 'bingo-sorteio' })` e `entrar(primeiro de .recent, { from: 'left', moment: 'bingo-historico' })`; marcar/desmarcar com `selecionar` / `selecionar({ off: true })` aplicados depois da classe `marked` (otimista, como hoje); classe `.ready` mantida pelo estado (o laço é CSS); vitória própria → `comemorar(...)` (substitui `celebrate()`/`confetti()` atuais e as classes `.bingo-celebrate`/`.confetti`, inclusive a limpeza no `unmount`); vitória de outro no jogador → `entrar` + `destacar` na `.winner-banner`; no host, o evento `winner` deixa de abrir a celebração com confete e passa a `entrar` + `destacar` no `section.panel.winners` (US2 AS4: host vê o anúncio discreto); erro do `send('claim')` → `recusar(.bingo-btn)` junto do aviso; rodada nova, sala encerrada ou `unmount` → `close()` da celebração e `cancelMotion`.
- [X] T020 [P] [US2] Em `public/games/bingo/style.css`: remover `ball-pop`, `dab`, `pulse`, `ready`, `fall`, as 6 cores fixas do confete e a transição de `background`; laço `motion-pulsar` (escala 1 → 1,06, alternado, duração por token) só em `.bingo-btn.ready` dentro de `no-preference` e `:root[data-motion="full"]`; estado "pronto" estático visível (borda/rótulo) para o modo reduzido; tirar de `EXCECOES` as entradas do Bingo.
- [X] T021 [P] [US2] Em `public/js/match-ui.js` (depois de T018): linha de base por cartão (data-model.md › LinhaDeBase.last; troca de mesa/jogo no cartão zera e não anima); `turno-inicio` (`entrar(fade)` no tabuleiro + `destacar` no assento da vez), `turno-sua-vez` (`destacar` uma vez, na mesma chave que dispara a vibração), `turno-resultado` (`comemorar({ mascotEl: card.winMascot, confetti: false })` só no vencedor, quando `outcome.reason` é normal ou `resign`; perdedor e `draw` sem celebração), `abandono` e `claimed` com texto do motivo + `destacar` no resultado, mascote parado (FR-027), `aborted` (encerrado pelo host) sem celebração, `turno-revanche` (fantasma do tabuleiro antigo com `sair(fade)` + `entrar(fade)` + `destacar` no assento de quem começa); painel do host com ≥ 2 mesas: só `destacar(.match-table, { moment: 'turno-cartao-mesa' })` por jogada, sem animar o tabuleiro inteiro; `cancelMotion` ao desmontar.
- [X] T022 [P] [US2] Em `public/games/velha/client.js`: a diferença `shown`/`fresh` existente passa a chamar `entrar(casa, { from: 'pop', moment: 'turno-jogada' })` (mesmo caminho para computador, espectador e host — FR-025/FR-026) e deixa de usar a classe `placed`; `winLine` → `destacar` nas 3 casas com atrasos 0/120/240 e 240 ms cada, depois classe `win` estática; `.is-draw` (já aplicada hoje quando `outcome.reason === 'draw'`) passa a ser seguida de `entrar(board, { from: 'dim', moment: 'turno-empate' })` só quando muda de falso para verdadeiro (não na primeira pintura).
- [X] T023 [P] [US2] Em `public/games/velha/style.css`: remover `velha-pop`, `velha-win` (pisca 1,8 s) e as transições de `background-color`, `border-color` e `opacity`; `.velha-cell.win` estático com cores de token; `.velha-board.is-draw` com `opacity: 0.6` estática (o esmaecer animado é o `entrar(dim)` de T022); `::after` do anel de `destacar` em `.velha-cell` (motion-ui.md › Regras de CSS); tirar de `EXCECOES` as entradas da Velha.
- [X] T024 [US2] Em `public/css/app.css` (depois de T018): `match-think` → `motion-aguardar-pensando` com tokens dentro dos dois guardas; anel `.match-table::after` e `.match-turn::after` por `opacity` com `--motion-ring`/`--motion-glow`; remover transições de cor da base de partidas; tirar de `EXCECOES` as entradas resolvidas. Conferir `npm test` (inclui `velha-ai.test.js` e `match-ui.test.js` inalterados) e T017 verdes.

**Checkpoint**: US1 e US2 funcionando juntas; jogos da 003 sem mudança de regra.

---

## Phase 5: User Story 3 - Reduzir animações: do sistema e do próprio app (Priority: P1)

**Goal**: interruptor "Reduzir animações" na folha Aparência (Início, jogador no navegador, painel
do host), efeito imediato, persistência local, nota quando o aparelho já reduz.

**Independent Test**: ligar o ajuste do aparelho (ou a opção do app) e repetir US1, US2 e US4: nada
se move e tudo continua visível (spec › US3).

### Tests for User Story 3 ⚠️

- [X] T025 [P] [US3] Na suíte `movimento` de `tests/e2e/layout.mjs` (depois de T017, mesmo arquivo): repetir o percurso do catálogo com `reducedMotion: 'reduce'` e, depois, com `localStorage['juntaai.reduceMotion'] = '1'` — 0 eventos `juntaai:motion` e 0 animações em execução 50 ms depois de cada troca (SC-003); estado final de cada momento visível conforme data-model.md › MomentoAnimado.reducedShows (mascote na pose, casas `win`, textos de vez/resultado, radar parado + texto); ligar o interruptor no meio de uma transição cancela no estado final, sem recarregar; reabrir a página mantém a escolha (data-model.md › PreferenciaReduzirAnimacoes.reduceMotion); com o aparelho reduzindo, `#reduce-motion` aparece `checked` + `disabled` com a nota do aparelho; botão `#appearance` com ≥ 44 px em `index.html`, `play.html` (jogador no navegador) e `host.html`; `localStorage` que lança não quebra a tela.

### Implementation for User Story 3

- [X] T026 [US3] Folha Aparência em `public/js/appearance.js` (criar ou estender conforme T002): `registerAppearanceSection({ id, order, render })` conforme data-model.md › SecaoDeAparencia.id (único; registrar de novo substitui), SecaoDeAparencia.order (`tema` = 10, `movimento` = 20) e SecaoDeAparencia.render (chamado a cada abertura); `appearanceButton()` (`button.icon-btn#appearance`, `aria-label="Aparência"`, `aria-haspopup="dialog"`, alvo ≥ 44 px, ícone `theme` de `public/js/icons.js` — criar o ícone, arte própria, se a 007 ainda não o tiver); abertura por `modal('Aparência', …)` com as seções em ordem.
- [X] T027 [US3] Seção `movimento` (depois de T026, em `public/js/appearance.js`): `label.switch-row` > `input#reduce-motion[type=checkbox][role=switch]` + "Reduzir animações"; `p.small.muted#reduce-motion-note` ligado por `aria-describedby` ("Telas e jogos trocam na hora, sem movimento." ou "O aparelho já pede menos movimento."); `checked = os || app` e `disabled = os` (data-model.md › EstadoDeMovimento, interface do interruptor; FR-012); mudar → `setReduceMotion(on)` na hora, sem fechar a folha (data-model.md › PreferenciaReduzirAnimacoes.reduceMotion); `onMotionChange` atualiza a seção aberta se o ajuste do aparelho mudar.
- [X] T028 [P] [US3] Ponto de acesso nas três telas (depois de T026): `appearanceButton()` no cabeçalho do Início em `public/js/central.js` (sem competir com `.home-actions`), na `topbar` de `public/js/player.js` (vale no navegador do jogador) e na `topbar` de `public/js/host.js`; mudar a opção não derruba a conexão.
- [X] T029 [US3] Em `public/css/app.css` (depois de T024): `.switch-row` (altura ≥ 44 px, interruptor com cores de token, estado `disabled` legível, sem transição de cor) e posição de `#appearance` no Início/topbars em 320 px e paisagem baixa; nenhuma regra nova fora do lint. T025 passa.

**Checkpoint**: modo reduzido completo (aparelho e app) em todas as telas já animadas.

---

## Phase 6: User Story 4 - Lobby, avisos e status com vida (Priority: P2)

**Goal**: entradas/saídas no lobby, contador, rajadas sem fila, avisos e status com o mesmo
movimento, ida e volta do jogo iguais em todos os jogos, sem replay ao reconectar.

**Independent Test**: com o host aberto, entrar e sair com 3 aparelhos, derrubar e recuperar a
conexão e iniciar um jogo (spec › US4).

### Tests for User Story 4 ⚠️

- [X] T030 [P] [US4] Na suíte `movimento` de `tests/e2e/layout.mjs` (depois de T025, mesmo arquivo): momentos `lobby-entra`, `lobby-sai`, `lobby-contador` (um `destacar` por mudança), `aviso`, `status-conexao`, `ida-jogo`, `volta-lobby` (sem celebração) e `lobby-esperando` conforme data-model.md › MomentoAnimado.target e MomentoAnimado.maxMs, no host e no jogador; rajada de 8 entradas em 2 s → lista completa e sem animação em execução em ≤ 400 ms após a última (FR-019); SC-008: jogador B `context.setOffline(true)`, A joga duas vezes (Velha) e o host sorteia (Bingo), B volta → 0 eventos `turno-jogada`/`bingo-sorteio` no retorno e estado atual na tela; repetir com o primeiro `state` após a volta atrasado 1,5 s (rota interceptada) → ainda 0 eventos (suspensão até `resumeMotion()`); o mesmo com `visibilitychange` simulado (oculto → visível) e laços CSS pausados enquanto oculto (`data-visible="false"`).

### Implementation for User Story 4

- [X] T031 [P] [US4] Em `public/js/ui.js`: `toast()` com `entrar(below)` 200 ms e saída por `sair(below)` 160 ms (mesmo movimento em todo o app, FR-020; sem cobrir botões principais além do tempo do aviso); `setStatus()` aplica o estado e chama `destacar(#status, { moment: 'status-conexao' })` quando o estado muda, e `suspendMotion(3000)` ao passar a `online` depois de offline ou da primeira conexão (data-model.md › EstadoDeMovimento, transição `suspended`; quem pinta o estado encerra com `resumeMotion()`); `modal()` com `entrar`/`sair` (mantendo foco e `animationend` de quem depende).
- [X] T032 [P] [US4] Em `public/js/host.js`: lista de jogadores com `li[data-key=<id>]` e `animateList(..., { moment: 'lobby-entra' })` (saídas como `lobby-sai`); contador com `destacar` só quando o número muda; `showContent()` com `entrar(fade)` em `ida-jogo` (sem deslocar a barra fixa do jogo; ajuste da revisão) e `entrar(below)` em `volta-lobby`; primeira pintura sem animação (data-model.md › LinhaDeBase.last); depois de pintar o primeiro `state` recebido após (re)conectar, `requestAnimationFrame(resumeMotion)`; `cancelMotion` ao trocar de conteúdo.
- [X] T033 [P] [US4] Em `public/js/player.js` e `public/js/host-player.js`: chips do lobby com `data-key` e `animateList`; `.count` com `destacar` na mudança; ida para o jogo e volta ao lobby com `entrar(below)` iguais para todos os jogos ("Jogar também" usa o mesmo caminho); `cancelMotion` e `close()` de celebração ao desmontar o jogo; primeira pintura e estado completo pós-reconexão sem animação (data-model.md › LinhaDeBase.last; `requestAnimationFrame(resumeMotion)` depois de pintar o primeiro `state` após (re)conectar).
- [X] T034 [US4] Em `public/css/app.css` (depois de T029) e `public/js/picker.js`: remover `rise`, `.toast.out`, `fade` e `picker-*` (viram chamadas da biblioteca ou `motion-*` com tokens); sem transições de cor em `.toast`, `#status` e chips; tirar de `EXCECOES` as entradas resolvidas. T030 passa.

**Checkpoint**: US1–US4 juntas; reconexão sem replay.

---

## Phase 7: User Story 5 - Biblioteca de movimento para os próximos jogos (Priority: P2)

**Goal**: deslocar, cair, virar, capturar, rolar dado, revelar e contar tempo prontos e
documentados para as specs 009–019.

**Independent Test**: tela de amostras montada pelo E2E numa página servida; cada movimento com
movimento ligado e reduzido (spec › US5).

### Tests for User Story 5 ⚠️

- [X] T035 [P] [US5] Na suíte `movimento` de `tests/e2e/layout.mjs` (depois de T030, mesmo arquivo), amostras do [quickstart.md](./quickstart.md) › Automático 9: numa página servida, importar `/js/motion.js`, criar elementos de teste e aplicar `deslocar` (1 e 7 casas, ≤ 400 ms, tabuleiro sem mudar de tamanho), `cair` (1 e 6 linhas, proporcional, ≤ 500 ms), `virar` (1 e 8 peças, face nova no DOM desde o início, total ≤ 600 ms), `capturar` (elemento fora do DOM na hora, fantasma some), `rolarDado` (número do host no DOM desde o primeiro quadro, ≤ 600 ms), `revelar` e `contarTempo` (barra contínua; reduzido: degraus de 1 s, texto como referência) conforme data-model.md › MovimentoNomeado.duration e MovimentoNomeado.ghost; reduzido → nada roda e estado final visível; troca do tema (se a 007 existir) no meio de `destacar` usa a cor nova; capturas em `tests/e2e/out/008-*`.

### Implementation for User Story 5

- [X] T036 [US5] Em `public/js/motion.js` (depois de T018): `cair(el, { rows })` (`dropDuration`, `--ease-fall`, assentamento `scaleY`), `virar(els, applyFace)` (aplica a face nova antes; fantasma da face antiga `scaleX 1 → 0`, peça `0 → 1`; `flipSchedule`), `capturar(el)`, `rolarDado(el)`, `revelar(el, applyContent)` (só chamado quando a visão daquele assento já tem o conteúdo — FR-028) e `contarTempo(bar, { endsAt, total, now })` → `{ stop() }` (linear por `scaleX`, `transform-origin: left`; reduzido: degraus de 1 s sem transição) conforme data-model.md › MovimentoNomeado.keyframes, MovimentoNomeado.duration, MovimentoNomeado.ghost e MovimentoNomeado.reduced de cada id. T035 passa.
- [X] T037 [P] [US5] Seção "Movimento" em `specs/001-central-jogos-bingo/contracts/game-plugin.md` (opcional e retrocompatível): importar `/js/motion.js`, regras para quem usa de [motion-api.md](./contracts/motion-api.md) (estado final primeiro, diferença de visão, só movimentos nomeados, informação oculta, cores por token, nunca animar tamanho), como acrescentar um movimento novo a `MOTIONS` com teste (FR-031) e a tabela de uso esperado por 009–019.

**Checkpoint**: todas as histórias funcionando juntas.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T038 Migração final (FR-032): `EXCECOES` de `tests/motion-css.test.js` vazia (corrigir em qualquer CSS de `public/` o que restar, ex.: `public/css/app.css`, `public/games/*/style.css`); ajustar em `tests/e2e/layout.mjs` as asserções da 006 que citam nomes antigos (`juntaai-*` no radar e no mascote) para os `motion-*`, sem afrouxar o que verificam.
- [X] T039 Medição de quadros (indicativo de SC-006) na suíte `movimento` de `tests/e2e/layout.mjs`: CPU desacelerada 4× (CDP `Emulation.setCPUThrottlingRate`), intervalos de `requestAnimationFrame` durante avançar/voltar na central, sorteio do Bingo, jogada e linha vencedora do Jogo da Velha; média ≥ 55 quadros/s e nenhum intervalo > 100 ms.
- [X] T040 [P] Atualizar `README.md` (animações da central, lobby e jogos; "Reduzir animações" na folha Aparência; respeito ao ajuste do aparelho; biblioteca `motion.js` para os próximos jogos; suíte E2E `movimento`) e os contratos `specs/008-animacoes/contracts/motion-api.md` e `specs/008-animacoes/contracts/motion-ui.md` se algo mudou na implementação.
- [X] T041 Rodar `node tests/e2e/layout.mjs` (todas as suítes: `movimento` e as garantias da 005/006 — SC-007) e `npm test`; corrigir os defeitos encontrados (em qualquer arquivo).
- [X] T042 `npm test`, `npx cap sync android`, `android/gradlew.bat assembleDebug` (assinado com a chave fixa) e emulador: S10e e Tab em retrato e paisagem, com e sem "Remover animações" do Android; percorrer o [quickstart.md](./quickstart.md) › Manual 2–9 com capturas. — Feito em 11 combinações no emulador; 4 mesas ao mesmo tempo, sair do app no meio da partida, queda do Wi-Fi e rotação real ficam para a validação do dono (T045).
- [X] T043 Revisão independente (código + E2E + conformidade com [motion-api.md](./contracts/motion-api.md) › Regras para quem usa e com o catálogo de [motion-ui.md](./contracts/motion-ui.md)) e correção dos achados.
- [X] T044 Versão 3.4.0 ([research.md](./research.md) › Decisão 16; se o dono decidir publicar antes da 007, acertar os números das duas specs e registrar no `PENDENCIAS.md` antes de seguir) em `package.json`, `package-lock.json`, `public/core/api.js` (`VERSION`) e `android/app/build.gradle` (`versionName` e `versionCode` = anterior + 1), com `tests/app-version.test.js` verde; `PENDENCIAS.md` (P19: animações implementadas; registrar pendências descobertas; linha no Histórico); commit, CI verde (com a conferência do certificado) e release `v3.4.0-teste` como pré-lançamento.
- [ ] T045 Dono do produto: instalar a 3.4.0 **por cima** da versão anterior num aparelho real mantendo nome, último jogo e tema (FR-033); percorrer o [quickstart.md](./quickstart.md) › Manual em **2 aparelhos reais** (um deles o Android intermediário de referência, com a medição de quadros do quickstart › Manual 10 para SC-006), com animações ligadas e com "Reduzir animações", e aprovar que o app "parece vivo sem ficar lento nem cansativo" (SC-009); registrar em `PENDENCIAS.md` (fecha o retorno da P19 sobre animações).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; T001 e T002 em paralelo.
- **Foundational (Phase 2)**: depois da Phase 1. T003, T004 e T005 em paralelo (testes primeiro);
  T006 depois de T003 e T004; T007 depois de T006; T008 depois de T006; T009 depois de T002 e T006
  (paralelo com T007/T008); T010 depois de T006 e T008; T011 depois de T010.
- **US1 (Phase 3)**: depois da Phase 2. T012 primeiro (falha); T013, T014 e T015 em paralelo; T016
  depois de T008.
- **US2 (Phase 4)**: depois da Phase 2 e de T016 (ordem do `app.css`). T018 antes de T019 e T021;
  T019–T023 em paralelo entre si; T024 depois de T018.
- **US3 (Phase 5)**: depois da Phase 2 (o mecanismo de redução já está em T009/T010). T026 → T027;
  T028 depois de T026; T029 depois de T024.
- **US4 (Phase 6)**: depois da Phase 2; T031–T033 em paralelo; T034 depois de T029.
- **US5 (Phase 7)**: depois de T018 (mesmo `motion.js`); T037 a qualquer momento depois de T011.
- **Polish (Phase 8)**: depois de todas as histórias; T038 → T039 → T041 → T042 → T043 → T044 → T045;
  T040 em paralelo. T045 é a última e fecha a feature.

### Arquivos compartilhados (um responsável por vez)

- `public/css/app.css`: T008 → T016 → T018 → T024 → T029 → T034 → T038.
- `public/js/motion.js`: T010 → T011 → T018 → T036.
- `public/js/motion-core.js`: T006 → T007.
- `tests/e2e/layout.mjs`: T001 → T012 → T017 → T025 → T030 → T035 → T038 → T039.
- `tests/motion-css.test.js` (`EXCECOES`): T005 → T016 → T020 → T023 → T024 → T034 → T038.
- `public/js/central.js`: T013 → T028; `public/js/host.js`: T028 → T032; `public/js/player.js`:
  T028 → T033.

### User Story Dependencies

- **US1 (P1)**: só a fundação.
- **US2 (P1)**: só a fundação no comportamento; `comemorar` (T018) é dela.
- **US3 (P1)**: só a fundação no comportamento; o E2E reduzido (T025) percorre os momentos que já
  existirem (US1/US2) e é estendido naturalmente por US4.
- **US4 (P2)**: só a fundação no comportamento; usa `suspendMotion` da fundação para o "sem replay".
- **US5 (P2)**: depende de T018 apenas pelo arquivo `motion.js`; não depende de telas.

### Within Each User Story

- Testes (unitários na fundação, E2E em cada história) escritos antes e falhando; biblioteca antes
  das telas; JS da tela antes dos estilos da tela; cada história tira do `EXCECOES` o que resolveu.

### Parallel Opportunities

```text
T001 layout.mjs (esqueleto)       | T002 acerto com a 007
T003 motion-core.test.js          | T004 motion-prefs.test.js   | T005 motion-css.test.js
T007 MOMENTS                      | T008 tokens no app.css      | T009 prefs-boot.js + <head>
T013 central.js                   | T014 central-create.js      | T015 central-join.js
T019 bingo/client.js | T020 bingo/style.css | T021 match-ui.js | T022 velha/client.js | T023 velha/style.css
T031 ui.js                        | T032 host.js                | T033 player.js + host-player.js
T037 game-plugin.md               | T040 README.md
```

## Parallel Example: User Story 2

```text
# Depois de T018 (comemorar na biblioteca):
Task: "T019 Bingo: sorteio, histórico, carimbo, vitória, anúncio e recusa em public/games/bingo/client.js"
Task: "T020 Migrar o CSS do Bingo (confete nas cores do tema, laço pulsar) em public/games/bingo/style.css"
Task: "T021 Início, Sua vez, resultado, revanche e cartões de mesa em public/js/match-ui.js"
Task: "T022 Jogada e linha vencedora em public/games/velha/client.js"
Task: "T023 Migrar o CSS do Jogo da Velha em public/games/velha/style.css"
```

## Parallel Example: depois da fundação

```text
Agente A (dono do app.css e do motion.js): T016 → T018 → T024 → T029 → T034 → T036
Agente B (telas):                            T013 ∥ T014 ∥ T015 → T019 ∥ T021 ∥ T022 → T026 → T027 → T028 → T031 ∥ T032 ∥ T033
Agente C (testes E2E, layout.mjs):           T012 → T017 → T025 → T030 → T035
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 + Phase 2 → núcleo testado, tokens, `data-motion` antes do primeiro quadro (o ajuste
   "reduzir movimento" do aparelho já vale), biblioteca base e lint com exceções listadas.
2. US1 → central com etapas, pressão, seleção, listas e fases de Entrar.
3. **Parar e validar**: T012 verde, `npm test` verde, navegador e emulador com e sem "reduzir
   movimento".

### Incremental Delivery

1. US1 (central) → US2 (Bingo, Velha e partidas) → US3 (interruptor e verificação do modo reduzido)
   → US4 (lobby, avisos, status, sem replay) → US5 (biblioteca completa para 009–019).
2. Cada história mantém as garantias de layout da 005/006 (E2E) e tira do `EXCECOES` do lint o que
   migrou; a Phase 8 exige a lista vazia (FR-032).
3. Release 3.4.0 como teste e validação em 2 aparelhos reais, começando pela atualização por cima.

---

## Notes

- A ordem das fases segue a spec (US1, US2, US3 são todas P1). O plano listava a US3 antes da US1;
  aqui o mecanismo de redução (preferência, `data-motion`, `motionEnabled`) fica na fundação, então
  a US1 já nasce acessível e a US3 entrega só o interruptor e a verificação completa.
- "Estado final primeiro" vale em toda tarefa de tela: aplicar o estado do host no DOM e só depois
  chamar o movimento; nunca esperar uma animação para enviar jogada ou habilitar botão.
- Nenhuma cor literal nova em CSS ou JS de movimento: só tokens (FR-009), para funcionar com a 007
  em claro e escuro.
- Commit só no fim (T044), com `PENDENCIAS.md` atualizado e `npm test` verde, como exigem as regras
  do repositório.
