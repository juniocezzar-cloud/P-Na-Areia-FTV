# Assets e licenças

Toda imagem, modelo, som ou HDRI que entrar no jogo precisa estar listado aqui, com a origem e a licença. Antes de usar um arquivo, confira se a licença permite uso em jogo publicado na internet.

## Assets em uso

| Asset | Onde está | Origem | Licença |
|---|---|---|---|
| Animações dos jogadores (Idle, Running, Running Backward, Soccer Header, Header, Header Soccerball, Kneeing Soccerball, Receive, Victory, Soccer Penalty Kick, Jumping Down, Soccer Pass, Goalkeeper Idle, Left/Right Strafe, Left/Right Turn, Stumbling, Getting Up, Run To Flip, Backflip) | Dentro de `public/assets/models/jogador.glb` | [Mixamo](https://www.mixamo.com/) (Adobe), baixadas pelo dono do projeto | Termos do Mixamo: uso livre em jogos; os arquivos FBX originais **não** ficam no repositório |
| Parte de cima dos jogadores (personagem "Ch01": rosto, braços e camisa com textura, reduzida para 1024 px) | Dentro de `jogador.glb` | [Mixamo](https://www.mixamo.com/) (Adobe), ajustado e combinado por `tools/blender/build_player_glb.py` | Termos do Mixamo: uso livre em jogos; o FBX original **não** fica no repositório |
| Estampas dos uniformes (Marinho e Ouro, Vinho Raio, Marinho Topo, Azul Onda) | `public/assets/uniformes/` | Geradas por `tools/uniformes/gerar_uniformes.py`, inspiradas nos uniformes do Pé na Areia; só a marca Pé na Areia aparece | Próprias do projeto |
| Pernas e short dos jogadores (personagem "Beta") | Dentro de `jogador.glb` | [Mixamo](https://www.mixamo.com/) (Adobe), repintado por `tools/blender/build_player_glb.py` | Termos do Mixamo: uso livre em jogos; o FBX original **não** fica no repositório |
| Arena (arquibancada, torcida, placas, guarda-sóis, coqueiros, cadeira do árbitro) | Gerada em `src/court/Arena.ts` | Código | Do projeto |
| Placas "Pé Na Areia" | Desenhadas em `src/court/Arena.ts` | Código | Do projeto |
| Ícones do app (PWA) | `public/icons/` | Criados para este projeto (`icon.svg` → PNG) | Do projeto |
| Textura da areia | Gerada em `src/render/Materials.ts` | Código (ruído procedural) | Do projeto |
| Textura da rede | Gerada em `src/render/Materials.ts` | Código | Do projeto |
| Textura da bola | Gerada em `src/ball/Ball.ts` | Código | Do projeto |
| Céu em gradiente | Gerado em `src/render/Lighting.ts` | Código | Do projeto |
| Bonecos provisórios | `src/player/CapsulePlayerView.ts` | Formas básicas do Babylon.js | Do projeto |

## Bibliotecas

| Biblioteca | Uso | Licença |
|---|---|---|
| [Babylon.js](https://www.babylonjs.com/) (`@babylonjs/core`, `@babylonjs/loaders`) | Motor 3D e carregador glTF | Apache-2.0 |
| [Havok Physics para Babylon.js](https://www.npmjs.com/package/@babylonjs/havok) (`@babylonjs/havok`) | Física | MIT |
| [Vite](https://vitejs.dev/) | Build e servidor de desenvolvimento | MIT |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) | Manifest e service worker (PWA) | MIT |

## Pastas para os próximos assets

```
public/assets/
├─ models/    personagens e cenário em .glb (glTF binário)
├─ textures/  texturas PBR (albedo, normal, roughness/ORM), de preferência .ktx2 ou .webp
├─ hdri/      ambiente em .env (pré-filtrado) ou .hdr
└─ audio/     sons em .mp3/.ogg
```

## Fontes recomendadas (verifique a licença de cada arquivo)

| Fonte | Tipo | Licença típica | Observação |
|---|---|---|---|
| [Mixamo](https://www.mixamo.com/) | Personagens e animações | Termos da Adobe: uso livre em jogos | Não pode redistribuir os arquivos "crus" separados do jogo |
| [Poly Haven](https://polyhaven.com/) | HDRIs, texturas, modelos | CC0 | Ótimo para HDRI de praia |
| [ambientCG](https://ambientcg.com/) | Texturas PBR | CC0 | Areia, madeira, tecido |
| [Kenney](https://kenney.nl/) | Modelos, sons, UI | CC0 | |
| [Freesound](https://freesound.org/) | Sons | Varia (CC0, CC-BY…) | CC-BY exige crédito no jogo |
| [Sketchfab](https://sketchfab.com/) | Modelos | Varia por modelo | Filtrar por "Downloadable" + licença |

### Modelo para nova linha

| Asset | Onde está | Origem (link) | Autor | Licença | Data |
|---|---|---|---|---|---|
| Ex.: `jogador.glb` | `public/assets/models/` | https://… | Nome | CC0 / termos Mixamo | AAAA-MM-DD |

## Sons

Não há arquivos de áudio: todos os sons (bola, rede, areia, apito, torcida, vinhetas e música do menu) são sintetizados em tempo real por `src/audio/Sound.ts`, com código do próprio projeto. Para trocar por gravações reais, carregue arquivos de áudio livres (por exemplo, CC0) e toque-os nos mesmos métodos.
