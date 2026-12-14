"""
hub-server / engine: leitura da câmera e regra da pinça.

Escrito pro hub-server (não vem de nenhuma doc). É a mesma lógica da versão 2
do bench_hands.py, separada pra ser usada pelo hub_engine.py:
- LatestFrame: lê a câmera numa thread e guarda só o quadro mais recente.
- PinchTracker: transforma os pontos da mão em gestos (pinça, selecionar,
  scroll em passos, cancelamento quando a mão some).
"""
import math
import threading
import time
from dataclasses import asdict, dataclass

import cv2

# graus -> código do cv2.rotate (sentido horário)
ROTATIONS = {
    0: None,
    90: cv2.ROTATE_90_CLOCKWISE,
    180: cv2.ROTATE_180,
    270: cv2.ROTATE_90_COUNTERCLOCKWISE,
}

# Índices dos 21 pontos da mão (modelo de landmarks do MediaPipe)
WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_MCP = 0, 4, 8, 9


@dataclass
class PinchConfig:
    pinch_on: float = 0.30       # razão abaixo da qual a pinça fecha
    pinch_off: float = 0.45      # razão acima da qual a pinça solta
    confirm: int = 2             # quadros seguidos pra mudar de estado
    lost_grace_ms: float = 200   # quanto tempo a mão pode sumir sem cancelar a pinça
    drag: float = 0.08           # fração da largura da imagem que vale um passo de scroll

    def to_dict(self):
        return asdict(self)


def _dist(a, b):
    return math.hypot(a.x - b.x, a.y - b.y)


def pinch_ratio(lm):
    """Distância polegar–indicador dividida pelo tamanho da mão (punho até a
    base do dedo médio), pra não depender da distância até a câmera."""
    size = _dist(lm[WRIST], lm[MIDDLE_MCP])
    if size <= 1e-6:
        return None
    return _dist(lm[THUMB_TIP], lm[INDEX_TIP]) / size


class PinchTracker:
    """Máquina de estados da pinça. As coordenadas que saem daqui (cursor) já
    estão espelhadas: x = 0 é a esquerda de quem está de frente pra câmera."""

    def __init__(self, config: PinchConfig):
        self.config = config
        self.pinching = False
        self.ratio = None
        self.cursor = None          # (x, y) normalizado, espelhado
        self.drag_steps = 0
        self._moved = False         # se houve algum passo de scroll nesta pinça
        self._closed = 0
        self._open = 0
        self._start_x = 0.0
        self._lost_since = None

    def update(self, lm, now):
        """lm = lista de 21 pontos (ou None se não há mão). Devolve eventos."""
        cfg = self.config
        events = []
        if lm is None:
            self.ratio = None
            self.cursor = None
            self._closed = self._open = 0
            if self.pinching:
                if self._lost_since is None:
                    self._lost_since = now
                elif (now - self._lost_since) * 1000 > cfg.lost_grace_ms:
                    self.pinching = False
                    self._lost_since = None
                    self.drag_steps = 0
                    events.append({"type": "cancel"})
            return events

        self._lost_since = None
        ratio = pinch_ratio(lm)
        self.ratio = ratio
        mid_x = (lm[THUMB_TIP].x + lm[INDEX_TIP].x) / 2
        mid_y = (lm[THUMB_TIP].y + lm[INDEX_TIP].y) / 2
        self.cursor = (1.0 - mid_x, mid_y)
        if ratio is None:
            return events

        if ratio < cfg.pinch_on:
            self._closed, self._open = self._closed + 1, 0
        elif ratio > cfg.pinch_off:
            self._open, self._closed = self._open + 1, 0
        else:
            self._closed = self._open = 0

        px = self.cursor[0]
        if not self.pinching and self._closed >= cfg.confirm:
            self.pinching = True
            self._start_x = px
            self.drag_steps = 0
            self._moved = False
            events.append({"type": "pinch_down"})
        elif self.pinching:
            step = int((px - self._start_x) / cfg.drag)
            if step != self.drag_steps:
                direction = 1 if step > self.drag_steps else -1
                # um evento por passo, mesmo que a mão pule mais de um de uma vez
                for _ in range(abs(step - self.drag_steps)):
                    events.append({"type": "scroll", "dir": direction})
                self.drag_steps = step
                self._moved = True
            if self._open >= cfg.confirm:
                self.pinching = False
                # arrastou e voltou pro lugar continua sendo arrasto, não seleção
                if self._moved:
                    events.append({"type": "drag_end", "steps": self.drag_steps})
                else:
                    events.append({"type": "select"})
                self.drag_steps = 0
                self._moved = False
        return events


class LatestFrame:
    """Lê a câmera sem parar numa thread e guarda só o quadro mais recente.
    `rotate` (0, 90, 180 ou 270 graus, sentido horário) corrige câmera montada
    girada; a rotação é feita aqui, antes do reconhecimento."""

    def __init__(self, cap, rotate=0):
        self.cap = cap
        self.rotate_code = ROTATIONS[rotate]
        self.cond = threading.Condition()
        self.frame = None
        self.seq = 0
        self.ts = 0.0
        self.ok = True
        self.running = True
        self.captured = 0
        self.thread = threading.Thread(target=self._run, name="camera", daemon=True)

    def start(self):
        self.thread.start()
        return self

    def _run(self):
        while self.running:
            ok, frame = self.cap.read()
            ts = time.monotonic()
            if ok and self.rotate_code is not None:
                frame = cv2.rotate(frame, self.rotate_code)
            with self.cond:
                if not ok:
                    self.ok = False
                    self.cond.notify_all()
                    return
                self.frame, self.seq, self.ts = frame, self.seq + 1, ts
                self.captured += 1
                self.cond.notify_all()

    def next_after(self, last_seq, timeout=1.0):
        """Espera um quadro mais novo que last_seq e devolve (quadro, seq, horário)."""
        with self.cond:
            self.cond.wait_for(lambda: self.seq != last_seq or not self.ok, timeout)
            if not self.ok or self.seq == last_seq:
                return None, last_seq, 0.0
            return self.frame, self.seq, self.ts

    def stop(self):
        self.running = False
        if self.thread.is_alive():
            self.thread.join(timeout=2)
