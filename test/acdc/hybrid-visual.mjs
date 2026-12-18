import {hybridSnapshot} from './ha-adapter.mjs';

const stage=document.querySelector('#stage'), fallback=document.querySelector('#fallback');
const cardNames={ac:'acPv',dc:'mpptOutput',grid:'grid',battery:'battery'};
const roles={acPv:'acPv',grid:'grid',dcPv:'mpptOutput',battery:'battery',conversion:'inverterDc'};
const reverse=new Set(['ac-to-grid','battery-to-dc','ac-to-dc']);
const colors={acPv:'#f2c24e',grid:'#5ccbb3',dcPv:'#e7ad55',battery:'#6bb9f7',conversion:'#e7ad55'};
const card=k=>stage.querySelector('[data-card="'+k+'"]');
const path=k=>stage.querySelector('[data-line="'+k+'"]');
const unknown=(status)=>({valueW:null,direction:'unknown',status});
function coherent(items,policy){
  if(!['nowMs','maxAgeMs','maxSkewMs'].every(k=>Number.isFinite(policy[k])&&policy[k]>=0))return false;
  const valid=items.filter(m=>m.status!=='absent');
  if(!valid.every(m=>m.valueW!==null&&['timed','coherent'].includes(m.timing)&&m.times.length&&m.times.every(t=>t<=policy.nowMs&&policy.nowMs-t<=policy.maxAgeMs)))return false;
  const times=valid.flatMap(m=>m.times);
  return !times.length||Math.max(...times)-Math.min(...times)<=policy.maxSkewMs;
}
export function visualProjection(s,policy){
  if(s.mode!=='hybrid')return {mode:s.mode};
  const m=s.model.measurements, lines={...s.renderLines};
  for(const [k,r] of Object.entries(roles)){
    if(lines[k].valueW!==null&&!coherent([m[r]],policy))lines[k]=unknown('time_unverified');
  }
  const a=m.inverterAc,d=m.inverterDc;
  if(lines.conversion.valueW!==null&&(!coherent([a,d],policy)||Math.sign(a.valueW)!==Math.sign(d.valueW)))lines.conversion=unknown('conversion_unverified');
  const dcKeys=['dcPv','battery','conversion'];
  // No cross-source animation on temporally incoherent DC net readings.
  const active=dcKeys.filter(k=>lines[k].valueW!==null&&lines[k].valueW>0);
  const related=active.flatMap(k=>k==='conversion'?[m.inverterDc,m.inverterAc]:[m[roles[k]]]);
  if(related.length&&!coherent(related,policy))for(const k of active)lines[k]=unknown('time_mismatch');
  return {mode:'hybrid',measurements:m,house:s.model.acHome,lines};
}
const format=m=>m.valueW===null?'—':m.status==='absent'?'—':new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(Math.abs(m.valueW))+' W';
function show(el,m,label){
  el.dataset.w=m.valueW===null?'unknown':String(m.valueW);
  el.dataset.status=m.status;
  el.querySelector('.value').textContent=format(m);
  el.querySelector('.status').textContent=m.status==='absent'?'Nicht vorhanden':m.valueW===null?'Nicht verfügbar':label+(m.quality==='estimated'?' · berechnet':'');
}
function geometry(){
  if(stage.hidden)return;
  const s=stage.getBoundingClientRect();
  const box=el=>{const r=el.getBoundingClientRect();return {l:r.left-s.left,r:r.right-s.left,t:r.top-s.top,b:r.bottom-s.top,x:(r.left+r.right)/2-s.left,y:(r.top+r.bottom)/2-s.top}};
  const ac=box(card('ac')),dc=box(card('dc')),g=box(card('grid')),b=box(card('battery')),h=box(document.querySelector('#house'));
  const jy=Math.max(h.b+10,(dc.y+b.y)/2), jx=h.x;
  stage.querySelector('svg').setAttribute('viewBox','0 0 '+s.width+' '+s.height);
  const curve=(x,y,X,Y)=>'M '+x+' '+y+' C '+((x+X)/2)+' '+y+' '+((x+X)/2)+' '+Y+' '+X+' '+Y;
  const segments={acPv:curve(ac.r,ac.y,h.l,h.y-8),grid:curve(g.l,g.y,h.r,h.y-8),dcPv:curve(dc.r,dc.y,jx,jy),battery:curve(jx,jy,b.l,b.y),conversion:'M '+jx+' '+jy+' L '+jx+' '+h.b};
  for(const [k,v] of Object.entries(segments))path(k).setAttribute('d',v);
}
function applyLine(k,l){
  const el=path(k),active=l.valueW!==null&&l.valueW>0&&l.direction!=='unknown';
  const backwards=active&&reverse.has(l.direction);
  el.dataset.active=String(active);el.dataset.reverse=String(backwards);
  el.dataset.direction=l.direction;el.dataset.status=l.status;el.dataset.w=l.valueW===null?'unknown':String(l.valueW);
  el.dataset.quality=l.quality??'none';
  el.style.setProperty('--line-color',colors[k]);
  el.removeAttribute('marker-start');el.removeAttribute('marker-end');
  if(active)el.setAttribute(backwards?'marker-start':'marker-end','url(#arrow)');
}
window.renderCase=(args)=>{
  const s=hybridSnapshot({states:args.states},args.contract,args.legacy,args.policy);
  const v=visualProjection(s,args.policy);
  stage.hidden=v.mode!=='hybrid';fallback.hidden=!stage.hidden;
  if(stage.hidden){for(const k of Object.keys(roles))applyLine(k,unknown('not_hybrid'));return v.mode;}
  for(const [k,r] of Object.entries(cardNames)){
    const m=v.measurements[r];
    const label=k==='grid'?(m.valueW===0?'Kein Netzfluss':m.valueW>0?'Bezug':'Einspeisung'):k==='battery'?(m.valueW===0?'Ruhe':m.valueW>0?'Ladung':'Entladung'):(m.valueW===0?'Keine Erzeugung':'Erzeugung');
    show(card(k),m,label);
  }
  show(document.querySelector('#house'),v.house,'Verbrauch');
  for(const [k,l] of Object.entries(v.lines))applyLine(k,l);
  geometry();return v.mode;
};
window.addEventListener('resize',geometry);
window.prototypeReady=true;
