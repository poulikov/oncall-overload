export type SfxId =
  | "runbook"
  | "siphon"
  | "laser"
  | "strike"
  | "hotSwap"
  | "shoot" | "firewall" | "limiter" | "reject" | "diskFail" | "rebuild"
  | "dash" | "hit" | "hurt" | "pickup" | "levelup" | "boss" | "ui"
  | "win" | "lose" | "explosion";

const MUTE_KEY = "oncall.muted.v1";

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}
function writeMuted(v: boolean): void {
  try { localStorage.setItem(MUTE_KEY, v ? "1" : "0"); } catch { /* session only */ }
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastSfx: Partial<Record<SfxId, number>> = {};
  private musicTimer = 0;
  private musicStep = 0;
  private disposed = false;
  muted = readMuted();

  private readonly unlock = () => {
    this.ensureCtx();
  };

  constructor() {
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private ensureCtx(): AudioContext | null {
    if (this.disposed) return null;
    if (!this.ctx) {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.34;
        this.master.connect(this.ctx.destination);
        const length = this.ctx.sampleRate * 0.4;
        this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        let seed = 918273;
        for (let i = 0; i < length; i++) {
          seed = (seed * 16807) % 2147483647;
          data[i] = (seed / 2147483647) * 2 - 1;
        }
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    writeMuted(this.muted);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, gain: number, freq: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = 1.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(env).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }

  sfx(id: SfxId): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const throttle: Partial<Record<SfxId, number>> = {
      shoot: 0.065, hit: 0.05, pickup: 0.07, firewall: 0.25, limiter: 0.22, reject: 0.09,
    };
    const minGap = throttle[id] ?? 0.03;
    if (now - (this.lastSfx[id] ?? -10) < minGap) return;
    this.lastSfx[id] = now;

    switch (id) {
      case "shoot": this.tone("triangle", 720, 260, 0.075, 0.055); break;
      case "firewall":
        this.noise(0.34, 0.12, 480);
        this.tone("sawtooth", 130, 58, 0.3, 0.09);
        break;
      case "limiter": this.tone("sine", 340, 220, 0.22, 0.08); break;
      case "reject":
        this.tone("square", 510, 250, 0.09, 0.065);
        this.tone("square", 420, 210, 0.08, 0.05, 0.06);
        break;
      case "diskFail":
        this.noise(0.28, 0.22, 1900);
        this.tone("sawtooth", 310, 42, 0.3, 0.13);
        break;
      case "runbook":
        this.tone("sawtooth", 180, 48, 0.34, 0.11);
        this.tone("triangle", 520, 1240, 0.16, 0.07);
        this.noise(0.26, 0.14, 900);
        break;
      case "siphon":
        this.tone("sawtooth", 620, 310, 0.18, 0.045);
        break;
      case "laser": this.tone("sawtooth", 980, 160, 0.2, 0.065); this.tone("sine", 1500, 640, 0.14, 0.045); break;
      case "strike": this.tone("square", 290, 58, 0.22, 0.065); this.tone("triangle", 1180, 340, 0.13, 0.05); break;
      case "hotSwap": this.tone("square", 420, 980, 0.07, 0.06); this.tone("triangle", 1180, 1560, 0.09, 0.05, 0.035); break;
      case "rebuild":
        [330, 440, 660, 880].forEach((f, i) => this.tone("triangle", f, f * 1.06, 0.2, 0.08, i * 0.055));
        break;
      case "dash":
        this.noise(0.16, 0.1, 1200);
        this.tone("sine", 220, 780, 0.16, 0.1);
        break;
      case "hit": this.tone("triangle", 190, 95, 0.055, 0.04); break;
      case "hurt":
        this.tone("sawtooth", 150, 48, 0.24, 0.15);
        this.noise(0.18, 0.12, 220);
        break;
      case "pickup": this.tone("sine", 780, 1180, 0.075, 0.045); break;
      case "levelup":
        [523, 659, 784, 1046].forEach((f, i) => this.tone("triangle", f, f, 0.24, 0.1, i * 0.07));
        break;
      case "boss":
        this.tone("sawtooth", 92, 68, 0.75, 0.17);
        this.tone("square", 138, 100, 0.65, 0.08, 0.18);
        break;
      case "ui": this.tone("sine", 540, 690, 0.055, 0.06); break;
      case "win":
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone("triangle", f, f, 0.38, 0.11, i * 0.09));
        break;
      case "lose":
        [240, 205, 164, 98].forEach((f, i) => this.tone("sawtooth", f, f * 0.85, 0.34, 0.1, i * 0.13));
        break;
      case "explosion":
        this.noise(0.42, 0.26, 160);
        this.tone("sine", 95, 28, 0.4, 0.2);
        break;
    }
  }

  startMusic(): void {
    this.ensureCtx();
  }

  updateMusic(dt: number, intensity: number, active: boolean): void {
    if (!active || this.muted || !this.ctx || !this.master) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = intensity > 0.65 ? 0.19 : 0.24;
    const bass = [55, 55, 65.41, 49];
    const arp = [220, 261.63, 329.63, 392, 329.63, 261.63, 440, 392];
    const step = this.musicStep++;
    if (step % 2 === 0) {
      this.tone("triangle", bass[Math.floor(step / 8) % bass.length], 52, 0.2, 0.055);
    }
    if (intensity > 0.2 || step % 2 === 1) {
      const f = arp[step % arp.length] * (intensity > 0.8 && step % 4 === 3 ? 2 : 1);
      this.tone("sine", f, f * 0.99, 0.14, 0.018 + intensity * 0.016);
    }
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    if (this.ctx && this.ctx.state !== "closed") void this.ctx.close();
    this.ctx = null;
    this.master = null;
  }
}
