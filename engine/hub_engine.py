#!/usr/bin/env python3
"""
hub-server / engine: serviço de gestos.

Lê a webcam, roda o MediaPipe Hand Landmarker e publica por WebSocket local o
estado da mão e os gestos pra interface (ui/). Pra tela Gesture Control, também
manda o quadro da câmera em JPEG, já espelhado.

De onde vem cada parte:
- MediaPipe (HandLandmarkerOptions, modo VIDEO, mp.Image SRGB, detect_for_video):
  guia oficial "Hand landmark detection guide for Python" (Google AI Edge).
- Servidor WebSocket: biblioteca websockets (websockets.asyncio.server.serve,
  um handler por conexão, `async for` nas mensagens recebidas).
- OpenCV: captura, espelhamento (cv2.flip) e JPEG (cv2.imencode).
- Escrito pro hub-server: o protocolo das mensagens abaixo, a thread de visão,
  a fila por cliente que guarda só o estado mais recente (sem perder gestos),
  a regra da pinça (gestures.py) e a config salva em config.json.

Protocolo (ws://127.0.0.1:8765 por padrão):
- servidor -> cliente, texto JSON:
    {"t": "hello", "config": {...}, "camera": {...}}
    {"t": "config", "config": {...}}            quando o ajuste da pinça muda
    {"t": "state", ...}                         a cada quadro, sem vídeo
- servidor -> cliente, binário, a cada quadro quando o cliente pediu vídeo:
    4 bytes com o tamanho do JSON (big-endian) + JSON {"t": "state", ...} + JPEG
- cliente -> servidor, texto JSON:
    {"t": "video", "on": true}
    {"t": "config", "pinch_on": 0.30, "pinch_off": 0.45}
O "state" tem: seq, hand (21 pontos [x, y] espelhados, ou null), ratio, pinching,
cursor ([x, y] ou null), drag_steps, events (pinch_down, select, scroll com dir,
drag_end, cancel) e metrics (camera_fps, processed_fps, inference_ms, latency_ms).
"""
import argparse
import asyncio
import collections
import json
import logging
import statistics
import struct
import sys
import threading
import time
from pathlib import Path

import cv2
import mediapipe as mp
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from gestures import LatestFrame, PinchConfig, PinchTracker

BaseOptions = mp.tasks.BaseOptions
HandLandmarker = mp.tasks.vision.HandLandmarker
HandLandmarkerOptions = mp.tasks.vision.HandLandmarkerOptions
RunningMode = mp.tasks.vision.RunningMode

HERE = Path(__file__).resolve().parent
CONFIG_PATH = HERE / "config.json"
# o que a interface pode ajustar, com os limites aceitos
EDITABLE = {"pinch_on": (0.05, 1.0), "pinch_off": (0.10, 1.5)}
MIN_GAP = 0.05  # soltar precisa ficar pelo menos isso acima de fechar

log = logging.getLogger("hub-engine")


def load_config():
    cfg = PinchConfig()
    try:
        data = json.loads(CONFIG_PATH.read_text())
        for key, (lo, hi) in EDITABLE.items():
            if key in data:
                setattr(cfg, key, min(hi, max(lo, float(data[key]))))
    except FileNotFoundError:
        pass
    except (ValueError, TypeError, OSError) as exc:
        log.warning("config.json ignorado (%s), usando o padrão", exc)
    if cfg.pinch_off < cfg.pinch_on + MIN_GAP:
        cfg.pinch_off = cfg.pinch_on + MIN_GAP
    return cfg


def save_config(cfg):
    data = {key: round(getattr(cfg, key), 3) for key in EDITABLE}
    CONFIG_PATH.write_text(json.dumps(data, indent=2) + "\n")


class Client:
    """Uma conexão da interface. Mensagens de controle (hello, config) vão
    todas, em ordem. De estado, fica só o mais recente: se a interface atrasar,
    os quadros velhos são pulados, mas os gestos deles passam pro próximo."""

    def __init__(self, ws):
        self.ws = ws
        self.video = False
        self.control = collections.deque()
        self.latest = None  # (state, jpeg)
        self.wake = asyncio.Event()

    def push_control(self, text):
        self.control.append(text)
        self.wake.set()

    def push_state(self, state, jpeg):
        if self.latest is not None and self.latest[0]["events"]:
            state = {**state, "events": self.latest[0]["events"] + state["events"]}
        self.latest = (state, jpeg if self.video else None)
        self.wake.set()

    async def pump(self):
        try:
            while True:
                await self.wake.wait()
                self.wake.clear()
                while self.control:
                    await self.ws.send(self.control.popleft())
                if self.latest is not None:
                    state, jpeg = self.latest
                    self.latest = None
                    header = json.dumps(state, separators=(",", ":"))
                    if jpeg is not None:
                        head = header.encode()
                        await self.ws.send(struct.pack(">I", len(head)) + head + jpeg)
                    else:
                        await self.ws.send(header)
        except ConnectionClosed:
            pass


class Engine:
    def __init__(self, args):
        self.args = args
        self.config = load_config()
        self.tracker = PinchTracker(self.config)
        self.lock = threading.Lock()
        self.clients = set()
        self.loop = None
        self.running = True
        self.camera_info = {}

    # ---------- visão (thread própria) ----------

    def open_camera(self):
        backend = cv2.CAP_V4L2 if sys.platform.startswith("linux") else cv2.CAP_ANY
        cap = cv2.VideoCapture(self.args.camera, backend)
        if not cap.isOpened():
            raise RuntimeError(f"não consegui abrir a câmera {self.args.camera}")
        if self.args.fourcc:
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*self.args.fourcc[:4].ljust(4)))
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.args.width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.args.height)
        code = int(cap.get(cv2.CAP_PROP_FOURCC))
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if self.args.rotate in (90, 270):
            width, height = height, width
        self.camera_info = {
            "width": width,
            "height": height,
            "rotate": self.args.rotate,
            "format": "".join(chr((code >> 8 * i) & 0xFF) for i in range(4)).strip(),
            "driver_fps": cap.get(cv2.CAP_PROP_FPS),
        }
        log.info("câmera: %s", self.camera_info)
        return cap

    def video_wanted(self):
        return any(c.video for c in list(self.clients))

    def vision_loop(self):
        try:
            self._vision_loop()
        except Exception:
            log.exception("a thread de visão parou")
        finally:
            self.running = False

    def _vision_loop(self):
        cap = self.open_camera()
        options = HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(self.args.model)),
            running_mode=RunningMode.VIDEO,
            num_hands=1,
        )
        metrics = {"camera_fps": 0, "processed_fps": 0, "inference_ms": 0.0, "latency_ms": 0.0}
        with HandLandmarker.create_from_options(options) as landmarker:
            grabber = LatestFrame(cap, self.args.rotate).start()
            log.info("modelo carregado, processando")
            seq = 0
            last_ts = -1
            win_start = time.monotonic()
            win_captured = 0
            win_processed = 0
            win_inf, win_lat = [], []
            try:
                while self.running:
                    frame, seq, frame_ts = grabber.next_after(seq)
                    if frame is None:
                        if not grabber.ok:
                            raise RuntimeError("a câmera parou de mandar quadros")
                        continue

                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                    ts = int(frame_ts * 1000)
                    if ts <= last_ts:  # o modo VIDEO exige timestamp sempre crescente
                        ts = last_ts + 1
                    last_ts = ts

                    t0 = time.perf_counter()
                    result = landmarker.detect_for_video(mp_image, ts)
                    t1 = time.perf_counter()
                    now = time.monotonic()

                    lm = result.hand_landmarks[0] if result.hand_landmarks else None
                    with self.lock:
                        events = self.tracker.update(lm, now)
                        tracker = self.tracker
                        ratio = tracker.ratio
                        cursor = tracker.cursor
                        pinching = tracker.pinching
                        drag_steps = tracker.drag_steps

                    win_processed += 1
                    win_inf.append((t1 - t0) * 1000)
                    win_lat.append((now - frame_ts) * 1000)
                    if now - win_start >= 1.0:
                        span = now - win_start
                        metrics = {
                            "camera_fps": round((grabber.captured - win_captured) / span, 1),
                            "processed_fps": round(win_processed / span, 1),
                            "inference_ms": round(statistics.fmean(win_inf), 1),
                            "latency_ms": round(statistics.fmean(win_lat), 1),
                        }
                        win_start, win_captured = now, grabber.captured
                        win_processed = 0
                        win_inf, win_lat = [], []

                    state = {
                        "t": "state",
                        "seq": seq,
                        "hand": [[round(1.0 - p.x, 4), round(p.y, 4)] for p in lm] if lm else None,
                        "ratio": round(ratio, 3) if ratio is not None else None,
                        "pinching": pinching,
                        "cursor": [round(cursor[0], 4), round(cursor[1], 4)] if cursor else None,
                        "drag_steps": drag_steps,
                        "events": events,
                        "metrics": metrics,
                    }
                    jpeg = None
                    if self.video_wanted():
                        ok, buf = cv2.imencode(".jpg", cv2.flip(frame, 1),
                                               [cv2.IMWRITE_JPEG_QUALITY, self.args.jpeg_quality])
                        if ok:
                            jpeg = buf.tobytes()
                    if events and self.args.verbose:
                        log.info("gestos: %s", events)
                    self.loop.call_soon_threadsafe(self.publish, state, jpeg)
            finally:
                grabber.stop()
                cap.release()

    # ---------- WebSocket (loop asyncio) ----------

    def publish(self, state, jpeg):
        for client in list(self.clients):
            client.push_state(state, jpeg)

    def config_message(self):
        with self.lock:
            cfg = {key: round(getattr(self.config, key), 3) for key in EDITABLE}
        return json.dumps({"t": "config", "config": cfg})

    def apply_config(self, msg):
        with self.lock:
            for key, (lo, hi) in EDITABLE.items():
                if key in msg:
                    try:
                        setattr(self.config, key, min(hi, max(lo, float(msg[key]))))
                    except (TypeError, ValueError):
                        return
            if self.config.pinch_off < self.config.pinch_on + MIN_GAP:
                if "pinch_on" in msg and "pinch_off" not in msg:
                    self.config.pinch_off = self.config.pinch_on + MIN_GAP
                else:
                    self.config.pinch_on = self.config.pinch_off - MIN_GAP
            try:
                save_config(self.config)
            except OSError as exc:
                log.warning("não consegui salvar o config.json: %s", exc)
        text = self.config_message()
        for client in list(self.clients):
            client.push_control(text)
        log.info("ajuste da pinça: %s", text)

    async def handler(self, ws):
        client = Client(ws)
        self.clients.add(client)
        pump = asyncio.create_task(client.pump())
        hello = json.loads(self.config_message())
        client.push_control(json.dumps({"t": "hello", "config": hello["config"], "camera": self.camera_info}))
        log.info("interface conectada (%d)", len(self.clients))
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                if not isinstance(msg, dict):
                    continue
                if msg.get("t") == "video":
                    client.video = bool(msg.get("on"))
                elif msg.get("t") == "config":
                    self.apply_config(msg)
        except ConnectionClosed:
            pass
        finally:
            self.clients.discard(client)
            pump.cancel()
            log.info("interface desconectada (%d)", len(self.clients))


async def run(engine):
    engine.loop = asyncio.get_running_loop()
    vision = threading.Thread(target=engine.vision_loop, name="vision", daemon=True)
    vision.start()
    async with serve(engine.handler, engine.args.host, engine.args.port, max_size=65536):
        log.info("WebSocket em ws://%s:%d", engine.args.host, engine.args.port)
        while engine.running:
            await asyncio.sleep(0.5)
    return 1  # só chega aqui se a visão parou: sai com erro pro systemd reiniciar


def parse_args():
    ap = argparse.ArgumentParser(description="hub-server: serviço de gestos")
    ap.add_argument("--host", default="127.0.0.1",
                    help="endereço do WebSocket (padrão 127.0.0.1; 0.0.0.0 abre pra rede, sem senha)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--fourcc", default="", help="formato pedido à câmera, ex.: MJPG ou YUYV")
    ap.add_argument("--rotate", type=int, choices=[0, 90, 180, 270], default=0,
                    help="gira a imagem da câmera (graus, sentido horário); 180 = montada de ponta-cabeça")
    ap.add_argument("--model", type=Path, default=HERE / "hand_landmarker.task")
    ap.add_argument("--jpeg-quality", type=int, default=70)
    ap.add_argument("--verbose", action="store_true", help="mostra cada gesto no log")
    return ap.parse_args()


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    args = parse_args()
    if not args.model.is_file():
        raise SystemExit(f"Modelo não encontrado: {args.model}")
    engine = Engine(args)
    try:
        code = asyncio.run(run(engine))
    except KeyboardInterrupt:
        engine.running = False
        code = 0
    sys.exit(code)


if __name__ == "__main__":
    main()
