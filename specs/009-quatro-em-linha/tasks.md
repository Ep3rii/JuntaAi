---
description: "Lista de tarefas da feature 009 (Quatro em Linha: regras, computador, tabuleiro e ficha)"
---

# Tasks: Quatro em Linha

**Input**: Design documents from `/specs/009-quatro-em-linha/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/quatro-rules.md](./contracts/quatro-rules.md),
[contracts/quatro-board-ui.md](./contracts/quatro-board-ui.md), [quickstart.md](./quickstart.md)

**Tests**: incluídos e escritos **antes** da implementação — a constituição (princípio VI) exige
testes automatizados das regras de cada jogo; SC-002/SC-003 pedem 100% das posições de teste;
SC-004 pede séries do computador com semente fixa; SC-006 pede o E2E de layout; SC-008 pede os
testes do Jogo da Velha e do Bingo intactos.

**Organization**: tarefas agrupadas por história da [spec](./spec.md): **US1** (partida entre duas
pessoas, P1), **US2** (computador, P1) e **US3** (ficha no catálogo e "Como jogar", P2). A base de
partidas da 003 (`public/core/match/*`) é reaproveitada **sem mudança**.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: história da spec atendida (US1, US2, US3)
- Campos com restrição citam `data-model.md › Entidade.campo` (fonte canônica); a tarefa só repete
  uma regra quando a estreita.

## Path Conventions

Projeto único (plan.md › Structure Decision): regras e IA em `public/core/games/quatro.js`, cliente em
`public/games/quatro/`, interface comum em `public/js/match-ui.js`, testes em `tests/` (`node --test`,
via `npm test`) e E2E de layout em `tests/e2e/layout.mjs` (Playwright, fora do `npm test`).

---

## Phase 1: Setup

**Purpose**: pastas, esqueletos e a situação das features 007/008 na `main`

- [X] T001 Criar `public/games/quatro/` com `client.js` (esqueleto de `mount(root, api)` que chama `createMatchUI` com um `createBoard` vazio, conforme contracts/quatro-board-ui.md › Montagem) e `style.css` só com o cabeçalho de seção; criar `public/core/games/quatro.js` com o esqueleto das exportações de contracts/quatro-rules.md › Exportações (funções que lançam "não implementado"), **sem** registrar em `index.js` ainda
- [X] T002 [P] Conferir se as features 007 (papéis `--piece-a`, `--piece-b`, `--board`, `--board-line`, `--board-cell`, `--board-win` e teste de cores fixas) e 008 (movimentos nomeados `cair` e `destacar`, transição de opacidade do empate e a opção "Reduzir animações") já estão na `main`, e se os nomes dos papéis da 007 mudaram em relação a research.md Decisão 9; registrar a situação (e, se algum nome mudou, o apelido `--q-*` corrigido) como nota "Situação na implementação" nas Decisões 9 e 10 de `specs/009-quatro-em-linha/research.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: regras completas do jogo, textos acessíveis e registro no catálogo. Todas as histórias
dependem do módulo `quatro.js` registrado.

**⚠️ CRITICAL**: nenhuma história começa antes desta fase.

- [X] T003 Testes das regras em `tests/quatro.test.js` (escritos antes e falhando), com um ajudante local que monta grades a partir de texto: constantes (data-model.md › Constantes.COLS, Constantes.ROWS, Constantes.CELLS, Constantes.CONNECT, Constantes.DIRECTIONS); estado inicial (data-model.md › EstadoQuatro.cells, EstadoQuatro.next, EstadoQuatro.moves, EstadoQuatro.last, EstadoQuatro.winCells); gravidade e invariante de `cells`; recusas com as 4 mensagens exatas e na ordem de data-model.md › Jogada (Validação) (jogada ausente ou sem `col`, `Jogada.col` não inteiro, fora de 0..6, coluna cheia, fora da vez, partida terminada — SC-002), inclusive "dois toques seguidos: o segundo é 'Não é a sua vez.'" mesmo com a coluna cheia; vitória nas 4 direções, nas bordas, com 5+ e com linha dupla, conferindo `winCells` exato e `detail.lines` (data-model.md › Resultado; SC-003); 42ª peça que forma linha = vitória; 42ª sem linha = empate `{full: true}`; `applyMove` não muda o estado (estado congelado em profundidade) e não usa `random`; `turn`; `legalMoves(state, seat)` coerente com `applyMove` em 200 posições aleatórias com semente fixa (`seeded` de `tests/match-fixtures.js`); `viewFor` igual para os assentos 0, 1 e `null` e sempre cópia (data-model.md › Visão)
- [X] T004 Em `tests/quatro.test.js` (depois de T003): `columnLabel` ("Coluna 4, 2 casas livres", "Coluna 4, 1 casa livre", "Coluna 4, cheia") e `moveAnnouncement` a partir de `state.last` com `rules.seatLabels` ("Laranja jogou na coluna 4, linha 2 de baixo para cima."), numeração de tela 1..7 e linha contada de baixo (data-model.md › Constantes.ROWS; research.md Decisão 11)
- [X] T005 Regras em `public/core/games/quatro.js` (depois de T003): `rules.id`, `rules.seats`, `rules.seatLabels` (data-model.md › Assentos.Rótulo), `init`, `turn`, `applyMove` com a validação na ordem de data-model.md › Jogada (Validação) e `GameError`, queda para a maior linha livre (data-model.md › Jogada.col), detecção de linhas só a partir da última peça nas 4 direções com união ordenada e sem repetição (data-model.md › EstadoQuatro.winCells; research.md Decisão 4), `outcome` com vitória antes de empate (data-model.md › Resultado), `legalMoves` da esquerda para a direita e `viewFor` como cópia (data-model.md › Visão); estado novo a cada jogada (data-model.md › EstadoQuatro.cells, EstadoQuatro.next, EstadoQuatro.moves, EstadoQuatro.last)
- [X] T006 Em `public/core/games/quatro.js` (depois de T004 e T005): funções puras exportadas `columnLabel(state, col)` e `moveAnnouncement(state, seatLabels)` conforme contracts/quatro-rules.md › Exportações
- [X] T007 Em `public/core/games/quatro.js` (depois de T005): `meta` completo com todos os campos de data-model.md › Ficha do catálogo (`Ficha do catálogo.id`, `.name`, `.icon`, `.description`, `.playersLabel`, `.shortDescription`, `.color`, `.minPlayers`, `.maxPlayers`, `.options`); `howTo` provisório com um tópico (substituído na US3); `rules.ai` provisório com `levels` (data-model.md › Nível do computador.level) e `choose` que devolve a primeira coluna legal pela ordem do centro (substituído na US2); `export const create = createTurnBasedGame(rules, meta)`
- [X] T008 Registrar o Quatro em Linha em `public/core/games/index.js` **depois** de `velha` (ordem da grade: Bingo, Jogo da Velha, Quatro em Linha — research.md Decisão 1) e rodar `npm test`: `tests/quatro.test.js`, `tests/catalog-meta.test.js` (casos genéricos já valem para o jogo novo), `tests/velha*.test.js`, `tests/bingo.test.js` e `tests/match-*.test.js` verdes (SC-008)

**Checkpoint**: regras 100% cobertas e verdes; o jogo aparece em Criar sala e já roda pela base
(computador provisório).

---

## Phase 3: User Story 1 — Partida de Quatro em Linha entre duas pessoas (Priority: P1) 🎯 MVP

**Goal**: dois jogadores jogam no celular, nos três modos da base, com grade 7×6 tocável por coluna,
gravidade, recusas, destaque da linha vencedora, empate, revanche, fila e mascote na vitória.

**Independent Test**: com host e dois jogadores no modo "escolha do host", jogar uma partida até a
vitória e outra até a grade cheia, conferindo gravidade, "Coluna cheia.", recusa fora da vez,
destaque da linha e empate (spec › US1; quickstart.md › 3, passos 1–6 e 8–10).

### Tests for User Story 1

> Escrever primeiro e ver falhar antes de T012–T016.

- [X] T009 [P] [US1] Testes de integração com a base em `tests/quatro-match.test.js` (com `tests/match-fixtures.js`): três modos com o Quatro em Linha; cores sorteadas na 1ª partida da mesa e `next: 0` (Laranja) começando (data-model.md › EstadoQuatro.next, Assentos.Começa); revanche troca quem começa; "quem ganha fica" (vencedor fica, empate manda os dois ao fim da fila); recusas chegam como erro `400` com as mensagens de data-model.md › Jogada (Validação); jogadas quase simultâneas: só a do assento da vez é aceita; espectador vê a mesma visão dos assentos (data-model.md › Visão); host encerra no meio → todas as mesas `aborted`, nada no placar; reconexão em < 5 min continua e após 5 min `claimWin` gera `claimed` (relógio simulado); jogador que sai ou é removido no meio → vitória do adversário com motivo `abandono`; jogador que entra na sala durante o "quem ganha fica" vai para o fim da fila; 8 jogadores em 4 mesas simultâneas com visão montada e difundida em < 1 s (SC-007) (spec › Edge Cases)
- [X] T010 [P] [US1] Testes em `tests/match-ui.test.js`: casos **novos** (os existentes não mudam): `outcomeText` com `texts.win` acrescenta o motivo — vencedor "Você venceu! Quatro em linha.", perdedor "Você perdeu. Quatro em linha.", espectador/host "Ana venceu (Laranja). Quatro em linha." (contracts/quatro-board-ui.md › Ajuste genérico) — e usa o `texts.draw` do jogo; `texts.win` não muda desistência, abandono, reivindicação nem encerramento; sem `texts.win`, todos os textos do Jogo da Velha iguais aos atuais; o mascote "comemorando" aparece para o vencedor em qualquer jogo de turnos, não só no Jogo da Velha (FR-024)
- [X] T011 [P] [US1] Cenários do Quatro em Linha em `tests/e2e/layout.mjs` nos 9 tamanhos do script (320×640, 360×740, 412×915, 800×1280, 1280×800, 568×320, 640×360, 740×360, 915×412), para jogador e para "Minha jogada" do host (`.is-embedded`): grade inteira visível, sem rolagem horizontal da página, cada `.quatro-col` com largura ≥ 44 px (exceto a miniatura não tocável da lista do host), em paisagem baixa grade e indicador de vez visíveis juntos sem rolar, botões fora da grade ≥ 44 px; capturas em `tests/e2e/out/` (nos dois temas se a 007 estiver na `main`) (SC-006; contracts/quatro-board-ui.md › Tamanhos)

### Implementation for User Story 1

- [X] T012 [US1] Em `public/js/match-ui.js` (depois de T010): `outcomeText(table, mySeat, texts)` aceita `texts.win` opcional, acrescentado só quando `outcome.reason === 'win'` (research.md Decisão 12; contracts/quatro-board-ui.md › Ajuste genérico); garantir que a pose "comemorando" vale para o vencedor de qualquer jogo de turnos
- [X] T013 [US1] Tabuleiro em `public/games/quatro/client.js` (depois de T006): `mount` com `texts: { draw, win }` de contracts/quatro-board-ui.md › Montagem; `createBoard()` com a estrutura de contracts/quatro-board-ui.md › Estrutura do DOM (`div.quatro-board[role=group]`, 7 `button.quatro-col[data-col]` com `aria-label` de `columnLabel`, 6 `span.quatro-cell[aria-hidden]` com a linha 0 no topo, `span.quatro-piece.piece-a|piece-b`, `p.quatro-live.sr-only[aria-live=polite]`); desenha a partir de `table.board` (data-model.md › EstadoQuatro.cells, EstadoQuatro.last, EstadoQuatro.winCells, Visão) e das classes de estado `.playable`, `.has-win`, `.is-draw`, `.next`, `.last`, `.win`; coluna cheia e fora da vez ficam `disabled`; miniatura não tocável em `.match-ui.is-host` fora de "Minha jogada"
- [X] T014 [US1] Comportamento em `public/games/quatro/client.js` (depois de T013): toque na coluna envia `{col}` (data-model.md › Jogada.col) por `opts.play`; jogada otimista com `.pending` na casa livre mais baixa, desfeita se `play` rejeitar, e novos toques ignorados enquanto pendente (um toque duplo = uma jogada); visão nova confirma, descarta (mesa mudou ou `canMove` caiu) e encerra animação em curso no estado final; `.placed` com a variável `--drop` (casas caídas) só para peça nova com a grade já na tela — nunca na primeira pintura, troca de mesa ou reconexão; a cada `last` diferente escreve `moveAnnouncement` na região `aria-live` e, ao surgir resultado, o texto do resultado (FR-019; research.md Decisão 11)
- [X] T015 [US1] Grade e peças em `public/games/quatro/style.css` (depois de T011 e T013): só tokens, **sem nenhum valor de cor fixo, nem como reserva**; declarar em `.quatro-board` os apelidos `--q-piece-a`, `--q-piece-b`, `--q-board`, `--q-line`, `--q-cell`, `--q-win` exatamente como em contracts/quatro-board-ui.md › Cores (papel da 007 com reserva em token atual; research.md Decisão 9 e a nota de T002) e usar só eles: peças `--q-piece-a`/`--q-piece-b` (data-model.md › Assentos.Peça na tela), moldura `--q-board` com borda `--q-line`, casas vazias `--q-cell`, anel interno vazado da peça amarela (≈ 45% do diâmetro) em `--q-cell`, destaque da vitória = fundo `--q-win` + contorno grosso `--text` nas `.win` e demais peças esmaecidas (nunca `--highlight`/`--highlight-text`), sugestão `.next` em `--muted`, `.last` com contorno fino; `grid-template-columns: repeat(7, minmax(44px, 1fr))` sem vão; em pé com < 308 px úteis, `margin-inline: calc(50% - 50vw)` respeitando as áreas seguras; telas maiores até 420 px e ~62vh; paisagem baixa (≤ 500 px de altura) com a grade à esquerda e jogadores/vez/ações à direita e, com largura ≤ 760 px, mesas/fila/placar abaixo do cartão (contracts/quatro-board-ui.md › Tamanhos e Cores; research.md Decisões 7 e 8)
- [X] T016 [US1] Movimento em `public/games/quatro/style.css` e, se a 008 estiver na `main`, em `public/games/quatro/client.js` (depois de T014 e T015): com a 008, `cair` em `.placed` (com `rows` = `--drop`), `destacar` em sequência nas `.win` e `entrar(el, {from: 'dim'})` em `.is-draw` (movimento `turno-empate` da 008, sem transição CSS), respeitando "Reduzir animações"; sem a 008, fallback local só dentro de `@media (prefers-reduced-motion: no-preference)`, só `transform`/`opacity`: `translateY` de `calc(-100% * var(--drop))` a 0 em `80ms + 60ms × --drop` (≤ 440 ms), um pulso por casa `.win` em sequência (cada ≤ 240 ms, total ≤ 600 ms, sem laço), `opacity` 200 ms no empate; sem movimento, peça direto na casa e destaque estático; nenhuma animação bloqueia toques (FR-021; contracts/quatro-board-ui.md › Movimento; research.md Decisão 10)
- [ ] T017 [US1] Fumaça no navegador com `node server/index.js` (depois de T012–T016): quickstart.md › 3, passos 1–6 e 8–10, cronometrando o passo 1–2 (de Criar sala até a primeira jogada em < 1 min, SC-005) (vez, gravidade, "Coluna cheia.", toque fora da vez, diagonal destacada em todos os aparelhos com "… Quatro em linha." e mascote, revanche, "quem ganha fica" com 3 jogadores, reduzir movimento, leitor de tela, escala de cinza); rodar `node tests/e2e/layout.mjs` (T011) e corrigir em `public/games/quatro/style.css` o que falhar — **parcial**: feito no E2E; falta ouvir com o TalkBack num aparelho real.

**Checkpoint**: US1 funcional e testável sozinha; `npm test` verde (computador ainda provisório).

---

## Phase 4: User Story 2 — Jogar contra o computador (Priority: P1)

**Goal**: computador fácil, médio e difícil, determinístico com o `random` injetado, ordenado
(≥ 70% das decididas), com tática garantida no médio/difícil, variedade e resposta em ≤ 2 s;
demonstração computador × computador pela base, sem código novo.

**Independent Test**: com um só jogador na sala, jogar uma partida completa em cada nível; rodar
`tests/quatro-ai.test.js` e conferir legalidade, tempo, tática e ordenação (spec › US2; quickstart.md
› 1 e › 3, passo 7).

### Tests for User Story 2

> Escrever primeiro e ver falhar antes de T021–T024.

- [X] T018 [P] [US2] Testes de tática e contrato em `tests/quatro-ai.test.js`: posições montadas à mão — vitória imediata horizontal, vertical e nas duas diagonais (inclusive nas bordas), ameaça única do adversário em cada direção, vitória própria **e** ameaça do adversário (deve vencer), coluna que entrega a vitória quando há outra (médio e difícil não a escolhem) — médio e difícil acertam 100% em 20 sementes cada (SC-004); fácil completa a vitória entre 40% e 60% em 1 000 sorteios e bloqueia a ameaça única em mais de 0% e menos de 40%; `ai.choose` devolve só `{col}` legal, `null` com a partida terminada, não muda o estado (congelado), dá a mesma jogada a partir do estado e de `viewFor(state, seat)` e a mesma com a mesma sequência de sorteios (data-model.md › Nível do computador.level; contracts/quatro-rules.md › Computador)
- [X] T019 [US2] Séries em `tests/quatro-ai.test.js` (depois de T018): com `seeded(semente)` e os níveis trocando de assento a cada partida — médio × fácil N = 200, difícil × médio N = 40, difícil × fácil N = 40, cada um ≥ 70% das decididas, e a série falha com 0 decididas; fácil × fácil N = 100 com vitórias dos dois assentos; toda jogada em `legalMoves`; maior duração de `ai.choose` < 1 100 ms e registro da maior do difícil (meta ≤ 300 ms); variedade: 20 partidas médio × médio com ≥ 10 sequências distintas e 10 difícil × difícil com ≥ 3 (research.md Decisão 6; FR-014, FR-015); arquivo dentro de ~120 s no computador de desenvolvimento
- [X] T020 [P] [US2] Casos de computador em `tests/quatro-match.test.js` (depois de T009): `playCpu` com cada nível para jogador sozinho, para quem sobrou nas mesas simultâneas e para quem espera na fila; mesa contra o computador conta só em "vs. computador"; demonstração `demo {levels}` só na visão do host e fora do placar; a jogada sorteada de reserva do `cpu.js` (usada quando `choose` lança erro, devolve `null` ou jogada ilegal) nunca é usada numa partida completa em cada nível; contra o computador, jogador ausente por mais de 5 min → partida `aborted`, sem resultado no placar (003 › FR-009; spec › Edge Cases) (FR-011, FR-016)

### Implementation for User Story 2

- [X] T021 [US2] Base da IA em `public/core/games/quatro.js` (depois de T005): grade de busca interna (colunas + alturas) montada a partir de `viewFor(state, seat)` a cada escolha e descartada no fim (data-model.md › Nível do computador.Grade de busca); ordem de exploração 3, 2, 4, 1, 5, 0, 6; vitórias imediatas, "jogada que entrega" e avaliação por janelas de 4 com os pesos de research.md Decisão 5; só o `random` recebido, nenhum relógio
- [X] T022 [US2] Nível fácil em `public/core/games/quatro.js` (depois de T021): completa a vitória imediata com um sorteio de 0,5; senão sorteia entre as colunas livres com pesos 1, 2, 3, 4, 3, 2, 1; nunca bloqueia de propósito (FR-013; research.md Decisão 5)
- [X] T023 [US2] Nível médio em `public/core/games/quatro.js` (depois de T021): vence → bloqueia ameaça única → negamax profundidade 2 entre as colunas que não entregam (todas, se todas entregam) e sorteio entre as que ficam a até 6 pontos da melhor (FR-012, FR-015; research.md Decisão 5)
- [X] T024 [US2] Nível difícil em `public/core/games/quatro.js` (depois de T023): vence → bloqueia → negamax com alfa-beta, aprofundamento iterativo de 1 à profundidade máxima e teto de nós (data-model.md › Nível do computador.Teto), ordenação pelo centro e pela melhor jogada da iteração anterior, tabela de transposição limpa a cada escolha (data-model.md › Nível do computador.Tabela de transposição), empates da raiz desfeitos pelo `random` e abertura variada nas 4 primeiras peças (até 2 pontos da melhor); vitória = ±(1 000 000 − profundidade); substituir o `ai.choose` provisório de T007
- [X] T025 [US2] Calibração (depois de T019, T022 e T024): rodar `node --test tests/quatro-ai.test.js`; se a ordenação, o tempo de `ai.choose` ou a duração do arquivo (~120 s) falharem, **reduzir** (nunca aumentar sem medir no aparelho de referência) a profundidade máxima e o teto de nós até cumprir os dois; registrar os valores finais em `public/core/games/quatro.js`, em `tests/quatro-ai.test.js` e numa nota "Valores finais" na Decisão 5 de `specs/009-quatro-em-linha/research.md`
- [X] T026 [US2] Fumaça no navegador com `node server/index.js` (depois de T020 e T025): quickstart.md › 3, passo 7 — jogar sozinho nos três níveis; demonstração difícil × médio no host; placar com "vs. computador" separado e demonstração fora dele; "pensando…" na vez do computador

**Checkpoint**: US1 e US2 funcionando juntas; `npm test` verde, incluindo as séries.

---

## Phase 5: User Story 3 — Ficha no catálogo e "Como jogar" (Priority: P2)

**Goal**: ficha própria em Criar sala (arte, faixa de jogadores, descrição curta, cor menta) e
"Como jogar" com 5 tópicos em pt-BR.

**Independent Test**: abrir Criar sala em 320 px e conferir a ficha; abrir "Como jogar" durante uma
partida (spec › US3).

### Tests for User Story 3

- [X] T027 [P] [US3] Caso do Quatro em Linha em `tests/catalog-meta.test.js`: faixa de jogadores sem "1+" e igual a data-model.md › Ficha do catálogo.playersLabel; descrição curta de uma frase com no máximo 90 caracteres (data-model.md › Ficha do catálogo.shortDescription); cor `mint` (data-model.md › Ficha do catálogo.color) e diferente das cores dos vizinhos na grade de 2 colunas (Bingo `sun`, Jogo da Velha `orange`) (FR-023; research.md Decisão 13)
- [X] T028 [P] [US3] Em `tests/quatro.test.js`: `howTo(options)` devolve os 5 tópicos de data-model.md › "Como jogar" em pt-BR, cobrindo gravidade, coluna cheia, quatro em linha nas 4 direções, empate com a grade cheia e quem começa/troca na revanche (FR-022)

### Implementation for User Story 3

- [X] T029 [P] [US3] Arte própria em `public/games/quatro/icon.svg`: grade estilizada com uma peça laranja lisa e uma amarela com anel interno, quadrada, paleta JuntaAí, sem marcas de terceiros (constituição, princípio V; research.md Decisão 13)
- [X] T030 [US3] `howTo()` final em `public/core/games/quatro.js` com os 5 tópicos de data-model.md › "Como jogar", substituindo o provisório de T007 (depois de T028)
- [X] T031 [US3] Em `tests/e2e/layout.mjs` (depois de T011): captura de Criar sala em 320×640 e 360×740 com o cartão do Quatro em Linha (menta, faixa "Em duplas por mesa ou contra o computador", descrição em no máximo 2 linhas) e da tela "Como jogar" aberta numa partida; conferir no navegador que a descrição completa chega ao leitor de tela (`aria-describedby`)

**Checkpoint**: todas as histórias funcionando juntas.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T032 [P] Exemplo de `move` do Quatro em Linha (`payload: { table, move: { col } }`) em `specs/003-jogos-classicos/contracts/match-protocol.md`
- [X] T033 [P] Atualizar `README.md` (lista de jogos: Quatro em Linha, computador em três níveis, cor e marca de forma das peças) e `specs/009-quatro-em-linha/checklists/requirements.md` se algo mudou na implementação
- [X] T034 Tema e movimento (depois de T016 e T002): conferir que `public/games/quatro/style.css` não tem nenhuma cor literal (hex, `rgb()`, `hsl()` ou nome de cor) fora dos apelidos `var(--x, var(--y))`; se a 007 estiver na `main`, incluir o jogo no teste automático de cores fixas da 007, conferir que os apelidos `--q-*` pegam os papéis dela e medir contraste peça × casa e anel × peça amarela ≥ 3:1 nos dois temas (capturas claro/escuro de T011) e percorrer quickstart.md › 3, passo 11; se a 008 estiver, conferir "Reduzir animações"; sem elas, conferir o fallback com `prefers-reduced-motion` emulado (FR-020, FR-021)
- [X] T035 Rodar `node tests/e2e/layout.mjs` e `npm test`; corrigir os defeitos encontrados (em qualquer arquivo) até os dois passarem, com `tests/velha*.test.js`, `tests/bingo.test.js` e os casos já existentes de `tests/match-*.test.js` inalterados (os únicos acréscimos permitidos são os casos novos de T010 em `tests/match-ui.test.js`) (SC-008)
- [ ] T036 `npx cap sync android` e `android/gradlew.bat assembleDebug` (assinado com a chave fixa); no emulador, instalar por cima da versão anterior (nome salvo e último jogo mantidos) e percorrer quickstart.md › 3 em 320 px e tablet, retrato e paisagem, com e sem "reduzir movimento"; no aparelho host de referência, demonstração difícil × difícil até o fim cronometrando as jogadas mais demoradas (nenhuma > 2 s, `ai.choose` ≤ 500 ms) e, ao mesmo tempo, uma mesa entre pessoas cujas jogadas continuam aparecendo em < 1 s enquanto o difícil pensa (quickstart.md › 4, passo 2; research.md Decisão 15); se passar de 500 ms, voltar a T025 e reduzir o teto de nós — **parcial**: emulador feito; falta medir no aparelho de referência (no emulador, com a demonstração rodando, jogadas entre pessoas chegaram a 1,4–2,0 s).
- [X] T037 Revisão independente (código + E2E + capturas) e correção dos achados; repetir `npm test` e o E2E depois das correções
- [X] T038 Versão MINOR 3.x.0 definida no release: a próxima MINOR livre, **nunca a 3.3.0 nem a 3.4.0** (reservadas pela 007 e pela 008); na ordem do `specs/ROADMAP-007-019.md`, 3.5.0; se a ordem real for outra, números pela ordem real de entrega com nota em `PENDENCIAS.md` (research.md Decisão 14), em `package.json`, `package-lock.json`, `public/core/api.js` (`VERSION`) e `android/app/build.gradle` (`versionCode` seguinte ao último publicado e `versionName`); `tests/app-version.test.js` verde
- [X] T039 Atualizar `PENDENCIAS.md` (P9: etapa 2 — Quatro em Linha entregue como teste; bugs descobertos; linha em "Histórico"); commit sem dados pessoais (hooks `pre-commit` e `commit-msg`); CI verde, incluindo a conferência do certificado de assinatura; release `v3.x.0-teste` publicado como pré-lançamento
- [ ] T040 Dono do produto: validar quickstart.md › 4 em **2 aparelhos reais** (SC-009) — começar a primeira partida a partir de Criar sala em < 1 min (SC-005), partidas entre pessoas e contra o computador nos três níveis, revanche, "quem ganha fica", reconexão (< 5 min continua; > 5 min o adversário reivindica) e encerrar no meio — e registrar a aprovação em `PENDENCIAS.md`; só então marcar o Quatro em Linha como concluído na P9 (até lá, o release continua como teste)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; T001 e T002 em paralelo.
- **Foundational (Phase 2)**: depende de T001. `tests/quatro.test.js`: T003 → T004 (mesmo arquivo).
  `quatro.js`: T005 (depois de T003) → T006 (depois de T004) → T007 → T008. **Bloqueia** todas as
  histórias.
- **US1 (Phase 3)**: depois da fase 2. Testes T009, T010 e T011 em paralelo. T012 depois de T010;
  T013 → T014 (mesmo `client.js`); T015 depois de T011 e T013; T016 depois de T014 e T015
  (`style.css` um de cada vez: T015 → T016); T017 fecha a história.
- **US2 (Phase 4)**: depois da fase 2; **independe da US1** nas regras e na IA (só T020 espera T009,
  por usar o mesmo `tests/quatro-match.test.js`). `tests/quatro-ai.test.js`: T018 → T019. IA em
  `quatro.js`: T021 → T022 ∥ T023 → T024 (T022 e T023 tocam funções diferentes do mesmo arquivo:
  fazer em sequência se for um só responsável) → T025 → T026.
- **US3 (Phase 5)**: depois da fase 2. T027, T028 e T029 em paralelo; T030 depois de T028; T031
  depois de T011.
- **`public/core/games/quatro.js`**: T005 → T006 → T007 → (T021 → T022 → T023 → T024 → T025) e T030,
  **um responsável por vez** (mesmo arquivo).
- **`tests/quatro.test.js`**: T003 → T004 → T028.
- **`tests/e2e/layout.mjs`**: T011 → T031.
- **Polish (Phase 6)**: depois das histórias desejadas. T032 e T033 em paralelo; T034 → T035 → T036 →
  T037 → T038 → T039 → T040. T040 é a última e fecha a feature.

### User Story Dependencies

- **US1 (P1)**: só da fundação; é o MVP (o jogo entre pessoas).
- **US2 (P1)**: só da fundação; testável sozinha (uma partida contra o computador e as séries).
- **US3 (P2)**: só da fundação; a ficha já fica completa em T007, a US3 acrescenta arte, teste
  específico e "Como jogar" final.

### Within Each User Story

- Testes escritos antes e falhando → regras/IA no núcleo → cliente (`client.js`) → estilos
  (`style.css`) → fumaça no navegador; checkpoint ao fim de cada fase.

### Parallel Opportunities

- Setup: T001 ∥ T002.
- US1: T009 ∥ T010 ∥ T011; depois T012 ∥ T013 (arquivos diferentes).
- US2: T018 ∥ T020; a IA (T021–T025) pode andar em paralelo com o cliente da US1 (T013–T016).
- US3: T027 ∥ T028 ∥ T029, em paralelo com US1/US2 (arquivos diferentes, exceto `quatro.js` em T030).
- Polish: T032 ∥ T033.

---

## Parallel Example: User Story 1

```text
# Testes da US1 juntos (arquivos diferentes):
T009 tests/quatro-match.test.js
T010 tests/match-ui.test.js
T011 tests/e2e/layout.mjs

# Depois dos testes:
T012 public/js/match-ui.js        | T013 public/games/quatro/client.js
```

## Parallel Example: User Story 2

```text
# Testes da US2:
T018 tests/quatro-ai.test.js      | T020 tests/quatro-match.test.js (depois de T009)

# Enquanto a US1 faz cliente e estilos:
Agente A (quatro.js):   T021 → T022 → T023 → T024 → T025
Agente B (cliente):     T013 → T014 → T015 → T016
```

## Parallel Example: User Story 3

```text
T027 tests/catalog-meta.test.js   | T028 tests/quatro.test.js | T029 public/games/quatro/icon.svg
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Fase 1 (Setup) → Fase 2 (regras testadas e jogo registrado).
2. Fase 3 (US1): partida entre duas pessoas com grade tocável, destaque, empate e layout.
3. **Parar e validar**: quickstart.md › 3, passos 1–6 e 8–10, e `node tests/e2e/layout.mjs`.

### Incremental Delivery

1. Setup + Foundational → regras prontas, Jogo da Velha e Bingo intactos.
2. + US1 → partidas entre pessoas nos três modos (MVP).
3. + US2 → computador em três níveis e demonstração (o dono exige computador antes do release: 003 ›
   Assumptions › Ordem de entrega, então o release só sai com a US2).
4. + US3 → arte, ficha conferida e "Como jogar" final.
5. Polish → tema/movimento conforme 007/008, E2E, emulador, revisão, versão, release de teste e
   validação em 2 aparelhos reais (SC-009).

### Parallel Team Strategy

1. Uma pessoa faz Setup + Foundational (`quatro.js` tem um responsável por vez).
2. Depois: A na IA (US2, `quatro.js`), B no cliente e estilos (US1), C em testes de integração,
   ficha e arte (T009–T011, T027–T029).

---

## Notes

- [P] = arquivos diferentes, sem dependência de tarefa incompleta.
- Nada muda em `public/core/hub.js`, `public/core/match/*`, `public/core/games/velha.js`,
  `public/core/games/bingo.js`, `server/` e `android/app/src/main/java/` (plan.md › Structure
  Decision); se for preciso, registrar a razão em `research.md` antes.
- Todo commit atualiza `PENDENCIAS.md` (hook `pre-commit`); nada de dados pessoais nem links de
  sessão em mensagens de commit (hook `commit-msg`).
- Textos, regras, arte e "Como jogar" escritos pelo projeto (constituição, princípio V).
