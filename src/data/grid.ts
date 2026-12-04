export interface Driver { code: string; name: string; number: number; country: string; slug: string; helmet: string }
export interface Team {
  id: string; name: string; chassis: string; engine: string; base: string;
  paint: string; accent: string; dark: string; nose: number; pod: number;
  // Arcade balance, not measured 2026 telemetry: top speed, acceleration, grip and durability.
  ratings: readonly [number, number, number, number]; drivers: readonly [Driver, Driver];
}
const d = (code: string, name: string, number: number, country: string, slug: string, helmet: string): Driver =>
  ({ code, name, number, country, slug, helmet });
export const SNAPSHOT = '04.12.2026';
export const TEAMS: readonly Team[] = [
  { id: 'ferrari', name: 'Ferrari', chassis: 'SF-26', engine: 'Ferrari', base: 'Maranello', paint: '#ed4344', accent: '#fff0bd', dark: '#681e29', nose: 0.94, pod: .95, ratings: [4,5,4,3],
    drivers: [d('LEC','Charles Leclerc',16,'Monaco','charles-leclerc','#f1f0eb'),d('HAM','Lewis Hamilton',44,'Regno Unito','lewis-hamilton','#f6e548')] },
  { id: 'mercedes', name: 'Mercedes', chassis: 'W17', engine: 'Mercedes', base: 'Brackley', paint: '#c4cecf', accent: '#36ebce', dark: '#263338', nose: .83, pod: 1.04, ratings: [5,4,4,3],
    drivers: [d('RUS','George Russell',63,'Regno Unito','george-russell','#63bbee'),d('ANT','Kimi Antonelli',12,'Italia','kimi-antonelli','#53d399')] },
  { id: 'mclaren', name: 'McLaren', chassis: 'MCL40', engine: 'Mercedes', base: 'Woking', paint: '#ff8b38', accent: '#79d4ed', dark: '#3d332f', nose: .88, pod: 1.09, ratings: [4,4,5,3],
    drivers: [d('NOR','Lando Norris',1,'Regno Unito','lando-norris','#d0f554'),d('PIA','Oscar Piastri',81,'Australia','oscar-piastri','#f7a545')] },
  { id: 'red-bull-racing', name: 'Red Bull Racing', chassis: 'RB22', engine: 'Red Bull Ford', base: 'Milton Keynes', paint: '#396ac6', accent: '#f1bb4b', dark: '#182844', nose: .8, pod: 1.07, ratings: [5,4,4,3],
    drivers: [d('VER','Max Verstappen',3,'Paesi Bassi','max-verstappen','#f4e3bf'),d('HAD','Isack Hadjar',6,'Francia','isack-hadjar','#fa9657')] },
  { id: 'racing-bulls', name: 'Racing Bulls', chassis: 'VCARB 03', engine: 'Red Bull Ford', base: 'Faenza', paint: '#e9e9f4', accent: '#4666ed', dark: '#374880', nose: 1, pod: .89, ratings: [3,5,4,4],
    drivers: [d('LAW','Liam Lawson',30,'Nuova Zelanda','liam-lawson','#ee7271'),d('LIN','Arvid Lindblad',41,'Regno Unito','arvid-lindblad','#efdd6a')] },
  { id: 'alpine', name: 'Alpine', chassis: 'A526', engine: 'Mercedes', base: 'Enstone', paint: '#48a2e8', accent: '#ef93c4', dark: '#20365a', nose: .87, pod: 1.02, ratings: [4,3,4,5],
    drivers: [d('GAS','Pierre Gasly',10,'Francia','pierre-gasly','#7ca8f7'),d('COL','Franco Colapinto',43,'Argentina','franco-colapinto','#9ce6fb')] },
  { id: 'haas', name: 'Haas', chassis: 'VF-26', engine: 'Ferrari', base: 'Kannapolis', paint: '#f4f1dc', accent: '#e75d58', dark: '#373a40', nose: 1, pod: .96, ratings: [3,4,3,5],
    drivers: [d('BEA','Oliver Bearman',87,'Regno Unito','oliver-bearman','#ffe357'),d('CAM','Rafael Câmara',51,'Brasile','rafael-camara','#72db79')] },
  { id: 'audi', name: 'Audi', chassis: 'R26', engine: 'Audi', base: 'Hinwil', paint: '#b7c3ca', accent: '#ff5f43', dark: '#343940', nose: .94, pod: 1.1, ratings: [4,3,3,5],
    drivers: [d('HUL','Nico Hülkenberg',27,'Germania','nico-hulkenberg','#abed42'),d('BOR','Gabriel Bortoleto',5,'Brasile','gabriel-bortoleto','#dbdc48')] },
  { id: 'williams', name: 'Williams', chassis: 'FW48', engine: 'Mercedes', base: 'Grove', paint: '#377fd9', accent: '#80e7fb', dark: '#1c3458', nose: .9, pod: .92, ratings: [5,3,3,4],
    drivers: [d('ALB','Alexander Albon',23,'Thailandia','alexander-albon','#afc6ff'),d('SAI','Carlos Sainz',55,'Spagna','carlos-sainz','#f8a542')] },
  { id: 'aston-martin', name: 'Aston Martin', chassis: 'AMR26', engine: 'Honda', base: 'Silverstone', paint: '#219e82', accent: '#d3eb64', dark: '#193e3b', nose: .85, pod: 1.12, ratings: [3,4,4,5],
    drivers: [d('ALO','Fernando Alonso',14,'Spagna','fernando-alonso','#75bbee'),d('STR','Lance Stroll',18,'Canada','lance-stroll','#edf0eb')] },
  { id: 'cadillac', name: 'Cadillac', chassis: 'MAC-26', engine: 'Ferrari', base: 'Silverstone', paint: '#e2e4df', accent: '#ceb380', dark: '#313338', nose: .97, pod: 1.03, ratings: [4,3,3,5],
    drivers: [d('PER','Sergio Pérez',11,'Messico','sergio-perez','#abd657'),d('BOT','Valtteri Bottas',77,'Finlandia','valtteri-bottas','#86d3ec')] },
];
export const GRID = TEAMS.flatMap(team => team.drivers.map(driver => ({ team, driver })));
export const entryFor = (code: string) => {
  const entry = GRID.find(e => e.driver.code === code);
  if (!entry) throw new Error('Pilota sconosciuto: ' + code);
  return entry;
};
