import { carSprite, context } from './art';
import { Race, type Car } from './race';
import { Scenery, inView } from './scenery';
import { clamp, mix, sample, wrap } from './track';

export class Renderer {
  private readonly c:CanvasRenderingContext2D;
  private readonly scenery:Scenery;
  private readonly sprites:HTMLCanvasElement[];
  private w=1;private h=1;private dpr=1;
  private camX=NaN;private camY=NaN;
  constructor(private canvas:HTMLCanvasElement,private race:Race) {
    this.c=context(canvas,true);this.scenery=new Scenery(race.track);
    this.sprites=race.cars.map(car=>carSprite(car.team,car.driver));this.resize();
  }
  resize() {
    const {width,height}=this.canvas.getBoundingClientRect();
    this.w=Math.max(1,width);this.h=Math.max(1,height);this.dpr=Math.min(devicePixelRatio||1,1.5);
    this.canvas.width=Math.round(this.w*this.dpr);this.canvas.height=Math.round(this.h*this.dpr);
  }
  draw(alpha:number,elapsed:number) {
    const r=this.race,t=r.track,p=r.player,c=this.c;
    const s=mix(p.prevS,p.s,alpha),loc=sample(t,s,mix(p.prevLane,p.lane,alpha)),look=sample(t,s+12+p.speed*.18);
    const scale=clamp(Math.min(this.h/83,this.w/116),3,10)/(1+.1*p.speed/85);
    const dx=mix(loc.x,look.x,.65),dy=mix(loc.y,look.y,.65);
    const follow=1-Math.exp(-11*elapsed);
    this.camX=Number.isFinite(this.camX)?mix(this.camX,dx,follow):dx;this.camY=Number.isFinite(this.camY)?mix(this.camY,dy,follow):dy;
    const w=this.w/scale,h=this.h/scale,x=this.camX-w/2,y=this.camY-h/2, sc=this.dpr*scale;
    c.setTransform(sc,0,0,sc,-x*sc,-y*sc);this.scenery.draw(c,x,y,w,h);
    const paint=(car:Car)=>{
      if(car!==p && car.finish!==null) return;
      const s0=mix(car.prevS,car.s,alpha),lane=mix(car.prevLane,car.lane,alpha),o=sample(t,s0,lane);
      if(!inView(o,x,y,w,h))return;
      const yaw=Math.atan2(o.ty,o.tx)+mix(car.prevYaw,car.yaw,alpha);
      c.save();c.translate(o.x,o.y);c.rotate(yaw);
      if(car===p){c.strokeStyle='#e2fe91';c.lineWidth=.2;c.beginPath();for(const sign of [-1,1]){c.moveTo(-2.2,sign*1.7);c.lineTo(-3.65,sign*1.7);c.lineTo(-3.65,sign*.77);}c.stroke();}
      if(car.speed>12 && Math.abs(lane)>t.width) {
        for(let i=0;i<4;i++){const f=(r.time*4+i*.26)%1;c.fillStyle=`rgba(206,193,154,${.33*(1-f)})`;c.beginPath();c.arc(-3.3-5*f,(i%2?1:-1)*(1+f),.35+f,0,Math.PI*2);c.fill();}
      }
      c.fillStyle='#14202868';c.beginPath();c.ellipse(.26,.65,3.35,1.39,0,0,Math.PI*2);c.fill();
      c.drawImage(this.sprites[car.grid],-3.85,-1.7,7.7,3.4);
      c.restore();
      if(car===p) {
        const k=1/scale;c.fillStyle='#e7ff83';c.strokeStyle='#24342b';c.lineWidth=k;
        c.beginPath();c.moveTo(o.x,o.y-2.5);c.lineTo(o.x-4.5*k,o.y-2.5-6*k);c.lineTo(o.x+4.5*k,o.y-2.5-6*k);c.closePath();c.fill();c.stroke();
      } else if(Math.abs(s0-s)<35 && (r.phase==='lights' || Math.abs(s0-s)>7)) {
        const k=1/scale,yy=o.y-3.1;c.fillStyle='#16242ddc';c.fillRect(o.x-12*k,yy-5*k,24*k,10*k);c.fillStyle='#f0eee3';c.textAlign='center';c.font=`bold ${8*k}px system-ui`;c.fillText(car.driver.code,o.x,yy+3*k);
      }
    };
    const bridge=t.bridge;
    if(bridge) {
      const below=(car:Car)=>Math.abs(wrap(car.s-bridge.under+t.length/2,t.length)-t.length/2)<20;
      r.cars.forEach(car=>{if(!car.human && below(car))paint(car);});if(below(p))paint(p);
      this.scenery.drawBridge(c);r.cars.forEach(car=>{if(!car.human && !below(car))paint(car);});if(!below(p))paint(p);
    } else {r.cars.forEach(car=>{if(!car.human)paint(car);});paint(p);}
    c.setTransform(1,0,0,1,0,0);
  }
}
