# Contrato: Plugin de jogo

Um jogo é composto de dois módulos com o mesmo `id`:

- **Regras**: `public/core/games/<id>.js` (ES module, roda no app e no Node), registrado em `public/core/games/index.js`.
- **Cliente**: `public/games/<id>/client.js` (ES module) + opcional `public/games/<id>/style.css`.
- **Arte (opcional, feature 004)**: `public/games/<id>/icon.svg`, quadrada, usada nos cartões da
  central, do painel do host e das salas na rede. Sem ela, a central mostra `meta.icon` (emoji).

## Regras (núcleo)

```js
import { GameError } from '../errors.js';

export const meta = {
  id: 'bingo', name: 'Bingo', icon: '🎱',
  description: 'Texto curto para o catálogo',
  minPlayers: 1, maxPlayers: 200,
  // Opcionais (feature 006), repassados por catalog():
  playersLabel: 'Para quantos quiserem', // faixa de jogadores escrita pelo jogo
  shortDescription: 'Uma frase curta.',  // até 90 caracteres, termina em ponto
  color: 'sun',                          // 'sun' | 'orange' | 'cream' | 'mint'
  options: [ /* OptionSpec — ver protocol.md */ ],
};

/** @returns {GameInstance} */
export function create(ctx, options) { /* ... */ }
```

Campos opcionais de `meta` usados nos cartões da central (feature 006,
`specs/006-polimento-central/data-model.md` › JogoDoCatalogo):

- `playersLabel`: texto da faixa de jogadores (ex.: "Em duplas por mesa ou contra o computador").
  Sem ele, a central monta o texto a partir de `minPlayers`/`maxPlayers`.
- `shortDescription`: uma frase completa, até 90 caracteres, terminando em ponto, sem "…" (cabe em
  2 linhas a 320 px). Sem ela, a central usa `description`, que continua completa e acessível.
- `color`: cor de destaque do cartão, uma de `sun`, `orange`, `cream`, `mint`. Valores fora da lista
  são ignorados e a central usa o ciclo pela posição; jogos vizinhos não devem repetir a cor.

Use apenas APIs disponíveis no navegador e no Node (sem `require`, `fs`, `Buffer`…).

`options` chega já normalizado pela central: chaves desconhecidas são removidas e valores ausentes
recebem `default`. O plugin ainda deve validar faixas.

### `ctx` (fornecido pela central)

| Membro | Descrição |
|--------|-----------|
| `ctx.players()` | Lista atual `[{id,name,connected}]` (id público). |
| `ctx.update()` | Agenda o envio de um novo `state` para todos. Chamar após qualquer mutação. |
| `ctx.emit(event, to?)` | Evento transitório. `to`: omitido = todos; `'host'`; ou id público de jogador. |
| `ctx.toast(message, level, to)` | Aviso para um destinatário (mesma regra de `to`). |
| `ctx.random()` | Número em [0,1). Injetável em testes. |
| `ctx.setTimeout(fn, ms)` / `ctx.clearTimeout(h)` | Timers que a central cancela automaticamente ao encerrar o jogo. |
| `ctx.now()` | *(opcional, feature 003)* Relógio em ms. Padrão `Date.now`; injetável no construtor do Hub (`new Hub({ now })`) para testes com relógio simulado. |
| `ctx.session` | *(opcional, feature 003)* Objeto livre, um por `gameId`, mantido pela sala enquanto ela existir e **preservado entre `endGame` e `startGame`** (ex.: placar da sessão). Outra sala começa com um objeto vazio. Guarde só dados serializáveis. |

Os membros marcados como opcionais foram acrescentados depois: jogos antigos (como o Bingo) não
precisam usá-los.

### `GameInstance`

| Método | Obrigatório | Descrição |
|--------|-------------|-----------|
| `onPlayerJoin(player)` | sim | Jogador entrou (inclusive no meio da partida). |
| `onPlayerLeave(player)` | sim | Jogador saiu ou foi removido (definitivo). |
| `onAction(actor, type, payload)` | sim | `actor` = `{role:'host'}` ou `{role:'player', id, name}`. Lança `GameError(msg)` para recusar (vira `400`). Pode retornar um resultado serializável. |
| `view(viewer)` | sim | Estado serializável para `viewer` (`{role:'host'}` ou `{role:'player', id}`). Nunca vaze dados privados de outros jogadores. |
| `dispose()` | não | Libera recursos ao encerrar. |
| `onPlayerStatus(player)` | não | *(feature 003)* A conexão do jogador mudou (`player.connected`). Ver garantias abaixo. |
| `holdsPlayer(id)` | não | *(feature 003)* Devolve `true` para que a central **não** remova o jogador (id público) por inatividade. |

#### Ganchos opcionais (feature 003) — retrocompatíveis

Todos são opcionais: se o jogo não os define, a central se comporta exatamente como antes.

- **`onPlayerStatus(player)`** — `player` = `{id, name, connected}`. A central chama:
  - **só em transição real** de `connected`: guarda o último valor avisado por jogador, então um
    segundo fluxo do mesmo aparelho ou uma nova varredura não geram aviso repetido;
  - **no máximo uma vez por transição**, mesmo quando a queda passa por `sweepStale` (conexão sem
    sinal) e pelo fechamento dos fluxos — um único ponto no hub trata `attachPlayer`, o fim dos
    fluxos e `sweepStale`;
  - **nunca** para um jogador já removido (depois de `onPlayerLeave`: kick, "Sair" ou remoção por
    inatividade).
  
  O valor inicial de `connected` chega em `onPlayerJoin`; quem já estava na sala quando o jogo
  começou aparece em `ctx.players()`. Erros lançados pelo gancho são registrados e ignorados.
- **`holdsPlayer(id) → bool`** — consultado por `sweepStale` antes de remover da sala um jogador
  desconectado há mais de `REMOVE_AFTER` (`public/core/api.js`). Enquanto devolver `true`, o jogador
  fica na sala (desconectado) e o jogo continua responsável por ele (ex.: prazo de reconexão de uma
  partida em andamento). Ao devolver `false`, a remoção normal volta a valer na próxima varredura.
  Só `true` estrito retém; erro lançado conta como `false`.

## Cliente

```js
// public/games/<id>/client.js
export function mount(root, api) {
  // root: HTMLElement vazio dedicado ao jogo
  return {
    update(view) {},      // chamado a cada `state` com game.view
    onEvent(event) {},    // eventos de ctx.emit
    unmount() {},         // limpar timers/listeners
  };
}
```

`api`:

| Membro | Descrição |
|--------|-----------|
| `api.role` | `'host'` ou `'player'` |
| `api.me` | `{id, name}` do jogador (ou `null` no host) |
| `api.send(type, payload)` | `Promise` com `result`; rejeita com `Error(message)` em erro. |
| `api.toast(message, level)` | Mostra aviso local. |
| `api.lobby()` | Último `Lobby` recebido. |
| `api.vibrate(pattern)` | Vibra se suportado. |
| `api.speak(text)` | Fala o texto se a voz estiver ativada (host). |

A central carrega `style.css` do jogo ao montar e o remove ao desmontar.

O cliente pode usar `h`, `fill`, `modal`… de `/js/ui.js` e os ícones da marca de `/js/icons.js`
(`icon(nome)`); as cores vêm só dos tokens CSS do tema (ver "Cores e tema" abaixo).

### Cores e tema (feature 007)

Contrato completo, com todos os valores e pares de contraste:
[`specs/007-tema-claro-escuro/contracts/theme-tokens.md`](../../007-tema-claro-escuro/contracts/theme-tokens.md).
O app tem tema claro e escuro (`<html data-theme="light|dark">`); os tokens ficam em
`public/css/app.css`, entre `/* tema:início */` e `/* tema:fim */`, com os mesmos nomes nos dois
temas. Um jogo nunca escolhe o tema: só usa os tokens e fica certo nos dois.

Grupos de tokens:

| Grupo | Tokens | Papel |
| --- | --- | --- |
| Constantes de marca | `--navy`, `--orange`, `--sun`, `--cream` | Iguais nos dois temas. Laranja e amarelo-sol **só como preenchimento**. |
| Superfícies e texto | `--bg`, `--bg-2`, `--card`, `--card-2`, `--line`, `--line-strong`, `--text`, `--muted`, `--topbar-bg`, `--overlay`, `--shadow`, `--focus` | Fundos, cartões, divisórias, texto principal e secundário, foco. |
| Ações e estados | `--accent`/`--accent-ink`/`--accent-text`, `--highlight`/`--highlight-ink`/`--highlight-text`/`--highlight-soft`, `--ok`/`--ok-text`/`--ok-bg`, `--danger`/`--danger-text`/`--danger-bg`, `--disabled-bg`/`--disabled-ink`, `--halo-fill`/`--halo-ring` | Botão principal, destaque (sua vez, vencedor, marcado), sucesso, perigo, inativo, halo do mascote. |
| Cores de bloco | `--tint-sun`, `--tint-orange`, `--tint-cream`, `--tint-mint` (e `-soft`), `--tint-edge` | Cor do cartão do jogo (`meta.color`); borda `--tint-edge` no claro. |
| Tabuleiros, peças e lados | `--board`, `--board-cell`, `--board-cell-alt`, `--board-line`, `--board-win`, `--piece-a`, `--piece-b`, `--piece-light`/`-edge`, `--piece-dark`/`-edge`, `--side-1` … `--side-4`, `--side-edge` | Tabuleiro, casas, linha vencedora e peças. |
| Bingo, cartela e celebração | `--ball-b` … `--ball-o`, `--ball-face`, `--ball-ink`, `--ball-edge`, `--ball-shine`, `--paper`, `--paper-cell`, `--paper-line`, `--paper-ink`, `--mark-bg`/`--mark-ink`/`--mark-edge`, `--confetti-1` … `--confetti-5`, `--avatar-1` … `--avatar-6`, `--avatar-ink` | Bolas, cartela (e cartão de convite), número marcado, confete, avatares. |
| Invariantes | `--qr-bg`, `--qr-ink`, `--scanner-bg` | QR sempre escuro sobre claro; fundo do leitor de câmera. |

Regras:

1. Telas e jogos usam **só** `var(--token)`, sem fallback literal (`var(--sun, #ffc24a)` →
   `var(--sun)`). Fora do trecho de tema não há cor literal (hex, `rgb()`, `hsl()`, `white`/`black`);
   `tests/theme-tokens.test.js` confere isso no `app.css`, no `style.css` e no `client.js` de cada
   jogo, em `public/js/*.js`, nas páginas `public/*.html` e nas regras `public/core/games/*.js`.
2. Laranja e amarelo-sol como texto, ícone ou peça sobre fundo do tema: `--accent-text`,
   `--highlight-text`, `--piece-a`, `--piece-b`. Como fundo: `--accent`/`--highlight` com o `-ink`
   correspondente.
3. Estado importante (selecionado, sua vez, marcado, última bola, vencedor, desconectado) tem pelo
   menos uma pista além da cor: ícone, sinal, texto, borda ou forma.
4. Um jogo que precise de uma cor sem token **propõe o token no contrato** `theme-tokens.md` (valor
   nos dois temas e par de contraste) em vez de criá-la no próprio CSS.
5. Jogo que desenha em `canvas` lê os tokens com
   `getComputedStyle(document.documentElement).getPropertyValue('--token')` e redesenha no evento
   `window` › `juntaai:themechange` (`detail = { theme, preference }`).
6. Nenhum `transition` de cor global; animações seguem a feature 008 e usam estes tokens.

Peças e lados têm **nome fixo**: o nome não muda com o tema ("brancas" continuam claras
(`--piece-light`), "pretas" continuam escuras (`--piece-dark`), "amarelo" continua amarelo
(`--side-2`)…). Jogos de 2 lados por símbolo usam `--piece-a` (1º, X) e `--piece-b` (2º, O); lados
coloridos usam `--side-1` … `--side-4` (laranja, amarelo, verde, azul) com borda `--side-edge`. Cada
peça se distingue da casa por preenchimento **ou** borda (≥ 3:1) e, nos jogos por símbolo, também
pela forma.

Exceções (cor literal permitida): o próprio trecho de tema do `app.css`; `public/js/theme-boot.js` e
`public/js/theme.js` (fundo inicial e `theme-color`, iguais a `--bg`); o QR (`qrSvg` em
`public/core/api.js` e `public/core/vendor/qrcode.mjs`); artes SVG (`public/icons/*.svg`,
`public/games/*/icon.svg`); o `<meta name="theme-color">` das páginas; `public/manifest.webmanifest`;
os recursos nativos em `android/app/src/main/res/**`. A arte `icon.svg` de um jogo novo pode ter
cores próprias, mas o `style.css` e o `client.js` não.

O E2E (`node tests/e2e/layout.mjs --only tema`) mede o contraste na tela nos dois temas; acrescente lá
as telas do jogo novo.

### Movimento (feature 008)

**Opcional e retrocompatível**: um jogo sem animações continua válido. Quem anima usa só a biblioteca
da marca, nunca animações próprias. Contratos completos:
[`specs/008-animacoes/contracts/motion-api.md`](../../008-animacoes/contracts/motion-api.md) (API,
tabela de movimentos nomeados) e
[`specs/008-animacoes/contracts/motion-ui.md`](../../008-animacoes/contracts/motion-ui.md) (tokens,
regras de CSS, catálogo de momentos).

```js
import { entrar, sair, selecionar, destacar, recusar, deslocar, cair, virar, capturar,
  rolarDado, revelar, contarTempo, comemorar, animateList, cancelMotion } from '/js/motion.js';

update(view) {
  const prev = last;                  // última visão pintada por este componente (closure do mount)
  paint(view);                        // 1) estado final no DOM (texto, classes, disabled, aria-*)
  if (prev && sameTable(prev, view)) {
    const cell = board.querySelector(`[data-i="${view.lastMove}"]`);
    if (cell) entrar(cell, { from: 'pop' }); // 2) só o que mudou, sem esperar o fim
  }
  last = view;
},
unmount() { cancelMotion(root); },    // nada fica rodando depois de desmontar
```

`motion.js` também pode ser importado no Node (testes do jogo): lá o movimento fica desligado e
toda chamada resolve na hora. Com o movimento desligado (ajuste do aparelho, "Reduzir animações" na
folha Aparência, página oculta) a biblioteca não cria nada e o estado final já está visível; o jogo
não precisa testar isso por conta própria.

Regras para quem usa:

1. **Estado final primeiro**: aplique no DOM o estado da visão recebida e só depois chame o
   movimento. Nunca espere uma animação (`finished`) para aplicar estado, enviar jogada ou habilitar
   um botão.
2. **Diferença de visão**: anime só o que mudou em relação à última visão pintada pelo próprio
   componente; a primeira pintura, a troca de mesa e a troca de jogo não animam. Um movimento novo no
   mesmo elemento cancela o anterior (estado final); nada é enfileirado.
3. **Só movimentos nomeados** da tabela de `motion-api.md` (`entrar`, `sair`, `selecionar`,
   `destacar`, `recusar`, `deslocar`, `cair`, `virar`, `capturar`, `rolar-dado`, `revelar`,
   `contar-tempo`, `comemorar`; `pressionar`, `aguardar` e `pulsar` são só CSS). Durações vêm da
   biblioteca e respeitam os tetos (`LIMITS`: interface 300 ms, listas 400, jogo 600, celebração 3000).
4. **Informação oculta**: só anime o que a visão daquele assento já mostra. `revelar` só quando a
   visão passa a ter o conteúdo; para os outros, anime só o que é público (peça de costas,
   quantidade). Nunca ponha no DOM, nem num fantasma, algo que a visão daquele assento não tem.
5. **Cores por token**: nenhuma cor em keyframes nem em estilo inline; brilhos, anéis e confete usam
   `--motion-glow`, `--motion-ring` e `--confetti-1..4` (ver "Cores e tema" acima).
6. **Nunca animar tamanho**: só `transform` e `opacity`; nada de largura, altura, margem,
   `top`/`left` ou fonte. Casas pequenas (tabuleiros 8×8, Sudoku, Batalha Naval) mantêm tamanho e
   área de toque durante o movimento.

No `style.css` do jogo valem as regras de CSS de `motion-ui.md`, conferidas por
`tests/motion-css.test.js`: `transition`/`animation`/`@keyframes` só sobre `transform` e `opacity`;
durações e atrasos por token (`var(--dur-*)` ou `calc()` de um token), curvas `var(--ease-*)`;
keyframes com prefixo `motion-`; `infinite` só nos laços permitidos, dentro de
`@media (prefers-reduced-motion: no-preference)` e `:root[data-motion="full"]`. Sobreposições de tela inteira (celebração) vão para
`document.body` (a `comemorar()` já faz isso; em paisagem baixa use `area: 'compact'`).

**Movimento novo (FR-031)**: um jogo só cria movimento novo se nenhum nomeado servir. Nesse caso, na
mesma mudança e antes de usá-lo:

1. Acrescente o id em `MOTIONS` de `public/js/motion-core.js` com `category` (chave de `LIMITS`),
   `duration` (ms ou função das opções), `easing` (nome de curva de `TOKENS.ease`),
   `props: ['transform', 'opacity']` (ou só um deles), `keyframes(o)` (só `transform`, `opacity`,
   `offset` e `easing`; último quadro natural, ou invisível se for fantasma), `variants` (todas as
   opções que o contrato aceita), `ghost` e `reduced: 'final'`.
2. Atualize `tests/motion-core.test.js` (lista `IDS` e, se tiver fantasma, `GHOSTS`); os testes já
   percorrem as variantes e conferem teto, curva, propriedades e último quadro.
3. Se precisar de função própria em `public/js/motion.js`, monte-a sobre `play(el, id, opts)`; senão
   chame `play()` direto.
4. Acrescente a linha na tabela "Movimentos nomeados" de `motion-api.md` e as amostras na suíte
   `movimento` do E2E (`node tests/e2e/layout.mjs --only movimento`), com movimento ligado e reduzido.
5. Momento novo no catálogo (`MOMENTS`) também entra na tabela de `motion-ui.md` › "Catálogo de
   momentos animados", que `tests/motion-core.test.js` compara com o código.

Uso esperado pelos próximos jogos (mesma tabela de `motion-api.md`):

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

### Layout em paisagem e no "Jogar também" (feature 005)

Contrato completo: [`specs/005-navegacao-etapas/contracts/layout.md`](../../005-navegacao-etapas/contracts/layout.md).
Um jogo novo deve:

- ter no `style.css` um bloco `@media (orientation: landscape) and (max-height: 500px)` (paisagem
  baixa, ex.: celular deitado) em que a ação principal e o tabuleiro/cartela aparecem **juntos e
  inteiros**, sem rolar, com alvos de toque ≥ 44 px;
- não depender de `:has()` para o layout essencial (WebViews antigas o ignoram): use classes postas
  pelo `client.js` (ex.: `has-board` do `match-ui.js`);
- calcular alturas com os tokens `--topbar-h` (barra do jogador) e `--bottombar-h` (barra fixa de
  baixo), nunca com valores fixos como `69px`; no painel do host em jogo, a altura de cima é
  `var(--ingame-chrome-h, 90px)`;
- funcionar dentro da área rolável do host (`.host-pane` e, no "Jogar também", `.host-play-pane`):
  barras aderentes usam `top: 0` relativo à área, e sobreposições de tela inteira (celebração,
  confete) vão para `document.body`, fora da área isolada.

O E2E de layout (`node tests/e2e/layout.mjs`) confere essas garantias para o Bingo e o Jogo da
Velha; acrescente lá as checagens do jogo novo.

### Seletores (`/js/picker.js`)

Não use o `<select>` puro na interface do jogo: no Android ele abre um diálogo branco do sistema,
fora da identidade visual. Use o seletor da marca, que abre uma folha inferior no celular e um cartão
central a partir de 720 px, com as cores e fontes do app:

```js
import { enhanceSelect, pickerField, getPicker } from '/js/picker.js';

// Campo pronto: rótulo + seletor + dica com a `description` da opção escolhida (P13).
const sel = h('select', { name: 'pattern' }, patterns.map((p) => h('option', { value: p.value }, p.label)));
form.append(pickerField('Padrão de vitória', sel, patterns)); // patterns: [{ value, label, description? }]
// Ou sem montar o select: pickerField('Cartelas', { name: 'cards', value: 1, choices })

// Select que você já posiciona: coloque `p.el` no lugar do select.
const p = enhanceSelect(autoSel, { label: 'Sorteio automático' }); // { el, trigger, select, sync, open, close, destroy }
```

- O `<select>` real continua no DOM, oculto, e é a fonte da verdade: `select.value`, o envio do
  formulário e os ouvintes de `change` continuam funcionando. Escolher um item define `select.value` e
  dispara `input` e `change` (com bubbling).
- O seletor reflete sozinho as mudanças feitas por código em `select.value`, `selectedIndex`,
  `disabled` e nas opções (incluir, remover, renomear). Se mudar `option.selected` diretamente, chame
  `getPicker(select).sync()`.
- Use rótulos curtos nas opções; a explicação vai em `description` (ou `data-description` na
  `<option>`) e aparece na lista e abaixo do campo. Rótulos longos terminam em reticências a 320 px.
- Esc, o toque fora da lista e o botão voltar do Android fecham só a lista, sem fechar o modal de baixo.
  O foco volta ao botão. Setas, Home/End, Enter/Espaço e a busca pela primeira letra funcionam no teclado.

### Confirmações (`confirmDialog` em `/js/ui.js`)

Pelo mesmo motivo, não use `confirm()`, `alert()` nem `prompt()`: no Android eles abrem o diálogo
branco do sistema. Para pedir confirmação, use o diálogo da marca:

```js
import { confirmDialog } from '/js/ui.js';

if (!(await confirmDialog('Encerrar o jogo?', 'Todos voltam ao lobby.', { confirmLabel: 'Encerrar jogo', danger: true }))) return;
```

- Resolve `true` só no botão de confirmar. "Cancelar", o X, o toque fora, Esc e o botão voltar do
  Android resolvem `false`. O foco começa em "Cancelar".
- A promessa tem `dismiss()` para fechar por código, o que equivale a cancelar.
- Para avisos, use `toast()`.
