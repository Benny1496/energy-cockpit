import './hybrid-visual.mjs';
import {hybridSnapshot} from './ha-adapter.mjs';
import {visualProjection} from './hybrid-visual.mjs';
const D3=globalThis.WD.D3,stage=document.querySelector('#stage'),house=document.querySelector('#house');
const oldRender=window.renderCase;
const tile=k=>document.querySelector('[data-card="'+k+'"]');
const segment=k=>stage.querySelector('[data-line="'+k+'"]');
// Reuse original drawing variables and animation classes without injecting the product layout CSS.
const original=document.createElement('style');original.textContent=D3.css.split('\n').filter(l=>l.startsWith('.s3d{')||l.startsWith('.d3-')||l.startsWith('@keyframes d3')||l.startsWith('.anim-off')).join('\n');document.head.append(original);
function asset(el,markup){const holder=el.querySelector('.asset');if(markup)D3.draw(holder,markup);else holder.replaceChildren();holder.dataset.available=String(!!markup);}
function geometry(){
 if(stage.hidden)return;
 const s=stage.getBoundingClientRect();
 const box=el=>{const r=el.getBoundingClientRect();return {l:r.left-s.left,r:r.right-s.left,t:r.top-s.top,b:r.bottom-s.top,x:(r.left+r.right)/2-s.left,y:(r.top+r.bottom)/2-s.top,w:r.width,h:r.height};};
 const ac=box(tile('ac')),dc=box(tile('dc')),g=box(tile('grid')),b=box(tile('battery')),h=box(house);
 const icon=house.querySelector('.asset svg'), ring=house.querySelector('[data-neutral-ring]');
 // Actual house ring geometry, as in flow-card.js, not a fictional converter node.
 const hr=icon&&ring?box(icon):null,rr=ring?box(ring):null;
 const cx=rr?rr.x:h.x,cy=rr?rr.y:h.y,rx=rr?rr.w/2:Math.max(h.w/2-2,1),ry=rr?rr.h/2:Math.max(h.h/2-2,1);
 const junction={x:cx,y:Math.max(cy+ry+10,(dc.y+b.y)/2)};
 const curve=(x,y,X,Y)=>'M '+x+' '+y+' C '+((x+X)/2)+' '+y+' '+((x+X)/2)+' '+Y+' '+X+' '+Y;
 const paths={acPv:curve(ac.r,ac.y,cx-rx,cy),grid:curve(g.l,g.y,cx+rx,cy),dcPv:curve(dc.r,dc.y,junction.x,junction.y),battery:curve(junction.x,junction.y,b.l,b.y),conversion:'M '+junction.x+' '+junction.y+' L '+cx+' '+(cy+ry)};
 for(const [k,d] of Object.entries(paths))segment(k).setAttribute('d',d);
 stage.querySelector('#routes').setAttribute('viewBox','0 0 '+s.width+' '+s.height);
 stage.dataset.ring=rr?'original-neutral':'unavailable';
}
window.renderCase=args=>{
 const mode=oldRender(args);
 if(mode!=='hybrid'){for(const k of ['ac','dc','grid','battery'])asset(tile(k),null);asset(house,null);tile('battery').querySelector('.soc').hidden=true;stage.dataset.ring='unavailable';return mode;}
 const v=visualProjection(hybridSnapshot({states:args.states},args.contract,args.legacy,args.policy),args.policy);
 const m=v.measurements;
 const active=k=>v.lines[k].valueW!==null&&v.lines[k].valueW>0;
 for(const [k,l] of Object.entries({ac:'acPv',dc:'dcPv',grid:'grid',battery:'battery'}))tile(k).dataset.flow=String(active(l));
 const labels={ac:'PV AC',dc:'PV DC',grid:'Stromnetz',battery:'Akku',house:'Haus'};
 const w=x=>x.valueW!==null&&x.status!=='absent';
 const solar=(k,reading,key,peak)=>asset(tile(k),w(reading)?D3.solar([active(key)?reading.valueW:0],'c'+k,false,peak,labels[k]):null);
 solar('ac',m.acPv,'acPv',18810);solar('dc',m.mpptOutput,'dcPv',1200);
 const gridColor=m.grid.valueW>0?'#ff5c7a':'#34d399';tile('grid').style.setProperty('--accent',gridColor);
 asset(tile('grid'),w(m.grid)?D3.meter(active('grid')?m.grid.valueW:0,'cgrid',false,active('grid')?Math.abs(m.grid.valueW)+' W':'',labels.grid):null);
 const soc=args.presentation?.soc,validSoc=Number.isFinite(soc)&&soc>=0&&soc<=100;
 const socEl=tile('battery').querySelector('.soc');
 socEl.hidden=!validSoc||m.battery.status==='absent';socEl.textContent=socEl.hidden?'':'Ladestand '+new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(soc)+' %';
 tile('battery').dataset.soc=socEl.hidden?'unknown':String(soc);
 tile('battery').style.setProperty('--accent',m.battery.valueW>0?'#38bdf8':'#60a5fa');
 asset(tile('battery'),validSoc&&w(m.battery)?D3.stack([soc],active('battery')?m.battery.valueW:0,'cbattery',false,labels.battery):null);
 asset(house,w(v.house)?D3.house(v.house.valueW,{pv:0,bat:0,imp:0},'chouse','classic',false,labels.house):null);
 const ring=house.querySelector('.asset polyline');if(ring){ring.dataset.neutralRing='true';ring.style.stroke='#7d93ad';}
 geometry();return mode;
};
window.addEventListener('resize',geometry);
window.cockpitPrototypeReady=true;
