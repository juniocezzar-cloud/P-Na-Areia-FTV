import type { BodyPart } from "../player/PlayerState";

/**
 * Sons do jogo, todos sintetizados na hora com a Web Audio API (sem arquivos de áudio):
 * batidas na bola por parte do corpo, bola na areia e na rede, apito do árbitro,
 * torcida (ambiente, comemoração, "uuuh") e uma música leve no menu.
 *
 * Navegadores (principalmente o Safari do iPhone) só liberam o áudio depois de um toque
 * na tela: `unlockOnGesture()` cria o contexto no primeiro toque ou tecla.
 */
export class SoundSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private crowdBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private ambienceGain: GainNode | null = null;
  private sfxOn = true;
  private musicOn = true;
  private wantMusic = false;
  private ambienceLevel = 0;
  private quiet = false;
  private music: MenuMusic | null = null;

  unlockOnGesture(): void {
    const unlock = () => {
      this.ensure();
      if (this.ctx?.state === "suspended") void this.ctx.resume();
    };
    for (const ev of ["pointerdown", "touchend", "keydown"]) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private ensure(): void {
    if (this.ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    // Compressor leve: segura os picos (torcida + apito + chute juntos) no alto-falante do celular.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = this.bus(this.sfxOn ? 1 : 0);
    this.crowdBus = this.bus(this.sfxOn ? 1 : 0);
    this.musicBus = this.bus(this.musicOn ? 0.55 : 0);
    // 3 s de ruído branco reaproveitado por todos os sons
    const len = Math.floor(ctx.sampleRate * 3);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
    this.music = new MenuMusic(ctx, this.musicBus, this.noise);
    if (this.wantMusic && this.musicOn) this.music.start();
  }

  private bus(gain: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = gain;
    g.connect(this.master);
    return g;
  }

  // ---------- Preferências e estados ----------

  setEnabled(sfx: boolean, music: boolean): void {
    this.sfxOn = sfx;
    this.musicOn = music;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(sfx ? 1 : 0, t, 0.05);
    this.crowdBus.gain.setTargetAtTime(sfx ? 1 : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(music ? 0.55 : 0, t, 0.05);
    this.setMusic(this.wantMusic);
  }

  /** Música do menu. */
  setMusic(on: boolean): void {
    this.wantMusic = on;
    if (!this.music) return;
    if (on && this.musicOn) this.music.start();
    else this.music.stop();
  }

  /** Murmúrio da torcida: 0 desligado, 1 partida, ~0.4 menu. */
  setAmbience(level: number): void {
    this.ambienceLevel = level;
    if (this.ctx && this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(0.05 * level, this.ctx.currentTime, 0.4);
  }

  /** Partida de fundo do menu: só a torcida baixinha, sem batidas e apitos. */
  setQuiet(on: boolean): void {
    this.quiet = on;
  }

  // ---------- Efeitos ----------

  /** Contato com a bola. `speed` = velocidade de saída (m/s). */
  contact(part: BodyPart, speed: number): void {
    const ctx = this.live(); if (!ctx) return;
    const s = Math.min(1, speed / 20);
    const t = ctx.currentTime;
    // corpo do som (grave que cai) + "tapa" do couro (ruído filtrado curtinho)
    const p = {
      pe: { f0: 190, f1: 55, dur: 0.13, slap: 1800, slapGain: 0.9 },
      coxa: { f0: 150, f1: 60, dur: 0.12, slap: 1100, slapGain: 0.5 },
      peito: { f0: 120, f1: 55, dur: 0.16, slap: 700, slapGain: 0.35 },
      cabeca: { f0: 240, f1: 110, dur: 0.1, slap: 2200, slapGain: 0.7 },
    }[part];
    this.thump(t, p.f0, p.f1, p.dur, 0.45 + 0.55 * s);
    this.noiseHit(t, "bandpass", p.slap + 600 * s, 1.2, 0.045, (0.25 + 0.5 * s) * p.slapGain);
  }

  /** Bola caindo na areia. */
  sand(strength = 1): void {
    const ctx = this.live(); if (!ctx) return;
    const t = ctx.currentTime;
    this.thump(t, 95, 45, 0.12, 0.35 * strength);
    this.noiseHit(t, "lowpass", 520, 0.7, 0.22, 0.5 * strength);
  }

  /** Bola batendo na rede. */
  net(): void {
    const ctx = this.live(); if (!ctx) return;
    const t = ctx.currentTime;
    this.noiseHit(t, "bandpass", 2600, 2, 0.18, 0.35);
    for (let i = 1; i < 4; i++) this.noiseHit(t + i * 0.045, "bandpass", 3200 - i * 300, 3, 0.06, 0.18 / i);
    this.thump(t, 130, 80, 0.08, 0.2);
  }

  /** Apito do árbitro (apito de bolinha: dois tons com trinado). */
  whistle(kind: "curto" | "longo" | "duplo" = "curto"): void {
    const ctx = this.live(); if (!ctx) return;
    const t = ctx.currentTime;
    if (kind === "duplo") { this.whistleAt(t, 0.22); this.whistleAt(t + 0.32, 0.55); }
    else this.whistleAt(t, kind === "longo" ? 0.85 : 0.28);
  }

  /** Torcida comemorando (intensity 0..1). */
  cheer(intensity = 0.6): void {
    const ctx = this.ctx; if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const dur = 1.6 + intensity * 1.6;
    const peak = (this.quiet ? 0.12 : 0.35) * (0.5 + intensity);
    for (const [f, q, k] of [[650, 0.8, 1], [1300, 1.2, 0.7], [2600, 1.5, 0.35]] as const) {
      const src = this.noiseSource(t);
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak * k, t + 0.18);
      g.gain.setTargetAtTime(peak * k * 0.55, t + 0.4, 0.5);
      g.gain.setTargetAtTime(0.0001, t + dur * 0.6, dur * 0.25);
      src.connect(bp).connect(g).connect(this.crowdBus);
      src.stop(t + dur + 1);
    }
    // gritos soltos ("uhuu") por cima do barulho
    const n = Math.round(3 + intensity * 6);
    for (let i = 0; i < n; i++) this.shout(t + Math.random() * dur * 0.5, intensity);
  }

  /** "Uuuuh" da torcida num ataque bonito. */
  ooh(): void {
    const ctx = this.ctx; if (!ctx || ctx.state !== "running" || this.quiet) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(t);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 4;
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.linearRampToValueAtTime(520, t + 0.5);
    bp.frequency.linearRampToValueAtTime(330, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    src.connect(bp).connect(g).connect(this.crowdBus);
    src.stop(t + 1.5);
  }

  /** Vento do golpe (shark attack, chapa forte). */
  swoosh(): void {
    const ctx = this.live(); if (!ctx) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(t);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.exponentialRampToValueAtTime(3500, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.stop(t + 0.3);
  }

  /** Toque nos botões do menu. */
  click(): void {
    const ctx = this.ctx; if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "triangle";
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(1400, t + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + 0.1);
  }

  /** Vinheta de vitória ou derrota. */
  jingle(won: boolean): void {
    const ctx = this.ctx; if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime + 0.4;
    const notes = won ? [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63];
    const step = won ? 0.13 : 0.22;
    notes.forEach((f, i) => {
      const last = i === notes.length - 1;
      for (const [type, mul, gain] of [["triangle", 1, 0.22], ["sine", 2, 0.06]] as const) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * mul;
        const g = ctx.createGain();
        const t0 = t + i * step, d = last ? 0.9 : step * 1.6;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        o.connect(g).connect(this.sfxBus);
        o.start(t0); o.stop(t0 + d + 0.05);
      }
    });
  }

  // ---------- Peças ----------

  /** Contexto pronto para efeitos do jogo (nada na partida de fundo do menu). */
  private live(): AudioContext | null {
    if (!this.ctx || this.ctx.state !== "running" || this.quiet) return null;
    return this.ctx;
  }

  private noiseSource(t: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.start(t, Math.random() * 2);
    return src;
  }

  private thump(t: number, f0: number, f1: number, dur: number, gain: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, q: number, dur: number, gain: number): void {
    const ctx = this.ctx!;
    const src = this.noiseSource(t);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.stop(t + dur + 0.02);
  }

  private whistleAt(t: number, dur: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.setValueAtTime(0.16, t + dur - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.sfxBus);
    // trinado da bolinha dentro do apito: modula a frequência ~28 vezes por segundo
    const lfo = ctx.createOscillator(); lfo.frequency.value = 28;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 70;
    lfo.connect(lfoGain);
    for (const [f, k] of [[2850, 1], [3020, 0.6]] as const) {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
      lfoGain.connect(o.frequency);
      const og = ctx.createGain(); og.gain.value = k;
      o.connect(og).connect(g);
      o.start(t); o.stop(t + dur + 0.02);
    }
    lfo.start(t); lfo.stop(t + dur + 0.02);
    // sopro
    this.noiseHit(t, "highpass", 4000, 0.7, dur, 0.03);
  }

  private shout(t: number, intensity: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = "sawtooth";
    const f = 260 + Math.random() * 260;
    o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * (1.2 + Math.random() * 0.4), t + 0.25);
    o.frequency.linearRampToValueAtTime(f * 0.9, t + 0.6);
    const formant = ctx.createBiquadFilter(); formant.type = "bandpass"; formant.frequency.value = 800 + Math.random() * 500; formant.Q.value = 3;
    const g = ctx.createGain();
    const peak = (this.quiet ? 0.015 : 0.04) * (0.5 + intensity);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6 + Math.random() * 0.3);
    o.connect(formant).connect(g).connect(this.crowdBus);
    o.start(t); o.stop(t + 1);
  }

  /** Murmúrio contínuo da arquibancada, com ondas lentas de volume. */
  private startAmbience(): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "bandpass"; lp.frequency.value = 520; lp.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0.05 * this.ambienceLevel;
    const swell = ctx.createGain(); swell.gain.value = 1;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.35;
    lfo.connect(lfoG).connect(swell.gain);
    src.connect(lp).connect(swell).connect(g).connect(this.crowdBus);
    src.start(); lfo.start();
    this.ambienceGain = g;
  }
}

/**
 * Música do menu: um loop leve de bossa (baixo, acordes e chocalho), gerado nota a nota.
 * Agenda os compassos um pouco à frente do tempo atual, para não engasgar.
 */
class MenuMusic {
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private out: GainNode;
  private readonly bpm = 104;
  // Am7 – D7(9) – Gmaj7 – Cmaj7 – F#m7(b5) – B7 – Em7 – E7 (2 tempos cada, 16 colcheias por compasso)
  private readonly chords: number[][] = [
    [57, 60, 64, 67], [57, 60, 62, 66], [55, 59, 62, 66], [55, 59, 64, 67],
    [54, 57, 60, 64], [54, 59, 63, 66], [52, 55, 59, 62], [52, 56, 59, 62],
  ];
  private readonly bass = [45, 38, 43, 36, 42, 35, 40, 40];

  constructor(private ctx: AudioContext, bus: GainNode, private noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600;
    this.out.connect(lp).connect(bus);
  }

  start(): void {
    if (this.timer !== null) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(1, t, 0.4);
    this.nextTime = t + 0.1;
    this.step = 0;
    this.timer = window.setInterval(() => this.schedule(), 80);
  }

  stop(): void {
    if (this.timer === null) return;
    window.clearInterval(this.timer);
    this.timer = null;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
  }

  private schedule(): void {
    const eighth = 60 / this.bpm / 2;
    while (this.nextTime < this.ctx.currentTime + 0.35) {
      this.playStep(this.step, this.nextTime, eighth);
      this.nextTime += eighth;
      this.step = (this.step + 1) % (this.chords.length * 4);
    }
  }

  private playStep(step: number, t: number, eighth: number): void {
    const chordIdx = Math.floor(step / 4);
    const inChord = step % 4;
    const chord = this.chords[chordIdx];
    // baixo da bossa: tônica no 1, quinta no 3 (pontuado)
    if (inChord === 0) this.note(this.bass[chordIdx], t, eighth * 1.5, "triangle", 0.22);
    if (inChord === 3) this.note(this.bass[chordIdx] + 7, t, eighth * 0.9, "triangle", 0.16);
    // acordes em síncope (padrão do violão)
    const comp = [true, false, true, true][inChord] && !(chordIdx % 2 === 1 && inChord === 0);
    if (comp) for (const n of chord) this.note(n + 12, t, eighth * 0.8, "sine", 0.045);
    // chocalho em todas as colcheias, mais forte no contratempo
    this.shaker(t, inChord % 2 === 1 ? 0.07 : 0.035);
  }

  private note(midi: number, t: number, dur: number, type: OscillatorType, gain: number): void {
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private shaker(t: number, gain: number): void {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 6000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp).connect(g).connect(this.out);
    src.start(t, Math.random() * 2); src.stop(t + 0.06);
  }
}
