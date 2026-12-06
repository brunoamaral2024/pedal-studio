import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "..", "icons")
os.makedirs(OUT, exist_ok=True)

def gradient(size, top, bottom):
    img = Image.new("RGB", (size, size), top)
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (size, y)], fill=c)
    return img

def make(size, path, maskable=False):
    top = (183, 140, 255)
    bottom = (108, 61, 226)
    img = gradient(size, top, bottom).convert("RGBA")

    draw = ImageDraw.Draw(img)
    scale = size / 512
    # cantos arredondados (maskable = quadrado cheio)
    if not maskable:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(96 * scale), fill=255)
        img.putalpha(mask)

    # "PS" centralizado, com ajuste para a zona segura do maskable
    font_size = int((150 if maskable else 200) * scale)
    try:
        font = ImageFont.load_default(size=font_size)
    except TypeError:
        font = ImageFont.load_default()

    text = "PS"
    box = draw.textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    draw.text(((size - tw) / 2 - box[0], (size - th) / 2 - box[1]), text, font=font, fill=(18, 8, 32, 255))

    # barra inferior (sugere footswitch)
    bar_h = int(18 * scale)
    draw.rounded_rectangle(
        [size * 0.3, size * 0.78, size * 0.7, size * 0.78 + bar_h],
        radius=bar_h // 2,
        fill=(18, 8, 32, 200),
    )

    img.save(path, "PNG", optimize=True)
    print("wrote", path, size)

make(192, os.path.join(OUT, "icon-192.png"))
make(512, os.path.join(OUT, "icon-512.png"))
make(512, os.path.join(OUT, "icon-maskable-512.png"), maskable=True)
