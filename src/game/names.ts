import type { Rng } from '../core/rng';
import { potentialOf, type Driver } from './roster';

/**
 * The drivers a career brings up: names made from the first names and the family names of 23 countries. They are made up (family
 * names of well-known drivers are left out on purpose), and every one gets a code of three letters, a number and a helmet that no one
 * else on the grid has.
 */
interface Nation {
  country: string;
  first: readonly string[];
  last: readonly string[];
}

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);

const NATIONS: readonly Nation[] = [
  { country: 'Great Britain', first: words('Oliver Harry Callum Jack Freddie Alfie Toby Rory Ewan Josh Theo Archie Jamie'), last: words('Whitfield Hargreaves Pemberton Ashdown Calloway Thornton Fairbanks Kingsley Redfern Holloway Sutcliffe Beaumont Garrity Winslow') },
  { country: 'Italy', first: words('Marco Luca Matteo Davide Lorenzo Federico Andrea Riccardo Simone Tommaso Giacomo Emanuele'), last: words('Rinaldi Bellandi Marchetti Venturi Casadei Ferretti Landi Morandi Sartori Vitale Zanetti Benedetti Colombo Parisi') },
  { country: 'France', first: words('Hugo Théo Lucas Mathis Nathan Maxime Antoine Julien Baptiste Clément Romain Axel'), last: words('Delacroix Marchand Duval Fontaine Lefèvre Moreau Rousseau Garnier Chevalier Lambert Perrin Laurent Dupuis Brunet') },
  { country: 'Germany', first: words('Jonas Lukas Felix Niklas Moritz Tim Leon Finn Paul Jannik Kilian Matthias'), last: words('Brandt Keller Vogel Hoffmann Reinhardt Lindner Krüger Albrecht Seidel Wagner Bauer Kessler Engel Hartmann') },
  { country: 'Spain', first: words('Pablo Diego Álvaro Javier Iker Adrián Marc Raúl Unai Joan Mario Ismael'), last: words('Navarro Ortega Castillo Vidal Herrero Molina Cortés Ibáñez Lozano Serrano Delgado Quintana Montero Salvador') },
  { country: 'Netherlands', first: words('Daan Sem Luuk Bram Thijs Joost Stijn Ruben Niels Pim Jesse Tijmen'), last: words('Bakker Visser Smit Mulder Brouwer Kuiper Hendriks Veldman Postma Dekker Jansen Hoekstra Roos Bosman') },
  { country: 'Brazil', first: words('Thiago Gustavo Matheus Lucas Enzo Caio Bruno Murilo Vinícius Diogo Leandro Otávio'), last: words('Moreira Carvalho Almeida Teixeira Nogueira Barbosa Fonseca Rangel Cardoso Pacheco Siqueira Tavares Menezes Aguiar') },
  { country: 'Argentina', first: words('Joaquín Tomás Santiago Facundo Nicolás Mateo Lautaro Bautista Agustín Ezequiel Ramiro Thiago'), last: words('Paredes Ledesma Benítez Sosa Acosta Ferreyra Domínguez Quiroga Medina Rojas Luna Peralta Giménez Aguirre') },
  { country: 'Japan', first: words('Haruto Ren Sota Kaito Daiki Ryota Yuto Takumi Shun Kenji Naoki Hiroki'), last: words('Tanaka Yamamoto Nakamura Hayashi Fujita Matsuda Okada Inoue Kimura Saito Ogawa Mori Takagi Yoshida') },
  { country: 'Australia', first: words('Jackson Mitchell Lachlan Hayden Cooper Ryder Flynn Angus Blake Riley Harrison Callan'), last: words('Harper Whelan Gallagher Sinclair McAllister Brennan Fitzgerald Dalton Kerr Hartley Prescott Donovan Wilcox Mercer') },
  { country: 'USA', first: words('Tyler Cole Brandon Dylan Mason Logan Carter Wyatt Hunter Colton Jaxon Preston'), last: words('Brooks Sullivan Hayes Whitaker Maddox Coleman Rhodes Dawson Bennett Calhoun Garrett Pruitt Sawyer Gentry') },
  { country: 'Mexico', first: words('Santiago Emiliano Leonardo Ángel Rodrigo Julián Alejandro Ricardo Gael Mateo Iván Omar'), last: words('Villanueva Salazar Herrera Cordero Montes Ibarra Camacho Cervantes Esparza Valdez Navarrete Zamora Rosales Treviño') },
  { country: 'Finland', first: words('Eino Veeti Aleksi Oskari Elias Joonas Miko Topias Ville Arttu Lauri Kasper'), last: words('Heikkinen Niemi Virtanen Laine Korhonen Lehtonen Salminen Koskinen Hakala Rantanen Mäkelä Saarinen Peltola Eskola') },
  { country: 'Denmark', first: words('Mikkel Frederik Emil Rasmus Magnus Mads Nikolaj Christian Jens Anders Lasse Villads'), last: words('Larsen Madsen Holm Kristensen Bruun Thomsen Pedersen Lund Rasmussen Skov Nygaard Eriksen Dalgaard Winther') },
  { country: 'Sweden', first: words('Linus Viktor Isak Gustav Albin Melker Noel Sixten Wilmer Ludvig Folke Algot'), last: words('Lindqvist Bergström Holmgren Sandberg Ekström Nyström Forsberg Åkesson Wikström Hedlund Sjöberg Lundgren Strand Falk') },
  { country: 'Thailand', first: words('Napat Kittipong Nattawut Pichai Somchai Anan Thanawat Arthit Chaiwat Surasak Prasert Wiroj'), last: words('Srisai Chaiyasit Wongsawat Pattanakul Boonmee Kasemsri Suwannarat Thongchai Rattanakul Jirasak Phromsuwan Intharat Saetang Namwong') },
  { country: 'China', first: words('Wei Jun Hao Ming Tao Bo Yichen Zihan Haoran Kai Lei Jian'), last: words('Wang Li Chen Liu Yang Huang Zhao Wu Sun Lin He Gao Xu Ma') },
  { country: 'Canada', first: words('Ethan Noah Mathieu Étienne Cameron Jordan Brayden Owen Connor Tristan Dalton Émile'), last: words('Tremblay Gagnon Roy Bouchard Pelletier Gauthier MacLeod Fraser Campbell Lavoie Cormier Boucher Leclair Morrison') },
  { country: 'Belgium', first: words('Arthur Thomas Louis Lars Wout Robbe Jelle Maxim Senne Yannick Cédric Mathias'), last: words('Peeters Janssens Maes Jacobs Willems Claes Goossens Wouters Hermans Lambrecht Michiels Vermeulen Dubois Lemmens') },
  { country: 'Switzerland', first: words('Noé Nico Fabio Reto Lenny Dario Remo Yanik Silvan Gian Levin Mauro'), last: words('Meier Frei Baumann Steiner Gerber Zimmermann Berger Hofmann Brunner Schneider Moser Widmer Egli Roth') },
  { country: 'Portugal', first: words('Tiago Rodrigo Duarte Miguel Gonçalo Rúben Afonso Nuno Vasco Rui Hélder Salvador'), last: words('Ferreira Costa Sousa Pereira Gomes Martins Rocha Moura Pinto Cunha Lopes Antunes Matos Carneiro') },
  { country: 'New Zealand', first: words('Hamish Finn Jonty Tane Rhys Brodie Wiremu Hemi Rawiri Kahu Ihaia Ngaio'), last: words('Mahuta Tipene Parata Walker Ngata Kingi Hohepa McGregor Stewart Rangi Aroha Marsden Tamati Whittaker') },
  { country: 'India', first: words('Arjun Rohan Aditya Karthik Vikram Siddharth Rahul Aryan Dev Ishaan Nikhil Yash'), last: words('Sharma Iyer Patel Mehta Reddy Nair Kulkarni Joshi Bhatia Menon Chopra Desai Rao Varma') },
];

/** What a new driver may not have, because someone on the grid has it already. */
export interface Taken {
  codes: Set<string>;
  numbers: Set<number>;
  names: Set<string>;
  surnames: Set<string>;
}

export const takenBy = (drivers: readonly Driver[]): Taken => ({
  codes: new Set(drivers.map((d) => d.code)),
  numbers: new Set(drivers.map((d) => d.number)),
  names: new Set(drivers.map((d) => d.name)),
  surnames: new Set(drivers.map((d) => d.surname)),
});

/** A word as plain capital letters: no accents, no spaces. */
const plain = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase();

/** The three letters of a driver in the timing tables: the start of the family name, or other letters of it when someone has those. */
export function codeFor(first: string, surname: string, codes: ReadonlySet<string>): string {
  const s = plain(surname);
  const f = plain(first);
  const tries: string[] = [];
  const at = (i: number, j: number, k: number): void => {
    if (s.length > Math.max(i, j, k)) tries.push(s[i]! + s[j]! + s[k]!);
  };
  at(0, 1, 2);
  at(0, 1, 3);
  at(0, 2, 3);
  at(0, 1, 4);
  at(0, 2, 4);
  if (s.length >= 2 && f.length >= 1) tries.push(f[0]! + s[0]! + s[1]!, s[0]! + s[1]! + f[0]!);
  for (const t of tries) if (t.length === 3 && !codes.has(t)) return t;
  // Out of ideas: the letters of the family name, and a letter of the alphabet from the end of it.
  for (let c = 0; c < 26; c++) {
    const t = (s + 'XXX').slice(0, 2) + String.fromCharCode(90 - c);
    if (!codes.has(t)) return t;
  }
  throw new Error('No code is free.');
}

const hex = (n: number): string => Math.round(n * 255).toString(16).padStart(2, '0');

/** A helmet colour: bright and different from one driver to the next. */
function helmetColor(rng: Rng): string {
  const h = rng.next() * 360;
  const s = 0.55 + 0.35 * rng.next();
  const l = 0.5 + 0.12 * rng.next();
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

export interface NewDriver {
  /** The player's chosen name; other new drivers get generated names. */
  name?: string;
  age: number;
  skill: number;
  /** The skill this driver grows into; without it, what a driver of this age and skill usually has. */
  potential?: number;
  /** The last season of the contract. */
  until: number;
}

/** A new driver with a custom or generated name, and a code and number unique on the grid. */
export function makeDriver(rng: Rng, taken: Taken, spec: NewDriver): Driver {
  let nation = rng.pick(NATIONS);
  let first: string;
  let surname: string;
  if (spec.name) {
    const split = spec.name.indexOf(' ');
    first = split < 0 ? spec.name : spec.name.slice(0, split);
    surname = spec.name.slice(split + 1);
  } else {
    first = rng.pick(nation.first);
    surname = rng.pick(nation.last);
    for (let tries = 0; tries < 60 && (taken.names.has(`${first} ${surname}`) || taken.surnames.has(surname)); tries++) {
      nation = rng.pick(NATIONS);
      first = rng.pick(nation.first);
      surname = rng.pick(nation.last);
    }
  }
  const code = codeFor(first, surname, taken.codes);
  let number = rng.int(2, 99);
  for (let tries = 0; tries < 200 && taken.numbers.has(number); tries++) number = rng.int(2, 99);
  for (let n = 2; taken.numbers.has(number) && n <= 99; n++) number = n;
  const name = spec.name || `${first} ${surname}`;
  taken.codes.add(code);
  taken.numbers.add(number);
  taken.names.add(name);
  taken.surnames.add(surname);
  return {
    code,
    name,
    surname,
    number,
    country: nation.country,
    slug: '',
    helmet: helmetColor(rng),
    skill: spec.skill,
    age: spec.age,
    potential: spec.potential ?? potentialOf(spec.skill, spec.age),
    until: spec.until,
  };
}
