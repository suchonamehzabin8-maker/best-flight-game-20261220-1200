# Aurora Freight

[![make.fun competition](https://make.fun/badge/best-flight-game-20261220-1200.svg?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)](https://make.fun/c/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/suchonamehzabin8-maker/best-flight-game-20261220-1200/rank.svg?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)](https://make.fun/c/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/suchonamehzabin8-maker/best-flight-game-20261220-1200/reward.svg?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)](https://make.fun/c/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Night cargo runs over the frozen north. You are the pilot of a ski-equipped
bush plane serving a string of arctic research stations under the aurora
borealis: thread the beacon rings, parachute supplies to lit huts in the
snow, and bring her home onto a lamp-lit ice strip when the whiteout closes
in. A complete flight game in plain canvas 2D — no libraries, no assets, no
network; every pixel and every sound is procedural.

## How to play

Serve the game folder and open it in a desktop browser:

```
node serve.ts --port 8417
# then open http://localhost:8417
```

Pick a mission with **1**, **2** or **3** (or click its card), read the
briefing, and press **Enter** to roll. Throttle up with **W**, rotate at
55 kt, and fly the objective shown top-left; the gold diamond and the
compass bug always point at your next target. Finish the objective, land
back on the ice strip, and stop to earn your debrief grade (S/A/B/C/D).
Scores accumulate into a campaign total across the three missions.

## Missions

1. **Beacon Run** — thread 8 glowing rings in order over the tundra.
   Dead-centre hits score more; then land back at the strip.
2. **Supply Drop** — six parachute crates, four research stations.
   Press **Space** to drop; lead the target and mind the wind, because
   closer drops score more. Then come home.
3. **Whiteout Landing** — a snow squall, crosswind gusts, and one lit
   strip. You start on final, gear down and flaps set: touch down under
   700 ft/min, wings level, and stop on the ice.

## Controls

| Key | Action |
| --- | --- |
| W / S (or Shift / Ctrl) | Throttle up / down |
| ↑ / ↓ | Climb / descend |
| ← / → or A / D | Bank and turn |
| Mouse drag (hold button) | Gentle steering |
| Space | Drop a supply crate (mission 2) |
| F | Flaps (up / takeoff / landing) |
| G | Skis (gear) up / down |
| B | Brake on the ground |
| P or Esc | Pause |
| R | Restart mission |
| T | Back to title |
| M | Mute |

Watch the stall: slow down too much and the horn sounds, the airframe
buffets, and the nose drops on its own. Climbing bleeds speed, diving
gains it; fuel burns with throttle; hard arrivals bend the hull. A gentle
stop on the home strip refuels and repairs you.

## Under the hood

- `game/src/world.js` — seeded arctic: value-noise tundra, frozen lakes,
  pine forest, a mountain rim, research stations, beacon rings.
- `game/src/render.js` — hand-rolled perspective projector: aurora
  curtains, heightfield terrain, lit stations, the chase-view aircraft,
  backlit round gauges, compass tape and minimap.
- `game/src/main.js` — flight model (energy, stall, gusts, ground
  handling), mission logic, scoring and grades.
- `game/src/audio.js` — procedural WebAudio: radial-engine putter,
  slipstream wind, chimes, stall horn, impact thuds.
- `game/src/input.js` — keyboard and mouse-drag steering.

Screenshot poses are built in: `?shot=cover`, `?shot=title`, `?shot=drop`
and `?shot=whiteout` freeze composed scenes (see `shots.json`).
