"""Prepara a pasta do screensaver fora do processo HTTP e do engine de gestos."""
import argparse
import json
import logging
import os
import re
import shutil
import subprocess
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from screensaver import CACHE, PHOTOS, RAW, SCREENSAVER, discover, identity, original, read_index

register_heif_opener()
WIDTH = int(os.getenv("SAVER_WIDTH", "1920"))
HEIGHT = int(os.getenv("SAVER_HEIGHT", "1080"))
CODEC = os.getenv("SAVER_CODEC", "h264")
PROFILE = ("v1", WIDTH, HEIGHT, CODEC)
RESERVE = int(os.getenv("SAVER_RESERVE_MB", "1024")) * 1024 ** 2
SCAN_SECONDS = 15
CODECS = {"h264": ["libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart"],
          "vp8": ["libvpx", "-deadline", "realtime", "-cpu-used", "5", "-b:v", "3M"],
          "vp9": ["libvpx-vp9", "-deadline", "realtime", "-cpu-used", "5", "-b:v", "2M"]}
GENERATED = re.compile(r"[a-f0-9]{64}\.(?:jpg|gif|mp4|webm|vp8|vp9|h264|part\.\w+)")


class LowSpace(Exception):
    pass


def check_space(cache):
    if shutil.disk_usage(cache).free < RESERVE:
        raise LowSpace("espaço livre abaixo da reserva")


def run(command, cache, timeout):
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
        start = time.monotonic()
        try:
            while True:
                try:
                    output, error = process.communicate(timeout=2)
                    break
                except subprocess.TimeoutExpired:
                    check_space(cache)
                    if time.monotonic() - start > timeout:
                        raise ValueError("tempo de conversão esgotado")
        finally:
            if process.poll() is None:
                process.kill()
        if process.returncode:
            raise ValueError(error.decode(errors="replace")[-300:] or "falha no conversor")
        return output


def video_info(path, cache):
    data = json.loads(run([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-select_streams", "V:0",
        "-show_entries", "stream=codec_name,width,height,pix_fmt:format_tags=com.apple.quicktime.content.identifier",
        "-of", "json", str(path)], cache, 30))
    if not data.get("streams"):
        raise ValueError("sem faixa de vídeo")
    stream = data["streams"][0]
    codec = stream.get("codec_name")
    ext = path.suffix.lower()
    live = ext == ".mov" and bool(data.get("format", {}).get("tags", {}).get("com.apple.quicktime.content.identifier"))
    fits = max(stream["width"], stream["height"]) <= max(WIDTH, HEIGHT) and \
        min(stream["width"], stream["height"]) <= min(WIDTH, HEIGHT)
    if fits and stream.get("pix_fmt") in ("yuv420p", "yuvj420p"):
        if codec == "h264" and ext in (".mp4", ".m4v"):
            return "video/mp4", live
        if codec in ("vp8", "vp9") and ext == ".webm":
            return "video/webm", live
    return None, live


def transcode(path, dest, codec):
    scale = (f"scale=w='min({WIDTH},iw)':h='min({HEIGHT},ih)':"
             "force_original_aspect_ratio=decrease:force_divisible_by=2")
    run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file",
         "-threads", "1", "-filter_threads", "1", "-i", str(path), "-map", "0:V:0",
         "-an", "-sn", "-dn", "-map_metadata", "-1", "-vf", scale, "-pix_fmt", "yuv420p",
         "-c:v", *CODECS[codec], "-threads", "1", str(dest)], dest.parent, 6 * 3600)


def open_photo(path):
    if path.suffix.lower()[1:] in RAW:
        import rawpy
        with rawpy.imread(str(path)) as raw:
            return Image.fromarray(raw.postprocess(half_size=True, use_camera_wb=True))
    return Image.open(path)


def save_animation(image, dest):
    # Pillow compõe quadros parciais de WebP e APNG antes da redução.
    frames, durations = [], []
    pixels = 0
    for i in range(int(bool(image.info.get("default_image"))), image.n_frames):
        image.seek(i)
        frame = image.convert("RGBA")
        frame.thumbnail((WIDTH, HEIGHT))
        pixels += frame.width * frame.height
        if pixels > 40_000_000:
            return False  # animações enormes usam o primeiro quadro
        frames.append(frame)
        durations.append(max(20, int(image.info.get("duration", 100))))
    frames[0].save(dest, save_all=True, append_images=frames[1:], duration=durations, loop=0, disposal=2)
    return True


def photo(path, cache, key):
    try:
        image = open_photo(path)
    except UnidentifiedImageError:
        # Alguns builds do FFmpeg oferecem decodificadores adicionais, como JPEG XL.
        dest = cache / (key + ".part.jpg")
        check_space(cache)
        run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file",
             "-threads", "1", "-i", str(path), "-frames:v", "1", "-vf",
             f"scale='min(iw,{WIDTH})':'min(ih,{HEIGHT})':force_original_aspect_ratio=decrease",
             "-q:v", "3", str(dest)], cache, 60)
        return "image/jpeg", dest
    with image:
        if image.format == "GIF" and getattr(image, "is_animated", False):
            return "image/gif", None
        if image.format in ("WEBP", "PNG") and getattr(image, "is_animated", False):
            check_space(cache)
            dest = cache / (key + ".part.gif")
            if save_animation(image, dest):
                return "image/gif", dest
            image.seek(0)
        elif (image.format in ("JPEG", "PNG") and image.width <= WIDTH and image.height <= HEIGHT
              and image.getexif().get(274, 1) == 1 and image.mode in ("L", "RGB", "RGBA")):
            image.load()
            return Image.MIME[image.format], None
        check_space(cache)
        image.draft("RGB", (WIDTH, HEIGHT))
        image = ImageOps.exif_transpose(image)
        image.thumbnail((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
        dest = cache / (key + ".part.jpg")
        image.convert("RGB").save(dest, quality=85)
        return "image/jpeg", dest


def prepare(folder, cache, name, key, fallback=None, convert=False):
    path = folder / name
    item = {"name": name, "id": key}
    try:
        if path.suffix.lower()[1:] in PHOTOS:
            mime, dest = photo(path, cache, key)
        else:
            mime, item["live"] = video_info(path, cache)
            dest = None
            if fallback or not mime:
                if not convert:
                    return dict(item, pending=True)
                check_space(cache)
                codec = fallback or CODEC
                ext = ".mp4" if codec == "h264" else ".webm"
                dest = cache / (key + ".part" + ext)
                transcode(path, dest, codec)
                mime = "video/mp4" if ext == ".mp4" else "video/webm"
                item.update(codec=codec, fallback=bool(fallback))
        if key != identity(name, path.stat(), PROFILE):
            return None
        if dest:
            if not dest.stat().st_size:
                raise ValueError("saída vazia")
            check_space(cache)
            item["file"] = key + dest.suffix
            dest.replace(cache / item["file"])
            url = "/media/.cache/screensaver/" + item["file"]
        else:
            url = original(name, key)
        return dict(item, url=url, type=mime)
    except Exception as exc:
        logging.warning("%s: %s", name, exc)
        # Evita processar o mesmo arquivo inválido a cada passagem.
        retry = time.time() + (60 if isinstance(exc, LowSpace) else 3600)
        return dict(item, retry=retry)
    finally:
        for suffix in ("jpg", "gif", "mp4", "webm"):
            (cache / f"{key}.part.{suffix}").unlink(missing_ok=True)


def publish(cache, index):
    temp = cache / "index.tmp"
    temp.write_text(json.dumps(index, ensure_ascii=True))
    temp.replace(cache / "index.json")


def scan(folder, cache, index, active=None, once=False):
    files = {identity(name, stat, PROFILE): (name, stat) for name, stat in discover(folder)}
    for key in list(index):
        if key not in files:
            del index[key]
    cached = {file.name for file in cache.iterdir() if GENERATED.fullmatch(file.name)}
    jobs = []
    for key, (name, stat) in files.items():
        if key == active:
            continue
        item = index.get(key, {})
        fallback = next((c for c in CODECS if key + "." + c in cached), None)
        if "url" in item and (not fallback or item.get("fallback")):
            if "file" not in item or item["file"] in cached:
                continue
        if item.get("retry", 0) > time.time():
            continue
        if not once and time.time() - min(stat.st_mtime, stat.st_ctime) < 3:
            continue
        jobs.append((name, key, fallback, bool(item.get("pending") or fallback)))
    # Os originais nunca entram na limpeza. Só removemos nomes gerados pelo serviço.
    for filename in cached:
        key = filename[:64]
        if key == active:
            continue
        item = index.get(key, {})
        obsolete = item.get("fallback") and filename.endswith((".mp4", ".webm")) and filename != item["file"]
        if key not in files or obsolete:
            (cache / filename).unlink(missing_ok=True)
    return deque(sorted(jobs, key=lambda job: job[3]))


def process(folder, cache, once=False):
    folder.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    index = read_index(cache) or {}
    for part in cache.glob("*.part.*"):
        if GENERATED.fullmatch(part.name):
            part.unlink()
    with ThreadPoolExecutor(max_workers=1) as executor:
        jobs = []
        dirty = True
        next_scan = next_publish = 0
        task = key = None
        while True:
            now = time.monotonic()
            if now >= next_scan:
                previous = len(index)
                jobs = scan(folder, cache, index, key, once)
                dirty |= previous != len(index)
                next_scan = float("inf") if once else now + SCAN_SECONDS
            if dirty and (now >= next_publish or not jobs):
                publish(cache, index)
                dirty = False
                next_publish = now + 2
            if task is None:
                if not jobs:
                    if once:
                        return
                    time.sleep(max(0, next_scan - time.monotonic()))
                    continue
                name, key, fallback, convert = jobs.popleft()
                task = executor.submit(prepare, folder, cache, name, key, fallback, convert)
            try:
                item = task.result(timeout=1)
            except TimeoutError:
                continue
            if item:
                index[key] = item
                dirty = True
                if item.get("pending"):
                    jobs.append((name, key, fallback, True))
            task = key = None


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true", help="processa o lote atual e sai")
    args = parser.parse_args()
    if CODEC not in CODECS:
        parser.error("SAVER_CODEC deve ser h264, vp8 ou vp9")
    process(SCREENSAVER, CACHE, args.once)
