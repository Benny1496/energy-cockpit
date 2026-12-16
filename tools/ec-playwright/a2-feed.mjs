// Separate diagnostic fixtures; no source or original test mutation.
export async function inspectFeed(page,c,output) {
  const host=page.locator('#host > energy-cockpit-stats-card');
  await host.waitFor({state:'visible',timeout:30000});
  const fixture=await page.evaluate(id=>{
    const H=3600000,d=new Date(),day=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
    const state=(v,u='kWh')=>({state:String(v),attributes:{unit_of_measurement:u},last_updated:'x'});
    const hourly=id.startsWith('hourly-'),jan=id==='year-boundary',zero=id==='zero-current'||id==='zero-no-history'||id==='hourly-zero-current';
    // Explicit monthly kWh; hours use separate small, consistent fixture.
    const months=hourly?[{y:2026,m:2,pv:16,imp:3,exp:10}]:jan?[{y:2025,m:12,pv:62,imp:10,exp:31},{y:2026,m:1,pv:20,imp:4,exp:10}]:[{y:2025,m:12,pv:62,imp:10,exp:31},{y:2026,m:1,pv:62,imp:10,exp:31},{y:2026,m:2,pv:60,imp:10,exp:30}];
    const hours=hourly?[{t:day+H,pv:4,imp:1,exp:2,rate:.12},{t:day+2*H,pv:5,imp:1,exp:3,rate:null},{t:day+3*H,pv:7,imp:1,exp:5,rate:0}]:[];
    const history=id==='zero-no-history'?[]:hourly?[{until:'2026-02-15',ct:10}]:jan?[{until:'2025-12-31',ct:8}]:[{until:'2026-02-05',ct:10},{until:'2025-12',ct:5}];
    const today=hourly?{pv:16,imp:3,exp:10}:jan?{pv:20,imp:4,exp:10}:{pv:8,imp:2,exp:4};
    const totals=hourly?{pv:16,imp:3,exp:10}:jan?{pv:82,imp:14,exp:41}:{pv:300,imp:30,exp:102};
    const rates={feed:zero?0:20,grid:30};
    const states={'sensor.pv':state(totals.pv),'sensor.imp':state(totals.imp),'sensor.exp':state(totals.exp),'sensor.pvd':state(today.pv),'sensor.impd':state(today.imp),'sensor.expd':state(today.exp),'sensor.price':state(.30,'EUR/kWh'),'sensor.feed':state(rates.feed/100,'EUR/kWh')};
    const ids={'sensor.pv':'pv','sensor.imp':'imp','sensor.exp':'exp'};
    const calls=[];
    const hass={states,language:'de',locale:{language:'de'},config:{currency:'EUR'},callApi:async()=>[],callWS:async m=>{
      const from=Date.parse(m.start_time),to=m.end_time?Date.parse(m.end_time):Infinity,types=m.types||[],result={};
      const inRange=t=>t>=from&&t<to;
      
      for(const sensor of m.statistic_ids||[]){
        const k=ids[sensor];
        if(m.period==='month'&&k){result[sensor]=months.map(x=>({start:new Date(x.y,x.m-1,1).getTime(),change:x[k]})).filter(x=>inRange(x.start));}
        else if(m.period==='hour'&&types.includes('mean')&&hourly){
          if(sensor==='sensor.price'&&id!=='hourly-feed-only')result[sensor]=hours.filter(x=>inRange(x.t)).map(x=>({start:x.t,mean:.30,min:.30,max:.30}));
          if(sensor==='sensor.feed'&&id!=='hourly-missing-feed')result[sensor]=hours.filter(x=>inRange(x.t)&&x.rate!==null).map(x=>({start:x.t,mean:x.rate,min:x.rate,max:x.rate}));
        }else if(m.period==='hour'&&k&&hourly&&types.includes('change')&&!types.includes('state'))result[sensor]=hours.filter(x=>inRange(x.t)).map(x=>({start:x.t,change:x[k]}));
      }
      if(calls.length<500)calls.push({period:m.period,types,ids:m.statistic_ids,from:m.start_time,to:m.end_time||null,response:result});
      return result;
    }};
    const cfg={title:'EC-T003-A2-P2 '+id,pv_total:'sensor.pv',grid_import_total:'sensor.imp',grid_export_total:'sensor.exp',pv_today:'sensor.pvd',import_today:'sensor.impd',export_today:'sensor.expd',grid_price_ct:rates.grid,feed_in_ct:rates.feed,feed_in_history:history,long_term:true,start_period:'month',investment_eur:100};
    if(hourly){cfg.hourly_pricing=true;cfg.grid_price='sensor.price';cfg.feed_in='sensor.feed';}
    const h=document.getElementById('host');h.replaceChildren();
    const e=document.createElement('energy-cockpit-stats-card');e.setConfig(cfg);h.appendChild(e);e.hass=hass;
    window.__ecFeedEvidence={calls};
    return {calendar:new Date().toISOString(),months,hours,history,today,totals,rates,config:cfg};
  },c.id);
  // Wait for actual product loading to finish; never wait for the desired numeric answer.
  await page.waitForFunction(()=>{const e=document.querySelector('#host > energy-cockpit-stats-card');return !!e?._m&&e._loading===false&&!e._noHist&&(!e._c._hp||!e._noPast);},null,{timeout:45000,polling:150});
  const checks=[],observations={fixture,reads:[]};
  let last=null;
  for(const item of c.checks){
    if(last!==item.period){await host.locator('.tab[data-p="'+item.period+'"]').click({timeout:10000});await page.waitForTimeout(1700);last=item.period;}
    const snap=await host.evaluate((e,field)=>({period:e._period,selected:e.shadowRoot.querySelector('.tab.on')?.dataset.p,actual:e.shadowRoot.querySelector('[data-t="'+field+'"]')?.textContent.trim()??null,feed:e.shadowRoot.querySelector('[data-t="feed"]')?.textContent.trim()??null,exportLabel:e.shadowRoot.querySelector('[data-f="feedSub"]')?.textContent.trim()??null,hourlyUsed:!!e._hpUsed,loading:e._loading,monthlyExport:e._m?.exp,history:e._c?._fh,priceCounts:e._hpV?{day:{n:e._hpV.day?.n,fn:e._hpV.day?.fn,feed:e._hpV.day?.feed,exp:e._hpV.day?.exp},months:Object.fromEntries(Object.entries(e._hpV.mon||{}).map(([k,b])=>[k,{n:b.n,fn:b.fn,feed:b.feed,exp:b.exp}]))}:null}),item.field);
    observations.reads.push(snap);
    checks.push({name:c.id+' '+item.period+' '+item.field,ok:snap.period===item.period&&snap.selected===item.period&&snap.actual===item.expected,actual:snap,expected:item.expected});
  }
  observations.requests=await page.evaluate(()=>window.__ecFeedEvidence.calls);
  if(checks.length!==c.expectedAssertions||!observations.requests.length)throw Error('Missing fixture evidence');
  return {checks,observations};
}
