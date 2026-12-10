"""Render a narrated, viral-style 9:16 TikTok video from script.json.

Pipeline:
  1. edge-tts streams each line's audio and WordBoundary events, so every word
     gets an exact start time. Lines are joined into voice.mp3 with short gaps.
     If the requested voice fails, the script retries and then falls back to a
     standard voice.
  2. Words are grouped into 2-3 word caption chunks. The active word is
     highlighted in yellow while the chunk is on screen.
  3. Frames are drawn with numpy (moving glow layers, vignette, film grain,
     brightness pulse on each word) plus Pillow overlays: a hook pill in the
     first seconds, the caption chunks, and a progress bar along the bottom.
  4. Frames are piped to ffmpeg with a mobile-safe H.264/AAC profile.
"""

import asyncio
import json
import os
import subprocess

import edge_tts
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1080, 1920, 30
GAP_SECONDS = 0.2
HOOK_SECONDS = 3.0
OUT = "final_tiktok.mp4"
FALLBACK_VOICE = "en-US-AndrewNeural"
TTS_ATTEMPTS = 3
CAP_TOP, CAP_BOTTOM = 760, 1160          # caption band (rows)
PILL_TOP, PILL_BOTTOM = 150, 330         # hook card band (rows)
PROGRESS_Y, PROGRESS_H = H - 30, 8
YELLOW = (255, 230, 0)
WHITE = (255, 255, 255)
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


async def synth_line(text, voice, path):
    """Stream one line to MP3 and return its word boundaries (seconds, relative to the line)."""
    words = []
    communicate = edge_tts.Communicate(text, voice, rate="+12%")
    with open(path, "wb") as fh:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                fh.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                # edge-tts reports offsets in 100-nanosecond ticks.
                start = chunk["offset"] / 1e7
                dur = chunk["duration"] / 1e7
                words.append((start, dur, chunk["text"]))
    return words


async def synth_with_fallback(text, voice, path):
    """Try the requested voice a few times, then fall back to a standard voice."""
    for candidate in [voice, FALLBACK_VOICE]:
        for attempt in range(1, TTS_ATTEMPTS + 1):
            try:
                return await synth_line(text, candidate, path)
            except Exception as exc:  # edge-tts raises several exception types
                print(f"TTS failed with {candidate} (attempt {attempt}): {exc}")
                await asyncio.sleep(2 * attempt)
    raise RuntimeError("edge-tts failed for every voice")


async def synthesize(lines, voice):
    results = []
    for i, text in enumerate(lines):
        path = f"seg_{i:02d}.mp3"
        words = await synth_with_fallback(text, voice, path)
        results.append((path, words))
    return results


def build_voice(results):
    """Join line audio with short gaps. Return (voice path, word timing list)."""
    gap = "gap.mp3"
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi",
         "-i", "anullsrc=r=24000:cl=mono", "-t", str(GAP_SECONDS),
         "-c:a", "libmp3lame", gap])

    parts, timed_words, t = [], [], 0.0
    for i, (path, words) in enumerate(results):
        for start, dur, text in words:
            timed_words.append((t + start, t + start + dur, text))
        d = duration(path)
        parts.append(path)
        t += d
        if i < len(results) - 1:
            parts.append(gap)
            t += GAP_SECONDS

    with open("concat.txt", "w", encoding="utf-8") as fh:
        for p in parts:
            fh.write(f"file '{p}'\n")
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
         "-i", "concat.txt", "-c:a", "libmp3lame", "-q:a", "2", "voice.mp3"])
    return "voice.mp3", timed_words


def group_words(timed_words):
    """Group words into 2-3 word chunks. Each chunk runs from its first word to the next chunk."""
    chunks, current = [], []
    for w in timed_words:
        current.append(w)
        ends_sentence = w[2].rstrip().endswith((".", "!", "?", ","))
        if len(current) == 3 or (len(current) == 2 and ends_sentence):
            chunks.append(current)
            current = []
    if current:
        chunks.append(current)
    return chunks


def caption_crop(words, active_idx):
    """RGBA caption band for one chunk, with the active word in yellow. Shape (band, W, 4) uint8."""
    band = CAP_BOTTOM - CAP_TOP
    img = Image.new("RGBA", (W, band), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    font = load_font(120)
    texts = [w[2].upper() for w in words]
    gap = 26
    total = sum(font.getlength(t) for t in texts) + gap * (len(texts) - 1)
    x = (W - total) / 2
    y = band / 2
    for i, text in enumerate(texts):
        color = YELLOW if i == active_idx else WHITE
        # Drop shadow, then black stroke, then the fill.
        draw.text((x + 6, y + 10), text, font=font, fill=(0, 0, 0, 200), anchor="lm")
        draw.text((x, y), text, font=font, fill=color + (255,),
                  stroke_width=12, stroke_fill=(0, 0, 0, 255), anchor="lm")
        x += font.getlength(text) + gap
    return np.asarray(img)


def hook_pill(label):
    """Red rounded pill with white text for the top of the video. Shape (band, W, 4) uint8."""
    band = PILL_BOTTOM - PILL_TOP
    img = Image.new("RGBA", (W, band), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    font = load_font(60)
    text_w = font.getlength(label)
    pad_x = 56
    box_w = int(text_w + pad_x * 2)
    box_h = 110
    x0 = (W - box_w) // 2
    y0 = (band - box_h) // 2
    draw.rounded_rectangle([x0, y0, x0 + box_w, y0 + box_h], radius=55,
                           fill=(232, 22, 58, 245), outline=(255, 255, 255, 255), width=4)
    draw.text((W // 2, band // 2), label, font=font, fill=(255, 255, 255, 255), anchor="mm")
    return np.asarray(img)


def vignette_and_base():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    g = yy / H
    base = np.zeros((H, W, 3), np.float32)
    base[..., 0] = 20 + 24 * g
    base[..., 1] = 8 + 10 * g
    base[..., 2] = 44 + 52 * (1 - g)
    nx = (xx - W / 2) / (W / 2)
    ny = (yy - H / 2) / (H / 2)
    vig = np.clip(1.0 - 0.35 * (nx ** 2 + ny ** 2) / 2, 0.55, 1.0).astype(np.float32)
    return base, vig[..., None], yy, xx


def render(timed_words, total_seconds, label):
    base, vig, yy, xx = vignette_and_base()
    rng = np.random.default_rng(11)

    chunks = group_words(timed_words)
    # Chunk i is active from its first word's start to the next chunk's first word's start.
    chunk_spans = []
    for i, chunk in enumerate(chunks):
        start = chunk[0][0]
        end = chunks[i + 1][0][0] if i + 1 < len(chunks) else chunk[-1][1] + 0.4
        chunk_spans.append((start, end))

    caption_cache = {}
    pill = hook_pill(label).astype(np.float32)
    word_starts = np.array([w[0] for w in timed_words]) if timed_words else np.array([])

    frame_count = int(np.ceil(total_seconds * FPS))
    ffmpeg = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
         "-i", "-",
         "-i", "voice.mp3",
         "-map", "0:v", "-map", "1:a",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0",
         "-r", "30", "-s", "1080x1920",
         "-c:a", "aac", "-ar", "44100", "-b:a", "128k",
         "-movflags", "+faststart", "-shortest", OUT],
        stdin=subprocess.PIPE,
    )

    for f in range(frame_count):
        t = f / FPS

        # Pulse: a short brightness kick that decays after each spoken word.
        pulse = 0.0
        if word_starts.size:
            idx = np.searchsorted(word_starts, t, side="right") - 1
            if idx >= 0:
                since = t - word_starts[idx]
                pulse = max(0.0, 1.0 - since / 0.25)

        # Moving glow layers.
        c1x, c1y = W * 0.3 + 220 * np.sin(t * 0.6), H * 0.35 + 160 * np.cos(t * 0.5)
        c2x, c2y = W * 0.7 + 200 * np.cos(t * 0.4), H * 0.65 + 220 * np.sin(t * 0.7)
        c3x, c3y = W * 0.5 + 260 * np.sin(t * 0.3 + 1.0), H * 0.5 + 180 * np.cos(t * 0.45)
        g1 = np.exp(-((xx - c1x) ** 2 + (yy - c1y) ** 2) / (2 * 500 ** 2))[..., None]
        g2 = np.exp(-((xx - c2x) ** 2 + (yy - c2y) ** 2) / (2 * 600 ** 2))[..., None]
        g3 = np.exp(-((xx - c3x) ** 2 + (yy - c3y) ** 2) / (2 * 450 ** 2))[..., None]

        frame = base * vig * (1.0 + 0.06 * pulse)
        frame += g1 * np.array([160, 60, 255], np.float32) * 0.45
        frame += g2 * np.array([40, 200, 255], np.float32) * 0.30
        frame += g3 * np.array([255, 60, 140], np.float32) * 0.25

        # Film grain.
        frame += rng.normal(0.0, 5.0, (H, W, 1)).astype(np.float32)
        frame = np.clip(frame, 0, 255)

        # Hook pill in the first seconds, with a short fade-in.
        if t < HOOK_SECONDS:
            alpha = min(1.0, t / 0.3) * pill[..., 3:4] / 255.0
            band = frame[PILL_TOP:PILL_BOTTOM]
            frame[PILL_TOP:PILL_BOTTOM] = band * (1 - alpha) + pill[..., :3] * alpha

        # Active caption chunk, with the spoken word highlighted.
        for ci, (start, end) in enumerate(chunk_spans):
            if start <= t < end:
                chunk = chunks[ci]
                active = 0
                for wi, w in enumerate(chunk):
                    if w[0] <= t:
                        active = wi
                key = (ci, active)
                if key not in caption_cache:
                    caption_cache[key] = caption_crop(chunk, active).astype(np.float32)
                ov = caption_cache[key]
                alpha = ov[..., 3:4] / 255.0
                band = frame[CAP_TOP:CAP_BOTTOM]
                frame[CAP_TOP:CAP_BOTTOM] = band * (1 - alpha) + ov[..., :3] * alpha
                break

        # Progress bar along the bottom edge.
        progress = min(1.0, t / total_seconds)
        frame[PROGRESS_Y:PROGRESS_Y + PROGRESS_H, :] *= 0.35
        frame[PROGRESS_Y:PROGRESS_Y + PROGRESS_H, : int(W * progress)] = 255

        ffmpeg.stdin.write(frame.astype(np.uint8).tobytes())

    ffmpeg.stdin.close()
    if ffmpeg.wait() != 0:
        raise RuntimeError("ffmpeg failed while encoding the video")


def main():
    with open("script.json", encoding="utf-8") as fh:
        cfg = json.load(fh)
    voice = cfg.get("voice", FALLBACK_VOICE)
    label = cfg.get("hook_label", "PSYCHOLOGY TRICKS").upper()
    lines = [cfg["hook"]] + list(cfg["lines"])

    results = asyncio.run(synthesize(lines, voice))
    voice_path, timed_words = build_voice(results)
    total = duration(voice_path)
    render(timed_words, total, label)
    print(f"Wrote {OUT} ({total:.1f}s, {len(timed_words)} words)")


if __name__ == "__main__":
    main()
