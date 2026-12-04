import { describe,expect,it } from 'vitest';
import { CALENDAR,CIRCUITS,EXTRA_2025 } from '../src/data/calendar';
import { GRID } from '../src/data/grid';
import { COAST,DEFAULT_SETUP,Race,STEP,lapNumber,type RaceOptions } from '../src/race';
import { decodeSeason,finishRound,newSeason,standings } from '../src/season';
import { PIT_IN,nodeAt,sample,trackFor } from '../src/track';

const opts:RaceOptions={driver:'LEC',laps:1,difficulty:0,setup:DEFAULT_SETUP};
const make=(idx=12,options=opts)=>new Race(trackFor(CIRCUITS[idx]),options);
describe('surveyed courses',()=>{
  it('keeps archive venues out of the championship, wraps the finish line and preserves the Suzuka flyover',()=>{
    expect(new Set(CIRCUITS.map(e=>e.id)).size).toBe(26);
    expect(CALENDAR).toHaveLength(23);expect(EXTRA_2025.map(e=>e.venue)).toEqual(['Sakhir','Jeddah Corniche','Imola']);
    for(const e of CIRCUITS) {
      const t=trackFor(e),a=sample(t,-.5),b=sample(t,t.length-.5),c=sample(t,.5);
      expect(t.length).toBeGreaterThan(2400);expect(a.x).toBeCloseTo(b.x,8);
      expect(Math.hypot(a.x-c.x,a.y-c.y)).toBeCloseTo(1,1);
      expect(t.nodes.every(n=>Number.isFinite(n.bend) && n.plan<=n.limit)).toBe(true);
    }
    const s=trackFor(CALENDAR[2]),{under,over}=s.bridge!,a=sample(s,under),b=sample(s,over);
    expect(over-under).toBeGreaterThan(500);expect(Math.hypot(a.x-b.x,a.y-b.y)).toBeLessThan(5);
  });
});
describe('race weekend',()=>{
  it('holds a full standing grid at the lights, then lets all 21 rivals complete the race independently',()=>{
    const r=make(),start=r.player.s;
    for(let i=0;i<180;i++)r.step({throttle:1,brake:0,steer:0});
    expect(r.phase).toBe('lights');expect(r.player.s).toBe(start);
    for(let i=0;i<60*230 && r.cars.some(c=>!c.human && c.finish===null);i++)r.step(COAST);
    expect(r.player.finish).toBeNull();expect(r.player.s).toBe(start);
    expect(r.cars.filter(c=>c.finish!==null)).toHaveLength(21);
    expect(r.order().at(-1)).toBe(r.player);
  });
  it('rewards driving a full lap on the racing line rather than holding the accelerator through the runoff',()=>{
    const r=make(5,{...opts,difficulty:1}),p=r.player,t=r.track;let firstLine=false;
    for(let i=0;i<60*240 && r.phase!=='flag';i++) {
      const n=nodeAt(t,p.s);
      const steer=Math.max(-1,Math.min(1,n.bend*p.speed*.22-p.lane*.14-p.yaw*1.6));
      r.step({throttle:p.speed<n.plan*1.05?1:0,brake:p.speed>n.plan*1.1?1:0,steer});
      if(!firstLine && p.s>=0){firstLine=true;expect(p.finish).toBeNull();expect(lapNumber(r)).toBe(1);}
    }
    expect(firstLine).toBe(true);expect(r.phase).toBe('flag');expect(p.s).toBeCloseTo(t.length);
    expect(p.bestLap).toBeGreaterThan(20);expect(p.finish).toBeLessThan(175);
    const wide=make(5,r.options);
    while(wide.phase!=='flag' && wide.time<p.finish!+12)wide.step({throttle:1,brake:0,steer:0});
    expect(wide.player.finish??wide.time).toBeGreaterThan(p.finish!+8);
  });
  it('steers relative to the car and loses speed when braking; grass dirties the tyres',()=>{
    const r=make();r.phase='race';const p=r.player;
    p.s=7;p.speed=32;p.lane=0;
    for(let i=0;i<45;i++)r.step({throttle:1,steer:1,brake:0});
    expect(p.lane).toBeGreaterThan(2);const fast=p.speed;
    p.lane=r.track.width+2;
    for(let i=0;i<25;i++)r.step({throttle:0,brake:1,steer:0});
    expect(p.speed).toBeLessThan(fast-4);expect(p.dirt).toBeGreaterThan(0);
  });
  it('honours a booked pit stop and only restores the car after a timed service',()=>{
    const r=make(12,{...opts,laps:3}),p=r.player;r.phase='race';
    p.s=r.track.length+PIT_IN-3;p.speed=34;p.damage=.45;p.wear=.52;
    r.togglePit();r.togglePit();expect(p.pitQueued).toBe(false);r.togglePit();
    let service=0,stopped=false;
    for(let i=0;i<60*25;i++) {
      r.step({throttle:1,brake:0,steer:0});
      if(p.pit==='service') {service+=STEP;stopped=true;expect(p.speed).toBe(0);expect(p.damage).toBe(.45);}
      if(p.stops && !p.pit)break;
    }
    expect(stopped).toBe(true);expect(service).toBeGreaterThan(3);expect(p.stops).toBe(1);expect(p.pit).toBeNull();
    expect(p.wear).toBe(0);expect(p.damage).toBe(0);expect(lapNumber(r)).toBe(2);
  });
  it('changes tyre wear with compound and straight-line speed with wing setting',()=>{
    const run=(tyre:'soft'|'hard',wing:number)=>{
      const r=make(12,{...opts,setup:{tyre,wing,spring:1}});r.phase='race';r.player.s=0;r.player.lane=0;
      for(let i=0;i<225;i++)r.step({throttle:1,brake:0,steer:0});
      return r.player;
    };
    expect(run('soft',1).wear).toBeGreaterThan(run('hard',1).wear*1.7);
    expect(run('hard',0).speed).toBeGreaterThan(run('hard',2).speed);
  });
});
describe('championship save',()=>{
  it('resumes at the next event with the same points and prevents duplicate rounds or invalid finishing orders',()=>{
    const grid=GRID.map(v=>v.driver.code),s=finishRound(newSeason(opts),0,grid),loaded=decodeSeason(JSON.stringify(s));
    const next=finishRound(loaded,1,[grid[1],grid[0],...grid.slice(2)]);
    expect(standings(next).slice(0,2).map(p=>p.points)).toEqual([43,43]);
    expect(loaded.rounds).toHaveLength(1);
    expect(()=>finishRound(loaded,0,grid)).toThrow();expect(()=>finishRound(loaded,1,grid.map(()=>grid[0]))).toThrow();
    expect(()=>decodeSeason(JSON.stringify({...s,options:{...opts,driver:'???'}}))).toThrow();
  });
});
