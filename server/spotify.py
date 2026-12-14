"""
Spotify no hub-server: o ui_server.py repassa /api/spotify pra Web API do Spotify.

- GET  /api/spotify           -> o que está tocando (resumido pra UI)
- POST /api/spotify/<comando> -> play, pause, next, previous

A TV não toca o áudio: ela controla o que estiver tocando em qualquer aparelho da
conta (Spotify Connect). Os comandos exigem Spotify Premium.

Endpoints da Web API (documentação oficial do Spotify): GET /me/player,
PUT /me/player/play|pause, POST /me/player/next|previous. O token vem do
refresh token em server/spotify.json (fora do git), criado por spotify_login.py.
No fluxo PKCE o refresh não usa client secret, e o Spotify pode devolver um
refresh token novo: ele é salvo de volta no arquivo. Escrito pro hub-server.
"""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http import HTTPStatus
from pathlib import Path

CONFIG = Path(__file__).resolve().parent / "spotify.json"
API = "https://api.spotify.com/v1"
TOKEN_URL = "https://accounts.spotify.com/api/token"
TIMEOUT = 6

COMMANDS = {
    "play": ("PUT", "/me/player/play"),
    "pause": ("PUT", "/me/player/pause"),
    "next": ("POST", "/me/player/next"),
    "previous": ("POST", "/me/player/previous"),
}

_lock = threading.Lock()
_token = {"value": None, "expires": 0.0}


class NotConfigured(Exception):
    pass


def _load():
    try:
        cfg = json.loads(CONFIG.read_text())
    except (OSError, ValueError):
        raise NotConfigured()
    if not cfg.get("client_id") or not cfg.get("refresh_token"):
        raise NotConfigured()
    return cfg


def _access_token():
    with _lock:
        if _token["value"] and time.time() < _token["expires"] - 60:
            return _token["value"]
        cfg = _load()
        body = urllib.parse.urlencode({
            "grant_type": "refresh_token",
            "refresh_token": cfg["refresh_token"],
            "client_id": cfg["client_id"],
        }).encode()
        req = urllib.request.Request(TOKEN_URL, data=body, method="POST")
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            data = json.loads(r.read())
        _token["value"] = data["access_token"]
        _token["expires"] = time.time() + data.get("expires_in", 3600)
        if data.get("refresh_token") and data["refresh_token"] != cfg["refresh_token"]:
            cfg["refresh_token"] = data["refresh_token"]
            CONFIG.write_text(json.dumps(cfg, indent=2))
        return _token["value"]


def _call(method, path):
    # PUT/POST sem corpo precisam de Content-Length: 0, senão o Spotify responde 411
    req = urllib.request.Request(API + path, data=b"" if method != "GET" else None, method=method)
    req.add_header("Authorization", "Bearer " + _access_token())
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        if e.code == 401:
            _token["value"] = None
        raise
    return json.loads(raw) if raw else None


def _image(images, size):
    """URL da imagem com largura mais perto de `size` (o Spotify manda 640, 300 e 64)."""
    if not images:
        return None
    return min(images, key=lambda i: abs((i.get("width") or 0) - size)).get("url")


def now_playing():
    try:
        p = _call("GET", "/me/player?additional_types=episode")
    except NotConfigured:
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "unconfigured"}
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        print(f"spotify: {e}", flush=True)
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "error"}
    item = (p or {}).get("item")
    if not item:
        return HTTPStatus.OK, {"state": "idle"}
    if item.get("type") == "episode":
        show = item.get("show") or {}
        artist, album = show.get("name"), show.get("publisher")
        images = item.get("images") or show.get("images")
    else:
        artist = ", ".join(a.get("name", "") for a in item.get("artists", []))
        album = (item.get("album") or {}).get("name")
        images = (item.get("album") or {}).get("images")
    return HTTPStatus.OK, {
        "state": "playing" if p.get("is_playing") else "paused",
        "title": item.get("name"),
        "artist": artist,
        "album": album,
        "art": _image(images, 640),
        "thumb": _image(images, 64),
        "duration_ms": item.get("duration_ms") or 0,
        "progress_ms": p.get("progress_ms") or 0,
        "device": (p.get("device") or {}).get("name"),
    }


def command(name):
    if name not in COMMANDS:
        return HTTPStatus.NOT_FOUND, {"state": "error"}
    method, path = COMMANDS[name]
    try:
        _call(method, path)
    except NotConfigured:
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "unconfigured"}
    except urllib.error.HTTPError as e:
        # 403: conta sem Premium · 404: nenhum aparelho ativo
        print(f"spotify {name}: HTTP {e.code}", flush=True)
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        print(f"spotify {name}: {e}", flush=True)
        return HTTPStatus.SERVICE_UNAVAILABLE, {"state": "error"}
    time.sleep(0.4)  # o /me/player demora um pouco pra refletir o comando
    return now_playing()
