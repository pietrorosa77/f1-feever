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
export type TrackWidth = 'normal' | 'wide' | 'extra';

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
 * The open-wheeler of Turbo Mayhem, with the same handling, a little tougher (a real racing car does not blow up at the first
 * barrier). Every team's car is this one, a little better or worse at what its rating says.
 */
export const CAR_MODELS: Record<CarModelId, CarModel> = {
  formula: { id: 'formula', name: 'Open Wheeler', length: 50, width: 24, mass: 0.7, topSpeed: 630, accel: 570, brake: 780, grip: 1130, steer: 3.7, hp: 100, offroad: 1.3 },
};
export const CAR_MODEL: CarModel = CAR_MODELS.formula;

/** What the HUD calls a speed: Turbo Mayhem's units a second, read as km/h so a flat-out car shows what a Formula 1 car does. */
export const KMH = 0.56;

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
 * How wide the road is, as a multiple of Turbo Mayhem's usual one (252 units, about ten car widths). The usual road is wide for a
 * Formula 1 car already, and these are wider.
 */
export const TRACK_WIDTHS: Record<TrackWidth, { name: string; factor: number; blurb: string }> = {
  normal: { name: 'NORMAL', factor: 1.1, blurb: 'plenty of room, as in Turbo Mayhem' },
  wide: { name: 'WIDE', factor: 1.35, blurb: 'a lot of room to race side by side' },
  extra: { name: 'EXTRA WIDE', factor: 1.6, blurb: 'a motorway: the easiest to drive' },
};
export const TRACK_WIDTH_ORDER: TrackWidth[] = ['normal', 'wide', 'extra'];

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
  /** How fast the tyre wears: 1 is the medium. */
  wear: number;
}

export const TYRES: Record<TyreId, TyreDef> = {
  soft: { id: 'soft', name: 'Soft', color: '#ff5a5a', blurb: 'the most grip, and the quickest to wear out', dry: 1.06, rain: 1, wear: 1.4 },
  medium: { id: 'medium', name: 'Medium', color: '#ffd23f', blurb: 'a bit of everything', dry: 1, rain: 1, wear: 1 },
  hard: { id: 'hard', name: 'Hard', color: '#f1f1f1', blurb: 'the least grip, and they last', dry: 0.95, rain: 1, wear: 0.6 },
  wet: { id: 'wet', name: 'Wet', color: '#3fb6ff', blurb: 'grooved: the only tyre that grips in the rain, and it melts on a dry road', dry: 0.82, rain: 1.34, wear: 1.9 },
};

/* ------------------------------------------------------------------ weather */

export const WEATHERS: Record<Weather, { name: string; roadGrip: number; offroadGrip: number; brake: number }> = {
  dry: { name: 'DRY', roadGrip: 1, offroadGrip: 1, brake: 1 },
  // A wet road gives a car about a third less grip: it slides wide in the corners, and takes longer to stop.
  rain: { name: 'RAIN', roadGrip: 0.7, offroadGrip: 0.8, brake: 0.9 },
};

/* ------------------------------------------------------------------ setup */

/** The pit wall's choices (the setup screen of Warm Up): the wing trades top speed for grip, the springs trade kerbs for the road. */
export const WING_LEVELS = ['LOW DRAG', 'BALANCED', 'HIGH DOWNFORCE'] as const;
export const SPRING_LEVELS = ['SOFT', 'BALANCED', 'STIFF'] as const;
export const WING_BLURBS = ['top speed, but the car slides', 'the middle road', 'grip in the corners, but slow on the straights'] as const;
export const SPRING_BLURBS = ['forgiving on the kerbs and the grass', 'the middle road', 'sharp on the road, harsh off it'] as const;

export interface Setup {
  tyre: TyreId;
  /** 0, 1 or 2: an index into `WING_LEVELS`. */
  wing: number;
  spring: number;
}
export const DEFAULT_SETUP: Setup = { tyre: 'medium', wing: 1, spring: 1 };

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

export const LAP_CHOICES = [1, 3, 5, 8] as const;
export const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const pointsFor = (position: number): number => POINTS_TABLE[position - 1] ?? 0;
