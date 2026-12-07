# Contrato: cliente do tabuleiro do Quatro em Linha

Arquivos: `public/games/quatro/client.js`, `style.css`, `icon.svg`. Segue o contrato de cliente de
[game-plugin](../../001-central-jogos-bingo/contracts/game-plugin.md) e usa a interface comum de
mesas `public/js/match-ui.js` (lista de mesas, vez, placar, fila, revanche, demonstração, "Como
jogar", mascote "comemorando" na vitória). Decisões: [research.md](../research.md), 7 a 12.

## Montagem

```js
import { h } from '/js/ui.js';
import { createMatchUI } from '/js/match-ui.js';
import { columnLabel, moveAnnouncement } from '/core/games/quatro.js';

export function mount(root, api) {
  return createMatchUI(root, api, {
    createBoard,
    texts: { draw: 'Grade cheia! Ninguém fez quatro em linha.', win: 'Quatro em linha.' },
  });
}
```

`createBoard()` devolve `{ el, update(table, opts), destroy() }`; `opts = { mySeat, canMove, play }`
(como no Jogo da Velha).

## Ajuste genérico em `match-ui.js`

`outcomeText(table, mySeat, texts)`: com `texts.win` e `outcome.reason === 'win'`, acrescenta
`' ' + texts.win` ao texto de vitória atual: para o vencedor "Você venceu! Quatro em linha.", para
o perdedor "Você perdeu. Quatro em linha." (o `outcomeText` atual mostra "Você perdeu." a quem
perdeu por linha, não "Ana venceu.") e para espectadores e host "Ana venceu (Laranja). Quatro em
linha.". Sem `texts.win`, nenhum texto muda (casos novos em `tests/match-ui.test.js` para os dois
casos; os casos existentes ficam como estão).

## Estrutura do DOM

```text
div.quatro-board[role=group][aria-label="Grade do Quatro em Linha"]
├── button.quatro-col × 7      [data-col=0..6][aria-label=columnLabel(...)]
│   └── span.quatro-cell × 6   [aria-hidden=true]  (linha 0 no topo)
│       └── span.quatro-piece  .piece-a | .piece-b   (só se ocupada)
└── p.quatro-live.sr-only[aria-live=polite]
```

Classes de estado:

| Classe | Onde | Quando |
| --- | --- | --- |
| `.playable` | board | `opts.canMove` e sem jogada pendente. |
| `.has-win` / `.is-draw` | board | Resultado `win` / `draw`. |
| `.piece-a` / `.piece-b` | peça | Assento 0 (Laranja) / 1 (Amarelo, com anel interno). |
| `.next` | casa | Próxima casa livre de cada coluna, só com `.playable` (sugestão estática). |
| `.pending` | peça | Jogada otimista ainda sem resposta do host. |
| `.placed` | casa | Peça nova com a grade já na tela (recebe a queda); nunca na primeira pintura, troca de mesa ou reconexão. Variável CSS `--drop` = casas caídas (linha + 1). |
| `.last` | casa | Última peça jogada (contorno fino). |
| `.win` | casa | Índice em `board.winCells`. |

## Comportamento

- **Toque**: tocar em qualquer ponto da coluna joga `{col}`. Coluna cheia fica `disabled`; fora da
  vez, todas ficam `disabled` (o `match-ui` já mostra de quem é a vez). Jogada otimista: a peça
  aparece com `.pending` na casa livre mais baixa e é desfeita se `play` rejeitar; enquanto pendente,
  novos toques são ignorados (um toque duplo vale uma jogada).
- **Visão nova**: a otimista só vale na posição em que foi jogada (mesa, jogadores e número de
  peças): sai quando a jogada é confirmada, a mesa mudou, outra partida começou na mesma mesa ou
  `canMove` caiu; encerra qualquer animação em curso no estado final.
- **Anúncios**: a cada visão com `last` diferente do anterior (com a grade já na tela), escreve
  `moveAnnouncement` na região `aria-live`; ao surgir resultado, escreve o texto de resultado.
- **Host**: na lista de mesas (`.match-ui.is-host`), grade miniatura não tocável (sem mínimo de
  44 px); em "Minha jogada" (`.is-embedded`), regras completas de toque.

## Tamanhos (SC-006)

| Situação | Regra |
| --- | --- |
| Colunas | `grid-template-columns: repeat(7, minmax(44px, 1fr))`, sem vão entre colunas; respiro dentro das casas. |
| Em pé, cartão com < 308 px úteis (≈ até 399 px de largura) | Grade com a largura da tela menos as áreas seguras (`margin-inline: calc(50% - 50vw)`), sem rolagem horizontal. |
| Em pé, telas maiores | Largura até 420 px (jogador) e limitada pela altura (~62vh), centrada. |
| Paisagem baixa (≤ 500 px de altura) | Altura da grade = altura útil − respiros; casas podem ter < 44 px de altura; colunas ≥ 44 px de largura; grade à esquerda no cartão, jogadores/vez/ações à direita; com largura ≤ 900 px, mesas/fila/placar descem para baixo do cartão. |
| Peças | Círculo com diâmetro = menor lado da casa − respiro; anel interno da amarela ≈ 45% do diâmetro. |

## Cores (feature 007)

Só tokens do tema, **sem nenhum valor de cor fixo** (nem como reserva). Apelidos locais declarados
em `.quatro-board`, cada um com o papel da 007 e, como reserva, um token que já existe na 3.2.2
([research.md](../research.md), Decisão 9):

```css
.quatro-board {
  --q-piece-a: var(--piece-a, var(--orange));   /* Laranja */
  --q-piece-b: var(--piece-b, var(--sun));      /* Amarelo */
  --q-board:   var(--board, var(--card-2));     /* moldura */
  --q-line:    var(--board-line, var(--line));  /* bordas */
  --q-cell:    var(--board-cell, var(--bg-2));  /* casa vazia e anel vazado da amarela */
  --q-win:     var(--board-win, var(--card));   /* fundo das casas vencedoras */
}
```

Contorno da vitória `--text` (nunca `--highlight`/`--highlight-text`, iguais à peça amarela),
sugestão `.next` em `--muted`, contorno fino da última peça em `--text`. Sem a 007, os apelidos
caem nos tokens atuais (tema escuro de hoje); com a 007, pegam os valores claro/escuro dela sem
mudar `style.css`. Contraste peça × casa e anel × peça ≥ 3:1 nos dois temas (007 › FR-014), porque
o anel usa a cor da casa.

## Movimento (feature 008)

| Momento | Com a 008 | Sem a 008 (fallback local) | Reduzido |
| --- | --- | --- | --- |
| Peça nova (`.placed`) | `cair` ("cair (gravidade)"), ≤ 500 ms proporcional | `translateY` de `calc(-100% * var(--drop))` a 0, `80ms + 60ms × --drop` (≤ 440 ms) | Peça aparece direto na casa |
| Vitória (`.win`) | `destacar` em sequência nas casas vencedoras | um pulso de escala por casa, em sequência (cada ≤ 240 ms, total ≤ 600 ms, sem laço) | Fundo e contorno estáticos + demais peças esmaecidas |
| Empate (`.is-draw`) | `entrar(el, {from: 'dim'})` (mesmo movimento `turno-empate` do Jogo da Velha na 008) | `opacity` 200 ms | Esmaecido direto |

Sem a 008, toda animação fica dentro de `@media (prefers-reduced-motion: no-preference)` e só usa
`transform`/`opacity`; com a 008, vale também a opção "Reduzir animações" dela. Nenhuma animação
bloqueia toques nem atrasa a próxima jogada; nenhuma passa de 600 ms (008 › FR-004).
