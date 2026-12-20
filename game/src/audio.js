// Aurora Freight — procedural WebAudio: a radial-engine putter, slipstream
// wind, soft chimes for objectives and a low thud for hard arrivals.
// Nothing loads from disk; every sound is oscillators and filtered noise.
// The context is created on the first user gesture, as browsers require.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.wind = null;
  }

  /** Build the graph once, on first input. Safe to call repeatedly. */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, amplitude-chopped by an
    // LFO so it putters like a cold radial at idle-to-cruise rpm.
    const engGain = ctx.createGain(); engGain.gain.value = 0.0;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 420; engFilter.Q.value = 2;
    const oscA = ctx.createOscillator(); oscA.type = 'sawtooth'; oscA.frequency.value = 55;
    const oscB = ctx.createOscillator(); oscB.type = 'square'; oscB.frequency.value = 27.5;
    const chop = ctx.createOscillator(); chop.type = 'sine'; chop.frequency.value = 11;
    const chopGain = ctx.createGain(); chopGain.gain.value = 0.35;
    const chopBase = ctx.createConstantSource(); chopBase.offset.value = 0.65;
    chop.connect(chopGain); chopGain.connect(engGain.gain);
    chopBase.connect(engGain.gain);
    oscA.connect(engFilter); oscB.connect(engFilter);
    engFilter.connect(engGain); engGain.connect(this.master);
    oscA.start(); oscB.start(); chop.start(); chopBase.start();
    this.engine = { oscA, oscB, chop, filter: engFilter, gain: engGain };

    // Wind: looped noise through a bandpass that opens with airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { // pinkish: leaky integration of white noise
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 600; bp.Q.value = 0.6;
    const windGain = ctx.createGain(); windGain.gain.value = 0;
    src.connect(bp); bp.connect(windGain); windGain.connect(this.master);
    src.start();
    this.wind = { bp, gain: windGain };
  }

  /** Continuous flight sound: throttle drives rpm, airspeed drives wind. */
  flight(throttle, speed, flying) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.25 + throttle * 0.75 : 0;
    this.engine.oscA.frequency.setTargetAtTime(38 + rpm * 74, t, 0.12);
    this.engine.oscB.frequency.setTargetAtTime(19 + rpm * 37, t, 0.12);
    this.engine.chop.frequency.setTargetAtTime(7 + rpm * 15, t, 0.12);
    this.engine.filter.frequency.setTargetAtTime(300 + rpm * 900, t, 0.15);
    this.engine.gain.gain.setTargetAtTime(flying ? 0.16 + throttle * 0.13 : 0, t, 0.2);
    const windAmt = flying ? Math.min(0.34, Math.max(0, (speed - 18) / 260)) : 0;
    this.wind.gain.gain.setTargetAtTime(windAmt, t, 0.25);
    this.wind.bp.frequency.setTargetAtTime(420 + speed * 9, t, 0.25);
  }

  /** A short two-note chime; `bright` for success, dull for a miss. */
  chime(bright = true) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const notes = bright ? [880, 1318.5] : [392, 311];
    notes.forEach((freq, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + i * 0.11);
      g.gain.linearRampToValueAtTime(0.16, t + i * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.55);
      o.connect(g); g.connect(this.master);
      o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.6);
    });
  }

  /** Stall horn: a blunt repeating buzz while the wing is letting go. */
  stallHorn(on) {
    if (!this.ctx) return;
    if (on && !this.horn) {
      const ctx = this.ctx;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 233;
      const g = ctx.createGain(); g.gain.value = 0.045;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 5;
      const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.04;
      lfo.connect(lfoGain); lfoGain.connect(g.gain);
      o.connect(g); g.connect(this.master);
      o.start(); lfo.start();
      this.horn = { o, lfo };
    } else if (!on && this.horn) {
      this.horn.o.stop(); this.horn.lfo.stop(); this.horn = null;
    }
  }

  /** Impact thud, scaled by how hard the arrival was. */
  thud(strength = 0.5) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.6, strength), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.5);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }
}
