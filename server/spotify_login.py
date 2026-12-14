#!/usr/bin/env python3
"""
Login do Spotify pro hub-server. Rode uma vez, num computador com navegador (o Mac):

    python3 server/spotify_login.py

Abre o login do Spotify, recebe a resposta em http://127.0.0.1:8888/callback e salva
server/spotify.json (fora do git). Depois copie esse arquivo pro servidor.

Fluxo "Authorization Code with PKCE" da documentação oficial do Spotify, com o app
"hub" do hub-mobile (client id público, sem secret). O endereço
http://127.0.0.1:8888/callback precisa estar em "Redirect URIs" no Spotify Developer
Dashboard. Escrito pro hub-server; só biblioteca padrão do Python.
"""
import base64
import hashlib
import json
import secrets
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

CLIENT_ID = "4103fc7e660b45c6bbc4efe5cfaad9e4"  # app "hub" (o mesmo do hub-mobile)
REDIRECT_URI = "http://127.0.0.1:8888/callback"
SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing"
OUT = Path(__file__).resolve().parent / "spotify.json"

verifier = secrets.token_urlsafe(64)
challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
state = secrets.token_urlsafe(16)
result = {}


class Callback(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path != "/callback":
            self.send_error(404)
            return
        result.update({k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()})
        body = "Pronto, pode fechar esta aba e voltar pro terminal.".encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    auth_url = "https://accounts.spotify.com/authorize?" + urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPES,
        "state": state,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
    })
    server = HTTPServer(("127.0.0.1", 8888), Callback)
    print("Abrindo o login do Spotify. Se o navegador não abrir, use este link:\n" + auth_url)
    webbrowser.open(auth_url)
    while not result:
        server.handle_request()
    server.server_close()

    if result.get("state") != state or "code" not in result:
        raise SystemExit(f"Login não concluído: {result.get('error', 'resposta inválida')}")

    body = urllib.parse.urlencode({
        "grant_type": "authorization_code",
        "code": result["code"],
        "redirect_uri": REDIRECT_URI,
        "client_id": CLIENT_ID,
        "code_verifier": verifier,
    }).encode()
    req = urllib.request.Request("https://accounts.spotify.com/api/token", data=body, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    with urllib.request.urlopen(req, timeout=15) as r:
        token = json.loads(r.read())

    OUT.write_text(json.dumps({"client_id": CLIENT_ID, "refresh_token": token["refresh_token"]}, indent=2))
    print(f"Salvo em {OUT}. Copie pro servidor:\n"
          f"  scp {OUT} lemesvini@192.168.0.251:~/hub-server/server/")


if __name__ == "__main__":
    main()
