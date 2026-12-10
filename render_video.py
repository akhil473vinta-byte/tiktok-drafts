"""Six free 14-second TikTok edits in one run.

Each video: four Pollinations.ai images (topic-matched prompts), beat-synced flash
cuts, captions, and a synthesized beat. If Pollinations fails after retries, a
topic-matched workflow-card background is drawn instead.

Output: videos/<slug>.mp4 for every entry in VIDEOS.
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
OUT_DIR = "videos"
AUDIO = "beat.wav"
IMG_TIMEOUT = 45          # seconds per request
IMG_RETRIES = 2           # retries after the first attempt

VIDEOS = [
    {
        "slug": "ai_tools",
        "header": "AI TOOLS",
        "footer": "Save this for your next busy week.",
        "prompts": [
            "sleek laptop on a dark desk with a glowing chat window, warm amber light, "
            "shallow depth of field, photorealistic 8k",
            "handwritten notes on a notebook under a warm desk lamp, dark background, "
            "cinematic close-up, photorealistic",
            "smartphone on a dark marble table showing a short document summary, "
            "warm orange glow, moody lighting, photorealistic 8k",
            "wall calendar with neat colored blocks in a dark modern office, "
            "warm golden light, cinematic 8k",
        ],
        "captions": [
            "POV: this AI tool saves you 5 hours a week",
            "1. Draft your emails in seconds",
            "2. Summarize any PDF in one click",
            "3. Turn messy notes into a study plan",
            "Save this for your next busy week.",
        ],
        "cards": [
            ["Email", "Draft", "Sent"],
            ["PDF", "Summary", "Done"],
            ["Notes", "Plan", "Study"],
            ["Week", "Free time", "Repeat"],
        ],
    },
    {
        "slug": "study_hacks",
        "header": "STUDY SMARTER",
        "footer": "Screenshot this before finals.",
        "prompts": [
            "study desk with a kitchen timer and an open textbook, warm lamp light, "
            "dark background, photorealistic 8k",
            "flashcards fanned out on a wooden table, warm side light, shallow depth of field",
            "bedroom at night with a book and a phone face down on a nightstand, "
            "soft warm light, cinematic",
            "neat desk covered in colorful sticky notes, warm amber light, photorealistic 8k",
        ],
        "captions": [
            "POV: you study less and remember more",
            "1. Study in 25 minute sprints",
            "2. Quiz yourself instead of rereading",
            "3. Sleep before the exam, not after",
            "Screenshot this before finals.",
        ],
        "cards": [
            ["25 min", "Focus", "Break"],
            ["Recall", "Flashcards", "Quiz"],
            ["Sleep", "8 hours", "Exam"],
            ["Notes", "Review", "Repeat"],
        ],
    },
    {
        "slug": "phone_tips",
        "header": "PHONE TIPS",
        "footer": "Your phone just got an upgrade.",
        "prompts": [
            "smartphone on a dark marble table with a glowing screen, warm orange light, "
            "photorealistic 8k",
            "phone on a nightstand next to a crescent moon glow, dark room, warm light, "
            "cinematic",
            "hand holding a smartphone over a grid of app icons, dark background, warm "
            "amber rim light, photorealistic",
            "phone charging on a dark wooden desk beside a small plant, warm golden light",
        ],
        "captions": [
            "POV: your phone is hiding these features",
            "1. Check your battery health",
            "2. Schedule focus mode for bedtime",
            "3. Hide apps you never open",
            "Your phone just got an upgrade.",
        ],
        "cards": [
            ["Battery", "Health", "Check"],
            ["Focus", "Bedtime", "Night"],
            ["Apps", "Hide", "Clean"],
            ["Settings", "Review", "Done"],
        ],
    },
    {
        "slug": "subscriptions",
        "header": "MONEY LEAKS",
        "footer": "Five minutes now saves money every month.",
        "prompts": [
            "credit card and a coffee cup on a dark table, warm amber light, "
            "shallow depth of field, photorealistic 8k",
            "open notebook with a handwritten budget next to a calculator, warm lamp light, "
            "cinematic",
            "ceramic piggy bank on a wooden shelf in a dark room, warm golden light, "
            "photorealistic 8k",
            "phone showing a generic banking dashboard on a dark desk, warm orange glow, "
            "cinematic",
        ],
        "captions": [
            "POV: you're paying for stuff you forgot about",
            "1. Scan your bank for recurring charges",
            "2. Cancel the free trials you forgot",
            "3. Move savings into a separate account",
            "Five minutes now saves money every month.",
        ],
        "cards": [
            ["Charges", "Review", "Cut"],
            ["Trials", "Cancel", "Saved"],
            ["Savings", "Separate", "Goal"],
            ["Monthly", "Check", "Repeat"],
        ],
    },
    {
        "slug": "garlic_pasta",
        "header": "5 MINUTE DINNER",
        "footer": "Save this for your next lazy night.",
        "prompts": [
            "bowl of steaming spaghetti topped with parmesan on a dark table, moody kitchen "
            "light, photorealistic 8k",
            "close-up of butter and garlic sizzling in a pan, warm golden light, "
            "shallow depth of field, cinematic",
            "wooden board with chili flakes and grated parmesan, dark background, warm light, "
            "photorealistic",
            "finished pasta plated with fresh basil on a dark table, warm side light, "
            "editorial food photography",
        ],
        "captions": [
            "POV: dinner in 5 minutes",
            "1. Boil the pasta, save a cup of water",
            "2. Melt butter with garlic and chili",
            "3. Toss with parmesan and the water",
            "Save this for your next lazy night.",
        ],
        "cards": [
            ["Boil", "Pasta", "Save water"],
            ["Garlic", "Butter", "Chili"],
            ["Toss", "Parmesan", "Plate"],
            ["Dinner", "5 min", "Eat"],
        ],
    },
    {
        "slug": "desk_stretch",
        "header": "DESK RESET",
        "footer": "Three minutes. Save this for later.",
        "prompts": [
            "cozy home office desk with a laptop and a plant, warm light, photorealistic 8k",
            "minimalist yoga mat in a sunlit room, soft warm light, cinematic",
            "office chair beside a window at sunset, warm golden light, photorealistic 8k",
            "water bottle and sneakers by a door at golden hour, warm light, cinematic",
        ],
        "captions": [
            "POV: your neck hurts after work",
            "1. Roll your shoulders back 10 times",
            "2. Tilt your ear toward each shoulder",
            "3. Stand up and move every hour",
            "Three minutes. Save this for later.",
        ],
        "cards": [
            ["Shoulders", "10 reps", "Breathe"],
            ["Neck", "Tilt", "Hold"],
            ["Stand", "Hourly", "Move"],
            ["3 min", "Desk", "Done"],
        ],
    },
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


def fallback_art(spec, i):
    """Dark editorial background with topic-matched workflow cards.

    Used only if Pollinations fails, so it still matches the topic.
    """
    labels = spec["cards"][i]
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
    d.text((W // 2, 260), spec["header"], font=font(40), fill=accent, anchor="mm")

    cw, ch, gap, top = 840, 240, 150, 560
    x0 = (W - cw) // 2
    for k, label in enumerate(labels):
        y0 = top + k * (ch + gap)
        d.rounded_rectangle((x0, y0, x0 + cw, y0 + ch), radius=34,
                            fill=(28, 20, 14, 255), outline=accent, width=4)
        d.rounded_rectangle((x0 + 36, y0 + 40, x0 + 106, y0 + 110), radius=16, fill=accent)
        d.text((x0 + 130, y0 + 58), label, font=font(56), fill=(255, 255, 255, 255))
        d.rounded_rectangle((x0 + 36, y0 + 150, x0 + cw - 36, y0 + 172), radius=11,
                            fill=(90, 70, 50, 255))
        d.rounded_rectangle((x0 + 36, y0 + 190, x0 + cw - 240, y0 + 212), radius=11,
                            fill=(70, 55, 40, 255))
        if k < len(labels) - 1:
            ax = W // 2
            y_a, y_b = y0 + ch + 14, y0 + ch + gap - 14
            d.line([(ax, y_a), (ax, y_b)], fill=accent, width=6)
            d.polygon([(ax - 18, y_b - 18), (ax + 18, y_b - 18), (ax, y_b)], fill=accent)

    d.text((W // 2, 1640), spec["footer"], font=font(40),
           fill=(255, 255, 255, 200), anchor="mm")
    return img.convert("RGB")


def fetch_image(job):
    spec, i = job
    prompt = spec["prompts"][i]
    url = (
        "https://image.pollinations.ai/prompt/" + urllib.parse.quote(prompt)
        + f"?width={W}&height={H}&nologo=true&seed={i}"
    )
    tag = f"{spec['slug']} image {i + 1}"
    for attempt in range(IMG_RETRIES + 1):
        try:
            resp = requests.get(url, timeout=IMG_TIMEOUT)
            print(f"{tag}, attempt {attempt + 1}: HTTP {resp.status_code}, "
                  f"{len(resp.content)} bytes")
            resp.raise_for_status()
            img = Image.open(io.BytesIO(resp.content)).convert("RGB")
            print(f"{tag}: real Pollinations image loaded ({img.width}x{img.height})")
            return spec["slug"], i, fit_cover(img)
        except Exception as exc:  # network error, timeout, or bad image
            print(f"{tag}, attempt {attempt + 1} failed: {exc}")
    print(f"{tag}: all attempts failed, using workflow-card fallback")
    return spec["slug"], i, fallback_art(spec, i)


def fetch_all_images():
    jobs = [(spec, i) for spec in VIDEOS for i in range(4)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(fetch_image, jobs))
    images = {spec["slug"]: [None] * 4 for spec in VIDEOS}
    for slug, i, img in results:
        images[slug][i] = img
    return images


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


def caption_layer(text, first=False):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(96)
    lines = textwrap.wrap(text, width=16)
    y = int(H * 0.36)
    for line in lines:
        d.text((W // 2, y), line, font=f, fill=(255, 255, 255, 255), anchor="mm",
               stroke_width=14, stroke_fill=(0, 0, 0, 255))
        y += 110
    if first:
        sparkle(d, W // 2, int(H * 0.36) - 150, 46, (255, 210, 90, 255))
    return layer


def compose(f, imgs, vign, caps):
    t = f / FPS
    n = len(caps)
    idx = min(int(t // SEG), n - 1)
    seg_start = idx * SEG
    seg_len = SEG if idx < n - 1 else DURATION - (n - 1) * SEG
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


def render_video(spec, imgs, vign):
    out_path = os.path.join(OUT_DIR, f"{spec['slug']}.mp4")
    caps = [caption_layer(c, first=(k == 0)) for k, c in enumerate(spec["captions"])]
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
         "-movflags", "+faststart", "-shortest", out_path],
        stdin=subprocess.PIPE,
    )
    for f in range(frame_count):
        ffmpeg.stdin.write(compose(f, imgs, vign, caps).tobytes())
    ffmpeg.stdin.close()
    if ffmpeg.wait() != 0:
        raise RuntimeError(f"ffmpeg failed while encoding {out_path}")
    print(f"Wrote {out_path} ({DURATION:.1f}s)")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    images = fetch_all_images()
    make_audio()
    vign = vignette_mask()
    for spec in VIDEOS:
        render_video(spec, images[spec["slug"]], vign)


if __name__ == "__main__":
    main()
