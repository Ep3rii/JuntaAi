# Data Model: animações na interface e nos jogos

Só dados do cliente (constantes do módulo de movimento e uma preferência local). Nada novo na rede,
no protocolo, no estado do host ou nas regras dos jogos.

## TokenDeMovimento (constante, `motion-core.js` › `TOKENS`, espelhado no `:root` do CSS)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `name` | string | `press`, `fast`, `base`, `long`, `game`, `gameMax`, `celebrate` (durações); `enter`, `exit`, `move`, `bounce`, `fall`, `linear` (curvas). |
| `css` | string | Nome da variável CSS (`--dur-press`, `--ease-enter`…). |
| `value` | number (ms) \| string (`cubic-bezier(...)`) | Valores em [research.md › Decisão 3](./research.md). Teste: igual ao valor no `:root` de `app.css`. |

## Limite (constante, `LIMITS`)

| Categoria | Teto (ms, inclui atraso) | Vale para |
| --- | --- | --- |
| `press` | 100 | início do retorno de toque |
| `ui` | 300 | etapas, listas (por item), avisos, status, seleção, destaque de interface, recusa |
| `list` | 400 | lista inteira visível e parada |
| `game` | 600 | um movimento de jogo ou uma sequência (viradas, linha vencedora) |
| `celebrate` | 3000 | celebração, encerrável com um toque |
| `loop` | — | laços de espera/atenção; sem teto, mas só nos seletores permitidos e param com o estado (FR-006) |

## MovimentoNomeado (constante, `MOTIONS`)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `id` | string | `entrar`, `sair`, `pressionar`, `selecionar`, `destacar`, `recusar`, `deslocar`, `cair`, `virar`, `capturar`, `rolar-dado`, `revelar`, `contar-tempo`, `comemorar`, `aguardar`, `pulsar`. Único. |
| `category` | `'press' \| 'ui' \| 'game' \| 'celebrate' \| 'loop'` | Define o teto em `LIMITS`. `entrar`/`sair`/`destacar` podem ser usados como `game` dentro de jogos (o chamador informa). |
| `duration` | number \| função | Padrão em ms ou função de cálculo (`slideDuration`, `dropDuration`, `flipSchedule`). Sempre ≤ teto da categoria. |
| `easing` | nome de curva | Um dos tokens de curva. |
| `props` | (`'transform' \| 'opacity'`)[] | Só estas (FR-003). Teste percorre os keyframes. |
| `keyframes` | array \| função(opts) | Quadros com `transform`/`opacity`/`offset`/`easing`. Elemento real (`ghost = false`): o último quadro é a aparência natural (sem deslocamento, escala 1, opacidade 1; exceção `entrar` variante `dim`, que termina na opacidade natural lida do elemento). Fantasma (`ghost = true`, ou a parte "face antiga" de `virar`/`revelar`): o último quadro é invisível (`opacity 0` ou escala 0 no eixo). `contar-tempo` termina em `scaleX(0)`, que é o estado aplicado na barra (ver motion-api). Nunca `fill: 'forwards'`/`'both'`; com atraso, `fill: 'backwards'`. |
| `ghost` | boolean | `true` para quem anima um fantasma do estado antigo (`sair`, `capturar`, face antiga de `virar`/`revelar`). |
| `reduced` | `'final'` | Com movimento reduzido: nada roda; o elemento fica no estado final (já aplicado). Para `contar-tempo`, a barra muda em degraus de 1 s. |

Tabela completa (durações, quadros e variantes) em
[contracts/motion-api.md](./contracts/motion-api.md).

## PreferenciaReduzirAnimacoes (nova, local)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `reduceMotion` | boolean | Chave `juntaai.reduceMotion` (`"1"` = ligada; ausente = desligada; outro valor = desligada). Padrão desligada. Gravada ao mudar o interruptor da folha Aparência; nunca vai para a rede (FR-012). No navegador do jogador vale por endereço da sala (origem), como o tema da 007; a opção ligada na central chega à sala em `#motion=reduce` (`playerUrl`, fragmento que não vai para a rede) e é gravada lá; desligada não viaja. Armazenamento que lança → desligada, sem erro. |

## EstadoDeMovimento (derivado, `resolveMotion`)

Entradas: `osReduce` (`prefers-reduced-motion: reduce`), `appReduce` (preferência), `hidden`
(`document.visibilityState !== 'visible'`), `suspended` (até o fim de uma suspensão).

| Saída | Valor |
| --- | --- |
| `enabled` | `!osReduce && !appReduce && !hidden && !suspended` |
| `reason` | primeira causa verdadeira na ordem `os`, `app`, `hidden`, `suspended`; `null` se habilitado |
| atributo `<html data-motion>` | `reduce` se `osReduce \|\| appReduce`; senão `full` (oculto/suspenso não mudam o atributo) |
| atributo `<html data-visible>` | `false` enquanto oculto (pausa os laços CSS) |

Transições:

```text
full ──(liga opção do app | aparelho passa a reduzir)──▶ reduce   (imediato; animações em curso são canceladas no estado final)
reduce ──(desliga opção e aparelho não reduz)──────────▶ full
full ──(página oculta)──▶ hidden ──(visível, conexão não caiu)──▶ suspended(800 ms) ──▶ full
full ──(conexão volta: setStatus('online') depois de offline/primeira conexão)──▶ suspended(até resumeMotion() após pintar o 1º state; teto 3000 ms) ──▶ full
```

A interface do interruptor mostra `checked = osReduce || appReduce` e `disabled = osReduce`, com a
nota "O aparelho já pede menos movimento." quando `osReduce` (FR-012).

## AnimacaoEmCurso (em memória, `motion.js`)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `el` | Element | No máximo **uma** animação da biblioteca por elemento: `play()` cancela a anterior (no estado final) antes de criar outra (FR-007). |
| `name` | id de `MovimentoNomeado` | Vai no `id` da animação (`motion:<id>`) e no evento `juntaai:motion`. |
| `moment` | id de `MomentoAnimado`? | Opcional; ajuda os testes a ligar animação e momento. |
| `ghost` | Element? | Fantasma na `div.motion-layer`; removido em `finish` ou `cancel`. |
| `state` | `running \| finished \| canceled` | `running → finished` (fim natural) ou `running → canceled` (estado novo, toque que finaliza, mudança para reduzido, página oculta, `unmount`). Ambos terminam no estado final. |

## LinhaDeBase (por componente)

| Campo | Regras |
| --- | --- |
| `last` | Última visão/chaves pintadas (ex.: `shown` do Velha, `lastCurrent` do Bingo, chaves da lista do lobby, sinal de vez do `match-ui`). `null`/`undefined` = primeira pintura → **nada anima** (FR-008). Trocar de mesa/jogo no mesmo componente zera a linha de base. |

## MomentoAnimado (constante, `MOMENTS`)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `id` | string | Ex.: `central-avancar`, `bingo-sorteio`, `turno-sua-vez`. Único. |
| `area` | `'central' \| 'lobby' \| 'bingo' \| 'turnos'` | Agrupamento do E2E. |
| `motion` | id de `MovimentoNomeado` | Deve existir em `MOTIONS` (teste). |
| `maxMs` | number | ≤ teto da categoria do movimento. |
| `trigger` | string | Ação ou evento que dispara (descrição para o E2E). |
| `target` | string | Seletor do elemento animado (ou `.motion-layer > *` para fantasmas). |
| `reducedShows` | string | O que continua visível sem movimento (FR-013). |

Lista completa (33 momentos) em [contracts/motion-ui.md](./contracts/motion-ui.md#catálogo-de-momentos-animados).

## SecaoDeAparencia (nova, `appearance.js`; compartilhada com a 007)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `id` | string | `tema` (007), `movimento` (008). Único; registrar de novo substitui. |
| `order` | number | `tema` = 10, `movimento` = 20. |
| `render` | `() => Node` | Monta o conteúdo da seção a cada abertura da folha. |
