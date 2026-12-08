#!/usr/bin/env python3
"""Generates the 24 original demo images used by the gallery (no third-party photos).

Soft colour fields and blurred light, 1200x1500, WebP. Deterministic: same seed, same files.
"""
import os, random
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "demo-photos")
PALETTES = [
    [(46, 58, 72), (196, 160, 122), (236, 222, 204)],
    [(34, 49, 44), (122, 150, 120), (226, 230, 214)],
    [(70, 44, 40), (198, 128, 98), (242, 214, 190)],
    [(28, 36, 58), (96, 120, 168), (210, 218, 236)],
    [(60, 52, 40), (176, 150, 96), (238, 230, 206)],
    [(48, 40, 56), (150, 118, 150), (230, 218, 228)],
]

def make(n: int) -> Image.Image:
    rnd = random.Random(n * 7919)
    dark, mid, light = PALETTES[n % len(PALETTES)]
    w, h = 1200, 1500
    img = Image.new("RGB", (w, h), dark)
    side = max(w, h)
    grad = Image.linear_gradient("L").resize((side, side)).rotate(rnd.choice([0, 90, 180, 270]))
    grad = grad.crop(((side - w) // 2, (side - h) // 2, (side - w) // 2 + w, (side - h) // 2 + h))
    img = Image.composite(Image.new("RGB", (w, h), mid), img, grad)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(rnd.randint(5, 9)):
        r = rnd.randint(80, 360)
        x, y = rnd.randint(-100, w + 100), rnd.randint(-100, h + 100)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(*light, rnd.randint(40, 120)))
    layer = layer.filter(ImageFilter.GaussianBlur(rnd.randint(40, 90)))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    return img.filter(ImageFilter.GaussianBlur(2))

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in range(1, 25):
        make(n).save(os.path.join(OUT, f"photo-{n:02d}.webp"), "WEBP", quality=78)
    print(f"wrote 24 images to {OUT}")
