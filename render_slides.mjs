#!/usr/bin/env node
// render_slides.mjs: builds the 30s Roblox monster story into final_tiktok.mp4
// (1080x1920, 60 fps, crf 16). Inputs are the story images in the repo root.
// Narration: edge-tts (retry x3 per line, espeak-ng fallback for that line only).
// Music: an original synthesized chord bed generated here (no copyrighted audio).
// Motion: zoompan punch-ins, white flashes, beat-synced shake. Captions: drawtext.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const W = 1080, H = 1920, FPS = 60, TOTAL = 30;
const BUILD = 'build_slides';
const OUT = 'final_tiktok.mp4';
const SR = 48000;
const FONT = process.env.CAPTION_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const VOICE = 'en-US-AndrewMultilingualNeural';

// Story order, sorted by eye: scene 3 is the 15-18s stage beat, scene 4 the 18-22s mic beat.
const SCENES = [
  { img: 'image_ca656a6f.jpg', t0: 0,   t1: 7.5 }, // monster over the town at dusk
  { img: 'image_46d43551.jpg', t0: 7.5, t1: 15 },  // avatars sprint, glowing footprints
  { img: 'image_aa4662c0.jpg', t0: 15,  t1: 18 },  // monster under spotlights, crowd watches
  { img: 'image_f58b23d7.jpg', t0: 18,  t1: 22 },  // monster sings into the mic
  { img: 'image_a2b28a12.jpg', t0: 22,  t1: 30 },  // sunny daytime dance party
];

// Captions (on screen) and narration (spoken). The 15-18s line is too long to speak
// in 3 seconds, so narration uses its first clause and the full text stays on screen.
const LINES = [
  {
    t0: 0, t1: 7.5,
    caption: 'In this town, rule number one is NEVER make eye contact with the forty-foot monster when the fog rolls in...',
    say: 'In this town, rule number one is never make eye contact with the forty-foot monster when the fog rolls in.',
  },
  {
    t0: 7.5, t1: 15,
    caption: 'Everybody started sprinting for their damn lives—until his footsteps started shaking the whole block!',
    say: 'Everybody started sprinting for their lives, until his footsteps started shaking the whole block!',
  },
  {
    t0: 15, t1: 18,
    caption: "Turns out he wasn't even trying to eat us... bro pulled out a mic and started hitting Jhené Aiko high notes like his life depended on it—",
    say: "Turns out he wasn't even trying to eat us.",
  },
  {
    t0: 18, t1: 22,
    caption: '♪ ♫ WASSUP... BEEN A MINUTE SINCE WE KICKED IT ♪ ♫',
    neon: true,
    say: null, // the solo beat is music only, narration pauses 18-22s
  },
  {
    t0: 22, t1: 30,
    caption: 'Now the whole town adores him and has to throw ass every night or we literally get deleted. Honestly, ten out of ten concert.',
    say: 'Now the whole town adores him and has to throw ass every night or we literally get deleted. Honestly, ten out of ten concert.',
  },
];

// Beat times for shake: panic run (7.5-9s) and the 18s singing twist.
const SHAKE = '(between(t,7.5,9)+between(t,18,19.2))';
const FLASHES = [7.5, 15, 18, 22];

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });
}

function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return parseFloat(out.trim());
}

function wrap(text, width) {
  const lines = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > width && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

// Narration for one line. edge-tts with 3 tries; espeak-ng only for a line that fails.
function speak(i, text) {
  const wav = join(BUILD, `say${i}.wav`);
  const mp3 = join(BUILD, `say${i}.mp3`);
  if (process.env.VOICE_ENGINE !== 'espeak') {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const r = spawnSync('edge-tts', ['--voice', VOICE, '--rate=+14%', '--pitch=+3Hz', '--text', text, '--write-media', mp3], { encoding: 'utf8' });
      if (r.status === 0 && existsSync(mp3) && statSync(mp3).size > 1000) {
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

// Original warm chord bed: Rhodes-like partials with decay. Bed 0-18s, drop 18-22s, bed 22-30s.
function writeMusic(path) {
  const N = SR * TOTAL;
  const L = new Float32Array(N), R = new Float32Array(N);
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const chord = (notes, start, len, gain) => {
    const s0 = Math.floor(start * SR), s1 = Math.min(N, Math.floor((start + len) * SR));
    for (const m of notes) {
      const f = hz(m);
      for (let s = s0; s < s1; s++) {
        const t = (s - s0) / SR;
        const env = (1 - Math.exp(-t * 90)) * Math.exp(-t * 1.6);
        const v = gain * env * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) + 0.12 * Math.sin(6 * Math.PI * f * t)) / notes.length * 2;
        L[s] += v * 0.9;
        R[s] += v * 0.9;
      }
    }
  };
  const AM7 = [57, 60, 64, 67], FMAJ7 = [53, 57, 60, 64], CMAJ7 = [60, 64, 67, 71], G6 = [55, 59, 62, 64];
  const EM7 = [52, 55, 59, 62], DM7 = [50, 53, 57, 60];
  [[AM7, 0], [FMAJ7, 3], [CMAJ7, 6], [G6, 9], [AM7, 12], [FMAJ7, 15]].forEach(([n, s]) => chord(n, s, 2.9, 0.5));
  [[FMAJ7, 18], [EM7, 19], [DM7, 20], [CMAJ7, 21]].forEach(([n, s]) => chord(n, s, 1.2, 0.9));
  [[AM7, 22], [FMAJ7, 24], [CMAJ7, 26], [G6, 28]].forEach(([n, s]) => chord(n, s, 2.2, 0.5));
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
  writeFileSync(path, buf);
}

function sceneChain(i, frames) {
  return (
    `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=25:6,eq=brightness=-0.05[bg${i}];` +
    `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[fg${i}];` +
    `[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2,scale=2160:3840:flags=lanczos,` +
    `zoompan=z='min(1+0.22*on/${frames},1.22)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS},setsar=1[v${i}]`
  );
}

function captionFilters() {
  const parts = [];
  LINES.forEach((ln, idx) => {
    const file = join(BUILD, `cap${idx}.txt`);
    const width = ln.neon ? 20 : 22;
    writeFileSync(file, wrap(ln.caption, width));
    const en = `enable='between(t,${ln.t0},${ln.t1})'`;
    if (ln.neon) {
      parts.push(`drawtext=fontfile='${FONT}':textfile='${file}':fontsize=76:fontcolor=#FF4FD8:borderw=12:bordercolor=#3A0CA3:line_spacing=10:x=(w-text_w)/2:y=(h-text_h)*0.46:${en}`);
    } else {
      parts.push(`drawtext=fontfile='${FONT}':textfile='${file}':fontsize=60:fontcolor=#FFEA28:borderw=8:bordercolor=black:line_spacing=12:x=(w-text_w)/2:y=(h-text_h)*0.62:${en}`);
    }
  });
  return parts;
}

function main() {
  rmSync(BUILD, { recursive: true, force: true });
  mkdirSync(BUILD, { recursive: true });
  for (const s of SCENES) if (!existsSync(s.img)) throw new Error(`missing image ${s.img}`);

  // 1. Music bed
  const music = join(BUILD, 'music.wav');
  writeMusic(music);

  // 2. Narration per line, sped up only if it cannot fit its window
  const narr = []; // {file, ms, tempo}
  LINES.forEach((ln, idx) => {
    if (!ln.say) return;
    const wav = speak(idx, ln.say);
    const d = probeDuration(wav);
    const window = ln.t1 - ln.t0;
    const tempo = Math.min(1.35, Math.max(1, d / window));
    if (d / tempo > window + 0.3) console.warn(`line ${idx}: narration ${d.toFixed(2)}s overruns ${window}s window`);
    narr.push({ file: wav, ms: Math.round(ln.t0 * 1000), tempo });
  });

  // 3. Video: scenes -> concat -> flashes -> shake -> captions
  const frameCounts = SCENES.map((s) => Math.round((s.t1 - s.t0) * FPS));
  const inputs = [];
  SCENES.forEach((s) => inputs.push('-i', s.img));
  inputs.push('-i', music);
  narr.forEach((n) => inputs.push('-i', n.file));

  const musicIdx = SCENES.length;
  const narrBase = SCENES.length + 1;

  let fc = '';
  SCENES.forEach((s, i) => { fc += sceneChain(i, frameCounts[i]) + ';'; });
  fc += SCENES.map((_, i) => `[v${i}]`).join('') + `concat=n=${SCENES.length}:v=1:a=0[vc];`;
  let vlabel = '[vc]';
  FLASHES.forEach((t, i) => {
    fc += `${vlabel}drawbox=x=0:y=0:w=iw:h=ih:color=white@0.9:t=fill:enable='between(t,${t},${t + 0.15})'[f${i}];`;
    vlabel = `[f${i}]`;
  });
  fc += `${vlabel}scale=1120:1990:flags=lanczos,crop=${W}:${H}:x='(iw-${W})/2+14*sin(2*PI*9*t)*${SHAKE}':y='(ih-${H})/2+10*cos(2*PI*11*t)*${SHAKE}',`;
  fc += captionFilters().join(',') + '[vout];';

  // 4. Audio: music bed (quiet, 100% drop 18-22, ducked to 15% from 22s) + narration
  fc += `[${musicIdx}:a]atrim=0:${TOTAL},asetpts=N/SR/TB,volume='if(lt(t,18),0.22,if(lt(t,22),1.0,0.15))':eval=frame[mu];`;
  const audioLabels = ['[mu]'];
  narr.forEach((n, k) => {
    fc += `[${narrBase + k}:a]atempo=${n.tempo.toFixed(3)},adelay=${n.ms}|${n.ms},volume=1.3[n${k}];`;
    audioLabels.push(`[n${k}]`);
  });
  fc += `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0,alimiter=limit=0.95,aresample=${SR}[aout]`;

  const args = [
    '-y', '-v', 'error', ...inputs,
    '-filter_complex', fc,
    '-map', '[vout]', '-map', '[aout]',
    '-t', String(TOTAL),
    '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart', OUT,
  ];
  run('ffmpeg', args);

  // 5. Verify the output
  const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT], { encoding: 'utf8' }).trim();
  console.log(`rendered ${OUT}: ${info}`);
}

main();
