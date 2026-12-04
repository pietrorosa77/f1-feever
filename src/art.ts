import { type Driver, type Team } from './data/grid';

type Ctx = CanvasRenderingContext2D;
const sprites = new Map<string,HTMLCanvasElement>();
export function context(canvas: HTMLCanvasElement, opaque=false) {
  const c=canvas.getContext('2d',{alpha:!opaque});
  if(!c) throw new Error('Il browser non supporta la grafica Canvas 2D.');
  return c;
}
function polygon(c: Ctx, fill: string | CanvasGradient, points: number[]) {
  c.beginPath(); c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2) c.lineTo(points[i],points[i+1]);
  c.closePath(); c.fillStyle=fill; c.fill();
}
export function carSprite(team: Team, driver: Driver, large=false) {
  const key=driver.code+(large?'HQ':''); const old=sprites.get(key); if(old) return old;
  const cv=document.createElement('canvas'), k=large?6:1.75;
  cv.width=136*k; cv.height=60*k;
  const c=context(cv); c.scale(k,k); c.translate(69,30);
  const rect=(color:string,x:number,y:number,w:number,h:number,r=0)=>{
    c.fillStyle=color; c.beginPath(); c.roundRect(x,y,w,h,r); c.fill();
  };
  const metal=c.createLinearGradient(0,-16,0,16);
  [[0,team.dark],[.15,team.paint],[.34,'#f3f5e1'],[.40,team.paint],[.72,team.paint],[1,team.dark]].forEach(([f,v])=>metal.addColorStop(Number(f),String(v)));
  const tyre=c.createLinearGradient(-7,0,8,0); tyre.addColorStop(0,'#13181d'); tyre.addColorStop(.33,'#354048'); tyre.addColorStop(.67,'#242b32'); tyre.addColorStop(1,'#0d1419');
  polygon(c,'#222a30',[-52,-6,-25,-14,22,-9,45,-4,51,0,45,4,22,9,-25,14,-52,6]);
  for(const sign of [-1,1]) {
    c.save(); c.scale(1,sign);
    for(const axle of [-36,33]) {
      polygon(c,'#151e23',[axle-13,5,axle-1,18,axle+4,18,axle-8,5]);
      polygon(c,'#60686a',[axle+11,4,axle+3,18,axle,18,axle+8,4]);
      c.save(); c.translate(axle,0); c.fillStyle=tyre; c.beginPath(); c.roundRect(-9,15,18,9.3,2.1); c.fill(); c.restore();
      rect('#778081',axle-6.5,15.6,13,1); rect('#be9c54',axle-6.5,22.9,13,.65);
    }
    // Broad sidepod intake, undercut and exposed carbon floor.
    c.save(); c.scale(1,team.pod);
    polygon(c,'#192328',[-36,7,-24,14,2,16,16,10,16,6]);
    polygon(c,team.paint,[-33,7,-18,13.4,4,14.4,14,10,12,5]);
    polygon(c,team.accent,[-30,8,-14,12.4,0,13.1,-13,10.4]);
    polygon(c,'#203038',[9,7.4,14,8.5,11,11.9,5,13.5]);
    c.restore(); c.restore();
  }
  rect(team.dark,-58,-19,10.5,38,1.3); rect(team.paint,-57,-18,3.8,36,.7); rect(team.accent,-53,-18,1.2,36);
  rect(team.dark,-58,-20,13,2.7,.8); rect(team.dark,-58,17.3,13,2.7,.8);
  const front=51+5*team.nose;
  polygon(c,team.dark,[front-10,-22,front+4,-23,front+2,-12,front-1,0,front+2,12,front+4,23,front-10,22,front-6,9,front-8,0,front-6,-9]);
  for(const sign of [-1,1]) {
    c.save(); c.scale(1,sign);
    polygon(c,team.paint,[front-6,4,front-2,4,front+2,21,front-3,21]);
    polygon(c,team.accent,[front-9,9,front-7,8,front-5,20,front-8,20]); rect(team.dark,front-10,21,15,2.5,.8);
    c.restore();
  }
  polygon(c,metal,[-49,0,-36,-3.3,-19,-6.8,-7,-8.5,9,-7.2,22,-4.5,front,-2.1,front+1,0,front,2.1,22,4.5,9,7.2,-7,8.5,-19,6.8,-36,3.3]);
  polygon(c,team.accent,[-44,0,-17,-3.3,-8,-2,-18,-.3,-37,1.4]);
  polygon(c,team.dark,[16,-2.7,front-2,-1.2,front,0,20,.8]);
  c.fillStyle='#192329'; c.beginPath(); c.ellipse(4,0,10,5.6,0,0,Math.PI*2); c.fill();
  c.fillStyle=driver.helmet; c.beginPath(); c.ellipse(1.7,-.1,4.3,4,0,0,Math.PI*2); c.fill();
  rect('#23323a',2.8,-3.5,2.1,6.8,1.2); rect('#e6f4f4',3.3,-2.3,.7,3.5);
  c.strokeStyle='#798488'; c.lineWidth=1.3; c.beginPath(); c.moveTo(-2,-6.1); c.quadraticCurveTo(16,-8,14,0); c.quadraticCurveTo(16,8,-2,6.1); c.stroke();
  rect('#3c464a',7.4,-.8,9,1.6); rect('#aaa57e',-50,-1.6,5,3.2,1.2);
  c.save(); c.translate(-14,0); c.rotate(Math.PI*.5); c.font='900 7px system-ui'; c.fillStyle=team.dark; c.textAlign='center'; c.textBaseline='middle'; c.fillText(String(driver.number),0,0); c.restore();
  sprites.set(key,cv); return cv;
}
export function helmet(team: Team,d: Driver) {
  const id=`h${d.number}`, detail=d.number%3;
  return `<svg viewBox="0 0 154 112" class="helmet" aria-hidden="true">
    <defs><linearGradient id="${id}p" x2=".8" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#fff5da"/><stop offset=".28" stop-color="${d.helmet}"/><stop offset="1" stop-color="${team.dark}"/></linearGradient>
    <linearGradient id="${id}v" x2="1" y2=".6"><stop stop-color="#87cfd1"/><stop offset=".34" stop-color="#274959"/><stop offset=".7" stop-color="#101c29"/><stop offset="1" stop-color="${team.accent}"/></linearGradient>
    <clipPath id="${id}c"><path d="M25 81Q20 48 39 29Q54 11 84 15Q112 16 124 39L125 58L138 80L126 95L57 98L31 92Z"/></clipPath></defs>
    <ellipse cx="80" cy="99" rx="53" ry="5" fill="#081015" opacity=".3"/>
    <g clip-path="url(#${id}c)"><path fill="url(#${id}p)" d="M18 10H143V100H18Z"/>
    <path d="${['M16 65L68 38L100 16L84 13L46 36L12 48Z','M16 46L60 42L88 11L72 10L45 31L16 32Z','M20 61L51 48L78 15L63 15L44 36L15 43Z'][detail]}" fill="${team.paint}"/>
    <path d="M19 72L55 52L69 49L50 64L24 79ZM56 93L86 79L133 70L138 77L91 87L78 98Z" fill="${team.accent}"/>
    <path d="M22 84L58 88L72 99H18Z" fill="${team.dark}"/><path d="M69 51Q92 37 125 40L129 55Q111 70 82 71L72 65Z" fill="#182329"/>
    <path d="M74 52Q99 41 125 43L126 54Q107 65 84 66L77 62Z" fill="url(#${id}v)"/><path d="M86 50Q105 44 120 45" stroke="#dcf3ec" opacity=".75" stroke-width="2" fill="none"/>
    <path d="M109 79L128 75M112 83L129 79" stroke="#29373e" stroke-width="2.5"/><path d="M34 93L125 92" stroke="#222e32" stroke-width="5"/></g>
    <circle cx="73" cy="56" r="4" fill="#45545a"/><circle cx="73" cy="56" r="1.5" fill="#e0e5dd"/>
    <text x="50" y="78" text-anchor="middle" fill="#172329" font-family="system-ui,sans-serif" font-weight="900" font-style="italic" font-size="16">${d.number}</text></svg>`;
}
