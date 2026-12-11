/* Neon Tunnel 3D — Driving Cyberpunk Outrun Synthwave BGM + Hyper-Speed GPU SFX */

const TUNNEL_MUSIC_KEY = 'tunnel3d_music_on_v1';
const TUNNEL_SFX_KEY = 'tunnel3d_sfx_on_v1';

function tHz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

class TunnelAudio {
  constructor() {
    this.ctx = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.sfxGain = null;
    this.noiseBuf = null;

    this.musicEnabled = localStorage.getItem(TUNNEL_MUSIC_KEY) !== '0';
    this.sfxEnabled = localStorage.getItem(TUNNEL_SFX_KEY) !== '0';
    this.unlocked = false;
    this.playing = false;
    this.speedFactor = 1.0; // 1.0 .. 2.0
    this.hyperMode = false;

    this.timerId = null;
    this.nextTime = 0;
    this.step = 0;
    this.isHidden = false;

    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    document.addEventListener('visibilitychange', () => {
      this.isHidden = document.hidden;
      if (this.isHidden) {
        this.stopScheduler();
        if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      } else {
        if (this.ctx && (this.musicEnabled || this.sfxEnabled)) this.ctx.resume().catch(() => {});
        if (this.musicEnabled && this.playing) this.startScheduler();
      }
    });
  }

  ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 3200;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.34 : 0;
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxEnabled ? 1.0 : 0;
      this.sfxGain.connect(this.ctx.destination);

      const len = Math.floor(this.ctx.sampleRate * 0.45);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.isHidden) ctx.resume().catch(() => {});
    if (!this.unlocked) {
      try {
        const b = ctx.createBuffer(1, 1, 22050);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start(0);
        this.unlocked = true;
      } catch (_) {}
    }
    if (this.musicEnabled && this.playing && !this.timerId && !this.isHidden) {
      this.startScheduler();
    }
  }

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    try { localStorage.setItem(TUNNEL_MUSIC_KEY, this.musicEnabled ? '1' : '0'); } catch (_) {}
    const ctx = this.ensureCtx();
    if (ctx && this.musicGain) {
      const now = ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.34 : 0, now, 0.04);
    }
    if (this.musicEnabled) {
      this.unlock();
      if (this.playing) this.startScheduler();
    } else {
      this.stopScheduler();
    }
    return this.musicEnabled;
  }

  toggleSfx() {
    this.sfxEnabled = !this.sfxEnabled;
    try { localStorage.setItem(TUNNEL_SFX_KEY, this.sfxEnabled ? '1' : '0'); } catch (_) {}
    const ctx = this.ensureCtx();
    if (ctx && this.sfxGain) {
      this.sfxGain.gain.setValueAtTime(this.sfxEnabled ? 1 : 0, ctx.currentTime);
    }
    if (this.sfxEnabled) {
      this.unlock();
      this.pickup(1);
    }
    return this.sfxEnabled;
  }

  setIntensity(speedFactor, hyperMode) {
    this.speedFactor = Math.max(1.0, Math.min(1.85, speedFactor));
    this.hyperMode = hyperMode;
    if (this.ctx && this.musicFilter) {
      const cutoff = hyperMode ? 6500 : 2400 + (this.speedFactor - 1) * 3200;
      this.musicFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.08);
    }
  }

  startMusic() {
    this.playing = true;
    this.step = 0;
    this.unlock();
    if (this.musicEnabled) {
      this.stopScheduler();
      this.startScheduler();
    }
  }

  stopMusic() {
    this.playing = false;
    this.stopScheduler();
  }

  startScheduler() {
    if (this.timerId || !this.ctx || !this.musicEnabled || this.isHidden) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.nextTime = this.ctx.currentTime + 0.05;
    this.timerId = setInterval(() => this.tick(), 30);
  }

  stopScheduler() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  tick() {
    if (!this.ctx || !this.musicEnabled || !this.playing || this.isHidden) return;
    const bpm = (this.hyperMode ? 156 : 122 + (this.speedFactor - 1) * 28);
    const stepSec = 60 / bpm / 4; // 16th-note cyberpunk sequencer
    while (this.nextTime < this.ctx.currentTime + 0.14) {
      this.scheduleOutrun(this.step, this.nextTime, stepSec);
      this.nextTime += stepSec;
      this.step = (this.step + 1) % 64;
    }
  }

  mNote(freq, t, dur, type, vol, attack = 0.006, slideTo = null) {
    if (!this.ctx || !this.musicFilter) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.musicFilter);
    o.start(t);
    o.stop(t + dur + 0.025);
  }

  mNoise(t, dur, vol, hp) {
    if (!this.ctx || !this.noiseBuf || !this.musicFilter) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.musicFilter);
    s.start(t);
    s.stop(t + dur + 0.015);
  }

  // Driving Cyberpunk Outrun Progression: Am -> F -> C -> G
  scheduleOutrun(step, t, stepSec) {
    const bar = Math.floor(step / 16);
    const sub = step % 16;
    const bassRoot = [33, 29, 36, 31][bar]; // A1, F1, C2, G1
    const arpChords = [
      [57, 60, 64, 69],
      [53, 57, 60, 65],
      [60, 64, 67, 72],
      [55, 59, 62, 67]
    ][bar];

    // 4-on-the-floor punchy kick
    if (sub % 4 === 0) {
      this.mNote(145, t, 0.13, 'sine', 0.28, 0.004, 40);
    }
    // Crisp retro synth snare on beats 2 & 4
    if (sub === 4 || sub === 12) {
      this.mNoise(t, 0.11, 0.14, 1500);
    }
    // Off-beat shimmering hi-hat
    if (sub % 2 === 1) {
      this.mNoise(t, 0.032, 0.045, 7000);
    }
    // Rolling 16th Outrun Sawtooth Bass
    const oct = sub % 4 === 2 ? 12 : 0;
    this.mNote(tHz(bassRoot + 12 + oct), t, stepSec * 0.92, 'sawtooth', sub % 4 === 0 ? 0.13 : 0.095, 0.005);

    // Sparkling Lead Arpeggio
    if (sub % 2 === 0 || this.hyperMode) {
      const note = arpChords[(sub / 2 | 0) % 4] + (this.hyperMode ? 12 : 0);
      this.mNote(tHz(note), t, stepSec * 1.6, 'triangle', this.hyperMode ? 0.13 : 0.09, 0.006);
    }
  }

  /* ==================== SFX ==================== */

  sfx({ freq = 440, freqEnd = null, type = 'sine', dur = 0.12, vol = 0.12, delay = 0 }) {
    if (!this.sfxEnabled) return;
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(now);
    o.stop(now + dur + 0.02);
  }

  noiseHit(startFreq, endFreq, dur, vol) {
    if (!this.sfxEnabled || !this.ctx || !this.noiseBuf || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(startFreq, now);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    s.start(now);
    s.stop(now + dur + 0.02);
  }

  pickup(streak = 1) {
    const scale = [587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];
    const f = scale[Math.min(scale.length - 1, Math.max(0, streak - 1))];
    this.sfx({ freq: f, type: 'triangle', dur: 0.16, vol: 0.14 });
    this.sfx({ freq: f * 1.5, type: 'sine', dur: 0.18, vol: 0.09, delay: 0.035 });
  }

  hyperBoost() {
    this.sfx({ freq: 180, freqEnd: 1120, type: 'sawtooth', dur: 0.34, vol: 0.18 });
    this.sfx({ freq: 120, freqEnd: 40, type: 'sine', dur: 0.38, vol: 0.42 });
    this.noiseHit(3600, 300, 0.36, 0.28);
  }

  smashBarrier() {
    this.sfx({ freq: 145, freqEnd: 34, type: 'sine', dur: 0.28, vol: 0.48 });
    this.noiseHit(3400, 180, 0.28, 0.32);
    this.sfx({ freq: 660, freqEnd: 1320, type: 'square', dur: 0.14, vol: 0.11, delay: 0.02 });
  }

  closeCall() {
    this.sfx({ freq: 740, freqEnd: 1240, type: 'sine', dur: 0.12, vol: 0.09 });
  }

  crash() {
    this.stopMusic();
    this.sfx({ freq: 165, freqEnd: 28, type: 'sine', dur: 0.48, vol: 0.56 });
    this.sfx({ freq: 240, freqEnd: 44, type: 'sawtooth', dur: 0.38, vol: 0.24 });
    this.noiseHit(4200, 110, 0.48, 0.42);
  }
}

window.TunnelAudio = TunnelAudio;
