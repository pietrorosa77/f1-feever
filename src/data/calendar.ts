import layouts from './layouts.json';

export type Landscape = 'park' | 'city' | 'coast' | 'desert' | 'night';
export interface Event {
  id: keyof typeof layouts; slug: string; venue: string; gp: string; code: string;
  theme: Landscape; scale: number; width: number;
}
const gp = (id: Event['id'], slug: string, venue: string, name: string, code: string, theme: Landscape, scale = .69, width = 8.6): Event =>
  ({ id, slug, venue, gp: name, code, theme, scale, width });
export const CALENDAR = [
  gp('au-1953','australia','Albert Park','Australia','MEL','park'),
  gp('cn-2004','china','Shanghai','Cina','SHA','park'),
  gp('jp-1962','japan','Suzuka','Giappone','SUZ','park'),
  gp('us-2022','miami','Miami International Autodrome','Miami','MIA','coast'),
  gp('ca-1978','canada','Gilles-Villeneuve','Canada','MTL','coast'),
  gp('mc-1929','monaco','Monte Carlo','Monaco','MCO','city',.93,6.6),
  gp('es-1991','barcelona-catalunya','Barcelona-Catalunya','Barcellona-Catalogna','BCN','park'),
  gp('at-1969','austria','Red Bull Ring','Austria','RBR','park'),
  gp('gb-1948','great-britain','Silverstone','Gran Bretagna','SIL','park'),
  gp('be-1925','belgium','Spa-Francorchamps','Belgio','SPA','park',.64),
  gp('hu-1986','hungary','Hungaroring','Ungheria','HUN','park'),
  gp('nl-1948','netherlands','Zandvoort','Paesi Bassi','ZAN','coast'),
  gp('it-1922','italy','Monza','Italia','MNZ','park',.68,9),
  gp('es-2026','spain','Madring','Spagna','MAD','city',.74),
  gp('az-2016','azerbaijan','Baku City Circuit','Azerbaigian','BAK','city',.76,7.8),
  gp('my-1999','bahrain','Sepang','Bahrein in Malesia','SEP','park'),
  gp('sg-2008','singapore','Marina Bay','Singapore','SIN','night',.82,7.3),
  gp('us-2012','united-states','Circuit of the Americas','Stati Uniti','COT','desert'),
  gp('mx-1962','mexico','Hermanos Rodríguez','Città del Messico','MEX','city'),
  gp('br-1940','brazil','Interlagos','San Paolo','INT','park'),
  gp('us-2023','las-vegas','Las Vegas Strip','Las Vegas','LAS','night',.7),
  gp('qa-2004','qatar','Lusail','Qatar','LUS','desert'),
  gp('ae-2009','united-arab-emirates','Yas Marina','Abu Dhabi','YAS','night'),
] as const;
export const EXTRA_2025 = [
  gp('bh-2002','bahrain','Sakhir','Bahrein','SAK','desert'),
  gp('sa-2021','saudi-arabia','Jeddah Corniche','Arabia Saudita','JED','night',.72),
  gp('it-1953','emiliaromagna','Imola','Emilia-Romagna','IMO','park'),
];
export const CIRCUITS: readonly Event[] = [...CALENDAR,...EXTRA_2025];
export const ATLAS = 'https://f1-circuits.com';
const profiles: Record<Event['id'],[number,string]> = {
  'au-1953':[5.278,'albert-park-circuit'],'cn-2004':[5.451,'shanghai-international-circuit'],'jp-1962':[5.807,'suzuka-international-racing-course'],
  'us-2022':[5.412,'miami-international-autodrome'],'ca-1978':[4.361,'circuit-gilles-villeneuve'],'mc-1929':[3.337,'circuit-de-monaco'],
  'es-1991':[4.657,'circuit-de-barcelona-catalunya'],'at-1969':[4.318,'red-bull-ring'],'gb-1948':[5.891,'silverstone-circuit'],
  'be-1925':[7.004,'circuit-de-spa-francorchamps'],'hu-1986':[4.381,'hungaroring'],'nl-1948':[4.259,'circuit-zandvoort'],
  'it-1922':[5.793,'monza-circuit'],'es-2026':[5.414,'madring'],'az-2016':[6.003,'baku-city-circuit'],
  'my-1999':[5.543,'/historical-circuits/sepang-international-circuit'],'sg-2008':[4.940,'marina-bay-street-circuit'],
  'us-2012':[5.513,'circuit-of-the-americas'],'mx-1962':[4.304,'autodromo-hermanos-rodriguez'],'br-1940':[4.309,'interlagos-circuit'],
  'us-2023':[6.201,'las-vegas-strip-circuit'],'qa-2004':[5.419,'lusail-international-circuit'],'ae-2009':[5.281,'yas-marina-circuit'],
  'bh-2002':[5.412,'bahrain-international-circuit'],'sa-2021':[6.174,'jeddah-corniche-circuit'],'it-1953':[4.909,'/#circuits'],
};
export const profile = (e:Event) => {
  const [km,path]=profiles[e.id];
  return {km:km.toFixed(3).replace('.',','),guide:ATLAS+(path.startsWith('/')?path:`/circuits/${path}`),
    official:`https://www.formula1.com/en/racing/${EXTRA_2025.includes(e)?2025:2026}/${e.slug}`};
};
export const rawLayout = (event: Event) => layouts[event.id];
