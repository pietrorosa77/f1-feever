import type { CarModelId } from '../game/data';
import { clamp, lerp } from './math';
import { Rng } from './rng';

/*
 * Engine sound.
 *
 * An engine is a train of exhaust pulses (one per cylinder every two crank revolutions) that rings the
 * exhaust and the body. Looping buffers of that process are rendered once per car at three engine speeds
 * and cross-faded while the car runs; the playback rate sets the pitch. Throttle load opens a filter,
 * adds saturation and intake noise, and a small gearbox model supplies the rising revs and the dip at
 * every gear change.
 */

export interface EngineProfile {
  cylinders: number;
  idleRpm: number;
  redRpm: number;
  gears: number;
  /** Uneven firing (V8 burble, cammy idle): 0 smooth .. 1 lumpy. */
  lump: number;
  /** Harshness of the combustion crack in every pulse: 0 soft .. 1 raspy. */
  bite: number;
  /** Exhaust and body resonances: frequency (Hz), ring time (s), level. */
  body: readonly (readonly [freq: number, decay: number, level: number])[];
  /** Turbo / supercharger whistle level. */
  whine: number;
  /** Saturation at full throttle (growl). */
  drive: number;
  /** Loudness trim between cars. */
  level: number;
  seed: number;
}

export const ENGINE_PROFILES: Record<CarModelId, EngineProfile> = {
  // Open-wheel racer: a screaming high-revving V10.
  formula: { cylinders: 10, idleRpm: 1400, redRpm: 12500, gears: 7, lump: 0.02, bite: 0.9, body: [[200, 0.018, 0.7], [800, 0.008, 0.7], [2600, 0.004, 0.65]], whine: 0, drive: 0.22, level: 0.8, seed: 97 },
};

export const engineProfile = (model: CarModelId): EngineProfile => ENGINE_PROFILES[model];

/** Firing frequency (Hz) at a position between idle (0) and the redline (1). */
export function fireAt(p: EngineProfile, rpm: number): number {
  return (lerp(p.idleRpm, p.redRpm, rpm) / 60) * (p.cylinders / 2);
}

/* ------------------------------------------------------------------ gearbox */

const UPSHIFT_RPM = 0.94;
const DOWNSHIFT_RPM = 0.8;
const SHIFT_TIME = 0.16;
const LAUNCH_RPM = 0.55;
const RPM_RISE = 0.06;
const RPM_FALL = 0.11;

/**
 * Turns road speed and throttle into engine speed. `rpm` runs from 0 (idle) to 1 (redline), `load` is the
 * throttle with a gap at every gear change. `shifted` is +1 / -1 on the update that changed gear, else 0.
 */
export class Gearbox {
  gear = 1;
  rpm = 0;
  load = 0;
  shifted = 0;
  private shiftLeft = 0;

  constructor(readonly gears: number) {}

  update(speed: number, throttle: number, dt: number): void {
    const s = clamp(speed, 0, 1.12);
    const G = this.gears;
    // Revs the wheels would force in gear g; the top of gear g is reached at a speed of g / G.
    const wheel = (g: number): number => (s * G) / g;

    this.shifted = 0;
    this.shiftLeft = Math.max(0, this.shiftLeft - dt);
    if (this.shiftLeft === 0) {
      if (this.gear < G && wheel(this.gear) > UPSHIFT_RPM) {
        this.gear++;
        this.shifted = 1;
        this.shiftLeft = SHIFT_TIME;
      } else if (this.gear > 1 && wheel(this.gear - 1) < DOWNSHIFT_RPM) {
        this.gear--;
        this.shifted = -1;
        this.shiftLeft = SHIFT_TIME * 0.7;
      }
    }

    const target = this.targetRpm(s, throttle);
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt / (target > this.rpm ? RPM_RISE : RPM_FALL)));

    const loadTarget = this.shiftLeft > 0 ? 0 : throttle;
    this.load += (loadTarget - this.load) * (1 - Math.exp(-dt / (loadTarget > this.load ? 0.04 : 0.09)));
  }

  /** The revs the wheels force in the current gear; at a standstill the pedal sets them (clutch slip). */
  private targetRpm(s: number, throttle: number): number {
    let target = (s * this.gears) / this.gear;
    if (this.gear === 1) target = Math.max(target, throttle * LAUNCH_RPM * (1 - clamp(s / 0.08, 0, 1)));
    return clamp(target, 0, 1.04);
  }

  reset(): void {
    this.gear = 1;
    this.rpm = 0;
    this.load = 0;
    this.shifted = 0;
    this.shiftLeft = 0;
  }

  /**
   * Jump straight to the state of a car already running at this speed (for a voice created mid-race, e.g.
   * after the pause menu), instead of replaying the climb through the gears from a standstill.
   */
  sync(speed: number, throttle: number): void {
    const s = clamp(speed, 0, 1.12);
    let gear = 1;
    while (gear < this.gears && (s * this.gears) / gear > UPSHIFT_RPM) gear++;
    this.gear = gear;
    this.rpm = this.targetRpm(s, throttle);
    this.load = clamp(throttle, 0, 1);
    this.shifted = 0;
    this.shiftLeft = 0;
  }
}

/* ------------------------------------------------------------ loop synthesis */

/** The loops are rendered at these positions between idle and redline. */
export const LAYER_POINTS: readonly number[] = [0.05, 0.4, 0.85];
const LOOP_SECONDS = 0.45;
const AUDIBLE_RMS = 0.14;

const newSamples = (length: number) => new Float32Array(length);
/** A Float32Array backed by a plain ArrayBuffer, which is what Web Audio accepts. */
type Samples = ReturnType<typeof newSamples>;

export interface EngineLoop {
  data: Samples;
  /** Actual firing frequency of the loop at playback rate 1. */
  fire: number;
}

function normalise(buf: Float32Array, rms: number): void {
  let mean = 0;
  for (let i = 0; i < buf.length; i++) mean += buf[i]!;
  mean /= buf.length;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]! - mean;
    buf[i] = v;
    sum += v * v;
  }
  const cur = Math.sqrt(sum / buf.length);
  if (cur > 1e-9) {
    const k = rms / cur;
    for (let i = 0; i < buf.length; i++) buf[i] = buf[i]! * k;
  }
}

/** Two-pole resonator run twice around the loop, so the ring of the last pulse continues into the first. */
function resonate(src: Float32Array, freq: number, decay: number, sampleRate: number): Float32Array {
  const r = Math.exp(-1 / (decay * sampleRate));
  const a1 = 2 * r * Math.cos((2 * Math.PI * freq) / sampleRate);
  const a2 = -r * r;
  const out = new Float32Array(src.length);
  let y1 = 0;
  let y2 = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < src.length; i++) {
      const y = src[i]! + a1 * y1 + a2 * y2;
      y2 = y1;
      y1 = y;
      if (pass === 1) out[i] = y;
    }
  }
  return out;
}

function lowpassLoop(buf: Float32Array, cutoff: number, sampleRate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  let y = buf[buf.length - 1]!;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < buf.length; i++) {
      y += a * (buf[i]! - y);
      if (pass === 1) buf[i] = y;
    }
  }
}

/** Removes what small speakers cannot play anyway: a one-pole high-pass run around the loop. */
function highpassLoop(buf: Float32Array, cutoff: number, sampleRate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  let low = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < buf.length; i++) {
      low += a * (buf[i]! - low);
      if (pass === 1) buf[i] = buf[i]! - low;
    }
  }
}

/** RMS of what a laptop speaker would play (everything above ~170 Hz), so loops feel equally loud. */
function audibleRms(buf: Float32Array, sampleRate: number): number {
  const a = 1 - Math.exp((-2 * Math.PI * 170) / sampleRate);
  let low1 = 0;
  let low2 = 0;
  let sum = 0;
  for (let pass = 0; pass < 2; pass++) {
    sum = 0;
    for (let i = 0; i < buf.length; i++) {
      low1 += a * (buf[i]! - low1);
      low2 += a * (low1 - low2);
      const v = buf[i]! - low2;
      sum += v * v;
    }
  }
  return Math.sqrt(sum / buf.length);
}

/** One loop of `profile` running at a firing frequency near `fireHz`. Deterministic for a given input. */
export function renderEngineLoop(p: EngineProfile, fireHz: number, sampleRate: number, layer: number): EngineLoop {
  const n = p.cylinders;
  const cycles = Math.max(2, Math.round((fireHz * LOOP_SECONDS) / n));
  const pulses = cycles * n;
  const len = Math.max(64, Math.round((pulses * sampleRate) / fireHz));
  const fire = (pulses * sampleRate) / len;
  const period = len / pulses;
  const rng = new Rng((p.seed * 7919 + layer * 104729 + 17) >>> 0);

  // Pulse shapes: a soft exhaust thump and a short broadband combustion crack.
  const thumpLen = Math.min(len, Math.round(0.022 * sampleRate));
  const crackLen = Math.min(len, Math.round(0.009 * sampleRate));
  const thumpShape = new Float32Array(thumpLen);
  for (let k = 0; k < thumpLen; k++) {
    const t = k / sampleRate;
    thumpShape[k] = (1 - Math.exp(-t / 0.001)) * Math.exp(-t / 0.005);
  }
  const crackShape = new Float32Array(crackLen);
  for (let k = 0; k < crackLen; k++) crackShape[k] = Math.exp(-k / sampleRate / 0.0016);

  const thump = new Float32Array(len);
  const crack = new Float32Array(len);
  for (let i = 0; i < pulses; i++) {
    const alt = (i % n) % 2 === 0 ? 1 : -1;
    const jitter = p.lump * (0.12 * (rng.next() * 2 - 1) + 0.08 * alt);
    let amp = 1 + p.lump * (0.35 * (rng.next() * 2 - 1) + 0.12 * alt);
    if (p.lump > 0.3 && rng.next() < p.lump * 0.06) amp *= 0.4;
    amp = Math.max(0.2, amp);
    const pos = Math.round((((i + jitter) * period) % len) + len) % len;
    for (let k = 0; k < thumpLen; k++) {
      const at = (pos + k) % len;
      thump[at] = thump[at]! + amp * thumpShape[k]!;
    }
    for (let k = 0; k < crackLen; k++) {
      const at = (pos + k) % len;
      crack[at] = crack[at]! + amp * crackShape[k]! * (rng.next() * 2 - 1);
    }
  }

  const excite = new Float32Array(len);
  for (let i = 0; i < len; i++) excite[i] = crack[i]! + 0.5 * thump[i]!;

  const out = new Float32Array(len);
  const mix = (src: Float32Array, weight: number): void => {
    normalise(src, 1);
    for (let i = 0; i < len; i++) out[i] = out[i]! + weight * src[i]!;
  };
  mix(thump, 0.45);
  mix(crack, 0.15 + 0.35 * p.bite);
  for (const [freq, decay, level] of p.body) mix(resonate(excite, freq, decay, sampleRate), level);

  highpassLoop(out, 45, sampleRate);
  lowpassLoop(out, 5200, sampleRate);
  normalise(out, 0.2);
  // Loudness follows what small speakers reproduce; the soft limit only trims the highest peaks.
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]!));
  const audible = audibleRms(out, sampleRate);
  const k = Math.min(audible > 1e-9 ? AUDIBLE_RMS / audible : 1, 1.5 / Math.max(peak, 1e-9));
  for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i]! * k);
  return { data: out, fire };
}

/** Equal-power cross-fade between the loops (ordered by pitch) for a firing frequency. */
export function layerWeights(fire: number, fires: readonly number[], out: number[]): number[] {
  const last = fires.length - 1;
  out.fill(0);
  if (fire <= fires[0]!) {
    out[0] = 1;
    return out;
  }
  if (fire >= fires[last]!) {
    out[last] = 1;
    return out;
  }
  for (let i = 0; i < last; i++) {
    const a = fires[i]!;
    const b = fires[i + 1]!;
    if (fire <= b) {
      const x = Math.log(fire / a) / Math.log(b / a);
      out[i] = Math.cos((x * Math.PI) / 2);
      out[i + 1] = Math.sin((x * Math.PI) / 2);
      break;
    }
  }
  return out;
}

/* -------------------------------------------------------------------- voice */

export interface EngineSet {
  profile: EngineProfile;
  fires: number[];
  buffers: AudioBuffer[];
}

/** Renders the loops of one engine one at a time, so the work can be spread over several frames. */
export class EngineSetBuilder {
  private readonly fires: number[] = [];
  private readonly buffers: AudioBuffer[] = [];

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly profile: EngineProfile,
  ) {}

  /** Renders the next loop. Returns the finished set after the last one, otherwise null. */
  step(): EngineSet | null {
    const layer = this.buffers.length;
    const loop = renderEngineLoop(this.profile, fireAt(this.profile, LAYER_POINTS[layer]!), this.ctx.sampleRate, layer);
    const buf = this.ctx.createBuffer(1, loop.data.length, this.ctx.sampleRate);
    buf.copyToChannel(loop.data, 0);
    this.fires.push(loop.fire);
    this.buffers.push(buf);
    return this.buffers.length < LAYER_POINTS.length ? null : { profile: this.profile, fires: this.fires, buffers: this.buffers };
  }
}

let saturation: Samples | null = null;
function saturationCurve(): Samples {
  if (!saturation) {
    const points = 1024;
    const curve = newSamples(points);
    const norm = Math.tanh(2.2);
    for (let i = 0; i < points; i++) curve[i] = Math.tanh(2.2 * ((i / (points - 1)) * 2 - 1)) / norm;
    saturation = curve;
  }
  return saturation;
}

/** One running engine: three looping layers, intake noise, an optional whistle, tone and saturation. */
export class EngineVoice {
  private readonly ctx: BaseAudioContext;
  private readonly set: EngineSet;
  private readonly noise: AudioBuffer;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioBufferSourceNode[] = [];
  private readonly layerGains: GainNode[] = [];
  private readonly intake: BiquadFilterNode;
  private readonly intakeGain: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly pre: GainNode;
  private readonly mix: GainNode;
  private readonly pan: StereoPannerNode | null;
  private readonly whine: OscillatorNode | null = null;
  private readonly whineGain: GainNode | null = null;
  private readonly weights: number[];
  private readonly out: AudioNode;
  private dead = false;

  constructor(ctx: BaseAudioContext, set: EngineSet, noise: AudioBuffer, out: AudioNode) {
    this.ctx = ctx;
    this.set = set;
    this.noise = noise;
    this.out = out;
    this.weights = set.fires.map(() => 0);
    const keep = <T extends AudioNode>(node: T): T => {
      this.nodes.push(node);
      return node;
    };

    const body = keep(ctx.createGain());
    set.buffers.forEach((buffer) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const gain = keep(ctx.createGain());
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(body);
      src.start(0, Math.random() * buffer.duration);
      this.sources.push(src);
      this.layerGains.push(gain);
    });

    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = noise;
    intakeSrc.loop = true;
    this.intake = keep(ctx.createBiquadFilter());
    this.intake.type = 'bandpass';
    this.intake.Q.value = 0.7;
    this.intakeGain = keep(ctx.createGain());
    this.intakeGain.gain.value = 0;
    intakeSrc.connect(this.intake);
    this.intake.connect(this.intakeGain);
    this.intakeGain.connect(body);
    intakeSrc.start(0, Math.random() * noise.duration);
    this.sources.push(intakeSrc);

    this.tone = keep(ctx.createBiquadFilter());
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.6;
    this.pre = keep(ctx.createGain());
    const shaper = keep(ctx.createWaveShaper());
    shaper.curve = saturationCurve();
    const air = keep(ctx.createBiquadFilter());
    air.type = 'lowpass';
    air.frequency.value = 6500;
    this.mix = keep(ctx.createGain());
    this.mix.gain.value = 0;
    body.connect(this.tone);
    this.tone.connect(this.pre);
    this.pre.connect(shaper);
    shaper.connect(air);
    air.connect(this.mix);

    if (set.profile.whine > 0) {
      this.whine = ctx.createOscillator();
      this.whine.type = 'sine';
      this.whineGain = keep(ctx.createGain());
      this.whineGain.gain.value = 0;
      this.whine.connect(this.whineGain);
      this.whineGain.connect(this.mix);
      this.whine.start();
    }

    if (typeof ctx.createStereoPanner === 'function') {
      this.pan = keep(ctx.createStereoPanner());
      this.mix.connect(this.pan);
      this.pan.connect(out);
    } else {
      this.pan = null;
      this.mix.connect(out);
    }
  }

  /** `rpm` and `load` are 0..1 (see Gearbox); `volume` is the distance falloff. */
  apply(rpm: number, load: number, volume: number, pan: number): void {
    if (this.dead) return;
    const p = this.set.profile;
    const t = this.ctx.currentTime;
    const r = clamp(rpm, 0, 1);
    const l = clamp(load, 0, 1);

    const fire = fireAt(p, r);
    layerWeights(fire, this.set.fires, this.weights);
    for (let i = 0; i < this.layerGains.length; i++) {
      this.sources[i]!.playbackRate.setTargetAtTime(fire / this.set.fires[i]!, t, 0.025);
      this.layerGains[i]!.gain.setTargetAtTime(this.weights[i]!, t, 0.025);
    }
    this.tone.frequency.setTargetAtTime(650 + (1100 + 5200 * r) * Math.pow(l, 0.8), t, 0.04);
    this.pre.gain.setTargetAtTime(1 + p.drive * (0.4 + 2 * l), t, 0.05);
    this.intake.frequency.setTargetAtTime(450 + 2400 * r, t, 0.05);
    this.intakeGain.gain.setTargetAtTime(0.1 * l * (0.3 + 0.7 * r), t, 0.06);
    if (this.whine && this.whineGain) {
      this.whine.frequency.setTargetAtTime(900 + 2800 * Math.pow(r, 1.2), t, 0.05);
      this.whineGain.gain.setTargetAtTime(p.whine * 0.05 * l * r * r, t, 0.06);
    }
    this.mix.gain.setTargetAtTime(volume * p.level * (0.3 + 0.7 * l) * (0.6 + 0.4 * r), t, 0.05);
    this.pan?.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
  }

  /** Short exhaust chuff, used at gear changes. */
  chuff(volume: number): void {
    if (this.dead || volume < 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(380, t + 0.14);
    filter.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.2);
  }

  /** Fade out and release every node. */
  dispose(fade = 0.12): void {
    if (this.dead) return;
    this.dead = true;
    const t = this.ctx.currentTime;
    this.mix.gain.cancelScheduledValues(t);
    this.mix.gain.setTargetAtTime(0, t, fade / 4);
    const stopAt = t + fade + 0.05;
    for (const src of this.sources) src.stop(stopAt);
    this.whine?.stop(stopAt);
    const first = this.sources[0];
    const release = (): void => {
      for (const node of this.nodes) node.disconnect();
    };
    if (first) first.onended = release;
    else release();
  }
}
