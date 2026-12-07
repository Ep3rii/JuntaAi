# Research: Quatro em Linha

Decisões técnicas da etapa 2 da [spec 003](../003-jogos-classicos/spec.md). As decisões da base de
partidas ([003 › research](../003-jogos-classicos/research.md), Decisões 1 a 10) continuam valendo e
não são repetidas aqui.

## Decisão 1 — Identificador e registro do jogo

- **Decisão**: id `quatro` (arquivos `public/core/games/quatro.js` e `public/games/quatro/`),
  registrado em `public/core/games/index.js` depois de `velha`. Ordem da grade de Criar sala: Bingo,
  Jogo da Velha, Quatro em Linha.
- **Motivo**: id curto, só com `[a-z0-9-]` (regra de `index.js`), sem número no começo; a ordem de
  registro é a ordem de lançamento, como nos jogos anteriores.
- **Alternativas**: `quatro-em-linha` (longo nos nomes de classe e na URL `?game=`); `connect4`
  (remete a marca comercial, princípio V).

## Decisão 2 — Representação do estado

- **Decisão**: `cells` com 42 posições, linha a linha **de cima para baixo** (índice
  `linha × 7 + coluna`, linha 0 no topo, coluna 0 à esquerda), cada uma `0`, `1` ou `null`; mais
  `next` (assento da vez), `moves` (peças jogadas), `last` (`{col, row}` da última peça) e
  `winCells` (índices destacados ou `null`). Detalhes em [data-model.md](./data-model.md).
- **Motivo**: mesmo formato do Jogo da Velha (vetor linha a linha), que o cliente desenha direto e
  que serializa pequeno; `moves` dá o empate em O(1) e `last` permite checar vitória só a partir da
  última peça e anunciar a jogada a leitores de tela.
- **Alternativas**: colunas de baixo para cima (natural para a gravidade, mas obriga o cliente a
  inverter e diverge do Jogo da Velha); bitboards (rápidos, mas 49 bits não cabem nas operações de
  32 bits do JS sem `BigInt`, que é lento; a IA usa uma cópia interna própria, Decisão 5).

## Decisão 3 — Jogada, validação e mensagens

- **Decisão**: jogada `{col: 0..6}` (a tela mostra "coluna 1" a "coluna 7"). `applyMove` verifica,
  nesta ordem: partida terminada ("A partida já terminou."), vez ("Não é a sua vez."), coluna
  inteira entre 0 e 6 ("Escolha uma coluna da grade."), coluna cheia ("Coluna cheia."). Devolve
  estado novo; nunca muda o recebido.
- **Motivo**: FR-002/FR-003 e o contrato de regras (mensagens curtas em pt-BR, imutabilidade). A
  ordem garante que um segundo toque rápido seja recusado como "fora da vez" (Edge Cases) mesmo que
  a coluna tenha enchido.

## Decisão 4 — Vitória, destaque e empate

- **Decisão**: depois de cada jogada, a partir da casa da última peça, nas 4 direções (horizontal,
  vertical, diagonal ↘ e diagonal ↗), conta as peças contíguas da mesma cor nos dois sentidos; toda
  direção com 4 ou mais forma linha, e **todas** as casas dessas sequências entram em `winCells`
  (união, sem repetição, em ordem crescente). Se `winCells` não está vazio → vitória
  (`reason: 'win'`, `detail: {winCells, lines}`); senão, com `moves === 42` → empate
  (`reason: 'draw'`, `detail: {full: true}`).
- **Motivo**: a partida termina na primeira linha formada, então só a última peça pode criá-la; isso
  cobre linhas de 5+ (a sequência inteira é destacada) e linhas duplas (união), como pede FR-004 e
  SC-003, sem varrer as 69 janelas a cada jogada.
- **Alternativas**: varrer todas as janelas de 4 (mais simples, mas não acha a sequência inteira de
  5+ sem passo extra e marcaria linhas antigas, que não existem pelas regras).

## Decisão 5 — Computador: algoritmo por nível

Todos os níveis usam uma cópia interna da grade (vetor de colunas com alturas) montada a partir de
`rules.viewFor(state, seat)`, só o `random` recebido e nenhum relógio, para serem determinísticos
nos testes. Ordem de exploração das colunas: centro primeiro (3, 2, 4, 1, 5, 0, 6).

Definições comuns:

- **Vitórias imediatas de A**: colunas onde a peça de A forma quatro em linha agora.
- **Jogada que entrega**: coluna em que, depois da peça, a casa logo acima dá vitória imediata ao
  adversário.
- **Avaliação de posição** (heurística de janelas): para cada uma das 69 janelas de 4 casas, sem
  peça do adversário: 3 minhas + 1 vazia = +5, 2 + 2 vazias = +2; do adversário, 3 + 1 vazia = −4,
  2 + 2 vazias = −1; cada peça minha na coluna central = +3. Vitória = ±(1 000 000 − profundidade),
  para preferir vencer mais cedo e perder mais tarde.

Níveis:

- **Fácil**: se há vitória imediata, completa com probabilidade 0,5 (um sorteio); senão, ou se o
  sorteio falhar, escolhe ao acaso entre as demais colunas livres com peso pelo centro
  (pesos 1, 2, 3, 4, 3, 2, 1). Nunca bloqueia de propósito (só por acaso). Atende FR-013: iniciantes
  vencem com frequência, e o peso central evita jogadas que pareçam sem sentido.
- **Médio**: (1) completa a vitória imediata; (2) se o adversário tem **exatamente uma** coluna de
  vitória imediata, joga nela (FR-012); (3) entre as colunas que não entregam (se todas entregam, usa
  todas), avalia cada uma com negamax de profundidade 2 (a jogada e a melhor resposta do adversário,
  avaliação heurística nas folhas) e sorteia entre as que ficam a até 6 pontos da melhor (variedade,
  FR-015). Com 2 ou mais ameaças do adversário não há bloqueio possível; segue para (3).
- **Difícil**: (1) e (2) como no médio; (3) negamax com poda alfa-beta, **aprofundamento
  iterativo** de 1 até a profundidade máxima 8, **teto de 150 000 nós** por escolha (ao estourar,
  fica a melhor jogada da última profundidade completa), ordenação pelo centro e pela melhor jogada
  da iteração anterior, tabela de transposição (`Map` da grade + vez, limpa a cada escolha). Na raiz,
  empates de valor são desfeitos pelo `random`. **Abertura variada**: nas 4 primeiras peças da
  partida, sorteia entre as jogadas a até 2 pontos da melhor (FR-015).
- **Calibração**: profundidade máxima e teto de nós são o ponto de partida; na implementação podem
  ser **reduzidos** (nunca aumentados sem medir no aparelho de referência) até que, ao mesmo tempo,
  as séries cumpram a ordenação e o tempo cumpra a meta (Decisão 6). O valor final fica registrado no
  código e no teste.
- **Motivo**: a spec aceita difícil não perfeito (Assumptions); alfa-beta com heurística de janelas
  é a forma clássica, sem tabelas de abertura de terceiros (princípio V), e o teto de nós (em vez de
  tempo) mantém o resultado igual em qualquer máquina, condição para as séries com semente fixa.
- **Alternativas**: (a) solver perfeito — não cabe em 2 s num celular sem tabela de aberturas grande;
  (b) busca por tempo (`Date.now`) — resultados diferentes entre máquinas, testes instáveis, e o
  contrato pede só o `random` injetado; (c) Monte Carlo — mais variável e difícil de ordenar níveis
  com garantia; (d) `Promise`/busca em partes — desnecessário com o teto de nós.
- **Valores finais** (2026-12-06, T025): profundidade máxima 8 e teto de 150 000 nós, sem redução
  (`AI_LIMITS` em `public/core/games/quatro.js`, conferido em `tests/quatro-ai.test.js`). No
  computador de desenvolvimento: médio × fácil 194 × 6 (N = 200), difícil × médio 40 × 0, difícil ×
  fácil 40 × 0; maior `ai.choose` do difícil entre 12 e 27 ms (meta ≤ 300 ms); arquivo de testes em
  ~3 s. Em 3 405 buscas do difícil, o máximo foi 73 191 nós: a profundidade 8 sempre terminou antes do
  teto. A avaliação é sempre do ponto de vista do assento do computador (os pesos não são
  simétricos); a grade de busca guarda as alturas e a contagem das 69 janelas, atualizadas a cada
  peça; a tabela de transposição é limpa a cada profundidade; o difícil também descarta na raiz as
  colunas que entregam a vitória, quando há outra. Falta medir no aparelho de referência (meta
  ≤ 500 ms).

## Decisão 6 — Como os níveis e o tempo são medidos nos testes

Regra herdada (003 › FR-010c; 003 › research, Decisão 5): o nível mais forte vence **≥ 70% das
partidas decididas** contra o mais fraco; resposta em ≤ 2 s no aparelho host de referência.

- **Séries** (`tests/quatro-ai.test.js`), com `seeded(semente)` de `tests/match-fixtures.js`, os
  níveis trocando de assento a cada partida (cada um começa metade das vezes):
  - médio × fácil: N = 200, semente fixa; médio ≥ 70% das decididas;
  - difícil × médio: N = 40, semente fixa; difícil ≥ 70% das decididas;
  - difícil × fácil: N = 40; difícil ≥ 70% das decididas;
  - fácil × fácil: N = 100; há vencedores dos dois assentos (fácil é derrotável; partidas rápidas,
    sem busca).
  Ao contrário do Jogo da Velha, empates são raros, então as séries têm partidas decididas; se uma
  série tiver 0 decididas, o teste falha (não vale a exceção de "0 de 0" da etapa 1). N menor nas
  séries com o difícil mantém o arquivo dentro de ~120 s no computador de desenvolvimento
  (estimativa: ~1 500 escolhas do difícil, somando as séries e a variedade, a ≤ 80 ms em média). Como
  tudo é determinístico (semente fixa e teto de nós), N = 40 não deixa o teste instável; se o arquivo
  passar de ~120 s, a calibração reduz o teto de nós, nunca N abaixo de 40.
- **Táticas (SC-004, 100%)**: posições montadas à mão — vitória imediata horizontal, vertical e nas
  duas diagonais, inclusive nas bordas; ameaça única do adversário em cada direção; caso com vitória
  própria **e** ameaça do adversário (deve vencer); caso em que uma coluna entrega a vitória (médio e
  difícil não a escolhem quando há outra). Médio e difícil acertam em 20 sementes cada.
- **Fácil**: em 1 000 sorteios numa posição com vitória disponível, completa entre 40% e 60%; numa
  posição com ameaça única, bloqueia menos de 40% e mais de 0%.
- **Legalidade**: toda jogada de todas as séries está em `legalMoves`; `ai.choose` não muda o estado
  (estado congelado) e dá a mesma jogada a partir do estado ou de `viewFor(state, seat)`.
- **Tempo**: maior duração de `ai.choose` nas séries < 1 100 ms (2 000 − 900 do atraso natural da
  base) no computador de desenvolvimento, com meta de ≤ 300 ms para o difícil; no aparelho de
  referência, conferência manual com a demonstração difícil × difícil (quickstart), com meta de
  ≤ 500 ms por escolha. **A base não corta uma IA síncrona**: `cpu.js` só cai na jogada legal
  sorteada quando `choose` lança erro, devolve `null`/jogada ilegal ou devolve uma Promise que não
  resolve em 2 s; uma busca síncrona lenta não é interrompida. Por isso o limite de tempo é garantido
  pelo **teto de nós determinístico** (Decisão 5), e o teste exige que a jogada de reserva nunca seja
  usada nas séries.
- **Variedade (FR-015)**: 20 partidas médio × médio com sementes diferentes produzem ao menos 10
  sequências de jogadas distintas; 10 partidas difícil × difícil, ao menos 3.

## Decisão 7 — Toque, tamanhos e layout

- **Decisão**: cada coluna é um `<button>` da altura da grade; as 6 casas ficam dentro dele, sem
  serem tocáveis. Colunas com `minmax(44px, 1fr)` e **sem vão** entre os botões (o respiro visual fica
  no preenchimento interno das casas), então 7 × 44 = 308 px.
  - **Em pé, telas estreitas** (largura útil do cartão < 308 px, ou seja, até ~399 px): a grade
    "vaza" do cartão e do respiro de `main` e ocupa a largura da tela menos as áreas seguras
    (`margin-inline: calc(50% - 50vw)`), sem rolagem horizontal; em 320 px, cada coluna tem ~45 px.
    Medido: em 320 px o cartão deixa só 258 px úteis (16 + 14 + 1 de cada lado).
  - **Paisagem baixa** (faixa LS da 005): a altura manda; a grade fica à esquerda dentro do cartão,
    com jogadores, vez e ações à direita; as casas podem ficar com menos de 44 px de altura (ex.:
    ~38 px em 740×360, ~34 px em 568×320), mas a largura da coluna nunca passa abaixo de 44 px. Com
    largura ≤ 900 px, a coluna lateral externa (mesas, fila, placar) desce para baixo do cartão: a
    garantia da 005 é grade e vez visíveis juntas sem rolar; listas podem ficar abaixo.
  - **Lista de mesas do host** (cartões menores, só para ver): a grade é miniatura não tocável e pode
    ter colunas menores que 44 px; quando o host joga ("Minha jogada", `.is-embedded`), valem as
    regras acima.
- **Motivo**: FR-018, SC-006 e princípio II sem precisar da exceção "selecionar e confirmar" prevista
  para tabuleiros 8×8 (003 › research, Decisão 8). A folha `style.css` do jogo só é carregada com o
  jogo ativo, então pode ajustar `.match-ui` sem afetar o Jogo da Velha.
- **Alternativas**: diminuir o respiro de `main` e do cartão só no jogo (mexe na tela inteira, não só
  na grade, e ainda fica no limite); casas tocáveis de 6 × 7 (alvos de ~37 px em 320 px, abaixo do
  mínimo); rolagem horizontal (proibida).

## Decisão 8 — Peças: cores, nomes e marca de forma

- **Decisão**: assento 0 = **Laranja** (começa), assento 1 = **Amarelo** (`seatLabels`). Peça laranja
  = disco liso cheio; peça amarela = disco com um **anel interno** vazado (círculo concêntrico com
  ~45% do diâmetro, na cor da casa vazia `--q-cell`, Decisão 9). A marca aparece também no ícone do
  catálogo; o indicador de vez da base mostra o nome da cor em texto ("Sua vez (Laranja)"), que já é
  uma pista além da cor.
- **Motivo**: FR-019 e 007 › FR-013/FR-014: laranja e amarelo-sol têm luminância parecida; o anel
  distingue em escala de cinza e com daltonismo, desenhado em CSS (sem imagem), e não depende de
  texto dentro de uma casa pequena.
- **Alternativas**: letras dentro das peças (ilegíveis em casas de ~34 px na paisagem); duas formas
  diferentes de peça (quadrado × círculo), que fogem do jogo clássico.

## Decisão 9 — Cores do tema (feature 007)

- **Decisão**: `style.css` usa só tokens do tema, **sem nenhum valor de cor fixo** (nem como
  reserva). Os papéis são os do contrato de tokens da 007
  ([theme-tokens](../007-tema-claro-escuro/contracts/theme-tokens.md) › Tabuleiros, peças e lados),
  declarados uma vez em `.quatro-board` como apelidos locais cuja reserva é **outro token** que já
  existe na 3.2.2:

  | Apelido local | Valor | Uso |
  | --- | --- | --- |
  | `--q-piece-a` | `var(--piece-a, var(--orange))` | Peça Laranja (assento 0). |
  | `--q-piece-b` | `var(--piece-b, var(--sun))` | Peça Amarela (assento 1). |
  | `--q-board` | `var(--board, var(--card-2))` | Moldura da grade. |
  | `--q-line` | `var(--board-line, var(--line))` | Borda da grade e das casas. |
  | `--q-cell` | `var(--board-cell, var(--bg-2))` | Casa vazia **e** anel vazado da peça amarela. |
  | `--q-win` | `var(--board-win, var(--card))` | Fundo das casas vencedoras. |

  Destaque da vitória = fundo `--q-win` + contorno grosso em `--text` nas peças vencedoras e as
  demais esmaecidas (nunca `--highlight`/`--highlight-text`, que são o mesmo amarelo da peça
  amarela); sugestão da próxima casa `--muted`; contorno fino da última peça `--text`. O anel
  interno da peça amarela usa a cor da casa (`--q-cell`), então o contraste anel × peça é o mesmo
  peça × casa que a 007 garante (≥ 3:1 nos dois temas, 007 › FR-014).
- **Motivo**: FR-020 e Assumptions da spec. A 007 adapta só o Bingo e o Jogo da Velha (007 ›
  Assumptions); se o Quatro em Linha usasse `--orange`/`--sun` direto e saísse antes dela, no tema
  claro a peça amarela sobre a casa creme ficaria abaixo de 3:1 e ninguém migraria o jogo. Com os
  apelidos, o jogo pega os papéis da 007 sozinho, na ordem que for: sem a 007, usa os tokens atuais
  (tema escuro de hoje); com ela, os valores claro/escuro dela. Uma reserva `var(--x, var(--y))`
  não é cor fixa, então o teste de cores fixas da 007 (FR-020) passa. O Jogo da Velha atual usa
  reservas fixas (`var(--sun, #ffc24a)`), que a 007 vai remover; o Quatro em Linha já nasce sem
  elas.
- **Alternativas**: usar `--orange`/`--sun` direto (falha no tema claro se a 009 sair antes da 007);
  acrescentar os papéis da 007 em `app.css` nesta feature (mexe na folha comum que a 007 vai
  reescrever, com risco de conflito); anel em `--accent-ink` (marinho sobre o amarelo-escuro
  `#8A5A00` do tema claro fica abaixo de 3:1).
- **Situação na implementação** (2026-12-06, T002): a 007 está na `main` (3.3.0). Os seis papéis
  existem em `public/css/app.css` nos dois temas com os mesmos nomes desta tabela (`--piece-a`,
  `--piece-b`, `--board`, `--board-line`, `--board-cell`, `--board-win`); nenhum apelido `--q-*`
  muda. O teste de cores fixas (`tests/theme-tokens.test.js`) já varre `public/games/*/` e
  `public/core/games/` sozinho e aceita a reserva `var(--x, var(--y))`.

## Decisão 10 — Movimento (feature 008)

- **Decisão**: queda da peça e destaque da vitória:
  - **com a 008 na `main`**: usar os movimentos nomeados `cair` ("cair (gravidade)", duração
    proporcional à distância, ≤ 500 ms) na peça nova e `destacar` em sequência nas casas vencedoras
    (008 › contracts/motion-api.md, linha do 009); o empate esmaece levemente o tabuleiro com
    `entrar(el, {from: 'dim'})`, o mesmo movimento do empate do Jogo da Velha na 008 (catálogo
    `turno-empate`, 280 ms até a opacidade natural do `.is-draw`); sem a 008, uma transição de
    `opacity` de 200 ms (revisão entre specs: a 008 trocou a transição CSS do empate por `entrar(dim)`);
    a jogada do computador usa o mesmo movimento (008 › FR-025); a opção "Reduzir animações" da 008
    vale como `prefers-reduced-motion`;
  - **sem a 008**: animação local em CSS, só dentro de
    `@media (prefers-reduced-motion: no-preference)`: `translateY` da borda superior até a casa,
    duração `80 ms + 60 ms × casas caídas` (máx. 440 ms), e um pulso único por casa vencedora, em
    sequência curta (cada um ≤ 240 ms, total ≤ 600 ms, nunca em laço — o mesmo limite de movimentos
    de jogo da 008 › FR-004). Sem movimento, a peça aparece direto na casa e o destaque é estático
    (fundo e contorno + demais peças esmaecidas).
  - Em qualquer caso: só anima peças novas com a grade já na tela (não na primeira pintura, na troca
    de mesa nem na reconexão, como o `fresh` do Jogo da Velha); uma visão nova encerra a animação no
    estado final; nada atrasa a próxima jogada (FR-021, 008 › FR-005/FR-007/FR-008).
- **Motivo**: FR-021 e 008 › FR-031 (jogos 009–019 usam os movimentos nomeados); a versão local é o
  mínimo para cumprir a spec se a 008 vier depois, e é trocada por ela sem mudar a lógica.
- **Situação na implementação** (2026-12-06, T002): a 008 está na `main` (3.4.0), então vale o ramo
  "com a 008", sem animação local. `public/js/motion.js` exporta `cair(el, {rows, cell})` (`cell` =
  altura da casa quando a peça é menor que ela), `destacar` e `entrar(el, {from: 'dim'})` (momento
  `turno-empate`); "Reduzir animações" e `prefers-reduced-motion` já são tratados pela biblioteca.
  `.quatro-cell` não está em `RING_TARGETS` (`motion-core.js`): nela `destacar` faz só a escala, e o
  contorno da vitória é o estático do `style.css`.

## Decisão 11 — Acessibilidade

- **Decisão**: grade como `role="group"` rotulado ("Grade do Quatro em Linha"); cada botão de coluna
  com rótulo "Coluna N, X casas livres" (ou "Coluna N, cheia"); casas com `aria-hidden`; uma região
  `aria-live="polite"` dentro do tabuleiro anuncia cada jogada aceita a partir de `last`:
  "Laranja jogou na coluna 4, linha 2 de baixo para cima." e, ao fim, o resultado com o motivo. Textos
  gerados por funções puras exportadas por `quatro.js` (`columnLabel`, `moveAnnouncement`), testadas
  em Node. A vez já é anunciada pelo `match-ui`.
- **Motivo**: FR-019; o padrão "grupo de botões" é o mesmo do Jogo da Velha (sem `role="grid"`, que
  exigiria navegação por setas).

## Decisão 12 — Texto do resultado (FR-008)

- **Decisão**: acrescentar ao `outcomeText` de `public/js/match-ui.js` a opção `texts.win`: quando
  presente e `reason === 'win'`, o texto vira `"<texto de vitória atual> <texts.win>"` (ex.: "Você
  venceu! Quatro em linha.", para quem perdeu "Você perdeu. Quatro em linha." e, para espectadores e
  host, "Ana venceu (Laranja). Quatro em linha."). Quatro em Linha passa `texts: { draw: 'Grade cheia! Ninguém fez quatro
  em linha.', win: 'Quatro em linha.' }`. Sem `texts.win` o texto é idêntico ao atual.
- **Motivo**: a spec pede o motivo do resultado; é um ajuste genérico, opcional e retrocompatível
  (FR-010), útil para os próximos jogos (ex.: "Xeque-mate.").
- **Alternativa**: mostrar o motivo só dentro do tabuleiro (duplicaria o texto do resultado e não
  apareceria na lista de mesas do host).

## Decisão 13 — Catálogo

- **Decisão**: `meta`: `name: 'Quatro em Linha'`, `icon` (emoji de reserva) `'🟠'`, `description`
  completa ("Solte peças na grade 7×6 e forme quatro em linha antes do adversário. Mesas
  simultâneas, escolha do host ou quem ganha fica."), `playersLabel: 'Em duplas por mesa ou contra o
  computador'`, `shortDescription: 'Solte as peças e forme quatro em linha antes do adversário.'`
  (59 caracteres, uma frase), `color: 'mint'`, `minPlayers: 1`, `maxPlayers: 200`, `options: []`.
  Ícone do cartão: `public/games/quatro/icon.svg`, grade estilizada com uma peça de cada cor (com o
  anel), arte do projeto.
- **Motivo**: FR-023 e a regra de vizinhos da 006 (`catalog-meta.test.js`): na posição 2 da grade de
  2 colunas, o jogo fica sob o Bingo (`sun`) e depois do Jogo da Velha (`orange`); `mint` não repete
  nenhum. O próximo jogo registrado (posição 3) não pode usar `orange` nem `mint`.

## Decisão 14 — Versão e entrega

- **Decisão**: versão MINOR **3.x.0 (definida no release)**: a próxima MINOR depois da última
  publicada, com `versionCode` seguinte ao último publicado. A 3.3.0 e a 3.4.0 são reservadas para
  as features 007 e 008 (007 › FR-026; 008 › research Decisão 16) e **nunca** são usadas por esta
  feature; na ordem do `specs/ROADMAP-007-019.md` a 009 sai como 3.5.0. Se o dono mudar a ordem e a
  009 sair antes da 007 ou da 008, os números passam a seguir a ordem real de entrega (próxima MINOR
  livre para cada uma) e o release registra a troca em `PENDENCIAS.md` (revisão entre specs: a regra
  antiga "3.4.0 se sair antes da 007" colidia com a reserva da 008). Nenhum identificador
  de rede ou armazenamento muda. Como as outras features, trabalho direto na `main`, com PENDENCIAS.md
  atualizado em cada commit.
- **Motivo**: spec (Assumptions › Versão) e constituição (identidade só muda em MAJOR).

## Decisão 15 — Desempenho da rede e do host

- **Decisão**: nada especial. O estado tem 42 casas; a visão pública é igual à dos assentos (sem
  informação oculta). SC-001/SC-007 são verificados como no Jogo da Velha (teste de 8 jogadores
  simulados em 4 mesas e emulador). A IA roda no host **de forma síncrona**, entre o atraso natural
  e a jogada: enquanto o difícil pensa, o host não processa jogadas nem envia visões das outras
  mesas. Por isso a meta de ≤ 500 ms por escolha no aparelho de referência (Decisão 6) também protege
  o SC-001/SC-007: uma jogada humana numa mesa vizinha atrasa no máximo esse tempo e continua
  aparecendo em < 1 s. Conferido no aparelho de referência com uma mesa contra o difícil e outra
  entre pessoas ao mesmo tempo (quickstart › 4).
- **Alternativa**: busca em partes com `Promise`/`setTimeout` (não bloqueia o host, mas perde o
  determinismo simples e não é necessária com o teto de nós); fica como plano B se a medição no
  aparelho de referência passar de 500 ms mesmo depois da calibração.
