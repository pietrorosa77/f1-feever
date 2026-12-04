import { clamp } from './track';
import type { Input } from './race';

export class Controls {
  private keys=new Set<string>();
  private fingers=new Map<number,string>();
  private wasPit=false;private wasPause=false;
  constructor(private active:()=>boolean,private pause:()=>void,private pit:()=>void) {
    window.addEventListener('keydown',e=>{
      if(!this.active() || e.ctrlKey || e.metaKey || e.altKey)return;
      if(['Escape','KeyP'].includes(e.code)) {e.preventDefault();if(!e.repeat)this.pause();return;}
      if(document.querySelector('dialog[open]'))return;
      if(e.code==='KeyB') {if(!e.repeat)this.pit();return;}
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS','Space'].includes(e.code)) {e.preventDefault();this.keys.add(e.code);}
    });
    window.addEventListener('keyup',e=>this.keys.delete(e.code));
    document.addEventListener('pointerdown',e=>{
      const el=e.target instanceof Element?e.target.closest<HTMLButtonElement>('[data-drive]'):null;
      if(!this.active() || !el?.dataset.drive)return;
      e.preventDefault();el.setPointerCapture(e.pointerId);this.fingers.set(e.pointerId,el.dataset.drive);el.classList.add('pressed');
    });
    const release=(e:PointerEvent)=>{
      const name=this.fingers.get(e.pointerId);this.fingers.delete(e.pointerId);
      if(name && ![...this.fingers.values()].includes(name))document.querySelector(`[data-drive="${name}"]`)?.classList.remove('pressed');
    };
    document.addEventListener('pointerup',release);document.addEventListener('pointercancel',release);document.addEventListener('lostpointercapture',release);
  }
  clear() {this.keys.clear();this.fingers.clear();document.querySelectorAll('.pressed').forEach(el=>el.classList.remove('pressed'));}
  poll():Input {
    const pad=typeof navigator.getGamepads==='function' && window.isSecureContext ? Array.from(navigator.getGamepads()).find(p=>p?.connected && p.mapping==='standard'):null;
    const button=(i:number)=>pad?.buttons[i]?.value??0;
    const pause=button(9)>.5,pit=button(3)>.5;
    if(pause && !this.wasPause)this.pause();if(pit && !this.wasPit)this.pit();this.wasPause=pause;this.wasPit=pit;
    const held=(touch:string,...keys:string[])=>keys.some(k=>this.keys.has(k)) || [...this.fingers.values()].includes(touch);
    const axis=pad?.axes[0]??0, stick=Math.abs(axis)>.13?Math.sign(axis)*(Math.abs(axis)-.13)/.87:0;
    return {
      steer:clamp(Number(held('right','ArrowRight','KeyD'))-Number(held('left','ArrowLeft','KeyA'))+stick+button(15)-button(14),-1,1),
      throttle:Math.max(Number(held('gas','ArrowUp','KeyW')),button(7),button(0)),
      brake:Math.max(Number(held('brake','ArrowDown','KeyS','Space')),button(6),button(1)),
    };
  }
}
export class Engine {
  enabled=false;
  private audio?: AudioContext;private oscillator?:OscillatorNode;private gain?:GainNode;
  async toggle() {
    if(this.enabled) {this.enabled=false;this.quiet();return;}
    if(!this.audio) {
      this.audio=new AudioContext();this.oscillator=this.audio.createOscillator();this.gain=this.audio.createGain();
      const filter=this.audio.createBiquadFilter();filter.type='lowpass';filter.frequency.value=900;
      this.oscillator.type='sawtooth';this.gain.gain.value=0;this.oscillator.connect(filter).connect(this.gain).connect(this.audio.destination);this.oscillator.start();
    }
    await this.audio.resume();this.enabled=true;
  }
  quiet() {if(this.audio && this.gain)this.gain.gain.setTargetAtTime(0,this.audio.currentTime,.025);}
  update(speed:number,gas:number,gear:number) {
    if(!this.enabled || !this.audio || !this.gain || !this.oscillator)return;
    this.oscillator.frequency.setTargetAtTime(48+speed*2.9-(gear-1)*15+gas*15,this.audio.currentTime,.05);
    this.gain.gain.setTargetAtTime(.016+gas*.022,this.audio.currentTime,.08);
  }
}
