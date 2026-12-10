"""Render a narrated, captioned 9:16 TikTok video from script.json.

Pipeline:
  1. edge-tts synthesizes one MP3 per line, with a short pause between lines.
  2. The MP3s are joined into voice.mp3. Each line's start and end times come
     from its measured duration, so captions stay in sync with the voice.
  3. Frames are drawn with numpy (animated gradient waves plus drifting
     particles) and piped to ffmpeg at 30 fps. Pillow renders the captions
     (white text, black outline), which are composited onto the frames.
  4. ffmpeg muxes the frames with voice.mp3 into final_tiktok.mp4.
"""

import asyncio
import json
import os
import subprocess
import textwrap

import edge_tts
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1080, 1920, 30
GAP_SECONDS = 0.3
OUT = "final_tiktok.mp4"
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def load_font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def run(cmd):
    subprocess.run(cmd, check=True)


def duration(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", path],
        capture_output=True, text=True, check=True,
    ).stdout
    return float(out.strip())


async def synthesize(lines, voice):
    files = []
    for i, text in enumerate(lines):
        path = f"seg_{i:02d}.mp3"
        # rate="+10%" keeps the delivery fast-paced.
        await edge_tts.Communicate(text, voice, rate="+10%").save(path)
        files.append(path)
    return files


def build_voice(seg_files, lines):
    """Join the line MP3s with short gaps. Return (voice.mp3 path, timing list)."""
    gap = "gap.mp3"
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi",
         "-i", "anullsrc=r=24000:cl=mono", "-t", str(GAP_SECONDS),
         "-c:a", "libmp3lame", gap])

    parts, timing, t = [], [], 0.0
    for i, path in enumerate(seg_files):
        d = duration(path)
        timing.append((t, t + d, lines[i]))
        parts.append(path)
        t += d
        if i < len(seg_files) - 1:
            parts.append(gap)
            t += GAP_SECONDS

    with open("concat.txt", "w", encoding="utf-8") as fh:
        for p in parts:
            fh.write(f"file '{p}'\n")
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
         "-i", "concat.txt", "-c:a", "libmp3lame", "-q:a", "2", "voice.mp3"])
    return "voice.mp3", timing


def caption_overlay(text):
    """RGBA caption layer for one line, as a float array (H, W, 4)."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    wrapped = "\n".join(textwrap.wrap(text, width=16))
    draw.multiline_text(
        (W // 2, int(H * 0.55)), wrapped, font=load_font(88),
        fill=(255, 255, 255, 255), stroke_width=9, stroke_fill=(0, 0, 0, 255),
        anchor="mm", align="center", spacing=18,
    )
    return np.asarray(img).astype(np.float32)


def glow_sprite(r):
    size = r * 3
    yy, xx = np.mgrid[-size:size + 1, -size:size + 1].astype(np.float32)
    dist = np.sqrt(xx ** 2 + yy ** 2)
    return (np.clip(1 - dist / size, 0, 1) ** 2) * 0.9


def render(timing, total_seconds):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    # Base gradient: dark violet at the top, deep blue-black at the bottom.
    base = np.zeros((H, W, 3), np.float32)
    g = yy / H
    base[..., 0] = 22 + 26 * g
    base[..., 1] = 10 + 8 * g
    base[..., 2] = 46 + 50 * (1 - g)
    wave_tint = np.array([0.6, 0.3, 1.0], np.float32)

    rng = np.random.default_rng(7)
    n = 70
    px = rng.uniform(0, W, n)
    py = rng.uniform(0, H, n)
    speed = rng.uniform(18, 60, n)
    radius = rng.integers(2, 6, n)
    sprites = {r: glow_sprite(r) for r in range(2, 6)}

    overlays = [caption_overlay(text) for _, _, text in timing]

    frame_count = int(np.ceil(total_seconds * FPS))
    ffmpeg = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
         "-i", "-",
         "-i", "voice.mp3",
         "-map", "0:v", "-map", "1:a",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "20",
         "-c:a", "aac", "-b:a", "192k", "-shortest", OUT],
        stdin=subprocess.PIPE,
    )

    for f in range(frame_count):
        t = f / FPS
        frame = base.copy()

        # Animated waves give the background motion.
        wave = 14 * np.sin(xx * (2 * np.pi / 420) + yy * (2 * np.pi / 700) + t * 1.6)
        frame += wave[..., None] * wave_tint

        # Drifting particles.
        py -= speed / FPS
        py[py < -10] += H + 20
        for i in range(n):
            r = int(radius[i])
            s = sprites[r]
            size = r * 3
            x0, y0 = int(px[i]) - size, int(py[i]) - size
            x1, y1 = x0 + s.shape[1], y0 + s.shape[0]
            sx0, sy0 = max(0, -x0), max(0, -y0)
            x0c, y0c = max(0, x0), max(0, y0)
            x1c, y1c = min(W, x1), min(H, y1)
            if x1c <= x0c or y1c <= y0c:
                continue
            patch = s[sy0:sy0 + (y1c - y0c), sx0:sx0 + (x1c - x0c)]
            frame[y0c:y1c, x0c:x1c] += (patch * 255)[..., None] * 0.6

        frame = np.clip(frame, 0, 255)

        # Composite the caption that is active at this time.
        for i, (start, end, _) in enumerate(timing):
            if start <= t < end:
                ov = overlays[i]
                alpha = ov[..., 3:4] / 255.0
                frame = frame * (1 - alpha) + ov[..., :3] * alpha
                break

        ffmpeg.stdin.write(frame.astype(np.uint8).tobytes())

    ffmpeg.stdin.close()
    if ffmpeg.wait() != 0:
        raise RuntimeError("ffmpeg failed while encoding the video")


def main():
    with open("script.json", encoding="utf-8") as fh:
        cfg = json.load(fh)
    voice = cfg.get("voice", "en-US-AndrewNeural")
    lines = [cfg["hook"]] + list(cfg["lines"])

    seg_files = asyncio.run(synthesize(lines, voice))
    voice_path, timing = build_voice(seg_files, lines)
    total = duration(voice_path)
    render(timing, total)
    print(f"Wrote {OUT} ({total:.1f}s)")


if __name__ == "__main__":
    main()
