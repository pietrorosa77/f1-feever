import type { Action } from '../core/input';
import type { Settings } from '../core/storage';
import type { Event } from '../game/calendar';
import type { Career, CareerPilot, Choice, Honours, Plan, Report } from '../game/career';
import type { Season } from '../game/championship';
import type { Setup, TyreId } from '../game/data';
import type { RaceResultEntry } from '../game/race';
import type { LapRecord, RecordBook, RecordKind } from '../game/records';
import type { Conditions, RaceSettings } from '../game/session';

export interface Screen {
  el: HTMLElement;
  /** Return true when the action was consumed. */
  onAction(action: Action): boolean;
  /** An overlay that was opened over this screen (the settings, say) has been closed: what it may have changed can be shown again. */
  onResume?(): void;
  dispose?(): void;
}

export type SfxKind = 'move' | 'select' | 'error' | 'buy' | 'back';

export type SetupMode = 'season' | 'race';

/** What the title shows of the career in the save slot. */
export interface CareerSummary {
  /** The season being raced. */
  year: number;
  /** The Grands Prix of the season that are done. */
  round: number;
  /** The season is over (the winter is next). */
  over: boolean;
  driver: string;
  team: string;
  /** The champions of the seasons that are over. */
  history: Honours[];
}

/** How a lap of a race or a session compared with the record of the circuit: the record as it stands now, and whether it was set just now. */
export interface RecordNote {
  kind: RecordKind;
  record: LapRecord;
  broken: boolean;
}

/** What the next Grand Prix of a championship is like, for the paddock screen. */
export interface RoundInfo {
  round: number;
  event: Event;
  conditions: Conditions;
  settings: RaceSettings;
}

/** Everything the results screens need to show how a race went. */
export interface ResultsData {
  results: RaceResultEntry[];
  event: Event;
  conditions: Conditions;
  laps: number;
  /** The code of the driver the player had. */
  driver: string;
  /** The championship, with this race counted, or null after a quick race. */
  season: Season | null;
  /** The record of the lap of a race on this circuit, after this race. */
  record: RecordNote | null;
}

/** Everything a screen may ask of the application. */
export interface AppApi {
  sfx(kind: SfxKind): void;
  /** Whether the game is played with fingers on this screen: the controls are then buttons on the screen, and there are no keys to press. */
  touchOn(): boolean;
  /** The name of the game pad that drives, or null when there is none. */
  padName(): string | null;
  settings(): Settings;
  setSettings(patch: Partial<Settings>): void;
  /** Whether the race on screen is shown at night, and a way to switch it (night is only how a race looks, so it works in a race). */
  nightOn(): boolean;
  setNight(on: boolean): void;

  /** The career being played, or the one in the save slot: where it is, and who has won what in it. Null when there is none. */
  careerSummary(): CareerSummary | null;
  /** The career being played. */
  career(): Career | null;
  /** The championship being played. */
  season(): Season | null;
  /** The next Grand Prix of the championship being played. */
  nextRound(): RoundInfo | null;
  /** Changes the setup the championship runs with, from the paddock. */
  setSeasonSetup(setup: Setup): void;
  /** Saves the career's weather mode and updates the upcoming round's forecast. */
  setSeasonWeather(weather: RaceSettings['weather']): Conditions;
  /** The record book. */
  records(): RecordBook;

  openSetup(mode: SetupMode): void;
  openHelp(): void;
  openSettings(): void;
  openCredits(): void;
  openStandings(): void;
  /** The record book and the hall of fame, over the screen that is up. */
  openRecords(page?: 'records' | 'fame'): void;
  closeOverlay(): void;
  toTitle(): void;

  /** Goes on with the saved career. */
  continueSeason(): void;
  /** Starts a new career with a custom pilot (the saved one, if any, is replaced). */
  startSeason(settings: RaceSettings, pilot: CareerPilot): void;
  /** Opens qualifying or the starting grid for a single race on a circuit. */
  startQuickRace(settings: RaceSettings, circuit: number): void;
  /** Starts the next championship weekend with the selected engine. */
  beginRound(engine?: number): void;
  /** After the results: the paddock of the next round, or the end of the season. */
  afterResults(): void;
  /** After a quick race: the same race on the same circuit again. */
  raceAgain(): void;
  /** Confirms the starting tyres and begins the race countdown. */
  startFromGrid(tyre: TyreId): void;
  /** In a qualifying session: ends it at once (the rest of it is run without anybody watching). */
  endSession(): void;
  resume(): void;
  restartRace(): void;

  /** The winter after a season: what it holds for the player (null outside the winter), and the news of it once it has been decided. */
  winter(): { plan: Plan; report: Report | null } | null;
  /** From the end of the season: the winter begins. */
  nextSeason(): void;
  /** The player's decision about his future (null when there is nothing to decide): the winter is run, and its news shown. */
  decideFuture(choice: Choice | null): void;
  /** From the news of the winter: the paddock of the first round of the new season. */
  startNewSeason(): void;
}
