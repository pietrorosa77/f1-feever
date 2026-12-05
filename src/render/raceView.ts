import type { AudioEngine, EngineFeed } from '../core/audio';
import { clamp, lerp, wrapAngle } from '../core/math';
import { touchZoom } from '../core/touch';
import type { Car } from '../game/car';
import { PACE, SIM_DT, TYRES, TYRE_ORDER } from '../game/data';
import type { Race, RaceEvent } from '../game/race';
import type { LapRecord } from '../game/records';
import { TrackPoint } from '../game/track';
import { drawBoostFlame } from './boostFlame';
import { Effects, drawRainOverlay, drawSpeedVignette } from './effects';
import { PIT_COLOR, PURPLE, drawHud, formatLap, ordinal, type Banner, type FeedItem, type HudKeys, type HudState } from './hud';
import { viewScale } from './layout';
import { NightLayer } from './nightLayer';
import { drawDebrisArt, drawOilArt } from './roadArt';
import { drawSessionHud } from './sessionHud';
import { drawCarShadow, drawCarSprite, lookOf, prepareCarSprites, traceCarBody, type CarLook } from './sprites';
import { tilesPerView } from './tileCache';
import { drawTouchControls, type TouchView } from './touchHud';
import { TrackView, type ViewRect } from './trackView';

const MAX_STEPS_PER_FRAME = 8;
/** When the player has skipped to the results, how many milliseconds of a frame the rest of the race may take. */
const SKIP_MS = 10;
/** A frame that took longer than this (milliseconds) was a slow one. */
const SLOW_FRAME_MS = 24;
/** Tyre marks are printed into the ground this often (seconds): in batches, so a frame is not spent on every car's marks. */
const SKID_PRINT_EVERY = 0.05;
/** Camera zoom when standing still and at top speed: zooming out as you speed up shows the corners sooner. */
const ZOOM_NEAR = 1.0;
const ZOOM_FAR = 0.5;
/** The share of the top speed at which the camera is as far out as it goes. */
const ZOOM_FULL_AT = 0.82;
/** The battery deployed pulls the camera back a little further, as a punch of speed. */
const BOOST_ZOOM = 0.07;
/** How far ahead of the car the camera looks, in seconds of travel, and the most it may (a share of half the view): a fast car sees what is coming. */
const CAMERA_LEAD = 0.55;
const LEAD_SHARE = 0.56;
/** The track tiles are stored at the on-screen scale of a typical zoom, so they are rarely magnified. */
const TILE_ZOOM = 0.85;
/** Rival engines are heard within this distance (world units), at most this many at once. */
const ENGINE_RANGE = 900;
const RIVAL_ENGINES = 3;
const RIVAL_ENGINE_GAIN = 0.55;
/** The name tags of the rivals show within this distance of the car being followed (world units). */
const TAG_RANGE = 640;
/** A view with nobody to follow switches to another car this often (seconds). */
const FOLLOW_EVERY = 9;
const ATLASES = 2;

interface Camera {
  x: number;
  y: number;
  zoom: number;
  shake: number;
  ready: boolean;
}

export interface RaceViewOptions {
  audio: AudioEngine | null;
  hud: boolean;
  /** What the controls are called on screen, asked for again each frame so a change of device shows up straight away. */
  keys: () => HudKeys;
  /** The circuit as the HUD names it. */
  venue: { name: string; code: string };
  /** The record of the circuit for this kind of race (a lap of a race, or of a session): shown, and beaten live. */
  record?: LapRecord | null;
  /** Called with the size of a camera shake the view just got, to make the game pad rumble. */
  rumble?: (amount: number) => void;
  /** Asked for again each frame: whether the race is shown at night (see `nightLayer.ts`). Without it, always by day. */
  night?: () => boolean;
  /** Asked for again each frame: the touch controls to draw over the picture, or null when the race is not played by touch. */
  touch?: () => TouchView | null;
}

export class RaceView {
  readonly race: Race;
  readonly trackView: TrackView;
  readonly fx = new Effects();
  paused = false;

  private readonly audio: AudioEngine | null;
  private readonly isNight: () => boolean;
  private readonly getTouch: (() => TouchView | null) | null;
  private readonly rumble: ((amount: number) => void) | null;
  private readonly showHud: boolean;
  private readonly getKeys: () => HudKeys;
  private readonly venue: { name: string; code: string };
  /** The record to beat: the one of the circuit, until a lap in this race takes it. */
  private record: { time: number; driver: string; you: boolean } | null;
  /** Made the first time a frame is drawn at night, so that a race that never is does not pay for it. */
  private nightLayer: NightLayer | null = null;
  /** Seconds left that night mode goes without its coloured glows, because frames have been running late. */
  private nightLean = 0;

  /** The car the camera follows: the player's, or (when nobody plays) the cars at the front in turn. */
  private follow: Car;
  private followAge = 0;
  private readonly cam: Camera = { x: 0, y: 0, zoom: 1, shake: 0, ready: false };
  private readonly view: ViewRect = { x0: 0, y0: 0, x1: 1, y1: 1 };
  private feed: FeedItem[] = [];
  private banner: Banner | null = null;
  private hintTimer = 0;
  /** Whether the car being followed was deploying its battery a moment ago (the sound is of the start of it). */
  private boostOn = false;
  /** Seconds left that a second press of the confirm key ends the session. */
  private endAsked = 0;
  private wrongTimer = 0;
  private stuckTimer = 0;
  private resetCooldown = 0;
  private gunClock = 0;
  private accumulator = 0;
  private alpha = 0;
  private time = 0;
  /** How long the last frame took, as the game saw it. */
  private frameMs = 0;
  private skidClock = 0;
  private readonly pt = new TrackPoint();
  private readonly drawOrder: Car[];
  private readonly looks: CarLook[] = [];
  private readonly engineFeeds: EngineFeed[] = [];
  private readonly feedPool: EngineFeed[] = [];
  private readonly nearbyRivals: { car: Car; d2: number }[] = [];
  private glow: HTMLCanvasElement | null = null;

  constructor(race: Race, opts: RaceViewOptions) {
    this.race = race;
    this.audio = opts.audio;
    this.rumble = opts.rumble ?? null;
    this.isNight = opts.night ?? (() => false);
    this.getTouch = opts.touch ?? null;
    this.showHud = opts.hud;
    this.getKeys = opts.keys;
    this.venue = opts.venue;
    this.record = opts.record ? { time: opts.record.time, driver: opts.record.driver, you: opts.record.you } : null;
    this.follow = race.humans[0]?.car ?? race.order[0] ?? race.cars[0]!;
    this.drawOrder = [...race.cars];
    this.trackView = new TrackView(race.track, race.weather === 'rain', ATLASES, race.kind === 'qualifying');
    for (const car of race.cars) this.looks[car.index] = lookOf(car.entry.team, car.entry.driver);
    prepareCarSprites(this.looks.filter(Boolean), TYRE_ORDER.map((id) => TYRES[id].color));
    race.onEvent = (e) => this.onEvent(e);
    this.snapCamera();
  }

  dispose(): void {
    this.race.onEvent = null;
    this.audio?.silenceLoops();
    this.trackView.dispose();
  }

  /** The car being followed. */
  get focus(): Car {
    return this.follow;
  }

  /* ------------------------------------------------------------------ controls */

  /** Puts the player's car back on the road (the reset key). */
  requestReset(): void {
    const car = this.race.humans[0]?.car;
    if (!car || this.race.phase !== 'running' || this.resetCooldown > 0 || car.pitStage !== 'none' || car.finished || car.out !== null) return;
    this.race.respawn(car);
    this.resetCooldown = 4;
    this.snapCamera();
  }

  /**
   * The pit key. In a race it calls the car into the pits at the end of the lap, or takes the call back. In a qualifying session it sends
   * the car out of its garage, and out on the track it calls the car back in at the end of the lap.
   */
  requestPit(): void {
    const race = this.race;
    const car = race.humans[0]?.car;
    if (!car || !race.track.pit || race.phase !== 'running' || car.finished) return;
    if (race.kind === 'qualifying' && car.pitStage === 'garage') {
      if (race.goOut(car)) {
        this.audio?.play('select', { volume: 0.7 });
        this.say(`GOING OUT  -  ${TYRES[car.pitTyre].name.toUpperCase()} TYRES`, TYRES[car.pitTyre].color, 2.6);
      } else {
        this.say('THE CHEQUERED FLAG HAS FALLEN', '#ffffff', 2.4);
      }
      return;
    }
    if (car.pitStage !== 'none') return;
    const wanted = race.togglePit(car);
    this.audio?.play('select', { volume: 0.7 });
    if (race.kind === 'qualifying') this.say(wanted ? 'BOX BOX  -  BACK IN THE PITS AT THE END OF THE LAP' : 'PIT CALL CANCELLED', wanted ? PIT_COLOR : '#ffffff', 2.6);
    else this.say(wanted ? `BOX BOX  -  ${TYRES[car.pitTyre].name.toUpperCase()} TYRES AT THE END OF THE LAP` : 'PIT CALL CANCELLED', wanted ? PIT_COLOR : '#ffffff', 2.6);
  }

  /** Picks the tyres for the next stop (or, in the garage, for the next run). */
  cycleTyre(): void {
    const car = this.race.humans[0]?.car;
    if (!car || !this.race.track.pit || (car.pitStage !== 'none' && car.pitStage !== 'garage')) return;
    const id = this.race.chooseTyre(car, 1);
    this.audio?.play('move', { volume: 0.8 });
    this.say(`PIT TYRES: ${TYRES[id].name.toUpperCase()}`, TYRES[id].color, 2);
  }

  /** The confirm key: skips to the results once the race is over for the player; in a session it ends it, asking twice so that a slip costs nothing. */
  confirm(): void {
    const race = this.race;
    if (race.skipping) return;
    if (race.humansDone) {
      race.skipAhead();
      return;
    }
    if (!race.canEndSession) return;
    if (this.endAsked > 0) {
      race.skipAhead();
      return;
    }
    this.endAsked = 3;
    this.say('PRESS ENTER AGAIN TO END THE SESSION', '#ffffff', 3);
  }

  /* ------------------------------------------------------------------ update */

  update(frameDt: number): void {
    if (this.paused) return;
    const dt = Math.min(frameDt, 0.1);
    this.frameMs = frameDt * 1000;
    this.nightLean = this.frameMs > SLOW_FRAME_MS ? 2 : Math.max(0, this.nightLean - dt);
    this.time += dt;
    this.resetCooldown = Math.max(0, this.resetCooldown - dt);

    this.accumulator += dt;
    let steps = 0;
    if (this.race.skipping) {
      // The player skipped to the results: the rest of the race is run on, as much as a frame can spare.
      this.race.advance(SKIP_MS);
      this.accumulator = 0;
    } else {
      while (this.accumulator >= SIM_DT && steps < MAX_STEPS_PER_FRAME) {
        this.race.step(SIM_DT);
        this.accumulator -= SIM_DT;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;
    }
    this.alpha = this.accumulator / SIM_DT;

    // While the rest of the race is run on, the picture stays where it is: the cars go by far faster than the ground can be drawn for them.
    if (!this.race.skipping) {
      this.updateFollow(dt);
      this.updateCamera(dt);
    }
    this.fx.update(dt, this.race, [this.view], this.trackView.theme.shoulder);
    if (this.race.phase === 'running') this.fx.emitAir(dt, this.follow, this.view);
    this.skidClock += dt;
    if (this.skidClock >= SKID_PRINT_EVERY) {
      this.skidClock = 0;
      this.trackView.stampSkids(this.fx.takeSkids());
    }
    this.updateMessages(dt);
    this.updateAudio(dt);
    this.updateDriverState(dt);
  }

  /**
   * Whoever plays is followed, until the car is out of the race and the marshals have taken it away: then the car at the front is.
   * With nobody at the controls the view goes from one of the leading cars to the next.
   */
  private updateFollow(dt: number): void {
    const human = this.race.humans[0];
    if (human && !human.car.gone) {
      this.follow = human.car;
      return;
    }
    this.followAge += dt;
    if (this.followAge > FOLLOW_EVERY || this.follow.finished || this.follow.gone || (human && this.follow === human.car)) {
      const order = this.race.order;
      const front = order.filter((c) => !c.finished && c.out === null).slice(0, 6);
      const at = Math.max(0, front.indexOf(this.follow));
      this.follow = front[(at + 1) % Math.max(1, front.length)] ?? order.find((c) => !c.gone) ?? this.follow;
      this.followAge = 0;
    }
  }

  private interpolated(car: Car): { x: number; y: number; a: number } {
    return {
      x: lerp(car.px, car.x, this.alpha),
      y: lerp(car.py, car.y, this.alpha),
      a: car.pa + wrapAngle(car.angle - car.pa) * this.alpha,
    };
  }

  private snapCamera(): void {
    const f = this.follow;
    this.cam.x = f.x;
    this.cam.y = f.y;
    this.cam.zoom = 1;
    this.cam.ready = true;
  }

  private updateCamera(dt: number): void {
    const f = this.follow;
    const cam = this.cam;
    const p = this.interpolated(f);
    const halfW = (this.view.x1 - this.view.x0) / 2;
    const halfH = (this.view.y1 - this.view.y0) / 2;
    const limitX = halfW > 50 ? halfW * LEAD_SHARE : Infinity;
    const limitY = halfH > 50 ? halfH * LEAD_SHARE : Infinity;
    const tx = p.x + clamp(f.vx * CAMERA_LEAD, -limitX, limitX);
    const ty = p.y + clamp(f.vy * CAMERA_LEAD, -limitY, limitY);
    const zoomTarget = lerp(ZOOM_NEAR, ZOOM_FAR, clamp(f.speed / (f.base.topSpeed * ZOOM_FULL_AT), 0, 1)) * (1 - BOOST_ZOOM * f.boost);
    if (!cam.ready) this.snapCamera();
    const k = 1 - Math.exp(-6 * dt);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    cam.zoom += (zoomTarget - cam.zoom) * (1 - Math.exp(-2.2 * dt));
    cam.shake *= Math.exp(-9 * dt);
  }

  private updateMessages(dt: number): void {
    for (const item of this.feed) item.ttl -= dt;
    this.feed = this.feed.filter((f) => f.ttl > 0);
    if (this.banner) {
      this.banner.age += dt;
      if (this.banner.age > this.banner.ttl) this.banner = null;
    }
    this.hintTimer = Math.max(0, this.hintTimer - dt);
    this.endAsked = Math.max(0, this.endAsked - dt);
  }

  private updateAudio(dt: number): void {
    const a = this.audio;
    if (!a) return;
    const race = this.race;
    const grid = race.phase === 'countdown';
    const feeds = this.engineFeeds;
    feeds.length = 0;
    let slot = 0;

    // The engine of the car being followed is always heard; on the grid the player can rev it before the lights go out.
    const f = this.follow;
    const human = race.humans[0];
    if (race.phase !== 'over' || !human) {
      const throttle = grid && human ? (human.keys.up ? 1 : 0) : f.input.throttle;
      feeds.push(this.engineFeed(slot++, f, f.speed / f.spec.topSpeed, throttle, 1, 0, true));
    }

    // The closest rivals, kept in an insertion-sorted list of a few.
    const near = this.nearbyRivals;
    near.length = 0;
    if (race.phase !== 'over') {
      for (const car of race.cars) {
        if (car === f || car.gone || car.out !== null) continue;
        const dx = car.x - f.x;
        const dy = car.y - f.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > ENGINE_RANGE * ENGINE_RANGE) continue;
        let at = near.length;
        while (at > 0 && near[at - 1]!.d2 > d2) at--;
        if (at >= RIVAL_ENGINES) continue;
        near.splice(at, 0, { car, d2 });
        if (near.length > RIVAL_ENGINES) near.pop();
      }
      near.forEach(({ car, d2 }) => {
        const fall = Math.pow(1 - Math.sqrt(d2) / ENGINE_RANGE, 1.6) * RIVAL_ENGINE_GAIN;
        feeds.push(this.engineFeed(slot++, car, car.speed / car.spec.topSpeed, car.input.throttle, fall, (car.x - f.x) / 700, false));
      });
    }
    a.setEngines(feeds, dt);

    let skid = 0;
    if (race.phase === 'running') skid = f.skid * Math.min(1, f.speed / (200 * PACE));
    a.setSkid(skid);
    a.setRain(race.phase !== 'over' ? race.rain : 0);
    // The air rushing by: nothing under a third of the top speed, and more and more of it as the car goes flat out.
    a.setWind(race.phase === 'running' && f.pitStage === 'none' ? clamp((f.speed / f.base.topSpeed - 0.33) / 0.67, 0, 1) : 0);

    // The whoosh of the battery being deployed, as the boost begins.
    const boosting = f.boost > 0.3 && f.pitStage === 'none';
    if (boosting && !this.boostOn) a.play('boost', { volume: f.overtake ? 0.9 : 0.6 });
    this.boostOn = boosting;

    // The wheel guns of the stop.
    if (f.pitStage === 'service') {
      this.gunClock -= dt;
      if (this.gunClock <= 0 && f.pitTime > 0.3) {
        a.play('gun', { volume: 0.7 });
        this.gunClock = 0.42;
      }
    } else {
      this.gunClock = 0;
    }
  }

  /** Reuses a few feed objects so the audio update does not allocate every frame. */
  private engineFeed(slot: number, car: Car, speed: number, throttle: number, volume: number, pan: number, own: boolean): EngineFeed {
    const feed = (this.feedPool[slot] ??= { id: slot, model: car.spec.modelId, speed: 0, throttle: 0, volume: 0, pan: 0, own });
    feed.id = car.index;
    feed.model = car.spec.modelId;
    feed.speed = speed;
    feed.throttle = throttle;
    feed.volume = volume;
    feed.pan = clamp(pan, -1, 1);
    feed.own = own;
    return feed;
  }

  private updateDriverState(dt: number): void {
    const f = this.follow;
    const race = this.race;
    if (race.phase !== 'running' || f.finished || f.pitStage !== 'none' || f.out !== null) {
      this.wrongTimer = 0;
      this.stuckTimer = 0;
      return;
    }
    race.track.pointAt(f.loc.s, this.pt);
    const heading = Math.atan2(f.vy, f.vx);
    const wrong = f.speed > 100 * PACE && Math.abs(wrapAngle(heading - this.pt.angle)) > 2.2;
    this.wrongTimer = wrong ? this.wrongTimer + dt : Math.max(0, this.wrongTimer - dt * 2);
    this.stuckTimer = f.speed < 25 * PACE ? this.stuckTimer + dt : 0;
  }

  /* ------------------------------------------------------------------ events */

  /** What the player hears of something at (x, y): loud right next to the followed car, and from the side it is on. */
  private spatial(x: number, y: number): { volume: number; pan: number } {
    const f = this.follow;
    return { volume: Math.pow(clamp(1 - Math.hypot(x - f.x, y - f.y) / 1200, 0, 1), 1.4), pan: clamp((x - f.x) / 800, -1, 1) };
  }

  private shake(amount: number): void {
    this.cam.shake = Math.min(14, this.cam.shake + amount);
    this.rumble?.(amount);
  }

  private say(text: string, color = '#ffffff', ttl = 3.6): void {
    this.feed.push({ text, color, ttl });
    if (this.feed.length > 5) this.feed.shift();
  }

  private announce(b: Omit<Banner, 'age'>): void {
    this.banner = { ...b, age: 0 };
  }

  private onEvent(e: RaceEvent): void {
    // While the rest of the race is run on at once, nobody is told about it.
    if (this.race.skipping) return;
    this.fx.handle(e);
    const a = this.audio;
    const cars = this.race.cars;
    switch (e.type) {
      case 'light':
        a?.play('light');
        break;
      case 'go':
        a?.play('go');
        this.announce({ text: 'GO!', color: '#7dff9a', ttl: 1.1, pop: true });
        this.hintTimer = 9;
        break;
      case 'impact': {
        const s = this.spatial(e.x, e.y);
        const strength = clamp(e.strength / 400, 0.2, 1);
        a?.play(e.wall ? 'wall' : 'bump', { volume: s.volume * strength, pan: s.pan });
        if (cars[e.car] === this.follow) this.shake(clamp(e.strength / 70, 0, 8));
        break;
      }
      case 'respawn':
        if (cars[e.car] === this.follow) this.say('BACK ON THE ROAD', '#ffffff', 2);
        break;
      case 'lap': {
        const car = cars[e.car]!;
        const session = this.race.kind === 'qualifying';
        // A lap that is quicker than the record of the circuit is the record, for the rest of the race. (A race of one lap has the
        // start in its lap, which no lap of the record has.)
        if (this.record && e.time < this.record.time && (session || this.race.laps > 1)) {
          this.record = { time: e.time, driver: car.entry.driver.name, you: car.human };
          if (car === this.follow && car.human) {
            a?.play('best');
            this.announce({ text: 'TRACK RECORD', sub: formatLap(e.time), color: '#ffd23f', ttl: 2.6, pop: true });
          } else {
            this.say(`TRACK RECORD  ${car.entry.driver.code}  ${formatLap(e.time)}`, '#ffd23f', 3.4);
          }
        }
        if (car === this.follow) {
          a?.play(e.best ? 'best' : 'lap');
          const left = this.race.laps - e.lap;
          this.say(`${session ? 'TIMED LAP' : `LAP ${e.lap}`}  ${formatLap(e.time)}${e.best ? '  BEST!' : ''}`, e.best ? '#9fe3ff' : '#ffffff', 3.2);
          if (!session && left === 1 && !car.finished) this.announce({ text: 'FINAL LAP', color: '#ffd23f', ttl: 1.8, pop: true });
        }
        if (e.fastest && (session || this.race.laps > 1)) {
          this.say(`${session ? 'POLE LAP' : 'FASTEST LAP'}  ${car.entry.driver.code}  ${formatLap(e.time)}`, PURPLE, 3.4);
          if (car !== this.follow) a?.play('best', { volume: 0.45 });
        }
        break;
      }
      case 'finish': {
        const car = cars[e.car]!;
        if (car === this.follow && car.human) {
          a?.play('finish');
          this.announce({ text: 'FINISH!', sub: `${e.position}${ordinal(e.position).toLowerCase()} place`, color: '#ffd23f', ttl: 3.2, pop: true });
        } else if (e.position === 1) {
          a?.play('siren', { volume: 0.5 });
          this.say(`${car.fullName} wins the race`, '#ffd23f', 3.6);
        }
        break;
      }
      case 'pit': {
        const car = cars[e.car]!;
        if (car !== this.follow) break;
        const session = this.race.kind === 'qualifying';
        if (e.stage === 'enter') {
          a?.play('pit', { volume: 0.7 });
          this.say('PIT LANE  -  LIMITER ON', PIT_COLOR, 2.8);
        } else if (e.stage === 'stop') {
          a?.play('pit');
          if (!session) {
            this.announce({ text: 'PIT STOP', sub: `${TYRES[car.pitTyre].name.toUpperCase()} TYRES`, color: PIT_COLOR, ttl: 1.4 });
            this.gunClock = 0.15;
          } else if (car.pitStage === 'service') {
            this.announce({ text: 'TYRES ON', sub: `${TYRES[car.pitTyre].name.toUpperCase()}`, color: TYRES[car.pitTyre].color, ttl: 1.4 });
            this.gunClock = 0.15;
          } else {
            this.say('BACK IN THE GARAGE', PIT_COLOR, 2.4);
          }
        } else if (e.stage === 'go') {
          a?.play('repair', { volume: 0.8 });
          this.announce({ text: 'GO GO GO', color: '#7dff9a', ttl: 1, pop: true });
          // The first seconds of a run out of the garage: the keys of the car are shown again.
          if (session) this.hintTimer = 9;
        } else {
          this.say(session ? 'OUT LAP  -  WARM THE TYRES: THE NEXT LAP IS TIMED' : `BACK ON TRACK  -  ${TYRES[car.tyre].name.toUpperCase()} TYRES`, TYRES[car.tyre].color, 3);
        }
        break;
      }
      case 'spin': {
        const car = cars[e.car]!;
        const s = this.spatial(e.x, e.y);
        a?.play('spin', { volume: Math.max(0.25, s.volume), pan: s.pan });
        if (car === this.follow) {
          this.shake(6);
          this.say(e.cause === 'oil' ? 'OIL ON THE ROAD  -  SPIN!' : e.cause === 'wet' ? 'SLICKS IN THE WET  -  YOU LOST THE REAR!' : 'DEBRIS  -  SPIN!', '#ffb21a', 2.6);
        }
        break;
      }
      case 'weather':
        if (e.stage === 'warning') {
          this.say('DARK CLOUDS  -  RAIN IS COMING', '#9fd0ff', 4);
        } else {
          a?.play('siren', { volume: 0.25 });
          this.announce({ text: 'RAIN!', sub: 'wet tyres are the ones that grip', color: '#9fd0ff', ttl: 2.6, pop: true });
        }
        break;
      case 'penalty': {
        const car = cars[e.car]!;
        if (car === this.follow && car.human) this.say(`+${e.seconds} s PENALTY  -  NO PIT STOP MADE`, '#ff6b5a', 4);
        break;
      }
      case 'out': {
        const car = cars[e.car]!;
        const session = this.race.kind === 'qualifying';
        const why = e.reason === 'wheel' ? 'A WHEEL HAS COME OFF' : e.reason === 'steering' ? 'THE STEERING HAS BROKEN' : 'OUT OF FUEL';
        const s = this.spatial(e.x, e.y);
        if (e.reason !== 'fuel') a?.play('wall', { volume: Math.max(0.3, s.volume), pan: s.pan });
        if (car === this.follow && car.human) {
          this.shake(e.reason === 'fuel' ? 0 : 10);
          this.announce({ text: session ? 'OUT OF THE SESSION' : 'YOU ARE OUT', sub: why, color: '#ff5a4a', ttl: 6, pop: true });
        } else {
          this.say(`${car.entry.driver.code}  OUT  -  ${e.reason === 'wheel' ? 'WHEEL' : e.reason === 'steering' ? 'STEERING' : 'NO FUEL'}`, '#ff8a6a', 3.4);
        }
        break;
      }
      case 'flag':
        a?.play('siren', { volume: 0.6 });
        this.announce({ text: 'CHEQUERED FLAG', sub: 'a lap already begun still counts', color: '#ffffff', ttl: 3, pop: true });
        break;
      default:
        break;
    }
  }

  /* -------------------------------------------------------------------- draw */

  render(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    // The followed car is drawn last, on top of the others.
    const follow = this.follow;
    this.drawOrder.sort((a, b) => (a === follow ? 1 : 0) - (b === follow ? 1 : 0));
    // Touch controls go over the picture, and the camera is closer on a small screen.
    const touch = this.showHud ? (this.getTouch?.() ?? null) : null;
    const base = viewScale(H) * (touch ? touchZoom(touch.layout.height) : 1);
    const tiles = {
      ppu: base * TILE_ZOOM,
      spanW: W / (base * ZOOM_FAR),
      spanH: H / (base * ZOOM_FAR),
      maxTiles: tilesPerView(1, ATLASES),
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.renderWorld(ctx, W, H, base, tiles);
    if (this.showHud) this.renderHud(ctx, W, H, touch);
  }

  /** How many tiles to build ahead of the camera in a frame, on average (see `TileRequest.rate`). */
  private tileRate(): number {
    const late = this.frameMs > SLOW_FRAME_MS;
    if (this.race.phase === 'countdown') return late ? 1 : 3;
    return late ? 0.25 : 1;
  }

  private renderWorld(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, tiles: { ppu: number; spanW: number; spanH: number; maxTiles: number }): void {
    const race = this.race;
    const cam = this.cam;
    const scale = base * cam.zoom;
    const halfW = w / 2 / scale;
    const halfH = h / 2 / scale;
    const view = this.view;
    view.x0 = cam.x - halfW;
    view.y0 = cam.y - halfH;
    view.x1 = cam.x + halfW;
    view.y1 = cam.y + halfH;

    ctx.fillStyle = this.trackView.theme.ground;
    ctx.fillRect(0, 0, w, h);

    const sx = (Math.random() - 0.5) * 2 * cam.shake * (h / 900);
    const sy = (Math.random() - 0.5) * 2 * cam.shake * (h / 900);
    ctx.save();
    ctx.translate(w / 2 + sx, h / 2 + sy);
    ctx.scale(scale, scale);
    ctx.translate(-cam.x, -cam.y);

    const f = this.follow;
    this.trackView.drawCached(ctx, view, scale, {
      ...tiles,
      lookX: f.vx * 1.2,
      lookY: f.vy * 1.2,
      budgetMs: race.phase === 'countdown' ? 10 : 2.5,
      // Tiles take the graphics card far longer than they take to record, so they are built a few at a time: a lot on the grid,
      // where nothing moves, one a frame while racing, and fewer still when frames are already running late.
      rate: this.tileRate(),
    });
    // A shower over a road that was baked dry: the ground and the road go dull as the rain sets in (a race that began wet has it in its tiles).
    if (race.weather === 'dry' && race.wetness > 0.01) {
      ctx.fillStyle = `rgba(16,28,46,${(0.24 * race.wetness).toFixed(3)})`;
      ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    }
    this.drawHazards(ctx, view);
    this.fx.drawWakes(ctx, view, race);
    this.fx.drawAir(ctx, view, race.wetness > 0.5 ? '205,222,240' : this.isNight() ? '170,205,255' : '255,255,255', (2.2 * (h / 900)) / scale);
    this.drawCars(ctx, view, scale);
    this.fx.drawParticles(ctx, view);
    this.trackView.drawTop(ctx, view);
    ctx.restore();

    // The edges of the picture close in as the car goes flat out.
    drawSpeedVignette(ctx, w, h, f.pitStage === 'none' ? f.speed / f.base.topSpeed : 0);
    drawRainOverlay(ctx, w, h, this.time, h / 900, race.rain);
    // At night the dark goes over the whole picture of the world, and under the HUD.
    if (this.isNight()) {
      this.nightLayer ??= new NightLayer();
      this.nightLayer.draw(ctx, { race, fx: this.fx, view, camX: cam.x, camY: cam.y, scale, w, h, shakeX: sx, shakeY: sy, alpha: this.alpha, time: this.time, lean: this.nightLean > 0 });
    }
  }

  private renderHud(ctx: CanvasRenderingContext2D, W: number, H: number, touch: TouchView | null): void {
    const state = this.hudState(touch);
    drawHud(ctx, W, H, state);
    if (this.race.kind === 'qualifying') drawSessionHud(ctx, W, H, state);
    // The controls are drawn last, every frame, so that a finger on one is answered at once.
    if (touch) drawTouchControls(ctx, state, touch);
  }

  private hudState(touch: TouchView | null): HudState {
    const race = this.race;
    const f = this.follow;
    const human = race.humans[0];
    return {
      race,
      focus: f,
      own: !!human && human.car === f,
      trackView: this.trackView,
      feed: this.feed,
      banner: this.banner,
      showHints: !!human && (this.hintTimer > 0 || race.phase === 'countdown'),
      skipHint: race.humansDone && race.phase === 'running' && !race.skipping,
      wrongWay: this.wrongTimer > 0.8,
      stuckHint: this.stuckTimer > 3,
      autoBrake: !!human && human.assisting > 0,
      endAsked: this.endAsked > 0,
      keys: this.getKeys(),
      touch: touch ? { k: touch.layout.k * touch.px, speedoX: touch.layout.speedo.x * touch.px, speedoBottom: touch.layout.speedo.bottom * touch.px } : undefined,
      venue: this.venue,
      record: this.record,
      night: this.isNight(),
      time: this.time,
    };
  }

  private visible(view: ViewRect, x: number, y: number, m: number): boolean {
    return x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
  }

  /** Whether a car is on the stretch of road that crosses over another. */
  private onBridge(car: Car): boolean {
    const bridge = this.race.track.bridge;
    return !!bridge && this.near(car.loc.s, bridge.over, bridge.half + 30);
  }

  /** Whether a car is on the stretch of road that goes under the bridge, where the deck hides it. */
  private underBridge(car: Car): boolean {
    const bridge = this.race.track.bridge;
    return !!bridge && this.near(car.loc.s, bridge.under, bridge.half + 30);
  }

  /** Whether two places along the lap are within `d` of each other (the lap is a loop). */
  private near(a: number, b: number, d: number): boolean {
    const L = this.race.track.length;
    let gap = Math.abs(a - b);
    if (gap > L / 2) gap = L - gap;
    return gap <= d;
  }

  /** The oil and the pieces of cars that lie on the road, under the cars. */
  private drawHazards(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    for (const h of this.race.hazards.list) {
      if (!this.visible(view, h.x, h.y, h.r + 30)) continue;
      if (h.kind === 'oil') drawOilArt(ctx, h);
      else drawDebrisArt(ctx, h);
    }
  }

  private drawCars(ctx: CanvasRenderingContext2D, view: ViewRect, scale: number): void {
    const bridge = this.race.track.bridge;
    const high: Car[] = [];
    for (const car of this.drawOrder) {
      // A wreck that the marshals have taken away is not there.
      if (car.gone) continue;
      const p = this.interpolated(car);
      if (!this.visible(view, p.x, p.y, 120)) continue;
      if (bridge && this.onBridge(car)) {
        high.push(car);
        continue;
      }
      this.drawCar(ctx, car, p.x, p.y, p.a);
    }
    // The cars on a bridge go over the road beneath, which in turn goes under them: the deck is drawn between the two groups.
    if (bridge) {
      this.trackView.drawBridge(ctx, view);
      for (const car of high) {
        const p = this.interpolated(car);
        this.drawCar(ctx, car, p.x, p.y, p.a);
      }
    }
    this.drawTags(ctx, view, scale);

    // A bobbing arrow over the player's car at the start.
    const human = this.race.humans[0]?.car;
    if (human) {
      const p = this.interpolated(human);
      if (this.visible(view, p.x, p.y, 120) && (this.race.phase === 'countdown' || this.race.time < 5 || human.invuln > 0.3)) {
        const bob = Math.sin(this.time * 6) * 3;
        const k = human.spec.length / 50;
        ctx.save();
        ctx.translate(p.x, p.y - human.spec.length * 0.5 - 18 * k + bob);
        ctx.scale(k * 0.75, k * 0.75);
        ctx.fillStyle = '#ffd23f';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-9, -8);
        ctx.lineTo(9, -8);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /** The three letters of a driver over the car, for the rivals close to the car being followed: like the timing graphics of a broadcast. */
  private drawTags(ctx: CanvasRenderingContext2D, view: ViewRect, scale: number): void {
    if (scale < 0.42 || !this.showHud) return;
    const f = this.follow;
    const px = 1 / scale;
    ctx.save();
    ctx.font = `italic 900 ${11 * px}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const car of this.drawOrder) {
      if (car === f || car.gone) continue;
      // A car under a bridge is hidden by the deck, and its name would be left floating on it.
      if (this.underBridge(car)) continue;
      // A car parked in its bay in a session is named by its garage: no tag.
      if (car.pitStage === 'garage' || car.pitStage === 'park') continue;
      const p = this.interpolated(car);
      if (!this.visible(view, p.x, p.y, 40)) continue;
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      if (d > TAG_RANGE) continue;
      const w = 30 * px;
      const h = 13 * px;
      const x = p.x;
      const y = p.y - car.spec.length * 0.5 - 14 * px;
      ctx.globalAlpha = 0.9 * clamp(1.6 - d / TAG_RANGE, 0, 1);
      ctx.fillStyle = car.out !== null ? 'rgba(170,30,24,0.9)' : 'rgba(8,10,18,0.78)';
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
      ctx.fill();
      ctx.fillStyle = car.color;
      ctx.fillRect(x - w / 2 + 2 * px, y - h / 2 + 2.5 * px, 2.5 * px, h - 5 * px);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(car.out !== null ? 'OUT' : car.entry.driver.code, x + 2 * px, y + 0.5 * px);
    }
    ctx.restore();
  }

  private drawCar(ctx: CanvasRenderingContext2D, car: Car, x: number, y: number, a: number): void {
    const k = car.spec.length / 50;
    ctx.save();
    ctx.translate(x + 1.7 * k, y + 2.2 * k);
    ctx.rotate(a);
    drawCarShadow(ctx);
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const look = this.looks[car.index]!;
    if (car.invuln > 0 && Math.floor(this.time * 12) % 2 === 0) ctx.globalAlpha = 0.45;
    // The flame of the battery boost goes under the car, so that the tail hides its root.
    if (car.boost > 0.12 && car.pitStage === 'none') drawBoostFlame(ctx, car.spec.length, car.boost, car.overtake);
    drawCarSprite(ctx, look, car.steerVis, TYRES[car.tyre].color, undefined, car.lostWheel);
    if (car.aero > 0.04) this.drawWings(ctx, car);
    this.drawRearLights(ctx, car);
    if (car.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${clamp(car.flash * 5, 0, 0.7)})`;
      traceCarBody(ctx);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * The wings of the active aerodynamics: in X mode (low drag) the flaps of the front and the rear wing lie open, which shows as a bright
   * slot across each, and the tips of the wings glow a little. In Z mode (high downforce) they are shut and nothing is drawn.
   */
  private drawWings(ctx: CanvasRenderingContext2D, car: Car): void {
    const L = car.spec.length;
    const W = car.spec.width;
    const open = car.aero;
    const u = L / 50;
    ctx.save();
    ctx.globalAlpha = Math.min(1, open * 1.4);
    ctx.fillStyle = '#c9f3ff';
    // The rear wing's flap, on its upper edge, across the whole wing; and one on each half of the front wing.
    ctx.fillRect(-L / 2 + 0.02 * L, -0.42 * W, 0.012 * L + u * 0.3, 0.84 * W);
    for (const s of [-1, 1]) ctx.fillRect(L / 2 - 0.085 * L, s * 0.23 * W - 0.17 * W, 0.016 * L + u * 0.3, 0.34 * W);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.55, open * 0.7);
    const glow = this.glowSprite();
    for (const s of [-1, 1]) ctx.drawImage(glow, -L / 2 - 7 * u, s * 0.44 * W - 7 * u, 14 * u, 14 * u);
    ctx.restore();
  }

  /**
   * The lamps at the back of the car. The big one in the middle is the rain light: steadily on whenever the road is wet, as on a real
   * Formula 1 car; the two small ones are the brake lights. Under the brakes they all blaze.
   */
  private drawRearLights(ctx: CanvasRenderingContext2D, car: Car): void {
    const L = car.spec.length;
    const W = car.spec.width;
    const u = L / 50;
    const rain = this.race.wetness > 0.35;
    const braking = car.braking > 0 || car.input.brake > 0.3 || (car.pitStage === 'in' && car.speed > 60 * PACE);
    const tail = -L / 2;
    const on = '#ff2418';
    const off = '#4a1115';

    ctx.fillStyle = rain || braking ? on : off;
    ctx.beginPath();
    ctx.roundRect(tail - u, -2.6 * u, 2.6 * u, 5.2 * u, 0.9 * u);
    ctx.fill();
    ctx.fillStyle = braking ? on : off;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(tail + 0.4 * u, s * 0.44 * W - 1.4 * u, 1.8 * u, 2.8 * u, 0.6 * u);
      ctx.fill();
    }
    if (!rain && !braking) return;
    const glow = this.glowSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = (braking ? 13 : 9) * u;
    ctx.globalAlpha = braking ? 0.85 : 0.6;
    ctx.drawImage(glow, tail - r, -r, r * 2, r * 2);
    if (braking) {
      ctx.globalAlpha = 0.5;
      for (const s of [-1, 1]) ctx.drawImage(glow, tail - 6 * u, s * 0.44 * W - 6 * u, 12 * u, 12 * u);
    }
    ctx.restore();
  }

  /** A soft red glow, made once and drawn wherever a lamp is lit. */
  private glowSprite(): HTMLCanvasElement {
    if (!this.glow) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,70,50,1)');
      grad.addColorStop(0.35, 'rgba(255,40,30,0.45)');
      grad.addColorStop(1, 'rgba(255,30,20,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      this.glow = c;
    }
    return this.glow;
  }
}
