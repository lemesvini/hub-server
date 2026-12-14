"""Testes com mídias temporárias. Não acessam a pasta real nem a TV."""
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import media_worker as worker
import screensaver as saver


class ScreensaverTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name) / "originals"
        self.folder.mkdir()
        self.cache = Path(temp.name) / "cache"
        config = patch.multiple(saver, CACHE=self.cache, SCREENSAVER=self.folder)
        config.start()
        self.addCleanup(config.stop)

    def process(self):
        worker.process(self.folder, self.cache, once=True)
        return {item["name"]: item for item in saver.playlist()}

    def test_recursion_and_originals(self):
        photos = self.folder / "férias #1"
        photos.mkdir()
        jpg = photos / "a + b.JPG"
        Image.new("RGB", (30, 50)).save(jpg)
        (photos / "link.jpg").symlink_to(jpg)
        (photos / "loop").symlink_to(self.folder)
        (self.folder / ".oculto.jpg").write_bytes(jpg.read_bytes())
        (photos / "texto.txt").write_text("ok")
        (photos / "vazio.jpg").touch()
        (photos / "errado.jpg").write_bytes(b"invalid")
        with self.assertLogs(level="WARNING"):
            items = self.process()
        self.assertEqual(list(items), ["férias #1/a + b.JPG"])
        item = next(iter(items.values()))
        self.assertIn("f%C3%A9rias%20%231/a%20%2B%20b.JPG?v=", item["url"])
        self.assertNotIn("file", item)

    def test_heic_cache_change_and_removal(self):
        photo = self.folder / "teste.HEIC"
        Image.new("RGB", (2400, 3000), "blue").save(photo)
        original = photo.read_bytes()
        item = self.process()[photo.name]
        cached = self.cache / item["file"]
        with Image.open(cached) as converted:
            self.assertEqual(converted.size, (864, 1080))
            self.assertEqual(converted.format, "JPEG")
        self.assertEqual(photo.read_bytes(), original)
        with patch.object(worker, "prepare", side_effect=AssertionError("cache não reaproveitado")):
            self.process()
        cached.unlink()
        self.process()
        self.assertTrue(cached.exists())
        Image.new("RGB", (400, 310), "green").save(photo)
        updated = self.process()[photo.name]
        self.assertNotEqual(item["url"], updated["url"])
        self.assertFalse(cached.exists())
        photo.unlink()
        self.assertEqual(self.process(), {})
        self.assertFalse((self.cache / updated["file"]).exists())

    def test_orientation_and_animation(self):
        photo = self.folder / "rotated.jpg"
        exif = Image.Exif()
        exif[274] = 6
        frame = Image.new("RGB", (42, 60), "blue")
        frame.save(photo, exif=exif)
        for ext in ("webp", "png", "gif"):
            frame.save(self.folder / ("ani." + ext), save_all=True, duration=100, loop=0,
                       append_images=[Image.new("RGB", (42, 60), "red")])
        items = self.process()
        with Image.open(self.cache / items[photo.name]["file"]) as result:
            self.assertEqual(result.size, (60, 42))
        for ext in ("webp", "png", "gif"):
            animation = items["ani." + ext]
            self.assertEqual(animation["type"], "image/gif")
            result = self.cache / animation["file"] if "file" in animation else self.folder / "ani.gif"
            with Image.open(result) as image:
                self.assertEqual(image.n_frames, 2)

    def test_low_space(self):
        Image.new("RGB", (42, 60)).save(self.folder / "test.bmp")
        Image.new("RGB", (42, 60)).save(self.folder / "ready.jpg")
        with patch.object(worker, "RESERVE", 10**20), self.assertLogs(level="WARNING"):
            self.assertEqual(list(self.process()), ["ready.jpg"])
        self.assertFalse(list(self.cache.glob("*.part.*")))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requer FFmpeg")
    def test_video_and_live_photo(self):
        Image.new("RGB", (42, 60)).save(self.folder / "IMG_01.heic")
        for name in ("IMG_01.MOV", "native.mp4", "another.mkv"):
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=red:s=128x72:d=0.4",
                            "-c:v", "libx264", "-metadata", "com.apple.quicktime.content.identifier=123",
                            "-movflags", "use_metadata_tags", str(self.folder / name)], check=True)
        items = self.process()
        self.assertNotIn("IMG_01.heic", items)
        self.assertTrue(items["IMG_01.MOV"]["live"])
        self.assertEqual(items["another.mkv"]["type"], "video/mp4")
        native = items["native.mp4"]
        self.assertNotIn("file", native)
        self.assertTrue(saver.request_fallback(native["id"], "vp8"))
        (self.folder / "IMG_01.MOV").unlink()
        updated = self.process()
        self.assertIn("IMG_01.heic", updated)
        self.assertEqual(updated["native.mp4"]["type"], "video/webm")
        self.assertFalse(saver.request_fallback(native["id"], "h264"))


if __name__ == "__main__":
    unittest.main()
