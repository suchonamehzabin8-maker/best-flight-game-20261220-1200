// Aurora Freight — all drawing. A hand-rolled perspective projector paints
// the arctic night on a 2D canvas: aurora ribbons and stars, a heightfield
// tundra with frozen lakes and pine stands, lit research stations, beacon
// rings, the ice strip, and the ski-plane herself in chase view, big in
// frame, windows lit. HUD gauges are drawn as backlit round instruments.

import { terrainHeight, groundKind, STATIONS, RINGS, RUNWAY, noise, rng } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

function mix(c1, c2, t) {
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
}
const FOG_CLEAR = [16, 34, 58];
const FOG_WHITE = [168, 182, 198];

export class Renderer {
  constructor(canvas, trees, stars) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.trees = trees;
    this.stars = stars;
    this.W = 1280; this.H = 720;
    this.snow = [];
    const rand = rng(4242);
    for (let i = 0; i < 340; i++) this.snow.push({ x: rand(), y: rand(), s: 0.4 + rand(), ph: rand() * TAU });
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Set up the chase camera from the plane + smoothed heading/pitch. */
  camera(G) {
    const P = G.plane, h = G.cam.h, p = G.cam.p;
    const back = G.screen === 'title' ? 55 : 44;
    const lift = G.screen === 'title' ? 10 : 15;
    this.camPos = {
      x: P.x - Math.sin(h) * Math.cos(p) * back,
      y: P.y + lift - Math.sin(p) * back * 0.55,
      z: P.z - Math.cos(h) * Math.cos(p) * back,
    };
    this.F = { x: Math.sin(h) * Math.cos(p), y: Math.sin(p), z: Math.cos(h) * Math.cos(p) };
    this.R = { x: Math.cos(h), y: 0, z: -Math.sin(h) };
    this.U = {
      x: this.F.y * this.R.z - this.F.z * this.R.y,
      y: this.F.z * this.R.x - this.F.x * this.R.z,
      z: this.F.x * this.R.y - this.F.y * this.R.x,
    };
    this.focal = this.H * 1.12;
    this.rollTilt = -P.roll * 0.82;
    this.cosT = Math.cos(this.rollTilt); this.sinT = Math.sin(this.rollTilt);
  }

  /** Project a world point. Returns {x,y,z(depth),s(px per metre)} or null. */
  proj(x, y, z) {
    const dx = x - this.camPos.x, dy = y - this.camPos.y, dz = z - this.camPos.z;
    const depth = dx * this.F.x + dy * this.F.y + dz * this.F.z;
    if (depth < 3) return null;
    const rx = dx * this.R.x + dy * this.R.y + dz * this.R.z;
    const uy = dx * this.U.x + dy * this.U.y + dz * this.U.z;
    let sx = (rx / depth) * this.focal;
    let sy = -(uy / depth) * this.focal;
    const ox = sx, oy = sy;
    sx = ox * this.cosT - oy * this.sinT;
    sy = ox * this.sinT + oy * this.cosT;
    return { x: this.W / 2 + sx, y: this.H * 0.52 + sy, z: depth, s: this.focal / depth };
  }

  fogColor(G) { return mix(FOG_CLEAR, FOG_WHITE, G.weather); }
  fogAmt(G, depth) {
    const clear = 1 - Math.exp(-depth / 5200);
    const white = 1 - Math.exp(-depth / 620);
    return lerp(clear, white, G.weather);
  }

  draw(G) {
    const ctx = this.ctx;
    this.camera(G);
    this.sky(G);
    this.mountains(G);
    this.terrain(G);
    this.objects(G);
    if (G.weather > 0.03) this.snowfall(G);
    this.plane(G);
    if (G.screen !== 'title') this.hud(G);
    if (G.screen === 'title') this.title(G);
    if (G.screen === 'brief') this.briefing(G);
    if (G.screen === 'pause') this.overlay(G, 'PAUSED', 'P or Esc to resume · R restart mission · M mute');
    if (G.screen === 'debrief') this.debrief(G);
    if (G.screen === 'over') this.gameOver(G);
    // Vignette: keeps the eye on the aircraft, sells the night.
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.42, this.W / 2, this.H / 2, this.H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,10,0)');
    vg.addColorStop(1, `rgba(0,0,12,${0.42 - G.weather * 0.2})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.W, this.H);
  }

  sky(G) {
    const ctx = this.ctx, { W, H } = this;
    const horizonY = H * 0.52 + Math.tan(-G.cam.p) * this.focal * 0.9;
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, H * 0.4));
    if (G.weather > 0.5) {
      g.addColorStop(0, '#5d6d80'); g.addColorStop(0.7, '#93a5b8'); g.addColorStop(1, '#b9c6d4');
    } else {
      g.addColorStop(0, '#02061a'); g.addColorStop(0.45, '#071633');
      g.addColorStop(0.8, '#0d2c4a'); g.addColorStop(1, '#17456b');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (G.weather > 0.85) return;
    const dim = 1 - G.weather * 1.15;
    // Stars: fixed on the dome, projected by azimuth/elevation.
    ctx.save();
    for (const st of this.stars) {
      const rel = st.az - G.cam.h;
      const x = W / 2 + Math.tan(rel) * this.focal * 0.9;
      if (x < -10 || x > W + 10 || Math.cos(rel) < 0.25) continue;
      const y = horizonY - Math.tan(st.el - G.cam.p) * this.focal * 0.9;
      if (y < -5 || y > horizonY) continue;
      const tw = 0.55 + 0.45 * Math.sin(G.t * 2.2 + st.tw);
      ctx.globalAlpha = clamp(dim, 0, 1) * tw * clamp(1 - st.el / 1.6, 0.25, 1);
      ctx.fillStyle = '#dfeaff';
      ctx.beginPath(); ctx.arc(x, y, st.r, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // Moon, high in the east, with a cold halo.
    const moonRel = 1.85 - G.cam.h;
    if (Math.cos(moonRel) > 0.1) {
      const mx = W / 2 + Math.tan(moonRel) * this.focal * 0.9;
      const my = horizonY - Math.tan(0.62 - G.cam.p) * this.focal * 0.9;
      const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 130);
      halo.addColorStop(0, `rgba(210,228,255,${0.5 * dim})`);
      halo.addColorStop(1, 'rgba(210,228,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(mx - 140, my - 140, 280, 280);
      ctx.fillStyle = '#eef4ff';
      ctx.beginPath(); ctx.arc(mx, my, 21, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(170,190,220,0.55)';
      for (const [ox, oy, r] of [[-6, -4, 4.5], [7, 6, 3.4], [3, -10, 2.6], [-11, 8, 2.8]]) {
        ctx.beginPath(); ctx.arc(mx + ox, my + oy, r, 0, TAU); ctx.fill();
      }
    }
    this.aurora(G, horizonY, dim);
  }

  /** Three breathing aurora curtains, brightest looking north-east. */
  aurora(G, horizonY, dim) {
    const ctx = this.ctx, { W } = this;
    const facing = clamp(0.4 + 0.6 * Math.cos(G.cam.h - 0.1), 0.15, 1);
    const strength = clamp(dim, 0, 1) * facing;
    if (strength < 0.03) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bands = [
      { base: 0.13, amp: 52, hue: [80, 255, 150], a: 0.5, sp: 0.11, ph: 0 },
      { base: 0.24, amp: 68, hue: [45, 235, 200], a: 0.30, sp: 0.07, ph: 2.1 },
      { base: 0.08, amp: 34, hue: [150, 110, 255], a: 0.13, sp: 0.05, ph: 4.4 },
    ];
    for (const band of bands) {
      const step = 22;
      for (let x = -step; x < W + step; x += step) {
        const u = x / W;
        const wave = Math.sin(u * 5.2 + G.t * band.sp * 6 + band.ph) * band.amp
          + Math.sin(u * 11.7 - G.t * band.sp * 3.4 + band.ph * 2) * band.amp * 0.38;
        const topY = horizonY * band.base + wave - 60;
        const len = 150 + 90 * Math.sin(u * 7.3 + band.ph + G.t * band.sp * 2);
        const ray = 0.86 + 0.14 * Math.sin(u * 48 + Math.sin(u * 17 + G.t * 0.3) * 3);
        const envelope = Math.pow(Math.sin(clamp(u, 0.02, 0.98) * Math.PI), 0.7);
        const alpha = band.a * strength * ray * envelope;
        const grad = ctx.createLinearGradient(0, topY, 0, topY + len);
        grad.addColorStop(0, `rgba(${band.hue[0]},${band.hue[1]},${band.hue[2]},0)`);
        grad.addColorStop(0.25, `rgba(${band.hue[0]},${band.hue[1]},${band.hue[2]},${alpha})`);
        grad.addColorStop(0.75, `rgba(${band.hue[0]},${band.hue[1]},${band.hue[2]},${alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${band.hue[0]},${band.hue[1]},${band.hue[2]},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x + step + 1, topY);
        ctx.lineTo(x + step + 1 + len * 0.22, topY + len);
        ctx.lineTo(x + len * 0.22, topY + len);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Distant mountain silhouette ring, snow catching aurora light. */
  mountains(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const pts = [];
    for (let i = 0; i <= 144; i++) {
      const az = (i / 144) * TAU;
      const x = P.x + Math.sin(az) * 9800, z = P.z + Math.cos(az) * 9800;
      const hgt = 170 + noise(x, z, 1100, 51) * 520 + noise(x, z, 380, 67) * 130;
      const pr = this.proj(x, hgt, z);
      const base = this.proj(x, -60, z);
      pts.push(pr && base ? { x: pr.x, y: pr.y, by: base.y } : null);
    }
    ctx.beginPath();
    let started = false;
    for (const pt of pts) {
      if (!pt) { started = false; continue; }
      if (!started) { ctx.moveTo(pt.x, pt.by); started = true; }
      ctx.lineTo(pt.x, pt.y);
    }
    for (let i = pts.length - 1; i >= 0; i--) if (pts[i]) ctx.lineTo(pts[i].x, pts[i].by);
    ctx.closePath();
    ctx.fillStyle = mix([54, 82, 118], FOG_WHITE, G.weather * 0.85);
    ctx.fill();
  }

  terrain(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const cell = 110, R = 26;
    const cx = Math.round(P.x / cell) * cell, cz = Math.round(P.z / cell) * cell;
    // Height grid sampled once per snapped centre and cached between
    // frames — the tundra does not move, only the aircraft does.
    if (!this.gridCache || this.gridCache.cx !== cx || this.gridCache.cz !== cz) {
      const grid = [];
      for (let j = -R; j <= R; j++) {
        const row = [];
        for (let i = -R; i <= R; i++) row.push(terrainHeight(cx + i * cell, cz + j * cell));
        grid.push(row);
      }
      this.gridCache = { cx, cz, grid };
    }
    const grid = this.gridCache.grid;
    const quads = [];
    for (let j = 0; j < R * 2; j++) {
      for (let i = 0; i < R * 2; i++) {
        const x0 = cx + (i - R) * cell, z0 = cz + (j - R) * cell;
        const mx = x0 + cell / 2, mz = z0 + cell / 2;
        const dx = mx - this.camPos.x, dz = mz - this.camPos.z;
        const depth = dx * this.F.x + dz * this.F.z;
        if (depth < -cell) continue;
        quads.push({ i, j, x0, z0, depth, dist: Math.hypot(dx, dz) });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    const fog = G.weather > 0.5 ? FOG_WHITE : FOG_CLEAR;
    for (const q of quads) {
      const { i, j, x0, z0 } = q;
      const corners = [
        this.proj(x0, grid[j][i], z0), this.proj(x0 + cell, grid[j][i + 1], z0),
        this.proj(x0 + cell, grid[j + 1][i + 1], z0 + cell), this.proj(x0, grid[j + 1][i], z0 + cell),
      ];
      if (corners.some((c) => !c)) continue;
      const hMid = (grid[j][i] + grid[j + 1][i + 1]) / 2;
      const kind = groundKind(x0 + cell / 2, z0 + cell / 2, hMid);
      const slope = clamp(((grid[j][i + 1] + grid[j + 1][i + 1]) - (grid[j][i] + grid[j + 1][i])) / cell, -1, 1);
      const sparkle = noise(x0, z0, 57, 91) * 0.07;
      let base;
      if (kind === 'ice') base = [122, 168, 205];
      else if (kind === 'strip') base = [86, 108, 138];
      else if (kind === 'forest') base = [36, 72, 68];
      else if (kind === 'rock') base = [74, 88, 112];
      else base = [163, 190, 219];
      const shade = clamp(0.86 + slope * 0.22 + sparkle + clamp(hMid / 900, 0, 0.18), 0.62, 1.1);
      // Aurora wash: snowfields drink a little green light.
      const aur = kind === 'snow' || kind === 'ice' ? 0.10 * (1 - G.weather) : 0;
      const col = [
        clamp(base[0] * shade, 0, 255), clamp(base[1] * shade * (1 + aur), 0, 255),
        clamp(base[2] * shade, 0, 255),
      ];
      const f = this.fogAmt(G, q.dist);
      const fill = mix(col, fog, f * 0.92);
      ctx.fillStyle = fill;
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let k = 1; k < 4; k++) ctx.lineTo(corners[k].x, corners[k].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Far apron so the mesh edge melts into the horizon.
    ctx.fillStyle = this.fogColor(G);
    ctx.globalAlpha = 0.35;
    ctx.fillRect(0, this.H * 0.52, this.W, this.H * 0.1);
    ctx.globalAlpha = 1;
  }

  /** Everything standing on the tundra, painter-sorted by depth. */
  objects(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const drawables = [];
    const push = (x, z, fn) => {
      const d = Math.hypot(x - this.camPos.x, z - this.camPos.z);
      drawables.push({ d, fn });
    };
    push(RUNWAY.x, RUNWAY.z, () => this.runway(G));
    STATIONS.forEach((st, i) => push(st.x, st.z, () => this.station(G, st, i)));
    RINGS.forEach((ring, i) => push(ring.x, ring.z, () => this.ring(G, ring, i)));
    for (const crate of G.crates) push(crate.x, crate.z, () => this.crate(G, crate));
    // Pines within sight, nearest few hundred only.
    const nearTrees = [];
    for (const tr of this.trees) {
      const d = Math.hypot(tr.x - P.x, tr.z - P.z);
      if (d < 1950) nearTrees.push({ tr, d });
    }
    nearTrees.sort((a, b) => a.d - b.d);
    for (const { tr, d } of nearTrees.slice(0, 880)) {
      drawables.push({ d, fn: () => this.tree(G, tr) });
    }
    drawables.sort((a, b) => b.d - a.d);
    for (const d of drawables) d.fn();
    void ctx;
  }

  glowDot(x, y, r, color, alpha = 1) {
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff8e8';
    ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * 0.55), 0, TAU); ctx.fill();
  }

  runway(G) {
    const ctx = this.ctx;
    const L = RUNWAY.length / 2, Wd = RUNWAY.width / 2;
    const quad = (pts, fill) => {
      const ps = pts.map(([x, y, z]) => this.proj(x, y, z));
      if (ps.some((p) => !p)) return;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(ps[0].x, ps[0].y);
      for (let i = 1; i < ps.length; i++) ctx.lineTo(ps[i].x, ps[i].y);
      ctx.closePath(); ctx.fill();
    };
    // Groomed ice strip, darker than the snow, with polished centre.
    quad([[-Wd, 0.4, -L], [Wd, 0.4, -L], [Wd, 0.4, L], [-Wd, 0.4, L]], 'rgba(38,58,86,0.95)');
    quad([[-Wd * 0.55, 0.5, -L], [Wd * 0.55, 0.5, -L], [Wd * 0.55, 0.5, L], [-Wd * 0.55, 0.5, L]], 'rgba(84,116,152,0.85)');
    // Threshold bars + centreline dashes.
    for (const end of [-L + 26, L - 26]) {
      for (let i = -3; i <= 3; i++) {
        quad([[i * 8 - 2.4, 0.6, end - 14], [i * 8 + 2.4, 0.6, end - 14],
          [i * 8 + 2.4, 0.6, end + 14], [i * 8 - 2.4, 0.6, end + 14]], 'rgba(235,244,255,0.9)');
      }
    }
    for (let z = -L + 80; z < L - 60; z += 90) {
      quad([[-1.6, 0.6, z], [1.6, 0.6, z], [1.6, 0.6, z + 42], [-1.6, 0.6, z + 42]], 'rgba(235,244,255,0.75)');
    }
    // Edge lights: amber jewels the whole length, green threshold, red far end.
    for (let z = -L; z <= L; z += 75) {
      for (const side of [-1, 1]) {
        const p = this.proj(side * (Wd + 5), 1.6, z);
        if (p && p.z < 4200) this.glowDot(p.x, p.y, clamp(150 / p.z, 1, 4.2), 'rgba(255,176,64,0.95)');
      }
    }
    for (let i = -3; i <= 3; i++) {
      const near = this.proj(i * 9, 1.6, -L - 6);
      if (near) this.glowDot(near.x, near.y, clamp(110 / near.z, 0.9, 3.6), 'rgba(64,255,150,0.9)');
      const far = this.proj(i * 9, 1.6, L + 6);
      if (far) this.glowDot(far.x, far.y, clamp(110 / far.z, 0.9, 3.6), 'rgba(255,70,60,0.9)');
    }
    // Approach light string reaching out over the snow to the south.
    for (let i = 1; i <= 7; i++) {
      const p = this.proj(0, 2 + i * 0.8, -L - i * 85);
      if (p) this.glowDot(p.x, p.y, clamp(120 / p.z, 0.9, 3.8), 'rgba(255,240,200,0.95)');
    }
    // Hangar + fuel drums + windsock beside the strip.
    this.hangar(G);
  }

  hangar(G) {
    const ctx = this.ctx;
    const bx = 150, bz = -180, gy = terrainHeight(bx, bz);
    const corners = [[-34, 0, -22], [34, 0, -22], [34, 0, 22], [-34, 0, 22]]
      .map(([dx, , dz]) => this.proj(bx + dx, gy, bz + dz));
    const roofL = this.proj(bx - 34, gy + 17, bz), roofR = this.proj(bx + 34, gy + 17, bz);
    const ridgeF = this.proj(bx, gy + 25, bz - 22), ridgeB = this.proj(bx, gy + 25, bz + 22);
    if (corners.some((c) => !c) || !roofL || !roofR || !ridgeF || !ridgeB) return;
    const face = (pts, fill) => {
      ctx.fillStyle = fill; ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath(); ctx.fill();
    };
    face([corners[0], corners[1], ridgeF], '#3d4c63');
    face([corners[1], corners[2], roofR, ridgeB, ridgeF], '#54687f');
    face([corners[0], ridgeF, ridgeB, roofL], '#46586e');
    // Warm hangar door glow + a row of drums.
    const door = this.proj(bx, gy + 7, bz - 22.5);
    if (door) this.glowDot(door.x, door.y, clamp(260 / door.z, 2, 9), 'rgba(255,190,90,0.8)');
    for (let i = 0; i < 5; i++) {
      const d = this.proj(bx - 48 + i * 5, gy + 1.4, bz + 30);
      if (d) { ctx.fillStyle = i % 2 ? '#a33b2e' : '#c8cfd8'; ctx.fillRect(d.x - d.s * 1.1, d.y - d.s * 2.8, d.s * 2.2, d.s * 2.8); }
    }
    // Windsock, streaming with the wind.
    const poleBase = this.proj(96, terrainHeight(96, 140), 140);
    const poleTop = this.proj(96, terrainHeight(96, 140) + 13, 140);
    if (poleBase && poleTop) {
      ctx.strokeStyle = '#cfd8e4'; ctx.lineWidth = Math.max(1, poleTop.s * 0.35);
      ctx.beginPath(); ctx.moveTo(poleBase.x, poleBase.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
      const wx = Math.sin(G.wind.dir) * 9, wz = Math.cos(G.wind.dir) * 9;
      const tip = this.proj(96 + wx, terrainHeight(96, 140) + 12.2, 140 + wz);
      if (tip) {
        ctx.strokeStyle = '#ff7a3c'; ctx.lineWidth = Math.max(1.5, poleTop.s * 1.1);
        ctx.beginPath(); ctx.moveTo(poleTop.x, poleTop.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
      }
    }
  }

  station(G, st, idx) {
    const ctx = this.ctx;
    const gy = terrainHeight(st.x, st.z);
    const cos = Math.cos(st.rot), sin = Math.sin(st.rot);
    const local = (dx, dy, dz) => this.proj(st.x + dx * cos - dz * sin, gy + dy, st.z + dx * sin + dz * cos);
    const c = [local(-16, 0, -10), local(16, 0, -10), local(16, 0, 10), local(-16, 0, 10)];
    const t = [local(-16, 9, -10), local(16, 9, -10), local(16, 9, 10), local(-16, 9, 10)];
    const ridgeA = local(0, 14.5, -11), ridgeB = local(0, 14.5, 11);
    if ([...c, ...t, ridgeA, ridgeB].some((p) => !p)) return;
    const dist = c[0].z;
    if (dist > 5200) return;
    // Warm light pool on the snow.
    const pool = local(0, 0.4, 0);
    if (pool) {
      const g = ctx.createRadialGradient(pool.x, pool.y, 0, pool.x, pool.y, pool.s * 46);
      g.addColorStop(0, 'rgba(255,196,110,0.34)');
      g.addColorStop(1, 'rgba(255,196,110,0)');
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(pool.x, pool.y, pool.s * 46, pool.s * 15, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const face = (pts, fill) => {
      ctx.fillStyle = fill; ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath(); ctx.fill();
    };
    face([c[0], c[1], t[1], t[0]], '#5a4632');
    face([c[1], c[2], t[2], t[1]], '#6b543c');
    face([c[2], c[3], t[3], t[2]], '#4c3b2a');
    face([c[3], c[0], t[0], t[3]], '#63503a');
    face([t[0], t[1], ridgeA], '#8fa5bd');
    face([t[1], t[2], ridgeB, ridgeA], '#a9bfd6');
    face([t[2], t[3], ridgeB], '#7e95b0');
    face([t[3], t[0], ridgeA, ridgeB], '#93a9c2');
    // Lit windows on every wall — someone is awake in there.
    for (const dz of [-10.3, 10.3]) {
      for (const dx of [-10, -3.5, 3.5, 10]) {
        const w = local(dx, 4.6, dz);
        if (w) this.glowDot(w.x, w.y, clamp(150 / w.z, 1, 4.5), 'rgba(255,205,120,0.95)');
      }
    }
    for (const dx of [-16.3, 16.3]) {
      for (const dz of [-5, 5]) {
        const w = local(dx, 4.6, dz);
        if (w) this.glowDot(w.x, w.y, clamp(150 / w.z, 1, 4.5), 'rgba(255,205,120,0.95)');
      }
    }
    // Radio mast with a blinking red beacon; green flare once supplied.
    const mastBase = local(24, 0, 14), mastTop = local(24, 34, 14);
    if (mastBase && mastTop) {
      ctx.strokeStyle = 'rgba(200,214,232,0.8)';
      ctx.lineWidth = Math.max(1, mastTop.s * 0.3);
      ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
      const blink = (G.t * 0.9 + idx * 0.37) % 1 < 0.14;
      if (blink) this.glowDot(mastTop.x, mastTop.y, clamp(200 / mastTop.z, 1.2, 5), 'rgba(255,60,50,0.95)');
    }
    if (G.delivered[idx]) {
      const flare = local(0, 2, 0);
      if (flare) this.glowDot(flare.x, flare.y, clamp(420 / flare.z, 3, 12), 'rgba(80,255,160,0.9)');
    }
    // Name label when it matters.
    const isTarget = G.target && Math.abs(G.target.x - st.x) < 1 && Math.abs(G.target.z - st.z) < 1;
    if ((dist < 1900 || isTarget) && G.screen !== 'title') {
      const lp = local(0, 22, 0);
      if (lp && lp.x > 80 && lp.x < this.W - 80) {
        ctx.font = `600 ${clamp(15, 11, 17)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(4,10,22,0.55)';
        const wdt = ctx.measureText(st.name).width + 16;
        ctx.fillRect(lp.x - wdt / 2, lp.y - 13, wdt, 20);
        ctx.fillStyle = G.delivered[idx] ? '#8ff5bb' : '#ffe2ae';
        ctx.fillText(st.name, lp.x, lp.y + 2);
      }
    }
  }

  ring(G, ring, idx) {
    const ctx = this.ctx;
    if (G.mission !== 0 && G.screen !== 'title') return;
    const done = G.ringsDone[idx];
    const next = idx === G.ringIdx && !done;
    const prev = idx === 0 ? { x: 0, z: -450 } : RINGS[idx - 1];
    let nx = ring.x - prev.x, nz = ring.z - prev.z;
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const rx = nz, rz = -nx; // ring's horizontal axis
    const R = 36;
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const px = ring.x + Math.cos(a) * R * rx;
      const pz = ring.z + Math.cos(a) * R * rz;
      const py = ring.y + Math.sin(a) * R;
      pts.push(this.proj(px, py, pz));
    }
    if (pts.some((p) => !p)) return;
    const depth = pts[0].z;
    if (depth > 6000) return;
    const pulse = next ? 0.75 + 0.25 * Math.sin(G.t * 4) : 1;
    const color = done ? 'rgba(90,255,170,' : next ? 'rgba(255,196,64,' : 'rgba(90,220,235,';
    const alpha = (done ? 0.35 : next ? 0.95 : 0.5) * pulse * clamp(1 - this.fogAmt(G, depth), 0.15, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, a] of [[9, 0.16], [4.5, 0.4], [2.2, 1]]) {
      ctx.strokeStyle = `${color}${alpha * a})`;
      ctx.lineWidth = clamp(width * pts[0].s * 2.2, 1, width * 2.4);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    // Beacon pips around the rim + a light pillar for the next ring.
    for (let i = 0; i < 8; i++) {
      const p = pts[i * 5];
      this.glowDot(p.x, p.y, clamp(120 / depth, 1, 4), `${color}0.9)`, alpha);
    }
    if (next) {
      const top = this.proj(ring.x, ring.y + 150, ring.z);
      const bot = this.proj(ring.x, terrainHeight(ring.x, ring.z), ring.z);
      if (top && bot) {
        const g = ctx.createLinearGradient(0, top.y, 0, bot.y);
        g.addColorStop(0, 'rgba(255,196,64,0)');
        g.addColorStop(0.5, `rgba(255,196,64,${0.20 * pulse})`);
        g.addColorStop(1, 'rgba(255,196,64,0)');
        ctx.fillStyle = g;
        const wdt = clamp(2600 / depth, 3, 26);
        ctx.fillRect(top.x - wdt / 2, top.y, wdt, bot.y - top.y);
      }
    }
    ctx.restore();
  }

  tree(G, tr) {
    const ctx = this.ctx;
    const base = this.proj(tr.x, tr.h, tr.z);
    if (!base || base.z > 2200) return;
    const hgt = 19 * tr.s * base.s;
    if (hgt < 2.5) return;
    const wdt = hgt * 0.34;
    const fog = this.fogAmt(G, base.z);
    ctx.fillStyle = mix([16, 44, 40], G.weather > 0.5 ? FOG_WHITE : FOG_CLEAR, fog * 0.9);
    for (let tier = 0; tier < 3; tier++) {
      const ty = base.y - hgt * (0.32 + tier * 0.26);
      const tw = wdt * (1 - tier * 0.27);
      ctx.beginPath();
      ctx.moveTo(base.x - tw, ty);
      ctx.lineTo(base.x + tr.lean * hgt, ty - hgt * 0.42);
      ctx.lineTo(base.x + tw, ty);
      ctx.closePath(); ctx.fill();
    }
    // Snow-dusted crown catching the light.
    ctx.fillStyle = `rgba(210,228,248,${0.5 * (1 - fog)})`;
    ctx.beginPath();
    ctx.moveTo(base.x - wdt * 0.3, base.y - hgt * 0.86);
    ctx.lineTo(base.x + tr.lean * hgt, base.y - hgt * 1.12);
    ctx.lineTo(base.x + wdt * 0.3, base.y - hgt * 0.86);
    ctx.closePath(); ctx.fill();
  }

  crate(G, crate) {
    const ctx = this.ctx;
    const p = this.proj(crate.x, crate.y, crate.z);
    if (!p) return;
    const s = p.s;
    if (!crate.landed) {
      // Parachute canopy + shroud lines.
      const cy = p.y - 9 * s;
      ctx.fillStyle = '#e4572e';
      ctx.beginPath();
      ctx.ellipse(p.x, cy, 8.5 * s, 3.6 * s, 0, Math.PI, TAU);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f4f1e6';
      ctx.beginPath();
      ctx.ellipse(p.x, cy, 3.2 * s, 3.6 * s, 0, Math.PI, TAU);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(240,244,250,0.85)';
      ctx.lineWidth = Math.max(1, s * 0.22);
      for (const ox of [-8, -3, 3, 8]) {
        ctx.beginPath(); ctx.moveTo(p.x + ox * s, cy); ctx.lineTo(p.x, p.y - 2.4 * s); ctx.stroke();
      }
    }
    ctx.fillStyle = '#8a6b42';
    ctx.fillRect(p.x - 2.6 * s, p.y - 2.6 * s, 5.2 * s, 5.2 * s);
    ctx.strokeStyle = '#5d4626'; ctx.lineWidth = Math.max(1, s * 0.3);
    ctx.strokeRect(p.x - 2.6 * s, p.y - 2.6 * s, 5.2 * s, 5.2 * s);
    ctx.beginPath();
    ctx.moveTo(p.x - 2.6 * s, p.y); ctx.lineTo(p.x + 2.6 * s, p.y);
    ctx.stroke();
    if (crate.landed) this.glowDot(p.x, p.y - 4 * s, clamp(160 / p.z, 1.2, 5), 'rgba(120,255,190,0.9)');
    void G;
  }

  snowfall(G) {
    const ctx = this.ctx;
    const { W, H } = this;
    const slant = Math.sin(G.wind.dir - G.cam.h) * 260 * G.weather;
    ctx.save();
    ctx.strokeStyle = `rgba(240,246,255,${G.weather * 0.8})`;
    ctx.lineCap = 'round';
    for (const flake of this.snow.slice(0, Math.floor(this.snow.length * clamp(G.weather * 1.6, 0, 1)))) {
      const fall = (flake.y + G.t * 0.16 * flake.s) % 1;
      const x = ((flake.x + G.t * 0.02 * flake.s + Math.sin(G.t + flake.ph) * 0.004) % 1) * W;
      const y = fall * H;
      const len = (6 + flake.s * 16) * (0.4 + G.weather);
      ctx.lineWidth = 0.8 + flake.s * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant * 0.045 * flake.s, y - len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The aircraft herself, chase view, large in frame and lit from within. */
  plane(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const { W, H } = this;
    const buffet = P.stall ? Math.sin(G.t * 47) * 3.2 : 0;
    const cx = W / 2 + buffet;
    const cy = (G.screen === 'title' ? H * 0.50 : H * 0.60) - P.pitch * H * 0.10
      + (P.onGround && G.screen !== 'title' ? H * 0.035 : 0);
    const S = Math.min(W, H) / 720;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(P.roll * 0.92);
    ctx.scale(S, S);

    // Ground shadow blob when low.
    const agl = P.y - terrainHeight(P.x, P.z);
    if (agl < 90 && G.screen !== 'title') {
      ctx.save();
      ctx.rotate(-P.roll * 0.92);
      ctx.fillStyle = `rgba(6,14,28,${clamp(0.4 - agl / 260, 0, 0.4)})`;
      ctx.beginPath();
      ctx.ellipse(0, 168 - agl * 0.5, 260, 30, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Tailplane at the rear (bottom of frame), red with cream tips.
    const tailGrad = ctx.createLinearGradient(-128, 0, 128, 0);
    tailGrad.addColorStop(0, '#f0e4ca'); tailGrad.addColorStop(0.18, '#c8452f');
    tailGrad.addColorStop(0.5, '#a83a28'); tailGrad.addColorStop(0.82, '#c8452f');
    tailGrad.addColorStop(1, '#f0e4ca');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-128, 96); ctx.lineTo(-24, 84); ctx.lineTo(24, 84); ctx.lineTo(128, 96);
    ctx.lineTo(118, 114); ctx.lineTo(-118, 114); ctx.closePath(); ctx.fill();

    // Main wing: high wing forward, tapered, tips swept up a touch.
    const wingY = -54;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(side * 24, 0, side * 306, 0);
      grad.addColorStop(0, '#efe3cb'); grad.addColorStop(0.8, '#dccdaa'); grad.addColorStop(1, '#c8452f');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * 22, wingY - 15);
      ctx.lineTo(side * 298, wingY - 40);
      ctx.quadraticCurveTo(side * 314, wingY - 38, side * 308, wingY - 22);
      ctx.lineTo(side * 292, wingY - 6);
      ctx.lineTo(side * 26, wingY + 17);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,70,50,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side * 126, wingY + 6); ctx.lineTo(side * 290, wingY - 12); ctx.stroke();
      if (P.flaps > 0) {
        ctx.fillStyle = '#b8a888';
        ctx.beginPath();
        ctx.moveTo(side * 40, wingY + 15);
        ctx.lineTo(side * 122, wingY + 8);
        ctx.lineTo(side * 122, wingY + 8 + P.flaps * 10);
        ctx.lineTo(side * 40, wingY + 15 + P.flaps * 10);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(110,90,68,0.85)'; ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(side * 152, wingY + 2); ctx.lineTo(side * 30, 44); ctx.stroke();
    }

    // Fuselage: long tapered tube, nose far and small, tail near.
    const body = ctx.createLinearGradient(-42, 0, 42, 0);
    body.addColorStop(0, '#a08e72'); body.addColorStop(0.3, '#f2e7d0');
    body.addColorStop(0.55, '#fdf6e4'); body.addColorStop(1, '#94835f');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -152);
    ctx.bezierCurveTo(24, -146, 36, -112, 40, -58);
    ctx.bezierCurveTo(44, 4, 40, 66, 27, 108);
    ctx.quadraticCurveTo(0, 126, -27, 108);
    ctx.bezierCurveTo(-40, 66, -44, 4, -40, -58);
    ctx.bezierCurveTo(-36, -112, -24, -146, 0, -152);
    ctx.closePath(); ctx.fill();
    // Red cheatlines along the flanks.
    ctx.strokeStyle = '#c8452f'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-41, -22); ctx.quadraticCurveTo(-43, 40, -28, 96); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(41, -22); ctx.quadraticCurveTo(43, 40, 28, 96); ctx.stroke();
    // Cargo doors on the rear fuselage.
    ctx.strokeStyle = 'rgba(90,72,52,0.6)'; ctx.lineWidth = 2.5;
    ctx.strokeRect(-25, 56, 50, 46);
    ctx.beginPath(); ctx.moveTo(0, 56); ctx.lineTo(0, 102); ctx.stroke();

    // Vertical fin rising toward the viewer from the rear fuselage.
    const finGrad = ctx.createLinearGradient(0, 6, 0, 118);
    finGrad.addColorStop(0, '#d64f35'); finGrad.addColorStop(1, '#93301f');
    ctx.fillStyle = finGrad;
    ctx.beginPath();
    ctx.moveTo(-6, 116); ctx.lineTo(-5, 26);
    ctx.quadraticCurveTo(-4, 8, 10, 12);
    ctx.lineTo(24, 112); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f6ecd8';
    ctx.beginPath();
    ctx.moveTo(-5, 44); ctx.lineTo(17, 40); ctx.lineTo(20, 62); ctx.lineTo(-5, 66);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7c2a1c';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AF·20', 7, 58);

    // Cabin windows: a warm lit row each side.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const wy = -30 + i * 25;
        const wx = side * (38 - i * 2);
        const wg = ctx.createRadialGradient(wx, wy, 0, wx, wy, 14);
        wg.addColorStop(0, 'rgba(255,214,140,0.9)');
        wg.addColorStop(1, 'rgba(255,180,80,0)');
        ctx.fillStyle = wg;
        ctx.fillRect(wx - 14, wy - 14, 28, 28);
        ctx.fillStyle = '#ffd98f';
        ctx.beginPath(); ctx.roundRect(wx - 4, wy - 5.5, 8, 11, 3); ctx.fill();
      }
    }
    // Cockpit glass, glowing amber, pilot + cargo dog silhouettes.
    const cock = ctx.createLinearGradient(0, -128, 0, -86);
    cock.addColorStop(0, '#f7c877'); cock.addColorStop(1, '#c07f36');
    ctx.fillStyle = cock;
    ctx.beginPath();
    ctx.moveTo(-24, -88);
    ctx.quadraticCurveTo(-23, -122, 0, -126);
    ctx.quadraticCurveTo(23, -122, 24, -88);
    ctx.quadraticCurveTo(0, -79, -24, -88);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,50,30,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -125); ctx.lineTo(0, -84); ctx.stroke();
    ctx.fillStyle = 'rgba(60,38,24,0.88)';
    ctx.beginPath(); ctx.arc(-8, -98, 5.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(10, -96, 4.6, 0, TAU); ctx.fill();
    ctx.beginPath(); // dog ears
    ctx.moveTo(5, -101); ctx.lineTo(4, -108); ctx.lineTo(9, -103);
    ctx.moveTo(15, -101); ctx.lineTo(16, -108); ctx.lineTo(11, -103);
    ctx.fill();

    // Engine cowling + prop: a flat blurred disc at the nose, blades
    // foreshortened by the chase angle.
    ctx.fillStyle = '#b23a28';
    ctx.beginPath(); ctx.ellipse(0, -146, 23, 14, 0, 0, TAU); ctx.fill();
    ctx.save();
    ctx.translate(0, -150);
    ctx.scale(1, 0.58);
    const disc = ctx.createRadialGradient(0, 0, 6, 0, 0, 82);
    disc.addColorStop(0, 'rgba(220,228,240,0.04)');
    disc.addColorStop(0.8, 'rgba(220,228,240,0.09)');
    disc.addColorStop(0.97, 'rgba(240,246,255,0.30)');
    disc.addColorStop(1, 'rgba(240,246,255,0)');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(0, 0, 82, 0, TAU); ctx.fill();
    ctx.rotate(P.propAngle);
    ctx.fillStyle = 'rgba(40,36,34,0.72)';
    for (const a of [0, Math.PI]) {
      ctx.save(); ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-4.5, -7); ctx.lineTo(4.5, -7); ctx.lineTo(3, -76); ctx.lineTo(-3, -76);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(246,236,216,0.85)';
      ctx.fillRect(-3, -76, 6, 11);
      ctx.fillStyle = 'rgba(40,36,34,0.72)';
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#e8e2d2';
    ctx.beginPath(); ctx.arc(0, -150, 7, 0, TAU); ctx.fill();

    // Skis: down on sprung legs, tucked flat when raised.
    if (P.gear) {
      for (const side of [-1, 1]) {
        ctx.strokeStyle = '#54463a'; ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(side * 26, 62); ctx.lineTo(side * 54, 128); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(side * 18, 20); ctx.lineTo(side * 54, 128); ctx.stroke();
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(side * 54 - 36, 140);
        ctx.lineTo(side * 54 + 42, 140);
        ctx.quadraticCurveTo(side * 54 + 58, 138, side * 54 + 60, 124);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 6;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 30 - 30, 96); ctx.lineTo(side * 30 + 34, 96); ctx.stroke();
      }
    }
    // Snow spray when rolling fast on the ground.
    if (P.onGround && P.speed > 14) {
      ctx.fillStyle = 'rgba(235,244,255,0.55)';
      for (let i = 0; i < 26; i++) {
        const ph = (G.t * 3 + i * 0.37) % 1;
        const side = i % 2 ? 1 : -1;
        ctx.beginPath();
        ctx.arc(side * (54 + ph * 96), 138 + ph * 26, 3 + ph * 9, 0, TAU);
        ctx.fill();
      }
    }
    // Nav lights: red port, green starboard, white strobe, red beacon.
    const strobe = (G.t * 1.4) % 1 < 0.05;
    this.glowDot(-306, wingY - 30, 5, 'rgba(255,50,40,0.95)');
    this.glowDot(306, wingY - 30, 5, 'rgba(60,255,140,0.95)');
    if (strobe) this.glowDot(0, 116, 6, 'rgba(255,255,255,0.98)');
    if ((G.t * 0.8) % 1 < 0.12) this.glowDot(2, 14, 4.5, 'rgba(255,60,50,0.95)');
    // Landing light cone when low with gear down.
    if (P.gear && agl < 160 && !P.onGround) {
      const cone = ctx.createLinearGradient(0, -120, 0, 260);
      cone.addColorStop(0, 'rgba(255,240,200,0.18)');
      cone.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(-14, -124); ctx.lineTo(14, -124); ctx.lineTo(130, 260); ctx.lineTo(-130, 260);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // ---- HUD ---------------------------------------------------------------

  panel(x, y, w, h, alpha = 0.52) {
    const ctx = this.ctx;
    ctx.fillStyle = `rgba(5,13,26,${alpha})`;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,235,0.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.stroke();
  }

  hud(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const { W, H } = this;
    const hdgDeg = ((P.heading * 180 / Math.PI) % 360 + 360) % 360;
    const altFt = Math.max(0, Math.round(P.y * 3.281));
    const spdKt = Math.round(P.speed * 1.944);

    // Compass tape, top centre, with a bug for the target bearing.
    const tapeW = Math.min(520, W * 0.44), tapeX = W / 2 - tapeW / 2, tapeY = 14;
    this.panel(tapeX, tapeY, tapeW, 40, 0.5);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(tapeX + 4, tapeY + 3, tapeW - 8, 34, 9); ctx.clip();
    ctx.textAlign = 'center';
    for (let d = -60; d <= 60; d += 5) {
      const deg = ((Math.round(hdgDeg / 5) * 5 + d) % 360 + 360) % 360;
      const x = W / 2 + (d - (hdgDeg - Math.round(hdgDeg / 5) * 5)) * (tapeW / 130);
      if (deg % 30 === 0) {
        const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] || String(deg / 10).padStart(2, '0');
        ctx.fillStyle = deg % 90 === 0 ? '#ffd98f' : '#cfe4ff';
        ctx.font = `700 ${deg % 90 === 0 ? 17 : 13}px system-ui, sans-serif`;
        ctx.fillText(label, x, tapeY + 26);
      } else {
        ctx.fillStyle = 'rgba(190,215,245,0.7)';
        ctx.fillRect(x - 0.75, tapeY + 24, 1.5, 8);
      }
    }
    if (G.target) {
      const bearing = Math.atan2(G.target.x - P.x, G.target.z - P.z) * 180 / Math.PI;
      let rel = ((bearing - hdgDeg + 540) % 360) - 180;
      const bx = W / 2 + clamp(rel, -62, 62) * (tapeW / 130);
      ctx.fillStyle = '#ffc440';
      ctx.beginPath();
      ctx.moveTo(bx, tapeY + 34); ctx.lineTo(bx - 6, tapeY + 44 - 10); ctx.lineTo(bx + 6, tapeY + 34);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ffd98f';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 7, tapeY - 2); ctx.lineTo(W / 2 + 7, tapeY - 2); ctx.lineTo(W / 2, tapeY + 8);
    ctx.closePath(); ctx.fill();
    // Digital ALT / SPD / HDG strip under the tape.
    ctx.font = '700 19px ui-monospace, monospace';
    ctx.textAlign = 'center';
    const strip = `ALT ${altFt.toLocaleString('en-US')} FT    SPD ${spdKt} KT    HDG ${String(Math.round(hdgDeg)).padStart(3, '0')}°`;
    const sw = ctx.measureText(strip).width + 36;
    this.panel(W / 2 - sw / 2, tapeY + 48, sw, 32, 0.5);
    ctx.fillStyle = '#eaf3ff';
    ctx.fillText(strip, W / 2, tapeY + 70);

    // Mission panel, top left.
    this.panel(16, 14, 322, 108);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fd8ff';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(G.missionName.toUpperCase(), 32, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillText(G.objText, 32, 62);
    ctx.fillStyle = '#b9d2ee';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(G.objSub, 32, 84);
    ctx.fillStyle = '#ffd98f';
    ctx.font = '700 15px ui-monospace, monospace';
    const mm = Math.floor(G.elapsed / 60), ss = Math.floor(G.elapsed % 60);
    ctx.fillText(`SCORE ${G.score.toLocaleString('en-US')}   ${mm}:${String(ss).padStart(2, '0')}`, 32, 108);

    // Weather / wind, top right.
    this.panel(W - 216, 14, 200, 74);
    ctx.fillStyle = '#8fd8ff';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(G.weather > 0.4 ? 'WHITEOUT SQUALL' : 'CLEAR POLAR NIGHT', W - 200, 38);
    ctx.fillStyle = '#eaf3ff';
    ctx.font = '15px system-ui, sans-serif';
    const windDeg = Math.round(((G.wind.dir * 180 / Math.PI) % 360 + 360) % 360);
    ctx.fillText(`Wind ${String(windDeg).padStart(3, '0')}° at ${Math.round(G.wind.spd * 1.944)} kt`, W - 200, 60);
    ctx.fillStyle = '#b9d2ee';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(G.muted ? 'Sound off (M)' : 'Aurora KP 6 · −31°C', W - 200, 80);

    this.gauges(G);
    this.minimap(G);
    if (G.target) this.targetMarker(G);

    // Centre message + stall warning.
    if (G.message && G.t < G.message.until) {
      ctx.textAlign = 'center';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(4,10,22,0.55)';
      const wdt = ctx.measureText(G.message.text).width + 44;
      ctx.beginPath(); ctx.roundRect(W / 2 - wdt / 2, H * 0.24 - 34, wdt, 58, 14); ctx.fill();
      ctx.fillStyle = '#ffe9b8';
      ctx.fillText(G.message.text, W / 2, H * 0.24 + 8);
      if (G.message.sub) {
        ctx.font = '600 16px system-ui, sans-serif';
        ctx.fillStyle = '#cfe4ff';
        ctx.fillText(G.message.sub, W / 2, H * 0.24 + 34);
      }
    }
    if (P.stall && !P.onGround && Math.floor(G.t * 3) % 2 === 0) {
      ctx.textAlign = 'center';
      ctx.font = '800 26px system-ui, sans-serif';
      ctx.fillStyle = '#ff5a4a';
      ctx.fillText('⚠ STALL — NOSE DOWN, POWER UP', W / 2, H * 0.36);
    }
    // Gear / flap / throttle tell-tales above the gauges.
    this.panel(14, H - 146, 330, 26, 0.55);
    ctx.textAlign = 'left';
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.fillStyle = P.gear ? '#7df0a8' : '#8aa4c0';
    ctx.fillText(P.gear ? 'GEAR ▼ SKIS' : 'GEAR ▲', 22, H - 128);
    ctx.fillStyle = P.flaps ? '#ffd98f' : '#8aa4c0';
    ctx.fillText(`FLAPS ${'▮'.repeat(P.flaps)}${'▯'.repeat(2 - P.flaps)}`, 128, H - 128);
    ctx.fillStyle = '#cfe4ff';
    ctx.fillText(`THR ${Math.round(P.throttle * 100)}%`, 238, H - 128);
  }

  gauge(x, y, r, label, drawFace) {
    const ctx = this.ctx;
    const bezel = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
    bezel.addColorStop(0, '#3a4a5f'); bezel.addColorStop(1, '#141e2c');
    ctx.fillStyle = bezel;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    const face = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 0.86);
    face.addColorStop(0, '#1b2c44'); face.addColorStop(1, '#0a1626');
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,110,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, TAU); ctx.stroke();
    drawFace(x, y, r * 0.86);
    ctx.fillStyle = '#ffd98f';
    ctx.font = `700 ${Math.max(9, r * 0.24)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + r * 0.7);
    // Glass glint.
    ctx.fillStyle = 'rgba(200,225,255,0.10)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.42, r * 0.42, r * 0.2, -0.6, 0, TAU); ctx.fill();
  }

  needle(x, y, r, angle, color = '#ffb84d') {
    const ctx = this.ctx;
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(angle) * r * 0.18, y - Math.sin(angle) * r * 0.18);
    ctx.lineTo(x + Math.cos(angle) * r * 0.78, y + Math.sin(angle) * r * 0.78);
    ctx.stroke();
    ctx.fillStyle = '#e8eef6';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fill();
  }

  gauges(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const { H } = this;
    const y = H - 62, r = 46;
    const dial = (min, max, val) => Math.PI * 0.75 + clamp((val - min) / (max - min), 0, 1) * Math.PI * 1.5;
    const ticks = (x, yy, rr, n, fmt) => {
      ctx.fillStyle = '#cfe4ff'; ctx.font = '600 10px ui-monospace, monospace'; ctx.textAlign = 'center';
      for (let i = 0; i <= n; i++) {
        const a = Math.PI * 0.75 + (i / n) * Math.PI * 1.5;
        ctx.fillRect(x + Math.cos(a) * rr * 0.8 - 1, yy + Math.sin(a) * rr * 0.8 - 1, 2, 2);
        if (fmt) ctx.fillText(fmt(i), x + Math.cos(a) * rr * 0.58, yy + Math.sin(a) * rr * 0.58 + 3);
      }
    };
    // Airspeed (kt).
    this.gauge(62, y, r, 'IAS KT', (x, yy, rr) => {
      ticks(x, yy, rr, 6, (i) => String(i * 30));
      ctx.strokeStyle = 'rgba(255,90,74,0.8)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, yy, rr * 0.8, dial(0, 180, 0), dial(0, 180, 42)); ctx.stroke();
      this.needle(x, yy, rr, dial(0, 180, P.speed * 1.944));
    });
    // Altimeter (ft, one revolution = 1000).
    this.gauge(158, y, r, 'ALT FT', (x, yy, rr) => {
      ticks(x, yy, rr, 10, (i) => String(i % 10));
      const ft = Math.max(0, P.y * 3.281);
      this.needle(x, yy, rr * 0.55, -Math.PI / 2 + (ft / 10000) * TAU, '#8fd8ff');
      this.needle(x, yy, rr, -Math.PI / 2 + ((ft % 1000) / 1000) * TAU);
    });
    // Artificial horizon.
    this.gauge(254, y, r, 'HORIZON', (x, yy, rr) => {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, yy, rr * 0.92, 0, TAU); ctx.clip();
      ctx.translate(x, yy); ctx.rotate(-P.roll);
      const pitchPx = clamp(P.pitch, -0.6, 0.6) * rr * 1.1;
      ctx.fillStyle = '#2b5d8f'; ctx.fillRect(-rr, -rr * 1.4 + pitchPx, rr * 2, rr * 1.4);
      ctx.fillStyle = '#7a5c3d'; ctx.fillRect(-rr, pitchPx, rr * 2, rr * 1.4);
      ctx.fillStyle = '#e8f2ff'; ctx.fillRect(-rr, pitchPx - 1, rr * 2, 2);
      ctx.restore();
      ctx.strokeStyle = '#ffd98f'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - rr * 0.55, yy); ctx.lineTo(x - rr * 0.16, yy); ctx.lineTo(x, yy + 5);
      ctx.lineTo(x + rr * 0.16, yy); ctx.lineTo(x + rr * 0.55, yy);
      ctx.stroke();
    });
    // Fuel + hull, smaller pair stacked right of the big three.
    this.gauge(336, y - 24, 30, 'FUEL', (x, yy, rr) => {
      ticks(x, yy, rr, 4, null);
      this.needle(x, yy, rr, dial(0, 100, P.fuel), P.fuel < 20 ? '#ff5a4a' : '#ffb84d');
    });
    this.gauge(336, y + 34, 30, 'HULL', (x, yy, rr) => {
      ticks(x, yy, rr, 4, null);
      this.needle(x, yy, rr, dial(0, 100, P.hull), P.hull < 35 ? '#ff5a4a' : '#7df0a8');
    });
  }

  minimap(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const { W, H } = this;
    const cx = W - 104, cy = H - 104, r = 84;
    const scale = r / 3600; // metres -> px, 3.6 km radius
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    ctx.fillStyle = 'rgba(10,24,42,0.88)';
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const toMap = (x, z) => [cx + (x - P.x) * scale, cy - (z - P.z) * scale];
    // Frozen lakes + forest tint blobs.
    ctx.fillStyle = 'rgba(110,170,220,0.5)';
    for (const lake of [{ x: -1500, z: 2100, r: 620 }, { x: 1900, z: 900, r: 480 }, { x: 900, z: -2600, r: 700 }, { x: -2400, z: -1400, r: 540 }]) {
      const [lx, ly] = toMap(lake.x, lake.z);
      ctx.beginPath(); ctx.arc(lx, ly, lake.r * scale, 0, TAU); ctx.fill();
    }
    // Runway.
    const [rx0, ry0] = toMap(-32, -450), [rx1, ry1] = toMap(32, 450);
    ctx.fillStyle = '#d7e6f5';
    ctx.fillRect(rx0, ry1, Math.max(3, rx1 - rx0), ry0 - ry1);
    // Rings + stations.
    if (G.mission === 0) {
      RINGS.forEach((ring, i) => {
        const [x, y] = toMap(ring.x, ring.z);
        ctx.strokeStyle = G.ringsDone[i] ? '#5affaa' : i === G.ringIdx ? '#ffc440' : 'rgba(90,220,235,0.7)';
        ctx.lineWidth = i === G.ringIdx ? 2.4 : 1.4;
        ctx.beginPath(); ctx.arc(x, y, i === G.ringIdx ? 6 : 4.5, 0, TAU); ctx.stroke();
      });
    }
    STATIONS.forEach((st, i) => {
      const [x, y] = toMap(st.x, st.z);
      ctx.fillStyle = G.delivered[i] ? '#5affaa' : '#ffcf87';
      ctx.fillRect(x - 3, y - 3, 6, 6);
    });
    // Target pulse.
    if (G.target) {
      const [x, y] = toMap(G.target.x, G.target.z);
      const pr = 8 + 4 * Math.sin(G.t * 4);
      ctx.strokeStyle = '#ffc440'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(clamp(x, cx - r + 8, cx + r - 8), clamp(y, cy - r + 8, cy + r - 8), pr, 0, TAU); ctx.stroke();
    }
    // Own ship arrow.
    ctx.translate(cx, cy);
    ctx.rotate(P.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(140,190,235,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#ffd98f';
    ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('N', cx, cy - r - 7);
  }

  targetMarker(G) {
    const ctx = this.ctx;
    const P = G.plane;
    const { W, H } = this;
    const t = G.target;
    const p = this.proj(t.x, t.y, t.z);
    const dist = Math.hypot(t.x - P.x, t.y - P.y, t.z - P.z);
    let x, y, onScreen = false;
    if (p && p.x > 30 && p.x < W - 30 && p.y > 30 && p.y < H - 30) {
      x = p.x; y = p.y; onScreen = true;
    } else {
      const bearing = Math.atan2(t.x - P.x, t.z - P.z);
      let rel = bearing - P.heading;
      while (rel > Math.PI) rel -= TAU;
      while (rel < -Math.PI) rel += TAU;
      x = clamp(W / 2 + Math.tan(clamp(rel, -1.2, 1.2)) * W * 0.42, 54, W - 54);
      y = clamp(H * 0.42 - clamp((t.y - P.y) / Math.max(dist, 1), -0.5, 0.5) * H * 0.5, 120, H - 170);
    }
    const pulse = 13 + 3 * Math.sin(G.t * 4);
    ctx.strokeStyle = '#ffc440'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x, y - pulse); ctx.lineTo(x + pulse, y); ctx.lineTo(x, y + pulse); ctx.lineTo(x - pulse, y);
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = '#ffc440';
    ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill();
    ctx.font = '700 14px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(4,10,22,0.6)';
    const label = `${t.label} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}`;
    const wdt = ctx.measureText(label).width + 18;
    ctx.beginPath(); ctx.roundRect(x - wdt / 2, y + pulse + 6, wdt, 22, 7); ctx.fill();
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(label, x, y + pulse + 21);
    void onScreen;
  }

  // ---- Screens -----------------------------------------------------------

  title(G) {
    const ctx = this.ctx;
    const { W, H } = this;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(3,8,20,0.34)';
    ctx.fillRect(0, 0, W, H);
    // Title with aurora-green glow.
    ctx.save();
    ctx.shadowColor = 'rgba(64,255,170,0.75)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = '#f4fbff';
    ctx.font = `800 ${Math.round(H * 0.105)}px system-ui, sans-serif`;
    ctx.fillText('AURORA FREIGHT', W / 2, H * 0.185);
    ctx.restore();
    ctx.fillStyle = '#bfe9d8';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText('Night cargo runs over the frozen north — rings, supply drops, and one whiteout landing.', W / 2, H * 0.235);
    // Mission cards (clickable; rects handed back to main).
    const missions = [
      ['1 · BEACON RUN', 'Thread 8 glowing rings', 'over the tundra, in order.'],
      ['2 · SUPPLY DROP', 'Parachute crates onto', '4 lit research stations.'],
      ['3 · WHITEOUT LANDING', 'Squall, gusts, one lit strip.', 'Touch down gentle.'],
    ];
    G.uiRects = [];
    const cardW = Math.min(330, W * 0.3), cardH = 104, gap = 22;
    const totalW = cardW * 3 + gap * 2;
    missions.forEach(([name, l1, l2], i) => {
      const x = W / 2 - totalW / 2 + i * (cardW + gap);
      const y = H * 0.60;
      G.uiRects.push({ x, y, w: cardW, h: cardH, action: `mission${i}` });
      const hover = G.titleSel === i;
      ctx.fillStyle = hover ? 'rgba(16,44,66,0.88)' : 'rgba(6,16,32,0.78)';
      ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 14); ctx.fill();
      ctx.strokeStyle = hover ? '#ffc440' : 'rgba(140,190,235,0.5)';
      ctx.lineWidth = hover ? 2.6 : 1.4;
      ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 14); ctx.stroke();
      ctx.fillStyle = '#ffd98f';
      ctx.font = '800 19px system-ui, sans-serif';
      ctx.fillText(name, x + cardW / 2, y + 36);
      ctx.fillStyle = '#d9e9fa';
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(l1, x + cardW / 2, y + 62);
      ctx.fillText(l2, x + cardW / 2, y + 83);
    });
    ctx.fillStyle = '#eaf3ff';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('Press 1, 2 or 3 — or click a mission', W / 2, H * 0.60 + cardH + 36);
    ctx.fillStyle = 'rgba(200,220,245,0.9)';
    ctx.font = '14.5px system-ui, sans-serif';
    ctx.fillText('W/S throttle · ↑/↓ pitch · ←/→ or A/D bank · Space drop crate · F flaps · G gear · B brake · P pause · R restart · M mute', W / 2, H - 30);
    if (G.campaign > 0) {
      ctx.fillStyle = '#8ff5bb';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(`Campaign score so far: ${G.campaign.toLocaleString('en-US')}`, W / 2, H * 0.285);
    }
  }

  briefing(G) {
    const ctx = this.ctx;
    const { W, H } = this;
    this.panel(W / 2 - 360, H * 0.30, 720, 210, 0.82);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd98f';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(G.missionName, W / 2, H * 0.30 + 52);
    ctx.fillStyle = '#eaf3ff';
    ctx.font = '17px system-ui, sans-serif';
    G.briefLines.forEach((line, i) => ctx.fillText(line, W / 2, H * 0.30 + 92 + i * 27));
    ctx.fillStyle = '#8ff5bb';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText('Press Enter or click to roll — throttle up with W, rotate at 55 kt', W / 2, H * 0.30 + 188);
  }

  overlay(G, title, sub) {
    const ctx = this.ctx;
    const { W, H } = this;
    ctx.fillStyle = 'rgba(3,8,20,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4fbff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText(title, W / 2, H * 0.46);
    ctx.fillStyle = '#cfe4ff';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText(sub, W / 2, H * 0.46 + 42);
    void G;
  }

  debrief(G) {
    const ctx = this.ctx;
    const { W, H } = this;
    const d = G.debrief;
    ctx.fillStyle = 'rgba(3,8,20,0.45)';
    ctx.fillRect(0, 0, W, H);
    this.panel(W / 2 - 330, H * 0.20, 660, 380, 0.88);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8fd8ff';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(`${G.missionName.toUpperCase()} — DEBRIEF`, W / 2, H * 0.20 + 44);
    ctx.save();
    ctx.shadowColor = 'rgba(255,196,64,0.8)';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#ffc440';
    ctx.font = '800 110px system-ui, sans-serif';
    ctx.fillText(d.grade, W / 2, H * 0.20 + 162);
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText(d.headline, W / 2, H * 0.20 + 202);
    ctx.fillStyle = '#cfe4ff';
    ctx.font = '16px system-ui, sans-serif';
    d.lines.forEach((line, i) => ctx.fillText(line, W / 2, H * 0.20 + 238 + i * 26));
    ctx.fillStyle = '#8ff5bb';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(`Campaign total: ${G.campaign.toLocaleString('en-US')}`, W / 2, H * 0.20 + 238 + d.lines.length * 26 + 8);
    ctx.fillStyle = '#eaf3ff';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(d.nextMission !== null
      ? `Enter — next mission · T — title · R — fly it again`
      : 'Enter or T — back to title · R — fly it again', W / 2, H * 0.20 + 356);
  }

  gameOver(G) {
    const ctx = this.ctx;
    const { W, H } = this;
    ctx.fillStyle = 'rgba(20,4,4,0.5)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff8a76';
    ctx.font = '800 54px system-ui, sans-serif';
    ctx.fillText(G.overTitle || 'DOWN IN THE SNOW', W / 2, H * 0.42);
    ctx.fillStyle = '#f2e7d0';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(G.overSub || 'The aurora keeps watch. The stations will send a sled.', W / 2, H * 0.42 + 44);
    ctx.fillStyle = '#eaf3ff';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText('R — try the mission again · T — title', W / 2, H * 0.42 + 92);
  }
}
