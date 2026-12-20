// Aurora Freight — boot, game state, flight model and mission logic.
// You are the night pilot for a string of arctic research stations:
// thread beacon rings, parachute supplies through the aurora light, and
// bring her home onto a lit ice strip when the whiteout closes in.
// Drawing lives in render.js, the seeded world in world.js, procedural
// sound in audio.js, keys and mouse in input.js. No assets, no network.

import { Renderer } from './render.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { terrainHeight, plantTrees, makeStars, STATIONS, RINGS, RUNWAY } from './world.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = new Renderer(canvas, plantTrees(), makeStars());
const sound = new Sound();
const input = new Input(canvas, () => sound.wake());

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
function angleLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

const MISSIONS = [
  {
    name: 'Mission 1 · Beacon Run',
    brief: [
      'The beacon chain is lit from the strip to the far tundra.',
      'Thread all 8 golden rings in order — centre hits score more —',
      'then bring her home and stop on the ice strip.',
    ],
    weather: 0, windSpd: 3.5, windDir: 2.4,
  },
  {
    name: 'Mission 2 · Supply Drop',
    brief: [
      'Four research stations are waiting on food, fuel and mail.',
      'Press SPACE to parachute a crate — six crates, four stations.',
      'Closer drops score more. Then land back at the strip.',
    ],
    weather: 0.08, windSpd: 5, windDir: 5.6,
  },
  {
    name: 'Mission 3 · Whiteout Landing',
    brief: [
      'A snow squall has swallowed the valley and the gusts are up.',
      'You are on final for the lit ice strip, gear down, flaps set.',
      'Touch down gentle — under 700 ft/min — and stop on the strip.',
    ],
    weather: 1, windSpd: 11, windDir: 3.6,
  },
];

const G = {
  screen: 'title', t: 0, mission: 0, missionName: MISSIONS[0].name,
  briefLines: MISSIONS[0].brief, objText: '', objSub: '',
  score: 0, elapsed: 0, campaign: 0, titleSel: 0, uiRects: [],
  weather: 0, wind: { dir: 2.4, spd: 3.5 }, muted: false,
  target: null, message: null, crates: [], cratesLeft: 6,
  ringIdx: 0, ringsDone: RINGS.map(() => false),
  delivered: STATIONS.map(() => false),
  objectivesDone: false, debrief: null, overTitle: '', overSub: '',
  cam: { h: 0, p: 0 }, shot: null, touchdown: null, landedOnce: false,
  plane: null,
};

function freshPlane() {
  return {
    x: 0, y: 2.2, z: -330, heading: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, fuel: 100, hull: 100, flaps: 0,
    gear: true, stall: false, vspeed: 0, onGround: true, propAngle: 0,
  };
}
G.plane = freshPlane();

function say(text, sub = '', secs = 3.2) {
  G.message = { text, sub, until: G.t + secs };
  statusEl.textContent = sub ? `${text}. ${sub}` : text;
}

/** Reset everything for a mission and show its briefing. */
function startMission(idx, skipBrief = false) {
  const m = MISSIONS[idx];
  G.mission = idx;
  G.missionName = m.name;
  G.briefLines = m.brief;
  G.weather = m.weather;
  G.wind = { dir: m.windDir, spd: m.windSpd };
  G.score = 0; G.elapsed = 0; G.crates = []; G.cratesLeft = 6;
  G.ringIdx = 0; G.ringsDone = RINGS.map(() => false);
  G.delivered = STATIONS.map(() => false);
  G.objectivesDone = false; G.touchdown = null; G.landedOnce = false;
  G.plane = freshPlane();
  if (idx === 2) {
    // Airborne on final, south of the strip, already configured to land.
    Object.assign(G.plane, {
      x: 26, y: 150, z: -1500, heading: -0.02, pitch: -0.05,
      speed: 36, throttle: 0.34, flaps: 2, gear: true, onGround: false,
    });
  }
  G.cam.h = G.plane.heading; G.cam.p = G.plane.pitch * 0.55;
  updateObjective();
  G.screen = skipBrief ? 'fly' : 'brief';
}

function updateObjective() {
  const P = G.plane;
  if (G.objectivesDone) {
    G.objText = 'Return and land on the ice strip';
    G.objSub = 'Gentle touchdown, then stop. Gear G · flaps F';
    G.target = { x: RUNWAY.x, y: 6, z: RUNWAY.z, label: 'Ice strip' };
    return;
  }
  if (G.mission === 0) {
    const ring = RINGS[G.ringIdx];
    G.objText = `Thread ring ${G.ringIdx + 1} of ${RINGS.length}`;
    G.objSub = P.onGround && G.elapsed < 2 ? 'Throttle up (W), rotate at 55 kt' : 'Gold ring is next — centre hits pay more';
    G.target = ring ? { x: ring.x, y: ring.y, z: ring.z, label: `Ring ${G.ringIdx + 1}` } : null;
  } else if (G.mission === 1) {
    const left = G.delivered.filter((d) => !d).length;
    const next = STATIONS.findIndex((s, i) => !G.delivered[i]);
    G.objText = `Supply ${left} station${left === 1 ? '' : 's'} · ${G.cratesLeft} crates aboard`;
    G.objSub = 'SPACE drops a crate — lead the target, mind the wind';
    G.target = next >= 0
      ? { x: STATIONS[next].x, y: terrainHeight(STATIONS[next].x, STATIONS[next].z) + 8, z: STATIONS[next].z, label: STATIONS[next].name }
      : null;
  } else {
    G.objText = 'Land on the lit ice strip';
    G.objSub = 'Under 700 ft/min, wings level, then stop';
    G.target = { x: RUNWAY.x, y: 6, z: -RUNWAY.length / 2 + 160, label: 'Touchdown zone' };
  }
}

/** Screenshot poses: ?shot=cover|title|drop|whiteout freeze a composed scene. */
function poseShot(name) {
  G.shot = name;
  if (name === 'title') {
    G.screen = 'title';
    Object.assign(G.plane, { x: 0, y: 2.2, z: -300, heading: 0.12, throttle: 0.18, speed: 0, onGround: true });
    G.cam.h = 0.12; G.cam.p = 0.02;
  } else if (name === 'cover') {
    startMission(0, true);
    Object.assign(G.plane, {
      x: -313, y: 172, z: 1431, heading: -0.50, pitch: 0.04, roll: -0.22,
      speed: 47, throttle: 0.74, flaps: 0, gear: false, onGround: false,
    });
    G.ringIdx = 1; G.ringsDone = [true, false, false, false, false, false, false, false];
    G.score = 1240; G.elapsed = 74;
    G.cam.h = -0.50; G.cam.p = 0.025;
    updateObjective();
    say('Ring 2 ahead', 'Aurora KP 6 — dead centre pays double', 9999);
  } else if (name === 'drop') {
    startMission(1, true);
    Object.assign(G.plane, {
      x: -1204, y: 128, z: 1392, heading: -0.12, pitch: 0.02, roll: 0.14,
      speed: 42, throttle: 0.62, gear: false, onGround: false,
    });
    G.crates = [{ x: -1226, y: 74, z: 1588, vx: -4, vy: -7, vz: 30, landed: false }];
    G.cratesLeft = 5; G.score = 1480; G.elapsed = 141;
    G.cam.h = -0.12; G.cam.p = 0.01;
    updateObjective();
    say('Crate away!', 'Drifting for Kittiwake Hut', 9999);
  } else if (name === 'whiteout') {
    startMission(2, true);
    Object.assign(G.plane, {
      x: -95, y: 48, z: -700, heading: 0.04, pitch: -0.055, roll: 0.07,
      speed: 33, throttle: 0.30, flaps: 2, gear: true, onGround: false,
    });
    G.score = 0; G.elapsed = 64;
    G.cam.h = 0.04; G.cam.p = -0.03;
    updateObjective();
    say('Strip lights in sight', 'Gusts across the ice — wings level', 9999);
  }
}

/** One fixed step of flight + mission logic. dt in seconds. */
function step(dt) {
  const P = G.plane;
  G.elapsed += dt;
  const m = MISSIONS[G.mission];
  // Wind gusts: layered sines, violent in the squall, a whisper otherwise.
  const gust = Math.sin(G.t * 0.9) * 0.5 + Math.sin(G.t * 2.3 + 1.7) * 0.32 + Math.sin(G.t * 5.1) * 0.18;
  G.wind.spd = m.windSpd * (1 + gust * (0.25 + G.weather * 0.75));
  const windX = Math.sin(G.wind.dir) * G.wind.spd;
  const windZ = Math.cos(G.wind.dir) * G.wind.spd;

  // Throttle.
  if (input.held('w', 'Shift')) P.throttle = clamp(P.throttle + dt * 0.55, 0, 1);
  if (input.held('s', 'Control')) P.throttle = clamp(P.throttle - dt * 0.65, 0, 1);
  const power = P.fuel > 0 ? P.throttle : 0;
  P.fuel = clamp(P.fuel - power * dt * 0.5, 0, 100);

  // Pitch & roll toward the pilot's ask; mouse drag nudges both.
  const mouse = input.takeMouse();
  let pitchAsk = 0, rollAsk = 0;
  if (input.held('ArrowUp')) pitchAsk += 0.40;
  if (input.held('ArrowDown')) pitchAsk -= 0.44;
  if (input.held('ArrowLeft', 'a')) rollAsk -= 0.98;
  if (input.held('ArrowRight', 'd')) rollAsk += 0.98;
  if (mouse.active) {
    rollAsk = clamp(mouse.dx * 0.02, -1, 1);
    pitchAsk = clamp(-mouse.dy * 0.012, -0.44, 0.4);
  }
  const stallSpeed = 24.5 - P.flaps * 2.6;
  P.stall = !P.onGround && P.speed < stallSpeed;
  if (P.stall) pitchAsk = Math.min(pitchAsk, -0.16); // the nose drops on its own
  const pitchRate = P.onGround ? 1.6 : 2.1;
  P.pitch += clamp(pitchAsk - P.pitch, -pitchRate * dt, pitchRate * dt);
  P.roll += clamp(rollAsk - P.roll, -2.4 * dt, 2.4 * dt);
  // Turbulence shakes the airframe in the squall.
  if (!P.onGround && G.weather > 0.1) {
    P.roll += Math.sin(G.t * 3.7) * 0.16 * G.weather * dt * 3;
    P.pitch += Math.sin(G.t * 2.9 + 2) * 0.07 * G.weather * dt * 3;
  }
  P.pitch = clamp(P.pitch, -0.62, 0.55);
  P.roll = clamp(P.roll, -1.25, 1.25);

  // Energy: thrust vs drag vs gravity along the flight path.
  const drag = P.speed * 0.026 + P.speed * P.speed * 0.00052 + P.flaps * 0.35 + (P.gear ? 0.22 : 0);
  const accel = power * 7.6 - drag - Math.sin(P.pitch) * 8.4;
  P.speed = clamp(P.speed + accel * dt, 0, 88);

  // Turn from bank; heading only really moves with airspeed.
  if (!P.onGround) {
    P.heading += (Math.sin(P.roll) * 9.81 / Math.max(P.speed, 21)) * dt * 1.12;
  } else if (P.speed > 3) {
    P.heading += clamp(rollAsk, -1, 1) * 0.22 * dt; // ski steering
  }

  // Vertical speed: flight path minus stall sink.
  let vs = Math.sin(P.pitch) * P.speed;
  if (P.stall) vs -= (stallSpeed - P.speed) * 0.62;
  if (!P.onGround && P.speed < stallSpeed + 6) vs -= (stallSpeed + 6 - P.speed) * 0.12;
  P.vspeed = vs;

  // Integrate position; wind carries the aircraft sideways.
  const fx = Math.sin(P.heading) * Math.cos(P.pitch);
  const fz = Math.cos(P.heading) * Math.cos(P.pitch);
  P.x += (fx * P.speed + windX * (P.onGround ? 0 : 0.82)) * dt;
  P.z += (fz * P.speed + windZ * (P.onGround ? 0 : 0.82)) * dt;
  P.y += vs * dt;
  P.propAngle += dt * (4 + power * 46);

  // Soft world edge: a gentle turn back toward the valley.
  const distHome = Math.hypot(P.x, P.z);
  if (distHome > 5200 && !P.onGround) {
    const home = Math.atan2(-P.x, -P.z);
    P.heading = angleLerp(P.heading, home, dt * 0.25);
    if (Math.floor(G.t) % 6 === 0) say('Edge of the chart', 'Turning back toward the strip lights', 2.4);
  }

  // Ground contact.
  const gy = terrainHeight(P.x, P.z);
  const floorY = gy + 2.2;
  if (P.y <= floorY) {
    if (!P.onGround) touchdown(vs);
    P.y = floorY;
    P.onGround = true;
    P.pitch += (0 - P.pitch) * Math.min(1, dt * 6);
    P.roll += (0 - P.roll) * Math.min(1, dt * 6);
    // Rolling resistance + brakes; throttle can still drag her airborne.
    const brake = input.held('b') ? 7.5 : 0;
    P.speed = Math.max(0, P.speed - (1.1 + brake + P.speed * 0.012) * dt + (power > 0.55 ? (power - 0.55) * 6 * dt : 0));
    if (P.speed > stallSpeed + 3.5 && pitchAsk > 0.18) {
      P.onGround = false;
      P.y += 1.2;
      say('Airborne', '', 1.4);
    }
    // On the strip: refuel, repair, and finish missions once stopped.
    const onStrip = Math.abs(P.x) < 44 && Math.abs(P.z) < RUNWAY.length / 2;
    if (onStrip && P.speed < 2.5) {
      P.fuel = clamp(P.fuel + dt * 14, 0, 100);
      P.hull = clamp(P.hull + dt * 6, 0, 100);
      if (G.objectivesDone || G.mission === 2) finishMission();
      else if (G.landedOnce && G.elapsed > 20 && !G.message) {
        say('Back at the strip', 'Refuelled and patched — objective still open', 3);
      }
    }
  } else if (P.y > floorY + 2.5) {
    P.onGround = false;
  }

  updateCrates(dt, windX, windZ);
  checkObjectives();
  sound.flight(P.throttle, P.speed, true);
  sound.stallHorn(P.stall && G.screen === 'fly');
}

function touchdown(vs) {
  const P = G.plane;
  const fpm = Math.round(-vs * 196.85);
  G.landedOnce = true;
  const gentle = vs > -3.6 && Math.abs(P.roll) < 0.4;
  const hard = vs <= -3.6 && vs > -8.5;
  if (gentle) {
    G.touchdown = { fpm: Math.max(0, fpm), x: P.x, z: P.z, speed: P.speed };
    sound.thud(0.22);
    say('Touchdown', `${Math.max(0, fpm)} ft/min — the skis sing on the ice`, 2.6);
  } else if (hard) {
    const dmg = Math.round((-vs - 3.2) * 7 + Math.abs(P.roll) * 18);
    P.hull = clamp(P.hull - dmg, 0, 100);
    G.touchdown = { fpm, x: P.x, z: P.z, speed: P.speed };
    sound.thud(0.55);
    say('Hard arrival!', `Hull −${dmg}% · ${fpm} ft/min`, 3.2);
    if (P.hull <= 0) crash('The gear folds and she sleighs to a stop, bent but whole.');
  } else {
    crash(`She hits at ${fpm} ft/min and the snow takes her.`);
  }
}

function crash(sub) {
  G.screen = 'over';
  G.overTitle = 'DOWN IN THE SNOW';
  G.overSub = sub;
  sound.thud(0.85);
  sound.flight(0, 0, false);
  sound.stallHorn(false);
  statusEl.textContent = `Crashed. ${sub}`;
}

function dropCrate() {
  const P = G.plane;
  if (G.mission !== 1 || P.onGround || G.cratesLeft <= 0) {
    if (G.mission === 1 && G.cratesLeft <= 0) say('Cargo bay empty', 'No crates left aboard', 2.2);
    return;
  }
  G.cratesLeft--;
  G.crates.push({
    x: P.x, y: P.y - 3, z: P.z,
    vx: Math.sin(P.heading) * P.speed * 0.82,
    vy: P.vspeed - 1,
    vz: Math.cos(P.heading) * P.speed * 0.82,
    landed: false,
  });
  say('Crate away!', `${G.cratesLeft} left aboard`, 1.8);
  updateObjective();
}

function updateCrates(dt, windX, windZ) {
  for (const crate of G.crates) {
    if (crate.landed) continue;
    // Parachute: horizontal speed bleeds off, descent settles near 7 m/s.
    crate.vx += (windX * 0.9 - crate.vx) * dt * 0.55;
    crate.vz += (windZ * 0.9 - crate.vz) * dt * 0.55;
    crate.vy += (-7 - crate.vy) * dt * 1.6;
    crate.x += crate.vx * dt;
    crate.y += crate.vy * dt;
    crate.z += crate.vz * dt;
    const gy = terrainHeight(crate.x, crate.z);
    if (crate.y <= gy + 2) {
      crate.y = gy + 2;
      crate.landed = true;
      scoreCrate(crate);
    }
  }
}

function scoreCrate(crate) {
  let best = -1, bestDist = Infinity;
  STATIONS.forEach((st, i) => {
    const d = Math.hypot(crate.x - st.x, crate.z - st.z);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  const st = STATIONS[best];
  if (bestDist <= 300 && !G.delivered[best]) {
    const pts = Math.max(200, Math.round(1600 - bestDist * 4.4));
    G.delivered[best] = true;
    G.score += pts;
    sound.chime(true);
    say(`${st.name} supplied!`, `${Math.round(bestDist)} m from the hut · +${pts} pts`, 3.4);
  } else if (G.delivered[best] && bestDist <= 300) {
    G.score += 150;
    say('Bonus crate', `${st.name} was already supplied · +150 pts`, 2.6);
  } else {
    sound.chime(false);
    say('Crate in the drifts', `${Math.round(bestDist)} m from ${st.name} — too far to haul`, 3);
  }
  if (G.delivered.every(Boolean) && !G.objectivesDone) {
    G.objectivesDone = true;
    G.score += 800;
    say('All stations supplied!', 'Bring her home to the ice strip · +800 pts', 4);
  }
  updateObjective();
}

function checkObjectives() {
  const P = G.plane;
  if (G.mission === 0 && !G.objectivesDone) {
    const ring = RINGS[G.ringIdx];
    if (ring && !P.onGround) {
      const d = Math.hypot(P.x - ring.x, P.y - ring.y, P.z - ring.z);
      if (d < 44) {
        const centre = clamp(1 - d / 44, 0, 1);
        const pts = 700 + Math.round(centre * 600);
        G.score += pts;
        G.ringsDone[G.ringIdx] = true;
        G.ringIdx++;
        sound.chime(true);
        if (G.ringIdx >= RINGS.length) {
          G.objectivesDone = true;
          G.score += 800;
          say('Beacon chain complete!', 'Bring her home to the ice strip · +800 pts', 4);
        } else {
          say(`Ring ${G.ringIdx} of ${RINGS.length}`, centre > 0.72 ? `Dead centre · +${pts} pts` : `Through · +${pts} pts`, 2.4);
        }
        updateObjective();
      }
    }
  }
  if (G.mission === 1 && !G.objectivesDone && G.cratesLeft === 0
      && G.crates.every((c) => c.landed) && !G.delivered.every(Boolean)) {
    // Out of crates with stations still waiting: the run is over.
    G.objectivesDone = true;
    say('Cargo bay empty', 'Head home — the sled teams will do the rest', 4);
    updateObjective();
  }
  if (P.fuel <= 0 && !P.onGround && Math.floor(G.t * 2) % 8 === 0) {
    say('Tanks dry', 'Glide for the strip — or any flat lake ice', 2.4);
  }
}

function finishMission() {
  if (G.screen !== 'fly') return;
  const P = G.plane;
  let bonus = 0;
  const lines = [];
  if (G.mission === 2 && G.touchdown) {
    const soft = clamp(1 - G.touchdown.fpm / 700, 0, 1);
    const centre = clamp(1 - Math.abs(G.touchdown.x) / 40, 0, 1);
    bonus = Math.round(soft * 1500 + centre * 700);
    lines.push(`Touchdown ${G.touchdown.fpm} ft/min · ${Math.abs(Math.round(G.touchdown.x))} m off centreline`);
  } else if (G.touchdown) {
    bonus = Math.round(clamp(1 - G.touchdown.fpm / 700, 0, 1) * 600);
    lines.push(`Final touchdown ${G.touchdown.fpm} ft/min`);
  }
  const timeBonus = Math.max(0, Math.round((420 - G.elapsed) * 2));
  const hullBonus = Math.round(P.hull * 4);
  G.score += bonus + timeBonus + hullBonus;
  const mm = Math.floor(G.elapsed / 60), ss = Math.floor(G.elapsed % 60);
  lines.push(`Time ${mm}:${String(ss).padStart(2, '0')} · time bonus +${timeBonus}`);
  lines.push(`Hull ${Math.round(P.hull)}% · care bonus +${hullBonus}`);
  lines.push(`Mission score ${G.score.toLocaleString('en-US')}`);
  const thresholds = [[9500, 'S'], [7800, 'A'], [6000, 'B'], [4200, 'C'], [0, 'D']];
  const grade = (thresholds.find(([min]) => G.score >= min) || [0, 'D'])[1];
  const headlines = {
    S: 'The stations will talk about this flight all winter.',
    A: 'Clean flying under the lights, pilot.',
    B: 'A solid night’s work on the freight run.',
    C: 'She came home, and that counts for plenty out here.',
    D: 'Rough, but the aurora forgives. Fly it again?',
  };
  G.campaign += G.score;
  G.debrief = {
    grade, headline: headlines[grade], lines,
    nextMission: G.mission < 2 ? G.mission + 1 : null,
  };
  G.screen = 'debrief';
  sound.chime(true);
  sound.flight(0, 0, false);
  sound.stallHorn(false);
  statusEl.textContent = `Mission complete. Grade ${grade}. Score ${G.score}.`;
}

/** One-shot keys and clicks, routed by screen. */
function handleEvents() {
  for (const ev of input.takeEvents()) {
    if (ev === 'm') {
      G.muted = sound.toggleMute();
      say(G.muted ? 'Sound off' : 'Sound on', '', 1.2);
      continue;
    }
    if (G.screen === 'title') {
      if (ev === '1' || ev === '2' || ev === '3') startMission(Number(ev) - 1);
      if (ev === 'ArrowLeft' || ev === 'a') G.titleSel = (G.titleSel + 2) % 3;
      if (ev === 'ArrowRight' || ev === 'd') G.titleSel = (G.titleSel + 1) % 3;
      if (ev === 'Enter' || ev === 'space') startMission(G.titleSel);
    } else if (G.screen === 'brief') {
      if (ev === 'Enter' || ev === 'space') { G.screen = 'fly'; say('Rolling', G.mission === 2 ? 'Strip ahead — mind the gusts' : 'W for throttle, ↑ to climb at 55 kt', 2.6); }
      if (ev === 'Escape' || ev === 't') G.screen = 'title';
    } else if (G.screen === 'fly') {
      if (ev === 'p' || ev === 'Escape') { G.screen = 'pause'; sound.flight(0, 0, false); sound.stallHorn(false); }
      if (ev === 'r') startMission(G.mission, true);
      if (ev === 'space') dropCrate();
      if (ev === 'f') {
        G.plane.flaps = (G.plane.flaps + 1) % 3;
        say(`Flaps ${['up', 'takeoff', 'landing'][G.plane.flaps]}`, '', 1.2);
      }
      if (ev === 'g') {
        G.plane.gear = !G.plane.gear;
        say(G.plane.gear ? 'Skis down' : 'Skis up', '', 1.2);
      }
      if (ev === 't') { G.screen = 'title'; sound.flight(0, 0, false); }
    } else if (G.screen === 'pause') {
      if (ev === 'p' || ev === 'Escape' || ev === 'Enter') G.screen = 'fly';
      if (ev === 'r') startMission(G.mission, true);
      if (ev === 't') G.screen = 'title';
    } else if (G.screen === 'debrief') {
      if (ev === 'Enter' || ev === 'space') {
        if (G.debrief.nextMission !== null) startMission(G.debrief.nextMission);
        else G.screen = 'title';
      }
      if (ev === 'r') startMission(G.mission, true);
      if (ev === 't') G.screen = 'title';
    } else if (G.screen === 'over') {
      if (ev === 'r' || ev === 'Enter') startMission(G.mission, true);
      if (ev === 't') G.screen = 'title';
    }
  }
  for (const click of input.takeClicks()) {
    if (G.screen === 'title') {
      for (const rect of G.uiRects) {
        if (click.x >= rect.x && click.x <= rect.x + rect.w && click.y >= rect.y && click.y <= rect.y + rect.h) {
          startMission(Number(rect.action.slice(-1)));
        }
      }
    } else if (G.screen === 'brief') {
      G.screen = 'fly';
    }
  }
}

// Boot: honour ?shot= poses for screenshots, else the title screen.
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot) poseShot(shot);
else {
  G.screen = 'title';
  Object.assign(G.plane, { x: 0, y: 2.2, z: -300, heading: 0.12, throttle: 0.18 });
  G.cam.h = 0.12; G.cam.p = 0.02;
}
renderer.resize();
window.addEventListener('resize', () => renderer.resize());
statusEl.textContent = 'Aurora Freight. Press 1, 2 or 3 to choose a mission.';

// Fixed-step loop: flight integrates at 120 Hz substeps for stability,
// rendering every animation frame. Shot poses freeze the aircraft but
// let the aurora, prop and beacons live.
let last = performance.now();
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  G.t += dt;
  handleEvents();
  if (G.shot) {
    G.plane.propAngle += dt * (6 + G.plane.throttle * 44);
    if (G.screen === 'title') G.plane.propAngle += dt * 8;
  } else if (G.screen === 'fly') {
    acc += dt;
    const h = 1 / 120;
    let guard = 0;
    while (acc >= h && guard < 24) { step(h); acc -= h; guard++; }
    if (guard >= 24) acc = 0;
  } else if (G.screen === 'title' || G.screen === 'brief') {
    G.plane.propAngle += dt * 9; // idling on the strip
  }
  // Camera eases after the aircraft so banks feel weighty, not twitchy.
  const follow = 1 - Math.exp(-dt * 3.2);
  G.cam.h = angleLerp(G.cam.h, G.plane.heading, follow);
  G.cam.p += (G.plane.pitch * 0.55 - G.cam.p) * follow;
  renderer.draw(G);
}
requestAnimationFrame(frame);
