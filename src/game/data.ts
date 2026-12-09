/**
 * The rules of F1 Feever in numbers. The car model, the themes and the way a road is described follow Turbo Mayhem (the physics, the
 * track and the renderer are its own), so everything here is shaped the way those expect it.
 */
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

export type ThemeId = 'meadow' | 'coast' | 'city' | 'desert';
export type Difficulty = 'club' | 'sport' | 'pro';
export type CarModelId = 'formula';
export type Weather = 'dry' | 'rain';

/** The things a themed landscape is dressed with. `stand` is a grandstand: it is placed on purpose, not scattered. */
export type SceneryKind = 'tree' | 'bush' | 'rock' | 'flowers' | 'cactus' | 'palm' | 'building' | 'crates' | 'stand';

/* ---------------------------------------------------------------- the car */

export interface CarModel {
  id: CarModelId;
  name: string;
  length: number;
  width: number;
  mass: number;
  topSpeed: number;
  accel: number;
  brake: number;
  grip: number;
  steer: number;
  hp: number;
  /** Multiplier on off-road drag (lower is better). */
  offroad: number;
}

/**
 * How much bigger an F1 Feever car is than the open-wheeler of Turbo Mayhem (50 by 24 units). Road width is measured in
 * car widths: see `ROAD_CARS`.
 */
export const CAR_SCALE = 2.2;
const BASE_LENGTH = 50;
const BASE_WIDTH = 24;

/**
 * How much faster than the open-wheeler of Turbo Mayhem an F1 Feever car goes, and how much bigger the circuits are for it. Every
 * speed, every acceleration and every distance along the road is made from it, so that a lap takes the time it always did while the
 * car covers twice the road in it: the speed shows (a car this size does ten of its own lengths in a second, the world flows by
 * twice as fast), and nothing about the way it turns, brakes or follows the road changes.
 */
export const PACE = 2;

/**
 * The open-wheeler of Turbo Mayhem, with the same handling, a little tougher (a real racing car does not blow up at the first
 * barrier), drawn and driven bigger, and `PACE` times as fast. Every team's car is this one, a little better or worse at what its
 * rating says.
 */
export const CAR_MODELS: Record<CarModelId, CarModel> = {
  formula: {
    id: 'formula',
    name: 'Open Wheeler',
    length: BASE_LENGTH * CAR_SCALE,
    width: BASE_WIDTH * CAR_SCALE,
    mass: 0.7,
    topSpeed: 630 * PACE,
    accel: 570 * PACE,
    brake: 780 * PACE,
    grip: 1130 * PACE,
    steer: 3.7,
    hp: 100,
    offroad: 1.3,
  },
};
export const CAR_MODEL: CarModel = CAR_MODELS.formula;
/** The moment of inertia the handling was made for: it grows with the size of the car, so a bigger car is not harder to spin. */
export const CAR_INERTIA = (CAR_MODEL.mass * (BASE_LENGTH * BASE_LENGTH + BASE_WIDTH * BASE_WIDTH) * CAR_SCALE) / 12;

/** What the HUD calls a speed: the units a second of the physics, read as km/h so a flat-out car shows what a Formula 1 car does. */
export const KMH = 0.56 / PACE;

/* ------------------------------------------------------------------ themes */

export interface Theme {
  id: ThemeId;
  name: string;
  ground: string;
  groundSpecks: string[];
  shoulder: string;
  shoulderSpecks: string[];
  road: string;
  roadSpecks: string[];
  edgeLine: string;
  centerLine: string;
  curbA: string;
  curbB: string;
  barrier: 'tires' | 'concrete' | 'fence' | 'snow' | 'rock';
  barrierColors: [string, string];
  roadGrip: number;
  offroadGrip: number;
  offroadDrag: number;
  scenery: SceneryKind[];
}

export const THEMES: Record<ThemeId, Theme> = {
  meadow: {
    id: 'meadow',
    name: 'Park circuit',
    ground: '#3f8f3a',
    groundSpecks: ['#357a31', '#4ca145', '#2f6f2c'],
    shoulder: '#8f8760',
    shoulderSpecks: ['#7d764f', '#a39a70', '#6f6847'],
    road: '#464a52',
    roadSpecks: ['#3d4148', '#50555d', '#5a5f67'],
    edgeLine: '#f2f2f2',
    centerLine: '#f6d743',
    curbA: '#d93a3a',
    curbB: '#f2f2f2',
    barrier: 'tires',
    barrierColors: ['#1d1d22', '#e8e8e8'],
    roadGrip: 1.0,
    offroadGrip: 0.62,
    offroadDrag: 0.9,
    scenery: ['tree', 'tree', 'bush', 'flowers', 'rock'],
  },
  coast: {
    id: 'coast',
    name: 'Coastal circuit',
    ground: '#7fa05a',
    groundSpecks: ['#6f9250', '#8fb166', '#648545'],
    shoulder: '#c8b88a',
    shoulderSpecks: ['#b8a878', '#d8c89a', '#a89868'],
    road: '#464a52',
    roadSpecks: ['#3d4148', '#50555d', '#5a5f67'],
    edgeLine: '#f2f2f2',
    centerLine: '#f6d743',
    curbA: '#2f7fd6',
    curbB: '#f2f2f2',
    barrier: 'tires',
    barrierColors: ['#1d1d22', '#dfe6ea'],
    roadGrip: 1.0,
    offroadGrip: 0.6,
    offroadDrag: 0.95,
    scenery: ['palm', 'tree', 'bush', 'rock', 'flowers'],
  },
  city: {
    id: 'city',
    name: 'Street circuit',
    ground: '#666b75',
    groundSpecks: ['#5d626b', '#70757f', '#555a63'],
    shoulder: '#8a8f99',
    shoulderSpecks: ['#7d828c', '#979ca6', '#72777f'],
    road: '#383b42',
    roadSpecks: ['#31343a', '#40434b', '#4a4d55'],
    edgeLine: '#f4f4f4',
    centerLine: '#ffd23f',
    curbA: '#e0e0e0',
    curbB: '#e23b3b',
    barrier: 'concrete',
    barrierColors: ['#b8bcc4', '#e23b3b'],
    roadGrip: 1.0,
    offroadGrip: 0.7,
    offroadDrag: 0.8,
    scenery: ['building', 'building', 'crates', 'tree'],
  },
  desert: {
    id: 'desert',
    name: 'Desert circuit',
    ground: '#d6b177',
    groundSpecks: ['#c9a165', '#e2c08a', '#bd9457'],
    shoulder: '#b58b52',
    shoulderSpecks: ['#a47b45', '#c49b61', '#97703b'],
    road: '#5d564e',
    roadSpecks: ['#534d46', '#686158', '#736b60'],
    edgeLine: '#f4efe4',
    centerLine: '#f0c040',
    curbA: '#c8472f',
    curbB: '#f4efe4',
    barrier: 'fence',
    barrierColors: ['#6b4423', '#caa66a'],
    roadGrip: 0.98,
    offroadGrip: 0.5,
    offroadDrag: 1.3,
    scenery: ['cactus', 'rock', 'rock', 'bush', 'palm'],
  },
};

/* --------------------------------------------------------------- road width */

/**
 * The base road width for every circuit, in car widths. Tight bends and nearby sections can leave less room.
 */
export const ROAD_CARS = 10;
/** The width of a road in units. */
export const ROAD_WIDTH = ROAD_CARS * CAR_MODEL.width;

/* ------------------------------------------------------------------- tyres */

export type TyreId = 'soft' | 'medium' | 'hard' | 'wet';
export const TYRE_ORDER: TyreId[] = ['soft', 'medium', 'hard', 'wet'];

export interface TyreDef {
  id: TyreId;
  name: string;
  color: string;
  blurb: string;
  /** Grip in the dry and in the rain, as a multiple of the car's. (Rain also takes grip off the road itself: see `WEATHERS`.) */
  dry: number;
  rain: number;
  /** How much of a Grand Prix a set of these lasts at a steady pace, before it is gone: the wear is counted in the distance of the race. */
  life: number;
}

export const TYRES: Record<TyreId, TyreDef> = {
  soft: { id: 'soft', name: 'Soft', color: '#ff5a5a', blurb: 'the most grip, and the quickest to wear out', dry: 1.12, rain: 0.58, life: 0.4 },
  medium: { id: 'medium', name: 'Medium', color: '#ffd23f', blurb: 'a bit of everything', dry: 1, rain: 0.55, life: 0.58 },
  hard: { id: 'hard', name: 'Hard', color: '#f1f1f1', blurb: 'the least grip, and they last', dry: 0.9, rain: 0.5, life: 0.8 },
  wet: { id: 'wet', name: 'Wet', color: '#3fb6ff', blurb: 'grooved: the only tyre that grips in the rain, and it melts on a dry road', dry: 0.64, rain: 1.34, life: 0.5 },
};

/**
 * A slick tyre on a wet road, which is what a car is on when it rains and it has not stopped for wets. It has little grip, and it is
 * hard to drive: the car can be turned a little further than the tyres can hold (`yaw`: a share more of what they give), the grip
 * falls away once it slides (`snap`), pulling away takes the grip a corner needs (`power`), and a slide past `spin` radians is a
 * spin: the rear has gone (for `time` seconds, turning at `rate`, and not again for `immune`). All of it grows with how wet the road
 * is. `brake` and `accel` are what the tyres keep of the braking and the pull. The computer drivers leave `care` of the grip unused
 * and are `skill` times as hard to throw as a person.
 */
export const LOOSE = {
  yaw: 0.1,
  snap: 0.35,
  power: 0.85,
  spin: 0.5,
  time: 0.95,
  rate: 6.2,
  immune: 2.6,
  brake: 0.8,
  accel: 0.8,
  /** A slick on a wet road cannot put its power down at speed either: it aquaplanes, and the car cannot get to its top speed. */
  top: 0.16,
  care: 0.3,
  skill: 1.5,
} as const;

/**
 * How much the tyres' grip counts for in braking and in pulling away (on top of the corners, where it always counts): the share of a
 * tyre's grip, against the grip the right tyre has in the same weather, that the brakes and the traction keep or lose. A soft set
 * brakes later and pulls away harder than a hard one; a wet set on a dry road brakes and pulls away badly.
 */
export const COMPOUND = {
  brake: 0.55,
  accel: 0.4,
} as const;

/* ------------------------------------------------------- tyre temperature */

/**
 * A tyre only grips when it is warm. Its temperature is a number from 0 (as cold as the air) to 1.6: the window it grips best in
 * runs from `low` to `high`, with 1 in the middle of it, and above the top it is too hot. Sliding, hard corners, braking and pulling
 * away heat a tyre (the faster the car goes, the more); the air cools it, the more the faster the car goes, and a wet road cools it
 * further. A new set starts at `grid` (a race: it has been under blankets), `stop` (fitted in a stop of a race) or `garage` (the bay
 * of a session: the out lap is for getting heat into them, weaving from side to side and braking hard, as the real drivers do).
 */
export const TYRE_TEMP = {
  ambient: 0.1,
  low: 0.8,
  high: 1.2,
  max: 1.6,
  /** The share of its grip a stone-cold set gives up, and the most a set gives up by being too hot (half a window over the top). */
  cold: 0.36,
  hot: 0.15,
  grid: 0.95,
  stop: 0.72,
  garage: 0.2,
  /** What heats a tyre (per second at full load): the sideways force (squared), the slide, the brakes, pulling away, and just rolling (with the square of the speed). */
  heatLat: 0.36,
  heatSlide: 0.05,
  heatBrake: 0.06,
  heatDrive: 0.02,
  heatRoll: 0.05,
  /** What cools it (a share of the way to the air's temperature each second): standing, the air going by, and the rain. */
  coolBase: 0.037,
  coolAir: 0.042,
  coolWet: 0.04,
  /** A wet road keeps a tyre cooler: the window sits this much lower in the rain. */
  wetShift: 0.16,
  /** A set that is too hot wears this much faster, at the most. */
  hotWear: 0.8,
} as const;

/** The grip a tyre of this temperature has, as a share of what it has in its window: all of it inside, less as it is colder or hotter. */
export function tempGrip(temp: number, wet = 0): number {
  const k = 1 - TYRE_TEMP.wetShift * wet;
  const low = TYRE_TEMP.low * k;
  const high = TYRE_TEMP.high * k;
  if (temp < low) return 1 - TYRE_TEMP.cold * Math.pow(clamp01((low - temp) / low), 1.15);
  if (temp > high) return 1 - TYRE_TEMP.hot * clamp01((temp - high) / (0.5 * high));
  return 1;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A wet tyre on a dry road wears this much faster. */
export const WET_MELTDOWN = 2.2;
/** A Grand Prix needs at least one stop for tyres: a car that finishes without one is given this many seconds. */
export const STOP_PENALTY = 30;

/**
 * The share of the distance of a race that a computer driver runs its first set for, before it stops: a little before the tyres are
 * gone, and a little different for each driver so the pit lane is not full at once.
 */
export function plannedStop(tyre: TyreId, spread: number): number {
  return Math.min(0.72, Math.max(0.2, TYRES[tyre].life * 0.62 + spread * 0.8));
}

/** The dry tyre that gets a car to the end of what is left of the race (a share of its distance) with some of its life to spare. */
export function tyreForDistance(left: number): TyreId {
  return left <= 0.3 ? 'soft' : left <= 0.48 ? 'medium' : 'hard';
}

/* ------------------------------------------------------ active aerodynamics */

/**
 * Active aerodynamics, as in the 2026 cars: the wings work in two modes. Z (corner mode) is closed, for downforce: the car grips.
 * X (straight mode) is open, for low drag: the car is quicker in a straight line and grips less, so it only stays open while the
 * car is flat out and straight, and closes at once for a corner or the brakes. (Not in the rain: the wings stay closed.)
 */
export const AERO = {
  /** What open wings (X) take from the grip and the brakes, and give to the top speed. */
  xGrip: 0.12,
  xBrake: 0.05,
  xTop: 0.07,
  /** Seconds the wings take to open, and to close. */
  open: 0.3,
  close: 0.1,
  /** The wings open for a car going faster than this, with the throttle down this far (less to keep them open) and the steering no further than this. */
  minSpeed: 200 * PACE,
  minThrottle: 0.7,
  stayThrottle: 0.45,
  maxSteer: 0.3,
} as const;

/* -------------------------------------------------- electrical deployment */

/**
 * The battery is topped up by braking and coasting and spent on boost. Overtake Mode grants a little more deployment for the
 * lap after a driver reaches the detection point within `gap` seconds of the car in front.
 */
export const ERS = {
  /** The share of a full battery a second of boost uses. */
  drain: 0.17,
  /** The share of a full battery that a second under the brakes, off the throttle, and at any other time puts back. */
  regenBrake: 0.26,
  regenCoast: 0.06,
  regenIdle: 0.012,
  /** What deploying gives a car, as a share more acceleration and top speed. */
  accel: 0.22,
  top: 0.025,
  overtakeAccel: 0.36,
  overtakeTop: 0.045,
  gap: 1,
  /** Fraction of each lap where the timing check is made. */
  detection: 0.9,
  /** Seconds the push takes to build up when the button is pressed, and to die away when it is let go. */
  rise: 0.3,
  fall: 0.25,
} as const;

/** The slipstream: a car close behind another one, in its wake, is pulled along by it. Distances are in lengths of a car. */
export const DRAFT = {
  near: 0.62,
  far: 4.2,
  /** The wake is as wide as a car at its nose, and this much wider for every length of the car it is behind. */
  width: 0.55,
  spread: 0.1,
  top: 0.09,
  accel: 0.25,
} as const;

/* ------------------------------------------------------------------ weather */

/** Scale the circuit's wet-start odds and the dry-start shower odds in AUTO. */
export const AUTO_RAIN_SCALE = 0.3;

export const WEATHERS: Record<Weather, { name: string; roadGrip: number; offroadGrip: number; brake: number }> = {
  dry: { name: 'DRY', roadGrip: 1, offroadGrip: 1, brake: 1 },
  // A wet road gives a car about a third less grip: it slides wide in the corners, and takes longer to stop.
  rain: { name: 'RAIN', roadGrip: 0.7, offroadGrip: 0.8, brake: 0.9 },
};

/**
 * A shower in the middle of a dry Grand Prix. Before `AUTO_RAIN_SCALE`, the chance is `chance` plus a share of the circuit's rain
 * chance (capped at `max`). It only comes to a race in AUTO, when the leader has done
 * between `from` and `to` of the distance. The rain builds up over `build` seconds, and the road is soaked `soak` seconds after it
 * begins (the grip goes with it); `wet` is how wet a road has to be to be called wet (the computer drivers stop for wets, the wings
 * stay closed). Once it has begun it does not stop.
 */
export const SHOWER = {
  chance: 0.04,
  perRain: 0.3,
  max: 0.2,
  from: 0.22,
  to: 0.68,
  /** The sky darkens this share of the race before the rain begins. */
  warn: 0.03,
  build: 14,
  soak: 22,
  wet: 0.35,
} as const;

/* ------------------------------------------------------------------ setup */

/** The pit wall's choices (the setup screen of Warm Up): the wing trades top speed for grip, the springs trade kerbs for the road. */
export const WING_LEVELS = ['LOW DRAG', 'BALANCED', 'HIGH DOWNFORCE'] as const;
export const SPRING_LEVELS = ['SOFT', 'BALANCED', 'STIFF'] as const;
export const WING_BLURBS = ['top speed, but the car slides', 'the middle road', 'grip in the corners, but slow on the straights'] as const;
export const SPRING_BLURBS = ['forgiving on the kerbs and the grass', 'the middle road', 'sharp on the road, harsh off it'] as const;
/** The fuel a car starts a race with: the quickest has no room for a mistake, the heaviest needs none. */
export const FUEL_LEVELS = ['LEAN', 'STANDARD', 'FULL'] as const;
export const FUEL_BLURBS = ['the quickest: only just enough, so lift and coast', 'enough for the race at an ordinary pace', 'plenty to push all the way, but the car is heavy'] as const;

export interface Setup {
  tyre: TyreId;
  /** 0, 1 or 2: an index into `WING_LEVELS`. */
  wing: number;
  spring: number;
  /** 0, 1 or 2: an index into `FUEL_LEVELS`, the load of fuel the car starts a race with. */
  fuel: number;
}
export const DEFAULT_SETUP: Setup = { tyre: 'medium', wing: 1, spring: 1, fuel: 1 };

/* -------------------------------------------------------------------- fuel */

/**
 * Fuel is counted in laps: one is what a car burns going once round a circuit flat out. A car burns it by the distance it covers, a
 * good deal less with its foot off the throttle (`idle` is what a lap costs then, as a share of a flat-out one) and more with the
 * battery deployed (`boost`), so a driver who lifts and coasts into the corners makes it last. `perLap` is what an ordinary lap
 * burns: a race is planned in laps of it. Fuel is weight: the more a car carries the slower it is, and the worse it brakes and pulls
 * away (`weight` is what a race's worth takes from the car, the acceleration most), and it quickens as the fuel burns. There is no
 * refuelling: a car that runs dry stops where it is, and is out of the race, or of the session.
 */
export const FUEL = {
  idle: 0.45,
  boost: 0.25,
  /** What a lap burns for a person who keeps his foot down: a race is planned in laps of it. A computer driver is smoother, and burns `aiLap`. */
  perLap: 1,
  aiLap: 0.86,
  /** The laps the race is planned for besides its own: the run from the grid to the line. */
  start: 0.1,
  weight: 0.1,
  /** The loads a player can pick (see `FUEL_LEVELS`), as a share of what the race needs at an ordinary pace. */
  levels: [0.9, 1, 1.15],
  /** What a computer driver takes over what the race needs: the most, and the least (the better the driver, the less). */
  margin: { most: 0.1, least: 0.03 },
  /** A session: the laps of fuel a car goes out with, and the load its weight is counted against (a session is run light). */
  session: { laps: 4.5, ref: 18 },
} as const;

/**
 * What a hard enough knock does to a car: it tears off a wheel or breaks the steering, and the car cannot go on. The chance is nothing
 * below `from` (the speed of the impact, against a barrier or another car) and certain from `to`; a car whose armour is gone breaks
 * `hurt` times more easily than a new one. A knock from the front breaks the steering, one from the side or the back a wheel. A wreck
 * stays on the road for `clear` seconds, and then the marshals take it away.
 */
export const BREAK = {
  wall: { from: 360 * PACE, to: 480 * PACE },
  car: { from: 370 * PACE, to: 520 * PACE },
  hurt: 1.5,
  clear: 6,
} as const;

/** If a season gets its one engine failure, it happens between these fractions of the chosen driver's race. */
export const ENGINE_FAILURE = { seasonChance: 0.3, from: 0.15, to: 0.9 } as const;

/** Career engines lose performance over a season; wear alone doesn't add any random DNFs. */
export const ENGINE_POOL = { allowance: 4, wearPerRace: 0.14, speedLoss: 0.035, accelLoss: 0.08 } as const;

/* -------------------------------------------------------------- difficulty */

export interface DifficultyDef {
  id: Difficulty;
  name: string;
  blurb: string;
  /** Multiplier on the pace of the computer drivers. */
  aiSpeed: number;
  /** Max rubber-banding speed adjustment (fraction). */
  catchUp: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDef> = {
  club: { id: 'club', name: 'Club', blurb: 'relaxed rivals: a good place to learn the circuits', aiSpeed: 0.91, catchUp: 0.03 },
  sport: { id: 'sport', name: 'Sport', blurb: 'competitive rivals that fight for every place', aiSpeed: 0.965, catchUp: 0.04 },
  pro: { id: 'pro', name: 'Pro', blurb: 'the whole grid at its best', aiSpeed: 1.0, catchUp: 0.05 },
};
export const DIFFICULTY_ORDER: Difficulty[] = ['club', 'sport', 'pro'];

export const LAP_CHOICES = [3, 5, 8, 12] as const;
export const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const pointsFor = (position: number): number => POINTS_TABLE[position - 1] ?? 0;

/* -------------------------------------------------------------- the grid */

/**
 * The starting grid, in cars: how far the first row is behind the line, how far the rows are from one another, how far the second
 * column is behind the first (half a row, so that the cars do not sit side by side), and how far each column is from the middle of
 * the road, in widths of a car. The grid needs room to pull away without touching. `delay`
 * is how much later, in seconds, each row pulls away than the one before it (a field does not leave all at once, and a car late on
 * the throttle is not run into by the one behind): the computer drivers wait for it.
 */
export const GRID_LAYOUT = { first: 1, row: 2.2, stagger: 1.1, across: 2.1, delay: 0.06 };
