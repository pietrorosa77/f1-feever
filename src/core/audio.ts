import type { CarModelId } from '../game/data';
import { EngineSetBuilder, EngineVoice, Gearbox, engineProfile, type EngineSet } from './engineSound';
import { hitsAt, loadSong, pump, type CompiledSong, type Cursor, type SongId } from './musicData';
import { MusicPlayer, makeImpulse } from './musicPlayer';

export type MusicKind = 'menu' | 'race';

export interface MusicOptions {
  /** Which song to play; defaults to the menu theme or the first race song. */
  song?: SongId;
  /** Seconds to wait before the song starts (so a race song's intro ends as the lights go out). */
  leadIn?: number;
  /** Restart even if this song is already playing. */
  fresh?: boolean;
}

export type Sfx =
  | 'bump' | 'wall' | 'hit' | 'spin' | 'repair'
  | 'light' | 'beep' | 'go' | 'lap' | 'best' | 'finish' | 'pit' | 'gun' | 'siren' | 'boost'
  | 'move' | 'select' | 'buy' | 'error';

export interface PlayOptions {
  volume?: number;
  pan?: number;
}

/** One engine to be heard this frame (the focus car, or a rival nearby). */
export interface EngineFeed {
  /** Stable key, usually the car index. */
  id: number;
  model: CarModelId;
  /** Speed as a fraction of the car's top speed. */
  speed: number;
  throttle: number;
  /** Distance falloff, 0..1. */
  volume: number;
  pan: number;
  /** The car being followed: gets the gear-change chuff. */
  own: boolean;
}

interface EngineChannel {
  voice: EngineVoice;
  gearbox: Gearbox;
  model: CarModelId;
  tick: number;
  /** Seconds this engine has been out of the feed (a rival that just left earshot fades before it is released). */
  gone: number;
}

/** Minimum gap between two plays of the same effect (seconds) so crowded races stay readable. */
const MIN_GAP: Partial<Record<Sfx, number>> = { hit: 0.05, bump: 0.08, wall: 0.1, spin: 0.3, gun: 0.03, light: 0.1, boost: 0.6 };

const MUSIC_LEVEL: Record<MusicKind, number> = { menu: 0.6, race: 0.5 };
/** Seconds an engine stays loaded (silent) after leaving the list of engines to hear. */
const ENGINE_LINGER = 1.5;
/** How far ahead (seconds) notes are handed to the audio clock. */
const LOOKAHEAD = 0.35;

interface MusicState extends Cursor {
  kind: MusicKind;
  songId: SongId;
  song: CompiledSong;
  player: MusicPlayer;
}

export class AudioEngine {
  sound = true;
  music = true;

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private engineBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private lastPlayed = new Map<Sfx, number>();

  private readonly engineSets = new Map<CarModelId, EngineSet>();
  private readonly engineJobs: { model: CarModelId; builder: EngineSetBuilder }[] = [];
  private engineTimer: number | null = null;
  private readonly engines = new Map<number, EngineChannel>();
  private engineTick = 0;
  private skid: { gain: GainNode } | null = null;
  private rain: { gain: GainNode } | null = null;
  private wind: { gain: GainNode; filter: BiquadFilterNode } | null = null;

  private musicState: MusicState | null = null;
  private musicTimer: number | null = null;
  private impulse: AudioBuffer | null = null;
  /** What is playing now, so asking for the same music again (every screen and click does) is a no-op. */
  private nowPlaying: { kind: MusicKind; songId: SongId } | null = null;
  /** What the game last asked to hear, so music can be switched on again mid-screen. */
  private wanted: { kind: MusicKind; song?: SongId } | null = null;

  /** Create or resume the audio context. Must be called from a user gesture at least once. */
  ensure(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.sfxBus = this.ctx.createGain();
      this.engineBus = this.ctx.createGain();
      this.engineBus.gain.value = 0.3;
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.16;
      this.sfxBus.connect(this.master);
      this.engineBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.prepareEngines(['formula']);
    }
    this.resume();
  }

  /** Stop all sound while the tab is hidden. */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  /** Counterpart of suspend(). Never creates the context, which needs a user gesture. */
  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setSound(on: boolean): void {
    this.sound = on;
    if (!on) this.silenceLoops();
  }

  setMusic(on: boolean): void {
    this.music = on;
    if (!on) {
      this.endMusic(0.3);
      return;
    }
    const want = this.wanted;
    if (want) this.startMusic(want.kind, { song: want.song });
  }

  /* ---------------------------------------------------------------- synthesis */

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, pan = 0, bus?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0), t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    this.route(g, pan, bus ?? this.sfxBus);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  private burst(dur: number, vol: number, filter: BiquadFilterType, f0: number, f1: number, delay = 0, pan = 0, bus?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(Math.max(20, f0), t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    this.route(g, pan, bus ?? this.sfxBus);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.03);
  }

  private route(node: AudioNode, pan: number, bus: AudioNode): void {
    const ctx = this.ctx!;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      p.connect(bus);
    } else {
      node.connect(bus);
    }
  }

  play(sfx: Sfx, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.sound) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[sfx] ?? 0;
    const last = this.lastPlayed.get(sfx) ?? -1;
    if (now - last < gap) return;
    this.lastPlayed.set(sfx, now);
    const v = opts.volume ?? 1;
    if (v < 0.03) return;
    const p = opts.pan ?? 0;

    switch (sfx) {
      case 'gun':
        // The wheel gun at a pit stop: a short, hard chatter.
        this.burst(0.07, 0.2 * v, 'highpass', 2400, 1200, 0, p);
        this.tone('square', 260, 140, 0.06, 0.1 * v, 0, p);
        this.tone('square', 260, 140, 0.06, 0.1 * v, 0.09, p);
        break;
      case 'pit':
        // A car coming to a halt on its box: a gust of brakes and a thump.
        this.burst(0.28, 0.2 * v, 'bandpass', 2200, 700, 0, p);
        this.tone('triangle', 180, 70, 0.16, 0.16 * v, 0.12, p);
        break;
      case 'siren':
        // The marshals' flag: two quick rising notes.
        this.tone('triangle', 520, 780, 0.14, 0.14 * v, 0, p);
        this.tone('triangle', 520, 780, 0.14, 0.14 * v, 0.17, p);
        break;
      case 'light':
        // One of the five start lights coming on.
        this.tone('square', 392, 392, 0.2, 0.2 * v);
        this.tone('sine', 196, 196, 0.2, 0.12 * v);
        break;
      case 'best':
        this.tone('triangle', 784, 784, 0.1, 0.22 * v);
        this.tone('triangle', 1175, 1175, 0.1, 0.22 * v, 0.09);
        this.tone('triangle', 1568, 1568, 0.2, 0.22 * v, 0.18);
        break;
      case 'hit':
        this.burst(0.05, 0.18 * v, 'bandpass', 2600, 1400, 0, p);
        this.tone('square', 320, 120, 0.05, 0.07 * v, 0, p);
        break;
      case 'bump':
        this.burst(0.13, 0.32 * v, 'lowpass', 1300, 280, 0, p);
        this.tone('triangle', 150, 55, 0.13, 0.3 * v, 0, p);
        break;
      case 'wall':
        this.burst(0.16, 0.3 * v, 'lowpass', 900, 220, 0, p);
        this.tone('triangle', 110, 45, 0.15, 0.22 * v, 0, p);
        break;
      case 'repair':
        this.tone('sine', 523, 523, 0.1, 0.18 * v, 0, p);
        this.tone('sine', 659, 659, 0.1, 0.18 * v, 0.09, p);
        this.tone('sine', 784, 784, 0.16, 0.18 * v, 0.18, p);
        break;
      case 'beep':
        this.tone('square', 440, 440, 0.14, 0.22 * v);
        break;
      case 'go':
        this.tone('square', 880, 880, 0.5, 0.25 * v);
        this.tone('square', 1320, 1320, 0.5, 0.1 * v);
        break;
      case 'lap':
        this.tone('triangle', 660, 660, 0.12, 0.22 * v);
        this.tone('triangle', 990, 990, 0.25, 0.22 * v, 0.1);
        break;
      case 'finish':
        [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone('square', f, f, i === 5 ? 0.5 : 0.13, 0.16 * v, i * 0.13));
        break;
      case 'spin':
        this.tone('sawtooth', 520, 190, 0.55, 0.09 * v, 0, p);
        break;
      case 'boost':
        // The battery deployed: a rising whoosh and a whine.
        this.burst(0.4, 0.13 * v, 'bandpass', 700, 3400, 0, p);
        this.tone('sine', 320, 900, 0.3, 0.07 * v, 0, p);
        break;
      case 'move':
        this.tone('square', 620, 620, 0.04, 0.07 * v);
        break;
      case 'select':
        this.tone('square', 800, 1200, 0.09, 0.1 * v);
        break;
      case 'buy':
        this.tone('square', 784, 784, 0.07, 0.12 * v);
        this.tone('square', 1046, 1046, 0.07, 0.12 * v, 0.07);
        this.tone('square', 1568, 1568, 0.16, 0.12 * v, 0.14);
        break;
      case 'error':
        this.tone('square', 170, 150, 0.16, 0.14 * v);
        break;
    }
  }

  /* ------------------------------------------------------------ engine / skid */

  /** Render the engine loops for these cars, a little at a time, so races start with them ready. */
  prepareEngines(models: Iterable<CarModelId>): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const model of models) {
      if (this.engineSets.has(model) || this.engineJobs.some((j) => j.model === model)) continue;
      this.engineJobs.push({ model, builder: new EngineSetBuilder(ctx, engineProfile(model)) });
    }
    this.pumpEngineJobs();
  }

  private pumpEngineJobs(): void {
    if (this.engineTimer !== null || !this.engineJobs.length) return;
    this.engineTimer = window.setTimeout(() => {
      this.engineTimer = null;
      const job = this.engineJobs[0];
      if (!job) return;
      const set = job.builder.step();
      if (set) {
        this.engineSets.set(job.model, set);
        this.engineJobs.shift();
      }
      this.pumpEngineJobs();
    }, 25);
  }

  /**
   * The engines to hear this frame: the followed car and a few rivals. Call every frame while racing;
   * engines missing from the list are faded out. `dt` is the frame time in seconds.
   */
  setEngines(feeds: readonly EngineFeed[], dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.sound) {
      this.stopEngines();
      return;
    }
    const tick = ++this.engineTick;
    for (const feed of feeds) {
      let ch = this.engines.get(feed.id);
      if (ch && ch.model !== feed.model) {
        ch.voice.dispose();
        this.engines.delete(feed.id);
        ch = undefined;
      }
      if (!ch) {
        const set = this.engineSets.get(feed.model);
        if (!set) continue;
        const gearbox = new Gearbox(set.profile.gears);
        gearbox.sync(feed.speed, feed.throttle);
        ch = { voice: new EngineVoice(ctx, set, this.noise, this.engineBus), gearbox, model: feed.model, tick, gone: 0 };
        this.engines.set(feed.id, ch);
      }
      ch.tick = tick;
      ch.gone = 0;
      ch.gearbox.update(feed.speed, feed.throttle, dt);
      ch.voice.apply(ch.gearbox.rpm, ch.gearbox.load, feed.volume, feed.pan);
      if (feed.own && ch.gearbox.shifted !== 0) ch.voice.chuff(0.06 * engineProfile(feed.model).level);
    }
    for (const [id, ch] of this.engines) {
      if (ch.tick === tick) continue;
      // A rival that drops out of the nearest few fades away and is only released if it stays away,
      // so a car hovering at the edge of earshot does not keep creating and destroying voices.
      ch.gone += dt;
      if (ch.gone > ENGINE_LINGER) {
        ch.voice.dispose();
        this.engines.delete(id);
      } else {
        ch.voice.apply(ch.gearbox.rpm, 0, 0, 0);
      }
    }
  }

  private stopEngines(): void {
    for (const ch of this.engines.values()) ch.voice.dispose();
    this.engines.clear();
  }

  setSkid(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.skid) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1300;
      f.Q.value = 1.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(f);
      f.connect(gain);
      gain.connect(this.sfxBus);
      src.start();
      this.skid = { gain };
    }
    this.skid.gain.gain.setTargetAtTime(this.sound ? Math.min(1, level) * 0.07 : 0, ctx.currentTime, 0.05);
  }

  /** The sound of rain falling on the track: a soft hiss, 0 for none. */
  setRain(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.rain) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const high = ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 2200;
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 8500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(high);
      high.connect(low);
      low.connect(gain);
      gain.connect(this.sfxBus);
      src.start();
      this.rain = { gain };
    }
    this.rain.gain.gain.setTargetAtTime(this.sound ? Math.min(1, level) * 0.05 : 0, ctx.currentTime, 0.4);
  }

  /**
   * The rush of the air past a car at speed: a roar that grows and brightens the faster it goes. `level` is how fast the car is, from 0
   * (nothing to hear) to 1 (flat out): it is made louder with the square of it, so that it is the last part of the speed that is felt.
   */
  setWind(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.wind) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 400;
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBus);
      src.start();
      this.wind = { gain, filter };
    }
    const l = Math.min(1, Math.max(0, level));
    this.wind.filter.frequency.setTargetAtTime(380 + 1500 * l * l, ctx.currentTime, 0.15);
    this.wind.gain.gain.setTargetAtTime(this.sound ? l * l * 0.09 : 0, ctx.currentTime, 0.12);
  }

  silenceLoops(): void {
    this.stopEngines();
    this.setSkid(0);
    this.setRain(0);
    this.setWind(0);
  }

  /* ------------------------------------------------------------------- music */

  startMusic(kind: MusicKind, opts: MusicOptions = {}): void {
    this.wanted = { kind, song: opts.song };
    if (!this.ctx || !this.music) return;
    const songId: SongId = opts.song ?? (kind === 'menu' ? 'menu' : 'redline');
    // Menus ask for the same music on every screen and click: keep it playing instead of restarting it.
    const cur = this.nowPlaying;
    if (cur && cur.kind === kind && cur.songId === songId && !opts.fresh) return;
    this.endMusic(0.35);
    this.nowPlaying = { kind, songId };
    this.musicBus.gain.setTargetAtTime(MUSIC_LEVEL[kind], this.ctx.currentTime, 0.15);

    const ctx = this.ctx;
    const song = loadSong(songId);
    this.impulse ??= makeImpulse(ctx);
    const player = new MusicPlayer({ ctx, noise: this.noise, impulse: this.impulse, dest: this.musicBus });
    player.setSong(song);
    this.musicState = { kind, songId, song, player, counter: 0, nextTime: ctx.currentTime + 0.12 + Math.max(0, opts.leadIn ?? 0) };
    this.musicTimer ??= window.setInterval(() => this.pumpMusic(), 50);
  }

  stopMusic(): void {
    this.wanted = null;
    this.endMusic(0.4);
  }

  private endMusic(fade: number): void {
    this.musicState?.player.dispose(fade);
    this.musicState = null;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.nowPlaying = null;
  }

  /** Hands the notes of the next fraction of a second to the audio clock. Runs on a timer. */
  private pumpMusic(): void {
    const ctx = this.ctx;
    const s = this.musicState;
    if (!ctx || !s) return;
    pump(s, s.song.stepSeconds, ctx.currentTime, LOOKAHEAD, (counter, time) => s.player.playStep(s.song, hitsAt(s.song, counter), time));
  }
}
