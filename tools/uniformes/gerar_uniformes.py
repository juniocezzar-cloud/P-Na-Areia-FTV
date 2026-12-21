"""
Gera as texturas dos uniformes estampados (camisa e short) em public/assets/uniformes/.
Uso: python3 tools/uniformes/gerar_uniformes.py [pasta_saida]

O atlas segue o UV "kit" criado por tools/blender/build_player_glb.py:
  camisa 1024x1024: frente nas colunas 0-511, costas 512-1023; tronco nas linhas 0-717
    (linha = (1,56 - z) * 1024, com z a altura em metros; 0,5 m de largura em 512 px);
    mangas nas linhas 737-1023 (esquerda do jogador 0-511, direita 512-1023).
  short 1024x512: frente nas colunas 0-511, costas 512-1023 (linha 0 = cós, 511 = barra).
Desenhos inspirados nos uniformes do Pé na Areia; só a marca Pé na Areia entra nas estampas.
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "../../public/assets/uniformes")
FONT_BOLD = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"
FONT_SEMI = "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"
rng = np.random.default_rng(7)

def hexrgb(h): h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def smooth_noise(w, h, scale, seed):
    """Ruído suave (soma de oitavas de ruído reamostrado), valores 0..1."""
    r = np.random.default_rng(seed); acc = np.zeros((h, w)); amp = 1.0; tot = 0
    for o in range(4):
        s = max(2, int(scale * 2 ** o))
        g = r.random((s, s))
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        acc += amp * np.asarray(img, dtype=np.float32) / 255; tot += amp; amp *= 0.5
    acc /= tot
    return (acc - acc.min()) / (acc.max() - acc.min() + 1e-6)

def mix(a, b, t):
    t = t[..., None]
    return (np.array(a, dtype=np.float32) * (1 - t) + np.array(b, dtype=np.float32) * t)

def topo(w, h, base, line, seed, density=14, width=0.08):
    """Linhas de curva de nível (ondas) sobre a cor base."""
    n = smooth_noise(w, h, 3, seed)
    f = (n * density) % 1.0
    m = np.clip(1 - np.abs(f - 0.5) / width + (1 - 0.5 / width), 0, 1)  # traço fino
    m = np.where(np.abs(f - 0.5) < width, 1 - np.abs(f - 0.5) / width, 0)
    return mix(base, line, m * 0.85)

def marble(w, h, c1, c2, seed, bands=4.0, sharp=3.0):
    """Mármore: ruído com deformação, em faixas."""
    a = smooth_noise(w, h, 2, seed); b = smooth_noise(w, h, 3, seed + 1)
    yy, xx = np.mgrid[0:h, 0:w] / max(w, h)
    v = np.sin((xx * 3 + yy * 2 + a * 4 + b * 2) * bands)
    t = np.clip((v + 1) / 2, 0, 1) ** sharp
    return mix(c1, c2, t)

def cracks(img, color, seed, n=9, glow=True):
    """Raios/rachaduras: linhas que se ramificam."""
    r = np.random.default_rng(seed)
    w, h = img.size
    layer = Image.new("L", img.size, 0); d = ImageDraw.Draw(layer)
    def bolt(x, y, ang, length, width, depth):
        pts = [(x, y)]
        for _ in range(int(length / 14)):
            ang += r.normal(0, 0.45); x += math.cos(ang) * 14; y += math.sin(ang) * 14
            pts.append((x, y))
            if depth < 2 and r.random() < 0.08:
                bolt(x, y, ang + r.choice([-1, 1]) * r.uniform(0.6, 1.2), length * 0.45, max(1, width - 1), depth + 1)
        d.line(pts, fill=255, width=width, joint="curve")
    for _ in range(n):
        bolt(r.uniform(0, w), r.uniform(0, h), r.uniform(0, 2 * math.pi), r.uniform(150, 380), 3, 0)
    soft = layer.filter(ImageFilter.GaussianBlur(5)) if glow else None
    base = np.asarray(img, dtype=np.float32)
    c = np.array(color, dtype=np.float32)
    if glow:
        g = np.asarray(soft, dtype=np.float32)[..., None] / 255 * 0.45
        base = base * (1 - g) + c * g
    m = np.asarray(layer, dtype=np.float32)[..., None] / 255
    base = base * (1 - m) + c * m
    return Image.fromarray(base.clip(0, 255).astype(np.uint8))

def ball(d, cx, cy, r, color, width):
    """Bola (símbolo do Pé na Areia): círculo com as duas costuras curvas."""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=width)
    d.arc([cx - r * 1.9, cy - r * 0.9, cx - r * 0.1, cy + r * 0.9], -50, 50, fill=color, width=width)
    d.arc([cx + r * 0.1, cy - r * 0.9, cx + r * 1.9, cy + r * 0.9], 130, 230, fill=color, width=width)

def text_center(d, cx, y, txt, font, color, spacing=0):
    if spacing:
        widths = [d.textlength(ch, font=font) for ch in txt]
        total = sum(widths) + spacing * (len(txt) - 1)
        x = cx - total / 2
        for ch, wch in zip(txt, widths):
            d.text((x, y), ch, font=font, fill=color); x += wch + spacing
    else:
        w = d.textlength(txt, font=font); d.text((cx - w / 2, y), txt, font=font, fill=color)

def logo(img, cx, cy, size, color):
    """Marca Pé na Areia: bola + PÉ NA AREIA + COMPLEXO ESPORTIVO. size = largura aproximada em px."""
    d = ImageDraw.Draw(img)
    r = size * 0.11; lw = max(2, int(size * 0.022))
    ball(d, cx, cy - size * 0.12, r, color, lw)
    f1 = ImageFont.truetype(FONT_BOLD, int(size * 0.155))
    f2 = ImageFont.truetype(FONT_SEMI, int(size * 0.062))
    text_center(d, cx, cy + size * 0.02, "PÉ NA AREIA", f1, color)
    text_center(d, cx, cy + size * 0.215, "COMPLEXO ESPORTIVO", f2, color, spacing=size * 0.012)

def badge(img, cx, cy, r, ring, fill, text):
    """Selo redondo com a bola e o nome."""
    d = ImageDraw.Draw(img)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=ring, width=max(2, int(r * 0.08)))
    ball(d, cx, cy - r * 0.3, r * 0.3, text, max(2, int(r * 0.06)))
    f = ImageFont.truetype(FONT_BOLD, int(r * 0.3))
    text_center(d, cx, cy + r * 0.08, "PÉ NA AREIA", f, text)

def side_stripes(img, color, rows, width=10):
    d = ImageDraw.Draw(img)
    for half in (0, 512):
        for x in (half + 14, half + 512 - 14 - width):
            d.rectangle([x, rows[0], x + width, rows[1]], fill=color)
            d.rectangle([x + width + 6, rows[0], x + width + 9, rows[1]], fill=color)

def shirt_canvas(torso, sleeves):
    """Junta tronco (1024x737) e mangas (1024x287) no atlas da camisa."""
    img = Image.new("RGB", (1024, 1024))
    img.paste(torso, (0, 0)); img.paste(sleeves, (0, 737))
    return img

def arr(a): return Image.fromarray(a.clip(0, 255).astype(np.uint8))

FRONT, BACK = 256, 768          # centro da frente e das costas
def row(z): return int((1.56 - z) * 1024)

def kit_azul_onda():
    royal, dark, light = hexrgb("#1f4fb8"), hexrgb("#14378a"), hexrgb("#3a78e0")
    t = topo(1024, 737, royal, dark, 11, density=16, width=0.1)
    t = mix_img(t, topo(1024, 737, royal, light, 12, density=9, width=0.05))
    torso = arr(t)
    side_stripes(torso, hexrgb("#6fb4ff"), (row(1.40), row(0.86)), width=5)
    logo(torso, FRONT, row(1.20), 300, (245, 247, 250))
    ball(ImageDraw.Draw(torso), BACK, row(1.36), 26, (245, 247, 250), 5)
    sleeves = arr(topo(1024, 287, royal, dark, 13))
    shirt = shirt_canvas(torso, sleeves)
    navy = hexrgb("#1a2142")
    sh = arr(topo(1024, 512, navy, hexrgb("#222b55"), 14, density=10, width=0.06))
    d = ImageDraw.Draw(sh)
    for x in (6, 512 - 14, 512 + 6, 1024 - 14): d.rectangle([x, 0, x + 8, 512], fill=hexrgb("#2f6ad6"))
    ball(d, 150, 380, 24, (235, 238, 245), 5)
    return shirt, sh

def mix_img(a, b):
    """Combina dois padrões: fica com o que mais se afasta da base."""
    return np.where((np.abs(b - b.mean(axis=(0, 1))).sum(-1, keepdims=True)) > (np.abs(a - a.mean(axis=(0, 1))).sum(-1, keepdims=True)), b, a)

def kit_marinho_ouro():
    navy, royal, gold = hexrgb("#0e1838"), hexrgb("#1f3f9c"), hexrgb("#d1a54e")
    torso = arr(marble(1024, 737, navy, royal, 21, bands=3.2, sharp=2.4))
    badge(torso, FRONT + 120, row(0.98), 46, gold, hexrgb("#f2d48a"), hexrgb("#2a2010"))
    ball(ImageDraw.Draw(torso), FRONT - 110, row(1.36), 22, gold, 5)
    text_center(ImageDraw.Draw(torso), BACK, row(1.42), "PÉ NA AREIA", ImageFont.truetype(FONT_BOLD, 30), gold)
    sleeves = arr(marble(1024, 287, navy, royal, 22, bands=3.2, sharp=2.4))
    shirt = shirt_canvas(torso, sleeves)
    sh = arr(marble(1024, 512, navy, royal, 23, bands=3.0, sharp=2.4))
    d = ImageDraw.Draw(sh)
    # ponteira dourada na barra, do lado de fora de cada perna
    for x0, x1 in ((0, 90), (512 - 90, 512), (512, 512 + 90), (1024 - 90, 1024)):
        out = x0 == 0 or x1 == 1024 or (x1 == 512) or (x0 == 512)
        if x0 in (0, 512): d.polygon([(x0, 512), (x0, 400), (x0 + 90, 512)], fill=gold)
        else: d.polygon([(x1, 512), (x1, 400), (x1 - 90, 512)], fill=gold)
    badge(sh, 120, 380, 34, gold, hexrgb("#f2d48a"), hexrgb("#2a2010"))
    return shirt, sh

def kit_marinho_topo():
    navy, line, gold = hexrgb("#14214f"), hexrgb("#24409a"), hexrgb("#c99a52")
    torso = arr(topo(1024, 737, navy, line, 31, density=18, width=0.12))
    logo(torso, FRONT, row(1.22), 330, gold)
    ball(ImageDraw.Draw(torso), FRONT + 110, row(1.40), 20, gold, 4)
    logo(torso, BACK, row(1.40), 200, gold)
    sleeves = arr(topo(1024, 287, navy, line, 32, density=18, width=0.12))
    shirt = shirt_canvas(torso, sleeves)
    sh = arr(topo(1024, 512, navy, line, 33, density=14, width=0.1))
    d = ImageDraw.Draw(sh)
    for x in (0, 512 - 16, 512, 1024 - 16): d.rectangle([x, 0, x + 16, 512], fill=gold)
    ball(d, 380, 400, 22, gold, 4)
    return shirt, sh

def kit_vinho_raio():
    wine, white = hexrgb("#6e1426"), (245, 240, 240)
    torso = Image.new("RGB", (1024, 737), wine)
    torso = cracks(torso, (240, 225, 228), 41, n=7)
    d = ImageDraw.Draw(torso)
    d.rectangle([0, 0, 1024, row(1.10)], fill=wine)  # peito limpo, raios só embaixo
    torso = cracks(torso.crop((0, 0, 1024, 737)), (240, 225, 228), 42, n=0)
    logo(torso, FRONT, row(1.30), 330, white)
    logo(torso, BACK, row(1.40), 220, white)
    lower = cracks(Image.new("RGB", (1024, 737 - row(1.10)), wine), (240, 225, 228), 43, n=8)
    torso.paste(lower, (0, row(1.10)))
    sleeves = arr(marble(1024, 287, hexrgb("#f3eeee"), wine, 44, bands=5.0, sharp=1.6))
    shirt = shirt_canvas(torso, sleeves)
    sh = cracks(Image.new("RGB", (1024, 512), wine), (240, 225, 228), 45, n=10)
    logo(sh, 150, 400, 210, white)
    return shirt, sh

KITS = {
    "azul_onda": kit_azul_onda,
    "marinho_ouro": kit_marinho_ouro,
    "marinho_topo": kit_marinho_topo,
    "vinho_raio": kit_vinho_raio,
}

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in KITS.items():
        shirt, short = fn()
        shirt.save(os.path.join(OUT, f"{name}_camisa.jpg"), quality=84, optimize=True)
        short.save(os.path.join(OUT, f"{name}_short.jpg"), quality=84, optimize=True)
        print(name, "ok")
