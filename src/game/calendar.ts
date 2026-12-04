import layouts from './layouts.json';
import type { ThemeId } from './data';

export type LayoutId = keyof typeof layouts;

/**
 * A Grand Prix venue: the 23 of the 2026 calendar in racing order (`round` 1 to 23), and the three venues that were on the 2025
 * calendar and are not on this one, which are there for single races only (`round` null).
 */
export interface Event {
  id: LayoutId;
  /** The end of the event's page on formula1.com. */
  slug: string;
  venue: string;
  gp: string;
  country: string;
  /** Three letters for the HUD. */
  code: string;
  theme: ThemeId;
  /** Whether the real race is run under floodlights (and so, by default, here). */
  night: boolean;
  /** How often it rains there, as a share of the races, for the races whose weather is left to chance. */
  rain: number;
  round: number | null;
  /** The official length of a lap, in kilometres. */
  km: number;
  /** The path of the circuit's page in the atlas at f1-circuits.com. */
  guide: string;
}

interface Extra {
  night?: boolean;
  rain?: number;
  guide: string;
}

const gp = (round: number | null, id: LayoutId, slug: string, venue: string, name: string, country: string, code: string, theme: ThemeId, km: number, x: Extra): Event => ({
  id, slug, venue, gp: name, country, code, theme, night: x.night ?? false, rain: x.rain ?? 0.15, round, km, guide: x.guide,
});

export const CALENDAR: readonly Event[] = [
  gp(1, 'au-1953', 'australia', 'Albert Park', 'Australian Grand Prix', 'Australia', 'MEL', 'meadow', 5.278, { rain: 0.22, guide: 'albert-park-circuit' }),
  gp(2, 'cn-2004', 'china', 'Shanghai', 'Chinese Grand Prix', 'China', 'SHA', 'meadow', 5.451, { rain: 0.22, guide: 'shanghai-international-circuit' }),
  gp(3, 'jp-1962', 'japan', 'Suzuka', 'Japanese Grand Prix', 'Japan', 'SUZ', 'meadow', 5.807, { rain: 0.3, guide: 'suzuka-international-racing-course' }),
  gp(4, 'us-2022', 'miami', 'Miami', 'Miami Grand Prix', 'USA', 'MIA', 'coast', 5.412, { rain: 0.25, guide: 'miami-international-autodrome' }),
  gp(5, 'ca-1978', 'canada', 'Montréal', 'Canadian Grand Prix', 'Canada', 'MTL', 'coast', 4.361, { rain: 0.25, guide: 'circuit-gilles-villeneuve' }),
  gp(6, 'mc-1929', 'monaco', 'Monte Carlo', 'Monaco Grand Prix', 'Monaco', 'MCO', 'city', 3.337, { rain: 0.15, guide: 'circuit-de-monaco' }),
  gp(7, 'es-1991', 'barcelona-catalunya', 'Barcelona', 'Barcelona-Catalunya Grand Prix', 'Spain', 'BCN', 'meadow', 4.657, { rain: 0.12, guide: 'circuit-de-barcelona-catalunya' }),
  gp(8, 'at-1969', 'austria', 'Spielberg', 'Austrian Grand Prix', 'Austria', 'RBR', 'meadow', 4.318, { rain: 0.25, guide: 'red-bull-ring' }),
  gp(9, 'gb-1948', 'great-britain', 'Silverstone', 'British Grand Prix', 'Great Britain', 'SIL', 'meadow', 5.891, { rain: 0.3, guide: 'silverstone-circuit' }),
  gp(10, 'be-1925', 'belgium', 'Spa-Francorchamps', 'Belgian Grand Prix', 'Belgium', 'SPA', 'meadow', 7.004, { rain: 0.38, guide: 'circuit-de-spa-francorchamps' }),
  gp(11, 'hu-1986', 'hungary', 'Hungaroring', 'Hungarian Grand Prix', 'Hungary', 'HUN', 'meadow', 4.381, { rain: 0.2, guide: 'hungaroring' }),
  gp(12, 'nl-1948', 'netherlands', 'Zandvoort', 'Dutch Grand Prix', 'Netherlands', 'ZAN', 'coast', 4.259, { rain: 0.25, guide: 'circuit-zandvoort' }),
  gp(13, 'it-1922', 'italy', 'Monza', 'Italian Grand Prix', 'Italy', 'MNZ', 'meadow', 5.793, { rain: 0.15, guide: 'monza-circuit' }),
  gp(14, 'es-2026', 'spain', 'Madrid', 'Spanish Grand Prix', 'Spain', 'MAD', 'city', 5.414, { rain: 0.08, guide: 'madring' }),
  gp(15, 'az-2016', 'azerbaijan', 'Baku', 'Azerbaijan Grand Prix', 'Azerbaijan', 'BAK', 'city', 6.003, { rain: 0.08, guide: 'baku-city-circuit' }),
  gp(16, 'my-1999', 'bahrain', 'Sepang', 'Bahrain Grand Prix (at Sepang)', 'Malaysia', 'SEP', 'meadow', 5.543, { rain: 0.38, guide: '/historical-circuits/sepang-international-circuit' }),
  gp(17, 'sg-2008', 'singapore', 'Marina Bay', 'Singapore Grand Prix', 'Singapore', 'SIN', 'city', 4.94, { night: true, rain: 0.35, guide: 'marina-bay-street-circuit' }),
  gp(18, 'us-2012', 'united-states', 'Austin', 'United States Grand Prix', 'USA', 'COT', 'desert', 5.513, { rain: 0.12, guide: 'circuit-of-the-americas' }),
  gp(19, 'mx-1962', 'mexico', 'Mexico City', 'Mexico City Grand Prix', 'Mexico', 'MEX', 'city', 4.304, { rain: 0.1, guide: 'autodromo-hermanos-rodriguez' }),
  gp(20, 'br-1940', 'brazil', 'Interlagos', 'São Paulo Grand Prix', 'Brazil', 'INT', 'meadow', 4.309, { rain: 0.32, guide: 'interlagos-circuit' }),
  gp(21, 'us-2023', 'las-vegas', 'Las Vegas', 'Las Vegas Grand Prix', 'USA', 'LAS', 'city', 6.201, { night: true, rain: 0.03, guide: 'las-vegas-strip-circuit' }),
  gp(22, 'qa-2004', 'qatar', 'Lusail', 'Qatar Grand Prix', 'Qatar', 'LUS', 'desert', 5.419, { night: true, rain: 0.02, guide: 'lusail-international-circuit' }),
  gp(23, 'ae-2009', 'united-arab-emirates', 'Yas Marina', 'Abu Dhabi Grand Prix', 'Abu Dhabi', 'YAS', 'desert', 5.281, { night: true, rain: 0.02, guide: 'yas-marina-circuit' }),
];

/** On the 2025 calendar but not on this one: single races only. */
export const EXTRA_2025: readonly Event[] = [
  gp(null, 'bh-2002', 'bahrain', 'Sakhir', 'Bahrain Grand Prix', 'Bahrain', 'SAK', 'desert', 5.412, { night: true, rain: 0.02, guide: 'bahrain-international-circuit' }),
  gp(null, 'sa-2021', 'saudi-arabia', 'Jeddah', 'Saudi Arabian Grand Prix', 'Saudi Arabia', 'JED', 'city', 6.174, { night: true, rain: 0.02, guide: 'jeddah-corniche-circuit' }),
  gp(null, 'it-1953', 'emiliaromagna', 'Imola', 'Emilia Romagna Grand Prix', 'Italy', 'IMO', 'meadow', 4.909, { rain: 0.25, guide: '/#circuits' }),
];

/** Every circuit that can be raced on, the 2026 calendar first. */
export const CIRCUITS: readonly Event[] = [...CALENDAR, ...EXTRA_2025];

export const ATLAS = 'https://f1-circuits.com';
export const atlasUrl = (e: Event): string => ATLAS + (e.guide.startsWith('/') ? e.guide : `/circuits/${e.guide}`);
export const officialUrl = (e: Event): string => `https://www.formula1.com/en/racing/${e.round === null ? 2025 : 2026}/${e.slug}`;
export const kmLabel = (e: Event): string => `${e.km.toFixed(3)} km`;
