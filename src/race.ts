import { GRID, type Driver, type Team } from './data/grid';
import { clamp, mix, nodeAt, pitLane, PIT_BOX, PIT_IN, PIT_OUT, wrap, type Track } from './track';

export const STEP = 1/60;
export const TYRES = {
  soft: { name:'Soft', color:'#ff6661', grip:1.07, wear:1.42 },
  medium: { name:'Medium', color:'#ffc74d', grip:1, wear:1 },
  hard: { name:'Hard', color:'#e4eeef', grip:.96, wear:.64 },
} as const;
export const DIFFICULTIES = ['Club','Sport','Pro'] as const;
export interface Setup { tyre: keyof typeof TYRES; wing: number; spring: number }
export const DEFAULT_SETUP: Setup = { tyre:'medium',wing:1,spring:1 };
export interface RaceOptions { driver: string; laps: number; difficulty: number; setup: Setup }
export interface Input { throttle: number; brake: number; steer: number }
export const COAST: Input = { throttle:0,brake:0,steer:0 };
export type Pit = 'entry' | 'service' | 'exit' | null;
export interface Car {
  driver: Driver; team: Team; setup: Setup; grid: number; human: boolean; pace: number;
  s: number; lane: number; yaw: number; prevS: number; prevLane: number; prevYaw: number;
  speed: number; wear: number; dirt: number; damage: number; slip: number; contact: number;
  pit: Pit; pitQueued: boolean; pitBase: number; service: number; stops: number;
  finish: number | null; lastLine: number; bestLap: number; lapTime: number;
}
export const lapNumber = (r: Race, car = r.player) => clamp(1+Math.floor(Math.max(0,car.s)/r.track.length),1,r.options.laps);
export const gear = (speed: number) => clamp(Math.floor((speed*3.6+10)/41)+1,1,8);
export function performance(team: Team, setup: Setup) {
  const [v,a,g,d]=team.ratings;
  return { max:84+v*1.4-(setup.wing-1)*3.3, accel:13.9+a*.52, grip:(.94+.014*g+.052*(setup.wing-1)+.022*(setup.spring-1))*TYRES[setup.tyre].grip,
    rough:1-.14*(setup.spring-1), toughness:.82+d*.055 };
}
export const clock = (s: number) => {
  const ms=Math.floor(Math.max(0,s)*1000);
  return `${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;
};
const move = (a:number,b:number,amount:number) => a+clamp(b-a,-amount,amount);
export class Race {
  readonly cars: Car[];
  readonly player: Car;
  readonly stats: ReturnType<typeof performance>[];
  phase: 'lights'|'race'|'flag' = 'lights';
  countdown = 3.6;
  time = 0;
  constructor(readonly track: Track, readonly options: RaceOptions) {
    const human=GRID.find(e=>e.driver.code===options.driver);
    if(!human || !Number.isInteger(options.laps) || options.laps<1 || options.laps>10 || ![0,1,2].includes(options.difficulty)) throw new Error('Configurazione di gara non valida.');
    const rivals=GRID.filter(e=>e!==human), seed=(track.event.code.charCodeAt(0)+track.event.code.charCodeAt(1))%21;
    const grid=rivals.slice(seed).concat(rivals.slice(0,seed));
    grid.splice(7,0,human);
    this.cars=grid.map(({driver,team},i)=>{
      const s=-5-Math.floor(i/2)*8.6-(i%2)*3.3, lane=(i%2?1:-1)*track.width*.44, isHuman=driver===human.driver;
      const setup=isHuman?{...options.setup}:{tyre:(['medium','soft','hard'] as const)[i%3],wing:i%3,spring:(i*5)%3};
      return { driver,team,setup,grid:i,human:isHuman,pace:.79+((i*37+driver.number*13)%31)/230+options.difficulty*.065,
        s,lane,yaw:0,prevS:s,prevLane:lane,prevYaw:0,speed:0,wear:0,dirt:0,damage:0,slip:0,contact:0,
        pit:null,pitQueued:false,pitBase:0,service:0,stops:0,finish:null,lastLine:0,bestLap:Infinity,lapTime:0 };
    });
    this.player=this.cars[7]; this.stats=this.cars.map(c=>performance(c.team,c.setup));
  }
  order() {
    return this.cars.slice().sort((a,b)=>a.finish!==null && b.finish!==null ? a.finish-b.finish || a.grid-b.grid :
      a.finish!==null?-1:b.finish!==null?1:b.s-a.s || a.grid-b.grid);
  }
  togglePit() {
    if(this.phase!=='flag' && !this.player.pit) this.player.pitQueued=!this.player.pitQueued;
  }
  step(input: Input, dt=STEP) {
    if(this.phase==='flag') return;
    if(this.phase==='lights') {
      this.countdown=Math.max(0,this.countdown-dt);
      if(this.countdown===0) this.phase='race';
      return;
    }
    this.time+=dt;
    const {track:t}=this;
    for(const c of this.cars) {
      c.prevLane=c.lane; c.prevS=c.s; c.prevYaw=c.yaw;
    }
    for(const c of this.cars) {
      c.contact=Math.max(0,c.contact-dt);
      if(c.finish!==null) continue;
      const pos=wrap(c.s,t.length);
      if(!c.human && !c.pit && c.wear>.43 && c.s<(this.options.laps-.45)*t.length) c.pitQueued=true;
      if(!c.pit && c.pitQueued && c.s>0 && pos>=t.length+PIT_IN && pos<t.length+PIT_IN+36) {
        c.pit='entry'; c.pitQueued=false; c.pitBase=c.s-pos+t.length;
      }
      if(c.pit) this.pitStep(c,dt);
      else this.drive(c,input,dt);
      if(Math.floor(c.s/t.length)>Math.floor(c.prevS/t.length)) {
        const line=Math.floor(c.s/t.length)*t.length;
        const when=this.time-dt+dt*clamp((line-c.prevS)/(c.s-c.prevS),0,1);
        if(line>0) { c.lapTime=when-c.lastLine; c.bestLap=Math.min(c.bestLap,c.lapTime); }
        c.lastLine=when;
        if(line>=this.options.laps*t.length-.01) { c.finish=when; c.s=line; }
      }
    }
    for(let i=0;i<this.cars.length;i++) for(let j=i+1;j<this.cars.length;j++) {
      const a=this.cars[i],b=this.cars[j];
      if(a.pit || b.pit || a.finish!==null || b.finish!==null) continue;
      const delta=wrap(a.s-b.s+t.length/2,t.length)-t.length/2, gap=Math.abs(a.lane-b.lane);
      if(Math.abs(delta)>5.9 || gap>=2.8) continue;
      const push=(2.8-gap)*.49, side=Math.sign(a.lane-b.lane)||(i%2?1:-1);
      a.lane+=push*side; b.lane-=push*side;
      if(a.contact || b.contact) continue;
      const behind=delta<0?a:b, ahead=delta<0?b:a, hit=Math.max(0,behind.speed-ahead.speed);
      behind.speed=Math.max(0,behind.speed*(hit>4?.86:.97)-hit*.12);
      behind.damage=clamp(behind.damage+(.013+hit*.0023)/this.stats[behind.grid].toughness,0,1);
      ahead.damage=clamp(ahead.damage+.006+hit*.0008,0,1); a.contact=b.contact=.85;
    }
    if(this.player.finish!==null) this.phase='flag';
  }
  private drive(c: Car, input: Input, dt: number) {
    const t=this.track, stat=this.stats[c.grid], n=nodeAt(t,c.s);
    let ahead: Car | undefined, gap=Infinity, draft=0;
    for(const b of this.cars) {
      if(b===c || b.finish!==null || b.pit) continue;
      let ds=b.prevS-c.prevS;
      if(ds<0 || ds>=t.length) ds=wrap(ds,t.length);
      if(ds>.2 && ds<42 && Math.abs(c.prevLane-b.prevLane)<3.2) {
        if(ds<gap) { gap=ds; ahead=b; }
        if(b.speed>27) draft=Math.max(draft,1-ds/48);
      }
    }
    c.slip=mix(c.slip,draft,Math.min(1,dt*4));
    const edge=Math.abs(c.lane)>t.width-.7, off=Math.abs(c.lane)>t.width+1;
    c.dirt=clamp(c.dirt+dt*(off?.3:-.096),0,1);
    const grip=stat.grip*(1-.28*c.wear*c.wear)*(1-.18*c.dirt)*(off?.66:edge?.93:1);
    const cap=stat.max*(1-.22*c.damage)*(1+.065*c.slip);
    let gas=clamp(input.throttle,0,1), brake=clamp(input.brake,0,1);
    if(c.human) {
      const steer=clamp(input.steer,-1,1), safe=n.limit*Math.sqrt(grip);
      const assist=[.89,.77,.62][this.options.difficulty]*clamp(safe/Math.max(1,c.speed),.27,1);
      const yawRate=clamp(25*grip/Math.max(13,c.speed),.29,1.58)*Math.min(1,c.speed/5);
      c.yaw=clamp(c.yaw+dt*(steer*yawRate-n.bend*c.speed*(1-assist)-c.yaw*(1.55-.28*Math.abs(steer))),-1.08,1.08);
      c.lane+=dt*(Math.sin(c.yaw)*c.speed-c.lane*(1-Math.abs(steer))*(off?.025:.20)*Math.min(1,c.speed/12));
      const wall=t.width+5.5;
      if(Math.abs(c.lane)>wall) {
        const side=Math.sign(c.lane);
        if(!c.contact && c.yaw*side>.055) { c.damage=clamp(c.damage+.026+c.speed*.0006,0,1); c.speed*=.48; c.contact=.7; }
        c.lane=side*wall; c.yaw=-side*.065;
      }
    } else {
      const aheadBend=nodeAt(t,c.s+clamp(c.speed*.58,8,35)).bend;
      let lane=Math.sin(c.grid*2.7+c.s*.0022)*t.width*.22+clamp(aheadBend*34,-1,1)*t.width*.42;
      let target=Math.min(cap,n.plan*Math.sqrt(grip))*c.pace;
      if(ahead && gap<27) {
        const side=ahead.prevLane>.8?-1:ahead.prevLane<-.8?1:(c.grid%2?1:-1);
        lane=clamp(ahead.prevLane+side*3.6,-t.width+1.5,t.width-1.5);
        if(gap<8 && Math.abs(c.lane-ahead.prevLane)<2.5) target=Math.min(target,Math.max(8,ahead.speed-.8));
      }
      const vSide=clamp((lane-c.lane)*1.8,-5.7,5.7)*Math.min(1,c.speed/8);
      c.lane+=vSide*dt; c.yaw=mix(c.yaw,Math.atan2(vSide,Math.max(8,c.speed)),dt*6);
      gas=clamp((target-c.speed)*.72+.28,0,1); brake=clamp((c.speed-target-.55)*.32,0,1);
    }
    const accel=stat.accel*(1-.23*c.damage)*(off?.5:1)*(1+.14*c.slip)*Math.max(.09,1-(c.speed/cap)**1.65);
    const overspeed=Math.max(0,c.speed/(n.limit*Math.sqrt(grip))-1);
    const scrub=Math.min(48,22*overspeed**1.3);
    const drag=.65+c.speed*c.speed*.00020+scrub+(off?(5+Math.max(0,c.speed-10)*2.2)/stat.rough:edge?2.3/stat.rough:0);
    c.speed=clamp(c.speed+dt*(gas*accel-brake*27*grip-drag),0,cap);
    const ds=c.speed*Math.max(.45,Math.cos(c.yaw))*dt;
    c.s+=ds; c.wear=clamp(c.wear+ds*.000042*TYRES[c.setup.tyre].wear*(1+Math.min(1.6,Math.abs(n.bend)*c.speed*.38)+(off?.55:0)),0,1);
  }
  private pitStep(c: Car, dt: number) {
    const t=this.track, p=c.s-c.pitBase;
    c.slip=0; c.yaw=move(c.yaw,0,dt);
    if(c.pit==='service') {
      c.speed=0; c.service=Math.max(0,c.service-dt);
      if(!c.service) { c.damage=0; c.wear=0; c.dirt=0; c.stops++; c.pit='exit'; }
      return;
    }
    c.speed=move(c.speed,c.pit==='entry'?16:20,dt*(c.speed>18?32:12));
    c.s+=c.speed*dt; c.lane=move(c.lane,pitLane(t,c.s),dt*16);
    if(c.pit==='entry' && c.s>=c.pitBase+PIT_BOX) {
      c.s=c.pitBase+PIT_BOX; c.speed=0; c.service=2.2+2*c.damage; c.pit='service';
    } else if(c.pit==='exit' && p>=PIT_OUT) { c.pit=null; c.lane=0; }
  }
}
