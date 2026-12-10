"""9-second Brawl Stars phonk edit, built entirely from generated graphics and audio.

No gameplay footage is downloaded. The Showdown-style scene (grass, walls,
brawlers, and a spinning power cube) is drawn procedurally. skull.png is used
if it exists in the repo root; otherwise a red-eyed skull is drawn.

Timeline:
  0.0-4.5 s  Blurred-background scene with three captions, plus a tension riser.
  4.5-9.0 s  Freeze frame in high-contrast black and white, with a bass-synced
             shake and zoom pulse, a skull with a red glow, and a phonk beat
             (808 bass with clipping, plus a distorted cowbell melody).
"""

import math
import os
import subprocess
import textwrap

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.io import wavfile

W, H, FPS = 1080, 1920, 30
DURATION = 9.0
SR = 44100
FREEZE_T = 4.5
BEAT = 0.4                       # 150 BPM
WIN_Y, WIN_H = 560, 1000         # sharp gameplay window
SKULL_CY = 1330
OUT = "final_tiktok.mp4"
AUDIO = "phonk.wav"
CAPTIONS = [
    (0.0, "take my girl? okay."),
    (1.5, "take my power cube on the other hand..."),
    (3.0, "and you will perish."),
]
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def grass_texture(w, h, seed):
    rng = np.random.default_rng(seed)
    noise = rng.normal(0, 14, (h, w, 1))
    base = np.array([78, 168, 82], np.float32)
    arr = np.clip(base + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr, "RGB")
    d = ImageDraw.Draw(img)
    for _ in range(45):  # bushes
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        r = rng.uniform(30, 70)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(45, 120, 55))
    return img


def build_window_base():
    win = grass_texture(W, WIN_H, 7)
    d = ImageDraw.Draw(win)
    # Rock walls around the arena edge.
    for x in range(0, W, 110):
        d.rounded_rectangle([x, 0, x + 80, 36], radius=10, fill=(120, 100, 82))
        d.rounded_rectangle([x, WIN_H - 36, x + 80, WIN_H], radius=10, fill=(120, 100, 82))
    return win


def draw_brawler(d, x, y, color):
    r = 62
    d.ellipse([x - r - 6, y - r - 6, x + r + 6, y + r + 6], fill=(20, 10, 30))
    d.ellipse([x - r, y - r, x + r, y + r], fill=color)
    for ex in (-22, 22):
        d.ellipse([x + ex - 12, y - 18, x + ex + 12, y + 6], fill=(255, 255, 255))
        d.ellipse([x + ex - 5, y - 10, x + ex + 5, y + 2], fill=(20, 20, 20))


def draw_cube(d, cx, cy, t):
    w = 70 * abs(math.cos(t * 5)) + 16  # spin
    d.rounded_rectangle([cx - w / 2, cy - 35, cx + w / 2, cy + 35], radius=8,
                        fill=(255, 196, 40), outline=(110, 60, 0), width=6)


def compose_scene(t, win_base, bg):
    frame = bg.copy()
    win = win_base.copy()
    d = ImageDraw.Draw(win)
    # The blue brawler walks toward the power cube in the last two seconds.
    p = min(1.0, max(0.0, (t - 2.5) / 2.0))
    p = p * p * (3 - 2 * p)
    bx = 150 + (480 - 150) * p
    by = 440 + (540 - 440) * p
    draw_brawler(d, 830, 420, (230, 60, 60))     # enemy
    draw_brawler(d, 330, 600, (255, 110, 190))   # "my girl"
    draw_cube(d, 600, 580, t)
    draw_brawler(d, bx, by, (60, 140, 255))      # the betrayer
    frame.paste(win, (0, WIN_Y))
    return frame


def caption_layer(t):
    text = None
    for start, line in CAPTIONS:
        if start <= t < min(start + 1.5, FREEZE_T):
            text = line
    if text is None:
        return None
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(78)
    y = 300
    for line in textwrap.wrap(text, width=18):
        d.text((W // 2, y), line, font=f, fill=(255, 255, 255, 255), anchor="mm",
               stroke_width=12, stroke_fill=(0, 0, 0, 255))
        y += 96
    return layer


def load_skull():
    if os.path.exists("skull.png"):
        arr = np.array(Image.open("skull.png").convert("RGBA"))
        arr[arr[..., :3].min(axis=2) > 235, 3] = 0   # key out the white background
        img = Image.fromarray(arr, "RGBA")
        img.thumbnail((420, 420))
        return img
    img = Image.new("RGBA", (420, 420), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bone = (238, 236, 228, 255)
    ink = (20, 20, 20, 255)
    d.ellipse([40, 30, 380, 330], fill=bone, outline=ink, width=10)
    d.rounded_rectangle([130, 250, 290, 390], radius=20, fill=bone, outline=ink, width=8)
    d.ellipse([85, 120, 175, 230], fill=(10, 10, 10, 255))
    d.ellipse([245, 120, 335, 230], fill=(10, 10, 10, 255))
    d.ellipse([110, 150, 150, 190], fill=(255, 40, 40, 255))
    d.ellipse([270, 150, 310, 190], fill=(255, 40, 40, 255))
    d.polygon([(210, 225), (188, 265), (232, 265)], fill=ink)
    for x in (165, 210, 255):
        d.line([(x, 300), (x, 380)], fill=ink, width=8)
    return img


def make_glow(size=900):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    d2 = (xx - size / 2) ** 2 + (yy - size / 2) ** 2
    a = np.exp(-d2 / (2 * (size * 0.18) ** 2)) * 200
    arr = np.zeros((size, size, 4), np.uint8)
    arr[..., 0] = 255
    arr[..., 1] = 30
    arr[..., 2] = 40
    arr[..., 3] = np.clip(a, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def build_overlays(skull):
    glow = make_glow(900)
    glow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    glow_layer.paste(glow, (W // 2 - 450, SKULL_CY - 450), glow)
    skull_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    skull_layer.paste(skull, (W // 2 - skull.width // 2, SKULL_CY - skull.height // 2), skull)
    return glow_layer, skull_layer


def make_audio():
    n = int(DURATION * SR)
    t = np.arange(n) / SR
    out = np.zeros(n, np.float64)

    # Tension riser from 0 to 4.5 s: a rising sine sweep with hiss.
    m = t < FREEZE_T
    p = t[m] / FREEZE_T
    f = 180 + 1800 * p ** 2
    riser = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.22 * p
    rng = np.random.default_rng(5)
    hiss = rng.normal(0, 1, int(m.sum())) * 0.12 * p ** 2
    out[m] = riser + hiss

    # Beat drop from 4.5 s: clipped 808 sub bass plus a distorted cowbell melody.
    melody = [540, 540, 720, 600]
    k = 0
    while True:
        bt = FREEZE_T + k * BEAT
        if bt >= DURATION:
            break
        i0 = int(bt * SR)
        seg = min(int(0.38 * SR), n - i0)
        tt = np.arange(seg) / SR
        f808 = 45 + 70 * np.exp(-tt * 30)
        bass = np.sin(2 * np.pi * np.cumsum(f808) / SR) * np.exp(-tt * 5)
        out[i0:i0 + seg] += np.tanh(bass * 4.0) * 0.75

        cf = melody[k % len(melody)]
        cb_len = min(int(0.2 * SR), n - i0)
        ct = np.arange(cb_len) / SR
        sq = np.sign(np.sin(2 * np.pi * cf * ct)) + 0.5 * np.sign(np.sin(2 * np.pi * cf * 1.5 * ct))
        out[i0:i0 + cb_len] += np.tanh(sq * 3.0) * np.exp(-ct * 20) * 0.32
        k += 1

    out = np.clip(out, -1, 1)
    wavfile.write(AUDIO, SR, (out * 32767).astype(np.int16))


def render_video(bg, win_base, glow_layer, skull_layer):
    frame_count = int(round(DURATION * FPS))
    ffmpeg = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
         "-i", "-",
         "-i", AUDIO,
         "-map", "0:v", "-map", "1:a",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0",
         "-r", "30", "-s", "1080x1920",
         "-c:a", "aac", "-ar", "44100", "-b:a", "128k",
         "-movflags", "+faststart", "-shortest", OUT],
        stdin=subprocess.PIPE,
    )

    frozen_gray = None
    rng = np.random.default_rng(9)
    for f in range(frame_count):
        t = f / FPS
        if t < FREEZE_T:
            frame = compose_scene(t, win_base, bg).convert("RGBA")
            cap = caption_layer(t)
            if cap is not None:
                frame = Image.alpha_composite(frame, cap)
            frame = frame.convert("RGB")
        else:
            if frozen_gray is None:
                base = compose_scene(FREEZE_T, win_base, bg)
                arr = np.asarray(base.convert("L")).astype(np.float32)
                arr = np.clip((arr - 110) * 2.3 + 128, 0, 255).astype(np.uint8)
                frozen_gray = Image.fromarray(arr, "L").convert("RGB")

            # Shake and zoom pulse, decaying after each beat.
            last_beat = FREEZE_T + math.floor((t - FREEZE_T) / BEAT) * BEAT
            env = math.exp(-(t - last_beat) / 0.12)
            zoom = 1.0 + 0.08 * env
            amp = 45 * env
            sx, sy = rng.uniform(-amp, amp), rng.uniform(-amp, amp)
            cw, ch = W / zoom, H / zoom
            cx, cy = W / 2 + sx, H / 2 + sy
            box = (int(cx - cw / 2), int(cy - ch / 2), int(cx + cw / 2), int(cy + ch / 2))
            frame = frozen_gray.crop(box).resize((W, H), Image.BILINEAR).convert("RGBA")
            frame = Image.alpha_composite(frame, glow_layer)
            frame = Image.alpha_composite(frame, skull_layer)
            frame = frame.convert("RGB")

        ffmpeg.stdin.write(frame.tobytes())

    ffmpeg.stdin.close()
    if ffmpeg.wait() != 0:
        raise RuntimeError("ffmpeg failed while encoding the video")


def main():
    bg = grass_texture(W, H, 3).filter(ImageFilter.GaussianBlur(28))
    bg = Image.blend(bg, Image.new("RGB", (W, H), (10, 20, 25)), 0.45)
    win_base = build_window_base()
    skull = load_skull()
    glow_layer, skull_layer = build_overlays(skull)
    make_audio()
    render_video(bg, win_base, glow_layer, skull_layer)
    print(f"Wrote {OUT} ({DURATION:.1f}s)")


if __name__ == "__main__":
    main()
