#!/usr/bin/env bash
# Execute no Ubuntu como lemesvini após o git pull, sem sudo no próprio script.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$PWD" != /home/lemesvini/hub-server || "$(id -un)" != lemesvini ]]; then
    echo 'Execute no servidor como lemesvini em ~/hub-server.' >&2
    exit 1
fi

sudo apt-get update
sudo apt-get install -y --no-remove ffmpeg python3-venv
python3 -m venv server/.venv
python=server/.venv/bin/python
"$python" -m pip install --only-binary=:all: -r server/requirements-screensaver.txt
"$python" -c 'import sys; sys.path.insert(0, "server"); import media_worker, rawpy'
ffmpeg -hide_banner -encoders 2>/dev/null | grep 'libx264 '
(
    cd ui
    if [[ ! -x node_modules/.bin/vite ]]; then npm ci; fi
    npm run build
)
mkdir -p media/screensaver media/.cache/screensaver
sudo install -m 644 deploy/hub-screensaver.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable hub-screensaver
sudo systemctl restart hub-screensaver hub-ui
sleep 3
sudo systemctl is-active hub-screensaver hub-ui
"$python" - <<'PY'
import json
import urllib.request
with urllib.request.urlopen("http://127.0.0.1:8080/media/screensaver.json", timeout=15) as r:
    print(len(json.load(r)), "arquivos disponíveis até agora. O processamento continua em segundo plano.")
PY
sudo snap restart wpe-webkit-mir-kiosk
