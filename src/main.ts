import './style.css';
import { ATLAS, CALENDAR, CIRCUITS, EXTRA_2025, profile } from './data/calendar';
import { SNAPSHOT, TEAMS, entryFor } from './data/grid';
import { carSprite, context, helmet } from './art';
import { Controls, Engine } from './controls';
import { DEFAULT_SETUP, DIFFICULTIES, Race, STEP, TYRES, clock, gear, lapNumber, type RaceOptions } from './race';
import { Renderer } from './renderer';
import { POINTS, SAVE_KEY, decodeSeason, finishRound, newSeason, standings, type Season } from './season';
import { clamp, nextBend, nodeAt, sample, trackFor, type Track } from './track';

const app=document.querySelector<HTMLElement>('#app')!;
const ARCADE='https://pietrorosa77.github.io/tank-arena/arcade/';
const external=(url:string,text:string)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${text} <span aria-hidden="true">↗</span></a>`;
const two=(n:number)=>String(n).padStart(2,'0');
const opt=(v:string|number,text:string,chosen:string|number)=>`<option value="${v}"${v===chosen?' selected':''}>${text}</option>`;
const field=(name:string,label:string,options:string,disabled=false)=>`<label class="field">${label}<select name="${name}"${disabled?' disabled':''}>${options}</select></label>`;
const opts=(names:readonly string[],chosen:number)=>names.map((n,i)=>opt(i,n,chosen)).join('');
const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
let mode:'quick'|'season'='quick',quickTrack=12,quick:RaceOptions={driver:'LEC',laps:3,difficulty:1,setup:{...DEFAULT_SETUP}};
let entry:RaceOptions={...quick,setup:{...quick.setup}}, season:Season|undefined, storageWarning='',setupOpen=false;
let stage:'paddock'|'track'|'result'='paddock', race:Race|null=null,renderer:Renderer|null=null;
let paused=false,raf=0,previous=0,debt=0,nextHud=0,nextPaint=0,lastPaint=0,flagHold=0,mapPath:Path2D|null=null,raceRound=-1;
const engine=new Engine();
try {
  const saved=localStorage.getItem(SAVE_KEY);
  if(saved) {season=decodeSeason(saved);entry={...season.options,setup:{...season.options.setup}};}
} catch(e) {storageWarning=`Salvataggio non disponibile: ${e instanceof Error?e.message:String(e)}`;}
function persist(s:Season) {
  season=s;
  try {localStorage.setItem(SAVE_KEY,JSON.stringify(s));storageWarning='';}
  catch {storageWarning='Impossibile salvare su questo dispositivo. Il campionato continua soltanto in questa scheda.';}
}
const settings=()=>mode==='quick'?quick:entry;
const currentEvent=()=>mode==='quick'?CIRCUITS[quickTrack]:CALENDAR[Math.min(season?.rounds.length??0,CALENDAR.length-1)];
const locked=()=>mode==='season' && Boolean(season);
const audioName=()=>`Audio ${engine.enabled?'on':'off'}`;
const nav=()=>`<nav class="topnav" aria-label="Navigazione"><a class="brandlink" href="${ARCADE}"><span class="bug">FF</span><span>← Pietro’s Arcade</span></a><div>
  <button data-act="sound">${audioName()}</button><button data-act="help">Comandi</button><button data-act="credits">Crediti</button></div></nav>`;
const foot=()=>`<footer><span>PIETRO’S ARCADE &nbsp; / &nbsp; OPEN-WHEEL SERIES</span><span>Gioco indipendente · non affiliato a Formula 1</span></footer>`;
function trace(t:Track) {
  const {w,h,x,y}=t.bounds,p=sample(t,0),pad=Math.max(w,h)*.07;
  return `<svg class="trace" role="img" aria-label="Tracciato di ${t.event.venue}" viewBox="${-pad} ${-pad} ${w+2*pad} ${h+2*pad}">
    <path d="${t.outline}" class="trace-shadow"/><path d="${t.outline}" class="trace-line"/>
    <circle cx="${p.x-x}" cy="${p.y-y}" r="${Math.max(w,h)*.017}" fill="#f3c982" stroke="#1b292e" stroke-width="${Math.max(w,h)*.005}"/></svg>`;
}
function paddock(focus='') {
  cancelAnimationFrame(raf);race=null;renderer=null;paused=false;stage='paddock';engine.quiet();document.body.classList.remove('racing');
  const o=settings(),{team,driver}=entryFor(o.driver),e=currentEvent(),t=trackFor(e),spec=profile(e),round=CALENDAR.indexOf(e);
  const completed=Boolean(season?.rounds.length===CALENDAR.length && mode==='season');
  app.innerHTML=`<div class="shell">${nav()}
    <header class="mast"><div><p class="eyebrow"><i></i> OPEN-WHEEL ARCADE &nbsp; / &nbsp; SERIE 2026</p><h1>F1 <em>Feever</em><b>.</b></h1>
    <p>Ventidue monoposto, una sola traiettoria. Scegli il tuo sedile e portalo al traguardo.</p></div>
    <div class="mast-stat"><b>26</b><span>PISTE<br>2025 + 2026</span></div></header>
    <div class="desk">
    <section class="panel garage" style="--paint:${team.paint};--trim:${team.accent}">
      <div class="section-head"><span class="eyebrow">01 &nbsp; / &nbsp; GARAGE</span><span class="small">11 SCUDERIE</span></div>
      <div class="selectors">${field('team','Scuderia',TEAMS.map(v=>opt(v.id,v.name,team.id)).join(''),locked())}
      ${field('driver','Pilota',team.drivers.map(d=>opt(d.code,`${d.number} · ${d.name}`,driver.code)).join(''),locked())}</div>
      <div class="carstage"><div class="blueprint-cross cross-a">+</div><div class="blueprint-cross cross-b">+</div>
        <div class="techlabel">${team.base.toUpperCase()} &nbsp; // &nbsp; ${team.chassis}</div><span class="ghost-no">${two(driver.number)}</span>
        <canvas id="showcar" width="816" height="360" role="img" aria-label="Illustrazione originale della ${team.chassis} di ${driver.name}"></canvas>
        <div class="model"><small>TELAIO 2026</small><strong>${team.chassis}</strong></div></div>
      <div class="drivercard">${helmet(team,driver)}<div><span class="eyebrow">#${driver.number} &nbsp; / &nbsp; ${driver.country}</span><strong>${driver.name}</strong>
        ${external(`https://www.formula1.com/en/drivers/${driver.slug}`,'Profilo pilota')}</div></div>
      <div class="engine"><span>POWER UNIT <b>${team.engine}</b></span>${external(`https://www.formula1.com/en/teams/${team.id}`,'Scheda scuderia')}</div>
    </section>
    <section class="panel booking"><div class="section-head"><span class="eyebrow">02 &nbsp; / &nbsp; DIREZIONE GARA</span><span class="small"><i></i> PADDOCK APERTO</span></div>
      <div class="modes" aria-label="Modalità"><button data-act="quick" aria-pressed="${mode==='quick'}">GP singolo</button><button data-act="season" aria-pressed="${mode==='season'}">Campionato</button></div>
      ${mode==='quick'?field('event','Circuito',`<optgroup label="Campionato 2026">${CALENDAR.map((v,i)=>opt(i,`${two(i+1)} · ${v.venue}`,quickTrack)).join('')}</optgroup><optgroup label="Altre piste del 2025">${EXTRA_2025.map((v,i)=>opt(CALENDAR.length+i,`${v.venue} · 2025`,quickTrack)).join('')}</optgroup>`):
      `<div class="seasonline"><b>${completed?'Campionato concluso':`Tappa ${two(round+1)} / 23 · ${e.venue}`}</b><button data-act="standings">Classifica</button></div>`}
      <div class="eventcard"><div class="routeinfo"><span class="eyebrow">${round<0?'ARCHIVIO 2025':`ROUND ${two(round+1)} / 2026`}</span><strong>${e.gp}</strong><span>${spec.km} km reali</span></div>${trace(t)}</div>
      <div class="tracklinks">${external(spec.guide,'Guida circuito')} ${external(spec.official,'GP ufficiale')}</div>
      <div class="selectors">${field('laps','Distanza arcade',[1,3,5].map(i=>opt(i,`${i} ${i===1?'giro':'giri'}`,o.laps)).join(''),locked())}
      ${field('difficulty','Avversari e assistenza',opts(DIFFICULTIES,o.difficulty),locked())}</div>
      <button class="launch" data-act="${completed?'standings':'start'}">${completed?'Vedi la classifica':mode==='quick'?'Scendi in pista':season?'Continua il campionato':'Inizia il campionato'} <span>→</span></button>
      ${locked()?'<button class="text-btn" data-act="reset">Nuovo campionato…</button>':''}
    </section></div>
    <details class="panel setup" ${setupOpen?'open':''}><summary><span class="eyebrow">03 &nbsp; / &nbsp; ASSETTO</span><b>${TYRES[o.setup.tyre].name} · Ala ${o.setup.wing+1} · Sospensioni ${o.setup.spring+1}</b></summary>
    <div class="setupfields">${field('tyre','Mescola',Object.entries(TYRES).map(([v,k])=>opt(v,k.name,o.setup.tyre)).join(''))}
    ${field('wing','Ala',opts(['Scarica · velocità','Bilanciata','Carica · aderenza'],o.setup.wing))}
    ${field('spring','Sospensioni',opts(['Morbide · cordoli','Bilanciate','Rigide · asfalto'],o.setup.spring))}</div>
    <p>Le Soft tengono meglio ma durano meno. Più ala aiuta in curva; molle morbide perdonano i cordoli.</p></details>
    <p class="keyhint"><kbd>↑</kbd> gas &nbsp; <kbd>↓</kbd> freno &nbsp; <kbd>←</kbd> <kbd>→</kbd> sterzo &nbsp; <kbd>B</kbd> box &nbsp; · &nbsp; Gamepad e touch supportati.</p>
    <p id="notice" role="status"></p>${foot()}</div>`;
  const cv=get<HTMLCanvasElement>('showcar');context(cv).drawImage(carSprite(team,driver,true),0,0,cv.width,cv.height);
  get('notice').textContent=storageWarning;
  app.querySelector('details')!.addEventListener('toggle',e=>{setupOpen=(e.currentTarget as HTMLDetailsElement).open;});
  if(focus)app.querySelector<HTMLElement>(`[name="${focus}"],[data-act="${focus}"]`)?.focus({preventScroll:true});
}
function dialog(title:string,html:string,close='Chiudi') {
  document.querySelector('dialog')?.remove();
  const el=document.createElement('dialog');el.innerHTML=`<div class="modal-top"><span class="eyebrow">F1 FEEVER &nbsp; / &nbsp; PIT WALL</span><h2>${title}</h2></div>${html}<button class="secondary" data-act="close">${close}</button>`;
  el.setAttribute('aria-label',title);app.append(el);el.showModal();
  el.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
}
function closeDialog() {const el=document.querySelector('dialog');if(el){el.close();el.remove();}if(stage==='track' && paused)resume();}
function leaderboard(s:Season) {
  return `<ol class="classification">${standings(s).map((v,i)=>`<li ${v.driver.code===s.options.driver?'class="you"':''}><b>${two(i+1)}</b><span>${v.driver.name}</span><strong>${v.points} pt</strong></li>`).join('')}</ol>`;
}
function help() {
  dialog('Come si corre',`<p>La telecamera guarda sempre a nord. Destra e sinistra sono quelle del pilota, anche quando la monoposto scende sullo schermo.</p>
    <dl class="guide"><dt>Gas / freno</dt><dd>↑ / ↓ o W / S. Spazio frena.</dd><dt>Sterzo</dt><dd>← → o A / D. Rallenta prima della curva; la freccia indica la prossima svolta.</dd>
    <dt>Scia e gomme</dt><dd>Segui una vettura sul rettilineo per la scia. Fuoripista sporchi le gomme; i contatti danneggiano la vettura.</dd>
    <dt>Box</dt><dd>B prenota o annulla. A fine giro l’ingresso e il servizio sono automatici: gomme nuove e riparazioni.</dd>
    <dt>Gamepad</dt><dd>Stick sinistro o croce: sterzo. RT / A: gas, LT / B: freno, Y: box, Start: pausa.</dd>
    <dt>Touch / pausa</dt><dd>Usa i pulsanti in pista anche con due dita. P o Esc mette in pausa.</dd>
    <dt>Campionato</dt><dd>23 tappe; punti ai primi dieci. I risultati si salvano su questo browser dopo ogni gara.</dd></dl>`);
}
function credits() {
  dialog('Crediti',`<p><b>F1 Feever</b> è un gioco di Pietro Rosa per Pietro’s Arcade. Monoposto, caschi e scenari sono illustrazioni originali, non render ufficiali.</p>
    <p>Ispirazione: ${external('https://it.wikipedia.org/wiki/Warm_Up_(videogioco)','Warm Up (1991)')}. Nessun asset del gioco originale è stato utilizzato.</p>
    <p>Griglia e calendario al ${SNAPSHOT}: ${external('https://www.formula1.com/en/teams','Formula 1')}. Lunghezze e guide: ${external(ATLAS+'/#circuits','The Apex Guide')}. Forme delle piste: ${external('https://github.com/bacinger/f1-circuits','Tomislav Bacinger')}, <a href="./circuit-license.txt" target="_blank" rel="noopener">licenza MIT</a>. Coordinate proiettate, ridimensionate e raccordate per la guida arcade.</p>
    <p>Nomi e marchi appartengono ai rispettivi titolari. Progetto indipendente, non ufficiale. Prestazioni e livree sono interpretazioni di gioco.</p>`);
}
function start() {
  if(mode==='season' && season?.rounds.length===CALENDAR.length)return;
  const o={...settings(),setup:{...settings().setup}},t=trackFor(currentEvent());
  if(mode==='season') {persist(season?{...season,options:o}:newSeason(o));raceRound=season!.rounds.length;}else raceRound=-1;
  race=new Race(t,o);stage='track';paused=false;flagHold=0;debt=0;previous=0;nextHud=0;nextPaint=0;lastPaint=0;controls.clear();
  document.body.classList.add('racing');window.scrollTo(0,0);
  app.innerHTML=`<section class="raceview" aria-label="Gara a ${t.event.venue}"><canvas id="surface" aria-label="Vista dall’alto della gara"></canvas>
    <div class="racehead"><div class="racebrand"><i></i> FEEVER <b>//</b> LIVE</div><div class="venue">${t.event.venue} <span>· ${t.event.code}</span></div>
    <div class="toolbar"><button data-act="pit" id="pit">BOX <small>B</small></button><button data-act="pause" aria-label="Pausa">Ⅱ</button></div></div>
    <aside class="timing"><div class="hudcap">CLASSIFICA</div><div class="place"><span>P</span><b id="rank">8</b><small>/ 22</small></div><div id="order"></div></aside>
    <div class="lapstrip"><small>GIRO</small> <b id="lap">1 / ${o.laps}</b><span id="timer">0:00.000</span></div>
    <div class="mapbox"><canvas id="mini" width="224" height="146" aria-label="Mappa con posizioni in tempo reale"></canvas></div>
    <div id="signal" role="status"></div><div id="cue"></div>
    <div class="telemetry"><div class="velocity"><b id="speed">0</b><small>KM/H</small><span id="gear">1</span></div>
    <div class="meters"><span>GOMME</span><i><b id="rubber"></b></i><span>DANNI</span><i><b id="damage"></b></i></div><small id="status">IN GRIGLIA</small></div>
    <div class="touch"><div><button data-drive="left" aria-label="Sterza a sinistra">◀</button><button data-drive="right" aria-label="Sterza a destra">▶</button></div>
    <div><button data-drive="brake">FRENO</button><button data-drive="gas">GAS</button></div></div></section>`;
  renderer=new Renderer(get<HTMLCanvasElement>('surface'),race);mapPath=new Path2D(t.outline);
  hud();renderer.draw(1,STEP);raf=requestAnimationFrame(frame);
}
function map(r:Race) {
  const cv=get<HTMLCanvasElement>('mini'),c=context(cv),{bounds:b}=r.track,k=Math.min((cv.width-20)/b.w,(cv.height-17)/b.h);
  c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,cv.width,cv.height);
  c.translate((cv.width-b.w*k)/2,(cv.height-b.h*k)/2);c.scale(k,k);c.strokeStyle='#b9ccce';c.lineWidth=2.3/k;c.lineJoin='round';c.stroke(mapPath!);
  for(const car of [...r.cars.filter(v=>!v.human),r.player]) {
    const p=sample(r.track,car.s);c.beginPath();c.arc(p.x-b.x,p.y-b.y,(car.human?5.7:2.55)/k,0,Math.PI*2);c.fillStyle=car.human?'#e3ff79':car.team.paint;c.fill();
    if(car.human){c.strokeStyle='#263a3f';c.lineWidth=1.5/k;c.stroke();}
  }
}
function hud() {
  if(!race)return;const r=race,p=r.player,order=r.order(),idx=order.indexOf(p),g=gear(p.speed),t=r.track;
  get('rank').textContent=String(idx+1);get('lap').textContent=`${lapNumber(r)} / ${r.options.laps}`;get('timer').textContent=clock(r.time);
  get('speed').textContent=String(Math.round(p.speed*3.6));get('gear').textContent=String(g);
  get('rubber').style.width=`${100*(1-p.wear)}%`;get('rubber').style.background=TYRES[p.setup.tyre].color;get('damage').style.width=`${100*p.damage}%`;
  const start=clamp(idx-1,0,18),orderHtml=order.slice(start,start+4).map((a,i)=>`<div class="split ${a.human?'myrow':''}"><span>${two(i+start+1)}</span><i style="background:${a.team.paint}"></i><b>${a.driver.code}</b></div>`).join('');
  const list=get('order');if(list.dataset.rows!==orderHtml){list.innerHTML=orderHtml;list.dataset.rows=orderHtml;}
  get('pit').setAttribute('aria-pressed',String(p.pitQueued || Boolean(p.pit)));get('pit').textContent=p.pit?'AI BOX':p.pitQueued?'BOX ✓':'BOX · B';
  get('status').textContent=p.pit==='service'?`SERVIZIO · ${p.service.toFixed(1)} s`:p.pit?'CORSIA BOX':p.pitQueued?'SOSTA PRENOTATA':p.contact>.45?'CONTATTO':p.dirt>.2?'GOMME SPORCHE':p.slip>.36?'SCIA ATTIVA':`${TYRES[p.setup.tyre].name.toUpperCase()} · ${p.stops} SOSTE`;
  const sig=get('signal');
  if(r.phase==='lights') {
    const on=clamp(Math.ceil((3.65-r.countdown)/.66),1,5),html=`<div class="startlights" aria-label="${on} luci accese">${Array.from({length:5},(_,i)=>`<i class="${i<on?'lit':''}"></i>`).join('')}</div><span>TIENI PREMUTO IL GAS</span>`;
    if(sig.dataset.key!==String(on)){sig.innerHTML=html;sig.dataset.key=String(on);}
  } else {const msg=r.phase==='flag'?'BANDIERA A SCACCHI':r.time<1.1?'VIA!':'';if(sig.textContent!==msg)sig.textContent=msg;}
  const cue=nextBend(t,p.s,p.speed),hint=get('cue');
  hint.textContent=r.phase==='race' && !p.pit && p.speed>9 && Math.abs(cue.bend)>.011?`${cue.bend>0?'↱ DESTRA':'↰ SINISTRA'} · ${Math.round(cue.distance/5)*5} m`:'';
  hint.classList.toggle('brake',p.speed>nodeAt(t,p.s+7).plan*1.04);map(r);
}
function frame(now:number) {
  if(stage!=='track' || !race || !renderer)return;
  const input=controls.poll(),elapsed=previous?clamp((now-previous)/1000,0,.12):STEP;previous=now;
  if(!paused) {
    debt+=elapsed;
    while(debt>=STEP){race.step(input);debt-=STEP;}
    if(!nextPaint)nextPaint=now;
    if(now+.65>=nextPaint) {
      renderer.draw(debt/STEP,lastPaint?Math.min(.12,(now-lastPaint)/1000):elapsed);
      lastPaint=now;nextPaint+=STEP*1000*(1+Math.floor(Math.max(0,now+.65-nextPaint)/(STEP*1000)));
    }
    if(now>=nextHud){hud();nextHud=now+95;engine.update(race.player.speed,input.throttle,gear(race.player.speed));}
    if(race.phase==='flag'){flagHold+=elapsed;if(flagHold>=1.15){results();return;}}
  }
  raf=requestAnimationFrame(frame);
}
function pause() {
  if(stage!=='track' || !race || paused || race.phase==='flag')return;
  paused=true;controls.clear();engine.quiet();dialog('Gara in pausa',`<p>${race.track.event.venue} · Giro ${lapNumber(race)} / ${race.options.laps}. La gara riprende dalla tua posizione.</p>
  <div class="pauseopts"><button data-act="sound">${audioName()}</button><button data-act="leave">Rientra al paddock</button></div>`,'Riprendi gara');
}
function resume(){paused=false;debt=0;previous=performance.now();nextPaint=0;lastPaint=0;controls.clear();}
function results() {
  if(!race)return;const r=race,order=r.order(),rank=order.indexOf(r.player)+1;engine.quiet();stage='result';renderer=null;document.body.classList.remove('racing');
  if(mode==='season' && season)persist(finishRound(season,raceRound,order.map(c=>c.driver.code)));
  app.innerHTML=`<div class="shell results">${nav()}<p class="eyebrow"><i></i> BANDIERA A SCACCHI &nbsp; / &nbsp; ${r.track.event.venue}</p>
    <h1>Arrivo <em>P${rank}</em>.</h1><p>${r.player.driver.name} · ${r.player.team.name} &nbsp; / &nbsp; Giro migliore <b>${clock(r.player.bestLap)}</b>${mode==='season'?` &nbsp; / &nbsp; +${POINTS[rank-1]??0} punti`:''}</p>
    <button class="launch" data-act="paddock">${mode==='season' && season!.rounds.length<CALENDAR.length?'Verso la prossima tappa':'Torna al paddock'} →</button>
    ${mode==='season'?'<button class="secondary" data-act="standings">Classifica campionato</button>':''}
    <h2>Ordine di gara</h2><p class="muted">Alla tua bandiera a scacchi, chi è ancora in pista è classificato per distanza percorsa.</p>
    <ol class="classification">${order.map((c,i)=>`<li ${c.human?'class="you"':''}><b>${two(i+1)}</b><span>${c.driver.name} <small>${c.team.name}</small></span><strong>${c.finish===null?'In pista':clock(c.finish)}</strong></li>`).join('')}</ol>
    <p id="notice" role="status"></p>${foot()}</div>`;get('notice').textContent=storageWarning;window.scrollTo(0,0);
}
const controls=new Controls(()=>stage==='track',()=>{if(paused)closeDialog();else pause();},()=>{if(race && !paused){race.togglePit();hud();}});
app.addEventListener('change',ev=>{
  const el=ev.target;if(!(el instanceof HTMLSelectElement) || stage!=='paddock')return;
  const o=settings(),v=el.value;
  switch(el.name) {
    case 'team':o.driver=TEAMS.find(t=>t.id===v)!.drivers[0].code;break;
    case 'driver':o.driver=entryFor(v).driver.code;break;
    case 'event':quickTrack=Number(v);break;
    case 'laps':o.laps=Number(v);break;
    case 'difficulty':o.difficulty=Number(v);break;
    case 'tyre':if(v==='soft'||v==='medium'||v==='hard')o.setup.tyre=v;break;
    case 'wing':o.setup.wing=Number(v);break;
    case 'spring':o.setup.spring=Number(v);break;
  }
  paddock(el.name);
});
app.addEventListener('click',async ev=>{
  const btn=ev.target instanceof Element?ev.target.closest<HTMLButtonElement>('button[data-act]'):null;
  if(!btn)return;
  switch(btn.dataset.act) {
    case 'sound':
      try {await engine.toggle();btn.textContent=audioName();}
      catch {dialog('Audio non disponibile','<p>Questo browser non ha consentito la sintesi audio. Puoi continuare senza suono.</p>');}
      break;
    case 'help':help();break;case 'credits':credits();break;case 'close':closeDialog();break;
    case 'quick':case 'season':mode=btn.dataset.act;if(mode==='season' && !season)entry={...quick,setup:{...quick.setup}};paddock(mode);break;
    case 'start':start();break;case 'pit':if(!paused && race){race.togglePit();hud();}break;case 'pause':pause();break;
    case 'leave':document.querySelector('dialog')?.remove();paddock();break;case 'paddock':paddock();break;
    case 'standings':dialog('Classifica campionato',season?`<p>${season.rounds.length} / ${CALENDAR.length} tappe disputate.</p>${leaderboard(season)}`:'<p>La classifica si apre con il primo Gran Premio. Punteggio: 25–18–15–12–10–8–6–4–2–1.</p>');break;
    case 'reset':dialog('Nuovo campionato','<p>Azzerare i risultati salvati e scegliere un nuovo pilota?</p><button class="secondary" data-act="confirm-reset">Azzera i risultati</button>','Annulla');break;
    case 'confirm-reset':
      try {localStorage.removeItem(SAVE_KEY);storageWarning='';}
      catch {storageWarning='Non è stato possibile rimuovere il salvataggio dal dispositivo.';}
      season=undefined;entry={...quick,setup:{...quick.setup}};paddock();break;
  }
});
window.addEventListener('resize',()=>{if(renderer){renderer.resize();renderer.draw(1,STEP);}});
window.addEventListener('blur',pause);document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
paddock();
