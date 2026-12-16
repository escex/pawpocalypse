import type { WeaponId } from '@pawpocalypse/shared';

type SoundName = 'click' | 'explosion' | 'bounce' | 'split' | 'splash' | 'meow' | 'meow_turn' | 'hurt' | 'death' | 'victory' | 'defeat' | 'ready' | 'join';

const SHOOT_SOUNDS: Record<WeaponId, string> = {
  zooka: 'shoot_zooka',
  yarn: 'shoot_yarn',
  hairball: 'shoot_hairball',
  laser: 'shoot_laser',
  catnip: 'shoot_catnip',
  clawshot: 'shoot_clawshot',
  tunatin: 'shoot_tunatin',
  mine: 'shoot_mine',
  merang: 'shoot_merang',
  drill: 'shoot_drill',
  grapple: 'shoot_grapple',
  cloud: 'shoot_cloud',
  barrage: 'shoot_barrage',
  napalm: 'shoot_napalm',
  vortex: 'shoot_vortex',
  cannon: 'shoot_cannon',
};

const MUSIC_BASS = [45, 0, 45, 0, 48, 0, 43, 0, 45, 0, 45, 0, 50, 0, 48, 0, 41, 0, 41, 0, 45, 0, 40, 0, 41, 0, 45, 0, 48, 0, 47, 0];
const MUSIC_LEAD = [
  72, 0, 76, 0, 79, 0, 76, 0, 74, 0, 0, 72, 0, 0, 69, 0, 72, 0, 0, 76, 79, 0, 81, 0, 79, 0, 76, 0, 72, 0, 0, 0,
];
const MUSIC_LEAD2 = [
  0, 0, 0, 0, 84, 0, 81, 0, 79, 0, 76, 0, 72, 0, 74, 0, 76, 0, 79, 0, 0, 84, 81, 0, 79, 0, 76, 0, 74, 0, 72, 0,
];

function midiToFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sfxVol = 0.8;
  private musicVol = 0.35;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicRunning = false;
  private unlocked = false;

  constructor(sfx = 0.8, music = 0.35) {
    this.sfxVol = sfx;
    this.musicVol = music;
  }

  setVolumes(sfx: number, music: number): void {
    this.sfxVol = Math.min(1, Math.max(0, sfx));
    this.musicVol = Math.min(1, Math.max(0, music));
    if (this.ctx && this.sfxGain && this.musicGain) {
      const t = this.ctx.currentTime;
      this.sfxGain.gain.setTargetAtTime(this.sfxVol, t, 0.03);
      this.musicGain.gain.setTargetAtTime(this.musicVol * 0.5, t, 0.05);
    }
  }

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        this.ctx = null;
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = 1;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol * 0.5;
      this.musicGain.connect(this.master);

      const length = Math.floor(this.ctx.sampleRate * 1.2);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    this.unlocked = true;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.startMusic();
  }

  startMusic(): void {
    if (!this.ctx || !this.unlocked || this.musicRunning) return;
    this.musicRunning = true;
    this.musicStep = 0;
    this.musicTimer = window.setInterval(() => this.musicTick(), 150);
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicRunning = false;
  }

  private musicTick(): void {
    if (!this.ctx || !this.musicGain) return;
    if (this.ctx.state !== 'running') return;
    const step = this.musicStep % 32;
    this.musicStep++;
    if (this.musicVol <= 0.001) return;
    const t = this.ctx.currentTime + 0.02;
    const bass = MUSIC_BASS[step];
    if (bass) {
      this.scheduleTone(midiToFreq(bass), 0.14, 'triangle', 0.12, this.musicGain, t);
      this.scheduleTone(midiToFreq(bass + 12), 0.1, 'square', 0.025, this.musicGain, t);
    }
    const lead = step < 16 ? MUSIC_LEAD[step] : MUSIC_LEAD2[step - 16];
    if (lead) {
      this.scheduleTone(midiToFreq(lead), 0.11, 'square', 0.04, this.musicGain, t);
      this.scheduleTone(midiToFreq(lead) * 2, 0.08, 'triangle', 0.025, this.musicGain, t);
    }
    if (step % 4 === 2 && this.noiseBuffer) {
      this.scheduleNoise(0.03, 0.02, 6000, 'highpass', this.musicGain, t);
    }
  }

  private scheduleTone(freq: number, dur: number, type: OscillatorType, gain: number, dest: AudioNode, when: number, freqEnd?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), when);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), when + dur);
    }
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), when + Math.min(0.015, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.03, dur));
    osc.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  private scheduleNoise(dur: number, gain: number, filterFreq: number, filterType: BiquadFilterType, dest: AudioNode, when: number, freqEnd?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, when);
    if (freqEnd !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(when, Math.random() * 0.15, Math.max(0.03, dur));
  }

  private sfxTone(freq: number, dur: number, type: OscillatorType, gain: number, freqEnd?: number, delay = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    this.scheduleTone(freq, dur, type, gain, this.sfxGain, this.ctx.currentTime + delay, freqEnd);
  }

  private sfxNoise(dur: number, gain: number, filterFreq: number, filterType: BiquadFilterType, delay = 0, freqEnd?: number): void {
    if (!this.ctx || !this.sfxGain) return;
    this.scheduleNoise(dur, gain, filterFreq, filterType, this.sfxGain, this.ctx.currentTime + delay, freqEnd);
  }

  click(): void {
    this.sfxTone(520, 0.055, 'square', 0.09, 700);
    this.sfxTone(780, 0.04, 'triangle', 0.05, 900, 0.03);
  }

  ready(): void {
    this.sfxTone(520, 0.08, 'square', 0.09);
    this.sfxTone(780, 0.12, 'square', 0.09, undefined, 0.08);
  }

  join(): void {
    this.sfxTone(440, 0.08, 'triangle', 0.1);
    this.sfxTone(660, 0.08, 'triangle', 0.1, undefined, 0.07);
    this.sfxTone(880, 0.12, 'triangle', 0.1, undefined, 0.14);
  }

  shoot(weapon: WeaponId): void {
    const name = SHOOT_SOUNDS[weapon] ?? 'shoot_zooka';
    switch (name) {
      case 'shoot_zooka':
        this.sfxNoise(0.34, 0.22, 1800, 'lowpass', 0, 180);
        this.sfxTone(190, 0.3, 'sawtooth', 0.12, 55);
        break;
      case 'shoot_yarn':
        this.sfxTone(320, 0.14, 'triangle', 0.16, 140);
        this.sfxNoise(0.1, 0.09, 1400, 'bandpass');
        break;
      case 'shoot_hairball':
        this.sfxNoise(0.2, 0.16, 700, 'bandpass', 0, 300);
        this.sfxTone(170, 0.18, 'sawtooth', 0.1, 80);
        break;
      case 'shoot_laser':
        this.sfxTone(1500, 0.26, 'sawtooth', 0.1, 260);
        this.sfxTone(2200, 0.14, 'square', 0.045, 900, 0.02);
        break;
      case 'shoot_catnip':
        this.sfxTone(860, 0.34, 'sine', 0.12, 320);
        this.sfxTone(640, 0.28, 'triangle', 0.07, 240, 0.1);
        break;
      case 'shoot_clawshot':
        this.sfxNoise(0.16, 0.24, 2600, 'bandpass', 0, 700);
        this.sfxTone(420, 0.1, 'square', 0.1, 140);
        this.sfxNoise(0.08, 0.16, 1800, 'bandpass', 0.06, 500);
        break;
      case 'shoot_tunatin':
        this.sfxTone(520, 0.09, 'triangle', 0.15, 300);
        this.sfxTone(780, 0.16, 'triangle', 0.08, 620, 0.04);
        this.sfxNoise(0.07, 0.08, 2000, 'bandpass');
        break;
      case 'shoot_mine':
        this.sfxTone(260, 0.14, 'triangle', 0.12, 420);
        this.sfxTone(880, 0.06, 'square', 0.06, 880, 0.12);
        break;
      case 'shoot_merang':
        this.sfxNoise(0.3, 0.14, 500, 'bandpass', 0, 1600);
        this.sfxTone(300, 0.28, 'triangle', 0.09, 520);
        break;
      case 'shoot_drill':
        this.sfxNoise(0.45, 0.2, 320, 'lowpass', 0, 140);
        this.sfxTone(90, 0.42, 'sawtooth', 0.14, 60);
        this.sfxTone(180, 0.2, 'square', 0.05, 120);
        break;
      case 'shoot_grapple':
        this.sfxTone(260, 0.2, 'sawtooth', 0.1, 1400);
        this.sfxNoise(0.16, 0.1, 2400, 'bandpass', 0.04, 900);
        break;
      case 'shoot_cloud':
        this.sfxNoise(0.4, 0.14, 3200, 'highpass', 0, 1600);
        this.sfxTone(360, 0.3, 'sine', 0.07, 180);
        break;
      case 'shoot_barrage':
        for (let i = 0; i < 3; i++) this.sfxTone(900 - i * 120, 0.14, 'sine', 0.07, 380 - i * 60, i * 0.05);
        this.sfxNoise(0.2, 0.1, 1800, 'bandpass');
        break;
      case 'shoot_napalm':
        this.sfxNoise(0.36, 0.18, 1100, 'lowpass', 0, 200);
        this.sfxTone(160, 0.34, 'sawtooth', 0.12, 50);
        this.sfxTone(240, 0.2, 'triangle', 0.07, 120, 0.05);
        break;
      case 'shoot_vortex':
        this.sfxTone(520, 0.5, 'sawtooth', 0.09, 70);
        this.sfxTone(780, 0.5, 'triangle', 0.06, 110, 0.02);
        this.sfxNoise(0.4, 0.08, 700, 'lowpass', 0, 120);
        break;
      case 'shoot_cannon':
        this.sfxNoise(0.6, 0.3, 1400, 'lowpass', 0, 100);
        this.sfxTone(130, 0.55, 'sawtooth', 0.18, 38);
        this.sfxTone(65, 0.6, 'square', 0.1, 30, 0.03);
        break;
    }
  }

  explosion(intensity = 1): void {
    const scale = Math.min(1.5, Math.max(0.7, intensity));
    this.sfxNoise(0.55 * scale, 0.34, 900 * scale, 'lowpass', 0, 70);
    this.sfxNoise(0.18, 0.16, 2600, 'bandpass', 0, 500);
    this.sfxTone(95, 0.45 * scale, 'sine', 0.32, 34);
    this.sfxTone(150, 0.18, 'square', 0.07, 45);
  }

  bounce(): void {
    const p = 0.9 + Math.random() * 0.25;
    this.sfxTone(230 * p, 0.09, 'triangle', 0.1, 130 * p);
    this.sfxNoise(0.04, 0.05, 900, 'bandpass');
  }

  split(): void {
    this.sfxNoise(0.12, 0.14, 1200, 'bandpass', 0, 500);
    this.sfxTone(300, 0.07, 'square', 0.08, 420);
    this.sfxTone(360, 0.07, 'square', 0.07, 500, 0.05);
  }

  splash(): void {
    this.sfxNoise(0.45, 0.16, 1600, 'bandpass', 0, 500);
    this.sfxTone(250, 0.2, 'sine', 0.06, 90);
  }

  meowHurt(killed = false): void {
    const base = 560 * (0.85 + Math.random() * 0.3);
    this.sfxTone(base, 0.12, 'sawtooth', 0.09, base * 1.5);
    this.sfxTone(base * 1.5, 0.22, 'sawtooth', 0.08, base * 0.7, 0.1);
    if (killed) {
      this.sfxTone(base * 0.7, 0.3, 'triangle', 0.08, 140, 0.3);
    }
  }

  meowTurn(): void {
    const base = 420 + Math.random() * 60;
    this.sfxTone(base, 0.1, 'triangle', 0.1, base * 1.35);
    this.sfxTone(base * 1.35, 0.16, 'triangle', 0.09, base * 1.7, 0.09);
    this.sfxTone(base * 1.7, 0.12, 'triangle', 0.07, base * 1.2, 0.22);
  }

  hurtFall(): void {
    this.sfxTone(380, 0.16, 'sawtooth', 0.1, 160);
    this.sfxNoise(0.12, 0.1, 500, 'lowpass');
  }

  death(): void {
    this.sfxTone(500, 0.16, 'sawtooth', 0.1, 300);
    this.sfxTone(340, 0.18, 'sawtooth', 0.09, 170, 0.14);
    this.sfxTone(200, 0.32, 'triangle', 0.09, 70, 0.3);
    this.sfxNoise(0.18, 0.1, 600, 'lowpass', 0.05);
  }

  victory(): void {
    const notes = [72, 76, 79, 84, 79, 84];
    notes.forEach((n, i) => this.sfxTone(midiToFreq(n), i === notes.length - 1 ? 0.5 : 0.16, 'square', 0.11, undefined, i * 0.13));
    this.sfxTone(midiToFreq(48), 0.8, 'triangle', 0.12, undefined, 0.1);
  }

  defeat(): void {
    const notes = [67, 63, 60, 55, 48];
    notes.forEach((n, i) => this.sfxTone(midiToFreq(n), i === notes.length - 1 ? 0.55 : 0.2, 'sawtooth', 0.09, undefined, i * 0.17));
  }

  roundUp(): void {
    const notes = [72, 76, 79, 84];
    notes.forEach((n, i) => this.sfxTone(midiToFreq(n), 0.12, 'square', 0.1, undefined, i * 0.09));
    this.sfxTone(midiToFreq(48), 0.35, 'triangle', 0.1, undefined, 0.05);
  }

  collapse(): void {
    this.sfxNoise(0.55, 0.24, 260, 'lowpass', 0, 70);
    this.sfxTone(75, 0.45, 'sawtooth', 0.12, 36);
    this.sfxNoise(0.2, 0.12, 900, 'bandpass', 0.1, 300);
  }

  propBreak(): void {
    this.sfxNoise(0.16, 0.18, 1300, 'bandpass', 0, 400);
    this.sfxTone(180, 0.12, 'square', 0.08, 90);
  }

  fireBurst(): void {
    this.sfxNoise(0.5, 0.2, 900, 'bandpass', 0, 2200);
    this.sfxTone(120, 0.35, 'sawtooth', 0.1, 50);
  }

  cloudHiss(): void {
    this.sfxNoise(0.5, 0.16, 2800, 'highpass', 0, 900);
    this.sfxTone(300, 0.35, 'sine', 0.06, 140);
  }

  ragdollThud(): void {
    this.sfxTone(110, 0.12, 'sine', 0.14, 55);
    this.sfxNoise(0.08, 0.08, 500, 'lowpass');
  }

  beep(): void {
    this.sfxTone(980, 0.07, 'square', 0.07, 980);
    this.sfxTone(980, 0.07, 'square', 0.07, 980, 0.13);
  }

  play(name: SoundName): void {
    switch (name) {
      case 'click':
        this.click();
        break;
      case 'explosion':
        this.explosion(1);
        break;
      case 'bounce':
        this.bounce();
        break;
      case 'split':
        this.split();
        break;
      case 'splash':
        this.splash();
        break;
      case 'meow':
      case 'hurt':
        this.meowHurt(false);
        break;
      case 'meow_turn':
        this.meowTurn();
        break;
      case 'death':
        this.death();
        break;
      case 'victory':
        this.victory();
        break;
      case 'defeat':
        this.defeat();
        break;
      case 'ready':
        this.ready();
        break;
      case 'join':
        this.join();
        break;
    }
  }
}
