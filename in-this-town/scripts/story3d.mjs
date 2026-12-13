#!/usr/bin/env node
// story3d.mjs: renders the 30s 3D story (scripts/story3d.js, in headless Chrome) frame by
// frame into final_tiktok.mp4 (1080x1920, 60 fps). Adds captions, edge-tts narration
// (en-US-AndrewMultilingualNeural, +14% rate, +3Hz pitch; espeak-ng only for a line that
// fails 3 times), and an original neo-soul electric-piano + 808 score (no copyrighted audio).
// Run from the repo root: node in-this-town/scripts/story3d.mjs
// STILLS=3,10,16.5,20,26 writes test PNGs to build_story3d/ instead of the full video.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { writeFileSync, existsSync, statSync } from 'node:fs';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, resolve } from 'node:path';
import { once } from 'node:events';
import puppeteer from 'puppeteer-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..'); // in-this-town/
const BUILD = resolve('build_story3d');
const OUT = resolve('final_tiktok.mp4');
const W = 1080, H = 1920, FPS = 60, TOTAL = 30, SR = 48000;
const FONT = process.env.CAPTION_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const VOICE = 'en-US-AndrewMultilingualNeural';
const TAU = Math.PI * 2;

// Captions and narration on the 5 beats. The 15-18s line is too long to speak in 3 seconds,
// so narration uses its first clause and the full line stays on screen.
const LINES = [
  { t0: 0, t1: 7.5, caption: 'In this town, rule number one is NEVER make eye contact with the forty-foot monster when the fog rolls in...', say: 'In this town, rule number one is never make eye contact with the forty-foot monster when the fog rolls in.' },
  { t0: 7.5, t1: 15, caption: 'Everybody started sprinting for their damn lives—until his footsteps started shaking the whole block!', say: 'Everybody started sprinting for their lives, until his footsteps started shaking the whole block!' },
  { t0: 15, t1: 18, caption: "Turns out he wasn't even trying to eat us... bro pulled out a mic and started hitting Jhené Aiko high notes like his life depended on it—", say: "Turns out he wasn't even trying to eat us." },
  { t0: 18, t1: 22, caption: '♪ ♫ WASSUP... BEEN A MINUTE SINCE WE KICKED IT ♪ ♫', neon: true, say: null },
  { t0: 22, t1: 30, caption: 'Now the whole town adores him and has to throw ass every night or we literally get deleted. Honestly, ten out of ten concert.', say: 'Now the whole town adores him and has to throw ass every night or we literally get deleted. Honestly, ten out of ten concert.' },
];
const FLASHES = [7.5, 15, 18, 22];

// ---------- helpers ----------
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const probe = (file) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
function wrap(text, width) {
  const lines = []; let cur = '';
  for (const w of text.split(/\s+/)) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > width && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

// ---------- captions (drawtext, burned in during the video pass) ----------
function captionFilter() {
  const parts = [];
  LINES.forEach((ln, idx) => {
    const file = join(BUILD, `cap${idx}.txt`);
    writeFileSync(file, wrap(ln.caption, ln.neon ? 20 : 22));
    const en = `enable='between(t,${ln.t0},${ln.t1})'`;
    if (ln.neon) {
      parts.push(`drawtext=fontfile='${FONT}':textfile='${file}':fontsize=76:fontcolor=#FF4FD8:borderw=12:bordercolor=#3A0CA3:line_spacing=10:x=(w-text_w)/2:y=(h-text_h)*0.46:${en}`);
    } else {
      parts.push(`drawtext=fontfile='${FONT}':textfile='${file}':fontsize=60:fontcolor=#FFEA28:borderw=8:bordercolor=black:line_spacing=12:x=(w-text_w)/2:y=(h-text_h)*0.62:${en}`);
    }
  });
  return parts.join(',');
}

// ---------- narration ----------
function speak(i, text) {
  const wav = join(BUILD, `say${i}.wav`);
  const mp3 = join(BUILD, `say${i}.mp3`);
  if (process.env.VOICE_ENGINE !== 'espeak') {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const r = spawnSync('edge-tts', ['--voice', VOICE, '--rate=+14%', '--pitch=+3Hz', '--text', text, '--write-media', mp3], { encoding: 'utf8' });
      if (r.status === 0 && existsSyncSafe(mp3)) {
        run('ffmpeg', ['-y', '-v', 'error', '-i', mp3, '-ar', String(SR), '-ac', '2', wav]);
        return wav;
      }
      console.warn(`line ${i}: edge-tts attempt ${attempt} failed: ${(r.stderr || '').trim().slice(-200)}`);
    }
    console.warn(`line ${i}: using espeak-ng for this line only`);
  }
  const raw = join(BUILD, `say${i}_espeak.wav`);
  run('espeak-ng', ['-v', 'en-us', '-s', '170', '-w', raw, text]);
  run('ffmpeg', ['-y', '-v', 'error', '-i', raw, '-ar', String(SR), '-ac', '2', wav]);
  return wav;
}
const existsSyncSafe = (f) => existsSync(f) && statSync(f).size > 1000;

// ---------- original score: electric piano chords + 808 bass ----------
function writeScore(path) {
  const N = SR * TOTAL;
  const L = new Float32Array(N), R = new Float32Array(N);
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const piano = (midi, start, dur, gain) => {
    const f = hz(midi), s0 = Math.floor(start * SR), s1 = Math.min(N, Math.floor((start + dur) * SR));
    for (let s = s0; s < s1; s++) {
      const t = (s - s0) / SR;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * 2.4);
      const v = gain * env * (Math.sin(TAU * f * t) + 0.5 * Math.exp(-t * 3) * Math.sin(2 * TAU * f * t) + 0.18 * Math.exp(-t * 5) * Math.sin(3 * TAU * f * t));
      L[s] += v * 0.9; R[s] += v * 0.9;
    }
  };
  const chord = (notes, start, dur, gain) => notes.forEach((m) => piano(m, start, dur, gain));
  const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]]; // F, Em, Dm, C
  for (let t = 0; t < 18; t += 2) chord(CHORDS[(t / 2) % 4], t, 2.6, 0.16);          // bed
  for (let k = 0; k < 8; k++) chord(CHORDS[k % 4], 18 + k * 0.5, 1.4, 0.3);            // drop, 18-22s
  for (let t = 22; t < 30; t += 2) chord(CHORDS[((t - 22) / 2) % 4], t, 2.6, 0.16);  // after drop

  const kick = (start, gain) => {
    const s0 = Math.floor(start * SR), len = Math.floor(1.4 * SR);
    for (let s = s0; s < Math.min(N, s0 + len); s++) {
      const t = (s - s0) / SR;
      const phi = TAU * (42 * t + (80 * (1 - Math.exp(-18 * t))) / 18); // pitch sweep 122Hz -> 42Hz
      const v = gain * Math.min(1, t / 0.004) * Math.exp(-t * 3.2) * Math.sin(phi);
      L[s] += v; R[s] += v;
    }
  };
  for (let k = 0; k < 8; k++) kick(18 + k * 0.5, 0.9);   // 808 on every beat of the drop
  for (const t of [22, 24, 26, 28]) kick(t, 0.55);

  let peak = 0;
  for (let s = 0; s < N; s++) peak = Math.max(peak, Math.abs(L[s]), Math.abs(R[s]));
  const k = peak > 0 ? 0.8 / peak : 1;
  const buf = Buffer.alloc(44 + N * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
  for (let s = 0; s < N; s++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[s] * k * 32767))), 44 + s * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[s] * k * 32767))), 46 + s * 4);
  }
  return writeFile(path, buf);
}

async function buildAudio(mixPath) {
  const score = join(BUILD, 'score.wav');
  await writeScore(score);
  const narr = [];
  LINES.forEach((ln, idx) => {
    if (!ln.say) return;
    const wav = speak(idx, ln.say);
    const d = probe(wav);
    const window = ln.t1 - ln.t0;
    const tempo = Math.min(1.35, Math.max(1, d / window));
    if (d / tempo > window + 0.3) console.warn(`line ${idx}: narration overruns its ${window}s window`);
    narr.push({ file: wav, ms: Math.round(ln.t0 * 1000), tempo });
  });
  const inputs = ['-i', score];
  narr.forEach((n) => inputs.push('-i', n.file));
  let fc = `[0:a]atrim=0:${TOTAL},asetpts=N/SR/TB,volume='if(lt(t,18),0.6,if(lt(t,22),1.0,0.15))':eval=frame[mu];`;
  const labels = ['[mu]'];
  narr.forEach((n, k) => {
    fc += `[${k + 1}:a]atempo=${n.tempo.toFixed(3)},adelay=${n.ms}|${n.ms},volume=1.3[n${k}];`;
    labels.push(`[n${k}]`);
  });
  fc += `${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,alimiter=limit=0.95,aresample=${SR}[aout]`;
  run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', fc, '-map', '[aout]', '-t', String(TOTAL), mixPath]);
}

// ---------- static server for the scene ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
function serve() {
  return new Promise((ok) => {
    const srv = createServer(async (req, res) => {
      try {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        const file = join(ROOT, p);
        if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
      } catch { res.writeHead(404).end(); }
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

// ---------- main ----------
async function main() {
  await rm(BUILD, { recursive: true, force: true });
  await mkdir(BUILD, { recursive: true });
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.CI ? ['--no-sandbox'] : [])],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.error('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
    await page.goto(`http://127.0.0.1:${port}/scripts/story3d.html`, { waitUntil: 'load' });
    await page.waitForFunction('window.ready === true', { timeout: 120000 });

    if (process.env.STILLS) {
      for (const t of process.env.STILLS.split(',').map(Number)) {
        await page.evaluate((tt) => window.setTime(tt), t);
        await page.screenshot({ path: join(BUILD, `still_${t}.png`) });
      }
      console.log('stills written to', BUILD);
      return;
    }

    const captionVF = captionFilter();
    const videoOnly = join(BUILD, 'video.mp4');
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-vf', captionVF, '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-t', String(TOTAL), videoOnly],
      { stdio: ['pipe', 'inherit', 'inherit'] });
    const frames = TOTAL * FPS;
    for (let i = 0; i < frames; i++) {
      await page.evaluate((tt) => window.setTime(tt), i / FPS);
      const buf = await page.screenshot({ type: 'jpeg', quality: 93 });
      if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
      if (i % 300 === 0) console.log(`frame ${i}/${frames}`);
    }
    ff.stdin.end();
    const [code] = await once(ff, 'close');
    if (code !== 0) throw new Error('ffmpeg video pass failed');

    const mix = join(BUILD, 'mix.wav');
    await buildAudio(mix);
    run('ffmpeg', ['-y', '-v', 'error', '-i', videoOnly, '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT]);
    const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT], { encoding: 'utf8' }).trim();
    console.log(`rendered ${OUT}: ${info}`);
  } finally {
    await browser.close();
    srv.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
