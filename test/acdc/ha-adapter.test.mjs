import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import { hybridSnapshot } from './ha-adapter.mjs';

const load = name => JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const original=load('./fixtures.json').originalCases;
const cases=load('./adapter-cases.json').cases;
const expectedCounts=Object.freeze({L:[15,180],B:[57,279]});
const entity=r=>'sensor.ec_'+r.toLowerCase();
const fakeState=v=>({state:String(v),attributes:{unit_of_measurement:'W',device_class:'power'},last_reported:new Date(99000).toISOString(),last_updated:new Date(99000).toISOString(),last_changed:new Date(1000).toISOString()});
const defaultPolicy=Object.freeze({nowMs:100000,maxAgeMs:20000,maxSkewMs:1000});
const seen=new Map();
assert.deepEqual(original.map(x=>x.id),Array.from({length:15},(_,i)=>'L'+String(i+1).padStart(2,'0')));
assert.deepEqual(cases.map(x=>x.id),Array.from({length:57},(_,i)=>'B'+String(i+1).padStart(2,'0')));
const pathValue=(obj,path)=>path.split('.').reduce((o,k)=>o?.[k],obj);
const direction=(v,positive,negative)=>v===0?'idle':v>0?positive:negative;
function createContext(f={}) {
  const base=original.find(x=>x.id===(f.baseId||'L04'));
  assert.ok(base,'known operational fixture');
  const roles=Object.fromEntries(Object.keys(base.inputW).map(r=>[r,{kind:'sensor',entity:entity(r),sign:1}]));
  Object.assign(roles,f.roles||{});
  const contract={enabled:true,view:'normal',gridConnection:'home',acBoundaryConfirmed:true,dcBusConfirmed:true,mpptBoundaryConfirmed:true,pvReference:'input',roles,...f.contract};
  const states=Object.fromEntries(Object.entries(base.inputW).map(([k,v])=>[entity(k),fakeState(v)]));
  for(const [id,value] of Object.entries(f.states||{})) {
    if(value===null) delete states[id];else states[id]=value;
  }
  return {hass:{states},contract,legacy:f.legacy||{},policy:Object.hasOwn(f,'policy')?f.policy:defaultPolicy};
}
function execute(id,description,variant,expect){
  test(id+' '+description,t=>{
    const args=createContext(variant);
    const beforeHass=JSON.stringify(args.hass);
    const beforeContract=JSON.stringify({contract:args.contract,legacy:args.legacy,policy:args.policy});
    const result=hybridSnapshot(args.hass,args.contract,args.legacy,args.policy);
    const observed={...result,dependencyCount:result.dependencies.length};
    let n=0;
    for(const [path,value] of Object.entries(expect)){
      assert.deepEqual(pathValue(observed,path),value,path);n++;
    }
    assert.equal(JSON.stringify(args.hass),beforeHass,'HA state input is unchanged');n++;
    assert.equal(JSON.stringify({contract:args.contract,legacy:args.legacy,policy:args.policy}),beforeContract,'configuration is unchanged');n++;
    seen.set(id,n);t.diagnostic('adapter-assertions '+id+'='+n);
  });
}
for(const f of original){
  const w=f.inputW, exp=f.expectedW;
  execute('L'+f.id.slice(1),f.description,{baseId:f.id},{
    'model.acHome.valueW':exp.acHome,
    'model.pvCombined.valueW':exp.pvCombinedInputReference,
    'model.mpptDifference.valueW':exp.mpptDifference,
    'model.inverterDifference.valueW':exp.inverterDifference,
    'model.dcUnallocated.valueW':w.dcResidual,
    'model.measurements.battery.valueW':w.battery,
    'model.measurements.mpptOutput.valueW':w.mpptOutput,
    'renderLines.conversion.direction':direction(w.inverterDc,'ac-to-dc','dc-to-ac'),
    'renderLines.battery.direction':direction(w.battery,'dc-to-battery','battery-to-dc'),
    'renderLines.grid.direction':direction(w.grid,'grid-to-ac','ac-to-grid')
  });
}
for(const f of cases) execute(f.id,f.description,f,f.expected);
after(()=>{
  for(const [prefix,[count,sum]] of Object.entries(expectedCounts)){
    const group=[...seen].filter(([id])=>id.startsWith(prefix));
    assert.equal(group.length,count,prefix+' case count');
    assert.equal(group.reduce((n,[,v])=>n+v,0),sum,prefix+' assertion count');
  }
  assert.equal(seen.size,72);
});
