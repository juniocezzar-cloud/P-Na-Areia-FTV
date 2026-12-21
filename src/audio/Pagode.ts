/**
 * Playlist de pagode instrumental, composta pelo próprio jogo (sem gravações):
 * cavaquinho no telecoteco, pandeiro, surdo, tantã, tamborim, baixo e uma melodia de "assobio".
 * Cada faixa tem andamento, tom e harmonia próprios; troca de faixa a cada ~2 minutos.
 *
 * Também toca arquivos de áudio, se existirem em `assets/music/playlist.json`
 * (lista de { "titulo": "...", "arquivo": "nome.mp3" }). Use só músicas com direito de uso.
 */

export interface MusicPlayer {
  start(): void;
  stop(): void;
  /** Nome da faixa tocando agora (para mostrar no menu). */
  readonly nowPlaying: string | null;
  onTrackChange: (title: string | null) => void;
}

interface Track {
  title: string;
  bpm: number;
  /** Acordes: nota MIDI do baixo + notas do acorde (cavaquinho). Um acorde a cada 2 compassos de 2/4. */
  chords: Array<{ bass: number; notes: number[] }>;
  seed: number;
}

// Acordes em notas MIDI (região média do cavaquinho)
const C = (bass: number, ...notes: number[]) => ({ bass, notes });
const TRACKS: Track[] = [
  {
    title: "Fim de Tarde na Areia", bpm: 96, seed: 11,
    // C | Am7 | Dm7 | G7 | C | A7 | Dm7 | G7
    chords: [C(36, 64, 67, 72, 76), C(45, 64, 67, 69, 72), C(38, 65, 69, 72, 74), C(43, 65, 67, 71, 74),
      C(36, 64, 67, 72, 76), C(45, 64, 67, 69, 73), C(38, 65, 69, 72, 74), C(43, 65, 67, 71, 74)],
  },
  {
    title: "Roda de Quarta", bpm: 100, seed: 23,
    // Am | E7 | Am | A7 | Dm | Am | E7 | Am
    chords: [C(45, 64, 69, 72, 76), C(40, 64, 68, 71, 74), C(45, 64, 69, 72, 76), C(45, 64, 67, 69, 73),
      C(38, 65, 69, 74, 77), C(45, 64, 69, 72, 76), C(40, 64, 68, 71, 74), C(45, 64, 69, 72, 76)],
  },
  {
    title: "Saque Perfeito", bpm: 92, seed: 37,
    // F | D7 | Gm7 | C7 | Am7 | D7 | Gm7 | C7
    chords: [C(41, 65, 69, 72, 77), C(38, 66, 69, 72, 74), C(43, 65, 70, 74, 77), C(36, 64, 67, 70, 72),
      C(45, 64, 67, 69, 72), C(38, 66, 69, 72, 74), C(43, 65, 70, 74, 77), C(36, 64, 67, 70, 72)],
  },
  {
    title: "Pé na Areia", bpm: 98, seed: 51,
    // G | Em7 | Am7 | D7 | Bm7 | E7 | Am7 | D7
    chords: [C(43, 67, 71, 74, 79), C(40, 67, 71, 74, 76), C(45, 67, 69, 72, 76), C(38, 66, 69, 72, 74),
      C(47, 66, 69, 71, 74), C(40, 64, 68, 71, 74), C(45, 67, 69, 72, 76), C(38, 66, 69, 72, 74)],
  },
];

/** Telecoteco do cavaquinho em 16 semicolcheias (2 compassos de 2/4). */
const TELECOTECO = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1];
/** Tamborim (desenho clássico), mais discreto. */
const TAMBORIM = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0];
/** Ritmo da melodia: onde o "assobio" toca (frase de 2 acordes = 32 passos). */
const MELODY_RHYTHM = [
  0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0,
  0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0,
];

export class PagodeMusic implements MusicPlayer {
  private out: GainNode;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private trackIdx: number;
  private loopsLeft = 0;
  private melody: number[] = [];
  nowPlaying: string | null = null;
  onTrackChange: (title: string | null) => void = () => {};

  constructor(private ctx: AudioContext, bus: AudioNode, private noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    // um pouco de "sala": eco curtinho, para não soar seco demais
    const delay = ctx.createDelay(); delay.delayTime.value = 0.11;
    const fb = ctx.createGain(); fb.gain.value = 0.18;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    this.out.connect(bus);
    this.out.connect(delay); delay.connect(fb).connect(delay); delay.connect(wet).connect(bus);
    this.trackIdx = Math.floor(Math.random() * TRACKS.length);
  }

  start(): void {
    if (this.timer !== null) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.setTargetAtTime(1, t, 0.5);
    this.nextTime = t + 0.1;
    this.loadTrack(this.trackIdx);
    this.timer = window.setInterval(() => this.schedule(), 80);
  }

  stop(): void {
    if (this.timer === null) return;
    window.clearInterval(this.timer);
    this.timer = null;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    this.nowPlaying = null;
    this.onTrackChange(null);
  }

  private loadTrack(i: number): void {
    this.trackIdx = i % TRACKS.length;
    const tr = TRACKS[this.trackIdx];
    this.step = 0;
    // cada volta da harmonia dura 8 acordes × 2 compassos; ~2 minutos por faixa
    const loopSec = tr.chords.length * 16 * (60 / tr.bpm / 4);
    this.loopsLeft = Math.max(3, Math.round(120 / loopSec));
    this.melody = this.composeMelody(tr);
    this.nowPlaying = tr.title;
    this.onTrackChange(tr.title);
  }

  private get track(): Track {
    return TRACKS[this.trackIdx];
  }

  private schedule(): void {
    const sixteenth = 60 / this.track.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.35) {
      this.playStep(this.nextTime, sixteenth);
      this.nextTime += sixteenth;
      this.step++;
      if (this.step >= this.track.chords.length * 16) {
        this.step = 0;
        if (--this.loopsLeft <= 0) {
          // respiro de 1 compasso entre as faixas
          this.nextTime += sixteenth * 8;
          this.loadTrack(this.trackIdx + 1);
        }
      }
    }
  }

  private playStep(t: number, s16: number): void {
    const tr = this.track;
    const ci = Math.floor(this.step / 16);
    const st = this.step % 16; // posição dentro dos 2 compassos do acorde
    const beat = st % 4;       // semicolcheia dentro do tempo
    const chord = tr.chords[ci];
    const loopNo = this.loopsLeft;
    // swing leve do samba: semicolcheias 2 e 4 de cada tempo um tiquinho atrasadas
    const sw = beat === 1 || beat === 3 ? s16 * 0.08 : 0;
    const at = t + sw;

    // Surdo: 1º tempo abafado, 2º tempo aberto (resposta)
    if (st % 8 === 0) this.drum(at, 72, 52, 0.22, 0.35);
    if (st % 8 === 4) this.drum(at, 66, 44, 0.5, 0.6);
    // Tantã: desenho sincopado
    if (st === 3 || st === 6 || st === 11 || st === 14) this.drum(at, 120, 85, 0.16, 0.22);
    // Pandeiro: platinela em todas, mais forte no fim do tempo; grave no 1 e no 4 de cada tempo
    this.jingle(at, beat === 3 ? 0.09 : beat === 0 ? 0.045 : 0.06);
    if (beat === 0 || beat === 3) this.drum(at, 190, 120, 0.07, beat === 3 ? 0.16 : 0.09);
    // Tamborim discreto
    if (TAMBORIM[st]) this.click(at, 0.035);

    // Cavaquinho no telecoteco (sobe as cordas nos tempos fortes, desce nos fracos)
    if (TELECOTECO[st]) this.strum(at, chord.notes, st % 4 === 0 ? 0.05 : 0.038, st % 2 === 0);
    // Baixo: tônica, quinta e notas de passagem que levam ao próximo acorde
    const next = tr.chords[(ci + 1) % tr.chords.length].bass;
    if (st === 0) this.bass(at, chord.bass, s16 * 3.5, 0.28);
    if (st === 6) this.bass(at, chord.bass + 7, s16 * 1.5, 0.2);
    if (st === 8) this.bass(at, chord.bass + 12, s16 * 3, 0.22);
    if (st === 12) this.bass(at, chord.bass + 7, s16 * 2, 0.2);
    if (st === 14) this.bass(at, next + (next > chord.bass ? -1 : 1), s16 * 2, 0.2);

    // Melodia de "assobio": entra a partir da 2ª volta, em voltas alternadas
    if (loopNo % 2 === 0) {
      const m = this.melody[(ci % 2) * 16 + st + Math.floor(ci / 2) * 32];
      if (m) this.whistle(at, m, s16 * 2.6);
    }
  }

  /** Melodia simples a partir das notas de cada acorde, num desenho rítmico sincopado. */
  private composeMelody(tr: Track): number[] {
    let seed = tr.seed;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const out: number[] = [];
    for (let pair = 0; pair < tr.chords.length / 2; pair++) {
      let last = 76;
      for (let i = 0; i < 32; i++) {
        const chord = tr.chords[pair * 2 + (i < 16 ? 0 : 1)];
        if (!MELODY_RHYTHM[i]) { out.push(0); continue; }
        const tones = chord.notes.map((n) => n + 12).filter((n) => n >= 72 && n <= 88);
        // anda pouco: escolhe a nota do acorde mais perto da anterior, às vezes salta
        tones.sort((a, b) => Math.abs(a - last) - Math.abs(b - last));
        const pick = tones[rnd() < 0.7 ? 0 : Math.min(tones.length - 1, 1 + Math.floor(rnd() * 2))] ?? last;
        out.push(pick);
        last = pick;
      }
    }
    return out;
  }

  // ---------- Instrumentos ----------

  private drum(t: number, f0: number, f1: number, dur: number, gain: number): void {
    const o = this.ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private jingle(t: number, gain: number): void {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 7500; bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    src.connect(bp).connect(g).connect(this.out);
    src.start(t, Math.random() * 2); src.stop(t + 0.08);
  }

  private click(t: number, gain: number): void {
    const o = this.ctx.createOscillator(); o.type = "square"; o.frequency.value = 950;
    const bp = this.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1900; bp.Q.value = 2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(bp).connect(g).connect(this.out);
    o.start(t); o.stop(t + 0.05);
  }

  /** Cavaquinho: cordas beliscadas, uma após a outra (batida pra baixo ou pra cima). */
  private strum(t: number, notes: number[], gain: number, down: boolean): void {
    const order = down ? notes : [...notes].reverse();
    order.forEach((n, i) => {
      const at = t + i * 0.009;
      const f = 440 * Math.pow(2, (n - 69) / 12);
      const o = this.ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f;
      const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 2;
      lp.frequency.setValueAtTime(f * 6, at);
      lp.frequency.exponentialRampToValueAtTime(f * 1.5, at + 0.12);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(lp).connect(g).connect(this.out);
      o.start(at); o.stop(at + 0.18);
    });
  }

  private bass(t: number, midi: number, dur: number, gain: number): void {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(gain * 0.35, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700;
    for (const [type, mul, k] of [["triangle", 1, 1], ["sine", 2, 0.25]] as const) {
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f * mul;
      const og = this.ctx.createGain(); og.gain.value = k;
      o.connect(og).connect(lp);
      o.start(t); o.stop(t + dur + 0.02);
    }
    lp.connect(g).connect(this.out);
  }

  /** "Assobio"/flauta com vibrato suave. */
  private whistle(t: number, midi: number, dur: number): void {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const o = this.ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 5.5;
    const lg = this.ctx.createGain(); lg.gain.value = f * 0.008;
    lfo.connect(lg).connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.03);
    g.gain.setTargetAtTime(0.0001, t + dur * 0.7, dur * 0.2);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + dur + 0.2);
    lfo.start(t); lfo.stop(t + dur + 0.2);
  }
}

/** Playlist de arquivos de áudio (assets/music/playlist.json), tocados em sequência. */
export class FilePlaylist implements MusicPlayer {
  private audio = new Audio();
  private idx = 0;
  private playing = false;
  nowPlaying: string | null = null;
  onTrackChange: (title: string | null) => void = () => {};

  private constructor(ctx: AudioContext, bus: AudioNode, private list: Array<{ titulo: string; arquivo: string }>) {
    this.audio.preload = "auto";
    this.audio.crossOrigin = "anonymous";
    ctx.createMediaElementSource(this.audio).connect(bus);
    this.audio.addEventListener("ended", () => this.play(this.idx + 1));
    this.idx = Math.floor(Math.random() * list.length);
  }

  /** Carrega a lista, se existir. Sem lista (ou vazia), devolve null e o jogo usa o pagode gerado. */
  static async load(ctx: AudioContext, bus: AudioNode): Promise<FilePlaylist | null> {
    try {
      const r = await fetch("assets/music/playlist.json", { cache: "no-cache" });
      if (!r.ok) return null;
      const list = (await r.json()) as Array<{ titulo: string; arquivo: string }>;
      return Array.isArray(list) && list.length ? new FilePlaylist(ctx, bus, list) : null;
    } catch {
      return null;
    }
  }

  private play(i: number): void {
    this.idx = i % this.list.length;
    const item = this.list[this.idx];
    this.audio.src = `assets/music/${item.arquivo}`;
    void this.audio.play().catch(() => {});
    this.nowPlaying = item.titulo;
    this.onTrackChange(item.titulo);
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    if (this.audio.src && this.audio.paused && this.audio.currentTime > 0) {
      void this.audio.play().catch(() => {});
      this.nowPlaying = this.list[this.idx].titulo;
      this.onTrackChange(this.nowPlaying);
    } else this.play(this.idx);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.audio.pause();
    this.nowPlaying = null;
    this.onTrackChange(null);
  }
}
