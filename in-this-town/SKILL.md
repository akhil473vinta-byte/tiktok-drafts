---
name: in-this-town
description: Render a vertical “In this town” 3D cartoon with block characters, animal reveals, falling props, coins, one-word captions, a clear narrator and sound effects. Use for a game-style story short, a variant of the animal-throw reel, or a new episode built from this town. Runs locally with Three.js, Chrome, FFmpeg and a narrator (macOS say or espeak-ng).
---

# In this town

Deliver a playable MP4 and the editable story JSON. All models, poses, lighting, camera moves, particles, captions, music and sound effects are built in code. No account or generated footage is required.

## Render

Run from the folder containing this file. Use Node 20+, Chrome or Chromium with WebGL2 and FFmpeg with libx264. Set CHROME_PATH if Chrome is in a custom location.

Narration always needs a real speech engine, checked in this order:
1. macOS `say` (built in).
2. `espeak-ng` on Linux. It uses pitch 45 and speed 165 with a warmth EQ and light compression. Install with `apt-get install -y espeak-ng`.
3. `edge-tts` when it is installed and the machine is online.

If none is found the render stops with an error, so it never produces a silent video. An audio file passed with `--audio` replaces narration and effects.

Install the pinned JS packages once with `npm ci --ignore-scripts --no-audit --no-fund`. The install needs npm packages, rendering works offline. Use a fresh output path because the renderer replaces the file there.

```sh
node scripts/make.mjs --out "$HOME/Movies/town.mp4"
```

The default episode is the 45-second animal story. For an original short, copy examples/payday.json to a working directory. For a longer episode start from examples/animals.json and drop its words array when changing the dialogue. Keep the bundled examples intact.

```sh
node scripts/make.mjs --plan examples/payday.json --sheet --out shots.jpg
node scripts/make.mjs --plan examples/payday.json --still 5.9 --width 540 --out cover.jpg
node scripts/make.mjs --plan examples/payday.json --out payday.mp4
```

For a quick motion check use `--width 540 --fps 15 --limit 6 --silent`. Defaults are 1080 by 1920 at 30 fps. Use widths divisible by 18. Check the sheet for framing, inspect fast reveals in motion, then verify duration, sound and captions in the full export.

A 15-second voice and props test ships as examples/voice-test.json. It shows the narrator, the props showcase, a head drop, a giant reveal and a pizza rain.

```sh
node scripts/make.mjs --plan examples/voice-test.json --out voice-test.mp4
```

## Make a different episode

Open on one impossible town rule. Show the consequence before explaining it. Build from one small example to a larger one and end on a visual punchline. Match each spoken noun to its reveal. For an app story use its actual mechanic as the rule. Avoid adding a product claim the user hasn't supplied.

- Set duration in seconds. The shots array starts at zero, in strictly increasing seconds. Each shot lasts until the next at value. The last runs to duration.
- Set lines to pairs of start seconds and spoken text. Aim for 2–3 words per second. The narrator fits each line to the gap before the next one. Write numbers as spoken when needed. Use `--voice Samantha` on Mac or an installed espeak-ng voice such as `en-us`. Set music to false to mute the backing melody.
- To supply a finished soundtrack use `--audio /path/to/audio.wav` or an MP4 with audio. For precise captions provide words as ordered triples of start seconds, end seconds and display text. Set captions to false to turn off subtitles.
- Match name, shirt, years, reps, count and captionColor to the dialogue. Use hex colors. Keep names short. The flock looks best with 10–50 penguins.

### Scenes

| Scene | Action and options |
| --- | --- |
| street, aerial, training | Tracking shot or flyover of the neighborhood |
| hero, best, shrug | Name reveal, camera address or surprised close-up of the lead |
| pitch | Thrower id from 0 to 5 and food: apple, banana, carrot, steak, burger |
| flight | Match food to the last pitch. Add kind “river” for the low flight |
| pet | Choose pet from frog, fox, lion, penguin, gorilla. Set coins to true for a burst |
| garage, lineup, walk, door | Gorilla in the garage, distance ladder, approaching lion and doorstep reaction |
| timer, coins, reward | Penguin countdown, group payout and lion reward |
| pool, flock, rest | Lounger, penguin crowd and years reveal |
| gym | Set id for pull-ups. Use 5 for Grandma and allow three seconds for her reps counter. Optional sunset |
| clouds | Burger above the clouds with day counter |
| **showcase** | All new props in two rows, turning slowly. Good for an intro or a product lineup |
| **rain_from_sky** | Props fall from above and pile up around the character (see options below) |
| **head_stack** | Props drop onto the character’s head and stay there while they walk |
| **scale_character** | Shrinks or grows the character over the shot (see options below) |
| **camera_shake** | Still reaction shot with a BOOM label and a screen shake that settles |

The cast IDs are 0 for the lead, 1 for the blond thrower, 2 for the yellow shirt, 3 for the teacher, 4 for the green shirt and 5 for Grandma. The default story demonstrates every original shot type.

### New props

Use these names in `prop` fields: `pizza`, `cash_stack`, `crown`, `ufo`, `cat`, `dog`, `robot`, `anvil`, `coin`. The food names `banana`, `apple`, `burger`, `carrot` and `steak` also work as props. Each prop is about one metre tall and stands on its base.

### New actions and options

- **rain_from_sky**: `prop` (default `banana`), `count` (default 40, use 30–50 for a pile-up), `window` (seconds for all items to start falling, default 1.6), `spread` (how far items scatter in metres, default 3.4), `id` (character in the middle, default 0). Items land and pile higher over time.
- **head_stack**: `prop` (default `banana`), `count` (default 1, objects stack on top of each other), `headY` (landing height in metres, default 3.3, the top of the head), `id` (default 0). The character walks side to side while the objects stay on the head.
- **scale_character**: `scale` (0.3 for tiny, 3 for giant, default 3), `id` (default 0). The scale eases in over the shot, and the camera backs off so a giant still fills the frame.
- **camera_shake**: a still shot that shakes the screen, with a BOOM label. Any other shot can shake too by adding `"shake": 0.35` (amplitude in metres). The shake decays over about a quarter of a second after the shot starts.

Sound effects match these actions automatically: a whoosh when rain starts, a thud on each landing or hit, a rising bwoop for scale changes, and the coin chime on payouts. The marimba music runs under everything unless `music` is false.

### Example shots

```json
{"at": 8, "scene": "head_stack", "prop": "anvil", "shake": 0.35},
{"at": 11, "scene": "scale_character", "scale": 3},
{"at": 13, "scene": "rain_from_sky", "prop": "pizza", "count": 40, "window": 1}
```

### Custom geometry

For a premise that needs an entirely new object, add it to `prop()` in a copy of scripts/town.js. Build it at the origin with the existing helpers (`B`, `R`, `O`, `D`, `C`, `G`, `F`), then stage it in choreograph. Characters face +Z. Use local shot time `s` for seconds or `p` for progress from 0 to 1, so a single-frame preview matches the movie. Keep the text and action away from the bottom quarter reserved for captions.
