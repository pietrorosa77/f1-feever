/**
 * The 2026 grid as of 4 December 2026 (the day this was checked against formula1.com/en/teams and /drivers): 11 teams, 22 drivers,
 * with the chassis and the power unit of each. The liveries are painted in each team's own colours, in the cartoon style of the game:
 * they are not the official artwork, and the performance of a car is an arcade rating, not telemetry.
 */
export interface Driver {
  code: string;
  name: string;
  /** The family name, for the places where the full name is too long. */
  surname: string;
  number: number;
  country: string;
  /** The end of the driver's page on formula1.com (the drivers of a career, who are not real, have none). */
  slug: string;
  helmet: string;
  /** How well the computer drives this car, from 0 (a tourist) to 1 (a champion): a rating of the game, not a verdict. */
  skill: number;
  /** The age in the season being played. A driver retires after the season in which he is `RETIRE_AGE` or more. */
  age: number;
  /** The skill a young driver grows into (an older one has nothing left to grow into: it is his skill). */
  potential: number;
  /** The last season of the contract: the driver has his seat until then. */
  until: number;
}

export interface Livery {
  /** The main colour of the car. */
  primary: string;
  /** The second colour: the nose, the rear wing and the stripes. */
  secondary: string;
  /** The sponsor-stripe colour that makes the car easy to tell from the others. */
  accent: string;
  /** The floor, the wing endplates and the shadows. */
  dark: string;
}

export interface Team {
  id: string;
  name: string;
  chassis: string;
  engine: string;
  base: string;
  livery: Livery;
  /** Top speed, acceleration, grip and toughness as a rating from 3 to 5 (arcade balance, not measured data; a career moves them). */
  ratings: [number, number, number, number];
  drivers: [Driver, Driver];
}

export const SNAPSHOT = '4 December 2026';
/** The season of the grid above, and the age at the end of which a driver retires. */
export const FIRST_YEAR = 2026;
export const RETIRE_AGE = 35;

/** The age in the 2026 season and the last season of the contract of each driver of the grid (the contracts are the game's own). */
const BIO: Record<string, readonly [age: number, until: number]> = {
  LEC: [29, 2029], HAM: [41, 2027], RUS: [28, 2026], ANT: [20, 2029], NOR: [27, 2027], PIA: [25, 2028],
  VER: [29, 2028], HAD: [22, 2027], LAW: [24, 2026], LIN: [19, 2028], GAS: [30, 2027], COL: [23, 2026],
  BEA: [21, 2026], CAM: [21, 2027], HUL: [39, 2027], BOR: [22, 2028], ALB: [30, 2026], SAI: [32, 2026],
  ALO: [45, 2027], STR: [28, 2027], PER: [36, 2027], BOT: [37, 2027],
};

/** What a driver of this age and skill can grow into: a young one gets a little better every year up to 26. */
export const potentialOf = (skill: number, age: number): number => Math.min(1, skill + Math.max(0, 26 - age) * 0.008);

const d = (code: string, name: string, number: number, country: string, slug: string, helmet: string, skill: number): Driver => {
  const [age, until] = BIO[code]!;
  return { code, name, surname: name.slice(name.indexOf(' ') + 1), number, country, slug, helmet, skill, age, potential: potentialOf(skill, age), until };
};

/** The teams of the 2026 grid, as they were at the start. */
const BASE_TEAMS: readonly Team[] = [
  {
    id: 'ferrari', name: 'Ferrari', chassis: 'SF-26', engine: 'Ferrari', base: 'Maranello, Italy',
    livery: { primary: '#ee1c25', secondary: '#f4f1ea', accent: '#fff200', dark: '#4d0a10' }, ratings: [4, 5, 4, 3],
    drivers: [d('LEC', 'Charles Leclerc', 16, 'Monaco', 'charles-leclerc', '#f1f0eb', 0.99), d('HAM', 'Lewis Hamilton', 44, 'Great Britain', 'lewis-hamilton', '#f6e548', 0.99)],
  },
  {
    id: 'mercedes', name: 'Mercedes', chassis: 'W17', engine: 'Mercedes', base: 'Brackley, Great Britain',
    livery: { primary: '#c9d0d6', secondary: '#00d2be', accent: '#00d2be', dark: '#15191d' }, ratings: [5, 4, 4, 3],
    drivers: [d('RUS', 'George Russell', 63, 'Great Britain', 'george-russell', '#63bbee', 0.98), d('ANT', 'Kimi Antonelli', 12, 'Italy', 'kimi-antonelli', '#53d399', 0.95)],
  },
  {
    id: 'mclaren', name: 'McLaren', chassis: 'MCL40', engine: 'Mercedes', base: 'Woking, Great Britain',
    livery: { primary: '#ff8000', secondary: '#1a1a1c', accent: '#47c7fc', dark: '#3a2208' }, ratings: [4, 4, 5, 3],
    drivers: [d('NOR', 'Lando Norris', 1, 'Great Britain', 'lando-norris', '#d0f554', 1), d('PIA', 'Oscar Piastri', 81, 'Australia', 'oscar-piastri', '#f7a545', 0.99)],
  },
  {
    id: 'red-bull-racing', name: 'Red Bull Racing', chassis: 'RB22', engine: 'Red Bull Ford', base: 'Milton Keynes, Great Britain',
    livery: { primary: '#2a4fb0', secondary: '#e8002d', accent: '#ffcc00', dark: '#0f1a3c' }, ratings: [5, 4, 4, 3],
    drivers: [d('VER', 'Max Verstappen', 3, 'Netherlands', 'max-verstappen', '#f4e3bf', 1), d('HAD', 'Isack Hadjar', 6, 'France', 'isack-hadjar', '#fa9657', 0.95)],
  },
  {
    id: 'racing-bulls', name: 'Racing Bulls', chassis: 'VCARB 03', engine: 'Red Bull Ford', base: 'Faenza, Italy',
    livery: { primary: '#f1f4fb', secondary: '#2147d6', accent: '#e8002d', dark: '#1b2a63' }, ratings: [3, 5, 4, 4],
    drivers: [d('LAW', 'Liam Lawson', 30, 'New Zealand', 'liam-lawson', '#ee7271', 0.95), d('LIN', 'Arvid Lindblad', 41, 'Great Britain', 'arvid-lindblad', '#efdd6a', 0.92)],
  },
  {
    id: 'alpine', name: 'Alpine', chassis: 'A526', engine: 'Mercedes', base: 'Enstone, Great Britain',
    livery: { primary: '#0a86d8', secondary: '#f4f6fa', accent: '#ff87bc', dark: '#0b2a4d' }, ratings: [4, 3, 4, 5],
    drivers: [d('GAS', 'Pierre Gasly', 10, 'France', 'pierre-gasly', '#7ca8f7', 0.96), d('COL', 'Franco Colapinto', 43, 'Argentina', 'franco-colapinto', '#9ce6fb', 0.92)],
  },
  {
    id: 'haas', name: 'Haas', chassis: 'VF-26', engine: 'Ferrari', base: 'Kannapolis, USA',
    livery: { primary: '#f3f3ef', secondary: '#e6002b', accent: '#e6002b', dark: '#17181c' }, ratings: [3, 4, 3, 5],
    drivers: [d('BEA', 'Oliver Bearman', 87, 'Great Britain', 'oliver-bearman', '#ffe357', 0.95), d('CAM', 'Rafael Câmara', 51, 'Brazil', 'rafael-camara', '#72db79', 0.91)],
  },
  {
    id: 'audi', name: 'Audi', chassis: 'R26', engine: 'Audi', base: 'Hinwil, Switzerland',
    livery: { primary: '#bcc2ca', secondary: '#f50537', accent: '#f50537', dark: '#14151a' }, ratings: [4, 3, 3, 5],
    drivers: [d('HUL', 'Nico Hülkenberg', 27, 'Germany', 'nico-hulkenberg', '#abed42', 0.95), d('BOR', 'Gabriel Bortoleto', 5, 'Brazil', 'gabriel-bortoleto', '#dbdc48', 0.92)],
  },
  {
    id: 'williams', name: 'Williams', chassis: 'FW48', engine: 'Mercedes', base: 'Grove, Great Britain',
    livery: { primary: '#1c7de8', secondary: '#f4f7fc', accent: '#00a8e8', dark: '#0a2350' }, ratings: [5, 3, 3, 4],
    drivers: [d('ALB', 'Alexander Albon', 23, 'Thailand', 'alexander-albon', '#afc6ff', 0.96), d('SAI', 'Carlos Sainz', 55, 'Spain', 'carlos-sainz', '#f8a542', 0.97)],
  },
  {
    id: 'aston-martin', name: 'Aston Martin', chassis: 'AMR26', engine: 'Honda', base: 'Silverstone, Great Britain',
    livery: { primary: '#117a68', secondary: '#cedc00', accent: '#cedc00', dark: '#06302a' }, ratings: [3, 4, 4, 5],
    drivers: [d('ALO', 'Fernando Alonso', 14, 'Spain', 'fernando-alonso', '#75bbee', 0.98), d('STR', 'Lance Stroll', 18, 'Canada', 'lance-stroll', '#edf0eb', 0.91)],
  },
  {
    id: 'cadillac', name: 'Cadillac', chassis: 'MAC-26', engine: 'Ferrari', base: 'Silverstone, Great Britain',
    livery: { primary: '#eceae4', secondary: '#16181c', accent: '#caa64a', dark: '#2b2d33' }, ratings: [4, 3, 3, 5],
    drivers: [d('PER', 'Sergio Pérez', 11, 'Mexico', 'sergio-perez', '#abd657', 0.94), d('BOT', 'Valtteri Bottas', 77, 'Finland', 'valtteri-bottas', '#86d3ec', 0.93)],
  },
];

/** Fresh objects every time, so that what a career does to the teams never touches the originals. */
const baseTeams = (): Team[] => BASE_TEAMS.map((t) => ({ ...t, livery: { ...t.livery }, ratings: [...t.ratings], drivers: [{ ...t.drivers[0] }, { ...t.drivers[1] }] }));

export interface Entry {
  team: Team;
  driver: Driver;
  /** 0 to 21, in the order of the teams: the index a car has in a race. */
  slot: number;
}

/**
 * The grid being raced: the 2026 grid, or the drivers and cars of the season of a career (see `applyRoster`). These two lists are
 * the same ones for the whole life of the page: what is in them changes, so that everything that reads them reads the grid of now.
 */
const teams: Team[] = baseTeams();
const grid: Entry[] = [];
export const TEAMS: readonly Team[] = teams;
export const GRID: readonly Entry[] = grid;

const rebuildGrid = (): void => {
  grid.length = 0;
  teams.forEach((team, t) => team.drivers.forEach((driver, k) => grid.push({ team, driver, slot: t * 2 + k })));
};
rebuildGrid();

/** What a career keeps of a team from season to season: the car, and the two drivers (the rest of a team never changes). */
export interface RosterTeam {
  ratings: [number, number, number, number];
  drivers: [Driver, Driver];
}

const copyTeam = (t: { ratings: readonly number[]; drivers: readonly [Driver, Driver] }): RosterTeam => ({
  ratings: [t.ratings[0]!, t.ratings[1]!, t.ratings[2]!, t.ratings[3]!],
  drivers: [{ ...t.drivers[0] }, { ...t.drivers[1] }],
});

/** The teams of the 2026 grid, as they were at the start, in the order of `TEAMS`. */
export const baseRoster = (): RosterTeam[] => baseTeams().map(copyTeam);

/** The grid being raced now, copied (in the order of `TEAMS`). */
export const currentRoster = (): RosterTeam[] => teams.map(copyTeam);

/** Puts a roster on the grid: each team (in the order of `TEAMS`) gets its car and its two drivers. */
export function applyRoster(roster: readonly RosterTeam[]): void {
  if (roster.length !== teams.length) throw new Error('A roster has a seat for every team.');
  roster.forEach((r, i) => {
    const t = copyTeam(r);
    teams[i]!.ratings = t.ratings;
    teams[i]!.drivers = t.drivers;
  });
  rebuildGrid();
}

/** Back to the 2026 grid. */
export const resetRoster = (): void => applyRoster(baseRoster());

export const entryFor = (code: string): Entry => {
  const entry = GRID.find((e) => e.driver.code === code);
  if (!entry) throw new Error(`Unknown driver: ${code}`);
  return entry;
};

export const teamOf = (code: string): Team => entryFor(code).team;

/** The place of a team in `TEAMS` (the box it has in the pit lane). */
export const teamIndex = (id: string): number => teams.findIndex((t) => t.id === id);

/** How quick a car is as a single number: top speed, acceleration and (a little more) grip, a rating of 3 to 5. */
export const strengthOf = (ratings: readonly number[]): number => (ratings[0]! + ratings[1]! + 1.3 * ratings[2]!) / 3.3;
