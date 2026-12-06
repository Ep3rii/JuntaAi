# Contrato: biblioteca de movimento (`/js/motion.js` e `/js/motion-core.js`)

Para a central, o lobby, a base de partidas (`match-ui.js`) e os clientes dos jogos
(`public/games/<id>/client.js`), incluindo os das specs 009 a 019 (FR-031). Registrar um resumo na
seção "Movimento" de [game-plugin.md](../../001-central-jogos-bingo/contracts/game-plugin.md)
(opcional e retrocompatível: um jogo sem animações continua válido).

## Regras para quem usa

1. **Estado final primeiro**: aplique no DOM o estado da visão recebida (texto, classes, `disabled`,
   `aria-*`) e só depois chame o movimento. Nunca espere uma animação para aplicar estado, enviar
   jogada ou habilitar um botão ([research.md › Decisão 2](../research.md)).
2. **Diferença de visão**: anime só o que mudou em relação à última visão pintada **pelo próprio
   componente**; primeira pintura, troca de mesa e troca de jogo não animam (FR-008).
3. **Só movimentos nomeados** desta tabela. Precisa de outro? Acrescente-o em `MOTIONS`, com teste,
   antes de usar (FR-031).
4. **Informação oculta**: só anime o que a visão daquele assento já mostra; `revelar` só quando a
   visão passa a ter o conteúdo; para os outros, anime só o que é público (peça de costas,
   quantidade) (FR-028).
5. **Cores**: nenhuma cor em keyframes nem em estilo inline; brilhos/anéis/confete usam os tokens
   (`--motion-glow`, `--motion-ring`, `--confetti-1..4`) e, na 007, os tokens do tema (FR-009).
6. **Tamanho**: nunca anime largura, altura, margem, `top/left` ou fonte; casas menores que 44 px
   (tabuleiros 8×8, Sudoku, Batalha Naval) mantêm tamanho e área de toque.

## `motion-core.js` (sem DOM; testado em Node)

```js
export const REDUCE_MOTION_KEY = 'juntaai.reduceMotion';
export const TOKENS;   // { dur: { press: 80, fast: 120, base: 200, long: 280, game: 320, gameMax: 600, celebrate: 2400 },
                       //   ease: { enter, exit, move, bounce, fall, linear } }  — research.md › Decisão 3
                       //   (cada um espelhado em --dur-* / --ease-* do :root; linear → --ease-linear)
export const LIMITS;   // { press: 100, ui: 300, list: 400, game: 600, celebrate: 3000 }
export const MOTIONS;  // { [id]: { category, duration, easing, props, keyframes, ghost } }
export const MOMENTS;  // catálogo — contracts/motion-ui.md
export function resolveMotion({ osReduce, appReduce, hidden, suspended }) // → { enabled, reason }
export function readReduceMotion(storage)          // → boolean; storage que lança → false
export function staggerDelays(n, { step = 40, item = 200, total = 400 } = {}) // → number[] (último + item ≤ total)
export function slideDuration(cells)               // → min(400, 180 + 40 × cells)
export function dropDuration(rows)                 // → min(500, 160 + 45 × rows)
export function flipSchedule(n, { each = 300, step = 60, total = 600 } = {}) // → atrasos; último + each ≤ total
export function listDiff(prevKeys, nextKeys)       // → { entered, left, kept }
export function stepDirection(fromView, toView)    // → 'forward' | 'back' | 'none'
```

## `motion.js` (DOM)

```js
export function motionEnabled()                    // estado efetivo agora (data-model › EstadoDeMovimento)
export function onMotionChange(cb)                 // → unsubscribe; avisa mudanças de enabled/reason
export function reduceMotionPref()                 // → { app: boolean, os: boolean }
export function setReduceMotion(on)                // grava a chave, atualiza <html data-motion>, cancela animações em curso
export function suspendMotion(ms = 800)            // usado por visibilitychange (800) e por setStatus('online') (3000, teto)
export function resumeMotion()                     // encerra a suspensão; chamado por quem pinta o 1º state após (re)conectar

/** Base: cria a animação nomeada; com movimento desligado resolve na hora sem criar nada. */
export function play(el, name, { moment, duration, delay = 0, easing, keyframes, category } = {})
// → { finished: Promise<void>, cancel() }   (cancel = estado final; nunca rejeita)
// fill: 'backwards' quando delay > 0 (primeiro quadro vale durante o atraso); nunca 'forwards'/'both'

export function cancelMotion(rootOrEl)             // cancela tudo dentro (troca de tela, unmount, toque que finaliza)
export function ghost(el)                          // fantasma na .motion-layer na posição atual de el

// Movimentos nomeados
export function entrar(el, { from = 'below' | 'left' | 'right' | 'pop' | 'bounce' | 'fade' | 'dim', ...o })
export function sair(el, { to = 'below' | 'left' | 'right' | 'fade', keep = false, ...o })
// tira el do DOM e anima o fantasma; keep: el fica (quem chama o esconde)
export function selecionar(el, { off = false, badge, ...o })                   // badge: selo que aparece junto
export function destacar(el, o)                    // uma vez, nunca em laço
export function recusar(el, o)
export function deslocar(el, fromRect, { cells = 1, ...o })                      // FLIP
export function cair(el, { rows, cell, ...o })     // cell: passo entre linhas em px (padrão: altura de el)
export function virar(els, applyFace, o)           // um elemento ou lista; applyFace() aplica a face nova (estado final)
// antes do movimento, sempre uma vez (também sem movimento), nos MESMOS elementos (trocado = não anima)
export function capturar(el, o)                    // tira el do DOM e anima o fantasma; aceita keep
export function rolarDado(el, o)                   // o valor do host já está no DOM
export function revelar(el, applyContent, o)
export function contarTempo(bar, { endsAt, total, now = Date.now() }) // → { stop() }; chame stop() no unmount
// a barra recebe primeiro o estado final (scaleX(0)) e anima do restante até 0; se for cancelada
// (página oculta, reduzir, cancelMotion), volta aos degraus de 1 s calculados por endsAt e, com o
// movimento de volta, recomeça do tempo restante — nunca fica vazia antes da hora; stop() deixa a
// barra onde está e uma segunda chamada na mesma barra substitui a primeira
export function comemorar({ mascot = true, mascotEl, confetti = true, title, subtitle, area = 'full' | 'compact', moment })
// → { close(), el }; sobreposição .motion-celebrate fecha sozinha em 3000 ms ou com um toque (o toque só fecha);
// com mascotEl (ex.: img.match-win-mascot já na tela), só faz o pulo nesse elemento, sem sobreposição

// Listas
export function stagger(els, { moment } = {})      // entrada em sequência (staggerDelays)
export function animateList(container, keyOf, rebuild, { moment, leaveMoment, moveMoment, from } = {})
// entradas, saídas e reposicionamentos; a 1ª chamada num container só pinta (use sempre o mesmo elemento)

// Evento para testes (sempre que uma animação da biblioteca nasce)
// document.dispatchEvent(new CustomEvent('juntaai:motion', { detail: { name, moment, duration, delay, category } }))
```

Use `cair()`, `virar()` e `revelar()`, não `play(el, 'cair' | 'virar' | 'revelar')`: só as funções
aplicam a curva por trecho e criam o fantasma. Cada peça do confete gera o próprio evento (uma vitória
no Bingo emite 37 `comemorar`: 1 pulo e 36 peças).

Tabuleiros de `match-ui.js`: `update` recebe nas opções `manyTables` (painel do host com 2 ou mais
mesas); nesse caso o tabuleiro não anima, só o cartão recebe `destacar`.

`pressionar`, `aguardar` e `pulsar` são só CSS (classes/seletores em
[motion-ui.md](./motion-ui.md)); estão em `MOTIONS` para o catálogo e os testes.

## Movimentos nomeados

Todos: só `transform` e `opacity`; último quadro = aparência natural; reduzido = nada roda, estado
final visível.

| Id | Categoria | Duração | Curva | Quadros (de → até) | Observações |
| --- | --- | --- | --- | --- | --- |
| `entrar` | ui (ou game) | 200 (etapas e jogo: 280; `pop` 220; `bounce` 450) | enter / bounce | `opacity 0 → 1` + `translate(0, 12px)` / `translate(±24px, 0)` / `scale(.6)` / `scale(.4)` → nenhum | `fade` só opacidade; `dim`: `opacity 1 →` opacidade natural do elemento (esmaecer, ex.: empate) |
| `sair` | ui | 120 (etapas: 120; fantasmas de lista: 160) | exit | nenhum → `opacity 0` + deslocamento/escala .9 | fantasma |
| `pressionar` | press | 80 | move | `scale(1) → scale(.96)` + `opacity 1 → .88` no próprio elemento | CSS `:active`; inativo não anima; sem pseudo-elemento |
| `selecionar` | ui | 160 (`off`: 120) | bounce | `scale(1.25) → 1` (`off`: `scale(.9) → 1`); selo de seleção `opacity 0 → 1` | não muda tamanho do cartão (só transform) |
| `destacar` | ui (ou game) | 280 (jogo: 240 por elemento) | move | `scale(1) → 1.04 → 1` no elemento; anel/brilho `::after` `opacity 0 → 1 → 0` só nos alvos cujo CSS declara esse `::after` ([motion-ui.md › Regras de CSS](./motion-ui.md)) | uma vez |
| `recusar` | ui | 300 | move | `translateX 0 → -8 → 8 → -6 → 6 → 0 px` | junto da mensagem |
| `deslocar` | game | `slideDuration(casas)` ≤ 400 | move | `translate(Δx, Δy) → 0` | FLIP a partir do retângulo antigo |
| `cair` | game | `dropDuration(linhas)` ≤ 500 | fall | `translateY(-linhas × casa) → 0` + pequeno assentamento `scaleY .94 → 1` no fim | gravidade (Quatro em Linha) |
| `virar` | game | 300 cada; `flipSchedule(n)` ≤ 600 no total | move | fantasma `scaleX 1 → 0` (0–150) e peça `scaleX 0 → 1` (150–300) | face nova já aplicada (Reversi) |
| `capturar` | game | 240 | exit | fantasma `scale 1 → .6` + `opacity 1 → 0` | Damas, Xadrez, Ludo |
| `rolar-dado` | game | 560 | move | `rotate(0) → 720deg` + `scale 1 → 1.1 → 1` | número final no DOM desde o início (Ludo) |
| `revelar` | game | 300 | move | como `virar` | só quando a visão daquele assento tem o conteúdo (Forca, Dominó, Batalha Naval) |
| `contar-tempo` | loop | tempo restante | linear | `scaleX(restante/total) → 0` (`transform-origin: left`) | texto com segundos é a referência; reduzido: degraus de 1 s (Quiz, Xadrez com relógio) |
| `comemorar` | celebrate | pulo 560; confete ≤ 2600; fecha em 3000 | bounce / linear | mascote `translateY(0 → -14px → 0)`; peças `translateY(-10vh → 110vh)` + `rotate` + `opacity` | 36 peças, cores `--confetti-1..4`; `area: 'compact'` em paisagem baixa |
| `aguardar` | loop | radar 2700; mascote 4200; pensando 1000 | move | escala/opacidade (radar, pontos), rotação leve (mascote) | só nos seletores permitidos (FR-006) |
| `pulsar` | loop | 900 alternado | move | `scale 1 → 1.06` | só enquanto o estado de atenção vale (BINGO! pronto) |

## Interrupção e fila

- `play()` num elemento que já tem animação da biblioteca **cancela** a anterior (estado final) e
  começa a nova; nunca enfileira (FR-007).
- `cancelMotion(root)` é chamado em: troca de etapa/tela, `unmount` do jogo, `setReduceMotion(true)`,
  página oculta, toque na central durante uma transição.
- Celebração: um toque fecha; um estado novo que a contradiga (ex.: rodada nova, sala encerrada)
  chama `close()`.

## Uso esperado pelos próximos jogos

| Spec | Movimentos |
| --- | --- |
| 009 Quatro em Linha | `cair`, linha vencedora com `destacar` em sequência |
| 010 Reversi | `entrar(pop)` na peça jogada, `virar` nas capturadas |
| 011 Forca | `revelar` letras, `recusar` no erro, `entrar` nas partes do desenho |
| 012 Quiz | `contar-tempo`, `selecionar` resposta, `revelar` correta, `destacar` placar |
| 013 Damas | `deslocar`, `capturar`, `destacar` promoção |
| 014 Batalha Naval | `entrar(pop)` no tiro conforme o resultado do host, `destacar` afundado; posicionamento oculto para os outros |
| 015 Resta Um | `deslocar`, `capturar` |
| 016 Sudoku | `selecionar`, `recusar` no conflito, `destacar` bloco completo |
| 017 Dominó | `deslocar` peça para a mesa, compra de costas para os outros (`entrar`), `revelar` só para o dono |
| 018 Ludo | `rolar-dado`, `deslocar` casa a casa (sequência ≤ 600 ms), `capturar` |
| 019 Xadrez | `deslocar`, `capturar`, `contar-tempo` (com relógio), `destacar` xeque |
