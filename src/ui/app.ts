import { AudioEngine, type MusicKind, type MusicOptions } from '../core/audio';
import { KEYBOARD_LABELS, PAD_LABELS, type ControlLabels } from '../core/controls';
import { PadInput, padName } from '../core/gamepad';
import { QualityGovernor } from '../core/governor';
import { Haptics, type RumblePad } from '../core/haptics';
import { Input, type Action } from '../core/input';
import { THEME_SONG, loadSong } from '../core/musicData';
import { loadSeason, loadSettings, saveSeason, saveSettings, type Settings } from '../core/storage';
import { TouchInput, touchLayout, touchWanted, type TapButton, type TouchLayout } from '../core/touch';
import { CALENDAR, CIRCUITS, type Event } from '../game/calendar';
import { buildCircuit } from '../game/circuit';
import { newSeason, nextRound as seasonRound, recordRound, seasonOver, type Season } from '../game/championship';
import type { Setup } from '../game/data';
import { GRID } from '../game/roster';
import { DEFAULT_RACE, conditionsFor, createQualifying, createRace, roundSeed, type Conditions, type RaceSettings } from '../game/session';
import { RaceView } from '../render/raceView';
import type { TouchView } from '../render/touchHud';
import { createCreditsScreen } from './credits';
import { clear } from './dom';
import { createGridScreen } from './grid';
import { createPaddockScreen } from './paddock';
import { createPauseScreen } from './pause';
import { createFinaleScreen, createResultsScreen, createStandingsScreen } from './results';
import { createSettingsScreen } from './settings';
import { createSetupScreen } from './setup';
import { createHelpScreen, createTitleScreen } from './title';
import type { AppApi, RoundInfo, Screen, SetupMode, SfxKind } from './types';

type Mode = 'menu' | 'race' | 'results';

const END_DELAY = 1.3;
/** Device pixel ratio above this adds pixels nobody can see but the GPU still has to fill. */
const MAX_DPR = 2;
/** Windows bigger than 4K are rendered below native resolution and scaled up by the browser. */
const MAX_PIXELS = 3840 * 2160;
const SLOW_FRAME_MS = 22;

/** The race as it was set up, to run it again. */
interface Current {
  event: Event;
  settings: RaceSettings;
  conditions: Conditions;
  seed: number;
  /** The round of the championship (from 0), or null in a quick race. */
  round: number | null;
  /** The index of the circuit of a quick race. */
  circuit: number;
  /** The grid a qualifying session made, from pole to the back (the cars by seat), or null while there has been none. */
  grid: number[] | null;
}

const randomSeed = (): number => Math.floor(Math.random() * 0x7fffffff);

export class App implements AppApi {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly uiRoot: HTMLElement;
  private readonly input = new Input({ playing: () => this.mode === 'race' && !this.paused });
  private readonly audio = new AudioEngine();
  private cfg: Settings = loadSettings();
  private readonly query = new URLSearchParams(window.location.search);
  /** `?night` in the address puts every race at night, `?rain` makes it rain, and `?shower` gives a dry race a shower soon after the start: links to try them with, or to show them. */
  private readonly nightInAddress = this.query.has('night');
  private readonly rainInAddress = this.query.has('rain');
  private readonly showerInAddress = this.query.has('shower');
  /** `?touch` in the address plays by touch, whatever the setting says: a link to try it with on a computer. */
  private readonly touchInAddress = this.query.has('touch');
  /** `?mute` keeps the page silent without touching what is saved: for showing the game, and for testing it. */
  private readonly muted = this.query.has('mute');
  /** Whether the main pointer of this screen is a finger. */
  private readonly coarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
  /** The fingers on the race, when it is played by touch. */
  private readonly touch = new TouchInput({
    layout: () => (this.mode === 'race' && !this.paused ? this.touchGeometry() : null),
    tap: (id) => this.onTouchTap(id),
  });
  private touchCache: { key: string; layout: TouchLayout } | null = null;
  private readonly pads = new PadInput({
    read: () => (typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : []),
  });
  private readonly haptics = new Haptics({
    pads: () => [this.pads.index()],
    read: () => (typeof navigator.getGamepads === 'function' ? (Array.from(navigator.getGamepads()) as (RumblePad | null)[]) : []),
    enabled: () => this.cfg.rumble,
    now: () => performance.now(),
  });
  /** Which device the player drove with last: the controls on screen are named for it. */
  private device: 'keys' | 'pad' = 'keys';

  /** The championship being played. */
  private champion: Season | null = null;
  private current: Current | null = null;
  private view: RaceView | null = null;
  private mode: Mode = 'menu';
  private screen: Screen | null = null;
  private readonly stack: Screen[] = [];
  private paused = false;
  private raceEnded = false;
  private endTimer = 0;
  private attractTimer = 0;
  private night = false;
  private musicRequest: { kind: MusicKind; opts: MusicOptions } | null = null;

  private W = 1;
  private H = 1;
  private last = 0;

  /** Lowers the render resolution (below native) only when the game cannot keep up. */
  private readonly governor = new QualityGovernor();
  private readonly frames = { time: 0, count: 0, slow: 0, worst: 0, update: 0, render: 0 };
  private fpsEl: HTMLElement | null = null;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    // The frame is always fully repainted, so an opaque canvas lets the browser skip blending it with the page.
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.uiRoot = uiRoot;
    this.audio.sound = this.cfg.sound && !this.muted;
    this.audio.music = this.cfg.music && !this.muted;

    window.addEventListener('resize', () => {
      this.governor.reset();
      this.resize();
      // The controls have moved: a finger that was on one is on nothing now.
      this.touch.cancel();
    });
    window.addEventListener('pointerdown', () => this.wakeAudio());
    // iOS only lets a page make sound from the end of a touch, not from its start.
    window.addEventListener('touchend', () => this.wakeAudio(), { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.audio.suspend();
        if (this.mode === 'race' && !this.paused) this.pause();
        this.touch.cancel();
      } else {
        this.audio.resume();
      }
    });
    this.input.onPress((action) => {
      this.device = 'keys';
      this.onAction(action);
    });
    this.pads.onPress((action) => {
      this.device = 'pad';
      this.onAction(action);
    });
    this.resize();
    this.bindTouch();
    this.syncTouchClass();
    // A tablet whose keyboard comes off becomes a touch screen, and the other way round.
    this.coarse?.addEventListener?.('change', () => this.syncTouchClass());
    if (this.query.has('fps')) this.toggleFps();
    this.toTitle();
  }

  start(): void {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /* ---------------------------------------------------------------- loop */

  private frame = (now: number): void => {
    const raw = now - this.last;
    const dt = Math.min(0.1, raw / 1000);
    this.last = now;
    this.trackFrame(raw);
    this.pads.poll(now);
    const view = this.view;
    if (view) {
      if (this.mode === 'race' && !this.paused) this.feedKeys(view);
      const t0 = performance.now();
      view.update(dt);
      const t1 = performance.now();
      view.render(this.ctx, this.W, this.H);
      this.frames.update += t1 - t0;
      this.frames.render += performance.now() - t1;
      if (this.mode === 'race') this.checkRaceEnd(dt);
      else if (this.mode === 'menu') this.checkAttract(dt);
    }
    requestAnimationFrame(this.frame);
  };

  /* ---------------------------------------------------------- performance */

  private toggleFps(): void {
    if (this.fpsEl) {
      this.fpsEl.remove();
      this.fpsEl = null;
      return;
    }
    const el = document.createElement('div');
    el.className = 'fps-meter';
    document.body.append(el);
    this.fpsEl = el;
  }

  /** Counts frames over one-second windows for the FPS readout and the resolution governor. */
  private trackFrame(rawMs: number): void {
    // Frames after a tab switch or a one-off stall say nothing about sustained speed.
    if (document.hidden || rawMs > 250) return;
    const f = this.frames;
    f.time += rawMs;
    f.count++;
    if (rawMs > SLOW_FRAME_MS) f.slow++;
    f.worst = Math.max(f.worst, rawMs);
    if (f.time < 1000) return;

    const fps = (f.count * 1000) / f.time;
    if (this.fpsEl) {
      const q = this.governor.quality;
      const scaled = q < 0.995 ? ` · ${Math.round(q * 100)}% res` : '';
      // How long the game itself took to prepare a frame (the browser's own drawing work comes on top of that).
      const cpu = ` · cpu ${(f.update / f.count).toFixed(1)} + ${(f.render / f.count).toFixed(1)} ms`;
      this.fpsEl.textContent = `${Math.round(fps)} fps · worst ${Math.round(f.worst)} ms · ${this.W}×${this.H}${scaled}${cpu}`;
    }
    if (this.governor.update(fps, f.slow / f.count) !== null) this.resize();
    f.time = 0;
    f.count = 0;
    f.slow = 0;
    f.worst = 0;
    f.update = 0;
    f.render = 0;
  }

  /** Hands the player's controls to the race: the keys, the game pad if there is one, and the screen when it is played by touch. */
  private feedKeys(view: RaceView): void {
    const human = view.race.humans[0];
    if (!human) return;
    const i = this.input;
    const k = human.keys;
    const pad = this.pads.state();
    // By touch the throttle is held for the player: the pedal that is left is the brake.
    const touch = this.touchOn() ? this.touch : null;
    const brake = i.isDown('brake') || !!pad?.held.has('brake') || !!touch?.held('brake');
    k.up = i.isDown('accel') || !!pad?.held.has('accel') || (!!touch && !brake);
    k.down = brake;
    k.left = i.isDown('steerL');
    k.right = i.isDown('steerR');
    k.boost = i.isDown('boost') || !!pad?.held.has('boost') || !!touch?.held('boost');
    // The stick only takes over steering while it is moved, so the keys still work.
    const steer = pad?.steer ?? 0;
    k.stick = steer !== 0 ? steer : (touch?.steer(this.cfg.touchSteer) ?? null);
    if (steer !== 0 || pad?.held.has('accel') || pad?.held.has('brake') || pad?.held.has('boost')) this.device = 'pad';
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const nativeW = window.innerWidth * dpr;
    const nativeH = window.innerHeight * dpr;
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (nativeW * nativeH))) * this.governor.quality;
    this.W = Math.max(2, Math.floor(nativeW * k));
    this.H = Math.max(2, Math.floor(nativeH * k));
    this.canvas.width = this.W;
    this.canvas.height = this.H;
  }

  /* --------------------------------------------------------------- touch */

  /** Whether the game is played by touch on this screen (see `touchWanted`). Asked for when it matters, because the setting can change. */
  touchOn(): boolean {
    return touchWanted(true, this.cfg.touch, this.coarse?.matches ?? false, this.touchInAddress);
  }

  /** The page wears its touch clothes (bigger buttons, no keyboard hints) while it is played by touch. */
  private syncTouchClass(): void {
    document.documentElement.classList.toggle('touch', this.touchOn());
  }

  /** Where the controls of the race on screen are, or null when it is not played by touch. */
  private touchGeometry(): TouchLayout | null {
    const view = this.view;
    if (!view || !this.touchOn() || !view.race.humans.length) return null;
    const race = view.race;
    const pit = !!race.track.pit;
    const skip = (race.humansDone || race.canEndSession) && race.phase === 'running';
    const w = window.innerWidth;
    const h = window.innerHeight;
    const key = `${w}x${h}${pit ? 'p' : ''}${skip ? 's' : ''}`;
    if (this.touchCache?.key !== key) this.touchCache = { key, layout: touchLayout(w, h, { pit, skip }) };
    return this.touchCache.layout;
  }

  /** What the race view draws over the picture when the race is played by touch: the layout is in CSS pixels, and the canvas has `px` pixels to each. */
  private touchView(): TouchView | null {
    const layout = this.touchGeometry();
    return layout ? { layout, px: this.W / window.innerWidth, input: this.touch } : null;
  }

  private onTouchTap(id: TapButton): void {
    this.onAction(id === 'skip' ? 'confirm' : id);
  }

  /** Listens to the fingers on the picture of the race. They are the controls while it is played by touch, and nothing otherwise. */
  private bindTouch(): void {
    const c = this.canvas;
    const at = (e: PointerEvent): [number, number] => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    c.addEventListener('pointerdown', (e) => {
      if (!this.touch.down(e.pointerId, ...at(e))) return;
      e.preventDefault();
      try {
        // The finger stays the control's even when it slides off the picture.
        c.setPointerCapture(e.pointerId);
      } catch {
        // A pointer that is already gone has nothing to capture.
      }
    });
    c.addEventListener('pointermove', (e) => this.touch.move(e.pointerId, ...at(e)));
    const lift = (e: PointerEvent): void => this.touch.up(e.pointerId);
    c.addEventListener('pointerup', lift);
    c.addEventListener('pointercancel', lift);
    c.addEventListener('lostpointercapture', lift);
    // A long press must not open a menu in the middle of a race.
    c.addEventListener('contextmenu', (e) => {
      if (this.touchOn()) e.preventDefault();
    });
  }

  /** Lets go of every key and every finger. */
  private releaseControls(): void {
    this.input.releaseAll();
    this.touch.cancel();
  }

  /* --------------------------------------------------------------- input */

  private wakeAudio(): void {
    this.audio.ensure();
    const want = this.musicRequest;
    if (want) this.audio.startMusic(want.kind, { ...want.opts, fresh: false });
  }

  private firstGesture = true;

  private onAction(action: Action): void {
    if (this.firstGesture) {
      this.firstGesture = false;
      this.wakeAudio();
    }
    if (action === 'mute') {
      this.setSettings({ sound: !this.cfg.sound });
      return;
    }
    if (action === 'fps') {
      this.toggleFps();
      return;
    }
    if (this.mode === 'race') {
      if (this.paused) {
        this.screen?.onAction(action);
        return;
      }
      const view = this.view;
      if (!view) return;
      switch (action) {
        case 'pause':
          this.pause();
          break;
        case 'reset':
          view.requestReset();
          break;
        case 'pit':
          view.requestPit();
          break;
        case 'tyre':
          view.cycleTyre();
          break;
        case 'confirm':
          view.confirm();
          break;
        default:
          break;
      }
      return;
    }
    this.screen?.onAction(action);
  }

  /* ---------------------------------------------------------------- audio */

  sfx(kind: SfxKind): void {
    this.audio.ensure();
    this.audio.play(kind === 'back' ? 'move' : kind, { volume: 0.8 });
  }

  private music(kind: MusicKind, opts: MusicOptions = {}): void {
    this.musicRequest = { kind, opts };
    this.audio.startMusic(kind, opts);
  }

  /* ----------------------------------------------------------- AppApi bits */

  settings(): Settings {
    return this.cfg;
  }

  setSettings(patch: Partial<Settings>): void {
    this.cfg = { ...this.cfg, ...patch };
    saveSettings(this.cfg);
    this.audio.setSound(this.cfg.sound && !this.muted);
    this.audio.setMusic(this.cfg.music && !this.muted);
    if (this.view) this.view.race.assist = this.cfg.aids;
    this.syncTouchClass();
  }

  nightOn(): boolean {
    return this.night;
  }

  setNight(on: boolean): void {
    this.night = on;
  }

  padName(): string | null {
    const pad = this.pads.state();
    return pad ? padName(pad.id) : null;
  }

  /** The names of the controls for the device the player drives with. */
  private controlLabels(): ControlLabels {
    return this.device === 'pad' ? PAD_LABELS : KEYBOARD_LABELS;
  }

  savedSeason(): Season | null {
    return loadSeason();
  }

  season(): Season | null {
    return this.champion;
  }

  nextRound(): RoundInfo | null {
    const season = this.champion;
    if (!season || seasonOver(season)) return null;
    const round = seasonRound(season);
    const event = CALENDAR[round]!;
    return { round, event, conditions: this.conditions(event, season.settings, roundSeed(season.seed, round)), settings: season.settings };
  }

  /** The light and the weather of a race, with what the address says on top: `?night`, `?rain` and `?shower`. */
  private conditions(event: Event, settings: RaceSettings, seed: number): Conditions {
    const c = conditionsFor(event, settings, seed);
    const weather = this.rainInAddress ? 'rain' : c.weather;
    const shower = weather === 'rain' ? null : this.showerInAddress ? 0.1 : c.shower;
    return { night: c.night || this.nightInAddress, weather, shower };
  }

  setSeasonSetup(setup: Setup): void {
    if (!this.champion) return;
    this.champion.settings.setup = { ...setup };
    saveSeason(this.champion);
  }

  /* --------------------------------------------------------------- screens */

  private mount(screen: Screen, overlay = false): void {
    if (overlay && this.screen) {
      this.stack.push(this.screen);
      this.screen.el.style.display = 'none';
    } else {
      this.screen?.dispose?.();
      clear(this.uiRoot);
    }
    this.screen = screen;
    this.uiRoot.append(screen.el);
    this.uiRoot.classList.remove('hidden');
  }

  private hideUi(): void {
    this.screen?.dispose?.();
    this.stack.length = 0;
    this.screen = null;
    clear(this.uiRoot);
    this.uiRoot.classList.add('hidden');
  }

  private backdrop(dim: boolean): void {
    this.uiRoot.classList.toggle('dim', dim);
  }

  openHelp(): void {
    this.mount(createHelpScreen(this), true);
  }

  openSettings(): void {
    this.mount(createSettingsScreen(this), true);
  }

  openCredits(): void {
    this.mount(createCreditsScreen(this), true);
  }

  openStandings(): void {
    if (this.champion) this.mount(createStandingsScreen(this), true);
  }

  closeOverlay(): void {
    const top = this.screen;
    const below = this.stack.pop();
    if (!top || !below) return;
    top.dispose?.();
    top.el.remove();
    below.el.style.display = '';
    this.screen = below;
    below.onResume?.();
  }

  openSetup(mode: SetupMode): void {
    this.mode = 'menu';
    this.ensureAttract();
    this.backdrop(true);
    this.mount(createSetupScreen(this, mode));
  }

  /* ------------------------------------------------------------------ flow */

  toTitle(): void {
    this.disposeView();
    this.champion = null;
    this.current = null;
    this.paused = false;
    this.mode = 'menu';
    this.startAttract();
    this.backdrop(false);
    this.mount(createTitleScreen(this));
    this.music('menu');
  }

  continueSeason(): void {
    const saved = loadSeason();
    if (!saved) return;
    this.champion = saved;
    if (seasonOver(saved)) this.showFinale();
    else this.goPaddock();
  }

  startSeason(settings: RaceSettings): void {
    this.champion = newSeason({ ...settings, setup: { ...settings.setup } }, randomSeed());
    saveSeason(this.champion);
    this.goPaddock();
  }

  /** The paddock of the next Grand Prix of the championship. */
  private goPaddock(): void {
    this.mode = 'menu';
    this.ensureAttract();
    this.music('menu');
    this.backdrop(true);
    this.mount(createPaddockScreen(this));
  }

  beginRound(): void {
    const info = this.nextRound();
    if (!info || !this.champion) return;
    this.current = {
      event: info.event,
      settings: this.champion.settings,
      conditions: info.conditions,
      seed: roundSeed(this.champion.seed, info.round),
      round: info.round,
      circuit: -1,
      grid: null,
    };
    this.startRace();
  }

  startQuickRace(settings: RaceSettings, circuit: number): void {
    const event = CIRCUITS[Math.min(Math.max(0, circuit), CIRCUITS.length - 1)]!;
    const seed = randomSeed();
    this.champion = null;
    this.current = { event, settings: { ...settings, setup: { ...settings.setup } }, conditions: this.conditions(event, settings, seed), seed, round: null, circuit, grid: null };
    this.startRace();
  }

  raceAgain(): void {
    const c = this.current;
    if (c && c.round === null) this.startQuickRace(c.settings, c.circuit);
  }

  private showFinale(): void {
    this.mode = 'menu';
    this.ensureAttract();
    this.music('menu');
    this.backdrop(true);
    this.mount(createFinaleScreen(this));
  }

  /**
   * Starts what comes first of the race that was set up (`current`): the qualifying session that makes the grid, or the race itself
   * once there is a grid. The pause menu's RESTART starts it over, with the very same start.
   */
  private startRace(): void {
    const c = this.current;
    if (!c) return;
    const track = buildCircuit(c.event);
    this.disposeView();
    const session = c.settings.qualifying === 'full' && !c.grid;
    const race = session
      ? createQualifying(track, c.settings, c.conditions, c.seed, { assist: this.cfg.aids })
      : createRace(track, c.settings, c.conditions, c.seed, { assist: this.cfg.aids, grid: c.grid ?? undefined });
    this.night = c.conditions.night;
    this.view = new RaceView(race, {
      audio: this.audio,
      hud: true,
      keys: () => this.controlLabels(),
      venue: { name: c.event.venue, code: c.event.code },
      rumble: (amount) => this.haptics.shake(0, amount),
      // Night is only how a race looks, so it can be switched in the middle of one.
      night: () => this.night,
      touch: () => this.touchView(),
    });
    this.mode = 'race';
    this.paused = false;
    this.raceEnded = false;
    this.releaseControls();
    this.hideUi();
    // Each kind of track has its own song, and a race at night has the night one; its intro is timed to end as the lights go out
    // (a session has no lights: its song starts at once).
    const songId = c.conditions.night ? 'neon' : THEME_SONG[track.theme];
    const intro = loadSong(songId).introSeconds;
    this.music('race', { song: songId, fresh: true, leadIn: session ? 0 : Math.max(0, race.goAt - intro - 0.12) });
  }

  restartRace(): void {
    this.startRace();
  }

  startFromGrid(): void {
    this.startRace();
  }

  endSession(): void {
    const view = this.view;
    if (!view || view.race.kind !== 'qualifying') return;
    this.resume();
    view.race.skip();
  }

  /* ----------------------------------------------------------- race ending */

  private checkRaceEnd(dt: number): void {
    const view = this.view;
    if (!view || this.paused) return;
    if (!this.raceEnded && view.race.phase === 'over') {
      this.raceEnded = true;
      this.endTimer = END_DELAY;
      this.audio.silenceLoops();
    }
    if (this.raceEnded) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) {
        if (view.race.kind === 'qualifying') this.finishSession();
        else this.finishRace();
      }
    }
  }

  /** The qualifying session is over: the grid screen shows how it went, and the race starts from there. */
  private finishSession(): void {
    const view = this.view;
    const c = this.current;
    if (!view || !c) return;
    const race = view.race;
    c.grid = race.gridFromSession();
    this.mode = 'results';
    view.paused = true;
    this.raceEnded = false;
    this.backdrop(true);
    this.mount(createGridScreen(this, { entries: race.qualifyingResults(), event: c.event, driver: c.settings.driver, length: race.sessionLength }));
    this.music('menu');
  }

  private finishRace(): void {
    const view = this.view;
    const c = this.current;
    if (!view || !c) return;
    const results = view.race.results();
    this.mode = 'results';
    view.paused = true;
    this.raceEnded = false;
    this.backdrop(true);
    let season: Season | null = null;
    if (c.round !== null && this.champion) {
      const order = results.map((r) => GRID[r.car]!.driver.code);
      const fastest = results.find((r) => r.fastestLap) ?? results[0]!;
      this.champion = recordRound(this.champion, { order, fastest: GRID[fastest.car]!.driver.code, weather: c.conditions.weather, night: c.conditions.night });
      saveSeason(this.champion);
      season = this.champion;
    }
    this.mount(createResultsScreen(this, { results, event: c.event, conditions: c.conditions, laps: view.race.laps, driver: c.settings.driver, season }));
    this.music('menu');
  }

  afterResults(): void {
    const season = this.champion;
    if (!season) return;
    this.disposeView();
    if (seasonOver(season)) this.showFinale();
    else this.goPaddock();
  }

  /* ---------------------------------------------------------------- pause */

  private pause(): void {
    if (this.mode !== 'race' || this.paused || !this.view) return;
    this.freeze();
    this.mount(createPauseScreen(this, { quick: this.current?.round === null, session: this.view.race.kind === 'qualifying' }));
  }

  /** Stops the race and the sound of it; whatever menu comes next is up to the caller. */
  private freeze(): void {
    if (!this.view) return;
    this.paused = true;
    this.view.paused = true;
    this.audio.silenceLoops();
    this.releaseControls();
    this.backdrop(true);
  }

  resume(): void {
    if (!this.view) return;
    this.paused = false;
    this.view.paused = false;
    this.releaseControls();
    this.hideUi();
  }

  /* --------------------------------------------------------------- attract */

  private disposeView(): void {
    this.view?.dispose();
    this.view = null;
  }

  /** The race behind the menus is the computer's: after a race of the player's (frozen under the results) a new one starts. */
  private ensureAttract(): void {
    if (!this.view || this.view.race.humans.length) this.startAttract();
  }

  /** The race of computer drivers that runs behind the menus: a different circuit, and sometimes the rain or the night, every time. */
  private startAttract(): void {
    this.disposeView();
    const seed = randomSeed();
    const event = CIRCUITS[seed % CIRCUITS.length]!;
    const settings: RaceSettings = { ...DEFAULT_RACE, setup: { ...DEFAULT_RACE.setup }, laps: 2, difficulty: 'sport' };
    const conditions = this.conditions(event, settings, seed);
    const race = createRace(buildCircuit(event), settings, conditions, seed, { attract: true });
    this.view = new RaceView(race, {
      audio: null,
      hud: false,
      keys: () => this.controlLabels(),
      venue: { name: event.venue, code: event.code },
      night: () => conditions.night,
    });
    this.attractTimer = 0;
  }

  private checkAttract(dt: number): void {
    const view = this.view;
    if (!view || view.race.phase !== 'over') return;
    this.attractTimer += dt;
    if (this.attractTimer > 1.5) this.startAttract();
  }
}
