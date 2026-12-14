#!/usr/bin/env python3
"""
hub-server: servidor HTTP da interface (só biblioteca padrão do Python).

- /                         -> arquivos de ui/dist (o build do Vite)
- /media/...                -> arquivos de media/ (ex.: media/screensaver/video.mp4)
- /media/screensaver.json   -> lista dos vídeos de media/screensaver/

Parte do http.server do Python (SimpleHTTPRequestHandler + ThreadingHTTPServer).
Escrito pro hub-server: as rotas acima, a lista de vídeos e o suporte a
pedidos de pedaço de arquivo (cabeçalho Range), que o navegador usa pra tocar
e avançar vídeo. O http.server sozinho não responde Range.
"""
import argparse
import json
import mimetypes
import os
import re
import shutil
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "ui" / "dist"
MEDIA = ROOT / "media"
SCREENSAVER = MEDIA / "screensaver"
VIDEO_EXT = {".mp4", ".m4v", ".mov", ".webm", ".mkv", ".ogv"}
RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)$")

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

    def do_GET(self):
        route = urlsplit(self.path).path
        if route == "/media/screensaver.json":
            body = json.dumps(list_videos()).encode()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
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
