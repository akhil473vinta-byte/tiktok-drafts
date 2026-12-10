"""14-second free TikTok edit: Pollinations.ai images, beat-synced flash cuts, synthesized beat.

Everything is free and needs no API keys:
  * Images: Pollinations.ai (HTTP GET, 45 s timeout, 2 retries). If every attempt
    fails, a topic-matched workflow-card background is drawn instead.
  * Audio: a bass-boosted beat with snares and hats, synthesized with NumPy and
    written as WAV with the standard library.
  * Video: frames are piped into ffmpeg (libx264 + AAC, mobile-safe flags).
"""

import io
import math
import os
import subprocess
import textwrap
import urllib.parse
import wave
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 30
DURATION = 14.0
SEG = 3.0                               # flash cut every 3 seconds
SR = 44100
OUT = "final_tiktok.mp4"
AUDIO = "beat.wav"
IMG_TIMEOUT = 45          # seconds per request
IMG_RETRIES = 2           # retries after the first attempt

PROMPTS = [
    "editorial luxury streetwear fashion portrait, sharp jawline dramatic lighting, "
    "dark moody studio with warm glowing terracotta amber rim light, hyperrealistic 8k",
    "aesthetic luxury lifestyle flatlay, sleek black laptop glowing with warm orange light, "
    "floating hundred dollar bills, dramatic shadows, cinematic 8k",
    "futuristic minimalist luxury fashion model in black trench coat with warm amber neon accent, "
    "confident pose, high contrast editorial photography",
    "sleek luxury dark penthouse desk at night, glowing warm orange holographic interface, "
    "luxury watch and cash aesthetic, photorealistic 8k",
]

CAPTIONS = [
    "POV: You let Claude automate your entire life ✨",
    "1. Builds & deploys full apps in seconds",
    "2. Connects directly to TikTok, GitHub & Drive",
    "3. Renders & posts videos while you sleep",
    "Claude is actually OP. Save this setup.",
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


def fit_cover(img):
    """Scale and center-crop an image to exactly W x H."""
    scale = max(W / img.width, H / img.height)
    img = img.resize((math.ceil(img.width * scale), math.ceil(img.height * scale)), Image.LANCZOS)
    left = (img.width - W) // 2
    top = (img.height - H) // 2
    return img.crop((left, top, left + W, top + H))


CARD_SETS = [
    ["Claude", "Composio", "TikTok"],
    ["Prompt", "Claude builds", "GitHub push"],
    ["Gmail", "Calendar", "Todoist"],
    ["Render", "GitHub Pages", "Post to TikTok"],
]


def fallback_art(seed):
    """Dark editorial background with Claude + Composio + TikTok workflow cards.

    Used only if Pollinations fails, so it still matches the topic.
    """
    labels = CARD_SETS[seed % len(CARD_SETS)]
    img = Image.new("RGBA", (W, H), (12, 9, 6, 255))

    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([-200, 500, W + 200, 1500], fill=(255, 150, 40, 90))
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    img = Image.alpha_composite(img, glow)

    grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    for x in range(0, W, 90):
        gd.line([(x, 0), (x, H)], fill=(255, 180, 80, 22), width=2)
    for y in range(0, H, 90):
        gd.line([(0, y), (W, y)], fill=(255, 180, 80, 22), width=2)
    img = Image.alpha_composite(img, grid)

    d = ImageDraw.Draw(img)
    accent = (255, 170, 60, 255)
    d.text((W // 2, 260), "CLAUDE + COMPOSIO", font=font(40), fill=accent, anchor="mm")

    cw, ch, gap, top = 840, 240, 150, 560
    x0 = (W - cw) // 2
    for i, label in enumerate(labels):
        y0 = top + i * (ch + gap)
        d.rounded_rectangle((x0, y0, x0 + cw, y0 + ch), radius=34,
                            fill=(28, 20, 14, 255), outline=accent, width=4)
        d.rounded_rectangle((x0 + 36, y0 + 40, x0 + 106, y0 + 110), radius=16, fill=accent)
        d.text((x0 + 130, y0 + 58), label, font=font(56), fill=(255, 255, 255, 255))
        d.rounded_rectangle((x0 + 36, y0 + 150, x0 + cw - 36, y0 + 172), radius=11,
                            fill=(90, 70, 50, 255))
        d.rounded_rectangle((x0 + 36, y0 + 190, x0 + cw - 240, y0 + 212), radius=11,
                            fill=(70, 55, 40, 255))
        if i < len(labels) - 1:
            ax = W // 2
            y_a, y_b = y0 + ch + 14, y0 + ch + gap - 14
            d.line([(ax, y_a), (ax, y_b)], fill=accent, width=6)
            d.polygon([(ax - 18, y_b - 18), (ax + 18, y_b - 18), (ax, y_b)], fill=accent)

    d.text((W // 2, 1640), "One prompt. Full workflow.", font=font(44),
           fill=(255, 255, 255, 200), anchor="mm")
    return img.convert("RGB")


def fetch_image(i, prompt):
    url = (
        "https://image.pollinations.ai/prompt/" + urllib.parse.quote(prompt)
        + f"?width={W}&height={H}&nologo=true&seed={i}"
    )
    for attempt in range(IMG_RETRIES + 1):
        try:
            resp = requests.get(url, timeout=IMG_TIMEOUT)
            print(f"Image {i + 1}, attempt {attempt + 1}: HTTP {resp.status_code}, "
                  f"{len(resp.content)} bytes")
            resp.raise_for_status()
            img = Image.open(io.BytesIO(resp.content)).convert("RGB")
            print(f"Image {i + 1}: real Pollinations image loaded ({img.width}x{img.height})")
            return fit_cover(img)
        except Exception as exc:  # network error, timeout, or bad image
            print(f"Image {i + 1}, attempt {attempt + 1} failed: {exc}")
    print(f"Image {i + 1}: all attempts failed, using workflow-card fallback")
    return fallback_art(i)


def fetch_all_images():
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(fetch_image, i, p) for i, p in enumerate(PROMPTS)]
        return [f.result() for f in futures]


def vignette_mask():
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.sqrt(((gx - W / 2) / (W / 2)) ** 2 + ((gy - H / 2) / (H / 2)) ** 2)
    mask = 1 - 0.55 * np.clip((r - 0.55) / 0.6, 0, 1) ** 1.5
    return mask[..., None].astype(np.float32)


def sparkle(d, cx, cy, r, fill):
    pts = []
    for k in range(8):
        ang = k * math.pi / 4 - math.pi / 2
        rad = r if k % 2 == 0 else r * 0.28
        pts.append((cx + rad * math.cos(ang), cy + rad * math.sin(ang)))
    d.polygon(pts, fill=fill)


def caption_layer(text):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(96)
    has_sparkle = "✨" in text
    text = text.replace("✨", "").strip()
    lines = textwrap.wrap(text, width=16)
    y = int(H * 0.36)
    for line in lines:
        d.text((W // 2, y), line, font=f, fill=(255, 255, 255, 255), anchor="mm",
               stroke_width=14, stroke_fill=(0, 0, 0, 255))
        y += 110
    if has_sparkle:
        sparkle(d, W // 2, int(H * 0.36) - 150, 46, (255, 210, 90, 255))
    return layer


def compose(f, imgs, vign, caps):
    t = f / FPS
    idx = min(int(t // SEG), len(CAPTIONS) - 1)
    seg_start = idx * SEG
    seg_len = SEG if idx < len(CAPTIONS) - 1 else DURATION - (len(CAPTIONS) - 1) * SEG
    local = min(1.0, (t - seg_start) / seg_len)

    # Ken Burns: slow zoom-in during each segment.
    z = 1.0 + 0.12 * local
    cw, ch = W / z, H / z
    box = tuple(int(round(v)) for v in ((W - cw) / 2, (H - ch) / 2, (W + cw) / 2, (H + ch) / 2))
    frame = imgs[idx % len(imgs)].crop(box).resize((W, H), Image.BILINEAR)

    # High-contrast vignette.
    arr = np.asarray(frame, np.float32) * vign
    arr = np.clip((arr - 128) * 1.15 + 128, 0, 255)
    frame = Image.fromarray(arr.astype(np.uint8), "RGB").convert("RGBA")

    # Caption, then the 2-frame white flash on each cut (except the opening).
    frame = Image.alpha_composite(frame, caps[idx]).convert("RGB")
    if idx >= 1:
        off = f - round(seg_start * FPS)
        alpha = {0: 1.0, 1: 0.55}.get(off)
        if alpha is not None:
            white = np.full((H, W, 3), 255, np.float32)
            blended = np.asarray(frame, np.float32) * (1 - alpha) + white * alpha
            frame = Image.fromarray(blended.astype(np.uint8), "RGB")
    return frame


def kick():
    dur = 0.6
    tt = np.arange(int(dur * SR)) / SR
    f = 42 + 90 * np.exp(-tt * 22)
    phase = 2 * np.pi * np.cumsum(f) / SR
    env = np.exp(-tt * 3.5)
    return np.tanh(np.sin(phase) * env * 3.0) * 0.85


def snare():
    dur = 0.25
    tt = np.arange(int(dur * SR)) / SR
    rng = np.random.default_rng(3)
    noise = rng.normal(0, 1, tt.size)
    body = np.sin(2 * np.pi * 185 * tt) * np.exp(-tt * 40)
    return noise * np.exp(-tt * 28) * 0.5 + body * 0.45


def hat():
    dur = 0.08
    tt = np.arange(int(dur * SR)) / SR
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1, tt.size)
    hp = np.diff(noise, prepend=0.0)
    return hp * np.exp(-tt * 60) * 0.25


def make_audio():
    n = int(DURATION * SR)
    out = np.zeros(n, np.float64)

    def add(start, sig):
        i0 = int(round(start * SR))
        length = min(len(sig), n - i0)
        if length > 0:
            out[i0:i0 + length] += sig[:length]

    cuts = [0.0, 3.0, 6.0, 9.0, 12.0]
    k, s, h = kick(), snare(), hat()
    for c in cuts:
        add(c, k)                     # kick on every flash cut
        add(c + 1.5, k * 0.8)         # off-beat kick
    for c in cuts[1:]:
        add(c, s)                     # snare on every flash cut after the opener
    for c in np.arange(0.75, DURATION, 1.5):
        add(c, h)                     # hats between the beats

    peak = np.max(np.abs(out)) or 1.0
    out = np.clip(out / peak * 0.9, -1, 1)
    pcm = (out * 32767).astype("<i2").tobytes()
    with wave.open(AUDIO, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm)


def render_video(imgs):
    vign = vignette_mask()
    caps = [caption_layer(c) for c in CAPTIONS]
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
    for f in range(frame_count):
        ffmpeg.stdin.write(compose(f, imgs, vign, caps).tobytes())
    ffmpeg.stdin.close()
    if ffmpeg.wait() != 0:
        raise RuntimeError("ffmpeg failed while encoding the video")


def main():
    imgs = fetch_all_images()
    make_audio()
    render_video(imgs)
    print(f"Wrote {OUT} ({DURATION:.1f}s)")


if __name__ == "__main__":
    main()
