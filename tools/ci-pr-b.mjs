// Separate GitHub-only regression check of the unchanged PR candidate.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const [sourceArg,baselineArg,outArg]=process.argv.slice(2);
const source=path.resolve(sourceArg),baseline=path.resolve(baselineArg),out=path.resolve(outArg);
const candidate='af00ce737c7493f9e777ab09186e4872bf8fe438',run=process.env.EC_REFERENCE_RUN,attempt=process.env.EC_REFERENCE_ATTEMPT;
if(run!=='49874492471'||attempt!=='1')throw Error('Missing new reference run identity');
const env={...process.env,GITHUB_SHA:candidate,GITHUB_RUN_ID:run,GITHUB_RUN_ATTEMPT:attempt,EC_SOURCE_DIR:source};
const manifestPath=path.join(source,'tools/browser-ci/browser-test-manifest.json');
const m=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
const cli=path.join(source,'tools/browser-tests.mjs'),agg=path.join(source,'tools/browser-ci/ci-full-acceptance.mjs');
const suffix='-'+run+'-attempt-'+attempt;
const partName=p=>'browser-ci-'+p+suffix;
const tests=[];
const check=(v,msg)=>{if(!v)throw Error(msg);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const readJSON=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const writeJSON=(p,v)=>fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const list=(dir,prefix='')=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
 const rel=prefix+x.name;check(!x.isSymbolicLink(),'Unexpected symlink '+rel);
 return x.isDirectory()?list(path.join(dir,x.name),rel+'/'):[rel];
}).sort();
const snapshot=dir=>Object.fromEntries(list(dir).map(n=>[n,hash(fs.readFileSync(path.join(dir,n)))]));
const sums=dir=>fs.writeFileSync(path.join(dir,'SHA256SUMS'),list(dir).filter(n=>n!=='SHA256SUMS').map(n=>hash(fs.readFileSync(path.join(dir,n)))+'  ./'+n).join('\n')+'\n');
const runNode=(name,args,overrides={})=>{
 const result=spawnSync(process.execPath,args,{env:{...env,...overrides},encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024});
 fs.writeFileSync(path.join(out,name+'.log'),(result.stdout||'')+(result.stderr||'')+(result.error?String(result.error):''));
 check(!result.error&&result.signal===null&&Number.isInteger(result.status),'Process failed technically: '+name);
 return {status:result.status,text:(result.stdout||'')+(result.stderr||'')};
};
const test=async(name,fn)=>{
 try{const detail=await fn();tests.push({name,pass:true,detail});}
 catch(e){tests.push({name,pass:false,error:String(e.stack||e)});}
 console.log(JSON.stringify(tests.at(-1)));
};
fs.mkdirSync(out,{recursive:true});
const git=(...args)=>{const r=spawnSync('git',['-C',source,...args],{encoding:'utf8'});check(r.status===0,'Git failure '+args.join(' '));return r.stdout.trim();};
check(git('rev-parse','HEAD')===candidate&&!git('status','--porcelain'),'Wrong or dirty candidate');
check(m.nominalChecks===1874&&m.nodeTests===58&&m.cases.length===122&&m.fullParts.length===13,'Manifest scope mismatch');
const expectedDirs=[...m.fullParts.map(p=>partName(p.id)),partName('system')].sort();
check(JSON.stringify(fs.readdirSync(baseline).sort())===JSON.stringify(expectedDirs),'Original artifact set mismatch');
const original=snapshot(baseline);
const acceptancePath=path.join(out,'reference-acceptance','full-acceptance.json');
check(hash(fs.readFileSync(acceptancePath))==='0cbd872df8df64d011a6f435e59c36bd3147263d95e845ecfadba9b7c07c58c2','Reference acceptance hash mismatch');
const authentic=readJSON(acceptancePath);
writeJSON(path.join(out,'original-artifact-hashes.json'),original);
const aggregate=(name,dir)=>{
 const resultDir=path.join(out,name);fs.mkdirSync(resultDir,{recursive:true});
 const r=runNode(name,[agg,manifestPath,dir,resultDir,source]);
 return {status:r.status,report:readJSON(path.join(resultDir,'full-acceptance.json'))};
};
await test('baseline-positive',()=>{
 const r=aggregate('baseline-positive',baseline);
 check(r.status===0&&r.report.success&&r.report.errors.length===0&&r.report.actual===1874&&r.report.uniqueScenarios===122&&r.report.nodeTests===58&&r.report.system?.actual===102&&r.report.system.passed===98&&r.report.system.failed===4,'Original evidence not accepted');
 check(JSON.stringify(r.report)===JSON.stringify(authentic),'Recomputed acceptance differs from authentic report');
 return {exit:r.status,checks:r.report.actual,system:r.report.system};
});
const negative=async(name,change,reason)=>{
 await test(name,()=>{
  const copy=fs.mkdtempSync(path.join(path.dirname(out),'ec-evidence-copy-'));
  try{
   fs.cpSync(baseline,copy,{recursive:true});
   const target=change(copy);
   const r=aggregate(name,copy);
   check(r.status===1&&r.report.success===false&&r.report.errors.some(e=>e.includes(reason)),'Expected rejection absent: '+JSON.stringify(r));
   return {exit:r.status,mutation:target,expectedReason:reason,errors:r.report.errors};
  }finally{fs.rmSync(copy,{recursive:true,force:true});}
 });
};
const pdir=(copy,p='S1-1')=>path.join(copy,partName(p));
const alterJSON=(dir,file,fn)=>{const p=path.join(dir,file),v=readJSON(p);fn(v);writeJSON(p,v);};
await negative('wrong-checksum',copy=>{
 const d=pdir(copy);fs.appendFileSync(path.join(d,'browser.log'),'\nchanged copy only\n');return 'browser.log changed; checksums untouched';
},'Checksum mismatch browser.log');
await negative('missing-report',copy=>{
 const d=pdir(copy),r=readJSON(path.join(d,'browser-report.json')),n=r.cases[0].id+'-report.json';
 fs.unlinkSync(path.join(d,n));sums(d);return n+' removed, checksum list rebuilt';
},'ENOENT');
await negative('wrong-assertion-count',copy=>{
 const d=pdir(copy),r=readJSON(path.join(d,'browser-report.json')),x=r.cases[0];
 x.expectedAssertions++;x.assertions.ok++;writeJSON(path.join(d,'browser-report.json'),r);writeJSON(path.join(d,x.id+'-report.json'),x);sums(d);
 return x.id+' count +1 in aggregate and individual, checksums rebuilt';
},'Case integrity or count');
await negative('wrong-run-id',copy=>{
 const d=pdir(copy);alterJSON(d,'browser-report.json',r=>r.runId='1');sums(d);return 'Run ID changed, checksums rebuilt';
},'Run identity or failure');
await negative('wrong-attempt',copy=>{
 const d=pdir(copy);alterJSON(d,'browser-report.json',r=>r.attempt='99');sums(d);return 'Run attempt changed, checksums rebuilt';
},'Run identity or failure');
await negative('wrong-source-sha',copy=>{
 const d=pdir(copy);alterJSON(d,'browser-report.json',r=>r.sourceSha='0'.repeat(40));sums(d);return 'Source SHA changed, checksums rebuilt';
},'Run identity or failure');
await negative('missing-part',copy=>{
 fs.rmSync(pdir(copy),{recursive:true});return 'S1-1 artifact removed';
},'Artifact set mismatch');
await negative('system-technical-failure',copy=>{
 const d=pdir(copy,'system'),r=readJSON(path.join(d,'browser-report.json')),x=r.cases[0];
 x.status='RESULT_TIMEOUT';x.error='Synthetic timeout in copied report';writeJSON(path.join(d,'browser-report.json'),r);writeJSON(path.join(d,x.id+'-report.json'),x);sums(d);return 'System case timeout, matching report copies and rebuilt checksums';
},'Case integrity or count');
await negative('system-false-success-exit',copy=>{
 const d=pdir(copy,'system'),p=path.join(d,'exit-codes.tsv'),s=fs.readFileSync(p,'utf8');check(s.includes('browser\t1'),'Expected advisory exit1');
 fs.writeFileSync(p,s.replace('browser\t1','browser\t0'));sums(d);return 'Advisory exit falsely set to zero';
},'Exit codes');
await negative('wrong-inventory-hash',copy=>{
 const d=pdir(copy);alterJSON(d,'inventory-report.json',r=>r.files[0].sha256='0'.repeat(64));sums(d);return 'Inventory hash changed, checksums rebuilt';
},'Inventory');
await negative('wrong-node-count',copy=>{
 const d=pdir(copy);alterJSON(d,'node-count.log',r=>{r.tests=57;r.pass=57;});sums(d);return 'Node count reduced to 57, checksums rebuilt';
},'Node count');
const {selectCases}=await import(pathToFileURL(path.join(source,'tools/browser-ci/ci-manifest.mjs')).href);
const {inventory}=await import(pathToFileURL(path.join(source,'tools/browser-ci/ci-inventory.mjs')).href);
const originalEnv=process.env.GITHUB_SHA;process.env.GITHUB_SHA=candidate;
try{
 await test('selector-all-positive',async()=>{
  const dir=path.join(out,'selector-all');fs.mkdirSync(dir);
  const x=await selectCases(source,dir,['--all']);check(x.cases.length===122&&x.cases.reduce((n,c)=>n+c.expectedAssertions,0)===1874,'Wrong all selection');return {scenarios:x.cases.length,checks:1874};
 });
 await test('selector-empty-rejected',async()=>{
  let error;try{await selectCases(source,out,[]);}catch(e){error=String(e);}
  check(error?.includes('Explicit selection required'),'Empty selector accepted');return error;
 });
 await test('selector-empty-prefix-rejected',async()=>{
  const dir=path.join(out,'empty-prefix');fs.mkdirSync(dir);
  let error,selection;try{selection=await selectCases(source,dir,['']);}catch(e){error=String(e);}
  check(error?.includes('Empty filename prefix'),'Explicit empty prefix accepted '+(selection?.cases.length||0)+' scenarios');
  return error;
 });
 for(const [name,mutate] of [['inventory-missing-page',x=>x.files.pop()],['inventory-extra-page',x=>x.files.push({path:'test/nonexistent-ec-ci-pr-b.html'})]]){
  await test(name,()=>{
   const copy=structuredClone(m);mutate(copy);let error;try{inventory(source,copy);}catch(e){error=String(e);}
   check(error?.includes('HTML inventory mismatch'),'Incorrect inventory accepted');return error;
  });
 }
}finally{if(originalEnv===undefined)delete process.env.GITHUB_SHA;else process.env.GITHUB_SHA=originalEnv;}
for(const [name,args,reason] of [['cli-empty-prefix',[''],'Empty filename prefix'],['cli-whitespace-prefix',['   \t'],'Empty filename prefix'],['cli-mixed-empty',['stats-grid2',''],'Empty filename prefix'],['cli-unknown-prefix',['nonexistent-ec-ci-pr-b'],'Unmatched filename prefix'],['cli-mixed-prefix',['stats-grid2','nonexistent-ec-ci-pr-b'],'Unmatched filename prefix'],['cli-unknown-option',['--not-an-option'],'Unknown option'],['cli-empty-part',['--part='],'Invalid/empty selection']]){
 await test(name,()=>{
  const dir=path.join(out,name);fs.mkdirSync(dir);
  const r=runNode(name,[cli,...args],{EC_EVIDENCE_DIR:dir,GITHUB_RUN_ID:process.env.GITHUB_RUN_ID,GITHUB_RUN_ATTEMPT:process.env.GITHUB_RUN_ATTEMPT});
  check(r.status===1&&r.text.includes(reason)&&!fs.existsSync(path.join(dir,'browser-report.json')),'CLI did not reject before browser launch');
  return {exit:r.status,reason};
 });
}
for(const [name,prefix,expected] of [['cli-prefix-positive','stats-grid2',[['stats-grid2',15],['stats-grid2cost',3]]],['cli-filename-positive','stats-grid2.html',[['stats-grid2',15]]]]){
 await test(name,()=>{
  const dir=path.join(out,name);fs.mkdirSync(dir);
  const r=runNode(name,[cli,prefix],{EC_EVIDENCE_DIR:dir,GITHUB_RUN_ID:process.env.GITHUB_RUN_ID,GITHUB_RUN_ATTEMPT:process.env.GITHUB_RUN_ATTEMPT});
  const report=readJSON(path.join(dir,'browser-report.json'));
  check(r.status===0&&report.success&&report.sourceSha===candidate&&report.harnessSha===candidate&&report.runId===process.env.GITHUB_RUN_ID&&report.attempt===process.env.GITHUB_RUN_ATTEMPT&&report.fontMode==='inter'&&report.cases.length===expected.length&&expected.every(([id,n])=>report.cases.some(x=>x.id===id&&x.status==='PASS'&&x.expectedAssertions===n&&x.assertions.ok===n&&x.assertions.failed===0)),'Prefix run failed or scope mismatch');
  return {exit:r.status,scenarios:expected.map(x=>x[0]),checks:expected.reduce((n,x)=>n+x[1],0)};
 });
}
await test('unchanged-originals',()=>{
 check(JSON.stringify(snapshot(baseline))===JSON.stringify(original),'Original artifacts altered');
 check(git('rev-parse','HEAD')===candidate&&!git('status','--porcelain'),'Candidate altered');
 return {originalFiles:Object.keys(original).length,source:candidate};
});
const result={schema:1,candidate,referenceRun:run,referenceAttempt:attempt,executionRun:process.env.GITHUB_RUN_ID,executionAttempt:process.env.GITHUB_RUN_ATTEMPT,executionSha:process.env.GITHUB_SHA,tests,passed:tests.filter(t=>t.pass).length,total:tests.length,success:tests.every(t=>t.pass)};
writeJSON(path.join(out,'negative-acceptance.json'),result);
console.log(JSON.stringify(result,null,2));
if(!result.success)process.exitCode=1;
