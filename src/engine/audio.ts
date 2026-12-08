/**
 * Zero-dependency procedural Web Audio API cinematic synthesizer.
 * Generates emotional chord pads (Fmaj7 -> G6 -> Em7 -> Am),
 * delicate music-box arpeggios, stereo algorithmic reverb + delay,
 * and phase-accurate dynamic SFX.
 */

const CHORD_PROGRESSION: number[][] = [
  // Fmaj7: F3, A3, C4, E4, A4
  [174.61, 220.0, 261.63, 329.63, 440.0],
  // G6: G3, B3, D4, E4, B4
  [196.0, 246.94, 293.66, 329.63, 493.88],
  // Em7: E3, G3, B3, D4, G4
  [164.81, 196.0, 246.94, 293.66, 392.0],
  // Am9: A2, E3, A3, B3, C4, E4
  [110.0, 164.81, 220.0, 246.94, 261.63, 329.63],
];

const CHIME_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1174.66, 1318.51];

export class CelestialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private holdOsc: OscillatorNode | null = null;
  private holdGain: GainNode | null = null;

  private orbitOscA: OscillatorNode | null = null;
  private orbitOscB: OscillatorNode | null = null;
  private orbitGain: GainNode | null = null;

  private chordTimer = 0;
  private chordIndex = 0;
  private musicBoxTimer = 0;
  private heartbeatTimer = 0;
  private muted = false;
  private unlocked = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.unlocked = true;
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.015;
      compressor.release.value = 0.25;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.78;
      master.connect(compressor);
      compressor.connect(ctx.destination);
      this.masterGain = master;

      const dry = ctx.createGain();
      dry.gain.value = 0.72;
      dry.connect(master);
      this.dryBus = dry;

      // Algorithmic stereo shimmer reverb (2.8s tail)
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createReverbImpulse(ctx, 2.8, 2.4);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.56;
      convolver.connect(reverbGain);
      reverbGain.connect(master);

      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.85;
      reverbSend.connect(convolver);
      this.reverbSend = reverbSend;

      // Dreamy filtered echo delay
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.42;
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 2100;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.34;
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.32;

      const delaySend = ctx.createGain();
      delaySend.gain.value = 0.65;
      delaySend.connect(delay);
      delay.connect(delayFilter);
      delayFilter.connect(feedback);
      feedback.connect(delay);
      delayFilter.connect(delayWet);
      delayWet.connect(master);
      this.delaySend = delaySend;

      // Shared white noise buffer for storms, shatters & swells
      this.noiseBuffer = this.createNoiseBuffer(ctx, 2.5);
      this.unlocked = true;
    } catch {
      // Gracefully ignore if browser blocks audio context
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.78, now, 0.08);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createReverbImpulse(ctx: AudioContext, duration: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env;
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /** Rising harmonic shimmer while holding Phase 0 star ring */
  public updateHoldShimmer(progress: number): void {
    if (!this.ctx || !this.reverbSend || !this.dryBus) return;
    const now = this.ctx.currentTime;

    if (progress <= 0.005) {
      if (this.holdGain) {
        this.holdGain.gain.setTargetAtTime(0.0001, now, 0.08);
      }
      return;
    }

    if (!this.holdOsc || !this.holdGain) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(this.dryBus);
      gain.connect(this.reverbSend);
      osc.start();
      this.holdOsc = osc;
      this.holdGain = gain;
    }

    const freq = 220 + progress * 330;
    this.holdOsc.frequency.setTargetAtTime(freq, now, 0.04);
    this.holdGain.gain.setTargetAtTime(0.06 + progress * 0.09, now, 0.05);
  }

  /** Warm cinematic bloom when the 2008 Sky unlocks */
  public playUniverseBloom(): void {
    this.init();
    if (!this.ctx || !this.reverbSend || !this.dryBus) return;
    this.updateHoldShimmer(0);

    const now = this.ctx.currentTime;
    const bloomNotes = [174.61, 261.63, 329.63, 440.0, 523.25];
    bloomNotes.forEach((freq, idx) => {
      this.triggerPadVoice(freq, now + idx * 0.09, 4.8, 0.075, 'triangle');
    });
    this.chordIndex = 0;
    this.chordTimer = 3.6;
    this.musicBoxTimer = 0.8;
  }

  /** Continuous musical sequencer ticked every animation frame */
  public tickMusic(dt: number, t: number, isShatteredFloat: boolean, orbitProgress: number): void {
    if (!this.unlocked || !this.ctx || t < 0) return;

    // 1. Orbital rising shimmer (Phase 2: 9s -> 16.4s)
    if (t >= 9.0 && t < 16.45) {
      this.updateOrbitShimmer(orbitProgress);
    } else if (this.orbitGain) {
      this.orbitGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }

    // 2. Quiet tense heartbeat during shattered suspension (24.1s -> 27.0s)
    if (isShatteredFloat) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.playHeartbeat();
        this.heartbeatTimer = 1.06;
      }
      return; // Pause lush chords while shattered
    }

    // 3. Emotional chord progression (Fmaj7 -> G6 -> Em7 -> Am9)
    this.chordTimer -= dt;
    if (this.chordTimer <= 0) {
      const chord = CHORD_PROGRESSION[this.chordIndex % CHORD_PROGRESSION.length];
      this.chordIndex++;
      const now = this.ctx.currentTime;
      const inStorm = t >= 20.0 && t < 24.0;
      const inGolden = t >= 27.5;
      const vol = inStorm ? 0.036 : inGolden ? 0.062 : 0.052;
      const dur = inStorm ? 3.2 : 4.8;

      chord.forEach((freq, i) => {
        const shifted = inGolden && i === chord.length - 1 ? freq * 2 : freq;
        this.triggerPadVoice(shifted, now + i * 0.05, dur, vol, i === 0 ? 'sine' : 'triangle');
      });
      this.chordTimer = inStorm ? 3.4 : 4.4;
    }

    // 4. Delicate Music Box notes
    this.musicBoxTimer -= dt;
    if (this.musicBoxTimer <= 0) {
      const chord = CHORD_PROGRESSION[(this.chordIndex + 3) % CHORD_PROGRESSION.length];
      const note = chord[Math.floor(Math.random() * chord.length)] * 2;
      const quietStorm = t >= 20.0 && t < 24.0;
      this.triggerMusicBoxNote(note, quietStorm ? 0.025 : 0.055);
      this.musicBoxTimer = quietStorm ? 1.15 : 0.65 + Math.random() * 0.55;
    }
  }

  private triggerPadVoice(
    freq: number,
    startTime: number,
    duration: number,
    volume: number,
    type: OscillatorType
  ): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    osc.detune.setValueAtTime((Math.random() - 0.5) * 8, startTime);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, startTime);
    filter.frequency.exponentialRampToValueAtTime(1650, startTime + duration * 0.4);
    filter.frequency.exponentialRampToValueAtTime(680, startTime + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + duration * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.dryBus);
    gain.connect(this.reverbSend);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.08);
  }

  private triggerMusicBoxNote(freq: number, volume: number): void {
    if (!this.ctx || !this.reverbSend || !this.delaySend) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const overtone = this.ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);

    const overGain = this.ctx.createGain();
    overGain.gain.value = 0.16;

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(this.reverbSend);
    gain.connect(this.delaySend);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 2.0);
    overtone.stop(now + 2.0);
  }

  private updateOrbitShimmer(progress: number): void {
    if (!this.ctx || !this.reverbSend) return;
    const now = this.ctx.currentTime;

    if (!this.orbitOscA || !this.orbitOscB || !this.orbitGain) {
      const a = this.ctx.createOscillator();
      const b = this.ctx.createOscillator();
      a.type = 'sine';
      b.type = 'triangle';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.value = 0.0001;
      a.connect(filter);
      b.connect(filter);
      filter.connect(g);
      g.connect(this.reverbSend);
      a.start();
      b.start();
      this.orbitOscA = a;
      this.orbitOscB = b;
      this.orbitGain = g;
    }

    const baseFreq = 261.63 + progress * 392;
    this.orbitOscA.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.orbitOscB.frequency.setTargetAtTime(baseFreq * 1.498, now, 0.06);
    this.orbitGain.gain.setTargetAtTime(0.02 + progress * 0.085, now, 0.08);
  }

  /** Deep resonant bass-drop + crystal chime cascade at Full Moon Fusion (16.5s) */
  public playFusionDrop(): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend || !this.delaySend) return;
    const now = this.ctx.currentTime;

    // Resonant sub-bass drop
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 1.65);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.36, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
    sub.connect(subGain);
    subGain.connect(this.dryBus);
    subGain.connect(this.reverbSend);
    sub.start(now);
    sub.stop(now + 2.5);

    // Radiant crystal chime cascade
    const chimes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    chimes.forEach((f, i) => {
      const t0 = now + i * 0.065;
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.095, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
      osc.connect(g);
      g.connect(this.reverbSend!);
      g.connect(this.delaySend!);
      osc.start(t0);
      osc.stop(t0 + 2.7);
    });
  }

  /** Low-frequency storm impact rumble (plus crystalline shatter on massive comet) */
  public playMeteorImpact(isMassive = false): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Filtered low-frequency rumble
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isMassive ? 360 : 240, now);
    filter.frequency.exponentialRampToValueAtTime(48, now + (isMassive ? 1.5 : 0.65));

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isMassive ? 0.42 : 0.19, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (isMassive ? 1.7 : 0.72));

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.dryBus);
    gain.connect(this.reverbSend);
    noise.start(now);
    noise.stop(now + (isMassive ? 1.8 : 0.8));

    // Sub punch
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isMassive ? 95 : 82, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + (isMassive ? 0.9 : 0.35));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(isMassive ? 0.34 : 0.16, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + (isMassive ? 1.1 : 0.4));
    thud.connect(tg);
    tg.connect(this.dryBus);
    thud.start(now);
    thud.stop(now + (isMassive ? 1.15 : 0.45));

    // Glass-like celestial fracture shimmer on massive shattering comet
    if (isMassive) {
      const shardsFreq = [1480, 1760, 2110, 2640, 3120];
      shardsFreq.forEach((f, idx) => {
        const osc = this.ctx!.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + idx * 0.03);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.9);
        const sg = this.ctx!.createGain();
        sg.gain.setValueAtTime(0.04, now + idx * 0.03);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
        osc.connect(sg);
        sg.connect(this.reverbSend!);
        osc.start(now + idx * 0.03);
        osc.stop(now + 1.15);
      });
    }
  }

  /** Tense quiet heartbeat while moon shards float apart */
  public playHeartbeat(): void {
    if (!this.ctx || !this.dryBus) return;
    const now = this.ctx.currentTime;
    [0, 0.24].forEach((offset, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 58 : 49, now + offset);
      osc.frequency.exponentialRampToValueAtTime(32, now + offset + 0.18);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.19 : 0.12, now + offset + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.24);
      osc.connect(g);
      g.connect(this.dryBus!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.28);
    });
  }

  /** Magical reverse-reverb golden swell as Kintsugi core ignites (27s) */
  public playKintsugiSwell(): void {
    if (!this.ctx || !this.reverbSend || !this.dryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Reverse-envelope airy noise swell
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 2.1);
    filter.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 2.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.45);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.reverbSend);
    noise.start(now);
    noise.stop(now + 2.5);

    // Rising golden fifth harmony
    [220, 329.63, 440, 659.25].forEach((freq) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const og = this.ctx!.createGain();
      og.gain.setValueAtTime(0.0005, now);
      og.gain.exponentialRampToValueAtTime(0.055, now + 2.1);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);
      osc.connect(og);
      og.connect(this.reverbSend!);
      osc.start(now);
      osc.stop(now + 3.7);
    });
  }

  /** Golden bell snap with rich harmonic overtone when each lunar fragment returns home */
  public playGoldSnap(index: number): void {
    if (!this.ctx || !this.reverbSend || !this.delaySend) return;
    const now = this.ctx.currentTime;
    const freq = CHIME_SCALE[index % CHIME_SCALE.length];

    // Fundamental + octave-fifth bell harmonic
    [1, 2.003].forEach((mult, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq * mult, now);

      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.075 : 0.028, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + (i === 0 ? 1.85 : 0.95));

      osc.connect(g);
      g.connect(this.reverbSend!);
      if (i === 0) g.connect(this.delaySend!);
      osc.start(now);
      osc.stop(now + 1.9);
    });
  }

  /** Soft crystalline wind-chime sparkle when meteors turn into fireflies & lanterns */
  public playShieldChime(): void {
    if (!this.ctx || !this.reverbSend || !this.delaySend) return;
    const now = this.ctx.currentTime;
    const baseIdx = Math.floor(Math.random() * (CHIME_SCALE.length - 2));
    [0, 1, 2].forEach((step) => {
      const freq = CHIME_SCALE[(baseIdx + step) % CHIME_SCALE.length] * (step === 2 ? 1.5 : 1);
      const t0 = now + step * 0.055;
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.048, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
      osc.connect(g);
      g.connect(this.reverbSend!);
      g.connect(this.delaySend!);
      osc.start(t0);
      osc.stop(t0 + 1.5);
    });
  }

  /** Rising pentatonic harp arpeggio when launching a personalized Wish Lantern */
  public playWishLanternChime(): void {
    if (!this.ctx || !this.reverbSend || !this.delaySend) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.075;
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.044, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
      osc.connect(g);
      g.connect(this.reverbSend!);
      g.connect(this.delaySend!);
      osc.start(t0);
      osc.stop(t0 + 1.85);
    });
  }

  /** Delicate single pentatonic water-drop harp pluck when gliding across the mirror ocean */
  public playOceanRippleChime(normalizedX: number): void {
    if (!this.ctx || !this.reverbSend) return;
    const now = this.ctx.currentTime;
    const idx = Math.max(0, Math.min(CHIME_SCALE.length - 1, Math.floor(normalizedX * CHIME_SCALE.length)));
    const freq = CHIME_SCALE[idx];
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.024, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
    osc.connect(g);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 1.2);
  }

  /** Luminous high crystalline shimmer on the 16.4s Eclipse Diamond-Ring beat */
  public playDiamondRingShimmer(): void {
    if (!this.ctx || !this.reverbSend) return;
    const now = this.ctx.currentTime;
    [1046.5, 1318.51, 1567.98, 2093.0].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.04);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.04);
      g.gain.linearRampToValueAtTime(0.032, now + i * 0.04 + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.04 + 1.4);
      osc.connect(g);
      g.connect(this.reverbSend!);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 1.45);
    });
  }

  public dispose(): void {
    try {
      this.holdOsc?.stop();
      this.orbitOscA?.stop();
      this.orbitOscB?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
  }
}
