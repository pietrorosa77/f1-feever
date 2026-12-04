import { CALENDAR } from './data/calendar';
import { GRID } from './data/grid';
import { TYRES, type RaceOptions } from './race';

export const POINTS = [25,18,15,12,10,8,6,4,2,1];
export const SAVE_KEY = 'f1-feever.campionato.v1';
export interface Season { version: 1; options: RaceOptions; rounds: string[][] }
export const newSeason = (options: RaceOptions): Season => ({version:1,options:{...options,setup:{...options.setup}},rounds:[]});
const codes = new Set(GRID.map(e=>e.driver.code));
const validOrder = (order: unknown): order is string[] => Array.isArray(order) && order.length===codes.size &&
  new Set(order).size===codes.size && order.every(code=>codes.has(code));
export function finishRound(season: Season, round: number, order: string[]): Season {
  if(round!==season.rounds.length || round>=CALENDAR.length || !validOrder(order)) throw new Error('Risultato non valido per la prossima tappa.');
  return {...season,rounds:[...season.rounds,order.slice()]};
}
export function decodeSeason(text: string): Season {
  const s=JSON.parse(text), o=s?.options;
  if(s?.version!==1 || !o || !codes.has(o.driver) || ![1,3,5].includes(o.laps) || ![0,1,2].includes(o.difficulty) ||
     !o.setup || !Object.hasOwn(TYRES,o.setup.tyre) || ![0,1,2].includes(o.setup.wing) || ![0,1,2].includes(o.setup.spring) ||
     !Array.isArray(s.rounds) || s.rounds.length>CALENDAR.length || !s.rounds.every(validOrder)) throw new Error('Salvataggio campionato non valido.');
  return s;
}
export function standings(s: Season) {
  const scores=GRID.map(({driver})=>{
    const finishes=s.rounds.map(r=>r.indexOf(driver.code));
    return {driver,points:finishes.reduce((sum,pos)=>sum+(POINTS[pos]??0),0),counts:GRID.map((_,i)=>finishes.filter(p=>p===i).length)};
  });
  return scores.sort((a,b)=>{
    if(a.points!==b.points) return b.points-a.points;
    for(let i=0;i<codes.size;i++) if(a.counts[i]!==b.counts[i]) return b.counts[i]-a.counts[i];
    return a.driver.code.localeCompare(b.driver.code);
  });
}
