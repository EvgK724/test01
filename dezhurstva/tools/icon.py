#!/usr/bin/env python3
"""Экспорт размеров для iPhone и уведомлений из готовой квадратной иконки.

Исходник хранится в icon-512.png. После его замены обновите параметр v в
template.html, manifest.webmanifest и sw.js до указанного значения, затем
соберите index.html. Адрес запуска приложения остаётся прежним.
"""
import hashlib
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent
MASTER = ROOT / "icon-512.png"


def validate(path, size):
    contents = path.read_bytes()
    if (contents[:8] != bytes.fromhex("89504e470d0a1a0a") or
            contents[16:26] != struct.pack(">IIBB", size, size, 8, 2)):
        raise ValueError(f"{path.name} — требуется непрозрачный RGB PNG {size}×{size}")
    return contents


def main():
    revision = hashlib.sha256(validate(MASTER, 512)).hexdigest()[:8]
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        for size in (180, 192):
            out = Path(tmp) / f"icon-{size}.png"
            if shutil.which("sips"):
                args = ["sips", "-z", str(size), str(size), MASTER, "--out", out]
            elif shutil.which("magick"):
                args = ["magick", MASTER, "-resize", f"{size}x{size}", "-strip", f"PNG24:{out}"]
            else:
                raise SystemExit("Нужна утилита sips (macOS) или ImageMagick 7.")
            subprocess.run(args, check=True, stdout=subprocess.DEVNULL)
            validate(out, size)
        for out in Path(tmp).glob("icon-*.png"):
            out.replace(ROOT / out.name)
    print(f"icon-180.png, icon-192.png · ?v={revision}")


if __name__ == "__main__":
    main()
