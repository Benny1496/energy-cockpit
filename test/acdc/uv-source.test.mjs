import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {hybridSnapshot} from './ha-adapter.mjs';
const data=JSON.parse(readFileSync(new URL('./uv-cases.json',import.meta.url),'utf8'));
const get=(o,p)=>{
  if(p.startsWith('issueCodes.'))return o.issues.some(i=>i.code===p.slice(11));
  if(p.startsWith('dependency.'))return o.dependencies.includes(p.slice(11));
  if(p.startsWith('estimated.'))return o.model?.measurements[p.slice(10)]?.quality==='estimated';
  return p.split('.').reduce((v,k)=>v?.[k],o);
};
for(const c of data.cases)test(c.id+' '+c.description,t=>{
  let n=0;
  for(const v of c.variants){
    const args=structuredClone(data.baseline);
    Object.assign(args.contract,v.contract);
    Object.assign(args.contract.roles,v.roles);
    for(const [id,value] of Object.entries(v.states??{})){
      if(value===null)delete args.states[id];else args.states[id]=value;
    }
    if(v.policy)args.policy=v.policy;
    const before=JSON.stringify(args);
    const run=()=>hybridSnapshot({states:args.states},args.contract,args.legacy,args.policy);
    const actual=run();
    for(const [key,value] of Object.entries(v.expect)){assert.deepStrictEqual(get(actual,key),value,c.id+' '+key);n++;}
    assert.equal(JSON.stringify(args),before,'input immutability');n++;
    assert.deepStrictEqual(run(),actual,'deterministic output');n++;
  }
  t.diagnostic('uv-assertions '+c.id+'='+n);
});
