import { context } from './art';
import { sample, pitLane, PIT_IN, PIT_OUT, type Track, type Point } from './track';
import type { Landscape } from './data/calendar';

type Ctx = CanvasRenderingContext2D;
const TILE=96, PIX=4, PAD=.5;
const COLORS: Record<Landscape,readonly [string,string,string,string,string,string]> = {
  park:['#678957','#799660','#486c47','#304f3f','#8ca365','#327b70'],
  coast:['#9a9677','#a8a482','#787d65','#536a5e','#91a57c','#388a88'],
  city:['#697a7a','#728381','#5c6e70','#3b5256','#719189','#517d80'],
  desert:['#b79a71','#c2a77e','#aa8965','#826c52','#b2ac76','#537f82'],
  night:['#263e4b','#2d4753','#243641','#1d3239','#436366','#315669'],
};
const noise=(x:number,y:number,n:number)=>{
  let h=Math.imul(x^n,374761393)+Math.imul(y,668265263); h=Math.imul(h^(h>>>13),1274126177); return ((h^(h>>>16))>>>0)/4294967296;
};
interface Chunk { a:number; b:number; x:number; y:number; X:number; Y:number; path:Path2D; edges:[Path2D,Path2D] }
function line(t: Track, a: number, b: number, d: number | ((s:number)=>number)=0, step=3.5) {
  const path=new Path2D(); const steps=Math.max(1,Math.ceil((b-a)/step));
  for(let i=0;i<=steps;i++) {
    const s=a+(b-a)*i/steps, p=sample(t,s,typeof d==='number'?d:d(s));
    if(!i) path.moveTo(p.x,p.y); else path.lineTo(p.x,p.y);
  }
  return path;
}
function stroke(c:Ctx,p:Path2D,col:string,w:number) {c.strokeStyle=col;c.lineWidth=w;c.stroke(p);}
function placed(c:Ctx,t:Track,s:number,d:number,draw:()=>void) {
  const p=sample(t,s,d); c.save();c.transform(p.tx,p.ty,-p.ty,p.tx,p.x,p.y);draw();c.restore();
}
function tree(c:Ctx,x:number,y:number,r:number,pal:readonly string[],seed:number) {
  c.save();c.translate(x,y);c.rotate(seed*1.8);
  const blob=(dx:number,dy:number,radius:number,fill:string,phase:number)=>{
    c.beginPath();
    for(let i=0;i<11;i++){const a=i*.5712+phase,rr=radius*(.86+.15*Math.sin(i*4.8+seed*9));const px=dx+Math.cos(a)*rr,py=dy+Math.sin(a)*rr;if(i)c.lineTo(px,py);else c.moveTo(px,py);}
    c.closePath();c.fillStyle=fill;c.fill();
  };
  blob(r*.49,r*.39,r*1.08,'#182f3647',.1);
  blob(0,.1,r,pal[3],.1);
  for(let i=0;i<5;i++){
    const a=seed+i*1.26,dx=Math.cos(a)*r*.44,dy=Math.sin(a)*r*.39;
    blob(dx,dy,r*(.52+i*.015),i%2?pal[2]:pal[0],a);
    blob(dx-r*.15,dy-r*.13,r*.30,i%2?pal[0]:pal[4],a);
  }
  c.restore();
}
function building(c:Ctx,x:number,y:number,r:number,night:boolean) {
  c.save();c.translate(x,y);const w=7+r*6,h=5+r*4;
  c.fillStyle='#19282d4d';c.fillRect(1.9,2,w,h);c.fillStyle=night?'#263645':'#58666b';c.fillRect(0,0,w,h);
  c.fillStyle=night?'#53616d':'#acb8b2';c.fillRect(0,0,w-.5,h-1);c.fillStyle=night?'#41515c':'#89999a';c.fillRect(1,1,w-2.1,h-2.5);
  c.fillStyle=night?'#e6c688':'#c6c7ae';for(let i=1;i<w-1;i+=2.6)c.fillRect(i,h-.85,1.4,.4);
  c.fillStyle='#48575c';c.fillRect(1.5,1.3,2.8,1.5);c.restore();
}
export class Scenery {
  private readonly pal:readonly string[];
  private readonly chunks:Chunk[]=[];
  private readonly tiles=new Map<string,HTMLCanvasElement>();
  private readonly pit:Path2D;
  private readonly bridge?:Path2D;
  private readonly grain:HTMLCanvasElement;
  constructor(readonly track:Track) {
    this.pal=COLORS[track.event.theme];
    for(let i=0;i<track.nodes.length;i+=15) {
      const end=Math.min(i+15,track.nodes.length), pts=track.nodes.slice(i,end+1);
      if(end===track.nodes.length) pts.push(track.nodes[0]);
      const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),a=i*track.step,b=end*track.step;
      this.chunks.push({a,b,x:Math.min(...xs),X:Math.max(...xs),y:Math.min(...ys),Y:Math.max(...ys),
        path:line(track,a,b), edges:[line(track,a,b,-track.width),line(track,a,b,track.width)]});
    }
    this.pit=line(track,PIT_IN,PIT_OUT,s=>pitLane(track,s));
    if(track.bridge) this.bridge=line(track,track.bridge.over-15,track.bridge.over+15);
    this.grain=document.createElement('canvas');this.grain.width=this.grain.height=128;
    const gc=context(this.grain),img=gc.createImageData(128,128);
    for(let i=0;i<128*128;i++){const n=noise(i%128,i>>7,991);img.data.fill(n>.49?239:18,i*4,i*4+3);img.data[i*4+3]=Math.floor(4+16*Math.abs(n-.5));}
    gc.putImageData(img,0,0);
  }
  draw(c:Ctx,x:number,y:number,w:number,h:number) {
    for(let ty=Math.floor(y/TILE);ty<=Math.floor((y+h)/TILE);ty++) for(let tx=Math.floor(x/TILE);tx<=Math.floor((x+w)/TILE);tx++) {
      const key=`${tx}:${ty}`; let tile=this.tiles.get(key);
      if(!tile) {
        tile=this.tile(tx,ty); this.tiles.set(key,tile);
        if(this.tiles.size>52) this.tiles.delete(this.tiles.keys().next().value!);
      }
      c.drawImage(tile,tx*TILE-PAD,ty*TILE-PAD,TILE+2*PAD,TILE+2*PAD);
    }
  }
  drawBridge(c:Ctx) {
    if(!this.bridge) return;
    c.save(); c.lineCap='butt';
    stroke(c,this.bridge,'#172a32',2*this.track.width+2.3);stroke(c,this.bridge,'#d7dcd4',2*this.track.width+.7);
    stroke(c,this.bridge,'#4c575c',2*this.track.width-1);c.restore();
  }
  private tile(tx:number,ty:number) {
    const cv=document.createElement('canvas');cv.width=cv.height=(TILE+2*PAD)*PIX;
    const c=context(cv,true), t=this.track, pal=this.pal, x=tx*TILE-PAD,y=ty*TILE-PAD, end=TILE+2*PAD;
    c.scale(PIX,PIX);c.translate(-x,-y);
    c.fillStyle=pal[0];c.fillRect(x,y,end,end);
    const theme=t.event.theme, night=theme==='night';
    const chunks=this.chunks.filter(k=>k.x<=x+end+45 && k.X>=x-45 && k.y<=y+end+45 && k.Y>=y-45);
    c.save();c.globalAlpha=.32;c.fillStyle=pal[1];c.beginPath();
    for(let k=Math.floor((x+y*.52-20)/25)*25;k<x+end+(y+end)*.52+25;k+=25){
      c.moveTo(k-y*.52,y);c.lineTo(k+10-y*.52,y);c.lineTo(k+10-(y+end)*.52,y+end);c.lineTo(k-(y+end)*.52,y+end);c.closePath();
    }
    c.fill();c.restore();
    const cleared=(px:number,py:number,r:number)=>chunks.some(k=>{
      if(px<k.x-r || px>k.X+r || py<k.y-r || py>k.Y+r)return false;
      for(let s=k.a;s<k.b;s+=t.step*2) {const p=t.nodes[Math.round(s/t.step)%t.nodes.length];if((p.x-px)**2+(p.y-py)**2<r*r)return true;}
      return false;
    });
    for(let j=Math.floor((y-15)/15);j<=Math.floor((y+end+15)/15);j++)for(let i=Math.floor((x-15)/15);i<=Math.floor((x+end+15)/15);i++) {
      const r=noise(i,j,7),r2=noise(i,j,19),ox=(i+r*.64)*15,oy=(j+r2*.72)*15;
      if(cleared(ox,oy,t.width+10))continue;
      if(theme==='night'||theme==='city') { if(r>.16)building(c,ox-4,oy-3,r2,night); else tree(c,ox,oy,2+r*4,pal,r2); }
      else if(theme==='desert') {c.fillStyle=pal[2];c.beginPath();c.ellipse(ox,oy,r2*3+.4,.28+r*.5,-.4,0,Math.PI*2);c.fill(); if(r>.86)tree(c,ox,oy,1.8,pal,r2);}
      else if(r>(theme==='coast'?.56:.25)) {tree(c,ox,oy,2.1+r2*2.9,pal,r); if(r>.72)tree(c,ox+6,oy+4,2.1+r*1.8,pal,r2);}
    }
    c.lineCap='round';c.lineJoin='round';
    const road=new Path2D();chunks.forEach(k=>road.addPath(k.path));
    for(const k of chunks){
      const n=t.nodes[Math.floor((k.a+k.b)/2/t.step)%t.nodes.length];
      if(Math.abs(n.bend)>.019 && (theme==='park' || theme==='desert' || theme==='coast')) {
        const trap=line(t,k.a-2,k.b+2,-Math.sign(n.bend)*(t.width+5));
        stroke(c,trap,'#a49d77',10);stroke(c,trap,'#cebd94',8.8);
        c.setLineDash([.4,1.05]);stroke(c,trap,'#b4a584',7);c.setLineDash([]);
      }
    }
    stroke(c,road,pal[2],2*t.width+10.2);stroke(c,road,pal[5],2*t.width+8.6);
    const gridArea=chunks.some(k=>k.a<100 || k.b>t.length-130);
    if(gridArea){stroke(c,this.pit,'#d7ded0',5.35);stroke(c,this.pit,'#69767a',4.7);}
    stroke(c,road,'#dfded0',2*t.width+2.0);stroke(c,road,night?'#414d59':'#505c60',2*t.width-.08);
    stroke(c,road,night?'#3b4754':'#4c575c',2*t.width-2.1);
    for(const k of chunks) {
      for(const side of [-1,1]) {
        if(!(gridArea && side===1 && (k.a<85 || k.b>t.length-120))) {
          const rail=line(t,k.a,k.b,side*(t.width+5.25));stroke(c,rail,'#35454b',.72);stroke(c,rail,'#a8b7b1',.36);
        }
        const rubber=line(t,k.a,k.b,s=>side*.89+Math.sin(s*.015)*1.3);
        stroke(c,rubber,'#20272d12',.54);
      }
      for(const path of k.edges) {
        stroke(c,path,'#ece8d9',.44);
        const centre=t.nodes[Math.floor((k.a+k.b)/2/t.step)%t.nodes.length];
        if(Math.abs(centre.bend)>.008) {
          c.lineCap='butt';stroke(c,path,'#eee8d8',1.45);
          c.setLineDash([2.4,2.4]);c.lineDashOffset=k.a;stroke(c,path,'#dc6357',1.45);c.setLineDash([]);c.lineCap='round';
        }
      }
      const start=Math.ceil(k.a/9)*9;
      for(let s=start;s<k.b;s+=9) {
        const idx=Math.round(s/9),side=idx%2?1:-1;
        const p=sample(t,s,side*(t.width+5.25));
        c.fillStyle=night?'#ffe9b6':'#ced7c8';c.fillRect(p.x-.28,p.y-.28,.56,.56);
        const mark=sample(t,s,(noise(idx,1,93)-.5)*t.width*1.7);
        c.fillStyle='#bdc4bd35';c.fillRect(mark.x,mark.y,.21,.17);
      }
      for(let s=Math.ceil(k.a/157)*157;s<k.b;s+=157) if(s>110 && s<t.length-140) {
        const idx=Math.round(s/157);
        if(idx%3!==1) this.stand(c,s,idx%2?1:-1,idx);
      }
    }
    if(gridArea) this.startArea(c);
    if(t.bridge) this.drawBridge(c);
    c.setTransform(1,0,0,1,0,0);
    for(let gy=0;gy<cv.height;gy+=128)for(let gx=0;gx<cv.width;gx+=128)c.drawImage(this.grain,gx,gy);
    return cv;
  }
  private stand(c:Ctx,s:number,side:number,id:number) {
    const t=this.track;
    placed(c,t,s,side*(t.width+12.8),()=>{
      const w=17+id%4*2;
      c.fillStyle='#17282e59';c.fillRect(-w/2+1,-3+1.6,w,6.6);
      c.fillStyle='#34444b';c.fillRect(-w/2,-3.3,w,6.6);
      for(let row=0;row<4;row++) {
        c.fillStyle='#9caeb0';c.fillRect(-w/2+.4,-2.8+row*1.45,w-.8,.29);
        for(let i=0;i<w-1;i+=1.05) {
          const r=noise(Math.floor(i*10),row,id);c.fillStyle=['#e1ba76','#adc2cb','#cc847b','#657e96','#dcd5c1'][Math.floor(r*5)];c.fillRect(-w/2+.5+i,-2.3+row*1.45,.58,.59);
        }
      }
      c.fillStyle='#b9cac8';c.fillRect(-w/2,side>0?2.8:-3.3,w,.55);
    });
  }
  private startArea(c:Ctx) {
    const t=this.track;
    for(let i=0;i<9;i++) {
      const s=-57+i*6.4;
      placed(c,t,s,t.width+10.2,()=>{
        c.fillStyle='#36474e';c.fillRect(-3,-2,6,6.5);c.fillStyle='#a5afb0';c.fillRect(-2.8,-1.7,5.6,5.7);
        c.fillStyle=['#ce6054','#e4ab58','#559baf'][i%3];c.fillRect(-2.8,-1.8,5.6,.8);
        c.fillStyle='#74878a';c.fillRect(-1.7,1.1,2.5,1.3);
      });
    }
    for(let i=0;i<22;i++) {
      const s=-5-Math.floor(i/2)*8.6-(i%2)*3.3,lane=(i%2?1:-1)*t.width*.44;
      placed(c,t,s,lane,()=>{c.strokeStyle='#e2dfcbb5';c.lineWidth=.2;c.beginPath();c.moveTo(-2.2,-1.6);c.lineTo(2.5,-1.6);c.lineTo(2.5,1.6);c.lineTo(-2.2,1.6);c.stroke();});
    }
    for(let row=0;row<2;row++) placed(c,t,row*.72-.72,0,()=>{
      const count=Math.ceil(t.width*2/.85),step=2*t.width/count;
      for(let i=0;i<count;i++){c.fillStyle=(i+row)%2?'#303b42':'#ece9da';c.fillRect(0,-t.width+i*step,.73,step+.02);}
    });
    this.stand(c,-24,-1,18);this.stand(c,-52,-1,20);this.stand(c,7,-1,16);
    placed(c,t,-28,-t.width-4.3,()=>{
      c.fillStyle='#283c40';c.fillRect(-8,-.9,16,1.8);c.fillStyle='#e8f4dc';c.font='bold 1.3px system-ui';c.textAlign='center';c.fillText('F E E V E R    / /    2 6',0,.47);
    });
  }
}
export function inView(p:Point,x:number,y:number,w:number,h:number,pad=8) {return p.x>=x-pad && p.x<=x+w+pad && p.y>=y-pad && p.y<=y+h+pad;}
