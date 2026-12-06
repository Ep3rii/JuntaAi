# Implementation Plan: Animações na interface e nos jogos

**Branch**: `008-animacoes` (trabalho direto na `main`, como nas features anteriores) |
**Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/008-animacoes/spec.md`

## Summary

Um **sistema de movimento** único para a central, o lobby e os jogos, que responde à P19 ("precisa
de animações dentro da interface e jogos") e que os jogos das specs 009 a 019 reutilizam:

- **Base**: tokens de duração e curva (CSS + espelho em JS), limites da spec (interface ≤ 300 ms,
  jogo ≤ 600 ms, celebração ≤ 3 s), regra "estado final primeiro" (o DOM já mostra o estado do host;
  a animação só parte de uma posição invertida até ele), animações só em `transform` e `opacity`,
  interrompíveis e sem fila.
- **Biblioteca** `public/js/motion.js` (Web Animations API, nativa da WebView) com os 14 movimentos
  nomeados da spec + 2 contínuos (aguardar, pulsar), uma camada de "fantasmas" para saídas, listas
  com diferença por chave e entrada em sequência, e um evento `juntaai:motion` para os testes.
  A lógica sem DOM (tokens, catálogo de movimentos e momentos, cálculo de sequência, queda, viradas,
  diferença de listas, decisão de reduzir) fica em `public/js/motion-core.js`, testada com
  `node --test`.
- **Reduzir animações**: ajuste do aparelho (`prefers-reduced-motion`) **ou** opção do app
  (`juntaai.reduceMotion`) → `<html data-motion="reduce">` aplicado antes do primeiro quadro por um
  script pequeno no `<head>`; a opção fica na folha **Aparência** (compartilhada com a feature 007;
  se a 008 chegar antes, ela cria a folha só com a seção Movimento).
- **Acerto com a 007 (T002)**: a 007 chegou antes (3.3.0) — a 008 **estende** `public/js/theme-boot.js`
  (bloco de movimento, em vez de criar `prefs-boot.js`; as páginas já o carregam antes do `app.css`) e
  registra a seção `movimento` (ordem 20) com `registerAppearanceSection()` do `public/js/appearance.js`
  existente (vai para `div.appearance-extra`; o botão `#appearance` e a janela são os da 007).
- **Sem replay**: primeira pintura de cada componente nunca anima; o movimento fica suspenso enquanto
  a página está em segundo plano e, depois de (re)conectar, até o primeiro `state` recebido ser
  pintado (`resumeMotion()`, teto de 3 s), por mais que a rede demore.
- **Aplicação**: central (etapas com sentido, pressão, seleção, listas, fases de Entrar), lobby
  (entradas/saídas, contador, avisos, status, ida para o jogo), Bingo (sorteio, carimbo, BINGO!
  pulsando, celebração de até 3 s com confete nas cores do tema, recusa), partidas por turnos e Jogo
  da Velha (marca, linha vencedora em sequência, empate, "Sua vez", resultado, revanche, computador
  pensando, destaque por mesa no painel do host).
- **Migração** (FR-032): radar, mascote, bola, carimbo, confete, marcas e avisos passam a usar os
  tokens; transições de cor/filtro saem (FR-003).
- **Versão**: **3.4.0** — a 3.3.0 está reservada pela 007 (FR-026 dela, `versionCode` 16); a 008 sai
  depois, com `versionCode` = anterior + 1 (17 se a anterior for a 3.3.0) e a chave fixa, instalando
  por cima. Se o dono decidir publicar a 008 antes da 007, a troca de números é registrada no
  `PENDENCIAS.md` no release e as duas specs são acertadas juntas ([research.md › Decisão 16](./research.md)).

**Depende de**: 003 (base de partidas, eventos `moved`/`finished`), 004 (paleta), 005 (etapas,
histórico, garantias de layout), 006 (fases de Entrar, poses do mascote, `haptic()`, metadados).
**Coordena com** 007 (folha Aparência e tokens de cor; nenhuma das duas bloqueia a outra).
**É usada por** 009–019 (movimentos nomeados; FR-031).

## Technical Context

**Language/Version**: JavaScript ES2020 (módulos ES, sem build) + um script clássico pequeno no
`<head>`; HTML/CSS. Node ≥ 20 só para os testes.

**Primary Dependencies**: nenhuma nova. Web Animations API (`Element.animate`, `Animation.finished`,
`document.getAnimations`) da WebView do Android (Chromium atualizável pela loja; app com
`minSdkVersion` 26) e dos navegadores dos jogadores. Capacitor 9.1 continua só para build.

**Storage**: `localStorage`: nova chave `juntaai.reduceMotion` (`"1"` = ligada; ausente = desligada).
Nada vai para a rede.

**Testing**: `node --test` (núcleo do movimento, preferência, lint dos CSS); E2E
`tests/e2e/layout.mjs` com a suíte nova `movimento` (Playwright fora do `npm test`, como na 005/006):
catálogo de momentos, limites de duração, zero animações com movimento reduzido, toque durante
transição, latência < 1 s, sem rolagem horizontal durante animações, sem replay na reconexão, quadros
por segundo com CPU desacelerada; emulador; 2 aparelhos reais (SC-009).

**Target Platform**: app Android (WebView) — host e jogador; navegador do jogador (Chrome/Samsung
Internet/Firefox/Safari móvel recentes); host Node no navegador do computador.

**Project Type**: app móvel híbrido + web com núcleo compartilhado (mesma estrutura das 005/006).

**Performance Goals**: ≥ 55 quadros/s em média e nenhum quadro > 100 ms num Android intermediário
(SC-006); só propriedades de compositor (`transform`, `opacity`); confete com no máximo 36 peças;
no máximo uma animação por elemento.

**Constraints**: interface ≤ 300 ms, jogo ≤ 600 ms, celebração ≤ 3 s (FR-004); retorno de toque
≤ 100 ms; listas completas em ≤ 400 ms; nenhuma animação atrasa o estado do host nem um toque
(FR-005); sem rolagem horizontal em 320 px e paisagem baixa (FR-029); nenhum movimento revela
informação oculta (FR-028); cores só do tema (FR-009).

**Scale/Scope**: 3 etapas da central, lobby (host e jogador), 2 jogos atuais, base de partidas,
14 movimentos nomeados + 2 contínuos, 33 momentos no catálogo; 11 jogos futuros consumidores.

**Computer opponent**: não se aplica — nenhum jogo novo nem IA nova. O "pensando" é só visual; os
níveis do computador da 003 e o teste de taxa de vitória (`tests/velha-ai.test.js`) não mudam e
continuam passando.

## Constitution Check

*GATE: passou antes da pesquisa e de novo depois do desenho.*

| Princípio | Situação |
| --- | --- |
| I. Host local autoritativo | ✅ Nada muda no host, nas regras nem no protocolo; as animações partem da visão já recebida (estado final primeiro) e usam eventos existentes (`moved`, `finished`, `draw`, `winner`). |
| II. Mobile-first, 320 px, toque ≥ 44 px, reconexão | ✅ Saídas numa camada fixa recortada (sem rolagem horizontal), só `transform`/`opacity`, alvos inalterados; reconexão sem replay (suspensão + primeira pintura estática). |
| III. Jogos como plugins | ✅ Biblioteca compartilhada em `public/js/` (como `match-ui.js`); cada jogo só chama movimentos nomeados; contrato do plugin ganha a seção "Movimento" (opcional, retrocompatível). A central não conhece regras de jogo. |
| IV. Sem dependências de runtime | ✅ Web Animations API e CSS nativos; nada novo no `package.json`; nenhuma biblioteca vendorizada. |
| V. Conteúdo neutro e livre | ✅ Confete, dado e brilhos feitos em CSS/JS pelo projeto; poses do mascote da 006 reaproveitadas. |
| VI. Testes automatizados | ✅ `motion-core.js` sem DOM coberto por `node --test`; lint de CSS (só `transform`/`opacity`, durações por token, laços só nos seletores permitidos); E2E de ponta a ponta para o catálogo e o modo reduzido. Nenhuma regra de jogo muda. |
| Identidade (chaves/IDs) | ✅ Chave nova com prefixo `juntaai.`; NSD, `/api/room` e `applicationId` inalterados; assinatura fixa. |

Sem violações; "Complexity Tracking" vazio.

## Project Structure

### Documentation (this feature)

```text
specs/008-animacoes/
├── plan.md                 # este arquivo
├── research.md             # decisões (Fase 0)
├── data-model.md           # tokens, movimentos, preferência, estado efetivo, momentos
├── quickstart.md           # validação automática e manual
├── contracts/
│   ├── motion-api.md       # API da biblioteca para a central e os jogos (009–019)
│   └── motion-ui.md        # tokens CSS, atributos, folha Aparência, catálogo de momentos, ganchos de teste
├── checklists/requirements.md
└── tasks.md                # /speckit-tasks
```

### Source Code (repository root)

```text
public/
├── index.html, host.html, play.html   # <script src="/js/prefs-boot.js"> no <head> (antes do CSS pintar)
├── css/app.css             # tokens --dur-*/--ease-*/--motion-*; :root[data-motion="reduce"] e
│                           #   [data-visible="false"] (mata/pausa animações); camada .motion-layer;
│                           #   pressionar (:active só scale/opacity); keyframes motion-* (radar,
│                           #   mascote, pensando, pulsar); remove transições de cor/filtro; toast,
│                           #   status, folha Aparência (interruptor ≥ 44 px), clip horizontal da central
├── js/
│   ├── prefs-boot.js       # NOVO (script clássico, sem módulos): aplica data-motion antes do 1º quadro
│   ├── motion-core.js      # NOVO, sem DOM: TOKENS, LIMITS, MOTIONS, MOMENTS, resolveMotion(),
│   │                       #   staggerDelays(), dropDuration(), flipSchedule(), slideDuration(),
│   │                       #   listDiff(), stepDirection(), REDUCE_MOTION_KEY
│   ├── motion.js           # NOVO, DOM: motionEnabled(), onMotionChange(), setReduceMotion(),
│   │                       #   suspendMotion(), resumeMotion(), play() e os movimentos nomeados, ghost(), animateList(),
│   │                       #   stagger(), comemorar(), evento juntaai:motion
│   ├── appearance.js       # NOVO (compartilhado com a 007): botão "Aparência" + folha com seções;
│   │                       #   a 008 registra a seção "Movimento" (Reduzir animações)
│   ├── ui.js               # toast() com entrar/sair; setStatus() suspende o movimento ao voltar online
│   │                       #   e destaca a troca; modal() com entrar/sair
│   ├── central.js          # show() com sentido (avançar/voltar) e fantasma; toque finaliza; botão Aparência
│   ├── central-create.js   # grade em sequência ao entrar; selecionar no jogo escolhido
│   ├── central-join.js     # fases com troca suave; salas novas em sequência (só as novas)
│   ├── host.js             # lista de jogadores por chave; contador; showContent() com entrar; Aparência
│   ├── player.js           # lobby por chave; contador; ida/volta do jogo; Aparência
│   ├── host-player.js      # "Jogar também": mesma ida para o jogo
│   ├── picker.js           # folha do seletor com tokens (migração)
│   └── match-ui.js         # início, "Sua vez" (destaque único), resultado, revanche, pensando,
│                           #   destaque por cartão no painel com várias mesas; primeira pintura estática
└── games/
    ├── bingo/client.js     # sorteio (entrar/saltar), histórico, carimbo, pronto (pulsar),
    │                       #   comemorar() da biblioteca (≤ 3 s), anúncio discreto (jogadores e host), recusa; sem replay
    ├── bingo/style.css     # keyframes antigos → tokens; confete nas cores do tema; sem transição de cor
    ├── velha/client.js     # marca com entrar(pop); linha vencedora em sequência; empate; revanche
    └── velha/style.css     # remove keyframes próprios e transição de cor (migração)

tests/
├── motion-core.test.js     # NOVO: tokens = CSS, limites, catálogo, sequência, queda, viradas, listas
├── motion-css.test.js      # NOVO: lint dos CSS (propriedades, durações, laços permitidos)
├── motion-prefs.test.js    # NOVO: resolveMotion (aparelho × app × armazenamento indisponível)
└── e2e/layout.mjs          # suíte nova `movimento` (+ ajuste das asserções da 006 aos nomes motion-*)

specs/001-central-jogos-bingo/contracts/game-plugin.md   # seção "Movimento" (uso da biblioteca)
package.json, package-lock.json, public/core/api.js, android/app/build.gradle   # versão 3.4.0 / código +1
```

Sem mudanças em `public/core/` (regras e hub; a única linha tocada é a constante `VERSION` de
`public/core/api.js`), `server/` e `android/app/src/main/java/` (o `LocalServerPlugin` serve os
arquivos novos como qualquer outro de `public/`).

**Structure Decision**: mesma estrutura das 005/006. A lógica sem DOM fica num módulo próprio
(`motion-core.js`, testável em Node, como `central-nav.js`), a parte com DOM em `motion.js`, ambos em
`public/js/` porque são do cliente (o núcleo `public/core/` é das regras e do host). Os jogos importam
`/js/motion.js` como já importam `/js/match-ui.js`. A tela de amostras da biblioteca (US5) é montada
pelo próprio E2E dentro de uma página servida (nenhum arquivo novo em `public/`, logo nada no APK).

## Fases de implementação (para `/speckit-tasks`)

1. **Fundação**: `motion-core.js` + testes (tokens, limites, catálogo de movimentos e momentos,
   funções de cálculo); tokens em `app.css` com teste de igualdade CSS × JS; `prefs-boot.js` e o
   atributo `data-motion`; regra global de reduzir/pausar; `motion.js` (`play`, cancelamento sem
   fila, fantasmas na camada fixa, evento `juntaai:motion`, suspensão em segundo plano/reconexão);
   lint de CSS (`motion-css.test.js`) começando como "lista de exceções" a zerar na migração.
2. **US3 Reduzir animações (P1)**: `appearance.js` (botão + folha, seção Movimento), interruptor
   com nota do aparelho, persistência, efeito imediato, jogador no navegador e painel do host.
3. **US1 Central (P1)**: etapas com sentido e fantasma, toque que finaliza, pressionar, seleção de
   jogo, grade e salas em sequência, fases de Entrar.
4. **US2 Jogos atuais (P1)**: Bingo (sorteio, histórico, carimbo, pulsar, celebração ≤ 3 s, anúncio,
   recusa, sem replay); `match-ui` (início, Sua vez, resultado, revanche, pensando, cartões no painel)
   e Jogo da Velha (marca, linha, empate).
5. **US4 Lobby, avisos e status (P2)**: listas por chave com FLIP, contador, rajadas, toasts, status,
   ida/volta do jogo (host, jogador, "Jogar também").
6. **US5 Biblioteca (P2)**: deslocar, cair, virar, capturar, rolar dado, revelar, contar tempo
   completos; amostras no E2E; seção "Movimento" no `game-plugin.md`.
7. **Migração e polimento**: zerar as exceções do lint (FR-032); E2E `movimento` completo e garantias
   da 005/006; medição de quadros; README; revisão independente; versão 3.4.0; emulador; atualização
   por cima; 2 aparelhos reais (SC-009) e registro no `PENDENCIAS.md` (fecha o retorno da P19 sobre
   animações).

## Complexity Tracking

Sem violações da constituição.
