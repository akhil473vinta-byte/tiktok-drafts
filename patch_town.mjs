// Patches in-this-town/scripts/town.js in place with the new props, scenes and screen shake.
// Every anchor must match exactly once, otherwise the script stops without writing.
import fs from 'node:fs';

const file = 'in-this-town/scripts/town.js';
let src = fs.readFileSync(file, 'utf8');

if (src.includes("case 'rain_from_sky'")) {
  console.log('town.js already has the new scenes; nothing to do');
} else {
  const propBlock = `// Seeded per-item noise in 0..1, so falling objects land in the same place on every frame.
const hash = (a, b) => {
  const v = sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - floor(v);
};
// Props are built at the origin, about one metre tall, and placed with group().
// Food types reuse the snack builder. Names: pizza, cash_stack, crown, ufo, cat, dog, robot, anvil, coin.
function prop(type) {
  if (['banana', 'apple', 'burger', 'carrot', 'steak'].includes(type)) return snack(type);
  if (type === 'coin') {
    D(0xffa912, 0, 0, 0, 1, 0.159, 1, PI / 2);
    D(lemon, 0, 0, 0, 0.84, 0.185, 0.84, PI / 2);
    for (let i of sides) draw('star', 0xffaf0a, 0, 0, i * 0.1, 0.581, 0.581, 0.151, 0, i < 0 ? PI : 0);
  } else if (type === 'pizza') {
    D(0xe9a94b, 0, 0, 0, 1.1, 0.1, 1.1);
    D(0xffd457, 0, 0.06, 0, 1, 0.04, 1);
    for (let j = 0; j < 6; j++) O(0xc3242f, 0.4 * sin(j * 1.05), 0.1, 0.4 * cos(j * 1.05), 0.2, 0.05, 0.2);
  } else if (type === 'cash_stack') {
    for (let i = 0; i < 4; i++) {
      B(0x4e9e52, 0, 0.06 + i * 0.12, 0, 1.2, 0.1, 0.62, 0, 0.2 * i);
      B(0xf4f1d6, 0, 0.06 + i * 0.12, 0, 0.25, 0.104, 0.63, 0, 0.2 * i);
    }
  } else if (type === 'crown') {
    draw('ring', 0xffc62b, 0, 0.12, 0, 1, 1, 1, PI / 2);
    for (let j = 0; j < 5; j++) {
      const a = (j * tau) / 5;
      C(0xffc62b, 0.44 * cos(a), 0.36, 0.44 * sin(a), 0.2, 0.4, 0.2);
      O(0xff3d6e, 0.44 * cos(a), 0.12, 0.44 * sin(a), 0.1, 0.1, 0.1);
    }
  } else if (type === 'ufo') {
    D(0xaab4c8, 0, 0, 0, 1.35, 0.22, 1.35);
    O(0x9ee9ff, 0, 0.2, 0, 0.62, 0.42, 0.62);
    for (let j = 0; j < 6; j++) O(0xffea5a, 0.5 * cos((j * tau) / 6), -0.08, 0.5 * sin((j * tau) / 6), 0.12, 0.12, 0.12);
  } else if (type === 'cat') {
    O(0xff9f43, 0, 0.32, 0, 0.5, 0.42, 0.6);
    O(0xff9f43, 0, 0.66, 0.24, 0.44, 0.4, 0.42);
    C(0xff9f43, -0.12, 0.92, 0.24, 0.14, 0.22, 0.1);
    C(0xff9f43, 0.12, 0.92, 0.24, 0.14, 0.22, 0.1);
    for (let i of sides) O(ink, i * 0.11, 0.7, 0.43, 0.07, 0.07, 0.04);
    B(0xff9f43, 0, 0.5, -0.45, 0.1, 0.1, 0.55, 0.6);
  } else if (type === 'dog') {
    B(0xb5713d, 0, 0.32, 0, 0.52, 0.42, 0.7);
    O(0xc9824e, 0, 0.68, 0.3, 0.46, 0.42, 0.42);
    B(0xe0a46f, 0, 0.56, 0.56, 0.26, 0.2, 0.22);
    O(ink, 0, 0.6, 0.7, 0.08, 0.07, 0.07);
    for (let i of sides) {
      O(ink, i * 0.12, 0.72, 0.5, 0.07, 0.07, 0.04);
      B(0x6b3d20, i * 0.23, 0.6, 0.3, 0.13, 0.34, 0.13);
    }
    B(0xb5713d, 0, 0.5, -0.46, 0.1, 0.1, 0.4, 0.8);
  } else if (type === 'robot') {
    B(0x9aa8ba, 0, 0.45, 0, 0.62, 0.7, 0.48);
    B(0xd6e0ec, 0, 1.0, 0, 0.56, 0.44, 0.46);
    for (let i of sides) B(0x35e6ff, i * 0.14, 1.02, 0.24, 0.12, 0.1, 0.04);
    B(0x667085, 0, 1.3, 0, 0.04, 0.22, 0.04);
    O(0xff4d6d, 0, 1.44, 0, 0.12, 0.12, 0.12);
    for (let i of sides) B(0x7a8699, i * 0.16, 0.12, 0, 0.2, 0.24, 0.3);
  } else if (type === 'anvil') {
    B(0x3b3b44, 0, 0.08, 0, 0.8, 0.16, 0.5);
    B(0x3b3b44, 0, 0.26, 0, 0.42, 0.2, 0.36);
    B(0x4b4b56, 0, 0.42, 0, 1, 0.14, 0.52);
    C(0x4b4b56, 0.66, 0.42, 0, 0.26, 0.4, 0.26, 0, 0, -PI / 2);
  } else throw Error('Unknown prop ' + type);
}
`;

  const sceneBlock = `    case 'rain_from_sky': {
      // Props fall from above and pile up around the character. Defaults: 40 items over 1.6 s.
      suburb();
      group(0, 0.031, 0, 0, 1, () => person(shot.id ?? 0, { amazed: p > 0.3 }));
      const count = shot.count ?? 40,
        win = shot.window ?? 1.6,
        spread = shot.spread ?? 3.4,
        type = shot.prop ?? 'banana';
      for (let i = 0; i < count; i++) {
        const start = (i / count) * win;
        if (s < start) continue;
        const f = clamp((s - start) / 0.75),
          land = 0.1 + hash(i, 3) * 0.7 + (i / count) * 1.4,
          x = (hash(i, 1) - 0.5) * spread,
          z = (hash(i, 2) - 0.5) * spread,
          y = f < 1 ? land + (14 - land) * (1 - f) ** 2 : land,
          yaw = f < 1 ? s * 8 + i : i * 0.7;
        group(x, y, z, yaw, 0.85, () => prop(type));
      }
      view(0.6, 2.6 + 1.5 * p, 7.6 - 0.8 * p, 0, 1.6, 0, 56);
      break;
    }
    case 'head_stack': {
      // Objects drop onto the character's head and stay there while they walk.
      // Defaults: one object, landing at headY 3.3 m (top of the head), first drop at 0.3 s, 0.5 s apart.
      suburb();
      const type = shot.prop ?? 'banana',
        count = shot.count ?? 1,
        headY = shot.headY ?? 3.3,
        walkX = mix(-0.8, 0.8, ease(p));
      group(walkX, 0.031, 0, 0, 1, () => person(shot.id ?? 0, { walk: 1, wave: p > 0.75 }));
      for (let i = 0; i < count; i++) {
        const start = 0.3 + i * 0.5;
        if (s < start) continue;
        const f = clamp((s - start) / 0.45),
          land = headY + i * 0.24,
          y = f < 1 ? land + (7 - land) * (1 - f) ** 2 : land;
        group(walkX, y, 0, f < 1 ? s * 9 : 0, 0.9, () => prop(type));
      }
      view(0.5 + walkX * 0.4, 2.2 + 0.1 * p, 7.2, walkX, 2.6, 0, 50);
      break;
    }
    case 'scale_character': {
      // Shrinks or grows the character over the shot. shot.scale is 0.3 (tiny) to 3 (giant).
      suburb();
      // The camera backs off as the character grows, so a giant still fills the frame and reads as big.
      const sz = mix(1, shot.scale ?? 3, ease(p));
      group(0, 0.031 * sz, 0, 0, sz, () => person(shot.id ?? 0, { wave: p > 0.5 }));
      view(0.229, 1.668 + 0.9 * (sz - 1), 6.91 + 2.5 * (sz - 1), 0, 1.836 * sz, 0);
      break;
    }
    case 'camera_shake':
      // A still reaction shot. The screen shakes and then settles.
      suburb();
      group(0, 0.031, 0, 0, 1, () => person(shot.id ?? 0, { amazed: true }));
      view(0.3, 1.9, 6.4, 0, 1.9, 0);
      label('BOOM!', 0, 3.2, 0, 0.14);
      break;
    case 'showcase': {
      // Every new prop in a row, turning slowly.
      field();
      ['pizza', 'cash_stack', 'crown', 'ufo', 'cat', 'dog', 'robot', 'anvil'].forEach((type, i) =>
        group(-1.6 + (i % 4) * 1.07, 0, -(i >> 2) * 2, t * 0.8 + i, 1.1, () => prop(type)),
      );
      view(0, 2.2, 8.5, 0, 0.9, -1, 52);
      break;
    }
`;

  const edits = [
    [
      "const out = document.createElement('canvas'),",
      `let shake = 0; // screen-shake amplitude for the current shot, decays after impact
const out = document.createElement('canvas'),`,
    ],
    ['  cam.position.set(x, y, z);', '  cam.position.set(x + shake * sin(t * 47), y + shake * 0.7 * cos(t * 53), z);'],
    ['function coin(x, y, z, size, rot) {', propBlock + 'function coin(x, y, z, size, rot) {'],
    ["    case 'pool':", sceneBlock + "    case 'pool':"],
    [
      '  q = shot.scene;',
      `  q = shot.scene;
  shake = (shot.shake ?? (q === 'camera_shake' ? 0.3 : 0)) * Math.exp(-s * 4);`,
    ],
  ];

  for (const [anchor, replacement] of edits) {
    const hits = src.split(anchor).length - 1;
    if (hits !== 1) throw Error(`Anchor found ${hits} times, expected 1: ${anchor.slice(0, 60)}`);
    src = src.replace(anchor, () => replacement);
  }
  fs.writeFileSync(file, src);
  console.log('patched town.js:', src.length, 'bytes');
}
