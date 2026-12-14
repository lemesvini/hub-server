#!/usr/bin/env python3
"""
hub-server: servidor HTTP da interface (só biblioteca padrão do Python).

- /                         -> arquivos de ui/dist (o build do Vite)
- /media/...                -> arquivos de media/ (ex.: media/screensaver/video.mp4)
- /media/screensaver.json   -> lista dos vídeos de media/screensaver/
- GET  /api/lamp            -> estado da lâmpada no Home Assistant
- POST /api/lamp/toggle     -> liga/desliga a lâmpada
- POST /api/lamp/brightness/<1-100> -> acende no brilho dado (light.turn_on)
- GET  /api/settings        -> configurações gerais (server/settings.json, fora do git)
- POST /api/settings        -> salva parte delas (JSON no corpo)
- /api/spotify...           -> ver server/spotify.py

Parte do http.server do Python (SimpleHTTPRequestHandler + ThreadingHTTPServer).
Escrito pro hub-server: as rotas acima, a lista de vídeos e o suporte a
pedidos de pedaço de arquivo (cabeçalho Range), que o navegador usa pra tocar
e avançar vídeo. O http.server sozinho não responde Range.

A lâmpada usa a API REST oficial do Home Assistant (GET /api/states/<entity>,
POST /api/services/<domínio>/toggle) com um token de acesso de longa duração.
URL, token e entidade ficam em server/ha.json (fora do git; modelo em
ha.example.json), lido a cada pedido: mudar o arquivo não pede reinício.
"""
import argparse
import json
import mimetypes
import os
import re
import shutil
import urllib.error
import urllib.request
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

import spotify

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "ui" / "dist"
MEDIA = ROOT / "media"
SCREENSAVER = MEDIA / "screensaver"
HA_CONFIG = Path(__file__).resolve().parent / "ha.json"
HA_TIMEOUT = 4
VIDEO_EXT = {".mp4", ".m4v", ".mov", ".webm", ".mkv", ".ogv"}
RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)$")
LAMP_BRIGHTNESS_RE = re.compile(r"/api/lamp/brightness/(\d{1,3})$")
SETTINGS_FILE = Path(__file__).resolve().parent / "settings.json"
# chave -> (padrão, mínimo, máximo). Brilho em %; o geral não vai a 0 pra tela não sumir.
SETTINGS = {
    "brightness": (100, 10, 100),
    "saver_brightness": (100, 0, 100),
}

mimetypes.add_type("video/mp4", ".m4v")
mimetypes.add_type("video/webm", ".webm")
mimetypes.add_type("video/x-matroska", ".mkv")
mimetypes.add_type("video/ogg", ".ogv")


def list_videos():
    if not SCREENSAVER.is_dir():
        return []
    files = sorted(p for p in SCREENSAVER.iterdir()
                   if p.is_file() and p.suffix.lower() in VIDEO_EXT and not p.name.startswith("."))
    return [{"name": p.name, "url": "/media/screensaver/" + quote(p.name),
             "type": mimetypes.guess_type(p.name)[0] or "video/mp4"} for p in files]


def read_settings():
    try:
        saved = json.loads(SETTINGS_FILE.read_text())
    except (OSError, ValueError):
        saved = {}
    return {k: saved.get(k, default) for k, (default, _, _) in SETTINGS.items()}


def write_settings(patch):
    current = read_settings()
    for key, value in (patch or {}).items():
        if key in SETTINGS and isinstance(value, (int, float)):
            _, low, high = SETTINGS[key]
            current[key] = int(min(high, max(low, value)))
    SETTINGS_FILE.write_text(json.dumps(current, indent=2))
    return current


def ha_config():
    try:
        cfg = json.loads(HA_CONFIG.read_text())
    except (OSError, ValueError):
        return None
    if not cfg.get("token") or "." not in cfg.get("entity", ""):
        return None
    cfg.setdefault("url", "http://127.0.0.1:8123")
    return cfg


def ha_call(cfg, method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(cfg["url"].rstrip("/") + path, data=data, method=method)
    req.add_header("Authorization", "Bearer " + cfg["token"])
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=HA_TIMEOUT) as r:
        return json.loads(r.read() or b"null")


def lamp_reply(cfg, entity_state):
    """Resume o estado do Home Assistant pro que a UI precisa."""
    state = (entity_state or {}).get("state")
    attrs = (entity_state or {}).get("attributes", {})
    name = cfg.get("name") or attrs.get("friendly_name")
    raw = attrs.get("brightness")  # 0–255 no Home Assistant
    brightness = max(1, round(raw * 100 / 255)) if isinstance(raw, (int, float)) and state == "on" else None
    return {"state": state if state in ("on", "off") else "unavailable", "name": name, "brightness": brightness}


def lamp(toggle=False, brightness=None):
    """Devolve (status HTTP, resposta) pra /api/lamp, /toggle e /brightness/<pct>."""
    cfg = ha_config()
    if cfg is None:
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "unconfigured"}
    entity = cfg["entity"]
    try:
        changed = None
        domain = entity.split(".", 1)[0]
        if brightness is not None:
            # light.turn_on com brightness_pct (só lâmpadas dimerizáveis, domínio light)
            changed = ha_call(cfg, "POST", "/api/services/light/turn_on",
                              {"entity_id": entity, "brightness_pct": brightness})
        elif toggle:
            changed = ha_call(cfg, "POST", f"/api/services/{domain}/toggle", {"entity_id": entity})
        if changed is not None:
            for st in changed or []:
                if st.get("entity_id") == entity:
                    return HTTPStatus.OK, lamp_reply(cfg, st)
        return HTTPStatus.OK, lamp_reply(cfg, ha_call(cfg, "GET", f"/api/states/{entity}"))
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"home assistant: {e}", flush=True)
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "error"}


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        route = urlsplit(path).path
        if route == "/media" or route.startswith("/media/"):
            rest = route[len("/media"):] or "/"
            saved = self.directory
            self.directory = str(MEDIA)
            try:
                return super().translate_path(rest)  # já ignora ".." e afins
            finally:
                self.directory = saved
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        route = urlsplit(self.path).path
        if route in ("/", "/index.html") or route.endswith(".json"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_json(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        route = urlsplit(self.path).path
        match = LAMP_BRIGHTNESS_RE.match(route)
        if route == "/api/settings":
            try:
                length = int(self.headers.get("Content-Length") or 0)
                patch = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return
            self.send_json(HTTPStatus.OK, write_settings(patch if isinstance(patch, dict) else {}))
        elif route.startswith("/api/spotify/"):
            self.send_json(*spotify.command(route[len("/api/spotify/"):]))
        elif route == "/api/lamp/toggle":
            self.send_json(*lamp(toggle=True))
        elif match and 1 <= int(match.group(1)) <= 100:
            self.send_json(*lamp(brightness=int(match.group(1))))
        else:
            self.send_error(HTTPStatus.NOT_FOUND)

    def do_GET(self):
        route = urlsplit(self.path).path
        if route == "/media/screensaver.json":
            self.send_json(HTTPStatus.OK, list_videos())
            return
        if route == "/api/lamp":
            self.send_json(*lamp())
            return
        if route == "/api/settings":
            self.send_json(HTTPStatus.OK, read_settings())
            return
        if route == "/api/spotify":
            self.send_json(*spotify.now_playing())
            return
        header = self.headers.get("Range")
        if header:
            path = self.translate_path(self.path)
            if os.path.isfile(path):
                self.send_range(path, header)
                return
        super().do_GET()

    def send_range(self, path, header):
        size = os.path.getsize(path)
        match = RANGE_RE.match(header.strip())
        if not match or (match.group(1) == "" and match.group(2) == ""):
            self.send_error(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            return
        first, last = match.groups()
        if first == "":  # "bytes=-500": os últimos 500 bytes
            start, end = max(0, size - int(last)), size - 1
        else:
            start = int(first)
            end = min(int(last), size - 1) if last else size - 1
        if start >= size or start > end:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return
        length = end - start + 1
        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(256 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # o navegador fechou a conexão (normal ao trocar de vídeo)

    def copyfile(self, source, outputfile):
        try:
            shutil.copyfileobj(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, fmt, *args):
        # só registra erros, pra não encher o journal com cada pedaço de vídeo
        if args and str(args[1])[:1] in ("4", "5"):
            super().log_message(fmt, *args)


def main():
    ap = argparse.ArgumentParser(description="hub-server: servidor da interface")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    args = ap.parse_args()
    SCREENSAVER.mkdir(parents=True, exist_ok=True)
    handler = partial(Handler, directory=str(DIST))
    with ThreadingHTTPServer((args.host, args.port), handler) as httpd:
        print(f"interface em http://{args.host}:{args.port} (ui/dist) e vídeos em {SCREENSAVER}", flush=True)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
