// Additional checks: run only on GitHub Actions, source is read-only.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const src=process.argv[2],out=process.argv[3];
const context=vm.createContext({window:{addEventListener(){}},document:{addEventListener(){}},navigator:{userAgent:''},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync(path.join(src,'src/common.js'),'utf8'),context,{filename:'src/common.js'});
const WD=context.WD;
const checks=[],diagnostics=[];
const add=(id,actual,expected)=>{const a=JSON.stringify(actual),b=JSON.stringify(expected);checks.push({id,actual,expected,ok:a===b});};
const dt=(s)=>Date.parse(s), iso=(s)=>new Date(s).toISOString();
const req=(period,start='2026-01-31T23:00:00Z',end='2026-03-01T00:00:00Z',types=['change'])=>({type:'recorder/statistics_during_period',statistic_ids:['s'],period,types,start_time:start,end_time:end});
async function call(config,p,rows){
 const calls=[];const h={callWS:async q=>{calls.push(JSON.parse(JSON.stringify(q)));return JSON.parse(JSON.stringify({s:rows}));}};
 const result=await WD.statCall(h,config,p);return {calls,result};
}
const vals=r=>Array.from(r.result.s||[],x=>x.change);
const rows=(times,values)=>times.map((start,i)=>({start:dt(start),change:values[i]}));
add('month format local midnight',iso(WD.startDateOf({start_date:'2026-02'})),'2026-01-31T23:00:00.000Z');
add('mid-month local midnight',iso(WD.startDateOf({start_date:'2026-02-10'})),'2026-02-09T23:00:00.000Z');
add('valid leap day',iso(WD.startDateOf({start_date:'2024-02-29'})),'2024-02-28T23:00:00.000Z');
add('invalid text fallback',WD.startDateOf({start_date:'gestern'}),0);
add('empty date fallback',WD.startDateOf({start_date:''}),0);
for(const value of ['2026-02-30','2026-13-01','2026-00-01','2026-02-00','2025-02-29']){
 const n=WD.startDateOf({start_date:value});diagnostics.push({id:'invalid-calendar-'+value,actual:n?iso(n):null,desired:'reject invalid calendar date; policy to confirm',normalized:n!==0});
}
let r=await call({jump_limit_kw:30},req('hour'),rows(['2026-02-10T01:00:00Z','2026-02-10T02:00:00Z','2026-02-10T03:00:00Z'],[29.99,30,30.01]));
add('hour inclusive limit',vals(r),[29.99,30,0]);
r=await call({jump_limit_kw:30},req('day'),rows(['2026-02-10T00:00:00Z','2026-02-11T00:00:00Z','2026-02-12T00:00:00Z'],[719.99,720,720.01]));
add('day inclusive limit',vals(r),[719.99,720,0]);
r=await call({jump_limit_kw:30},req('5minute'),rows(['2026-02-10T00:00:00Z','2026-02-10T00:05:00Z','2026-02-10T00:10:00Z'],[2.49,2.5,2.51]));
add('five minute inclusive limit',vals(r),[2.49,2.5,0]);
const ds=rows(['2026-02-08T23:00:00Z','2026-02-09T23:00:00Z','2026-02-10T23:00:00Z','2026-02-11T23:00:00Z','2026-02-28T23:00:00Z'],[99,10,720,721,5]);
r=await call({start_date:'2026-02-10',jump_limit_kw:30},req('month'),ds);
add('monthly query converted to daily',r.calls[0]?.period,'day');
add('monthly query clamped to midnight',r.calls[0]?.start_time,'2026-02-09T23:00:00.000Z');
add('before-start row excluded and jump removed',vals(r),[730,5]);
add('month buckets local calendar',Array.from(r.result.s,x=>iso(x.start)),['2026-01-31T23:00:00.000Z','2026-02-28T23:00:00.000Z']);
r=await call({start_date:'2026-02-10'},req('day','2026-02-01T00:00:00Z','2026-02-09T23:00:00Z'),ds);
add('end equal start no WS request',r.calls.length,0);
add('end equal start empty result',r.result,{});
r=await call({start_date:'2026-03-10'},req('month'),ds);
add('future date no WS request',r.calls.length,0);
add('future date empty result',r.result,{});
r=await call({jump_limit_kw:30,start_date:'2026-02-10'},req('month','2026-02-01T00:00:00Z','2026-03-01T00:00:00Z',['mean']),[{start:dt('2026-02-10T01:00:00Z'),mean:99999}]);
add('mean query stays month',r.calls[0]?.period,'month');
add('mean values not filtered by jump',r.result.s[0]?.mean,99999);
add('mean query clamped to start',r.calls[0]?.start_time,'2026-02-09T23:00:00.000Z');
r=await call({},req('month'),[{start:dt('2026-02-01T00:00:00Z'),change:9000}]);
add('no option preserves month request',r.calls[0]?.period,'month');
add('no option preserves large value',vals(r),[9000]);
r=await call({start_date:'2026-02-10'},req('month'),[]);
add('empty source history remains empty',r.result.s,[]);
const report={schema:1,sourceSha:process.env.SOURCE_SHA,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,checks,diagnostics};
fs.writeFileSync(path.join(out,'a3-statcall-report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:checks.filter(c=>c.ok).length,total:checks.length,diagnostics},null,2));
if(checks.length!==22||checks.some(c=>!c.ok)||report.timezone!=='Europe/Berlin')process.exitCode=1;
