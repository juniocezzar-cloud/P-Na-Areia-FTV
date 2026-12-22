# Pé Na Areia FTV

Jogo de **futevôlei 3D** que roda direto no navegador do celular (iPhone e Android) e do computador, aberto por um link, sem instalar nada. Também pode ser "instalado" na tela inicial (PWA) para abrir em tela cheia.

> **Etapa atual:** protótipo jogável, com visual simples (formas básicas) e foco na jogabilidade. O código já está organizado para receber modelos realistas (glTF + animações do Mixamo) e o multiplayer online.

**Link do jogo:** https://juniocezzar-cloud.github.io/P-Na-Areia-FTV/ (funciona depois de ativar o GitHub Pages, veja [Publicação](#publicação)).

## Como jogar

### Menu

O menu abre por cima de uma partida CPU × CPU rodando na arena. Cartões:

- **Partida rápida:** sua dupla contra a CPU, com as opções escolhidas.
- **Treino** e **Copa:** em breve.
- **⚙️ Opções** (salvas no aparelho):
  - pontos por set (12 ou 18) e sets por partida (1 ou melhor de 3);
  - dificuldade dos adversários;
  - uniforme de cada dupla (9 cores);
  - quem você controla: troca automática, lado esquerdo ou lado direito;
  - câmera do começo da partida (panorâmica ou de costas);
  - ajuda de posicionamento (alvo de onde a bola vai cair);
  - no celular: analógico flutuante ou fixo, botões (por fase, com barra de força, ou simples) e o tamanho dos botões;
  - efeitos sonoros e música do menu (ligados ou desligados);
  - horário (pôr do sol ou dia) e gráficos (automático, leve, médio, alto). Esses dois recarregam o jogo.

### Sons

Todos os sons são gerados na hora pelo navegador (Web Audio), sem arquivos de áudio: batida na bola diferente para pé, coxa, peito, ombro e cabeça; bola na areia e na rede; apito do árbitro (liberando o saque, no ponto, no fim do set e da partida); torcida com murmúrio, comemoração e "uuuh" nos ataques fortes; vinheta de vitória ou derrota. Ficam em `src/audio/Sound.ts`.

**Música do menu:** uma playlist de pagode instrumental composta pelo próprio jogo (`src/audio/Pagode.ts`): cavaquinho no telecoteco, pandeiro, surdo, tantã, tamborim, baixo e uma melodia de assobio. São 4 faixas com tom e andamento diferentes, cerca de 2 minutos cada, e o nome da faixa aparece no menu.

Para usar músicas gravadas no lugar, coloque os arquivos em `public/assets/music/` e crie `public/assets/music/playlist.json`, por exemplo `[{"titulo": "Minha música", "arquivo": "minha-musica.mp3"}]`. Use só músicas que você tem direito de usar (suas, licenciadas ou livres): músicas comerciais num site público dão problema de direitos autorais.

No iPhone, o som só começa depois do primeiro toque na tela, e não toca com a chave do silencioso ligada.

### Partida

Partida 2x2: você controla a sua dupla contra a dupla da CPU. Na troca automática, o controle passa para o jogador da sua dupla mais perto de onde a bola vai cair, e o botão **TROCAR** troca na hora. Escolhendo um lado fixo, você fica sempre com o mesmo jogador e o parceiro (CPU) cuida do outro lado.

| Ação | Celular | Computador |
|---|---|---|
| Mover | Joystick (polegar esquerdo, em qualquer ponto da metade esquerda) | WASD ou setas |
| Pular | PULAR | Espaço |
| Recepção / levantada (segure e solte no verde) | OMBRO · CABEÇA · CHAPA · PEITO | 1 · 2 · 3 · 4 (segure) |
| Ataque (segure e solte no verde) | OMBRO · CABEÇA · SHARK | 1 · 2 · 3 (segure) |
| Saque | SACAR | J ou 1 |
| Toque / ataque automático (sem barra) | TOQUE / ATAQUE (em **Opções → Botões → Simples**) | J / K |
| Pingo (bola curta e colocada) | PINGO (no ataque) | L |
| Trocar jogador | TROCAR | Q ou Tab |
| Trocar câmera (panorâmica ↔ de costas) | botão 🎥 no topo | C |
| Pausar | botão ❚❚ no topo | P ou Esc |

- **Não existe toque com as mãos.** Os toques são de **chapa** (pé), **coxa**, **peito**, **ombro** ou **cabeça**. No toque de peito o jogador abre bem os braços, longe da bola; no de ombro ele fica de lado, com o ombro esquerdo na bola e o braço baixo.
- **Alvo no chão:** um anel mostra onde a bola vai cair (laranja = sua quadra, azul = adversário). O anel de dentro fecha quando a bola está chegando.
- **Botões por fase (padrão):** os botões da direita mudam com a jogada.
  - **ESCOLHA O TOQUE** (recepção, defesa e levantada): **OMBRO**, **CABEÇA**, **CHAPA** e **PEITO**. No 1º toque da dupla é a recepção (bola alta para o meio da sua quadra); no 2º, a levantada para o parceiro perto da rede. Cada botão espera a bola chegar na altura da parte escolhida (a chapa espera a bola descer até o pé, o peito até o peito, o ombro até o ombro). Se a bola não der para aquela parte (ex.: cabeça com a bola baixa), o jogo usa a parte certa pela altura.
  - **ATAQUE** (depois de dois toques da sua dupla): **OMBRO**, **CABEÇA** e **SHARK** (e o **PINGO**).
    - **OMBRO:** com a levantada perto da rede, pula sozinho na hora certa e bate com o ombro por cima da rede (ombrada).
    - **CABEÇA:** cabeceio com a bola alta (no chão ou no pulo).
    - **SHARK:** salto mortal com a levantada alta perto da rede; sem bola para isso, sai o golpe automático.
  - **SAQUE:** no seu saque aparece só o **SACAR** (barra de força do saque, abaixo).
- **Barra de força dos toques:** segure o botão do toque e a barra sobe ao lado do jogador: **FRACO** (amarelo), **BOM** (verde, de 39% a 81%) e **ESTOURA** (vermelho). Solte no verde. O toque sai quando a bola chega (pode soltar antes: ele espera a bola por ~1 s); se a bola chegar com o botão ainda apertado, sai com a força daquele momento.
  - Recepção e levantada **fracas** saem baixas e curtas; **estouradas** saem altas e longas e podem passar a rede (bola de graça para o adversário).
  - No ataque, fraco sai lento e curto (fácil de defender); estourado sai rápido e longo e pode sair pelo fundo.
  - A nota aparece na tela: **PERFEITO** (meio do verde), **BOM**, **FRACO** ou **ESTOUROU**. Apertar com a bola já passando dá **ATRASADO**.
- **Controle simples (opção):** em **Opções → Botões → Simples** voltam os botões **TOQUE** e **ATAQUE**, sem barra: o TOQUE faz o fundamento certo para o momento e o ATAQUE escolhe o golpe pela altura da bola, como na tabela abaixo.
- **Golpes para o outro lado (ATAQUE automático):**

  | Golpe | Como sai |
  |---|---|
  | **Chapa** | ATAQUE com a bola na altura do corpo, sem pular |
  | **Shark attack** | ATAQUE com a levantada alta descendo perto da rede: o jogador sai do chão sozinho num salto mortal para trás, baixo, com os pés indo para o lado da rede. Pode apertar cedo: o ATAQUE fica valendo até a hora do salto (~0,6 s antes da bola chegar a ~2,2 m) |
  | **Peitada** | PULAR e, no ar, ATAQUE com a bola na altura do peito, perto da rede: arqueia o corpo para trás, sobe um joelho, abre os braços e empurra a bola com o peito por cima da rede |
  | **Cabeceio** | ATAQUE com a bola alta (no ar, com a bola na altura da cabeça) |
  | **Pingo** | PINGO: bola curta, que passa raspando a rede e cai logo depois dela |

- **Mira:** quando é a vez da sua dupla atacar, aparecem dois alvos na quadra adversária (amarelo = ataque, roxo = pingo). O joystick move a mira: para os lados escolhe **paralela** ou **diagonal**, e para frente manda a bola mais **no fundo**. O nome do golpe aparece na tela (ex.: "Shark attack na diagonal no fundo").
- **Timing (controle simples):** cada toque seu recebe uma nota (**PERFEITO**, **BOM**, **CEDO** ou **ATRASADO**). Para tirar PERFEITO, aperte quando a bola estiver bem perto do corpo. Quanto melhor a nota, mais precisa (e, no ataque, mais rápida) sai a bola.
- **Saque com barra de força:** é um chute com a bola parada na areia, com corrida de dois passos (o sacador espera atrás da bola, um pouco à esquerda). Aperte SACAR (ou TOQUE/ATAQUE no controle simples) uma vez: aparece a barra **FORÇA DO SAQUE**, que vai e volta. Aperte de novo para chutar. Pouca força faz a bola cair curta, perto da rede; força média cai no meio da quadra; muita força vai para o fundo. A ponta vermelha da barra faz a bola sair. Use o joystick (ou as setas) para escolher o lado. O alvo amarelo do outro lado acompanha a barra e mostra onde a bola vai cair.
- **Bloqueio:** quando o adversário vai atacar, a dupla se divide como no futevôlei de alto nível: um fica colado na rede e o outro no fundo, na diagonal. Pule (PULO) perto da rede junto com o atacante: se a bola bater no seu corpo (do quadril à cabeça, acima da rede), é bloqueio. O bloqueio seco devolve a bola para o lado de lá; o amortecido sobe no seu lado para o parceiro jogar. O bloqueio conta como um toque da dupla, e o saque não pode ser bloqueado.
- **Shark de verdade:** no último passo o atacante fica de lado para a rede (ombro esquerdo para ela), dá a alavanca com a perna, deita para trás no ar e chuta com o corpo de cabeça para baixo, baixo (a cabeça passa a ~1 m da areia) e com a perna do chute esticada para cima. No giro, os **pés** vão para o lado da rede e a cabeça vai para longe dela. **Depois do shark ele nunca cai em pé:** sorteia entre cair meio de lado (mão na areia, deita de lado, senta e levanta, ~2 s) e cair de quatro apoios (mãos e pés na areia, ~1,2 s). Enquanto está na areia, o parceiro assume a jogada.
- **Ritmo:** as bolas de recepção e levantada são mais baixas e rápidas no nível difícil (perto do futevôlei profissional, ~1 s entre toques) e mais altas no fácil (`TEMPO` em `src/config/gameplay.ts`).
- No controle simples, você pode apertar o botão um pouco antes da bola chegar: o jogo guarda a ação por cerca de 0,4 s.
- **Câmeras:** **panorâmica** (de lado, como na transmissão de TV, com a quadra inteira) ou **de costas** (alta, atrás da linha de fundo da sua dupla, olhando para a rede). Escolha a do começo da partida em **Opções → Câmera**; o botão 🎥 troca durante o jogo.

### Regras implementadas

- Quadra oficial de 18 x 9 m, rede a 2,20 m.
- Pontos corridos: toda jogada vale ponto. Quem ganha o ponto saca; ao recuperar o saque, a dupla alterna o sacador.
- Até 3 toques por dupla. O mesmo jogador não pode tocar duas vezes seguidas.
- Faltas: bola fora, 4 toques, dois toques seguidos, bola por baixo da rede ou por fora das antenas.
- Bloqueio conta como toque (como no vôlei de praia); saque não pode ser bloqueado.
- Sets de **12 ou 18 pontos**, com 2 pontos de vantagem; partida de **1 set ou melhor de 3** (escolha nas Opções).

## Como rodar no computador

É preciso ter o [Node.js](https://nodejs.org/) 20 ou mais recente.

```bash
npm install
```

```bash
npm run dev
```

Abra o endereço que aparecer (normalmente http://localhost:5173).

Outros comandos:

| Comando | O que faz |
|---|---|
| `npm run build` | Confere os tipos e gera a versão final em `dist/` |
| `npm run preview` | Serve a pasta `dist/` para testar a versão final |
| `npm run typecheck` | Só confere os tipos do TypeScript |

Dica: abra com `?autoplay` no fim do endereço (ex.: `http://localhost:5173/?autoplay`) para ver a IA jogando pelos dois lados. É útil para testar regras e desempenho.

### Testar no celular sem publicar

Com o celular e o computador **na mesma rede Wi-Fi**, rode `npm run dev` e abra no celular o endereço **Network** que aparece no terminal (ex.: `http://192.168.0.10:5173`).

Nesse modo o PWA (instalar na tela inicial) não funciona, porque ele exige HTTPS. Para isso, use o link publicado.

## Estrutura do projeto

```
├─ .github/workflows/deploy.yml   Deploy automático no GitHub Pages a cada push na main
├─ public/
│  ├─ assets/                     Modelos, texturas, HDRI e sons (veja ASSETS.md)
│  └─ icons/                      Ícones do app (PWA)
├─ src/
│  ├─ main.ts                     Inicialização: telas, qualidade, início da partida
│  ├─ config/                     Medidas da quadra e constantes de física/jogabilidade
│  ├─ core/                       Game (orquestrador), física Havok, qualidade, eventos, aleatório
│  ├─ render/                     Iluminação (sol, sombras, HDRI) e fábrica de materiais PBR
│  ├─ court/                      Quadra, linhas, rede, postes e colisores
│  ├─ ball/                       Bola (corpo Havok) e previsão de trajetória
│  ├─ player/                     Estado, movimento, fundamentos e visual do jogador
│  ├─ input/                      Teclado, joystick e botões touch → comandos
│  ├─ ai/                         IA de uma dupla (usada pela CPU e pelo seu parceiro)
│  ├─ match/                      Regras da partida (toques, saque, pontos, faltas)
│  ├─ camera/                     Câmeras panorâmica e de costas
│  ├─ ui/                         Menu, opções, placar, avisos e estilos
│  └─ net/                        Tipos para o multiplayer futuro (ainda sem implementação)
├─ ASSETS.md                      Origem e licença de cada asset
└─ vite.config.ts                 Build e configuração do PWA
```

### Como as partes conversam

```
Teclado / Touch ──► InputManager ──┐
                                   ├──► PlayerCommand ──► PlayerController (movimento)
IA (TeamAI) ───────────────────────┘                       │
                                                           ▼
                         Skills (fundamentos) ──► Ball (Havok) ──► MatchRules (pontos/faltas)
                                                           │
                              PlayerView / Câmera / HUD ◄──┘  (só desenham o estado)
```

Três separações deixam o multiplayer e o visual realista mais fáceis:

1. **Entrada separada da lógica.** Todo boneco é controlado por um `PlayerCommand` (mover, pular, tocar, atacar). Hoje ele vem do teclado/touch ou da IA; no online, virá pela rede.
2. **Estado em dados puros.** `PlayerState`, `MatchRules` e a bola têm `snapshot()` serializável, pronto para ser enviado pela rede.
3. **Visual separado do estado.** `PlayerView` é uma interface. Hoje usa `CapsulePlayerView` (formas básicas); `GltfPlayerView` já está pronto para um modelo `.glb` com animações (veja os comentários no arquivo).

### Física

- **Bola:** corpo dinâmico do **Havok**, com gravidade, quique baixo na areia (restituição 0,28) e colisão com a rede e os postes.
- **Toques:** não são colisões físicas. Quando o jogador toca, o jogo calcula a velocidade exata para a bola chegar ao alvo (com um erro que depende da parte do corpo e da dificuldade). Isso deixa o controle preciso no celular e é mais fácil de sincronizar no online.
- **Jogadores:** movimento cinemático próprio (sem Havok), mais responsivo e previsível.

### Visual e desempenho

- **Qualidade baixa / média / alta**, com detecção automática do aparelho (núcleos, memória, GPU). Dá para trocar nas Opções.

  | | Baixa | Média | Alta |
  |---|---|---|---|
  | Densidade de pixels | 1x | até 1,5x | até 2x |
  | Antisserrilhado | não | sim | sim |
  | Sombras | simples (disco) | 1024 px | 2048 px, suaves |
  | Iluminação HDRI | não | sim | sim |

- **Resolução dinâmica:** se o FPS ficar abaixo de ~27 por alguns segundos, o jogo reduz a resolução sozinho.
- **HDRI:** coloque um arquivo `praia.env` (ou `.hdr`) em `public/assets/hdri/` e ele vira a luz ambiente e os reflexos dos materiais PBR (o caminho fica em `src/render/Lighting.ts`). Sem o arquivo, o jogo usa um céu em gradiente.
- **Materiais PBR:** todos são criados em `src/render/Materials.ts`. Trocar cor por textura realista é feito lá.
- O FPS aparece no canto superior esquerdo durante a partida.

### Jogadores (Mixamo) e como atualizar

Os jogadores vêm de `src/assets/models/jogador.glb` (importado pelo Vite: o arquivo publicado ganha um nome novo a cada versão, então o celular nunca mistura um boneco antigo com o código novo): o esqueleto e as animações do Mixamo, com o atleta "Beta" do Mixamo (o personagem que vem nos FBX baixados "With Skin") como corpo. O arquivo é gerado pelo script `tools/blender/build_player_glb.py`, que:

- junta os FBX do Mixamo num único GLB, uma animação por arquivo;
- remove o deslocamento embutido (ex.: a corrida anda 3,8 m sozinha), porque quem move o boneco é o jogo;
- monta um corpo "híbrido": rosto, braços e camisa realistas do personagem Ch01 (de `Ch01.fbx`, com textura de pele e normal map reduzidas para 1024 px) sobre o short, as pernas e os pés do Beta (de `Soccer_Header_1.fbx`). O Ch01 tem proporções um pouco diferentes, então o script encaixa o esqueleto dele no do Beta antes de juntar. A pele das pernas recebe o tom médio dos braços. O jogo pinta a camisa (por cima da textura) e o short com as cores de cada dupla;
- passe `beta` ou `manequim` como 4º argumento para gerar os corpos antigos.

### Uniformes estampados

Além das cores lisas, há quatro uniformes estampados (Marinho e Ouro, Vinho Raio, Marinho Topo e Azul Onda), escolhidos em **Opções**. As estampas são texturas em `public/assets/uniformes/` (`<nome>_camisa.jpg` e `<nome>_short.jpg`), geradas por `python3 tools/uniformes/gerar_uniformes.py`. A camiseta e o short têm uma segunda camada de UV ("kit") criada pelo script do Blender: frente e costas em projeção plana (o logo fica reto no peito) e as mangas em volta do braço. O mapa do atlas está descrito no topo dos dois scripts. Para um uniforme novo: crie a função no gerador e acrescente a entrada em `UNIFORMS` (`src/config/settings.ts`) com `kit`, `trim` (gola e barra da manga) e `hud` (cor no placar).
- com o argumento `manequim` no fim do comando, usa o boneco antigo de elipsoides.

Para gerar de novo (por exemplo, com novas animações ou o personagem definitivo):

```bash
python3 -m venv .venv-blender
```

```bash
.venv-blender/bin/pip install bpy
```

```bash
.venv-blender/bin/python tools/blender/build_player_glb.py -- PASTA_DOS_FBX src/assets/models/jogador.glb /tmp/meta.json
```

Os trechos de cada animação usados em cada situação (e o momento do contato com a bola) ficam na tabela `CLIPS` em `src/player/GltfPlayerView.ts`. Se o arquivo não carregar, o jogo volta para os bonecos simples (`CapsulePlayerView`).

O saque usa o chute de pênalti (Soccer Penalty Kick), a chapa usa o passe (Soccer Pass), o shark usa o salto mortal do Run To Flip (a partir do último passo; tempos em `src/player/SharkTiming.ts`), com só metade da subida do quadril e uma pose somada no contato (perna do chute esticada, a outra dobrada, braços abertos), e o pulo usa Jumping Down. A peitada continua o Jumping Down com duas poses somadas: o preparo (tronco arqueado para trás, braços abertos e um joelho para cima) e, no contato, o "chicote" do peito para a frente. Com a bola em jogo, o jogador parado fica na base de espera (Goalkeeper Idle), anda de lado de frente para a rede (Left/Right Strafe) e gira no lugar com passinhos (Left/Right Turn, sem a rotação do quadril: quem gira é o jogo). Depois do shark há duas quedas: de lado (trecho do Stumbling em que o corpo cai com uma mão na areia e senta, seguido do Getting Up) e de quatro apoios (aterrissagem agachada do Backflip, com uma pose somada que baixa o corpo e leva as mãos até a areia). No saque, o jogo anda com o boneco junto com os passos da corrida do pênalti (tabela `SERVE_RUN` em `src/core/Game.ts`). Para trocar o atleta, baixe outro personagem "With Skin" e mude `BODY_FBX` no script.

### Arena

`src/court/Arena.ts` monta a arena Pé Na Areia com formas simples e mescladas, para ficar leve: arquibancada com torcida animada (que comemora os pontos), placas de publicidade (textos em `BANNERS`, troque pelos seus patrocinadores), guarda-sóis, coqueiros e cadeira do árbitro. Também há pegadas na areia e a marca da bola onde ela cai (`src/render/Footprints.ts`). Nas Opções dá para escolher o horário: **pôr do sol** (padrão) ou **dia**.

## Publicação

O deploy já está configurado: **a cada push na branch `main`**, o GitHub Actions gera o jogo e publica no GitHub Pages. O link fica sempre o mesmo.

### O que você precisa fazer (uma vez só)

1. Entre no repositório no GitHub: https://github.com/juniocezzar-cloud/P-Na-Areia-FTV
2. Clique em **Settings** (Configurações) → no menu da esquerda, **Pages**.
3. Em **Build and deployment** → **Source**, escolha **GitHub Actions**.
4. Vá na aba **Actions**. Se o workflow "Deploy no GitHub Pages" falhou antes desse ajuste, abra a última execução e clique em **Re-run all jobs**. Ou faça qualquer novo push na `main`.
5. Quando ficar verde (cerca de 1 a 2 minutos), o jogo estará em: **https://juniocezzar-cloud.github.io/P-Na-Areia-FTV/**

Não precisa criar conta em outro serviço: o GitHub Pages é gratuito para repositórios públicos.

### Abrir e instalar no celular

- **iPhone (Safari):** abra o link → botão **Compartilhar** → **Adicionar à Tela de Início**. Abrindo pelo ícone, o jogo fica em tela cheia. No Safari comum, a barra do navegador continua aparecendo, porque o iPhone não permite tela cheia em sites.
- **Android (Chrome):** abra o link → menu **⋮** → **Instalar app** (ou **Adicionar à tela inicial**). Ao tocar em Partida rápida, o jogo entra em tela cheia e trava na horizontal. Se sair da tela cheia (gesto de voltar), use o botão **⛶ Tela cheia** no topo.
- O jogo bloqueia o zoom da página (pinça e duplo toque), que no iPhone acontecia ao usar o joystick e um botão ao mesmo tempo.
- Jogue com o celular **deitado**. Em pé, aparece um aviso para girar.

### Alternativa: Vercel

Se preferir a Vercel: crie uma conta em https://vercel.com com o login do GitHub → **Add New… → Project** → importe `P-Na-Areia-FTV` → ela detecta o Vite sozinha (build `npm run build`, pasta `dist`) → **Deploy**. Ela também publica a cada push na `main` e cria links de prévia para outras branches. Nesse caso, você pode apagar o arquivo `.github/workflows/deploy.yml`.

## Multiplayer online (próxima etapa, ainda não implementado)

**Objetivo:** 4 jogadores, cada um controlando um boneco. Alguém cria uma sala com um código (ex.: `K7P2Q`) e manda para os amigos.

**Modelo planejado (host autoritativo):** cada celular envia só o seu `PlayerCommand`. Um único lugar (o "host") roda as regras e a física da bola e envia o estado (`GameSnapshot`) cerca de 20 vezes por segundo. Os outros aparelhos suavizam (interpolam) esse estado e preveem o próprio movimento para não sentir atraso. Os tipos já estão em `src/net/Protocol.ts`.

### Opções

| | Supabase Realtime | Servidor WebSocket próprio | Colyseus |
|---|---|---|---|
| **O que é** | Serviço pronto de mensagens em tempo real (canais "broadcast" e "presence") | Um servidor Node.js simples com a biblioteca `ws` | Framework open source feito para jogos multiplayer, com salas e sincronização de estado |
| **Quem é o host** | O celular de quem criou a sala | O servidor | O servidor |
| **Prós** | Sem servidor para manter; fácil de começar; ainda dá banco de dados e login para ranking e perfis | Controle total; sem limite de mensagens; o servidor pode rodar a física (Havok funciona em Node) e evitar trapaça | Salas, código de sala, reconexão e sincronização de estado já prontos; servidor autoritativo; bem documentado |
| **Contras** | Se o host cair ou tiver internet ruim, a partida sofre; limite de mensagens no plano grátis (um jogo em tempo real gasta muitas); latência um pouco maior (as mensagens passam pelo servidor deles) | Você escreve e mantém tudo (salas, reconexão, deploy); precisa de um servidor sempre ligado | Precisa hospedar um servidor (ou pagar a nuvem deles); mais uma tecnologia para aprender |
| **Custo aproximado** | Grátis para testes; plano Pro a partir de ~US$ 25/mês | ~US$ 5–7/mês em Fly.io, Railway, Render ou uma VPS | Auto-hospedado: ~US$ 5–10/mês numa VPS; Colyseus Cloud tem planos pagos |

*Preços aproximados: confira os valores atuais nos sites antes de decidir.*

**Recomendação:** para 4 jogadores com física em tempo real, **Colyseus** é o melhor equilíbrio. O servidor é autoritativo (todos veem a mesma bola, sem trapaça), as salas com código já vêm prontas e o custo é baixo. O Supabase Realtime é uma boa forma de fazer um teste rápido sem servidor, aceitando que o celular de quem cria a sala é o "juiz".

### O que já está preparado no código

- `PlayerCommand`: a entrada de cada jogador é um objeto pequeno e serializável.
- `MatchRules.snapshot()`, `Ball.snapshot()` e `PlayerState`: o estado do jogo em dados puros.
- `src/net/Protocol.ts`: mensagens (`join`, `input`, `snapshot`…), interface `Transport` e gerador de código de sala.
- Gerador aleatório com semente (`src/core/Random.ts`), para resultados reproduzíveis.
- A IA produz os mesmos comandos que um jogador humano, então trocar um boneco da CPU por um amigo online é trocar a origem dos comandos.
