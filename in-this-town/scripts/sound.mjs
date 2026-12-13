import { execFileSync as run } from 'node:child_process';
import fs from 'node:fs';

const rate = 44100,
  tau = Math.PI * 2;
const index = (t) => Math.round(rate * t);

// Voice order: macOS say, then edge-tts (expressive Microsoft neural voice, needs internet, used on GitHub Actions),
// then espeak-ng as the offline fallback. If a voice fails mid-render, the next one takes over with a warning.
const EDGE_VOICE = 'en-IN-PrabhatNeural';
const EDGE_RATE = '+15%';
const EDGE_PITCH = '+8Hz';
const failed = new Set();

function hasCommand(cmd) {
  try {
    run('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
function engines() {
  const list = [];
  if (process.platform === 'darwin' && hasCommand('say')) list.push('say');
  if (hasCommand('edge-tts')) list.push('edge-tts');
  if (hasCommand('espeak-ng')) list.push('espeak-ng');
  if (!list.length)
    throw Error('No narrator found. Install one: pip install edge-tts, or apt-get install -y espeak-ng. On macOS, say is built in.');
  return list;
}

function synth(engine, text, base, voice, duration) {
  let file;
  if (engine === 'say') {
    const wpm = Math.round(Math.max(158, Math.min(215, (60 * text.split(/\s+/).length) / duration)));
    file = base + '.aiff';
    run('say', ['-v', voice || 'Samantha', '-r', String(wpm), '-o', file, '--', text]);
  } else if (engine === 'edge-tts') {
    file = base + '.mp3';
    const edgeVoice = voice && voice.includes('Neural') ? voice : EDGE_VOICE;
    run('edge-tts', ['--voice', edgeVoice, `--rate=${EDGE_RATE}`, `--pitch=${EDGE_PITCH}`, '--text', text, '--write-media', file], {
      stdio: 'pipe',
    });
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw Error('edge-tts wrote no audio');
  } else {
    // Offline fallback. Pitch 45 and speed 165 give a clear comic voice.
    file = base + '.wav';
    const espeakVoice = voice && /^[a-z]{2}(-[a-z]+)?$/i.test(voice) ? voice : 'en-us';
    run('espeak-ng', ['-v', espeakVoice, '-s', '165', '-p', '45', '-w', file, '--', text]);
  }
  return file;
}

function speak(text, base, voice, duration) {
  let file = null;
  while (!file) {
    const engine = engines().find((e) => !failed.has(e));
    if (!engine) throw Error('Every narrator failed. Check the network for edge-tts or install espeak-ng.');
    try {
      file = synth(engine, text, base, voice, duration);
    } catch (error) {
      failed.add(engine);
      console.warn(`${engine} failed (${String(error.message).split('\n')[0]}). Switching narrator.`);
    }
  }
  const decode = (filter) => {
    const bytes = run(
      'ffmpeg',
      ['-loglevel', 'error', '-i', file, '-af', filter, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'],
      { maxBuffer: 48 * 1024 * 1024 },
    );
    return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  };
  // Warmth and presence EQ, a light compressor, then trim the silence at both ends.
  const tone =
    'highpass=f=80,equalizer=f=220:t=q:w=1:g=1.5,equalizer=f=2600:t=q:w=1.2:g=2.5,acompressor=threshold=-18dB:ratio=3:attack=5:release=80';
  const trim =
    'silenceremove=start_periods=1:start_threshold=-52dB:start_silence=0.014,areverse,silenceremove=start_periods=1:start_threshold=-52dB:start_silence=0.045,areverse';
  const clean = tone + ',' + trim;
  let pcm = decode(clean);
  if (!pcm.length) throw Error('No speech for ' + text);
  const tempo = pcm.length / index(duration);
  if (tempo > 1 || tempo < 0.85) pcm = decode(clean + ',atempo=' + Math.min(2, Math.max(0.8, tempo)));
  return pcm;
}

export function score(plan, dir, voice, end) {
  const track = new Float32Array(index(end));
  function note(time, len, hz, amp, slide = 0) {
    let a = index(time),
      n = index(len);
    for (let j = 0; j < n && a + j < track.length; j++) {
      const x = j / n,
        phase = ((tau * j) / rate) * (hz + slide * x * 0.5);
      track[a + j] +=
        amp * Math.min(1, j / 125) * Math.pow(1 - x, 2.4) * (Math.sin(phase) + 0.19 * Math.sin(phase * 2));
    }
  }
  // Low impact thud for landings, hits and screen shake. Louder so the comedy beats land.
  const impact = (time, amp = 0.16) => note(time, 0.22, 95, amp, -70);

  // Plucked marimba, bass and kick. The same seed and timeline always produce the same mix.
  if (plan.music !== false)
    for (let i = 0; i < end * 4; i++) {
      const root = [293.665, 220, 246.942, 196][Math.floor(i / 8) % 4],
        n = [0, 7, 12, 16, 12, 7, 16, 19][i % 8];
      note(i / 4, 0.36, root * 2 ** (n / 12), 0.047);
      if (i % 2 === 0) {
        note(i / 4, 0.42, root / 2, 0.075);
        note(i / 4, 0.154, 109, 0.105, -96);
      }
      if (i % 4 === 3) note(i / 4 + 0.13, 0.109, root * 4, 0.019);
    }

  // Sound effects for each shot. Timings match the choreography in town.js.
  for (const shot of plan.shots) {
    const { scene, at, coins, shake } = shot;
    if (scene === 'flight') note(at, 0.468, 504, 0.16, 1230);
    if (['coins', 'reward', 'pet'].includes(scene) || coins) {
      for (let i = 0; i < 5; i++) note(at + 0.074 * i, 0.351, [880, 1109, 1318, 1760, 2217][i], 0.16);
    }
    if (scene === 'rain_from_sky') {
      const n = shot.count ?? 40,
        win = shot.window ?? 1.6;
      note(at, 0.6, 300, 0.09, 900); // whoosh as the rain starts
      for (let i = 0; i < n; i++) impact(at + (i / n) * win + 0.75, 0.07);
    }
    if (scene === 'head_stack') {
      const n = shot.count ?? 1;
      for (let i = 0; i < n; i++) impact(at + 0.3 + i * 0.5 + 0.45, 0.2);
    }
    if (scene === 'scale_character') note(at, 0.6, 200, 0.1, 500); // rising bwoop
    if (scene === 'camera_shake') impact(at, 0.26);
    if (shake) impact(at, 0.22);
  }

  plan.words = [];
  for (const [i, [at, line]] of plan.lines.entries()) {
    if (at >= end) break;
    const duration = (plan.lines[i + 1]?.[0] ?? plan.duration) - at - 0.035;
    if (duration <= 0) throw Error('Use increasing narration times inside the video.');
    const pcm = speak(line, dir + '/line', voice, duration);
    let peak = 0.01;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    const n = Math.min(index(duration), pcm.length, track.length - index(at));
    for (let j = 0; j < n; j++) track[index(at) + j] += ((pcm[j] * 0.87) / peak) * Math.min(1, (n - j) / 300);
    const words = line.trim().split(/\s+/),
      weights = words.map((w) => Math.sqrt(w.length + 1) + (/[.,!?]$/.test(w) ? 0.8 : 0));
    const step = n / rate / weights.reduce((a, b) => a + b, 0);
    let cursor = at;
    for (const [j, w] of words.entries()) {
      const next = cursor + weights[j] * step;
      plan.words.push([cursor, next, w.replace(/[.,!?]/g, '').toLowerCase()]);
      cursor = next;
    }
  }
  for (let j = 0; j < track.length; j++)
    track[j] = Math.tanh(track[j] * 1.42) * Math.min(1, (track.length - j) / 1400);
  if (!track.some((v) => Math.abs(v) > 1e-4)) throw Error('Narration and effects produced silence. Check the narrator.');
  const file = dir + '/mix.raw';
  fs.writeFileSync(file, Buffer.from(track.buffer));
  return file;
}
