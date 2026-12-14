"""Catálogo do screensaver. A interface HTTP só precisa da biblioteca padrão."""
import hashlib
import json
import mimetypes
import os
import stat as filemode
from pathlib import Path
from urllib.parse import quote

MEDIA = Path(__file__).resolve().parents[1] / "media"
SCREENSAVER = MEDIA / "screensaver"
CACHE = MEDIA / ".cache" / "screensaver"
RAW = set("dng cr2 cr3 crw nef nrw arw sr2 raf rw2 orf pef srw".split())
PHOTOS = RAW | set("jpg jpeg jpe jfif png bmp tif tiff heic heif hif avif webp gif apng jxl".split())
VIDEOS = set("mp4 m4v mov webm mkv ogv avi mpg mpeg wmv flv 3gp 3g2 mts m2ts ts vob asf mxf divx".split())


def discover(folder):
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and not (Path(root) / d).is_symlink())
        for filename in sorted(files):
            path = Path(root) / filename
            ext = path.suffix.lower()[1:]
            if filename.startswith(".") or (ext not in PHOTOS and ext not in VIDEOS) or path.is_symlink():
                continue
            try:
                stat = path.stat()
                if filemode.S_ISREG(stat.st_mode) and stat.st_size:
                    yield path.relative_to(folder).as_posix(), stat
            except OSError:
                continue  # arquivo removido durante a varredura


def identity(name, stat, profile):
    stamp = (name, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns, profile)
    return hashlib.sha256(repr(stamp).encode()).hexdigest()


def original(name, key):
    return "/media/screensaver/" + quote(name) + "?v=" + key


def read_index(cache):
    try:
        return json.loads((cache / "index.json").read_text())
    except (OSError, ValueError):
        return None


def playlist():
    index = read_index(CACHE)
    if index is None:
        # Instalações sem o serviço de conversão continuam tocando mídia nativa.
        return [{"name": name, "url": original(name, identity(name, stat, "")),
                 "type": mimetypes.guess_type(name)[0] or "video/mp4"}
                for name, stat in discover(SCREENSAVER)
                if Path(name).suffix.lower() in {".jpg", ".jpeg", ".png", ".gif", ".webp",
                                                 ".mp4", ".m4v", ".mov", ".webm", ".mkv", ".ogv"}]
    ready = [item for item in index.values() if "url" in item]
    # A foto continua disponível enquanto o MOV de uma Live Photo é preparado.
    live = {str(Path(item["name"]).with_suffix("")).casefold() for item in ready if item.get("live")}
    return [item for item in ready if not (item["type"].startswith("image/") and
            str(Path(item["name"]).with_suffix("")).casefold() in live)]


def request_fallback(key, codec):
    # Apenas um segundo formato por arquivo, mesmo se o navegador repetir o erro.
    item = (read_index(CACHE) or {}).get(key, {})
    if not item.get("type", "").startswith("video/") or item.get("fallback"):
        return False
    (CACHE / (key + "." + codec)).touch()
    return True
