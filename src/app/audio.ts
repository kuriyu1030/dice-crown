/**
 * 効果音とBGM。すべて Web Audio でその場で合成する（音源ファイル・外部素材なし）。
 * 駒・ダイス・技・決着の音は、高さ・長さ・音色で聞き分けられるようにしている。
 */
export type Sfx =
  | 'select'
  | 'move'
  | 'step'
  | 'dice'
  | 'flip'
  | 'attack'
  | 'kill'
  | 'king'
  | 'tech'
  | 'record'
  | 'round'
  | 'turn'
  | 'forfeit'
  | 'win'
  | 'lose'
  | 'draw'
  | 'error';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private se: GainNode | null = null;
  private music: GainNode | null = null;
  private seVol = 0.7;
  private bgmVol = 0.25;
  private bgmOn = false;
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private nextBar = 0;
  private bar = 0;
  private noiseBuf: AudioBuffer | null = null;

  /** 利用者の操作の中で呼ぶ（自動再生の制限のため） */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.se = this.ctx.createGain();
      this.se.gain.value = this.seVol;
      this.se.connect(this.ctx.destination);
      this.music = this.ctx.createGain();
      this.music.gain.value = this.bgmVol * 0.5;
      this.music.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    if (this.bgmOn) this.startBgm();
  }

  setVolumes(se: number, bgm: number): void {
    this.seVol = se;
    this.bgmVol = bgm;
    if (this.ctx && this.se && this.music) {
      this.se.gain.setTargetAtTime(se, this.ctx.currentTime, 0.02);
      this.music.gain.setTargetAtTime(bgm * 0.5, this.ctx.currentTime, 0.05);
    }
    if (bgm <= 0) this.stopBgm();
    else if (this.bgmOn) this.startBgm();
  }

  /** BGMを流してよい画面かどうか（対局・遊び方の画面で true） */
  setBgmWanted(on: boolean): void {
    this.bgmOn = on;
    if (on) this.startBgm();
    else this.stopBgm();
  }

  private noise(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let x = 0x12345678;
      for (let i = 0; i < len; i++) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        data[i] = ((x >>> 0) / 0xffffffff) * 2 - 1;
      }
      this.noiseBuf = buf;
    }
    return this.noiseBuf;
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, glideTo?: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private knock(at: number, freq: number, vol: number, dur = 0.09): void {
    const ctx = this.ctx!;
    const buf = this.noise();
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(bp).connect(g).connect(this.se!);
    src.start(at, Math.random() * 0.2, dur + 0.02);
    this.tone(freq / 5.5, at, dur * 1.2, 'sine', vol * 0.6, this.se!);
  }

  play(kind: Sfx): void {
    if (!this.ctx || !this.se || this.seVol <= 0) return;
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.005;
    const se = this.se;
    switch (kind) {
      case 'select':
        this.tone(1320, t, 0.05, 'sine', 0.08, se);
        break;
      case 'turn':
        this.tone(880, t, 0.12, 'sine', 0.07, se);
        this.tone(1320, t + 0.06, 0.12, 'sine', 0.05, se);
        break;
      case 'move':
        this.knock(t, 1100, 0.9);
        break;
      case 'step':
        this.knock(t, 1500, 0.55, 0.06);
        break;
      case 'dice':
        for (let i = 0; i < 6; i++) this.knock(t + i * 0.045 + Math.random() * 0.02, 2200 + Math.random() * 900, 0.35 - i * 0.04, 0.04);
        break;
      case 'flip':
        this.tone(420, t, 0.22, 'triangle', 0.12, se, 980);
        this.knock(t + 0.2, 1800, 0.4, 0.05);
        break;
      case 'attack':
        this.knock(t, 700, 1.0, 0.12);
        this.tone(160, t, 0.18, 'sine', 0.35, se, 70);
        break;
      case 'kill':
        this.knock(t, 600, 1.0, 0.14);
        this.tone(200, t, 0.35, 'sine', 0.4, se, 55);
        this.tone(98, t + 0.05, 0.4, 'triangle', 0.12, se);
        break;
      case 'king':
        this.tone(130, t, 0.5, 'sine', 0.45, se, 60);
        this.knock(t, 520, 1.0, 0.18);
        this.tone(659, t + 0.05, 0.3, 'triangle', 0.08, se, 440);
        break;
      case 'tech':
        this.tone(784, t, 0.22, 'triangle', 0.12, se);
        this.tone(1175, t + 0.07, 0.26, 'triangle', 0.1, se);
        break;
      case 'record':
        [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, t + i * 0.06, 0.34, 'sine', 0.09, se));
        break;
      case 'round':
        this.tone(392, t, 0.9, 'sine', 0.14, se);
        this.tone(587, t + 0.02, 0.9, 'sine', 0.08, se);
        this.tone(784, t + 0.04, 0.7, 'sine', 0.05, se);
        break;
      case 'forfeit':
        this.tone(330, t, 0.22, 'triangle', 0.1, se, 220);
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, t + i * 0.1, 0.6, 'triangle', 0.12, se));
        this.tone(262, t, 1.2, 'sine', 0.12, se);
        break;
      case 'lose':
        [659, 587, 523, 440].forEach((f, i) => this.tone(f, t + i * 0.16, 0.5, 'sine', 0.11, se));
        break;
      case 'draw':
        [523, 587, 523].forEach((f, i) => this.tone(f, t + i * 0.14, 0.4, 'sine', 0.1, se));
        break;
      case 'error':
        this.tone(160, t, 0.14, 'square', 0.05, se);
        break;
    }
  }

  // ───── BGM: 落ち着いた五音音階のゆっくりした循環（その場で合成） ─────
  private startBgm(): void {
    if (!this.ctx || !this.music || this.bgmVol <= 0 || this.bgmTimer) return;
    this.nextBar = this.ctx.currentTime + 0.2;
    this.bgmTimer = setInterval(() => this.schedule(), 400);
    this.schedule();
  }
  private stopBgm(): void {
    if (this.bgmTimer) clearInterval(this.bgmTimer);
    this.bgmTimer = null;
  }
  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    const beat = 60 / 66;
    const barLen = beat * 4;
    // 進行: Am – F – C – G（各1小節）、旋律は五音音階からゆっくり選ぶ
    const chords = [
      [220, 261.6, 329.6],
      [174.6, 220, 261.6],
      [196, 261.6, 329.6],
      [196, 246.9, 293.7],
    ];
    const scale = [440, 493.9, 523.3, 587.3, 659.3, 784, 880];
    while (this.nextBar < ctx.currentTime + barLen * 1.5) {
      const t0 = this.nextBar;
      const chord = chords[this.bar % chords.length];
      for (const f of chord) this.pad(f, t0, barLen * 1.05);
      this.tone(chord[0] / 2, t0, barLen * 0.9, 'sine', 0.05, this.music);
      const seed = (this.bar * 2654435761) >>> 0;
      for (let i = 0; i < 4; i++) {
        if (((seed >>> (i * 3)) & 3) === 0) continue;
        const f = scale[((seed >>> (i * 5 + 2)) % scale.length) | 0];
        this.tone(f, t0 + i * beat + 0.01, beat * 1.6, 'triangle', 0.035, this.music);
      }
      this.nextBar += barLen;
      this.bar++;
    }
  }
  private pad(freq: number, at: number, dur: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    o.type = 'sawtooth';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.018, at + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, at + dur);
    o.connect(lp).connect(g).connect(this.music!);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}

export const audio = new AudioEngine();

export function vibrate(enabled: boolean, pattern: number | number[]): void {
  if (!enabled) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* 対応していない端末では何もしない */
  }
}
