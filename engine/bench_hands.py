#!/usr/bin/env python3
"""
hub-server / engine: teste de reconhecimento de mão no vinicius-server (versão 2).

Mede a taxa real da câmera, o tempo de inferência do MediaPipe Hand Landmarker
e a latência entre a captura do quadro e o resultado. Também testa a pinça
(polegar + indicador): pinçar e soltar = selecionar, pinçar e arrastar pros
lados = scroll. Roda sem tela; tudo sai no terminal.

De onde vem cada parte:
- Uso do MediaPipe (HandLandmarkerOptions, modo VIDEO, mp.Image em SRGB,
  detect_for_video com timestamp sempre crescente, landmarks 0/4/8/9):
  guia oficial "Hand landmark detection guide for Python" (Google AI Edge).
- Captura com OpenCV (VideoCapture com backend V4L2, cvtColor de BGR pra RGB):
  uso padrão do OpenCV.
- Escrito pra este teste, não vem de nenhuma doc: a leitura da câmera numa
  thread separada guardando só o quadro mais recente, a medição de tempos, a
  regra da pinça (limiares com histerese, confirmação por quadros seguidos,
  tolerância quando a mão some), o scroll em passos e a foto de enquadramento.

Mudanças da versão 1:
- A versão 1 lia a câmera e rodava o modelo em sequência, com buffer de 1
  quadro. Enquanto o modelo rodava, a câmera não tinha onde gravar, e cada
  leitura esperava um quadro novo inteiro: o loop ficava em ~15 fps.
  Agora a câmera é lida numa thread própria.
- Limiares da pinça 0.30/0.45 (antes 0.25/0.40), medidos nos primeiros testes.
- A pinça só fecha ou solta depois de 2 quadros seguidos, e só é cancelada se a
  mão sumir por mais de 200 ms.
"""
import argparse
import math
import os
import statistics
import threading
import time

import cv2
import mediapipe as mp

BaseOptions = mp.tasks.BaseOptions
HandLandmarker = mp.tasks.vision.HandLandmarker
HandLandmarkerOptions = mp.tasks.vision.HandLandmarkerOptions
RunningMode = mp.tasks.vision.RunningMode

# Índices dos 21 pontos da mão (modelo de landmarks do MediaPipe)
WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_MCP = 0, 4, 8, 9

WARMUP_FRAMES = 10  # primeiros quadros processados ficam fora do resumo


def dist(a, b):
    return math.hypot(a.x - b.x, a.y - b.y)


def pinch_ratio(lm):
    """Distância polegar–indicador dividida pelo tamanho da mão (punho até a base
    do dedo médio). Assim o valor quase não muda com a mão mais perto ou mais
    longe da câmera."""
    size = dist(lm[WRIST], lm[MIDDLE_MCP])
    if size <= 1e-6:
        return None
    return dist(lm[THUMB_TIP], lm[INDEX_TIP]) / size


def pct(values, p):
    if not values:
        return float("nan")
    s = sorted(values)
    return s[min(len(s) - 1, max(0, round(p / 100 * (len(s) - 1))))]


def draw_hand(frame, lm):
    h, w = frame.shape[:2]
    for i, p in enumerate(lm):
        color = (0, 0, 255) if i in (THUMB_TIP, INDEX_TIP) else (0, 255, 0)
        cv2.circle(frame, (int(p.x * w), int(p.y * h)), 4, color, -1)
    return frame


class LatestFrame:
    """Lê a câmera sem parar numa thread e guarda só o quadro mais recente.
    Quem processa sempre pega o quadro mais novo, sem fila acumulando atraso."""

    def __init__(self, cap, rotate=0):
        self.cap = cap
        self.rotate_code = {0: None, 90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180,
                            270: cv2.ROTATE_90_COUNTERCLOCKWISE}[rotate]
        self.cond = threading.Condition()
        self.frame = None
        self.seq = 0
        self.ts = 0.0
        self.ok = True
        self.running = True
        self.captured = 0
        self.thread = threading.Thread(target=self._run, daemon=True)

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
        self.thread.join(timeout=2)


def parse_args():
    ap = argparse.ArgumentParser(description="Teste do Hand Landmarker na webcam do servidor (v2)")
    ap.add_argument("--model", default="hand_landmarker.task", help="arquivo .task do modelo")
    ap.add_argument("--camera", type=int, default=0, help="índice da câmera (0 = /dev/video0)")
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--fourcc", default="",
                    help="formato pedido à câmera, ex.: MJPG ou YUYV (padrão: o do driver)")
    ap.add_argument("--rotate", type=int, choices=[0, 90, 180, 270], default=0,
                    help="gira a imagem da câmera (graus, sentido horário); 180 = montada de ponta-cabeça")
    ap.add_argument("--seconds", type=float, default=30, help="duração do teste")
    ap.add_argument("--pinch-on", type=float, default=0.30,
                    help="razão abaixo da qual a pinça fecha (padrão 0.30)")
    ap.add_argument("--pinch-off", type=float, default=0.45,
                    help="razão acima da qual a pinça solta (padrão 0.45)")
    ap.add_argument("--confirm", type=int, default=2,
                    help="quadros seguidos pra confirmar que a pinça fechou ou soltou (padrão 2)")
    ap.add_argument("--lost-grace-ms", type=float, default=200,
                    help="por quanto tempo a mão pode sumir sem cancelar a pinça (padrão 200 ms)")
    ap.add_argument("--drag", type=float, default=0.08,
                    help="deslocamento horizontal, em fração da largura da imagem, "
                         "que conta como um passo de scroll (padrão 0.08)")
    ap.add_argument("--snapshot", default="",
                    help="salva um JPG com os pontos da mão, pra conferir o enquadramento")
    return ap.parse_args()


def main():
    args = parse_args()
    if not os.path.isfile(args.model):
        raise SystemExit(f"Modelo não encontrado: {args.model} (baixe o hand_landmarker.task primeiro).")

    cap = cv2.VideoCapture(args.camera, cv2.CAP_V4L2)
    if not cap.isOpened():
        raise SystemExit(f"Não consegui abrir a câmera {args.camera} (/dev/video{args.camera}).")
    if args.fourcc:
        cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*args.fourcc[:4].ljust(4)))
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)
    fourcc = int(cap.get(cv2.CAP_PROP_FOURCC))
    fourcc_txt = "".join(chr((fourcc >> 8 * i) & 0xFF) for i in range(4)).strip() or "?"
    print(f"Câmera: {int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))}x{int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))}, "
          f"formato {fourcc_txt}, {cap.get(cv2.CAP_PROP_FPS):.0f} fps segundo o driver")

    options = HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=args.model),
        running_mode=RunningMode.VIDEO,
        num_hands=1,
    )

    infer_ms, latency_ms = [], []
    processed = hand_frames = 0
    pinching = False
    closed_streak = open_streak = 0
    pinch_start_x = 0.0
    last_tick = 0
    moved = False
    lost_since = None
    clicks = drags = cancels = 0
    last_ts = -1
    snapshot_saved = False
    last_frame = None
    last_ratio = None

    win_processed = win_hand = 0
    win_infer, win_lat = [], []
    win_captured_start = 0

    grabber = LatestFrame(cap, args.rotate)
    seq = 0
    measure_t = None          # início da medição, depois do aquecimento
    measure_captured = 0
    measured = 0
    t_start = time.monotonic()

    try:
        with HandLandmarker.create_from_options(options) as landmarker:
            grabber.start()  # a câmera só começa depois que o modelo carregou
            t_start = time.monotonic()
            next_report = t_start + 1.0
            print(f"Rodando por {args.seconds:.0f} s. Mostre a mão pra câmera e teste a pinça. "
                  f"Ctrl+C encerra antes.\n")
            while time.monotonic() - t_start < args.seconds:
                frame, seq, frame_ts = grabber.next_after(seq)
                if frame is None:
                    if not grabber.ok:
                        print("Falha ao ler quadro da câmera.")
                        break
                    continue
                last_frame = frame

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

                processed += 1
                win_processed += 1
                inf = (t1 - t0) * 1000
                lat = (now - frame_ts) * 1000
                win_infer.append(inf)
                win_lat.append(lat)
                if processed == WARMUP_FRAMES:
                    measure_t, measure_captured = now, grabber.captured
                elif processed > WARMUP_FRAMES:
                    measured += 1
                    infer_ms.append(inf)
                    latency_ms.append(lat)
                elapsed = now - t_start

                if result.hand_landmarks:
                    lost_since = None
                    hand_frames += 1
                    win_hand += 1
                    lm = result.hand_landmarks[0]
                    ratio = pinch_ratio(lm)
                    last_ratio = ratio
                    # Ponto da pinça = meio do caminho entre polegar e indicador.
                    # x espelhado: a câmera fica de frente pra você, então a sua
                    # direita aparece à esquerda da imagem.
                    px = 1.0 - (lm[THUMB_TIP].x + lm[INDEX_TIP].x) / 2

                    if ratio is not None:
                        if ratio < args.pinch_on:
                            closed_streak, open_streak = closed_streak + 1, 0
                        elif ratio > args.pinch_off:
                            open_streak, closed_streak = open_streak + 1, 0
                        else:
                            closed_streak = open_streak = 0

                        if not pinching and closed_streak >= args.confirm:
                            pinching, pinch_start_x, last_tick, moved = True, px, 0, False
                            print(f"  [{elapsed:5.1f}s] pinça fechou (razão {ratio:.2f})")
                        elif pinching:
                            tick = int((px - pinch_start_x) / args.drag)
                            if tick != last_tick:
                                arrow = "→" if tick > last_tick else "←"
                                print(f"  [{elapsed:5.1f}s] scroll {arrow} (passo {tick:+d})")
                                last_tick = tick
                                moved = True
                            if open_streak >= args.confirm:
                                pinching = False
                                if not moved:  # arrastou e voltou continua sendo arrasto
                                    clicks += 1
                                    print(f"  [{elapsed:5.1f}s] soltou: SELECIONAR")
                                else:
                                    drags += 1
                                    print(f"  [{elapsed:5.1f}s] soltou: fim do arrasto ({last_tick:+d} passos)")

                    if args.snapshot and not snapshot_saved:
                        cv2.imwrite(args.snapshot, draw_hand(frame.copy(), lm))
                        snapshot_saved = True
                        print(f"  [{elapsed:5.1f}s] foto salva em {args.snapshot}")
                else:
                    last_ratio = None
                    closed_streak = open_streak = 0
                    if pinching:
                        if lost_since is None:
                            lost_since = now
                        elif (now - lost_since) * 1000 > args.lost_grace_ms:
                            pinching = False
                            cancels += 1
                            lost_since = None
                            print(f"  [{elapsed:5.1f}s] mão sumiu por mais de "
                                  f"{args.lost_grace_ms:.0f} ms, pinça cancelada")

                if now >= next_report:
                    captured_now = grabber.captured
                    cam_fps = captured_now - win_captured_start
                    win_captured_start = captured_now
                    ratio_txt = f"{last_ratio:.2f}" if last_ratio is not None else "  - "
                    print(f"[{elapsed:5.1f}s] câmera {cam_fps:3d} fps | processados {win_processed:3d} | "
                          f"inferência {statistics.fmean(win_infer):5.1f} ms | "
                          f"latência {statistics.fmean(win_lat):5.1f} ms | "
                          f"mão {100 * win_hand / max(win_processed, 1):3.0f}% | razão {ratio_txt}")
                    win_processed = win_hand = 0
                    win_infer, win_lat = [], []
                    next_report = now + 1.0
    except KeyboardInterrupt:
        print("\nEncerrado pelo Ctrl+C.")
    finally:
        if grabber.thread.is_alive():
            grabber.stop()
        cap.release()

    t_end = time.monotonic()
    total = t_end - t_start
    if args.snapshot and not snapshot_saved and last_frame is not None:
        cv2.imwrite(args.snapshot, last_frame)
        print(f"Nenhuma mão detectada; salvei o último quadro em {args.snapshot}")

    print(f"\nResumo ({total:.1f} s, sem os {WARMUP_FRAMES} primeiros quadros nas médias)")
    if measure_t is not None and t_end > measure_t:
        span = t_end - measure_t
        print(f"  Câmera entregou:      {(grabber.captured - measure_captured) / span:5.1f} quadros/s")
        print(f"  Quadros processados:  {measured / span:5.1f} por segundo")
    if infer_ms:
        print(f"  Inferência:           média {statistics.fmean(infer_ms):.1f} ms | "
              f"mediana {statistics.median(infer_ms):.1f} | p95 {pct(infer_ms, 95):.1f} | "
              f"máx {max(infer_ms):.1f}")
        print(f"  Latência (captura até resultado): média {statistics.fmean(latency_ms):.1f} ms | "
              f"p95 {pct(latency_ms, 95):.1f}")
    print(f"  Quadros com mão:      {100 * hand_frames / max(processed, 1):.0f}%")
    print(f"  Pinças: {clicks} seleções, {drags} arrastos, {cancels} canceladas")
    print(f"  Carga do sistema (1 min): {os.getloadavg()[0]:.2f} em {os.cpu_count()} threads")


if __name__ == "__main__":
    main()
