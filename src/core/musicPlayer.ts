import type { BassStyle, CompiledSong, Hit, KitStyle, LeadStyle, PadStyle, PluckStyle } from './musicData';
import { Rng } from './rng';

/*
 * Turns the events of a compiled song into sound with Web Audio: a small drum kit, bass, pads, guitars,
 * plucked arpeggios and a lead, mixed through a shared reverb and a tempo-synced ping-pong delay. The
 * harmony is ducked on every kick so the beat stays clear.
 */

const mtof = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

interface KitVoicing {
  kickFrom: number;
  kickTo: number;
  kickSweep: number;
  kickDecay: number;
  kickPeak: number;
  kickClick: number;
  snareHz: number;
  snareDecay: number;
  snareLevel: number;
  toneHz: number;
  toneLevel: number;
  snareReverb: number;
  /** Gain the harmony drops to on a kick (1 = no ducking). */
  duck: number;
}

const KITS: Record<KitStyle, KitVoicing> = {
  rock: { kickFrom: 170, kickTo: 48, kickSweep: 0.09, kickDecay: 0.3, kickPeak: 0.7, kickClick: 0.32, snareHz: 2200, snareDecay: 0.17, snareLevel: 1.3, toneHz: 200, toneLevel: 0.6, snareReverb: 0.3, duck: 0.88 },
  electro: { kickFrom: 200, kickTo: 45, kickSweep: 0.07, kickDecay: 0.26, kickPeak: 0.72, kickClick: 0.4, snareHz: 1800, snareDecay: 0.2, snareLevel: 1.1, toneHz: 230, toneLevel: 0.45, snareReverb: 0.38, duck: 0.5 },
  soft: { kickFrom: 130, kickTo: 50, kickSweep: 0.12, kickDecay: 0.38, kickPeak: 0.6, kickClick: 0.18, snareHz: 1700, snareDecay: 0.24, snareLevel: 0.85, toneHz: 175, toneLevel: 0.48, snareReverb: 0.42, duck: 0.9 },
};

const newCurve = (length: number) => new Float32Array(length);
/** A Float32Array backed by a plain ArrayBuffer, which is what Web Audio accepts. */
type Curve = ReturnType<typeof newCurve>;

function distortionCurve(amount: number): Curve {
  const n = 2048;
  const curve = newCurve(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
  }
  return curve;
}

/** A hall-like stereo impulse response: decaying noise that gets darker as it fades. */
export function makeImpulse(ctx: BaseAudioContext, seconds = 2.1): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  const rng = new Rng(7);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let low = 0;
    const pre = Math.floor(rate * 0.012);
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / (len - pre);
      const decay = Math.pow(1 - t, 2.6);
      const white = rng.next() * 2 - 1;
      const k = 0.65 - 0.5 * t;
      low += k * (white - low);
      data[i] = low * decay * 1.6;
    }
  }
  return buf;
}

export interface PlayerOptions {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
  impulse: AudioBuffer;
  /** Where the mixed music goes. */
  dest: AudioNode;
  seed?: number;
}

export class MusicPlayer {
  /** The mixed music; fade this to fade the song. */
  readonly out: GainNode;
  /** When set, only these instruments are played (used to balance the mix). */
  only: ReadonlySet<string> | null = null;
  private readonly ctx: BaseAudioContext;
  private readonly noise: AudioBuffer;
  private readonly mix: GainNode;
  private readonly drumBus: GainNode;
  private readonly bassBus: GainNode;
  private readonly harmBus: GainNode;
  private readonly duckGain: GainNode;
  private readonly fxBus: GainNode;
  private readonly reverbSend: GainNode;
  private readonly delaySend: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly rng: Rng;
  private readonly nodes: AudioNode[] = [];
  private readonly drive = distortionCurve(60);
  private readonly soft = distortionCurve(6);
  private duckDepth = 0.88;
  private disposed = false;

  constructor(opts: PlayerOptions) {
    const ctx = opts.ctx;
    this.ctx = ctx;
    this.noise = opts.noise;
    this.rng = new Rng(opts.seed ?? 99);
    const make = <T extends AudioNode>(node: T): T => {
      this.nodes.push(node);
      return node;
    };

    this.out = make(ctx.createGain());
    this.out.connect(opts.dest);
    // Bus compression glues the instruments together and keeps the kick and crash transients in check.
    const comp = make(ctx.createDynamicsCompressor());
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    comp.connect(this.out);
    this.mix = make(ctx.createGain());
    this.mix.connect(comp);
    this.drumBus = make(ctx.createGain());
    this.bassBus = make(ctx.createGain());
    this.harmBus = make(ctx.createGain());
    this.duckGain = make(ctx.createGain());
    this.fxBus = make(ctx.createGain());
    this.drumBus.gain.value = 1;
    this.bassBus.gain.value = 0.38;
    this.harmBus.gain.value = 1;
    this.fxBus.gain.value = 1;
    this.drumBus.connect(this.mix);
    this.bassBus.connect(this.mix);
    this.harmBus.connect(this.duckGain);
    this.duckGain.connect(this.mix);
    this.fxBus.connect(this.mix);

    this.reverbSend = make(ctx.createGain());
    const convolver = make(ctx.createConvolver());
    convolver.buffer = opts.impulse;
    const reverbReturn = make(ctx.createGain());
    reverbReturn.gain.value = 0.55;
    this.reverbSend.connect(convolver);
    convolver.connect(reverbReturn);
    reverbReturn.connect(this.mix);

    // Ping-pong delay: left and right taps feed each other through a darkening filter.
    this.delaySend = make(ctx.createGain());
    this.delayL = make(ctx.createDelay(1.5));
    this.delayR = make(ctx.createDelay(1.5));
    const feedback = make(ctx.createGain());
    feedback.gain.value = 0.36;
    const damp = make(ctx.createBiquadFilter());
    damp.type = 'lowpass';
    damp.frequency.value = 2600;
    const delayReturn = make(ctx.createGain());
    delayReturn.gain.value = 0.5;
    this.delaySend.connect(this.delayL);
    this.delayL.connect(this.delayR);
    this.delayR.connect(damp);
    damp.connect(feedback);
    feedback.connect(this.delayL);
    if (typeof ctx.createStereoPanner === 'function') {
      const panL = make(ctx.createStereoPanner());
      const panR = make(ctx.createStereoPanner());
      panL.pan.value = -0.6;
      panR.pan.value = 0.6;
      this.delayL.connect(panL);
      this.delayR.connect(panR);
      panL.connect(delayReturn);
      panR.connect(delayReturn);
    } else {
      this.delayL.connect(delayReturn);
      this.delayR.connect(delayReturn);
    }
    delayReturn.connect(this.mix);
  }

  /** Match the delay to the tempo (a dotted eighth note) and the ducking to the drum kit. */
  setSong(song: CompiledSong): void {
    const t = this.ctx.currentTime;
    const time = Math.min(1.4, song.stepSeconds * 3);
    this.delayL.delayTime.setValueAtTime(time, t);
    this.delayR.delayTime.setValueAtTime(time, t);
    this.duckDepth = KITS[song.def.kit].duck;
    this.out.gain.setValueAtTime(song.def.gain, t);
  }

  /** Play every hit that starts on one sixteenth note, at context time `time`. */
  playStep(song: CompiledSong, hits: readonly Hit[], time: number): void {
    if (this.disposed) return;
    const def = song.def;
    const sec = song.stepSeconds;
    for (const h of hits) {
      if (this.only && !this.only.has(h.inst)) continue;
      const vel = h.vel * (1 + (this.rng.next() - 0.5) * 0.12);
      const dur = h.steps * sec;
      switch (h.inst) {
        case 'kick':
          this.kick(time, vel, KITS[def.kit]);
          break;
        case 'snare':
          this.snare(time, vel, KITS[def.kit]);
          break;
        case 'clap':
          this.clap(time, vel);
          break;
        case 'hat':
          this.hat(time + (this.rng.next() - 0.5) * 0.006, vel, false);
          break;
        case 'openHat':
          this.hat(time, vel, true);
          break;
        case 'crash':
          this.crash(time, vel);
          break;
        case 'riser':
          this.riser(time, dur);
          break;
        case 'bass':
          this.bass(time, h.notes[0]!, dur, vel, def.bass);
          break;
        case 'pad':
          this.pad(time, h.notes, dur, vel, def.pad);
          break;
        case 'guitar':
          this.guitar(time + (this.rng.next() - 0.5) * 0.004, h.notes, dur, vel, h.mute === true);
          break;
        case 'pluck':
          this.pluck(time, h.notes[0]!, vel, def.pluck);
          break;
        case 'lead':
          this.lead(time, h.notes[0]!, dur, vel, def.lead);
          break;
      }
    }
  }

  /** Fade out and release everything after the effects have died away. */
  dispose(fade = 0.4): void {
    if (this.disposed) return;
    this.disposed = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => {
      for (const n of this.nodes) n.disconnect();
    }, (fade + 3) * 1000);
  }

  /* ------------------------------------------------------------- plumbing */

  private noiseNode(t: number, dur: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t, this.rng.next() * 0.8);
    src.stop(t + dur + 0.05);
    return src;
  }

  private send(from: AudioNode, to: GainNode, level: number): void {
    if (level <= 0) return;
    const g = this.ctx.createGain();
    g.gain.value = level;
    from.connect(g);
    g.connect(to);
  }

  /** A gain that rises to `peak` quickly and decays to silence over `decay` seconds. */
  private hitGain(t: number, peak: number, decay: number, attack = 0.003): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  /* ----------------------------------------------------------------- drums */

  private kick(t: number, vel: number, k: KitVoicing): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(k.kickFrom, t);
    o.frequency.exponentialRampToValueAtTime(k.kickTo, t + k.kickSweep);
    const g = this.hitGain(t, k.kickPeak * vel, k.kickDecay, 0.003);
    o.connect(g);
    g.connect(this.drumBus);
    o.start(t);
    o.stop(t + k.kickDecay + 0.05);

    const click = this.noiseNode(t, 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const cg = this.hitGain(t, k.kickClick * vel, 0.012, 0.001);
    click.connect(hp);
    hp.connect(cg);
    cg.connect(this.drumBus);

    // Duck the harmony so the kick punches through.
    const d = this.duckGain.gain;
    d.setValueAtTime(1, t);
    d.linearRampToValueAtTime(this.duckDepth, t + 0.008);
    d.linearRampToValueAtTime(1, t + 0.2);
  }

  private snare(t: number, vel: number, k: KitVoicing): void {
    const ctx = this.ctx;
    const n = this.noiseNode(t, k.snareDecay);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = k.snareHz;
    bp.Q.value = 0.7;
    const ng = this.hitGain(t, k.snareLevel * vel, k.snareDecay, 0.002);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(this.drumBus);
    this.send(ng, this.reverbSend, k.snareReverb);

    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(k.toneHz * 1.25, t);
    o.frequency.exponentialRampToValueAtTime(k.toneHz * 0.75, t + 0.08);
    const og = this.hitGain(t, k.toneLevel * vel, 0.1, 0.002);
    o.connect(og);
    og.connect(this.drumBus);
    o.start(t);
    o.stop(t + 0.15);
  }

  private clap(t: number, vel: number): void {
    const ctx = this.ctx;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1300;
    bp.Q.value = 0.8;
    const out = ctx.createGain();
    bp.connect(out);
    out.connect(this.drumBus);
    this.send(out, this.reverbSend, 0.4);
    [0, 0.011, 0.023].forEach((off, i) => {
      const n = this.noiseNode(t + off, 0.2);
      const g = this.hitGain(t + off, 1.1 * vel, i === 2 ? 0.16 : 0.02, 0.001);
      n.connect(g);
      g.connect(bp);
    });
  }

  private hat(t: number, vel: number, open: boolean): void {
    const ctx = this.ctx;
    const decay = open ? 0.26 : 0.04;
    const n = this.noiseNode(t, decay);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 5200 : 6500;
    const g = this.hitGain(t, (open ? 0.5 : 0.6) * vel, decay, 0.001);
    n.connect(hp);
    hp.connect(g);
    g.connect(this.drumBus);
  }

  private crash(t: number, vel: number): void {
    const ctx = this.ctx;
    const n = this.noiseNode(t, 1.8);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3800;
    const g = this.hitGain(t, 0.5 * vel, 1.7, 0.002);
    n.connect(hp);
    hp.connect(g);
    g.connect(this.fxBus);
    this.send(g, this.reverbSend, 0.35);
  }

  private riser(t: number, dur: number): void {
    const ctx = this.ctx;
    const n = this.noiseNode(t, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(8000, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0004, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + dur * 0.97);
    g.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.fxBus);
    this.send(g, this.reverbSend, 0.2);
  }

  /* ------------------------------------------------------------------ bass */

  private bass(t: number, note: number, dur: number, vel: number, style: BassStyle): void {
    const ctx = this.ctx;
    const f = mtof(note);
    const len = Math.max(0.08, dur * 0.92);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = style === 'synth' ? 4 : 2.5;
    const open = Math.max(500, f * (style === 'synth' ? 11 : 8));
    const closed = Math.max(220, f * (style === 'synth' ? 3 : 2.6));
    filter.frequency.setValueAtTime(open, t);
    filter.frequency.exponentialRampToValueAtTime(closed, t + (style === 'synth' ? 0.18 : 0.14));

    const g = ctx.createGain();
    const peak = 0.45 * vel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(peak * 0.6, t + Math.min(0.14, len));
    g.gain.setValueAtTime(peak * 0.6, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.07);

    const stop = t + len + 0.1;
    const add = (type: OscillatorType, freq: number, level: number, detune = 0): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const lg = ctx.createGain();
      lg.gain.value = level;
      o.connect(lg);
      lg.connect(filter);
      o.start(t);
      o.stop(stop);
    };
    if (style === 'synth') {
      add('sawtooth', f, 0.65, -9);
      add('sawtooth', f, 0.65, 9);
      add('square', f / 2, 0.25);
    } else {
      add('sawtooth', f, 0.9);
      add('sine', f, 0.4);
      add('sine', f / 2, 0.1);
    }
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.soft;
    filter.connect(shaper);
    shaper.connect(g);
    g.connect(this.bassBus);
  }

  /* ------------------------------------------------------------------- pad */

  private pad(t: number, notes: readonly number[], dur: number, vel: number, style: PadStyle): void {
    const ctx = this.ctx;
    const len = Math.max(0.3, dur);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    const cutoff = style === 'warm' ? 1300 : 2600;
    filter.frequency.setValueAtTime(cutoff * 0.35, t);
    filter.frequency.exponentialRampToValueAtTime(cutoff, t + 0.9);
    const g = ctx.createGain();
    const level = 0.42 * vel;
    const release = 0.9;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.45);
    g.gain.setValueAtTime(level, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + release);
    filter.connect(g);
    g.connect(this.harmBus);
    this.send(g, this.reverbSend, 0.5);

    const stop = t + len + release + 0.1;
    const perNote = 1 / notes.length;
    for (const note of notes) {
      const f = mtof(note);
      const voices: [OscillatorType, number, number][] =
        style === 'warm'
          ? [['sawtooth', -8, 1], ['sawtooth', 8, 1]]
          : [['triangle', -5, 1], ['triangle', 5, 1], ['sine', 0, 0.35]];
      for (const [type, detune, lvl] of voices) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = lvl < 1 && style === 'glass' ? f * 2 : f;
        o.detune.value = detune;
        const og = ctx.createGain();
        og.gain.value = perNote * lvl * 0.6;
        o.connect(og);
        og.connect(filter);
        o.start(t);
        o.stop(stop);
      }
    }
  }

  /* ---------------------------------------------------------------- guitar */

  private guitar(t: number, notes: readonly number[], dur: number, vel: number, muted: boolean): void {
    const ctx = this.ctx;
    const len = muted ? Math.min(0.12, Math.max(0.06, dur * 0.85)) : Math.max(0.15, dur * 0.95);
    const mix = ctx.createGain();
    mix.gain.value = 1 / Math.sqrt(notes.length + 1);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.drive;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = muted ? 2600 : 3600;
    lp.Q.value = 0.7;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    const g = ctx.createGain();
    const peak = (muted ? 1.1 : 0.12) * vel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.003);
    if (muted) {
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    } else {
      g.gain.exponentialRampToValueAtTime(peak * 0.65, t + 0.3);
      g.gain.setValueAtTime(peak * 0.65, t + len);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.12);
    }
    mix.connect(shaper);
    shaper.connect(lp);
    lp.connect(hp);
    hp.connect(g);
    g.connect(this.harmBus);
    this.send(g, this.reverbSend, 0.14);

    const stop = t + len + 0.2;
    notes.forEach((note, i) => {
      const f = mtof(note);
      for (const detune of i === 0 ? [-6, 7] : [0]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = detune;
        o.connect(mix);
        o.start(t);
        o.stop(stop);
      }
    });
  }

  /* -------------------------------------------------------- pluck and lead */

  private pluck(t: number, note: number, vel: number, style: PluckStyle): void {
    const ctx = this.ctx;
    const f = mtof(note);
    const g = ctx.createGain();
    g.connect(this.harmBus);
    this.send(g, this.delaySend, 0.5);
    this.send(g, this.reverbSend, 0.3);

    if (style === 'bell') {
      const decay = 1.1;
      [[1, 0.2, decay], [2.76, 0.1, 0.35]].forEach(([ratio, level, d]) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * ratio!;
        const og = this.hitGain(t, level! * vel, d!, 0.002);
        o.connect(og);
        og.connect(g);
        o.start(t);
        o.stop(t + d! + 0.1);
      });
      return;
    }

    const decay = style === 'pluck' ? 0.5 : 0.24;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = style === 'pluck' ? 1.2 : 3;
    const top = style === 'pluck' ? Math.min(4200, f * 7) : Math.min(7000, f * 10);
    filter.frequency.setValueAtTime(top, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(500, f * 2.2), t + decay * 0.6);
    const eg = this.hitGain(t, (style === 'pluck' ? 0.34 : 0.26) * vel, decay, 0.002);
    filter.connect(eg);
    eg.connect(g);
    const add = (type: OscillatorType, level: number, detune: number): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og);
      og.connect(filter);
      o.start(t);
      o.stop(t + decay + 0.1);
    };
    if (style === 'pluck') {
      add('triangle', 1, 0);
      add('sawtooth', 0.35, 4);
    } else {
      add('sawtooth', 0.7, -6);
      add('sawtooth', 0.7, 6);
    }
  }

  private lead(t: number, note: number, dur: number, vel: number, style: LeadStyle): void {
    const ctx = this.ctx;
    const f = mtof(note);
    const len = Math.max(0.1, dur * 0.96);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = style === 'square' ? 2600 : 3400;
    filter.Q.value = 0.8;
    const g = ctx.createGain();
    const peak = 0.22 * vel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
    g.gain.setValueAtTime(peak * 0.85, t + Math.max(0.05, len - 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.16);
    filter.connect(g);
    g.connect(this.harmBus);
    this.send(g, this.delaySend, 0.35);
    this.send(g, this.reverbSend, 0.3);

    // Vibrato that blooms after the attack.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.4;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(style === 'soft' ? 5 : 9, t + 0.35);
    lfo.connect(depth);
    const stop = t + len + 0.25;
    lfo.start(t);
    lfo.stop(stop);

    const voices: [OscillatorType, number, number][] =
      style === 'square'
        ? [['square', 0, 0.7], ['sawtooth', 7, 0.35]]
        : style === 'soft'
          ? [['triangle', 0, 1], ['sine', 0, 0.5]]
          : [['sawtooth', 0, 0.8], ['triangle', 6, 0.5]];
    for (const [type, detune, level] of voices) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      depth.connect(o.detune);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og);
      og.connect(filter);
      o.start(t);
      o.stop(stop);
    }
  }
}
