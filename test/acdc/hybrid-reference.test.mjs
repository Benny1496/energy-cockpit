import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import { hybridReference, normalizePower } from './hybrid-reference.mjs';

const data = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const config = Object.freeze({validatedAcBoundary:true,validatedDcBoundary:true,validatedMpptBoundary:true});
const policy = Object.freeze({nowMs:100000,maxAgeMs:20000,maxSkewMs:1000});
const sensor = (value,unit='W',extra={}) => ({kind:'sensor',value,unit,timestampTrusted:true,sampleAtMs:99000,...extra});
const input = w => Object.fromEntries(Object.entries(w).map(([k,v])=>[k,sensor(v)]));
const lookup = (r,k) => k==='pvCombinedInputReference'?r.pvCombined:k in r?r[k]:r.measurements[k];
const base = id => Object.assign({},data.originalCases.find(c=>c.id===id).inputW);
const seen = new Map();
const ids = (rows,prefix,num) => assert.deepEqual(rows.map(x=>x.id),Array.from({length:num},(_,i)=>prefix+String(i+1).padStart(2,'0')));
ids(data.originalCases,'L',15);
ids(data.originalQualityCases,'F',12);
ids(data.additionalCases,'Q',26);
function check(id,description,fn) {
  test(id+' '+description,t=>{
    assert.ok(!seen.has(id),'duplicate case');
    let n=0;
    const eq=(actual,expected,name)=>{n++;assert.strictEqual(actual,expected,name);};
    fn(eq);
    seen.set(id,n);
    t.diagnostic('assertions '+id+'='+n);
  });
}
for(const f of data.originalCases) check(f.id,f.description,eq=>{
  const r=hybridReference(input(f.inputW),config,policy);
  for(const [k,v] of Object.entries(f.expectedW)) eq(lookup(r,k).valueW,v,k);
  eq(r.dcUnallocated.valueW,f.inputW.dcResidual,'DC residual');
  eq(r.dcImbalance.valueW,0,'DC imbalance');
  eq(r.lines.conversion.valueW,Math.abs(f.inputW.inverterDc),'conversion magnitude');
  eq(r.lines.conversion.direction,f.inputW.inverterDc>0?'ac-to-dc':f.inputW.inverterDc<0?'dc-to-ac':'idle','conversion direction');
  eq(r.lines.battery.direction,f.inputW.battery>0?'dc-to-battery':f.inputW.battery<0?'battery-to-dc':'idle','battery direction');
  eq(r.lines.grid.direction,f.inputW.grid>0?'grid-to-ac':f.inputW.grid<0?'ac-to-grid':'idle','grid direction');
  eq(r.verifiedInverterLoss.valueW,null,'not verified loss');
  eq(r.sourceAttribution.valueW,null,'no claimed source attribution');
  if(f.inverterAcPhasesW) {
    const x=input(f.inputW);
    x.inverterAc={kind:'aggregate',parts:f.inverterAcPhasesW.map(v=>sensor(v))};
    eq(hybridReference(x,config,policy).measurements.inverterAc.valueW,f.inputW.inverterAc,'phase net');
  }
});
for(const f of data.originalQualityCases) check(f.id,f.note||f.variant||f.id,eq=>{
  const w=base(f.base);
  const x=input({...w,...f.override});
  if(f.id==='F06') {
    for(const v of f.variants) {
      x.grid=sensor(v);
      const r=hybridReference(x,config,policy);
      eq(r.measurements.grid.valueW,v===0?0:null,String(v));
      eq(r.lines.grid.direction,v===0?'idle':'unknown',String(v)+' direction');
    }
    return;
  }
  // F07 deliberately covers live power only. Historical energy is outside this package.
  if(f.id==='F07') for(const [k,v] of Object.entries(f.inputWithUnits)) {
    if(!k.startsWith('historical')) x[k]=sensor(v.value,v.unit);
  }
  if(f.id==='F08') for(const [k,v] of Object.entries(f.rawOverride)) x[k]=sensor(v,'W',{sign:f.normalizeSign[k]});
  if(f.id==='F10') x.inverterDc=sensor(w.inverterDc,'W',{sampleAtMs:95000});
  if(f.id==='F12') x.acHome=sensor(f.override.reportedHome);
  const r=hybridReference(x,config,policy);
  for(const [k,v] of Object.entries(f.expectedKnownW||{})) eq(lookup(r,k).valueW,v,k);
  for(const k of f.expectedUnknown||[]) eq(lookup(r,k).valueW,null,k);
  if(f.id==='F10') {
    eq(r.inverterDifference.status,'time_mismatch','mismatched');
    eq(r.lines.conversion.direction,'ac-to-dc','individually valid');
  }
  if(f.id==='F03') eq(r.lines.battery.direction,'unknown','no invented battery value');
  if(f.id==='F04') eq(r.lines.dcPv.direction,'unknown','unmeasured MPPT');
  if(f.id==='F05') eq(r.lines.dcPv.valueW,950,'MPPT surviving without Q');
  if(f.id==='F09') eq(r.verifiedInverterLoss.valueW,null,'no verified loss');
});
for(const f of data.additionalCases) check(f.id,f.description,eq=>{
  const r=hybridReference(f.readings,f.config,f.policy);
  for(const [path,value] of Object.entries(f.expected)) {
    const actual=path.split('.').reduce((object,key)=>object[key],r);
    eq(actual,value,path);
  }
});
// Additional independent safeguards (not counted as part of the 289 C assertions).
check('A01','numeric non-finite, boolean and partial input rejected',eq=>{
  for(const bad of [NaN,Infinity,-Infinity,true,false,'12 W','0x10','12,5','1e309']) {
    eq(normalizePower(sensor(bad),'grid',policy).valueW,null,String(bad));
  }
});
check('A02','unconfigured vs unavailable vs absent vs measured zero',eq=>{
  eq(normalizePower(undefined,'acPv',policy).status,'unconfigured','unconfigured');
  eq(normalizePower(sensor('unknown'),'acPv',policy).status,'unavailable','unavailable');
  eq(normalizePower({kind:'absent'},'acPv',policy).status,'absent','absent');
  const z=normalizePower(sensor(0),'acPv',policy);
  eq(z.status,'measured','zero status');eq(z.valueW,0,'zero value');
  eq(normalizePower({kind:'absent'},'grid',policy).status,'invalid_configuration','unsupported grid absence');
});
check('A03','split with impossible flag vs unproven missing direction',eq=>{
  const split=(negative)=>({kind:'split',positive:sensor(100),negative});
  eq(normalizePower(split({kind:'absent'}),'grid',policy).valueW,null,'unproven');
  eq(normalizePower(split({kind:'absent',impossible:true}),'grid',policy).valueW,100,'explicit');
  eq(normalizePower(split(sensor(-10)),'grid',policy).valueW,null,'negative split');
});
check('A04','independent house fallback when sensor unavailable',eq=>{
  const r=hybridReference({...input(base('L04')),acHome:sensor('unavailable')},{...config,independentHouse:true},policy);
  eq(r.acHome.valueW,1700,'house');
  eq(r.acHome.status,'calculated','calculated fallback');
  eq(r.houseDifference.valueW,null,'no comparison');
});
check('A05','valid independent measured house even with uncertain AC topology',eq=>{
  const r=hybridReference({...input(base('L04')),acHome:sensor(1690)},{...config,validatedAcBoundary:false,independentHouse:true},policy);
  eq(r.acHome.valueW,1690,'house measured');
  eq(r.houseCalculated.status,'boundary_unverified','boundary');
  eq(r.houseDifference.valueW,null,'no comparison');
});
check('A06','future or untrusted sample time cannot establish synchrony',eq=>{
  const r=hybridReference({...input(base('L04')),grid:sensor(0,'W',{sampleAtMs:100001})},config,policy);
  eq(r.measurements.grid.timing,'unverified','future time');
  eq(r.acHome.valueW,1700,'value');
  eq(r.acHome.timing,'unverified','derived freshness not verified');
});
check('A07','age and skew boundary exactly accepted; outside rejected',eq=>{
  eq(normalizePower(sensor(5,'W',{sampleAtMs:80000}),'grid',policy).status,'measured','age exactly at synthetic limit');
  eq(normalizePower(sensor(5,'W',{sampleAtMs:79999}),'grid',policy).status,'stale','age just over');
  const x=input(base('L04'));
  x.grid=sensor(0,'W',{sampleAtMs:98000});
  eq(hybridReference(x,config,policy).acHome.valueW,1700,'exact skew');
  x.grid=sensor(0,'W',{sampleAtMs:97999});
  eq(hybridReference(x,config,policy).acHome.status,'time_mismatch','over skew');
});
check('A08','no mutation and reproducible fresh snapshot',eq=>{
  const x=input(base('L04'));
  const before=JSON.stringify(x);
  const r1=hybridReference(x,config,policy);
  const r2=hybridReference(x,config,policy);
  eq(JSON.stringify(x),before,'input unchanged');
  eq(JSON.stringify(r1),JSON.stringify(r2),'deterministic');
  x.grid=sensor('unavailable');
  eq(hybridReference(x,config,policy).acHome.valueW,null,'failed sensor');
  x.grid=sensor(0);
  eq(hybridReference(x,config,policy).acHome.valueW,1700,'recovery');
});
check('A09','DC tile and line use separate quantities including pure DC export',eq=>{
  const r=hybridReference(input(base('L14')),config,policy);
  eq(r.measurements.dcPvInput.valueW,2000,'PV input');
  eq(r.lines.dcPv.valueW,1900,'PV bus output');
  eq(r.lines.battery.valueW,400,'charge');
  eq(r.lines.conversion.valueW,1500,'DC transfer');
  eq(r.lines.grid.valueW,500,'export');
  eq(r.acHome.valueW,850,'house');
  eq(r.sourceAttribution.valueW,null,'no exact attribution');
});
check('A10','MPPT unavailable does not hide known AC/DC net branches',eq=>{
  const r=hybridReference({...input(base('L04')),mpptOutput:{kind:'unconfigured'}},config,policy);
  eq(r.lines.dcPv.direction,'unknown','MPPT unavailable');
  eq(r.measurements.dcPvInput.valueW,1200,'input remains');
  eq(r.lines.battery.direction,'dc-to-battery','battery known');
  eq(r.lines.conversion.direction,'dc-to-ac','converter known');
  eq(r.acHome.valueW,1700,'house known');
});
after(()=>{
  const expected={L:[15,181],F:[12,48],Q:[26,60],A:[10,47]};
  for(const [prefix,[cases,assertions]] of Object.entries(expected)){
    const entries=[...seen].filter(([id])=>id.startsWith(prefix));
    assert.equal(entries.length,cases,prefix+' case count');
    assert.equal(entries.reduce((s,[,n])=>s+n,0),assertions,prefix+' assertion count');
  }
  assert.equal(seen.size,63,'all cases');
  console.log('EC-ACDC-003-A evidence: 63 cases, 336 assertions; L=181 F=48 Q=60 A=47');
});
