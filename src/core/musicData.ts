import type { ThemeId } from '../game/data';

/*
 * Original soundtrack, written as data.
 *
 * Each song is a list of sections. A section has a chord for every bar and names a pattern for each
 * instrument. Patterns are 16 characters, one per sixteenth note of a 4/4 bar:
 *   drums   X accent, x hit, g ghost, o open hat (hats only), . rest
 *   bass    1 root, 3 third, 5 fifth, 7 seventh, 8 octave up, o octave down, . rest, - hold
 *   guitar  P palm-muted power chord, R palm-muted root, S sustained power chord, . rest, - hold
 *   arp     0-9 step on the chord ladder (chord tones, going up through the octaves), . rest, - hold
 *   pad     C chord, - hold
 * Lead lines are written per bar as note names with a length in sixteenths ("E5:4 D5:2 r:2 ...").
 */

export type KitStyle = 'rock' | 'electro' | 'soft';
export type BassStyle = 'pick' | 'synth';
export type PadStyle = 'warm' | 'glass';
export type PluckStyle = 'pluck' | 'bell' | 'saw';
export type LeadStyle = 'saw' | 'square' | 'soft';

export type SongId = 'menu' | 'redline' | 'neon' | 'heat';

export interface DrumPattern {
  kick: string;
  snare?: string;
  clap?: string;
  hat?: string;
}

export interface SectionDef {
  name: string;
  bars: number;
  /** One chord symbol per bar, cycling when there are fewer than `bars`. */
  chords: string;
  drums?: string;
  bass?: string;
  guitar?: string;
  arp?: string;
  pad?: string;
  lead?: string;
  /** Crash cymbal on the first beat. */
  crash?: boolean;
  /** Snare roll in the last bar. */
  fill?: boolean;
  /** Rising noise sweep through the last bar. */
  riser?: boolean;
}

export interface SongDef {
  id: SongId;
  name: string;
  bpm: number;
  kit: KitStyle;
  bass: BassStyle;
  pad: PadStyle;
  pluck: PluckStyle;
  lead: LeadStyle;
  /** Loudness trim between songs. */
  gain: number;
  /** Pitch classes of the key's scale, used to check the written melodies. */
  scale: readonly number[];
  drums: Record<string, DrumPattern>;
  bassLines: Record<string, string>;
  guitars: Record<string, string>;
  arps: Record<string, string>;
  pads: Record<string, string>;
  leads: Record<string, readonly string[]>;
  sections: readonly SectionDef[];
  /** Name of the section the song returns to when it reaches the end. */
  loopFrom: string;
}

/* --------------------------------------------------------------------- songs */

const A_MINOR = [9, 11, 0, 2, 4, 5, 7];
const E_MINOR = [4, 6, 7, 9, 11, 0, 2];
const D_MINOR = [2, 4, 5, 7, 9, 10, 0];

const MENU: SongDef = {
  id: 'menu',
  name: 'Slow Burn',
  bpm: 92,
  kit: 'soft',
  bass: 'pick',
  pad: 'warm',
  pluck: 'pluck',
  lead: 'saw',
  gain: 0.67,
  scale: A_MINOR,
  drums: {
    soft: { kick: 'X.........x.....', snare: '........x.......', hat: 'g.x.g.x.g.x.g.x.' },
    rock: { kick: 'X.....x...x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.o.' },
    build: { kick: 'X.......X.......', snare: '........x...x.x.', hat: 'x.x.x.x.x.x.x.x.' },
    bridge: { kick: 'X.......X.......', hat: 'g...g...g...g...' },
  },
  bassLines: { slow: '1---------1-----', eighths: '1.1.1.1.1.1.1.1.', lift: '1.1.8.1.1.1.8.5.' },
  guitars: { strum: 'S---S---S---S---' },
  arps: { sparse: '0...2...3...2...', eighth: '0.2.3.2.1.2.3.4.' },
  pads: { hold: 'C---------------' },
  leads: {
    chorus: [
      'C5:4 C5:2 A4:2 C5:4 F5:4',
      'E5:4 E5:2 C5:2 E5:4 G5:4',
      'D5:4 D5:2 B4:2 D5:6 r:2',
      'C5:4 B4:2 A4:2 E5:8',
      'F5:4 F5:2 C5:2 F5:4 A5:4',
      'G5:4 G5:2 E5:2 G5:8',
      'B5:4 A5:2 G5:2 D5:4 G5:4',
      'E5:6 C5:2 A4:8',
    ],
  },
  sections: [
    { name: 'intro', bars: 4, chords: 'Am F C G', pad: 'hold', arp: 'sparse', riser: true },
    { name: 'verse', bars: 8, chords: 'Am F C G Am F C E', drums: 'soft', bass: 'slow', pad: 'hold', arp: 'eighth' },
    { name: 'pre', bars: 4, chords: 'Dm Am Dm E', drums: 'build', bass: 'eighths', pad: 'hold', arp: 'eighth', fill: true, riser: true },
    { name: 'chorus', bars: 8, chords: 'F C G Am F C G Am', drums: 'rock', bass: 'lift', guitar: 'strum', pad: 'hold', lead: 'chorus', crash: true },
    { name: 'bridge', bars: 4, chords: 'Dm F C G', drums: 'bridge', bass: 'slow', pad: 'hold', arp: 'eighth' },
    { name: 'chorus2', bars: 4, chords: 'F C G Am', drums: 'rock', bass: 'lift', guitar: 'strum', pad: 'hold', lead: 'chorus', crash: true, fill: true },
  ],
  loopFrom: 'intro',
};

const REDLINE: SongDef = {
  id: 'redline',
  name: 'Redline',
  bpm: 150,
  kit: 'rock',
  bass: 'pick',
  pad: 'warm',
  pluck: 'saw',
  lead: 'saw',
  gain: 0.66,
  scale: A_MINOR,
  drums: {
    intro: { kick: 'X.......X.......', hat: 'x.x.x.x.x.x.x.x.' },
    drive: { kick: 'X.....x.X.....x.', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' },
    chorus: { kick: 'X...x...X...x...', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.o.' },
    break: { kick: 'X.......X.......', snare: '....x.......x...', hat: 'g.g.g.g.g.g.g.g.' },
  },
  bassLines: { eighths: '1.1.1.1.1.1.1.1.', lift: '1.1.8.1.1.1.8.5.' },
  guitars: { chug: 'P.P.P.P.P.P.P.P.', power: 'S-------S-S-S---', ring: 'S---------------' },
  arps: { fast: '0123210123210123' },
  pads: { hold: 'C---------------' },
  leads: {
    chorus: [
      'A4:2 C5:2 E5:4 D5:2 C5:2 A4:4',
      'A4:2 C5:2 F5:4 E5:2 C5:2 A4:4',
      'G4:2 C5:2 E5:4 G5:4 E5:4',
      'D5:2 G5:2 B5:4 A5:2 G5:2 D5:4',
      'E5:6 E5:2 D5:4 C5:4',
      'C5:6 C5:2 A4:4 C5:4',
      'E5:6 E5:2 G5:4 E5:4',
      'D5:4 B4:4 G4:4 B4:2 D5:2',
    ],
  },
  sections: [
    { name: 'intro', bars: 2, chords: 'Am Am', drums: 'intro', guitar: 'chug', fill: true, riser: true },
    { name: 'verse', bars: 8, chords: 'Am Am F G Am Am F E', drums: 'drive', bass: 'eighths', guitar: 'chug' },
    { name: 'pre', bars: 4, chords: 'F F G G', drums: 'drive', bass: 'eighths', guitar: 'power', pad: 'hold', arp: 'fast', fill: true, riser: true },
    { name: 'chorus', bars: 8, chords: 'Am F C G Am F C G', drums: 'chorus', bass: 'lift', guitar: 'power', pad: 'hold', lead: 'chorus', crash: true },
    { name: 'break', bars: 4, chords: 'F G Am Am', drums: 'break', pad: 'hold', arp: 'fast', riser: true },
    { name: 'final', bars: 4, chords: 'Am F C G', drums: 'chorus', bass: 'lift', guitar: 'power', pad: 'hold', arp: 'fast', lead: 'chorus', crash: true, fill: true },
  ],
  loopFrom: 'verse',
};

const NEON: SongDef = {
  id: 'neon',
  name: 'Neon Drive',
  bpm: 128,
  kit: 'electro',
  bass: 'synth',
  pad: 'glass',
  pluck: 'saw',
  lead: 'square',
  gain: 0.71,
  scale: E_MINOR,
  drums: {
    intro: { kick: 'X...X...X...X...', hat: 'g.o.g.o.g.o.g.o.' },
    drive: { kick: 'X...X...X...X...', clap: '....X.......X...', hat: 'g.o.g.o.g.o.g.o.' },
    break: { kick: 'X.......X.......', clap: '........x.......', hat: 'g.g.g.g.g.g.g.g.' },
  },
  bassLines: { pump: '1.1.1.1.1.1.1.1.', walk: '1.1.8.1.5.1.8.1.' },
  guitars: {},
  arps: { fast: '0123210123210123', slow: '0.1.2.3.2.1.2.3.' },
  pads: { hold: 'C---------------', stab: '..C...C...C...C.' },
  leads: {
    hook: [
      'G5:4 E5:4 C5:4 D5:4',
      'D5:4 G5:4 B4:4 D5:4',
      'A4:4 D5:4 F#5:4 E5:4',
      'B4:4 E5:4 G5:4 F#5:4',
    ],
  },
  sections: [
    { name: 'intro', bars: 2, chords: 'Em Em', drums: 'intro', pad: 'hold', arp: 'slow', riser: true },
    { name: 'verse', bars: 8, chords: 'Em Em C D Em Em C D', drums: 'drive', bass: 'pump', pad: 'stab', arp: 'fast' },
    { name: 'pre', bars: 4, chords: 'Am Am C D', drums: 'drive', bass: 'pump', pad: 'hold', arp: 'fast', fill: true, riser: true },
    { name: 'chorus', bars: 8, chords: 'C G D Em C G D Em', drums: 'drive', bass: 'walk', pad: 'hold', arp: 'fast', lead: 'hook', crash: true },
    { name: 'break', bars: 4, chords: 'Am Am Em Em', drums: 'break', pad: 'hold', arp: 'slow', riser: true },
    { name: 'final', bars: 8, chords: 'C G D Em C G D Em', drums: 'drive', bass: 'walk', pad: 'hold', arp: 'fast', lead: 'hook', crash: true, fill: true },
  ],
  loopFrom: 'verse',
};

const HEAT: SongDef = {
  id: 'heat',
  name: 'Heat',
  bpm: 140,
  kit: 'rock',
  bass: 'synth',
  pad: 'warm',
  pluck: 'saw',
  lead: 'square',
  gain: 0.63,
  scale: D_MINOR,
  drums: {
    intro: { kick: 'X.......X.......', hat: 'x.x.x.x.x.x.x.x.' },
    drive: { kick: 'X.xx..x.X.xx..x.', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' },
    chorus: { kick: 'X.x.x...X.x.x...', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.o.' },
    break: { kick: 'X.......X.......', snare: '........X.......', hat: 'g.g.g.g.g.g.g.g.' },
  },
  bassLines: { eighths: '1.1.1.1.1.1.1.1.', drive: '1.11.1.11.11.1.1' },
  guitars: { gallop: 'PPP.PPP.PPP.PPP.', power: 'S-------S-S-S---', ring: 'S---------------' },
  arps: { slow: '0.1.2.3.2.1.2.3.' },
  pads: { hold: 'C---------------' },
  leads: {
    chorus: [
      'F5:4 F5:2 D5:2 F5:4 Bb5:4',
      'G5:4 G5:2 E5:2 G5:8',
      'A5:4 A5:2 F5:2 D5:8',
      'F5:6 E5:2 D5:4 A4:4',
      'D5:4 F5:4 Bb5:4 A5:4',
      'G5:4 E5:4 C5:4 E5:4',
      'E5:4 C#5:4 A4:4 C#5:4',
      'A4:4 C#5:4 E5:4 G5:4',
    ],
  },
  sections: [
    { name: 'intro', bars: 2, chords: 'Dm Dm', drums: 'intro', guitar: 'gallop', fill: true, riser: true },
    { name: 'verse', bars: 8, chords: 'Dm Dm Bb C Dm Dm Gm A', drums: 'drive', bass: 'eighths', guitar: 'gallop' },
    { name: 'pre', bars: 4, chords: 'Bb Bb C C', drums: 'drive', bass: 'eighths', guitar: 'power', pad: 'hold', fill: true, riser: true },
    { name: 'chorus', bars: 8, chords: 'Bb C Dm Dm Bb C A A', drums: 'chorus', bass: 'drive', guitar: 'power', pad: 'hold', lead: 'chorus', crash: true },
    { name: 'break', bars: 4, chords: 'Gm Gm A A', drums: 'break', guitar: 'ring', pad: 'hold', arp: 'slow', riser: true },
    { name: 'final', bars: 4, chords: 'Bb C Dm Dm', drums: 'chorus', bass: 'drive', guitar: 'power', pad: 'hold', lead: 'chorus', crash: true, fill: true },
  ],
  loopFrom: 'verse',
};

export const SONG_DEFS: Record<SongId, SongDef> = { menu: MENU, redline: REDLINE, neon: NEON, heat: HEAT };

/** Which race song plays on which kind of track. */
export const THEME_SONG: Record<ThemeId, SongId> = {
  meadow: 'redline',
  coast: 'redline',
  desert: 'heat',
  city: 'neon',
};

/* ------------------------------------------------------------------ compiler */

export type Instrument = 'kick' | 'snare' | 'clap' | 'hat' | 'openHat' | 'crash' | 'bass' | 'pad' | 'guitar' | 'pluck' | 'lead' | 'riser';

export interface Hit {
  inst: Instrument;
  /** MIDI notes (empty for drums and effects). */
  notes: readonly number[];
  /** Length in sixteenth notes. */
  steps: number;
  vel: number;
  /** Palm-muted guitar. */
  mute?: boolean;
}

export interface CompiledSong {
  def: SongDef;
  /** Hits that start on every sixteenth note of the song, intro included. */
  steps: Hit[][];
  /** Step the song jumps back to after the last one. */
  loopStart: number;
  /** Seconds of one sixteenth note. */
  stepSeconds: number;
  /** Seconds from the start to `loopFrom`, i.e. the length of the lead-in. */
  introSeconds: number;
}

export interface Chord {
  /** Pitch class of the root, 0..11. */
  root: number;
  /** Intervals above the root. */
  tones: readonly number[];
}

const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUALITIES: Record<string, readonly number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '5': [0, 7],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
};

export function parseChord(symbol: string): Chord {
  const m = /^([A-G])([#b]?)(.*)$/.exec(symbol);
  const tones = m ? QUALITIES[m[3]!] : undefined;
  if (!m || !tones) throw new Error(`Unknown chord "${symbol}"`);
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return { root: (NOTE_PC[m[1]!]! + accidental + 12) % 12, tones };
}

export function parseNote(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error(`Unknown note "${name}"`);
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + NOTE_PC[m[1]!]! + accidental;
}

/** The note with pitch class `pc` in [lo, lo + 12). */
const inRange = (pc: number, lo: number): number => lo + ((((pc - lo) % 12) + 12) % 12);

const BASS_LOW = 35;
const GUITAR_LOW = 40;
const PAD_LOW = 48;
const ARP_LOW = 57;
const NO_NOTES: readonly number[] = [];

const STEPS_PER_BAR = 16;
const FILL_STEPS = [10, 12, 13, 14, 15];
const FILL_VELOCITY = [0.5, 0.6, 0.72, 0.86, 1];

function bars(pattern: string, what: string): string {
  const p = pattern.replace(/\s+/g, '');
  if (p.length !== STEPS_PER_BAR) throw new Error(`Pattern "${pattern}" (${what}) must have ${STEPS_PER_BAR} steps`);
  return p;
}

/** Calls `emit(char, index, length)` for every note start of a pattern; `-` extends the previous note. */
function walk(pattern: string, what: string, emit: (c: string, index: number, length: number) => void): void {
  const p = bars(pattern, what);
  for (let i = 0; i < p.length; i++) {
    const c = p[i]!;
    if (c === '.' || c === '-') continue;
    let length = 1;
    while (p[i + length] === '-') length++;
    emit(c, i, length);
  }
}

const DRUM_LEVEL: Record<string, number> = { X: 1, x: 0.78, g: 0.42 };

/** Expand a song into the hits of each sixteenth note. */
export function compileSong(def: SongDef): CompiledSong {
  const steps: Hit[][] = [];
  let at = 0;
  let loopStart = -1;
  const need = <T>(table: Record<string, T>, name: string, what: string): T => {
    const v = table[name];
    if (v === undefined) throw new Error(`${def.id}: no ${what} pattern "${name}"`);
    return v;
  };

  for (const sec of def.sections) {
    if (sec.name === def.loopFrom) loopStart = at;
    const chords = sec.chords.split(/\s+/).filter(Boolean).map(parseChord);
    if (!chords.length) throw new Error(`${def.id}/${sec.name}: no chords`);
    for (let bar = 0; bar < sec.bars; bar++) {
      const base = at + bar * STEPS_PER_BAR;
      const chord = chords[bar % chords.length]!;
      const last = bar === sec.bars - 1;
      const put = (step: number, hit: Hit): void => {
        (steps[base + step] ??= []).push(hit);
      };
      for (let s = 0; s < STEPS_PER_BAR; s++) steps[base + s] ??= [];

      if (sec.crash && bar === 0) put(0, { inst: 'crash', notes: NO_NOTES, steps: 16, vel: 0.9 });
      if (sec.riser && last) put(0, { inst: 'riser', notes: NO_NOTES, steps: 16, vel: 1 });

      if (sec.drums) {
        const kit = need(def.drums, sec.drums, 'drum');
        const hits = (pattern: string | undefined, inst: Instrument, what: string): void => {
          if (!pattern) return;
          walk(pattern, what, (c, i) => {
            if (inst === 'hat' && c === 'o') put(i, { inst: 'openHat', notes: NO_NOTES, steps: 1, vel: 0.7 });
            else put(i, { inst, notes: NO_NOTES, steps: 1, vel: DRUM_LEVEL[c] ?? 0.8 });
          });
        };
        hits(kit.kick, 'kick', 'kick');
        hits(kit.snare, 'snare', 'snare');
        hits(kit.clap, 'clap', 'clap');
        hits(kit.hat, 'hat', 'hat');
      }
      if (sec.fill && last) FILL_STEPS.forEach((s, i) => put(s, { inst: 'snare', notes: NO_NOTES, steps: 1, vel: FILL_VELOCITY[i]! }));

      if (sec.bass) {
        const root = inRange(chord.root, BASS_LOW);
        const third = chord.tones[1] ?? 7;
        const fifth = chord.tones[2] ?? chord.tones[1] ?? 7;
        const seventh = chord.tones[3] ?? 10;
        const interval: Record<string, number> = { '1': 0, '3': third, '5': fifth, '7': seventh, '8': 12, o: -12 };
        walk(need(def.bassLines, sec.bass, 'bass'), 'bass', (c, i, len) => {
          const iv = interval[c];
          if (iv === undefined) throw new Error(`${def.id}: bad bass step "${c}"`);
          put(i, { inst: 'bass', notes: [root + iv], steps: len, vel: i % 4 === 0 ? 1 : 0.85 });
        });
      }

      if (sec.guitar) {
        const root = inRange(chord.root, GUITAR_LOW);
        const power = [root, root + 7, root + 12];
        walk(need(def.guitars, sec.guitar, 'guitar'), 'guitar', (c, i, len) => {
          if (c === 'P') put(i, { inst: 'guitar', notes: power, steps: 1, vel: i % 4 === 0 ? 1 : 0.8, mute: true });
          else if (c === 'R') put(i, { inst: 'guitar', notes: [root], steps: 1, vel: 0.85, mute: true });
          else if (c === 'S') put(i, { inst: 'guitar', notes: power, steps: len, vel: 0.95 });
          else throw new Error(`${def.id}: bad guitar step "${c}"`);
        });
      }

      if (sec.arp) {
        const root = inRange(chord.root, ARP_LOW);
        const ladder = (n: number): number => root + chord.tones[n % chord.tones.length]! + 12 * Math.floor(n / chord.tones.length);
        walk(need(def.arps, sec.arp, 'arp'), 'arp', (c, i, len) => {
          const n = Number(c);
          if (!Number.isInteger(n)) throw new Error(`${def.id}: bad arp step "${c}"`);
          put(i, { inst: 'pluck', notes: [ladder(n)], steps: len, vel: i % 4 === 0 ? 0.9 : 0.7 });
        });
      }

      if (sec.pad) {
        const root = inRange(chord.root, PAD_LOW);
        const t = chord.tones;
        const voicing = [root, root + (t[2] ?? 7), root + 12 + (t[1] ?? 7), root + 12 + (t[3] ?? t[2] ?? 7)];
        walk(need(def.pads, sec.pad, 'pad'), 'pad', (c, i, len) => {
          if (c !== 'C') throw new Error(`${def.id}: bad pad step "${c}"`);
          put(i, { inst: 'pad', notes: voicing, steps: len, vel: 1 });
        });
      }

      if (sec.lead) {
        const line = need(def.leads, sec.lead, 'lead');
        let step = 0;
        for (const token of line[bar % line.length]!.split(/\s+/).filter(Boolean)) {
          const [name, len] = token.split(':');
          const length = Number(len);
          if (!name || !Number.isInteger(length) || length < 1) throw new Error(`${def.id}: bad lead token "${token}"`);
          if (name !== 'r') put(step, { inst: 'lead', notes: [parseNote(name)], steps: length, vel: step % 4 === 0 ? 1 : 0.85 });
          step += length;
        }
        if (step !== STEPS_PER_BAR) throw new Error(`${def.id}/${sec.name}: lead bar "${line[bar % line.length]}" has ${step} steps`);
      }
    }
    at += sec.bars * STEPS_PER_BAR;
  }

  if (loopStart < 0) throw new Error(`${def.id}: no section named "${def.loopFrom}"`);
  const stepSeconds = 60 / def.bpm / 4;
  return { def, steps, loopStart, stepSeconds, introSeconds: loopStart * stepSeconds };
}

/** The song position for a running step counter: the song plays once, then repeats from `loopStart`. */
export function songStep(song: CompiledSong, counter: number): number {
  const total = song.steps.length;
  if (counter < total) return counter;
  return song.loopStart + ((counter - song.loopStart) % (total - song.loopStart));
}

export function hitsAt(song: CompiledSong, counter: number): readonly Hit[] {
  return song.steps[songStep(song, counter)] ?? [];
}

/** Position of a running song: the next sixteenth note to hand out and the audio-clock time it starts. */
export interface Cursor {
  counter: number;
  nextTime: number;
}

/** A page that stalls for longer than this (seconds) skips ahead instead of replaying what it missed. */
const STALL = 0.25;

/**
 * Hands every note that starts before `now + lookahead` to `emit(counter, time)`, in order, and advances
 * the cursor. After a long stall the missed notes are skipped so they do not all sound at once.
 */
export function pump(
  cursor: Cursor,
  stepSeconds: number,
  now: number,
  lookahead: number,
  emit: (counter: number, time: number) => void,
): void {
  if (cursor.nextTime < now - STALL) {
    const missed = Math.ceil((now - cursor.nextTime) / stepSeconds);
    cursor.counter += missed;
    cursor.nextTime += missed * stepSeconds;
  }
  while (cursor.nextTime < now + lookahead) {
    emit(cursor.counter, Math.max(cursor.nextTime, now));
    cursor.counter++;
    cursor.nextTime += stepSeconds;
  }
}

const cache: Partial<Record<SongId, CompiledSong>> = {};

export function loadSong(id: SongId): CompiledSong {
  return (cache[id] ??= compileSong(SONG_DEFS[id]));
}
