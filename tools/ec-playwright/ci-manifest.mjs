// EC-CI-001: checked manifest, no implicit skip or empty success.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const formats=new Set(['german','english-counted','smoke-i2','edge-json','prices-json','room-json','three-lines','cascade','daily']);
export async function selectCases(source,output,args) {
  const full=JSON.parse(await readFile(new URL('./browser-test-manifest.json',import.meta.url),'utf8'));
  const git=(...a)=>execFileSync('git',['-C',source,...a],{encoding:'utf8'}).trim();
  if(git('rev-parse','HEAD')!==full.sourceSha||git('status','--porcelain'))throw Error('Source mismatch or dirty checkout');
  const tracked=git('ls-files','--','test').split('\n').filter(x=>/^test\/[^/]+\.html$/.test(x)).sort();
  const disk=(await readdir(resolve(source,'test'))).filter(x=>x.endsWith('.html')).map(x=>'test/'+x).sort();
  const declared=full.files.map(f=>f.path).sort();
  if(declared.length!==115||new Set(declared).size!==115||JSON.stringify(tracked)!==JSON.stringify(declared)||JSON.stringify(disk)!==JSON.stringify(declared))throw Error('HTML inventory mismatch');
  const ids=full.cases.map(c=>c.id),assigned=full.shards.flatMap(s=>s.caseIds);
  if(ids.length!==122||new Set(ids).size!==122||assigned.length!==122||new Set(assigned).size!==122||assigned.some(id=>!ids.includes(id))||full.cases.reduce((n,c)=>n+c.expectedAssertions,0)!==1874)throw Error('Scenario inventory mismatch');
  if(full.files.some(f=>!full.cases.some(c=>c.path===f.path)))throw Error('Page without scenario');
  const parts=full.fullParts,partIds=parts.flatMap(p=>p.caseIds);
  if(parts.length!==13||new Set(parts.map(p=>p.id)).size!==13||partIds.length!==122||new Set(partIds).size!==122||partIds.some(id=>!ids.includes(id))||full.shards.some(g=>JSON.stringify(parts.filter(p=>p.group===g.id).flatMap(p=>p.caseIds).sort())!==JSON.stringify([...g.caseIds].sort()))||parts.some(p=>p.nominalChecks!==full.cases.filter(c=>p.caseIds.includes(c.id)).reduce((n,c)=>n+c.expectedAssertions,0)||p.timeoutMs!==full.cases.filter(c=>p.caseIds.includes(c.id)).reduce((n,c)=>n+c.timeoutMs,0)||p.planningMs!==p.timeoutMs+40000*p.caseIds.length||p.planningMs>1440000))throw Error('Full acceptance partition mismatch');
  const fontMode=args[0]==='--system'?'system':'inter';
  if(!args.length||args.some(a=>a.startsWith('--'))&&args.length!==1)throw Error('Explicit selection required');
  let selection;
  if(args[0]==='--system')selection=full.fontPolicy.systemCases;
  else if(args[0]==='--pilot')selection=full.pilotIds;
  else if(args[0].startsWith('--pilot='))selection=full.pilotParts.find(s=>s.id===args[0].slice(8))?.caseIds;
  else if(args[0].startsWith('--part='))selection=full.fullParts.find(p=>p.id===args[0].slice(7))?.caseIds;
  else if(args[0]==='--repair')selection=["room-extra","stats-charts","stats"];
  else if(args[0]==='--all')selection=ids;
  else if(args[0].startsWith('--shard='))selection=full.shards.find(s=>s.id===args[0].slice(8))?.caseIds;
  else if(args.some(a=>a.startsWith('--')))throw Error('Unknown option');
  else {if(args.some(p=>!full.cases.some(c=>c.path.split('/').pop().startsWith(p))))throw Error('Unmatched filename prefix');selection=full.cases.filter(c=>args.some(p=>c.path.split('/').pop().startsWith(p))).map(c=>c.id);}
  if(!Array.isArray(selection)||!selection.length||new Set(selection).size!==selection.length||selection.some(id=>!ids.includes(id)))throw Error('Invalid/empty selection');
  const integrity=[];
  for(const f of full.files){
    const bytes=await readFile(resolve(source,f.path));
    const sha256=createHash('sha256').update(bytes).digest('hex');
    const gitBlob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    integrity.push({path:f.path,sha256,gitBlob,ok:sha256===f.sha256&&gitBlob===f.gitBlob,upstreamSelector:/ALLE? OK/.test(bytes.toString('utf8'))});
  }
  await writeFile(resolve(output,'inventory-report.json'),JSON.stringify({sourceSha:full.sourceSha,files:integrity,selected:selection,fontMode,selectorCount:integrity.filter(x=>x.upstreamSelector).length},null,2)+'\n');
  if(integrity.some(x=>!x.ok)||full.cases.some(c=>!full.files.some(f=>f.path===c.path&&f.sha256===c.sourceSha256)||!Number.isInteger(c.expectedAssertions)||c.expectedAssertions<1||!Number.isInteger(c.timeoutMs)||c.timeoutMs<1||!formats.has(c.resultFormat)))throw Error('Inventory hash or scenario metadata mismatch');
  return {...full,cases:full.cases.filter(c=>selection.includes(c.id)),fontMode,selection};
}
