import { Rng, hashInts } from '../core/rng';
import { makeDriver, takenBy } from './names';
import { FIRST_YEAR, RETIRE_AGE, TEAMS, baseRoster, strengthOf, teamIndex, type Driver, type RosterTeam } from './roster';

/**
 * A career: season after season on a grid that changes. At the end of a season every driver is a year older and those who are
 * `RETIRE_AGE` or more retire; new drivers come up with names made up for them; drivers whose contract is over go to the team that
 * wants them most (the better teams choose first); and the teams build next year's car, the better for the ones that did well. The
 * player's driver is in it too: when his contract ends teams make him offers, and when he retires he is followed by a driver of the
 * player's choice. Everything here is a pure function of the career and how the season ended: the same ones, the same next season.
 */

export const CAREER_VERSION = 1;

/** How a season ended: the drivers' table and the constructors', the best first. */
export interface Standings {
  drivers: { code: string; points: number; wins: number; podiums: number }[];
  teams: { id: string; points: number }[];
}

/** One season of the book of honours. */
export interface Honours {
  year: number;
  champion: { code: string; name: string; team: string; teamId: string; points: number; wins: number };
  constructors: { id: string; name: string; points: number };
  /** How the player's driver did (null in a season he did not race). */
  player: { code: string; name: string; team: string; teamId: string; position: number; points: number; wins: number; podiums: number } | null;
}

export interface Career {
  version: typeof CAREER_VERSION;
  /** The season being raced. */
  year: number;
  /** Decides the offseasons: the same career always makes the same names and the same moves. */
  seed: number;
  /** The code of the player's driver. */
  player: string;
  /** The grid of the season, team by team in the order of `TEAMS`. */
  teams: RosterTeam[];
  history: Honours[];
}

export interface CareerPilot {
  name: string;
  age: number;
  team: string;
}

export const MIN_PILOT_AGE = 18;
export const PILOT_NAME_LIMIT = 32;

/** The three least competitive cars on the original grid offer a seat to a new pilot. */
export const CAREER_STARTER_TEAMS = baseRoster()
  .map(({ ratings }, i) => ({ team: TEAMS[i]!, strength: strengthOf(ratings) }))
  .sort((a, b) => a.strength - b.strength)
  .slice(0, 3)
  .map(({ team }) => team);

/** A new custom career, or the original 2026 grid when restoring a pre-career save. */
export function newCareer(player: string | CareerPilot, seed: number): Career {
  const teams = baseRoster();
  const drivers = teams.flatMap((t) => t.drivers);
  let own: Driver;
  if (typeof player === 'string') {
    const driver = drivers.find((d) => d.code === player);
    if (!driver) throw new Error(`Unknown driver: ${player}`);
    own = driver;
  } else {
    const name = player.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > PILOT_NAME_LIMIT) throw new Error(`Enter a pilot name of up to ${PILOT_NAME_LIMIT} characters.`);
    if (!Number.isInteger(player.age) || player.age < MIN_PILOT_AGE || player.age > RETIRE_AGE) {
      throw new Error(`Choose an age from ${MIN_PILOT_AGE} to ${RETIRE_AGE}.`);
    }
    if (!CAREER_STARTER_TEAMS.some((t) => t.id === player.team)) throw new Error('Choose a team that offers a starting seat.');
    const skill = ROOKIE.skill + ROOKIE.perYear * (Math.min(player.age, ROOKIE.maxAge) - ROOKIE.minAge);
    own = makeDriver(new Rng(hashInts(seed, 0xcafe)), takenBy(drivers), {
      name, age: player.age, skill, until: FIRST_YEAR + CONTRACT.player - 1,
    });
    teams[teamIndex(player.team)]!.drivers[1] = own;
  }
  // The player's contract: three seasons, or what he has if that is longer.
  own.until = Math.max(own.until, FIRST_YEAR + CONTRACT.player - 1);
  return { version: CAREER_VERSION, year: FIRST_YEAR, seed: seed >>> 0, player: own.code, teams, history: [] };
}

/* ----------------------------------------------------------------- rules */

const CONTRACT = { min: 1, max: 3, rookie: 2, player: 3 } as const;
/** How much a team likes the driver it has: it keeps him unless another is this much better. */
const LOYALTY = 0.05;
/** The newcomers: how old they are, and the skill they start with and may grow into. */
const ROOKIE = { minAge: MIN_PILOT_AGE, maxAge: 22, skill: 0.885, spread: 0.04, perYear: 0.004 } as const;
const SKILL_MIN = 0.86;
const SKILL_FLOOR = 0.88;
const SKILL_SPAN = 0.12;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const norm = (skill: number): number => clamp((skill - SKILL_FLOOR) / SKILL_SPAN, 0, 1);

/** A rating from 70 to 99 for the screens: the skill of a driver as a number people read. */
export const ratingOf = (skill: number): number => Math.round(70 + 29 * norm(skill));

export interface PlayerSeat {
  team: number;
  seat: 0 | 1;
  driver: Driver;
}

/** Where the player's driver is on the grid of the career. */
export function playerSeat(career: Career): PlayerSeat {
  for (let t = 0; t < career.teams.length; t++) {
    for (const k of [0, 1] as const) {
      const driver = career.teams[t]!.drivers[k];
      if (driver.code === career.player) return { team: t, seat: k, driver };
    }
  }
  throw new Error('The player has no seat.');
}

const retiresAfter = (d: Driver): boolean => d.age >= RETIRE_AGE;

/* ------------------------------------------------------------------ plan */

export type Fate = 'continues' | 'contract-ends' | 'retires';

export interface Offer {
  /** The id of the team. */
  team: string;
  /** The last season of the contract it offers. */
  until: number;
  /** This is the team the player drives for: the contract is a new one with it. */
  stay: boolean;
  /** Where the team finished in the constructors' championship (1 is the best). */
  rank: number;
  /** The seats of the team that are free this winter. */
  seats: number;
}

export interface Plan {
  /** The season that has just been raced. */
  year: number;
  fate: Fate;
  /** The codes of the drivers who retire (the player's, if he does). */
  retiring: string[];
  /** When the player's contract is over: the contracts he can sign, the one with his own team first. */
  offers: Offer[];
  /** When the player's driver retires: the drivers who can take his place (at his team). */
  successors: Driver[];
  /** The place of each team in the constructors' championship, by team id. */
  ranks: Record<string, number>;
  /** The place of the player's driver in the drivers' championship. */
  position: number;
}

const stream = (career: Career, salt: number): Rng => new Rng(hashInts(career.seed, career.year, salt));

const positionOf = (s: Standings, code: string): number => {
  const i = s.drivers.findIndex((d) => d.code === code);
  return i < 0 ? s.drivers.length : i + 1;
};

const rankOf = (s: Standings, id: string): number => {
  const i = s.teams.findIndex((t) => t.id === id);
  return i < 0 ? s.teams.length : i + 1;
};

/** A driver coming in: age and skill (the older, the better he is) and what he may grow into. */
function rookie(rng: Rng, taken: ReturnType<typeof takenBy>, until: number): Driver {
  const age = rng.int(ROOKIE.minAge, ROOKIE.maxAge);
  const skill = ROOKIE.skill + rng.next() * ROOKIE.spread + (age - ROOKIE.minAge) * ROOKIE.perYear;
  const potential = clamp(skill + 0.025 + rng.next() * 0.075 + (ROOKIE.maxAge - age) * 0.004, skill, 1);
  return makeDriver(rng, taken, { age, skill: round3(skill), potential: round3(potential), until });
}

/**
 * What happens to the player at the end of the season: his driver goes on (his contract runs), or the contract is over and teams
 * offer him another, or he retires and has a successor to choose.
 */
export function planOffseason(career: Career, standings: Standings): Plan {
  const year = career.year;
  const me = playerSeat(career);
  const position = positionOf(standings, career.player);
  const ranks: Record<string, number> = {};
  for (const t of TEAMS) ranks[t.id] = rankOf(standings, t.id);
  const retiring = career.teams.flatMap((t) => t.drivers).filter(retiresAfter).map((d) => d.code);
  const fate: Fate = retiring.includes(career.player) ? 'retires' : me.driver.until <= year ? 'contract-ends' : 'continues';

  const offers: Offer[] = [];
  const successors: Driver[] = [];
  const rng = stream(career, 1);
  if (fate === 'contract-ends') {
    // A team with a seat to fill makes an offer when the player's season earns him a team of its standing: the better he finished, the better the team.
    const reach = clamp(Math.ceil(position * 0.5), 1, TEAMS.length);
    career.teams.forEach((t, i) => {
      const id = TEAMS[i]!.id;
      const seats = t.drivers.filter((d) => d.code !== career.player && (retiresAfter(d) || d.until <= year)).length;
      const own = i === me.team;
      if (own) offers.push({ team: id, until: year + rng.int(2, 3), stay: true, rank: ranks[id]!, seats: seats + 1 });
      else if (seats > 0 && ranks[id]! >= reach) offers.push({ team: id, until: year + rng.int(2, 3), stay: false, rank: ranks[id]!, seats });
    });
    offers.sort((a, b) => Number(b.stay) - Number(a.stay) || a.rank - b.rank);
  } else if (fate === 'retires') {
    const taken = takenBy(career.teams.flatMap((t) => t.drivers));
    // Three kinds of driver, and a real choice: the younger he is, the less he does now and the more he will grow into (and the longer his career).
    const mk = (age: number, skill: number, potential: number): Driver => makeDriver(rng, taken, { age, skill: round3(skill), potential: round3(potential), until: year + CONTRACT.player });
    const peak = 0.955 + rng.next() * 0.01;
    successors.push(
      mk(18 + rng.int(0, 1), 0.885 + rng.next() * 0.01, 0.99 + rng.next() * 0.01),
      mk(22 + rng.int(0, 1), 0.93 + rng.next() * 0.012, 0.97 + rng.next() * 0.015),
      mk(27 + rng.int(0, 1), peak, peak),
    );
  }
  return { year, fate, retiring, offers, successors, ranks, position };
}

/* ---------------------------------------------------------------- market */

/** What the player does about it: carries on (the contract runs, or he re-signs), takes an offer, or picks his successor. */
export type Choice = { kind: 'stay' } | { kind: 'join'; team: string } | { kind: 'successor'; code: string };

export interface Report {
  /** The season that begins. */
  year: number;
  retired: { name: string; age: number; team: string; player: boolean }[];
  rookies: { name: string; age: number; country: string; skill: number; potential: number; team: string; player: boolean }[];
  moves: { name: string; from: string; to: string; player: boolean }[];
  /** Drivers whose contract ended and who signed a new one with the same team. */
  stays: { name: string; team: string; until: number; player: boolean }[];
  cars: { id: string; name: string; rank: number; before: number; after: number }[];
  player: { name: string; team: string; teamId: string; until: number; event: 'continues' | 'stays' | 'joins' | 'successor' };
}

/** How a skill is changed by a year: young drivers grow toward what they can be, the middle years are steady, and the older slip. */
function develop(d: Driver, rng: Rng): Driver {
  const age = d.age + 1;
  let skill = d.skill;
  if (age <= 26) skill += (d.potential - d.skill) * rng.range(0.25, 0.5) + rng.range(-0.002, 0.004);
  else if (age <= 31) skill += rng.range(-0.006, 0.006);
  else skill -= 0.002 + 0.0015 * (age - 31) + rng.range(0, 0.003);
  skill = round3(clamp(skill, SKILL_MIN, 1));
  const potential = age <= 26 ? Math.max(skill, d.potential) : skill;
  return { ...d, age, skill, potential };
}

/** The car of a team for the next season: the team that did well builds on it, a runaway team is pulled back, and there is luck in it. */
function developCar(t: RosterTeam, rank: number, mean: number, rng: Rng): [number, number, number, number] {
  const delta = clamp(0.08 - (rank - 1) * 0.016 + (mean - strengthOf(t.ratings)) * 0.2 + rng.range(-0.18, 0.18), -0.3, 0.3);
  const r = t.ratings;
  const rate = (v: number, d: number): number => round2(clamp(v + d, 3, 5));
  return [rate(r[0], delta + rng.range(-0.05, 0.05)), rate(r[1], delta + rng.range(-0.05, 0.05)), rate(r[2], delta + rng.range(-0.05, 0.05)), rate(r[3], rng.range(-0.06, 0.06))];
}

/** What a team thinks of a driver it may sign: how good he is, how he did this year (a newcomer is judged by his skill), and what he may become. */
function valueOf(d: Driver, position: number | null): number {
  const s = norm(d.skill);
  const results = position === null ? 0.3 + 0.5 * s : 1 - (position - 1) / 21;
  const promise = clamp((d.potential - d.skill) / 0.08, 0, 1) * (d.age <= 24 ? 1 : 0.4);
  return 0.5 * s + 0.3 * results + 0.2 * promise;
}

export interface Offseason {
  career: Career;
  report: Report;
}

/**
 * The winter: the new season of the career. `choice` is what the player decided when he had to (his contract was over, or he retired);
 * when he did not have to, or has not decided, the contract runs on, he stays, and the first successor takes his place.
 */
export function completeOffseason(career: Career, standings: Standings, choice: Choice | null = null): Offseason {
  const plan = planOffseason(career, standings);
  const year = career.year;
  const next = year + 1;
  const rngDev = stream(career, 3);
  const rngMarket = stream(career, 2);
  const name = (i: number): string => TEAMS[i]!.name;

  const before = career.teams.map((t) => ({ ratings: [...t.ratings] as RosterTeam['ratings'], drivers: [{ ...t.drivers[0] }, { ...t.drivers[1] }] as RosterTeam['drivers'] }));
  const me = playerSeat(career);

  // The honours of the season that ended.
  const driverOf = (code: string): { driver: Driver; team: number } => {
    for (let t = 0; t < before.length; t++) for (const d of before[t]!.drivers) if (d.code === code) return { driver: d, team: t };
    throw new Error(`Unknown driver: ${code}`);
  };
  const champ = standings.drivers[0]!;
  const champion = driverOf(champ.code);
  const ownRow = standings.drivers.find((d) => d.code === career.player);
  const honours: Honours = {
    year,
    champion: { code: champ.code, name: champion.driver.name, team: name(champion.team), teamId: TEAMS[champion.team]!.id, points: champ.points, wins: champ.wins },
    constructors: { id: standings.teams[0]!.id, name: TEAMS.find((t) => t.id === standings.teams[0]!.id)!.name, points: standings.teams[0]!.points },
    player: ownRow
      ? { code: me.driver.code, name: me.driver.name, team: name(me.team), teamId: TEAMS[me.team]!.id, position: positionOf(standings, me.driver.code), points: ownRow.points, wins: ownRow.wins, podiums: ownRow.podiums }
      : null,
  };

  const report: Report = {
    year: next,
    retired: [],
    rookies: [],
    moves: [],
    stays: [],
    cars: [],
    player: { name: me.driver.name, team: name(me.team), teamId: TEAMS[me.team]!.id, until: me.driver.until, event: 'continues' },
  };

  // The cars first: they are built from where the teams finished.
  const strengths = career.teams.map((t) => strengthOf(t.ratings));
  const mean = strengths.reduce((a, b) => a + b, 0) / strengths.length;
  const cars = career.teams.map((t, i) => developCar(t, plan.ranks[TEAMS[i]!.id]!, mean, rngDev));
  career.teams.forEach((_, i) =>
    report.cars.push({ id: TEAMS[i]!.id, name: name(i), rank: plan.ranks[TEAMS[i]!.id]!, before: round2(strengths[i]!), after: round2(strengthOf(cars[i]!)) }),
  );

  // The seats: a driver keeps his while his contract runs. The player's is settled by what he chose.
  type Seat = Driver | null;
  type Candidate = { driver: Driver; from: number | null };
  const seats: Seat[][] = before.map(() => [null, null]);
  const pool: Candidate[] = [];
  const retired = new Set(plan.retiring);
  let chosen: Driver | null = null;
  let joined = -1;
  if (plan.fate === 'retires') {
    const code = choice?.kind === 'successor' ? choice.code : plan.successors[0]!.code;
    chosen = plan.successors.find((s) => s.code === code) ?? plan.successors[0]!;
  } else if (plan.fate === 'contract-ends' && choice?.kind === 'join') {
    const wanted = choice.team;
    const offer = plan.offers.find((o) => !o.stay && o.team === wanted);
    if (offer) joined = TEAMS.findIndex((t) => t.id === offer.team);
  }
  const ownOffer = plan.offers.find((o) => o.stay);
  /** The player's driver on his way to another team: he takes a seat there before the market opens. */
  const mover: { driver: Driver | null } = { driver: null };

  before.forEach((t, i) => {
    t.drivers.forEach((d, k) => {
      if (d.code === career.player) {
        if (plan.fate === 'retires') {
          report.retired.push({ name: d.name, age: d.age, team: name(i), player: true });
          seats[i]![k] = chosen!;
          report.rookies.push({ name: chosen!.name, age: chosen!.age, country: chosen!.country, skill: chosen!.skill, potential: chosen!.potential, team: name(i), player: true });
          report.player = { name: chosen!.name, team: name(i), teamId: TEAMS[i]!.id, until: chosen!.until, event: 'successor' };
        } else if (plan.fate === 'continues') {
          seats[i]![k] = develop(d, rngDev);
        } else if (joined >= 0) {
          const offer = plan.offers.find((o) => o.team === TEAMS[joined]!.id)!;
          mover.driver = { ...develop(d, rngDev), until: offer.until };
        } else {
          const until = ownOffer?.until ?? year + 2;
          seats[i]![k] = { ...develop(d, rngDev), until };
          report.player = { name: d.name, team: name(i), teamId: TEAMS[i]!.id, until, event: 'stays' };
          report.stays.push({ name: d.name, team: name(i), until, player: true });
        }
      } else if (retired.has(d.code)) {
        report.retired.push({ name: d.name, age: d.age, team: name(i), player: false });
      } else if (d.until > year) {
        seats[i]![k] = develop(d, rngDev);
      } else {
        pool.push({ driver: develop(d, rngDev), from: i });
      }
    });
  });

  // The team the player goes to has a seat free for him: it is not for the market.
  if (mover.driver) {
    const free = seats[joined]!.findIndex((s) => s === null);
    if (free < 0) throw new Error('The team that made the offer has no seat.');
    seats[joined]![free] = mover.driver;
    report.moves.push({ name: mover.driver.name, from: name(me.team), to: name(joined), player: true });
    report.player = { name: mover.driver.name, team: name(joined), teamId: TEAMS[joined]!.id, until: mover.driver.until, event: 'joins' };
  }

  // The newcomers take the seats that are left (the player's own successor has his already).
  const taken = takenBy([...before.flatMap((t) => t.drivers), ...plan.successors]);
  const open = seats.reduce((n, row) => n + row.filter((s) => s === null).length, 0);
  for (let n = pool.length; n < open; n++) pool.push({ driver: rookie(rngMarket, taken, next + rngMarket.int(CONTRACT.rookie - 1, CONTRACT.max - 1)), from: null });

  // The better teams choose first, a seat each, round after round. A team likes its own driver a little more than he is worth.
  const noise = new Map(pool.map((p) => [p.driver.code, rngMarket.range(-0.04, 0.04)]));
  const worth = (p: Candidate, team: number): number => valueOf(p.driver, p.from === null ? null : positionOf(standings, p.driver.code)) + noise.get(p.driver.code)! + (p.from === team ? LOYALTY : 0);
  const prestige = (i: number): number => 0.65 * (1 - (plan.ranks[TEAMS[i]!.id]! - 1) / (TEAMS.length - 1)) + 0.35 * ((strengths[i]! - 3) / 2);
  const order = TEAMS.map((_, i) => i).sort((a, b) => prestige(b) - prestige(a) || a - b);
  for (let round = 0; round < 2; round++) {
    for (const t of order) {
      const free = seats[t]!.findIndex((s) => s === null);
      if (free < 0) continue;
      let best = 0;
      for (let i = 1; i < pool.length; i++) if (worth(pool[i]!, t) > worth(pool[best]!, t)) best = i;
      const pick = pool.splice(best, 1)[0]!;
      const isNew = pick.from === null;
      const until = isNew ? pick.driver.until : year + rngMarket.int(CONTRACT.min, CONTRACT.max);
      seats[t]![free] = { ...pick.driver, until };
      if (isNew) report.rookies.push({ name: pick.driver.name, age: pick.driver.age, country: pick.driver.country, skill: pick.driver.skill, potential: pick.driver.potential, team: name(t), player: false });
      else if (pick.from === t) report.stays.push({ name: pick.driver.name, team: name(t), until, player: false });
      else report.moves.push({ name: pick.driver.name, from: name(pick.from!), to: name(t), player: false });
    }
  }
  if (pool.length) throw new Error('A driver was left without a seat.');

  const teams: RosterTeam[] = before.map((_, i) => ({ ratings: cars[i]!, drivers: [seats[i]![0]!, seats[i]![1]!] }));
  const playerCode = plan.fate === 'retires' ? chosen!.code : career.player;
  const out: Career = { version: CAREER_VERSION, year: next, seed: career.seed, player: playerCode, teams, history: [...career.history, honours] };
  const mine = playerSeat(out);
  report.player.until = mine.driver.until;
  return { career: out, report };
}

/* --------------------------------------------------------------- storage */

const isDriver = (v: unknown): v is Driver => {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  const text = (k: string): boolean => typeof d[k] === 'string' && (d[k] as string).length > 0;
  const num = (k: string): boolean => typeof d[k] === 'number' && Number.isFinite(d[k] as number);
  return text('code') && /^[A-Z]{3}$/.test(d.code as string) && text('name') && text('surname') && num('number') && text('country') && typeof d.slug === 'string' && /^#[0-9a-fA-F]{6}$/.test(String(d.helmet)) && num('skill') && num('age') && num('potential') && num('until');
};

/** A career read from storage, or null for anything the game could not have saved. */
export function decodeCareer(value: unknown): Career | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<Career>;
  if (v.version !== CAREER_VERSION || typeof v.year !== 'number' || typeof v.seed !== 'number' || typeof v.player !== 'string' || !Array.isArray(v.teams) || v.teams.length !== TEAMS.length || !Array.isArray(v.history)) return null;
  const teams: RosterTeam[] = [];
  for (const t of v.teams as Partial<RosterTeam>[]) {
    if (!t || !Array.isArray(t.ratings) || t.ratings.length !== 4 || !t.ratings.every((r) => typeof r === 'number' && r >= 3 && r <= 5) || !Array.isArray(t.drivers) || t.drivers.length !== 2 || !isDriver(t.drivers[0]) || !isDriver(t.drivers[1])) return null;
    teams.push({ ratings: [t.ratings[0]!, t.ratings[1]!, t.ratings[2]!, t.ratings[3]!], drivers: [{ ...t.drivers[0] }, { ...t.drivers[1] }] });
  }
  const codes = teams.flatMap((t) => t.drivers.map((d) => d.code));
  if (new Set(codes).size !== codes.length || !codes.includes(v.player)) return null;
  const history: Honours[] = [];
  for (const h of v.history as Partial<Honours>[]) {
    if (!h || typeof h.year !== 'number' || !h.champion || typeof h.champion.name !== 'string' || !h.constructors || typeof h.constructors.name !== 'string') return null;
    history.push(h as Honours);
  }
  return { version: CAREER_VERSION, year: v.year, seed: v.seed >>> 0, player: v.player, teams, history };
}
