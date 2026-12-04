import type { Action } from '../core/input';
import type { Settings } from '../core/storage';
import type { Event } from '../game/calendar';
import type { Season } from '../game/championship';
import type { Setup } from '../game/data';
import type { RaceResultEntry } from '../game/race';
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

  /** The championship in the save slot, if there is one. */
  savedSeason(): Season | null;
  /** The championship being played. */
  season(): Season | null;
  /** The next Grand Prix of the championship being played. */
  nextRound(): RoundInfo | null;
  /** Changes the setup the championship runs with, from the paddock. */
  setSeasonSetup(setup: Setup): void;

  openSetup(mode: SetupMode): void;
  openHelp(): void;
  openSettings(): void;
  openCredits(): void;
  openStandings(): void;
  closeOverlay(): void;
  toTitle(): void;

  /** Goes on with the saved championship. */
  continueSeason(): void;
  /** Starts a new championship (the saved one, if any, is replaced). */
  startSeason(settings: RaceSettings): void;
  /** Starts a single race on a circuit (the index of one of the circuits). */
  startQuickRace(settings: RaceSettings, circuit: number): void;
  /** The paddock to the grid: the next round of the championship starts. */
  beginRound(): void;
  /** After the results: the paddock of the next round, or the end of the season. */
  afterResults(): void;
  /** After a quick race: the same race on the same circuit again. */
  raceAgain(): void;
  /** From the starting grid screen: the race starts, from the grid that the qualifying session made. */
  startFromGrid(): void;
  /** In a qualifying session: ends it at once (the rest of it is run without anybody watching). */
  endSession(): void;
  resume(): void;
  restartRace(): void;
}
