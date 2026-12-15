import type { GameSettings, PowerUpKind } from './types';

/**
 * Pure procedural Web Audio API sound effect & upbeat arcade groove synthesizer.
 * Zero external audio files; uses a DynamicsCompressor master bus so every gameplay SFX
 * (footsteps, landings, lane swooshes, coins, guard whistle, train horns & whooshes,
 * power-ups, jump combos, impacts) punches cleanly without clipping.
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: GameSettings = {
    sfxEnabled: true,
    musicEnabled: true,
    vibrationEnabled: true,
  };

  private musicInterval: number | null = null;
  private musicPlaying = false;
  private musicStep = 0;
  private footstepToggle = false;
  private lastWhooshTime = -1;

  // Upbeat 32-step arcade runner groove (C major / A minor bounce)
  private readonly leadNotes = [
    523.25, 0, 659.25, 783.99, 659.25, 0, 880.0, 783.99,
    698.46, 0, 659.25, 587.33, 523.25, 659.25, 783.99, 0,
    587.33, 0, 698.46, 880.0, 783.99, 0, 659.25, 523.25,
    587.33, 659.25, 698.46, 783.99, 1046.5, 0, 783.99, 0,
  ];
  private readonly bassNotes = [
    130.81, 130.81, 196.0, 130.81, 164.81, 164.81, 196.0, 164.81,
    174.61, 174.61, 220.0, 174.61, 196.0, 196.0, 246.94, 196.0,
    146.83, 146.83, 220.0, 146.83, 196.0, 196.0, 246.94, 196.0,
    174.61, 174.61, 196.0, 196.0, 130.81, 196.0, 261.63, 196.0,
  ];

  public applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.settings.sfxEnabled ? 1.0 : 0.0, this.ctx.currentTime, 0.015);
    }
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.settings.musicEnabled ? 0.56 : 0.0, this.ctx.currentTime, 0.02);
    }
    if (!this.settings.musicEnabled) {
      this.stopMusic();
    }
  }

  public unlock(): void {
    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }

    if (!this.compressor && this.ctx) {
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;

      const master = this.ctx.createGain();
      master.gain.value = 0.96;

      const sfx = this.ctx.createGain();
      sfx.gain.value = this.settings.sfxEnabled ? 1.0 : 0.0;

      const music = this.ctx.createGain();
      music.gain.value = this.settings.musicEnabled ? 0.56 : 0.0;

      sfx.connect(comp);
      music.connect(comp);
      comp.connect(master);
      master.connect(this.ctx.destination);

      this.compressor = comp;
      this.sfxBus = sfx;
      this.musicBus = music;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public vibrate(pattern: number | number[]): void {
    if (!this.settings.vibrationEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore on unsupported browsers
    }
  }

  public startMusic(): void {
    if (!this.settings.musicEnabled || this.musicPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.musicPlaying = true;
    const stepMs = 132; // Upbeat ~113 BPM 16th-note pulse
    this.musicInterval = window.setInterval(() => {
      if (!this.musicPlaying || !this.settings.musicEnabled) return;
      const c = this.ctx;
      if (!c || c.state !== 'running') return;

      const idx = this.musicStep % this.leadNotes.length;
      const now = c.currentTime;

      const lead = this.leadNotes[idx];
      if (lead > 0) {
        this.playTone(lead, lead, 0.105, 'square', 0.036, now, 'music');
      }

      const bass = this.bassNotes[idx];
      if (bass > 0) {
        this.playTone(bass, bass * 0.985, 0.11, 'triangle', 0.075, now, 'music');
      }

      // Crisp kick + snare/hi-hat groove
      if (idx % 4 === 0) {
        this.playTone(125, 44, 0.065, 'sine', 0.11, now, 'music');
      } else if (idx % 4 === 2) {
        this.playNoise(0.038, 3600, 3200, 'highpass', 0.036, now, 'music');
      }

      this.musicStep++;
    }, stepMs);
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    if (this.musicInterval !== null) {
      window.clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }

  public dispose(): void {
    this.stopMusic();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.compressor = null;
      this.sfxBus = null;
      this.musicBus = null;
      this.noiseBuffer = null;
    }
  }

  // === Rich Layered SFX Generators ===

  public playUiClick(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(580, 920, 0.055, 'triangle', 0.15, now);
    this.playTone(1160, 1420, 0.035, 'sine', 0.07, now + 0.015);
  }

  public playCoin(streak: number): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Sparkling metallic gold coin ping rising cleanly with streak
    const semitones = Math.min(14, Math.max(0, streak - 1));
    const baseFreq = 920 * Math.pow(2, semitones / 18);
    const now = ctx.currentTime;
    this.playTone(baseFreq, baseFreq * 1.03, 0.065, 'sine', 0.18, now);
    this.playTone(baseFreq * 1.5, baseFreq * 1.52, 0.11, 'triangle', 0.16, now + 0.038);
    this.playTone(baseFreq * 2.0, baseFreq * 2.04, 0.07, 'sine', 0.07, now + 0.055);
  }

  public playJump(superShoes = false): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (superShoes) {
      // Energetic spring-boing launch + crisp air burst
      this.playTone(185, 760, 0.22, 'triangle', 0.22, now);
      this.playTone(310, 1080, 0.18, 'sine', 0.16, now + 0.025);
      this.playNoise(0.14, 900, 2400, 'bandpass', 0.1, now);
    } else {
      // Punchy sneaker leap + upward air whoosh
      this.playTone(210, 590, 0.15, 'sine', 0.2, now);
      this.playTone(320, 740, 0.11, 'triangle', 0.1, now + 0.015);
      this.playNoise(0.12, 850, 2100, 'bandpass', 0.09, now);
    }
  }

  public playLand(onTrainRoof = false): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (onTrainRoof) {
      // Hollow metallic train-roof thud + brief steel ring
      this.playTone(215, 92, 0.11, 'triangle', 0.2, now);
      this.playTone(540, 480, 0.09, 'sine', 0.085, now);
      this.playNoise(0.08, 1200, 520, 'bandpass', 0.11, now);
    } else {
      // Grounded sneaker impact thump + ballast gravel scuff
      this.playTone(132, 46, 0.095, 'sine', 0.2, now);
      this.playNoise(0.075, 750, 320, 'lowpass', 0.11, now);
    }
  }

  public playFootstep(onTrainRoof = false): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.footstepToggle = !this.footstepToggle;
    const pitchJitter = this.footstepToggle ? 1.07 : 0.94;
    if (onTrainRoof) {
      // Crisp metallic roof sprint tap
      this.playTone(260 * pitchJitter, 145 * pitchJitter, 0.04, 'triangle', 0.075, now);
      this.playNoise(0.03, 1800 * pitchJitter, 1200, 'bandpass', 0.045, now);
    } else {
      // Subtle grounded sneaker tap on track sleepers/gravel
      this.playTone(118 * pitchJitter, 58 * pitchJitter, 0.038, 'sine', 0.07, now);
      this.playNoise(0.03, 1050 * pitchJitter, 550, 'bandpass', 0.048, now);
    }
  }

  public playSlide(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Snappy roll swoosh + gritty asphalt slide rush
    this.playTone(390, 110, 0.17, 'triangle', 0.15, now);
    this.playNoise(0.24, 1650, 520, 'bandpass', 0.18, now);
  }

  public playLaneTick(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp Subway Surfers-style directional dodge swoosh + zip
    this.playNoise(0.085, 950, 2600, 'bandpass', 0.14, now);
    this.playTone(360, 680, 0.065, 'triangle', 0.13, now);
  }

  public playStumble(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy graze bump + unmistakable Guard police whistle trill!
    this.playTone(175, 58, 0.22, 'sawtooth', 0.22, now);
    this.playNoise(0.16, 620, 260, 'lowpass', 0.22, now);
    this.playStumbleWhistle(now + 0.07);
  }

  private playStumbleWhistle(startTime: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const dur = 0.34;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(2550, startTime);
    osc.frequency.linearRampToValueAtTime(2780, startTime + 0.12);
    osc.frequency.linearRampToValueAtTime(2480, startTime + dur);

    // Classic pea-whistle warble modulation (~34 Hz)
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(34, startTime);
    lfoGain.gain.setValueAtTime(190, startTime);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.14, startTime + 0.025);
    gain.gain.setValueAtTime(0.125, startTime + dur - 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(startTime);
    lfo.start(startTime);
    osc.stop(startTime + dur + 0.02);
    lfo.stop(startTime + dur + 0.02);
  }

  public playCrash(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep sub-bass punch + metallic collision crunch + scatter debris
    this.playTone(130, 32, 0.38, 'sine', 0.34, now);
    this.playTone(195, 48, 0.32, 'sawtooth', 0.24, now);
    this.playTone(620, 140, 0.16, 'square', 0.11, now);
    this.playNoise(0.38, 1400, 260, 'lowpass', 0.32, now);
  }

  public playShieldBreak(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crystalline energy-shield / hoverboard shatter + power discharge
    this.playTone(1180, 290, 0.24, 'triangle', 0.22, now);
    this.playTone(1640, 520, 0.18, 'sine', 0.14, now + 0.02);
    this.playNoise(0.22, 3400, 1100, 'highpass', 0.18, now);
  }

  public playPowerUp(kind: PowerUpKind): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === 'jetpack') {
      // Rocket thruster ignition roar + soaring triumphant arpeggio
      this.playNoise(0.55, 380, 2100, 'bandpass', 0.24, now);
      this.playTone(140, 420, 0.34, 'sawtooth', 0.14, now);
      [440, 554.37, 659.25, 880, 1108.73].forEach((freq, i) => {
        this.playTone(freq, freq * 1.02, 0.13, 'triangle', 0.16, now + i * 0.055);
      });
      return;
    }

    if (kind === 'magnet') {
      // Electromagnetic hum sweep + bright chime
      this.playTone(220, 660, 0.26, 'sine', 0.17, now);
      this.playTone(330, 990, 0.22, 'triangle', 0.13, now + 0.05);
      this.playTone(1320, 1340, 0.16, 'sine', 0.12, now + 0.14);
      return;
    }

    if (kind === 'surfer') {
      // Futuristic hoverboard turbine spool-up + neon chord
      this.playNoise(0.26, 650, 2800, 'bandpass', 0.15, now);
      [392.0, 523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        this.playTone(freq, freq * 1.015, 0.14, 'triangle', 0.15, now + i * 0.045);
      });
      return;
    }

    if (kind === 'super_shoes') {
      // Bouncy double spring-boing + crisp power chime
      this.playTone(210, 680, 0.14, 'triangle', 0.2, now);
      this.playTone(280, 960, 0.17, 'triangle', 0.2, now + 0.09);
      this.playTone(987.77, 1020, 0.14, 'sine', 0.12, now + 0.18);
      return;
    }

    if (kind === 'shield') {
      // Protective energy-bubble swell
      this.playTone(330, 880, 0.22, 'sine', 0.18, now);
      this.playTone(495, 1320, 0.24, 'triangle', 0.15, now + 0.04);
      return;
    }

    const notes =
      kind === 'coin2x'
        ? [659.25, 880.0, 1046.5, 1318.51, 1567.98]
        : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.01, 0.12, 'triangle', 0.16, now + i * 0.05);
    });
  }

  public playPowerUpEnd(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(740, 480, 0.11, 'sine', 0.1, now);
    this.playTone(520, 310, 0.14, 'triangle', 0.09, now + 0.07);
  }

  public playCountdown(step: '3' | '2' | '1' | 'GO!'): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (step === 'GO!') {
      this.playTone(783.99, 783.99, 0.24, 'square', 0.11, now);
      this.playTone(1046.5, 1046.5, 0.28, 'triangle', 0.19, now + 0.02);
      this.playTone(1567.98, 1567.98, 0.22, 'sine', 0.11, now + 0.04);
    } else {
      const pitch = step === '3' ? 493.88 : step === '2' ? 554.37 : 622.25;
      this.playTone(pitch, pitch, 0.12, 'triangle', 0.17, now);
    }
  }

  public playTrainWarning(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Authentic dual-tone subway/railway air horn (2 urgent blasts)
    for (const offset of [0, 0.19]) {
      this.playFilteredTone(370, 366, 0.14, 'sawtooth', 1100, 0.11, now + offset);
      this.playFilteredTone(466.16, 462, 0.14, 'sawtooth', 1250, 0.11, now + offset);
    }
  }

  public playTrainWhoosh(oncoming = false): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Prevent overlapping whoosh spam when passing multiple cars side-by-side
    if (now - this.lastWhooshTime < 0.42) return;
    this.lastWhooshTime = now;

    if (oncoming) {
      // Dramatic fast Doppler rush + low steel rumble
      this.playNoise(0.36, 1350, 240, 'bandpass', 0.24, now);
      this.playTone(190, 74, 0.32, 'triangle', 0.16, now);
    } else {
      // Subtle quick wind rush when zipping closely past a parked wagon
      this.playNoise(0.22, 850, 260, 'bandpass', 0.11, now);
    }
  }

  public playLevelUp(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      const dur = i === 4 ? 0.28 : 0.1;
      this.playTone(freq, freq * 1.01, dur, 'triangle', 0.18, now + i * 0.058);
      if (i >= 2) {
        this.playTone(freq * 0.5, freq * 0.5, dur, 'sine', 0.08, now + i * 0.058);
      }
    });
  }

  public playMissionComplete(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.01, i === 3 ? 0.24 : 0.09, 'triangle', 0.17, now + i * 0.055);
      this.playTone(freq * 1.5, freq * 1.5, 0.08, 'sine', 0.07, now + i * 0.055 + 0.02);
    });
  }

  public playJumpCombo(streak: number, multiplier: number): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const step = Math.min(8, Math.max(0, streak - 1));
    const base = 587.33 * Math.pow(2, step / 12);
    this.playTone(base, base * 1.04, 0.085, 'triangle', 0.17, now);
    this.playTone(base * 1.25, base * 1.29, 0.1, 'sine', 0.15, now + 0.04);
    if (multiplier >= 3) {
      this.playTone(base * 1.5, base * 1.55, 0.13, 'triangle', 0.16, now + 0.08);
    }
    if (multiplier >= 4) {
      this.playTone(base * 2.0, base * 2.04, 0.15, 'sine', 0.13, now + 0.12);
    }
  }

  public playGuardWhistle(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Authentic dual-trill security pea-whistle
    this.playTone(2680, 2940, 0.14, 'sine', 0.16, now);
    this.playTone(2860, 2580, 0.16, 'sine', 0.15, now + 0.16);
    this.playTone(2780, 3020, 0.12, 'triangle', 0.08, now + 0.04);
    this.playNoise(0.28, 3200, 2800, 'bandpass', 0.055, now);
    // Energetic K9 police dog double-bark right behind the runner!
    this.playFilteredTone(420, 210, 0.09, 'sawtooth', 1400, 0.14, now + 0.34);
    this.playFilteredTone(480, 230, 0.1, 'sawtooth', 1550, 0.15, now + 0.48);
  }

  public playPogoLaunch(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Bouncy spring coil boing + high-altitude air launch
    this.playTone(165, 980, 0.28, 'triangle', 0.24, now);
    this.playTone(290, 1460, 0.26, 'sine', 0.16, now + 0.03);
    this.playNoise(0.22, 1100, 3200, 'bandpass', 0.1, now);
  }

  public playMysteryBox(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, idx) => {
      this.playTone(f, f * 1.02, idx === 4 ? 0.3 : 0.09, 'triangle', 0.18, now + idx * 0.052);
      this.playTone(f * 1.5, f * 1.52, 0.08, 'sine', 0.08, now + idx * 0.052 + 0.015);
    });
  }

  public playWordLetter(completed: boolean): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (completed) {
      const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
      notes.forEach((f, idx) => {
        this.playTone(f, f * 1.02, idx === 4 ? 0.34 : 0.1, 'triangle', 0.2, now + idx * 0.055);
      });
    } else {
      this.playTone(740, 1110, 0.12, 'triangle', 0.18, now);
      this.playTone(1110, 1480, 0.16, 'sine', 0.14, now + 0.055);
    }
  }

  public playHoverboardActivate(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Futuristic repulsor-board ignition sweep
    this.playTone(220, 880, 0.18, 'sawtooth', 0.12, now);
    this.playTone(440, 1320, 0.22, 'sine', 0.16, now + 0.03);
    this.playNoise(0.18, 1200, 3800, 'bandpass', 0.09, now);
  }

  public playGameOver(): void {
    if (!this.settings.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 392, 349.23, 261.63];
    notes.forEach((freq, i) => {
      this.playFilteredTone(freq, freq * 0.95, 0.23, 'sawtooth', 1200, 0.14, now + i * 0.15);
      this.playTone(freq * 0.5, freq * 0.48, 0.24, 'triangle', 0.1, now + i * 0.15);
    });
  }

  // === Low-level Web Audio primitives ===

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number,
    bus: 'sfx' | 'music' = 'sfx'
  ): void {
    const ctx = this.ctx;
    const dest = bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !dest) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  private playFilteredTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    cutoffHz: number,
    volume: number,
    startTime: number
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  private playNoise(
    duration: number,
    startFilterFreq: number,
    endFilterFreq: number,
    filterType: BiquadFilterType,
    volume: number,
    startTime: number,
    bus: 'sfx' | 'music' = 'sfx'
  ): void {
    const ctx = this.ctx;
    const dest = bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !this.noiseBuffer || !dest) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, startFilterFreq), startTime);
    if (Math.abs(endFilterFreq - startFilterFreq) > 10) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFilterFreq), startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + duration + 0.025);
  }
}
