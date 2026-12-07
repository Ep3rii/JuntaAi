<p align="center"><img src="public/icons/icon.svg" width="112" alt="Ícone do JuntaAí: celular sorridente de braços abertos, com jogadores em volta"></p>

# JuntaAí

[![CI](https://github.com/Ep3rii/JuntaAi/actions/workflows/ci.yml/badge.svg)](https://github.com/Ep3rii/JuntaAi/actions/workflows/ci.yml)

Jogos em grupo **pelo celular, na rede local, sem internet**. É um **app Android**: na central você
toca em **Criar sala**, escolhe o jogo e confirma — o próprio celular vira o host. Os outros tocam em
**Entrar na sala** no app (a sala aparece sozinha na lista) ou entram pelo navegador, lendo o QR code.

Jogos disponíveis: **Bingo** (75 bolas), **Jogo da Velha** e **Quatro em Linha** (os dois em duplas,
com mesas simultâneas e jogo contra o computador em três níveis).

Identidade visual (marca, paleta, tipografia, telas): [`specs/004-identidade-juntaai/`](specs/004-identidade-juntaai/).

## Como funciona

```text
              Wi‑Fi ou hotspot do host
 ┌──────────────────┐                     ┌────────────────────┐
 │  HOST (app)      │ ◀──── app ───────▶  │ Jogador 1 (app)    │
 │  servidor local  │ ◀──── navegador ─▶  │ Jogador 2 (QR)     │
 │  + painel        │ ◀──── app ───────▶  │ Jogador N          │
 └──────────────────┘                     └────────────────────┘
```

- O host mantém o estado oficial do jogo: confere cada BINGO e cada jogada nos jogos de vez.
- Os jogadores recebem tudo em tempo real e reconectam sozinhos se a tela bloquear.
- Nada sai da rede local; não há contas nem servidores na internet.

## Usar o app (Android 8+)

1. Instale o APK (`app-debug.apk`, veja [Gerar o APK](#gerar-o-apk)) — permita "instalar apps
   desconhecidos" quando o Android pedir. O app é identificado como **`com.juntaai.app`**.
   **Atualizar**: a partir da 3.2.1 (assinada com a chave fixa do projeto), cada APK novo instala **por cima** do anterior (mesma
   assinatura), sem desinstalar e sem perder o nome salvo. Quem tem uma versão até a 3.2.0-teste
   (assinada com uma chave temporária da CI) desinstala **uma última vez** antes de instalar a 3.2.1.
   **A versão 3.0.0 não conversa com versões anteriores**: aparelhos com versões antigas não
   encontram as salas novas (nem o contrário), então todos precisam atualizar. Se você tinha uma
   versão anterior à 2.2.0 (identificador antigo `com.centraldejogos.app`), desinstale-a: as duas
   aparecem lado a lado e o nome salvo na antiga não é transferido. Ao passar para a 3.0.0, o
   nome salvo também é pedido de novo.
2. Abra o app e, no Android 17+, permita **Dispositivos próximos / rede local** — sem isso as salas
   não são encontradas.
3. **Início**: digite seu nome e toque em **Concluir** (depois, o lápis ao lado de "Olá, <nome>"
   troca o nome). O selo **Rede local · sem internet** lembra que tudo acontece na Wi‑Fi. Os dois
   caminhos ficam embaixo, perto do polegar: **Criar sala** e **Entrar na sala** (inativos, com a
   dica "Digite seu nome para começar", enquanto não há nome).
4. **Host** — **Criar sala**: os jogos aparecem primeiro, cada um com sua cor, quantos jogam e uma
   frase curta; **um jogo já vem selecionado** — o último com que você criou uma sala neste aparelho
   (na primeira vez, o primeiro da lista). Então repetir o jogo de ontem é **um toque só** em
   **Criar sala de <jogo>** (botão fixo embaixo). Tocar em outro jogo só para olhar não muda o
   lembrado; ele só muda ao confirmar. Abaixo dos jogos, o **nome da sala** vem sugerido ("Sala de
   <nome>", sem repetir o de outra sala por perto) e pode ser editado. O painel mostra o QR code e o
   endereço. A sala continua aberta mesmo com o app em
   segundo plano (notificação "Sala aberta", com o botão **Fechar sala**). **Fechar sala** no painel
   ou na notificação encerra tudo.
5. **Jogador com o app** — **Entrar na sala**: enquanto procura, a tela mostra um **radar** com o
   mascote (a busca só roda nesta tela e recomeça a cada vez que ela abre). As salas da rede
   aparecem em destaque em **Salas por perto**; toque na sala e você entra com o nome do início. Se
   nenhuma sala aparecer em cerca de 10 segundos, a tela explica as causas mais comuns, oferece
   **Procurar de novo** e **Ler QR code** vira o botão principal: aponte para o QR do host. Para
   digitar o endereço mostrado pelo host (ex.: `192.168.0.10:8080`), abra **Outras formas de
   entrar**.
6. **Jogador sem o app**: leia o QR code do painel com a câmera e jogue pelo navegador.

Os botões principais (Criar sala, Entrar na sala, Criar sala de <jogo>, Ler QR code e os cartões de
sala) dão uma **vibração curta** ao toque. Para isso o app declara a permissão `VIBRATE` (permissão
normal: o Android não pergunta nada); em aparelhos sem vibração, ou no navegador sem suporte, nada
acontece.

O mascote muda de **pose** conforme o momento: **procurando** no radar de Entrar, **esperando** na
sala sem jogadores (host) e enquanto o jogador aguarda o jogo, e **comemorando** na vitória (BINGO!
confirmado, anúncio do vencedor no host e "Você venceu!" na mesa do Jogo da Velha ou do
Quatro em Linha). Com "Remover animações" / "reduzir movimento" ligado no aparelho, as poses aparecem paradas.

**Animações**: as etapas da central entram e saem no sentido do caminho (avançar vem da direita,
voltar vem da esquerda), os botões afundam ao toque e as listas de jogos e de salas entram em
sequência. No lobby, os nomes entram e saem suavemente e o contador destaca a mudança. Nos jogos: a
bola sorteada salta, a casa marcada carimba, o BINGO! confirmado solta confete só para o vencedor (até
3 s; um toque fecha), as marcas do Jogo da Velha surgem na casa, a peça do Quatro em Linha cai
pela coluna e a linha vencedora acende em sequência. As animações são curtas e **nunca seguram um
toque**: o estado novo já vale quando elas começam. Para desligá-las, ligue **Reduzir animações** em **Aparência** (vale só para aquele aparelho
ou navegador e fica guardado): tudo troca na hora e continua visível. Ao contrário do tema, a opção
não acompanha você na sala de **outro aparelho**: ligue-a também em **Aparência** dentro da sala. Se
o Android já estiver com "Remover animações", o JuntaAí respeita em todas as salas e a opção aparece
ligada e bloqueada.

**Aparência (tema claro e escuro)**: o botão **Aparência** fica no topo do Início (ao lado do selo
da rede local), no cabeçalho do painel do host e na tela do jogador. Ele abre uma janela com três
opções: **Automático** (segue o modo claro/escuro do aparelho e muda junto com ele, mesmo com o app
aberto; é o padrão), **Claro** e **Escuro**. A troca é imediata e não recarrega nada: o nome
digitado, a sala e a partida continuam. A escolha vale **só para este aparelho** (fica guardada
nele, também para a próxima abertura) e **não é enviada ao host**: cada jogador da mesma sala pode
usar um tema diferente. Ao entrar pelo app numa sala de **outro aparelho**, o tema escolhido vai
junto no endereço (`?theme=light` ou `?theme=dark`; Automático não acrescenta
nada) e a sala já abre nele; o parâmetro some da barra de endereço logo depois. Quem
entra só pelo navegador (QR pela câmera) começa em Automático. No Android, a **abertura** do app
segue o modo do sistema (creme no claro, marinho no escuro) e as **barras do sistema** (status e
navegação) acompanham o tema do app, inclusive dentro da sala de outro aparelho. No Android 8
(sem modo escuro do sistema), Automático é o claro.

O botão **voltar** do Android leva de Criar sala / Entrar na sala de volta ao início; no início, ele
minimiza o app (a sala do host continua aberta). Voltar do painel do host não reabre a tela Criar
sala. O app funciona em pé e deitado; ao girar, nada do que foi digitado ou escolhido se perde.

Dica: ligue o **hotspot** do celular host e peça para os jogadores se conectarem a ele.

## Bingo

- Cartelas 5×5 B‑I‑N‑G‑O com centro livre, únicas em cada rodada (1 a 4 por jogador).
- Padrões de vitória: linha (horizontal, vertical ou diagonal), quatro cantos, letra X, moldura e cartela cheia.
- Sorteio manual ou automático (3 a 60 s), com narração por voz no painel do host.
- Jogadores marcam os números tocando na cartela (ou ativam a marcação automática).
- O host confere o BINGO automaticamente; empates na mesma bola são aceitos.
- Painel do host com tabuleiro 1–75, ranking de "quem está perto", vencedores e registro da rodada.

## Jogo da Velha

- Tabuleiro 3×3: quem completar primeiro uma linha, coluna ou diagonal vence; tabuleiro cheio sem
  linha é "velha" (empate). A tela **Como jogar** explica as regras para jogadores, espectadores e host.
- **Modos de partida** (o host escolhe antes de cada rodada):
  - **Mesas simultâneas** — o sorteio forma as duplas e todas as mesas jogam ao mesmo tempo. Com
    número ímpar, quem sobrar assiste e tem prioridade no próximo sorteio.
  - **Escolha do host** — o host escolhe os dois jogadores; os outros assistem.
  - **Quem ganha fica** — uma mesa só: o vencedor fica e o próximo da fila entra; no empate os dois
    vão para o fim da fila.
- Quem não está jogando pode **assistir** qualquer mesa e trocar de mesa quando quiser.
- **Revanche** com troca de lado (X ↔ O) quando os dois aceitam; **Desistir** a qualquer momento.
- Se alguém cair, a partida espera **5 minutos** pela volta; depois disso o adversário pode
  **reivindicar a vitória**.
- **Contra o computador**: quem sobrou numa rodada ou está sozinho na sala pode jogar contra o
  computador nos níveis **Fácil**, **Médio** ou **Difícil** (o difícil nunca perde). Essas partidas
  ficam numa coluna separada do placar.
- **Demonstração** (só no painel do host): computador × computador, com o nível de cada lado, para
  mostrar o jogo na tela grande.
- **Placar da sessão** (vitórias, derrotas e empates) mantido enquanto a sala estiver aberta, mesmo
  ao trocar de jogo e voltar.
- O host também pode jogar: **Jogar também** no painel coloca o host na lista de jogadores, e ele
  entra nas mesas como todos.

## Quatro em Linha

- Grade de 7 colunas e 6 linhas: toque numa coluna e a peça cai até a casa livre mais baixa. Vence quem
  formar primeiro quatro peças da sua cor em linha (horizontal, vertical ou diagonal); grade cheia sem
  linha é empate.
- As peças se distinguem pela cor **e pela forma**: a **laranja** é lisa e a **amarela** tem um anel por
  dentro. A laranja sempre começa; na revanche, os jogadores trocam de cor.
- **Contra o computador** em três níveis: **Fácil**, **Médio** e **Difícil** (o difícil planeja várias
  jogadas à frente, mas não é imbatível).
- Modos de partida, assistir, revanche, reconexão, demonstração, placar e **Jogar também** funcionam
  como no Jogo da Velha.

## Problemas comuns

| Sintoma | Solução |
| --- | --- |
| A sala não aparece na lista | Mesma Wi‑Fi? Redes de visitantes bloqueiam a busca: toque em **Ler QR code**, digite o endereço em **Outras formas de entrar** ou use o hotspot do host. |
| Nada carrega no app (Android 17+) | Configurações › Apps › JuntaAí › Permissões › permita **Dispositivos próximos**. |
| Celular não abre o endereço | Confirme a mesma rede. Algumas redes isolam aparelhos: use o hotspot do host. |
| O app está claro (ou escuro) e eu queria o outro | Toque em **Aparência** e escolha **Claro** ou **Escuro**; em **Automático**, o app segue o modo do aparelho. |
| Quero menos movimento na tela | Toque em **Aparência** e ligue **Reduzir animações**. Se ela estiver bloqueada, o próprio aparelho já pede menos movimento (Acessibilidade › Remover animações). |
| Sala caiu com o app em segundo plano | Algumas marcas (ex.: Samsung) encerram apps para economizar bateria: em Configurações › Apps › JuntaAí › Bateria, escolha "Sem restrições". |

## Gerar o APK

Requisitos: Node.js ≥ 24 (exigido pelo Capacitor CLI), JDK 21 e Android SDK (ex.: instalado pelo Android Studio).

```bash
npm install                      # Capacitor (somente ferramentas de build)
npx cap sync android             # copia public/ para o projeto Android
cd android && ./gradlew assembleDebug   # Windows: gradlew.bat assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Crie `android/local.properties` com `sdk.dir=<caminho do Android SDK>` se o Gradle não encontrar o SDK.
Para publicar na Play Store é preciso um build de release assinado (`./gradlew bundleRelease`).

### Assinatura do APK (atualizar sem desinstalar)

O Android só instala um APK por cima do app já instalado se o `applicationId` for o mesmo
(`com.juntaai.app`), o `versionCode` for maior e a **assinatura for a mesma**. Por isso todo APK
distribuído sai assinado com uma única chave fixa, que fica **fora do repositório**:

- **Criar a chave (uma vez, pelo dono do projeto)**: `node scripts/criar-chave-assinatura.mjs`.
  Cria `~/.juntaai/juntaai-app.jks`, grava caminho e senha em `~/.gradle/gradle.properties`
  (`JUNTAAI_KEYSTORE`, `JUNTAAI_KEYSTORE_PASSWORD`, `JUNTAAI_KEY_ALIAS`, `JUNTAAI_KEY_PASSWORD`),
  grava os 3 segredos da CI com o `gh` e escreve a impressão digital **pública** em
  `android/signing-cert.sha256` (esse arquivo vai para o repositório). Ele se recusa a criar uma
  segunda chave se a impressão digital ou o segredo já existirem; `--substituir-chave` é só para
  quando a chave foi perdida de vez (todos terão de desinstalar).
- **Backup**: guarde o `.jks` e a senha num lugar seguro. Perdê-los obriga todos a desinstalar.
- **`gradle.properties` à mão**: o Gradle lê esse arquivo como ISO-8859-1, então letras acentuadas
  no caminho (ex.: `C:/Users/José`) precisam ir como `é` — o script já grava assim.
- **CI**: os segredos `JUNTAAI_KEYSTORE_BASE64` (o `.jks` em base64, numa linha só),
  `JUNTAAI_KEYSTORE_PASSWORD` e `JUNTAAI_KEY_PASSWORD` assinam o APK (o alias `juntaai` não é
  segredo), e um passo confere o certificado contra `android/signing-cert.sha256`: um push na
  `main` sem esse arquivo ou com outra assinatura falha. Para gravar os segredos sem o script:
  `node -e "process.stdout.write(require('fs').readFileSync(process.argv[1]).toString('base64'))" ~/.juntaai/juntaai-app.jks | gh secret set JUNTAAI_KEYSTORE_BASE64`
  e `gh secret set JUNTAAI_KEYSTORE_PASSWORD` / `gh secret set JUNTAAI_KEY_PASSWORD` (a senha está
  em `~/.gradle/gradle.properties`), ou pela página Settings › Secrets and variables › Actions do
  repositório (não use `certutil -encode`, que quebra o base64 em várias linhas).
- **Ordem**: grave os segredos **antes** de fazer commit de `android/signing-cert.sha256`, e não
  publique nenhum APK 3.2.1+ antes de a CI da `main` confirmar o certificado.
- **Sem a chave** (outra máquina, PR de fork): o build usa a chave de depuração local. O APK
  funciona, mas não atualiza um app instalado a partir dos releases.
- **Versão**: a cada release, suba `versionCode` (sempre maior) e a versão em `package.json`,
  `public/core/api.js` e `android/app/build.gradle` (o `npm test` confere que estão iguais).

## Host em um computador (opcional)

O mesmo núcleo roda em Node.js, sem `npm install`:

```bash
npm start            # ou: node server/index.js [--port 8080] [--ip 192.168.0.10] [--key CHAVE]
```

Abra `http://localhost:8080/host` no computador; os jogadores usam o QR code ou o app (endereço
digitado). Permita o Node.js em **redes privadas** se o firewall perguntar. A central também abre em
`http://localhost:8080/central`; ali **Criar sala** não pede nome da sala (o nome da sala só existe
no app) e **Entrar na sala** mostra o QR, o endereço e o botão **Entrar nesta sala**.

## Adicionar um novo jogo

Cada jogo é um plugin com duas partes:

1. `public/core/games/<id>.js` — regras e estado (autoritativo; roda no app e no Node);
2. `public/games/<id>/client.js` (+ `style.css`) — telas do host e do jogador.

Jogos de vez (dois jogadores, um de cada vez) podem usar a base comum `public/core/match/`: basta
escrever as regras ([contrato](specs/003-jogos-classicos/contracts/turn-rules.md)) e ganhar mesas,
modos de partida, espectadores, placar e computador, como o Jogo da Velha e o Quatro em Linha.

Registre-o em `public/core/games/index.js` — ele aparece sozinho na central. Contratos:
[plugin de jogo](specs/001-central-jogos-bingo/contracts/game-plugin.md),
[protocolo de rede](specs/001-central-jogos-bingo/contracts/protocol.md) e
[ponte nativa Android](specs/002-app-android/contracts/native-bridge.md).

Para animar um jogo, use a biblioteca `public/js/motion.js` (entrar, deslocar, cair, virar, capturar,
rolar dado, revelar, contar tempo, comemorar…), que já respeita "Reduzir animações" e os temas; não
crie animações próprias. Contrato: [biblioteca de movimento](specs/008-animacoes/contracts/motion-api.md).

O projeto usa [Spec Kit](https://github.com/github/spec-kit): para um novo jogo, rode
`/speckit-specify` no Claude Code e siga `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`.
A constituição está em [`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## Desenvolvimento

```bash
npm test     # núcleo, API e servidor (node --test)

# E2E de layout (fora do npm test): central, host, jogador e jogos em 9 tamanhos de tela,
# incluindo celular deitado, e a suíte `polimento` (radar, QR principal, jogo lembrado, poses
# do mascote); capturas em tests/e2e/out/ (ignorada pelo git). As suítes rodam nos dois temas
# (juntaai.theme = dark e light; --temas escolhe) e a suíte `tema` confere o tema claro/escuro
# (1º quadro, troca ao vivo, contraste, mesmas caixas nos dois temas, QR, barras do Android); a suíte
# `movimento` confere as animações (catálogo, durações, sem repetir ao reconectar, reduzidas e quadros
# por segundo com a CPU 4× mais lenta)
npm i --no-save playwright-core        # uma vez; não grava no package.json
npx playwright-core install chromium   # se faltar o navegador
node tests/e2e/layout.mjs              # [--only central,app,host,tema,movimento] [--vp 360x740,740x360] [--temas light]
```

A CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) roda os testes e gera o APK de debug
(artefato `juntaai-debug-apk`) a cada push na `main`. Se o caminho do projeto tiver
caracteres não-ASCII (ex.: `C:\Users\Usuário`), o Android Gradle Plugin exige
`android.overridePathCheck=true` em `%USERPROFILE%\.gradle\gradle.properties` (fora do repositório).

```text
public/            conteúdo do app (Capacitor webDir)
  index.html       central (tela inicial)
  host.html        painel do host
  play.html        tela do jogador (servida pelo host a apps e navegadores)
  core/            núcleo compartilhado: api, sala, jogos (ES modules)
  core/match/      base dos jogos de vez: mesas, modos, placar, computador
  js/              telas, transporte, ponte nativa (native-host.js)
  games/<id>/      clientes dos jogos
android/           projeto Android + LocalServerPlugin.java (HTTP/SSE/NSD)
server/            host Node.js (adaptador do núcleo)
tests/             testes automatizados
specs/             especificações (Spec Kit): 001 central + Bingo, 002 app Android,
                   003 jogos clássicos (Jogo da Velha), 004 identidade visual,
                   005 navegação em etapas e layout, 006 polimento da central,
                   007 tema claro e escuro, 008 animações, 009 Quatro em Linha
```

## Pendências e bugs

A lista viva de pendências e bugs conhecidos está em [PENDENCIAS.md](PENDENCIAS.md) e é
atualizada a cada commit (garantido pelo hook em `.githooks/`, ativado por `npm install`).

## Licença

**Software proprietário — todos os direitos reservados** (ver [LICENSE](LICENSE)). O código está
publicado apenas para consulta; copiar, modificar ou distribuir exige autorização por escrito.

Componentes de terceiros mantêm suas licenças: `qrcode-generator` © Kazuhiko Arase (MIT),
[Capacitor](https://capacitorjs.com) (MIT). "QR Code" é marca registrada da DENSO WAVE.
O projeto nasceu de um bingo web de [@Ep3rii](https://github.com/Ep3rii) e
[@Dinizddc](https://github.com/Dinizddc).
