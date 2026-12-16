// Independent acceptance of all downloaded job evidence; never runs browser or product tests.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const [manifestPath,root,out]=process.argv.slice(2);
const m=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
const errors=[],parts=[],seen=new Set(),groups=new Map();
const check=(v,msg)=>{if(!v)throw Error(msg);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const sort=a=>JSON.stringify([...a].sort());
const list=(dir,prefix='')=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>{const rel=prefix+x.name;check(!x.isSymbolicLink(),'Unexpected symlink '+rel);return x.isDirectory()?list(path.join(dir,x.name),rel+'/'):[rel];});
let dist=null,nodeSuites=0;
for(const p of m.fullParts){
 const name='ec-ci-003-'+p.id+'-'+process.env.GITHUB_RUN_ID+'-attempt-'+process.env.GITHUB_RUN_ATTEMPT;
 const dir=path.join(root,name),read=n=>fs.readFileSync(path.join(dir,n)),json=n=>JSON.parse(read(n).toString('utf8'));
 try{
   const files=list(dir),sums=new Map();
   for(const l of read('SHA256SUMS').toString('utf8').trimEnd().split('\n')){
     const x=/^([a-f0-9]{64})  \.\/(.+)$/.exec(l);
     check(x&&files.includes(x[2])&&!sums.has(x[2]),'Malformed/duplicate checksum');
     sums.set(x[2],x[1]);
   }
   check(sort([...sums.keys()])===sort(files.filter(x=>x!=='SHA256SUMS')),'Checksum coverage');
   for(const [n,h] of sums)check(hash(read(n))===h,'Checksum mismatch '+n);
   const r=json('browser-report.json'),s=json('ci-summary.json'),inv=json('inventory-report.json');
   check(r.sourceSha===m.sourceSha&&r.harnessSha===process.env.GITHUB_SHA&&r.runId===process.env.GITHUB_RUN_ID&&r.attempt===process.env.GITHUB_RUN_ATTEMPT&&r.fontMode==='inter'&&r.retries===0&&r.success===true&&!r.harnessError&&!r.cleanupError,'Run identity or failure');
   check(s.profile==='inter'&&s.invalid===0&&s.failed===0&&s.reportedSuccess===true&&s.actualPassCases===p.caseIds.length&&sort(s.selection)===sort(p.caseIds),'Part summary');
   check(r.cases.length===p.caseIds.length&&sort(r.cases.map(c=>c.id))===sort(p.caseIds)&&sort(r.selection)===sort(p.caseIds),'Case coverage');
   check(inv.sourceSha===m.sourceSha&&inv.fontMode==='inter'&&sort(inv.selected)===sort(p.caseIds)&&inv.files.length===115&&new Set(inv.files.map(f=>f.path)).size===115&&inv.files.every(f=>f.ok&&m.files.some(x=>x.path===f.path&&x.gitBlob===f.gitBlob&&x.sha256===f.sha256)),'Inventory');
   check(read('source-status.txt').length===0&&read('source-diff.patch').length===0,'Dirty source');
   for(const stage of ['preflight','postflight'])check(read('original-'+stage+'.log').toString('utf8').trimEnd().split('\n').length===116,'Original hash count '+stage);
   const exits=read('exit-codes.tsv').toString('utf8').trimEnd().split('\n');
   const expectedExits=['build','syntax','browser','source-and-evidence',...(p.id==='S1-1'?['node-tests','node-count']:[])].map(x=>x+'\t0');
   check(sort(exits)===sort(expectedExits),'Exit codes');
   if(p.id==='S1-1'){const n=json('node-count.log');check(n.tests===58&&n.pass===58&&n.fail===0&&n.cancelled===0&&n.skipped===0&&n.todo===0,'Node count');nodeSuites++;}
   const dh=hash(read('dist-sha256.txt'));if(dist===null)dist=dh;else check(dist===dh,'Dist differs across jobs');
   let actual=0;
   for(const x of r.cases){
     const c=m.cases.find(c=>c.id===x.id);check(c&&!seen.has(x.id),'Duplicate case '+x.id);
     check(JSON.stringify(x)===JSON.stringify(json(x.id+'-report.json')),'Individual evidence '+x.id);
     const month=x.browserClock?.month,day=x.browserClock?.day;
     check(Number.isInteger(month)&&month>=1&&month<=12&&Number.isInteger(day)&&day>=1&&day<=31,'Calendar '+x.id);
     const n=(c.monthAssertions?c.monthAssertions[month-1]:(month===1?c.januaryAssertions:c.expectedAssertions))+(day===1?(c.firstDayAdjustment??0):0);
     check(Number.isInteger(n)&&n>0&&x.path===c.path&&x.query===c.query&&x.status==='PASS'&&x.expectedAssertions===n&&x.assertions?.ok===n&&x.assertions.failed===0&&x.fontRegistration?.status==='loaded'&&x.fontRegistration.check===true&&!x.pageErrors?.length&&!x.requestErrors?.length,'Case failed or count mismatch '+x.id);
     if(!['german','english-counted'].includes(c.resultFormat))check(x.evaluations?.length===n&&x.evaluations.every(v=>v.ok===true),'Adapter count '+x.id);
     if(x.id==='flow-3d')check(x.fontDiagnostics?.complete&&x.layoutDiagnostics?.complete,'Flow font/layout evidence');
     if(['stats-fit','stats-textsize'].includes(x.id))check(x.fitDiagnostics?.complete,'Stats font evidence');
     seen.add(x.id);actual+=n;
   }
   check(s.expected===actual&&s.ok===actual,'Actual calendar count');
   const g=groups.get(p.group)||{group:p.group,scenarios:0,nominal:0,actual:0};g.scenarios+=p.caseIds.length;g.nominal+=p.nominalChecks;g.actual+=actual;groups.set(p.group,g);
   parts.push({id:p.id,ok:true,scenarios:p.caseIds.length,nominal:p.nominalChecks,actual,hashes:sums.size});
 }catch(e){errors.push(p.id+': '+String(e));parts.push({id:p.id,ok:false});}
}
const dirs=fs.existsSync(root)?fs.readdirSync(root):[];
if(sort(dirs)!==sort(m.fullParts.map(p=>'ec-ci-003-'+p.id+'-'+process.env.GITHUB_RUN_ID+'-attempt-'+process.env.GITHUB_RUN_ATTEMPT)))errors.push('Artifact set mismatch');
if(seen.size!==122||nodeSuites!==1||groups.size!==6||parts.length!==13||parts.reduce((n,p)=>n+(p.nominal||0),0)!==1874||m.shards.some(g=>groups.get(g.id)?.nominal!==g.nominalChecks||groups.get(g.id)?.scenarios!==g.caseIds.length))errors.push('Global coverage mismatch');
const report={schema:1,sourceSha:m.sourceSha,harnessSha:process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,profile:'inter',nominal:1874,actual:parts.reduce((n,p)=>n+(p.actual||0),0),uniqueScenarios:seen.size,nodeTests:nodeSuites===1?58:0,groups:[...groups.values()],parts,errors,success:errors.length===0};
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'full-acceptance.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));if(!report.success)process.exitCode=1;
