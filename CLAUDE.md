# hub-server: contexto pro Claude Code

Interface da TV do vinicius-server, controlada por gestos da mão (webcam em cima da TV).
Visual e modelo de interação vêm do app hub (repo `lemesvini/hub`): deck + touchpad, só que a
pinça (polegar + indicador) faz o papel do dedo. Veja o README pra estrutura e a instalação.

## Servidor
- `vinicius-server` (Acer, i3 2 núcleos/4 threads, 4 GB RAM), Ubuntu Server 26.04, usuário `lemesvini`,
  acesso por `ssh lemesvini@192.168.0.251`. Wi-Fi fraco (perda de pacote, picos de latência).
- O código fica em `~/hub-server` (clone deste repo). Atualizar: `git pull` e depois o que mudou
  (ver "Depois do pull" no README).
- Serviços systemd: `hub-engine` (Python, câmera + MediaPipe, WebSocket em 127.0.0.1:8765) e
  `hub-ui` (server/ui_server.py, 127.0.0.1:8080). Home Assistant em Docker na porta 8123.
- TV: Ubuntu Frame + snap `wpe-webkit-mir-kiosk` (canal 22/stable = WebKit 2.38, época do Safari 16.0).

## Restrições que importam
- O navegador da TV é velho: build com alvo `safari15`; nada de `color-mix()`, CSS nesting,
  `:has()` ou JS mais novo que o Safari 16.0. Testar mudanças de CSS/JS pensando nisso.
- A TV corta a borda da imagem: manter as margens de segurança (`--safe-y`, `--safe-x`).
- A câmera foi desvirada na montagem: o engine roda sem `--rotate` (a opção continua existindo).
- A CPU é o gargalo: o MediaPipe leva ~31 ms por quadro. Evitar trabalho extra no engine e
  animações pesadas na UI.
- O engine só escuta em 127.0.0.1 (sem senha). Não abrir pra rede sem pedir.

## Design (do app hub, `src/theme/colors.ts` e `fonts.ts`)
- Papel `#ECECEA`, tinta `#0F0F0F`, tinta2 `#5E5E5C`, tinta3 `#80807D`, laranja `#F26430`
  (único destaque). Blocos: lavanda `#B4A8FF`, areia `#D8CEC2`, verde `#19A85A`, limão `#EFF08A`,
  rosa `#F48AAE`, mostarda `#CC9514`, céu `#9CC8EE`. Fonte Unbounded (300–700).
- Deck = tela preta com título branco em cima, imagem do item no meio, descrição cinza embaixo.

## Deck
- Mesmo formato do hub-mobile: cada feature em `ui/src/features/<nome>/` exporta seu item
  (`deck-item.tsx`, tipo em `ui/src/deck.ts`) e `ui/src/items.ts` define a ordem.
- Ordem: Screensaver, Lâmpada (Home Assistant via `/api/lamp` do ui_server.py, config em
  `server/ha.json`, fora do git), Configurações (Gesture Control) sempre por último.

## Gestos
- Pinçar e soltar parado = selecionar; pinçar e arrastar pros lados = scroll (passo = 8% da
  largura). Arrastar e voltar ao ponto inicial é arrasto, não seleção.
- Limiares da pinça em `engine/config.json` (padrão fecha < 0,30, solta > 0,45).
- Screensaver: entra após 15 s sem gesto; só a pinça dupla acorda (mão à toa no quarto não).
- Pendente: gesto de "voltar" (ideia: pinçar e arrastar pra cima, como o ↑ do hub).

## Como o Vini gosta de trabalhar
- Antes de sugerir um comando ou script pra rodar no servidor, dizer de onde ele vem:
  documentação oficial/fornecedor, prática da comunidade, ou escrito pelo Claude.
- Respostas em português.
