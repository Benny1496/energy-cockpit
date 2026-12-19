/* Isolierter A/B-Nachweis: keine Änderung von Produktwerten oder Sollzahlen. */
import fs from 'node:fs';
import path from 'node:path';

const root=process.argv[2];
const targets=[['flow-3d',78],['stats-fit',7]];
const sha={main:'4db2116d104c9e719bfab6a6a0dd9997ff4ec7b9',hybrid:'14e54ceb239cd3cd04a2f3d1da3e7b5966b9a1d9'};
const read=(v,n)=>fs.readFileSync(path.join(root,v,n),'utf8');
const json=(v,n)=>JSON.parse(read(v,n));
const assert=(x,msg)=>{if(!x)throw Error(msg);};
const sorted=a=>JSON.stringify([...a].sort());
const expectedIds=targets.map(x=>x[0]);

function verified(v){
  const r=json(v,'browser-report.json'),s=json(v,'ci-summary.json'),inv=json(v,'inventory-report.json');
  const rc=Number(read(v,'browser-exit.txt').trim());
  assert(r.sourceSha===sha[v]&&inv.sourceSha===sha[v]&&r.harnessSha===process.env.GITHUB_SHA&&r.runId===process.env.GITHUB_RUN_ID&&r.attempt===process.env.GITHUB_RUN_ATTEMPT,'Wrong source/run identity: '+v);
  assert(r.fontMode==='system'&&inv.fontMode==='system'&&s.profile==='system'&&r.retries===0&&!r.harnessError&&!r.cleanupError,'Invalid harness evidence: '+v);
  assert(r.expected===2&&r.cases.length===2&&sorted(r.selection)===sorted(expectedIds)&&sorted(s.selection)===sorted(expectedIds)&&sorted(inv.selected)===sorted(expectedIds),'Wrong selection: '+v);
  assert(s.expected===85&&s.invalid===0&&s.ok+s.failed===85&&rc===(s.failed?1:0)&&r.success===(s.failed===0),'Wrong aggregate counts: '+v);
  assert(read(v,'source-preflight.txt')===''&&read(v,'source-postflight.txt')==='','Dirty checkout: '+v);
  const cases=targets.map(([id,n])=>{
    const row=r.cases.find(x=>x.id===id);
    assert(row&&JSON.stringify(row)===JSON.stringify(json(v,id+'-report.json')),'Missing/mismatched case: '+v+' '+id);
    assert(row.expectedAssertions===n&&row.assertions.ok+row.assertions.failed===n&&row.fontRegistration.status==='system-profile','Wrong case counts/font: '+v+' '+id);
    assert(row.status===(row.assertions.failed?'ASSERTION_FAILURE':'PASS')&&!row.error&&!row.pageErrors.length&&!row.requestErrors.length,'Case is not a clean functional result: '+v+' '+id);
    const failed=row.resultText.split(/\r?\n/).map(x=>x.trim()).filter(x=>/^(?:FAIL|FEHLER)\s+(?!\d+$).+/.test(x));
    assert(failed.length===row.assertions.failed,'Cannot account for every failed assertion: '+v+' '+id);
    return {id,checks:n,passed:row.assertions.ok,failed:row.assertions.failed,failures:failed,viewport:row.viewport,browserClock:row.browserClock};
  });
  assert(cases.reduce((n,x)=>n+x.failed,0)===s.failed,'Wrong failed count: '+v);
  return {sourceSha:sha[v],browser:r.browser,node:r.node,playwright:r.playwright,locale:r.locale,timezone:r.timezone,fontMode:r.fontMode,checks:s.expected,passed:s.ok,failed:s.failed,cases};
}

const summary={runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,harnessSha:process.env.GITHUB_SHA,success:false};
try{
  const main=verified('main'),hybrid=verified('hybrid');
  for(const key of ['browser','node','playwright','locale','timezone','fontMode'])assert(main[key]===hybrid[key],'Different environment: '+key);
  summary.main=main;summary.hybrid=hybrid;
  summary.comparisons=targets.map(([id])=>{
    const a=main.cases.find(x=>x.id===id),b=hybrid.cases.find(x=>x.id===id);
    assert(JSON.stringify(a.viewport)===JSON.stringify(b.viewport),'Different viewport: '+id);
    for(const k of ['year','month','day','zone'])assert(a.browserClock?.[k]===b.browserClock?.[k],'Different clock date/zone: '+id);
    const remaining=[...a.failures],onlyHybrid=[];
    for(const f of b.failures){const i=remaining.indexOf(f);if(i>=0)remaining.splice(i,1);else onlyHybrid.push(f);}
    return {id,mainFailed:a.failed,hybridFailed:b.failed,exactMatch:remaining.length===0&&onlyHybrid.length===0,onlyMain:remaining,onlyHybrid};
  });
  summary.success=summary.comparisons.every(x=>x.onlyHybrid.length===0);
  summary.classification=summary.success?'no-new-system-font-failure':'difference-requires-review';
}catch(e){summary.error=String(e.stack||e);}
fs.writeFileSync(path.join(root,'ab-comparison.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
if(!summary.success)process.exitCode=1;
