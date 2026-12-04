import { rawLayout, type Event } from './data/calendar';

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const wrap = (n: number, length: number) => n - Math.floor(n / length) * length;
export const mix = (a: number, b: number, f: number) => a + (b - a) * f;
export interface Point { x: number; y: number }
export interface Sample extends Point { tx: number; ty: number }
export interface Node extends Sample { bend: number; limit: number; plan: number }
export interface Track {
  event: Event; nodes: Node[]; length: number; step: number; width: number;
  bounds: { x: number; y: number; w: number; h: number }; outline: string;
  bridge?: { over: number; under: number };
}
function uniform(points: Point[], spacing: number) {
  const dist = [0];
  points.forEach((p,i) => { const q = points[(i+1)%points.length]; dist.push(dist[i] + Math.hypot(q.x-p.x,q.y-p.y)); });
  const length = dist[points.length], count = Math.ceil(length/spacing), step = length/count;
  let j = 0;
  const samples = Array.from({length: count}, (_, i) => {
    const s = i*step;
    while (dist[j+1] <= s) j++;
    const a=points[j], b=points[(j+1)%points.length], f=(s-dist[j])/(dist[j+1]-dist[j]);
    return { x: mix(a.x,b.x,f), y: mix(a.y,b.y,f) };
  });
  return { samples, length, step };
}
const cache = new Map<Event['id'], Track>();
export function trackFor(event: Event): Track {
  const cached = cache.get(event.id);
  if (cached) return cached;
  const raw = rawLayout(event), points: Point[] = [];
  for (let i=0; i<raw.length; i+=2) points.push({x:raw[i]*event.scale,y:raw[i+1]*event.scale});
  // The Marina Bay survey follows the streets in the opposite direction to the GP.
  if (event.id === 'sg-2008') points.splice(1,points.length-1,...points.slice(1).reverse());
  const dense = uniform(points, 3.2).samples;
  const smoothed = dense.map((p,i) => {
    const prev = dense[wrap(i-1,dense.length)], next = dense[(i+1)%dense.length];
    return { x: (prev.x+2*p.x+next.x)/4, y: (prev.y+2*p.y+next.y)/4 };
  });
  const {samples, length, step} = uniform(smoothed, 3.7), n = samples.length;
  const nodes: Node[] = samples.map((p,i) => {
    const prev = samples[wrap(i-1,n)], next = samples[(i+1)%n], dx=next.x-prev.x, dy=next.y-prev.y;
    const norm = Math.hypot(dx,dy);
    return { ...p, tx: dx/norm, ty: dy/norm, bend:0, limit:0, plan:0 };
  });
  nodes.forEach((v,i) => {
    const a=nodes[wrap(i-2,n)], b=nodes[(i+2)%n];
    v.bend=Math.atan2(a.tx*b.ty-a.ty*b.tx,a.tx*b.tx+a.ty*b.ty)/(4*step);
    v.limit=clamp(Math.sqrt(21/Math.max(.0005,Math.abs(v.bend))),13,94); v.plan=v.limit;
  });
  for (let i=2*n-1;i>=0;i--) {
    const v=nodes[i%n], next=nodes[(i+1)%n]; v.plan=Math.min(v.plan,Math.sqrt(next.plan*next.plan+2*16*step));
  }
  const xs=nodes.map(p=>p.x), ys=nodes.map(p=>p.y);
  const x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x, h=Math.max(...ys)-y;
  const outline=nodes.filter((_,i)=>i%3===0).map((p,i)=>`${i?'L':'M'}${(p.x-x).toFixed(1)} ${(p.y-y).toFixed(1)}`).join('')+'Z';
  const t: Track = {event,nodes,length,step,width:event.width,bounds:{x,y,w,h},outline};
  if (event.id==='jp-1962') {
    // At Suzuka the return stretch crosses ABOVE the first half of the lap.
    let best=Infinity;
    for(let i=0;i<n/2;i++) for(let j=Math.ceil(n/2);j<n;j++) {
      if(Math.min(j-i,n-j+i)*step<100) continue;
      const a=nodes[i], b=nodes[j], ds=(a.x-b.x)**2+(a.y-b.y)**2;
      if(ds<best) { best=ds; t.bridge={over:j*step,under:i*step}; }
    }
  }
  cache.set(event.id,t); return t;
}
export const nodeAt = (t: Track,s: number) => t.nodes[Math.floor(wrap(s,t.length)/t.step)%t.nodes.length];
export function sample(t: Track, s: number, lane = 0): Sample {
  const k=wrap(s,t.length)/t.step, i=Math.floor(k), a=t.nodes[i%t.nodes.length], b=t.nodes[(i+1)%t.nodes.length], f=k-i;
  const tx=mix(a.tx,b.tx,f), ty=mix(a.ty,b.ty,f);
  return { x:mix(a.x,b.x,f)-ty*lane, y:mix(a.y,b.y,f)+tx*lane, tx,ty };
}
export const PIT_IN = -105, PIT_BOX = -22, PIT_OUT = 69;
export function pitLane(t: Track, s: number) {
  const p=wrap(s+t.length/2,t.length)-t.length/2;
  const f=clamp(Math.min((p-PIT_IN)/32,(PIT_OUT-p)/32),0,1);
  return (t.width+5.4)*f*f*(3-2*f);
}
export function nextBend(t: Track,s: number,speed: number) {
  let best=0, distance=0;
  for(let d=9;d<=Math.max(48,speed*2.35);d+=7) {
    const b=nodeAt(t,s+d).bend;
    if(Math.abs(b)>Math.abs(best)) {best=b; distance=d;}
  }
  return {bend:best,distance};
}
