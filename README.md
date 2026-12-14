# hub-server

Interface do vinicius-server na TV, controlada por gestos da mão (webcam em cima da TV).
Mesma ideia do app hub do celular: um deck de itens e um "touchpad", só que a pinça
(polegar + indicador) faz o papel do dedo.

- Pinçar e soltar no lugar: **selecionar**
- Pinçar e arrastar pros lados: **scroll** (cada 8% da largura da imagem = um passo)

Itens do deck, na ordem (lista em `ui/src/items.ts`; cada um vem de `ui/src/features/<nome>/deck-item.tsx`,
como no hub do celular):
1. **Screensaver**: selecionar inicia o screensaver na hora (pra voltar, pince duas vezes).
2. **Lâmpada**: selecionar liga/desliga a lâmpada pelo Home Assistant (ver "Lâmpada" abaixo). No
   touchpad, a faixa de cima acende em 100% e a de baixo em 1% (pinçar e soltar em cima delas).
3. **Spotify**: o que está tocando; abre um player em tela cheia. No touchpad: tocar/pausar e próxima.
4. **Configurações**: brilho geral, brilho do screensaver e o Gesture Control. Fica sempre por último.

Visual do app hub (lemesvini/hub): papel e tinta, laranja como destaque, cores de bloco,
fonte Unbounded; deck preto à esquerda e, à direita, o "touchpad" da mão (a grade aparece em
volta do cursor).

**Screensaver:** depois de 15 segundos sem gesto (pinça), a TV exibe fotos e vídeos de
`media/screensaver/` em tela cheia, sem som. Mão aparecendo na câmera não acorda: só duas pinças
seguidas (até 1,2 s entre elas) voltam pro hub.
Com a pasta vazia, aparece o relógio. A sequência começa automaticamente quando há mídia pronta.

## Estrutura

```
engine/   Python: câmera + MediaPipe + gestos, publica por WebSocket (127.0.0.1:8765)
  hub_engine.py   serviço (protocolo descrito no topo do arquivo)
  gestures.py     leitura da câmera em thread + regra da pinça
  bench_hands.py  teste de desempenho no terminal (não precisa do resto)
ui/       React + Vite + TypeScript: deck (items.ts) e features/ (um item por pasta)
server/   ui_server.py: serve ui/dist e media/ em 127.0.0.1:8080 e repassa /api/lamp pro Home Assistant
media/    screensaver/ e .cache/screensaver/ (fora do git)
deploy/   serviços systemd do engine, da UI e do conversor
```

De onde vem cada parte:
- `ui/` começou do template oficial do Vite (`npm create vite@latest ui -- --template react-ts`).
- MediaPipe: guia oficial "Hand landmark detection guide for Python". Modelo `hand_landmarker.task`
  pelo link do guia.
- WebSocket: biblioteca `websockets` (API asyncio).
- Quiosque: Ubuntu Frame + `wpe-webkit-mir-kiosk`, pela documentação do Ubuntu Frame.
- Fonte: pacote `@fontsource/unbounded` (npm), servida junto com a interface.
- Cores e formato do deck: código do app hub.
- O resto (protocolo, regra da pinça, telas, screensaver, `server/ui_server.py`, serviços) foi
  escrito pro hub-server.

## Instalar no servidor

Dependências do sistema que o MediaPipe precisou: `libgl1`, `libegl1`, `libgles2`.

```bash
# engine
cd ~/hub-server/engine
python3 -m venv .venv            # se ainda não existir
.venv/bin/pip install -r requirements.txt
curl -L -o hand_landmarker.task https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task
.venv/bin/python hub_engine.py --verbose     # teste manual; Ctrl+C pra sair


# interface (Vite 8 pede Node 20.19+ ou 22.12+)
cd ~/hub-server/ui
npm ci
npm run build

# serviços
sudo cp ~/hub-server/deploy/*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now hub-engine hub-ui
```

### TV em modo quiosque (Ubuntu Frame)

```bash
sudo snap install ubuntu-frame wpe-webkit-mir-kiosk
sudo snap set ubuntu-frame daemon=true
sudo snap connect wpe-webkit-mir-kiosk:wayland
sudo snap set wpe-webkit-mir-kiosk url=http://127.0.0.1:8080
sudo snap set wpe-webkit-mir-kiosk daemon=true
```

Depois de mudar a interface: `cd ~/hub-server/ui && npm run build && sudo snap restart wpe-webkit-mir-kiosk`.

O snap `wpe-webkit-mir-kiosk` do canal 22/stable traz o WebKit 2.38 (época do Safari 16.0). Por
isso o build mira `safari15` e o CSS evita `color-mix()` e outras novidades.

Opções na URL do quiosque: `?idle=30` (segundos sem gesto até o screensaver, padrão 15),
`?saver=0` (desliga o screensaver), `?tz=America/Sao_Paulo` (fuso do relógio).
Ex.: `sudo snap set wpe-webkit-mir-kiosk url="http://127.0.0.1:8080/?idle=30"`.

### Fotos e vídeos do screensaver

Após atualizar o repositório, rode o instalador escrito para o Hub no Ubuntu como `lemesvini`.
Ele instala FFmpeg e o ambiente Python do conversor, compila a interface, ativa o serviço
`hub-screensaver` e reinicia a UI e o quiosque. A câmera e o Home Assistant continuam rodando.

```bash
cd ~/hub-server
bash deploy/install-screensaver.sh
```

Copie fotos e vídeos para `~/hub-server/media/screensaver/`, inclusive em subpastas.
O serviço verifica a pasta a cada 15 s e a TV atualiza a lista a cada 15 s durante a reprodução.
Arquivos ocultos, links simbólicos e arquivos vazios ficam de fora. A sequência é aleatória.
Fotos ficam 10 s na tela e vídeos tocam até o fim sem som. Uma falha de reprodução pula o item.

- JPEG e PNG pequenos, GIF animado, MP4 H.264 e WebM VP8/VP9 compatíveis usam o arquivo original.
- HEIC/HEIF, AVIF, WebP, TIFF, BMP, fotos grandes, fotos com rotação e RAW compatíveis com
  LibRaw viram JPEG de qualidade 85. WebP animado e APNG viram GIF, com limite de 40 milhões
  de pixels acumulados nos quadros reduzidos. Acima disso, a TV exibe uma imagem estática.
- MOV, MKV, HEVC e demais vídeos reconhecidos pelo conversor usam FFmpeg. O padrão é MP4 H.264.
  Se a reprodução falhar, o navegador pode solicitar outra conversão. Para Live Photos, um MOV
  pronto com identificador Apple assume o lugar da foto de mesmo nome na mesma pasta.
- O serviço prepara uma mídia por vez, com prioridade baixa. Alterar ou remover um original
  invalida o cache correspondente em `media/.cache/screensaver/`. O conversor não altera os originais.
  Os limites padrão são 1920 × 1080 e uma reserva de 1024 MiB livres para iniciar conversões.
  Para ajustar, use as variáveis `SAVER_WIDTH`, `SAVER_HEIGHT`, `SAVER_RESERVE_MB` e
  `SAVER_CODEC` (h264, vp8 ou vp9) no serviço systemd.
- Para ver erros no servidor, use `journalctl -u hub-screensaver -n 50 --no-pager`.
  Um arquivo inválido é reavaliado após uma hora ou assim que for modificado.

Os testes usam arquivos temporários. Com as dependências instaladas, rode na raiz do projeto
`server/.venv/bin/python -m unittest discover -s server` e `node --test ui/tests/screensaver.test.mjs` (Node 24).

### Lâmpada (Home Assistant)

A UI não fala direto com o Home Assistant: pede pro `server/ui_server.py` (`GET /api/lamp`,
`POST /api/lamp/toggle`), que usa a API REST oficial do HA com um token. O token fica só no servidor.

1. No Home Assistant: perfil → Segurança → **Tokens de acesso de longa duração** → criar.
2. Descubra a entidade da lâmpada (Configurações → Dispositivos e serviços → Entidades), ex.: `light.abajur`.
3. No servidor: `cp ~/hub-server/server/ha.example.json ~/hub-server/server/ha.json` e preencha
   `token` e `entity` (`name` é o título no deck, se o HA não tiver um nome). O `ha.json` fica fora do git.

O arquivo é lido a cada pedido: não precisa reiniciar nada. Serve também pra `switch.*` (tomada).

### Spotify

A TV controla o que estiver tocando em qualquer aparelho da conta (precisa de Premium).
1. No Spotify Developer Dashboard, app "hub": adicione `http://127.0.0.1:8888/callback` em Redirect URIs.
2. No Mac: `python3 server/spotify_login.py` (abre o login e cria `server/spotify.json`, fora do git).
3. `scp server/spotify.json lemesvini@192.168.0.251:~/hub-server/server/`

## Depois do pull

Rode só o que corresponde ao que mudou:

```bash
cd ~/hub-server && git pull
cd ui && npm ci && npm run build && cd ..                 # mudou algo em ui/
engine/.venv/bin/pip install -r engine/requirements.txt   # mudou engine/requirements.txt
sudo systemctl restart hub-engine                          # mudou algo em engine/
sudo cp deploy/*.service /etc/systemd/system/ && sudo systemctl daemon-reload   # mudou deploy/
sudo systemctl restart hub-ui                              # mudou server/ ou deploy/hub-ui.service
sudo snap restart wpe-webkit-mir-kiosk                     # pra TV recarregar a interface
```

## Desenvolver no Mac

```bash
cd engine && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python hub_engine.py      # usa a câmera do Mac
cd ../ui && npm install && npm run dev
```

Pra usar o engine do servidor a partir do Mac, rode o engine lá com `--host 0.0.0.0` (fica aberto
na rede, sem senha) e abra a UI com `?engine=ws://192.168.0.251:8765` no final do endereço.

Teclado (pra desenvolver): ← → = scroll, Enter = selecionar, ↑ ↓ = botões do touchpad, Esc = voltar; qualquer tecla tira
do screensaver.

## Ajuste da pinça

Fica salvo em `engine/config.json` (criado no primeiro ajuste). Padrão: fecha abaixo de 0,30 e
solta acima de 0,45 (razão = distância polegar–indicador ÷ tamanho da mão).
