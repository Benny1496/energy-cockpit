// Isolated UI prototype. No HA connection, registrations in the product or service actions.
import {buildModel} from '../ec-heating-contract-001/contract.mjs';
import {detailAction,openNativeDetail} from '../ec-heating-contract-002/details.mjs';
import {periodWindow,selectedConsumption} from '../ec-heating-contract-002/periods.mjs';

const WD=globalThis.WD;
const names={heat_source:'Wärmeerzeuger',tank:'Tank',heating_circuit:'Heizkreis',hot_water:'Warmwasser',heater:'Heizstab',pv:'Photovoltaik'};
const labels={generator_temperature:'Kesseltemperatur',electric_power:'Leistung',status:'Status',level:'Füllstand',content:'Inhalt',free:'Frei',capacity:'Fassungsvermögen',height:'Füllhöhe',supply_temperature:'Vorlauf',return_temperature:'Rücklauf',pump_status:'Pumpe',pump_power:'Pumpenleistung',set_temperature:'Solltemperatur',pump_energy:'Pumpenenergie gesamt',volume:'Speichergröße',power:'Istleistung',set_power:'Sollleistung',generation:'Erzeugung',surplus:'Überschuss',heater_pv_power:'PV-Anteil Heizstab'};
const sourceNames={oil:'Ölheizung',gas:'Gasheizung',heat_pump:'Wärmepumpe'};
const colors={heat_source:'249,115,22',tank:'249,115,22',heating_circuit:'239,68,68',hot_water:'59,130,246',heater:'234,179,8',pv:'255,197,61',fuel:'249,115,22',electricity:'59,130,246',delivered_heat:'239,68,68',heater_energy:'234,179,8'};
const periodNames={today:'Heute',week:'Woche',month:'Monat',year:'Jahr'};
const valid=r=>r?.status==='valid';
const statusNames={missing:'Entität fehlt',unavailable:'Nicht verfügbar',invalid:'Ungültiger Wert',unconfigured:'Nicht konfiguriert',incomplete:'Unvollständige Statistik'};
const el=(tag,cls,txt)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(txt!==undefined)a.textContent=txt;return a;};
const valueText=r=>valid(r)?[typeof r.value==='number'?WD.nf(r.value,Number.isInteger(r.value)?0:1):({on:'An',off:'Aus'}[r.value]??r.value),r.unit].filter(Boolean).join(' '):'—';
const row=(label,r,key)=>{const e=el('div','reading');e.dataset.role=key;e.dataset.status=r.status;e.append(el('span','label',label),el('strong','value',valueText(r)));if(!valid(r))e.title=statusNames[r.status]||r.status;return e;};
const css=`
:host{display:block;box-sizing:border-box;color:var(--txt);font:14px/1.35 Inter,system-ui,sans-serif}
*,*::before,*::after{box-sizing:border-box} .shell{background:linear-gradient(145deg,var(--bg0),var(--bg1));border:1px solid var(--stroke);border-radius:20px;padding:16px;min-width:0}
h1,h2,h3,p{margin:0} h1{font-size:20px;margin:0 0 16px;overflow-wrap:anywhere} h2{font-size:15px;margin-bottom:10px} h3{font-size:13px;font-weight:650;margin-bottom:8px}
.grid,.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:10px}.tile{position:relative;min-width:0;border:1px solid rgba(var(--tint),.24);background:linear-gradient(145deg,rgba(var(--tint),.11),var(--panel));border-radius:14px;padding:13px;overflow-wrap:anywhere}
.reading{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:5px 0;border-top:1px solid rgba(var(--ov),.07);min-width:0}.label{color:rgb(var(--mut));font-size:12px;min-width:0}.value{font-size:14px;text-align:right;min-width:0;font-variant-numeric:tabular-nums;font-weight:700}
.visual{display:grid;place-items:center;margin:0 auto 8px;max-width:100%;height:112px}.visual img{width:64px;height:112px;object-fit:contain}.visual svg{width:112px;height:112px;display:block}.note{font-size:12px;color:rgb(var(--mut));margin-top:7px}.warning{font-size:12px;color:var(--txt);margin-top:6px;border-left:3px solid #f59e0b;padding:5px 7px}
.detail{position:absolute;inset:0;border:0;border-radius:inherit;background:transparent;cursor:pointer;color:inherit}.detail:focus-visible{outline:2px solid rgb(var(--tint));outline-offset:2px}.detail-indicator{position:absolute;right:13px;top:10px;color:rgb(var(--mut));font-size:18px}.tile.has-detail h2{padding-right:23px}
.links{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.link{border:1px solid var(--stroke);background:var(--panel);border-radius:8px;padding:5px 8px;font-size:12px;color:rgb(var(--mut));overflow-wrap:anywhere;max-width:100%}
.stats{margin-top:18px}.periods{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border:1px solid var(--stroke);border-radius:12px;background:var(--panel);margin-bottom:10px}.periods button{flex:1 1 54px;min-width:0;font:inherit;color:rgb(var(--mut));border:0;background:transparent;padding:7px 4px;cursor:pointer;border-radius:8px}.periods button[aria-pressed=true]{color:var(--txt);background:rgba(var(--ov),.14);font-weight:750}.periods button:focus-visible{outline:2px solid #60a5fa}
.measure{font-size:24px;font-weight:750;line-height:1.15;font-variant-numeric:tabular-nums}.bars{height:56px;display:flex;align-items:end;gap:4px;margin-top:12px}.bar{min-width:0;flex:1;border-radius:3px 3px 0 0;background:rgba(var(--tint),.75)}.bar[data-value="0"]{height:1px!important}.bar-caption{display:flex;justify-content:space-between;gap:6px;color:rgb(var(--mut));font-size:10px;margin-top:4px}.empty{color:rgb(var(--mut));padding:10px 0}
@media(max-width:500px){.shell{padding:10px;border-radius:14px}h1{font-size:18px;margin-bottom:12px}.grid,.stats-grid{gap:8px}.tile{padding:11px}}
`;
export class HeatingPreview extends HTMLElement{
  constructor(){super();this.attachShadow({mode:'open'});this.period='today';}
  update(input){this.input=input;this.render();}
  render(){
    const {config,states,hass,now,zone,history={},trends={},preview=false}=this.input;
    WD.setLocale(hass,config);WD.applyTheme(this,config,hass);
    const model=buildModel(config,states),root=this.shadowRoot;
    root.replaceChildren(el('style','',WD.themeCss()+css));
    const box=el('section','shell');box.append(el('h1','',config.title||'Heizung'));root.append(box);
    const grid=el('div','grid');box.append(grid);
    const titleFor=k=>k==='heat_source'?(sourceNames[model.groups[k]?.kind]||names[k]):k==='tank'?(config.heat_source.kind==='oil'?'Öltank':'Gastank'):names[k];
    for(const k of ['heat_source','tank','heating_circuit','hot_water','heater','pv']){
      const g=model.groups[k];if(!g)continue;
      const tile=el('article','tile');tile.dataset.group=k;tile.style.setProperty('--tint',colors[k]);tile.append(el('h2','',titleFor(k)));
      if(k==='heat_source'&&g.kind==='oil'){
        const v=el('div','visual'),img=el('img');img.src=new URL('./boiler.svg',import.meta.url).href;img.alt='Ölheizung – Symbol';v.append(img);tile.append(v);
      }
      if(k==='tank'){
        const r=g.values.level,hasLevel=valid(r),v=el('div','visual');
        v.dataset.level=hasLevel?String(r.value):'unknown';
        v.innerHTML=WD.donut({glass:true,pct:false,seg:hasLevel?[{v:r.value,rgb:colors.tank},{v:100-r.value,rgb:'100,116,139'}]:[],center:hasLevel?WD.nf(r.value,Number.isInteger(r.value)?0:1):'—',unit:hasLevel?'%':'',label:hasLevel?'Füllstand '+valueText(r):'Füllstand unbekannt'});
        tile.append(v);
      }
      for(const [role,r] of Object.entries(g.values||{}))tile.append(row(labels[role]||role,r,role));
      for(const [i,t] of (g.temperatures||[]).entries())tile.append(row(t.name||'Temperatur '+(i+1),t.reading,'temperature_'+i));
      if(g.warning)tile.append(el('p','warning','Tankwerte widersprüchlich'));
      if(k==='heater'&&Object.keys(g.energy||{}).length===0&&!Object.keys(g.values||{}).length)continue;
      if(k==='heater'&&g.energy?.total)tile.append(row('Energie gesamt',g.energy.total,'energy_total'));
      if(!preview&&detailAction(config,model,k,states)){
        tile.classList.add('has-detail');const indicator=el('span','detail-indicator','↗');indicator.setAttribute('aria-hidden','true');tile.append(indicator);
        const b=el('button','detail');b.type='button';b.setAttribute('aria-label',titleFor(k)+' – Details öffnen');
        b.addEventListener('click',e=>openNativeDetail({config,model,group:k,states,preview,interaction:e.detail===0?'keyboard':'click',dispatcher:a=>WD.doAction(this,hass,a,null)}));tile.append(b);
      }
      grid.append(tile);
    }
    if(model.edges.length){const links=el('div','links');links.setAttribute('aria-label','Schematische Verbindungen, keine aktive Flussmessung');
      for(const edge of model.edges){const l=el('span','link',titleFor(edge.from)+' → '+titleFor(edge.to));l.dataset.edge=edge.type;l.dataset.active=String(edge.active);links.append(l);}box.append(links);}
    const series=[];
    for(const [k,g] of Object.entries(model.groups.consumption||{})){const kind=k==='fuel'?(config.heat_source.kind==='oil'?'oil':config.heat_source.supply==='tank'?'gas_tank_fuel':'gas'):'energy';series.push([k,{fuel:'Brennstoffverbrauch',electricity:'Heizungsstrom',delivered_heat:'Gelieferte Wärme'}[k],config.consumption[k],kind]);}
    if(Object.keys(model.groups.heater?.energy||{}).length)series.push(['heater_energy','Heizstabenergie',config.heater.energy,'energy']);
    if(series.length){
      const stats=el('section','stats');stats.append(el('h2','','Verbrauch'));
      const selector=el('div','periods');selector.setAttribute('role','group');selector.setAttribute('aria-label','Verbrauchszeitraum');
      for(const [k,label] of Object.entries(periodNames)){const b=el('button','',label);b.type='button';b.dataset.period=k;b.setAttribute('aria-pressed',String(k===this.period));b.onclick=()=>{this.period=k;this.render();this.shadowRoot.querySelector('[data-period="'+k+'"]').focus();};selector.append(b);}
      stats.append(selector);const sg=el('div','stats-grid');const window=periodWindow(this.period,now,zone);
      for(const [k,title,cfg,kind] of series){
        const r=selectedConsumption({config:cfg,states,kind,window,history:history[k]});
        const t=el('article','tile');t.dataset.series=k;t.dataset.status=r.status;t.style.setProperty('--tint',colors[k]);t.append(el('h3','',title),el('div','measure',valueText(r)));
        if(!valid(r))t.append(el('p','note',statusNames[r.status]||r.status));
        if(valid(r)){const trend=trends[k]?.[this.period];if(trend?.unit===r.unit&&Array.isArray(trend.values)&&trend.values.length&&trend.values.every(n=>Number.isFinite(n)&&n>=0)){
          const bars=el('div','bars');bars.setAttribute('role','img');bars.setAttribute('aria-label',trend.values.map(n=>WD.nf(n,1)+' '+r.unit).join(', '));
          const max=Math.max(1,...trend.values);for(const n of trend.values){const bar=el('span','bar');bar.dataset.value=String(n);bar.style.height=(n/max*100)+'%';bar.title=WD.nf(n,1)+' '+r.unit;bars.append(bar);}t.append(bars);const cap=el('p','note','Historie · '+r.unit);t.append(cap);
        }}
        sg.append(t);
      }
      stats.append(sg);box.append(stats);
    }
    if(!Object.keys(model.groups).length)box.append(el('p','empty','Keine Heizungswerte konfiguriert.'));
  }
}
customElements.define('ec-heating-preview',HeatingPreview);
