// audio.js — every sound is synthesised with WebAudio: no audio files.
// Engine hum follows speed, skid is filtered noise, boost is a filtered
// sweep, countdown beeps and the finish fanfare are little melodies.
export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
    this.started = false;
  }

  // Must be called from a user gesture (or the first frame) — browsers
  // block AudioContext before interaction, so this is safe to call early.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.buildEngine();
      this.buildSkid();
      this.started = true;
      return true;
    } catch {
      return false;
    }
  }

  buildEngine() {
    const ctx = this.ctx;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 90;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 900;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const g2 = ctx.createGain();
    g2.gain.value = 0.4;
    this.engineOsc.connect(low);
    this.engineOsc2.connect(g2);
    g2.connect(low);
    low.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
  }

  buildSkid() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1100;
    band.Q.value = 1.2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    src.connect(band);
    band.connect(this.skidGain);
    this.skidGain.connect(this.master);
    src.start();
  }

  // Called every frame while racing: engine pitch follows speed.
  update(speed, maxSpeed, drifting, boosting) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const ratio = Math.max(0, Math.min(1, speed / maxSpeed));
    const freq = 55 + ratio * 165 + (boosting ? 40 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 12, t, 0.06);
    this.engineGain.gain.setTargetAtTime(0.05 + ratio * 0.09, t, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting ? 0.08 : 0.0, t, 0.05);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
    if (this.engineGain && muted) this.engineGain.gain.value = 0;
  }

  beep(freq, dur, type = 'sine', vol = 0.25, when = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  countdownBeep(final) {
    this.beep(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.2);
  }

  boostWhoosh() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.7;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.5;
    band.frequency.setValueAtTime(400, ctx.currentTime);
    band.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + 0.6);
    const g = ctx.createGain();
    g.gain.value = 0.35;
    src.connect(band);
    band.connect(g);
    g.connect(this.master);
    src.start();
  }

  finishFanfare() {
    // A short rising arpeggio: C E G C.
    [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.35, 'triangle', 0.28, i * 0.13));
  }
}
