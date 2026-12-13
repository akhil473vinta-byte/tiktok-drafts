// story3d.js: the 30s 3D story. window.setTime(t) poses the whole scene for time t (seconds),
// so every frame is deterministic. All motion is a pure function of t.
// Characters: a 40-foot feathered monster (curved horns, teeth, neon goggles) and blocky
// R6-style avatars with yellow heads and shocked faces. Beats:
//   0-7.5s  monster arrives out of the fog, camera tilts up
//   7.5-15s avatars sprint, monster stomps behind them and leaves cyan footprints
//   15-22.5s spotlights snap on, monster sings into a mic, hearts float up
//   22.5-30s sunny block party, confetti, monster and 20 avatars dance together
import * as THREE from 'three';

const W = 1080, H = 1920;
const TAU = Math.PI * 2;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const DUSK = new THREE.Color('#2a3a4a');
const DAY = new THREE.Color('#9dd6ff');
scene.background = DUSK.clone();
scene.fog = new THREE.FogExp2(DUSK.clone(), 0.02);
const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 600);

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const faceTo = (obj, tx, tz) => { obj.rotation.y = Math.atan2(tx - obj.position.x, tz - obj.position.z); };

// ---------- textures ----------
function tex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}
const brickTex = tex(256, 256, (g, w, h) => {
  g.fillStyle = '#4a2a22'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
    const off = (r % 2) * 32, v = rnd(r * 17 + c * 5);
    g.fillStyle = `hsl(${12 + v * 10}, ${40 + v * 15}%, ${28 + v * 10}%)`;
    g.fillRect(c * 64 + off + 3, r * 32 + 3, 58, 26);
  }
}, [2, 2]);
const roadTex = tex(256, 256, (g, w, h) => {
  g.fillStyle = '#3c3f45'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const v = rnd(r * 8 + c);
    g.fillStyle = `hsl(220, 6%, ${26 + v * 8}%)`;
    g.fillRect(c * 32 + 3, r * 32 + 3, 26, 26);
  }
}, [3, 30]);
const faceTex = tex(128, 128, (g) => {
  g.fillStyle = '#ffd21f'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(42, 52, 17, 21, 0, 0, TAU); g.ellipse(86, 52, 17, 21, 0, 0, TAU); g.fill();
  g.fillStyle = '#111111';
  g.beginPath(); g.arc(42, 56, 6, 0, TAU); g.arc(86, 56, 6, 0, TAU); g.fill();
  g.fillStyle = '#3a0d0d';
  g.beginPath(); g.ellipse(64, 100, 18, 15, 0, 0, TAU); g.fill();
});
const heartTex = tex(128, 128, (g) => {
  g.fillStyle = '#ff5fa2';
  g.beginPath(); g.moveTo(64, 112);
  g.bezierCurveTo(4, 74, 14, 18, 64, 40);
  g.bezierCurveTo(114, 18, 124, 74, 64, 112);
  g.fill();
});
const shadowTex = tex(64, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.9)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

// ---------- materials ----------
const M = {
  teal: new THREE.MeshStandardMaterial({ color: '#17484a', roughness: 0.9, flatShading: true }),
  tealDark: new THREE.MeshStandardMaterial({ color: '#0a2224', roughness: 0.9, flatShading: true }),
  horn: new THREE.MeshStandardMaterial({ color: '#2b2b30', roughness: 0.5, metalness: 0.2 }),
  tooth: new THREE.MeshStandardMaterial({ color: '#f2efe2', roughness: 0.4 }),
  goggle: new THREE.MeshBasicMaterial({ color: '#7ffcff' }),
  goggleRim: new THREE.MeshStandardMaterial({ color: '#111820', roughness: 0.4 }),
  mic: new THREE.MeshStandardMaterial({ color: '#c9ced6', metalness: 0.9, roughness: 0.25 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#ffd21f', roughness: 0.6 }),
  face: new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.6 }),
  stone: new THREE.MeshStandardMaterial({ color: '#b9b2a6', roughness: 0.9 }),
  pole: new THREE.MeshStandardMaterial({ color: '#202428', roughness: 0.6, metalness: 0.4 }),
  lampHead: new THREE.MeshBasicMaterial({ color: '#ffe2a6' }),
  stage: new THREE.MeshStandardMaterial({ color: '#15121c', roughness: 0.7 }),
};
const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.9 });
const winMat = new THREE.MeshStandardMaterial({ color: '#ffd28a', emissive: '#ffa64d', emissiveIntensity: 1.2 });
const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.95 });
const footMat = () => new THREE.MeshBasicMaterial({ color: '#33f0ff', transparent: true, opacity: 0, depthWrite: false });

// ---------- lights ----------
const hemi = new THREE.HemisphereLight('#6a86a8', '#1a1a22', 0.8);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff1d6', 0);
sun.position.set(8, 30, 12);
scene.add(sun);
const lamps = [];
for (const [x, z] of [[-5.5, -6], [5.5, -6], [-5.5, -22], [5.5, -22]]) {
  const p = new THREE.PointLight('#ffb35c', 0, 40, 1.6);
  p.position.set(x, 8, z);
  scene.add(p); lamps.push(p);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 8, 8), M.pole);
  pole.position.set(x, 4, z); scene.add(pole);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), M.lampHead);
  head.position.set(x, 8.2, z); scene.add(head);
}
const spotTarget = new THREE.Object3D();
spotTarget.position.set(0, 7, -12);
scene.add(spotTarget);
const spots = [];
[[-9, 22, -6, '#3ff6ff'], [9, 22, -6, '#ff4fd8'], [-7, 22, -20, '#ffd27a'], [7, 22, -20, '#ffffff']].forEach(([x, y, z, c]) => {
  const s = new THREE.SpotLight(c, 0, 90, 0.4, 0.5, 1.2);
  s.position.set(x, y, z);
  s.target = spotTarget;
  s.userData.k = 120;
  scene.add(s); spots.push(s);
});

// ---------- world ----------
const road = new THREE.Mesh(new THREE.PlaneGeometry(26, 220), roadMat);
road.rotation.x = -Math.PI / 2; road.position.set(0, 0, -70);
scene.add(road);

for (let i = 0; i < 10; i++) for (const s of [-1, 1]) {
  const h = 14 + rnd(i * 3 + s) * 10;
  const b = new THREE.Mesh(new THREE.BoxGeometry(9, h, 10), brickMat);
  b.position.set(s * 14, h / 2, 6 - i * 9);
  scene.add(b);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.8, 1.4), winMat);
    w.position.set(s * 9.45, 3 + r * 4.2, b.position.z - 2.2 + c * 4.4);
    scene.add(w);
  }
}
// town hall on the left, with a column front facing the street
const hall = new THREE.Mesh(new THREE.BoxGeometry(12, 22, 30), brickMat);
hall.position.set(-22, 11, -40); scene.add(hall);
const pediment = new THREE.Mesh(new THREE.BoxGeometry(13, 3, 31), brickMat);
pediment.position.set(-22, 23.5, -40); scene.add(pediment);
for (let c = 0; c < 6; c++) {
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 17, 12), M.stone);
  col.position.set(-15.4, 8.5, -52 + c * 5); scene.add(col);
}

// stage for the concert (visible in scene 3 only)
const stage = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 10), M.stage);
stage.position.set(0, 0.1, -12); scene.add(stage);

// ---------- monster ----------
function makeMonster() {
  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 7.3; root.add(hips);
  const body = new THREE.Group(); hips.add(body);

  const torso = new THREE.Mesh(new THREE.SphereGeometry(1.9, 28, 20), M.teal);
  torso.scale.set(1.15, 1.45, 1.0); torso.position.y = 1.4; body.add(torso);
  for (let i = 0; i < 70; i++) { // feathered spikes across the back and shoulders
    const a = (i / 70) * TAU;
    const dir = new THREE.Vector3(Math.cos(a), 0.35 + 0.3 * rnd(i), Math.sin(a) * 0.6).normalize();
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.0 + rnd(i + 9) * 0.6, 5), M.tealDark);
    spike.position.copy(dir).multiplyScalar(2.3).add(V3(0, 1.6, 0));
    spike.quaternion.setFromUnitVectors(V3(0, 1, 0), dir);
    body.add(spike);
  }

  const head = new THREE.Group(); head.position.set(0, 5.1, 0.3); body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(1.15, 28, 20), M.teal);
  skull.scale.set(1, 0.92, 1.05); head.add(skull);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.55, 0.55); head.add(jaw);
  const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.38, 1.1), M.tealDark);
  jawMesh.position.set(0, -0.12, 0.1); jaw.add(jawMesh);
  for (let i = 0; i < 7; i++) { // sharp teeth, upper row from the head, lower row from the jaw
    const x = -0.5 + i * 0.167;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 6), M.tooth);
    top.position.set(x, -0.4, 0.88); top.rotation.x = Math.PI; head.add(top);
    const bot = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.25, 6), M.tooth);
    bot.position.set(x, 0.02, 0.9); jaw.add(bot);
  }
  const goggle = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.5, 0.2), M.goggle);
  goggle.position.set(0, 0.42, 1.0); head.add(goggle);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.66, 0.14), M.goggleRim);
  rim.position.set(0, 0.42, 0.95); head.add(rim);
  for (const s of [-1, 1]) { // curved horns
    const curve = new THREE.CatmullRomCurve3([
      V3(s * 0.75, 0.6, -0.1), V3(s * 1.25, 1.5, 0.1), V3(s * 1.1, 2.5, 0.3), V3(s * 0.45, 2.7, 0.2),
    ]);
    head.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.18, 10, false), M.horn));
  }

  const mkArm = (s) => {
    const p = new THREE.Group(); p.position.set(s * 2.0, 3.6, 0); body.add(p);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.2, 6, 12), M.teal);
    upper.position.y = -1.6; p.add(upper);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.9, 0.9), M.tealDark);
    hand.position.y = -3.4; p.add(hand);
    return p;
  };
  const armL = mkArm(1), armR = mkArm(-1);
  const mic = new THREE.Group();
  mic.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 10), M.mic));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), M.mic);
  ball.position.y = 0.65; mic.add(ball);
  mic.position.set(0, -3.4, 0.9); mic.rotation.x = -0.4;
  armR.add(mic);

  const mkLeg = (s) => {
    const hip = new THREE.Group(); hip.position.set(s * 1.0, 0, 0); hips.add(hip);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.85, 2.0, 6, 12), M.teal);
    thigh.position.y = -1.85; hip.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -3.7; hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.75, 2.0, 6, 12), M.teal);
    shin.position.y = -1.75; knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 2.6), M.tealDark);
    foot.position.set(0, -3.3, 0.5); knee.add(foot);
    return { hip, knee };
  };
  const legL = mkLeg(1), legR = mkLeg(-1);

  // long fake shadow stretching away from the camera from the feet
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(10, 46),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.7 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.05, -22);
  root.add(shadow);

  return { root, hips, body, torso, head, jaw, armL, armR, mic, legL, legR };
}
function V3(x, y, z) { return new THREE.Vector3(x, y, z); }
const mon = makeMonster();
scene.add(mon.root);

// ---------- R6-style avatars ----------
const SHIRTS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#eeeeee', '#ff7043', '#00acc1'];
const PANTS = ['#1b3a7a', '#2e7d32', '#37474f', '#5d4037', '#263238'];
function makeAvatar(i) {
  const shirt = new THREE.MeshStandardMaterial({ color: SHIRTS[i % SHIRTS.length], roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: PANTS[i % PANTS.length], roughness: 0.8 });
  const root = new THREE.Group();
  scene.add(root);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 0.5), shirt);
  torso.position.y = 1.5; root.add(torso);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55),
    [M.yellow, M.yellow, M.yellow, M.yellow, M.face, M.yellow]);
  head.position.y = 2.28; root.add(head);
  const arm = (x) => {
    const p = new THREE.Group(); p.position.set(x, 1.95, 0); root.add(p);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.95, 0.4), shirt);
    m.position.y = -0.48; p.add(m);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.25, 0.42), M.yellow);
    h.position.y = -1.05; p.add(h);
    return p;
  };
  const leg = (x) => {
    const p = new THREE.Group(); p.position.set(x, 1.0, 0); root.add(p);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.0, 0.45), pants);
    m.position.y = -0.5; p.add(m);
    return p;
  };
  return { root, armL: arm(0.7), armR: arm(-0.7), legL: leg(0.25), legR: leg(-0.25) };
}
const avatars = [];
for (let i = 0; i < 20; i++) avatars.push(makeAvatar(i));
function poseAvatar(av, p) {
  av.armL.rotation.x = p.armL || 0;
  av.armR.rotation.x = p.armR || 0;
  av.legL.rotation.x = p.legL || 0;
  av.legR.rotation.x = p.legR || 0;
  av.root.position.y = p.y || 0;
}
const crowdPos = (k) => {
  const a = lerp(-1.1, 1.1, k / 11);
  return [Math.sin(a) * 6.5, -12 + Math.cos(a) * 6.5];
};

// ---------- footprints (scene 2) ----------
const S1_STEPS = [1.0, 2.2, 3.4, 4.6, 5.8, 7.0];
const S2_STEPS = Array.from({ length: 12 }, (_, k) => 7.8 + k * 0.6);
const footprints = S2_STEPS.map((_, k) => {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), footMat());
  m.rotation.x = -Math.PI / 2;
  m.position.set(k % 2 ? 1.5 : -1.5, 0.03, 0);
  scene.add(m);
  return m;
});
const monsterZ = (t) => {
  if (t < 7.5) return lerp(-40, -22, t / 7.5);
  if (t < 15) return lerp(-24, -17, (t - 7.5) / 7.5);
  if (t < 16) return lerp(-17, -12, t - 15);
  return -12;
};
const SHAKES = [...S1_STEPS.map((s) => [s, 0.3]), ...S2_STEPS.map((s) => [s, 0.55]), [18.0, 0.5]];
const shakeAt = (t) => {
  let a = 0;
  for (const [s, A] of SHAKES) if (t >= s) a += A * Math.exp(-(t - s) * 9);
  return a;
};

// ---------- confetti (scene 4) ----------
const CONF_N = 300;
const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.3),
  new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), CONF_N);
const CCOL = ['#ff4fd8', '#ffea28', '#3ff6ff', '#7dff6a', '#ff7a3d', '#ffffff'];
const cc = new THREE.Color();
for (let i = 0; i < CONF_N; i++) confetti.setColorAt(i, cc.set(CCOL[i % CCOL.length]));
confetti.instanceColor.needsUpdate = true;
confetti.visible = false;
scene.add(confetti);
const dummy = new THREE.Object3D();

// ---------- hearts (scene 3) ----------
const hearts = [];
for (let i = 0; i < 40; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthWrite: false }));
  s.visible = false; s.scale.set(0.9, 0.9, 1);
  scene.add(s); hearts.push(s);
}

// ---------- scene visibility and setup ----------
const avatarsS2 = avatars.slice(0, 5);
const avatarsS3 = avatars.slice(5, 17);

const SKY_BLEND_START = 22.5;
function setTime(t) {
  const tt4 = Math.max(0, t - SKY_BLEND_START);
  const dayK = ease((t - SKY_BLEND_START) / 1.5);
  const inS2 = t >= 7.5 && t < 15;
  const inS3 = t >= 15 && t < 22.5;
  const inS4 = t >= 22.5;

  // sky, fog and light
  scene.background.copy(DUSK).lerp(DAY, dayK);
  scene.fog.color.copy(DUSK).lerp(DAY, dayK);
  scene.fog.density = t < 7.5 ? 0.018 : t < 15 ? 0.02 : t < 22.5 ? 0.015 : lerp(0.015, 0.006, dayK);
  hemi.intensity = lerp(0.8, 1.2, dayK);
  sun.intensity = dayK * 2.2;
  const spotK = inS3 ? 1 : 0;
  spots.forEach((s) => { s.intensity = spotK * s.userData.k; });
  lamps.forEach((l) => { l.intensity = (1 - dayK) * 120; });
  road.material.color.copy(new THREE.Color('#ffffff')).lerp(new THREE.Color('#f2c4a0'), dayK);
  roadTex.offset.y = inS2 ? -(t - 7.5) * 0.8 : 0;
  stage.visible = inS3;
  confetti.visible = inS4;

  // monster: walk, breathe, turn head, sing, dance
  const mz = monsterZ(t);
  const walking = t < 16;
  const period = t < 7.5 ? 2.4 : t < 15 ? 1.2 : 1.0;
  const ph = walking ? (TAU * t) / period : 0;
  const stride = walking ? 0.45 : 0;
  mon.root.position.set(0, inS3 ? 0.7 : 0, mz);
  if (inS4) {
    const bnc = Math.abs(Math.sin((Math.PI * tt4) / 0.5));
    mon.root.position.y = bnc * 0.6;
    mon.root.position.z = -12;
    mon.root.rotation.y = 0.3 * Math.sin(TAU * tt4 * 0.5);
  } else {
    mon.root.rotation.y = 0;
  }
  mon.legL.hip.rotation.x = stride * Math.sin(ph);
  mon.legR.hip.rotation.x = -stride * Math.sin(ph);
  mon.legL.knee.rotation.x = walking ? 0.25 * Math.max(0, Math.sin(ph + 1)) : 0;
  mon.legR.knee.rotation.x = walking ? 0.25 * Math.max(0, -Math.sin(ph + 1)) : 0;
  mon.torso.scale.y = t < 7.5 ? 1.45 + 0.06 * Math.sin((TAU * t) / 3.2) : 1.45 + 0.02 * Math.sin((TAU * t) / 1.5);
  mon.head.rotation.y = t < 7.5 ? 0.45 * Math.sin((TAU * t) / 6) : inS2 ? 0.2 * Math.sin((TAU * t) / 4) : 0;
  mon.head.rotation.x = t >= 18 && t < 22.5 ? -0.2 : 0;
  mon.hips.rotation.z = inS3 ? 0.12 * Math.sin(TAU * 0.5 * t) : 0;
  mon.body.rotation.z = 0;
  mon.armL.rotation.x = walking ? -0.3 * Math.sin(ph) : 0;
  mon.armR.rotation.x = walking ? 0.3 * Math.sin(ph) : 0;
  mon.jaw.rotation.x = 0.05;
  mon.mic.visible = inS3;

  if (inS3) {
    const belt = t >= 18 && t < 22;
    mon.armR.rotation.x = belt ? -1.3 : -2.4 + 0.5 * Math.sin(TAU * 2 * t);
    mon.armL.rotation.x = belt ? -2.6 + 0.6 * Math.sin(TAU * 2 * t) : -0.4;
    mon.jaw.rotation.x = belt ? 0.25 + 0.2 * Math.sin(TAU * 3 * t) : 0.05;
  }
  if (inS4) {
    const bnc = Math.abs(Math.sin((Math.PI * tt4) / 0.5));
    const up = -2.5 + 0.4 * Math.sin(TAU * 2 * tt4);
    mon.armL.rotation.x = up;
    mon.armR.rotation.x = up;
    mon.jaw.rotation.x = 0.15 + 0.1 * bnc;
  }

  // avatars
  avatars.forEach((av) => { av.root.visible = false; });
  if (inS2) {
    avatarsS2.forEach((av, i) => {
      av.root.visible = true;
      av.root.position.set(-2.4 + i * 1.2, 0, 0);
      av.root.rotation.y = 0;
      const p = (TAU * t) / 0.6 + i;
      poseAvatar(av, { armL: -0.9 * Math.sin(p), armR: 0.9 * Math.sin(p), legL: 0.9 * Math.sin(p), legR: -0.9 * Math.sin(p), y: 0.08 * Math.abs(Math.sin(p)) });
    });
  }
  if (inS3) {
    avatarsS3.forEach((av, k) => {
      av.root.visible = true;
      const [x, z] = crowdPos(k);
      av.root.position.set(x, 0, z);
      faceTo(av.root, 0, -12);
      poseAvatar(av, { armL: -2.6, armR: -2.6, y: 0.03 * Math.sin(TAU * t + k) });
    });
  }
  if (inS4) {
    const bnc = Math.abs(Math.sin((Math.PI * tt4) / 0.5));
    avatars.forEach((av, i) => {
      av.root.visible = true;
      const a = (i / 20) * TAU;
      av.root.position.set(Math.sin(a) * 8, 0, -12 + Math.cos(a) * 8);
      faceTo(av.root, 0, -12);
      const up = -2.8 + 0.5 * Math.sin(TAU * 2 * tt4);
      poseAvatar(av, { armL: up, armR: up, legL: 0.3 * Math.sin(TAU * 2 * tt4), legR: -0.3 * Math.sin(TAU * 2 * tt4), y: bnc * 0.35 });
    });
  }

  // footprints
  footprints.forEach((m, k) => {
    const st = S2_STEPS[k];
    const age = t - st;
    m.position.z = monsterZ(st);
    m.position.x = k % 2 ? 1.5 : -1.5;
    m.material.opacity = age >= 0 && age < 8 ? (1 - age / 8) * 0.85 * (0.85 + 0.15 * Math.sin(TAU * 2 * t)) : 0;
  });

  // hearts rising from the stunned crowd (15.6s-22.5s)
  hearts.forEach((h, i) => {
    const st = 15.6 + (i % 20) * 0.25 + Math.floor(i / 20) * 0.9;
    const life = 2.4;
    const age = t - st;
    if (age < 0 || age > life) { h.visible = false; return; }
    const [cx, cz] = crowdPos(i % 12);
    h.visible = true;
    h.position.set(cx + (rnd(i) - 0.5) * 0.8, 2.8 + age * 1.3, cz);
    h.material.opacity = 1 - age / life;
  });

  // confetti falling (22.5s-30s)
  if (inS4) {
    for (let i = 0; i < CONF_N; i++) {
      const x = (rnd(i * 3.1) - 0.5) * 40;
      const z = -40 + rnd(i * 7.7) * 50;
      const fall = (rnd(i * 1.3) * 14 + tt4 * (1.2 + rnd(i) * 1.2)) % 14;
      dummy.position.set(x + Math.sin(tt4 * 2 + i) * 0.6, 14 - fall, z);
      dummy.rotation.set(tt4 * 3 + i, tt4 * 2 + i * 0.5, 0);
      dummy.updateMatrix();
      confetti.setMatrixAt(i, dummy.matrix);
    }
    confetti.instanceMatrix.needsUpdate = true;
  }

  // camera per scene, plus footstep shake
  const cam = new THREE.Vector3();
  const look = new THREE.Vector3();
  if (t < 7.5) {
    const k = ease(t / 7.5);
    cam.set(0, 0.8, 5);
    look.set(0, lerp(0.5, 9.5, k), lerp(-20, -26, k));
    camera.fov = lerp(55, 50, k);
  } else if (t < 15) {
    cam.set(0, 2.6, 12);
    look.set(0, 2.4, -4);
    camera.fov = 50;
  } else if (t < 22.5) {
    cam.set(0, 5, 16 - (t - 15) * 0.3);
    look.set(0, 6, -12);
    camera.fov = 50;
  } else {
    cam.set(Math.sin(tt4 * 0.25) * 2, 6, 19);
    look.set(0, 4.5, -12);
    camera.fov = 50;
  }
  const sh = shakeAt(t);
  cam.x += sh * Math.sin(t * 40);
  cam.y += sh * 0.6 * Math.cos(t * 47);
  camera.position.copy(cam);
  camera.lookAt(look);
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
}

window.setTime = setTime;
setTime(0);
window.ready = true;
