// Independent synthetic fixtures on unchanged original page.
export async function inspectBoundaries(page,c) {
  const host=page.locator('#host > energy-cockpit-stats-card');
  await host.waitFor({state:'visible',timeout:30000});
  const fixture=await page.evaluate(spec=>{
    const state=v=>({state:String(v),attributes:{unit_of_measurement:'kWh'},last_updated:'x'});
    const values={pv:10,exp:2,imp:3,life:20,chg:5,dis:4};
    const ids=Object.keys(values).map(k=>'sensor.'+k), calls=[];
    const days=Array.from({length:15},(_,i)=>({t:new Date(2026,1,i+1).getTime(),pv:spec.jump&&i===10?720:spec.jump&&i===11?721:10,exp:2,imp:3,life:20,chg:5,dis:4}));
    const hass={states:Object.fromEntries(ids.map(id=>[id,state(10000)])),language:'de',locale:{language:'de'},config:{currency:'EUR'},callApi:async()=>[],callWS:async p=>{
      const a=Date.parse(p.start_time),b=p.end_time?Date.parse(p.end_time):Infinity,r={};
      for(const id of p.statistic_ids||[]){
        const k=id.slice(7); if(!(k in values))continue;
        const eligible=days.filter(d=>d.t>=a&&d.t<b);
        if(p.period==='day')r[id]=eligible.map(d=>({start:d.t,change:d[k]}));
        else if(p.period==='month'){const by={};for(const d of eligible){const t=new Date(d.t),key=new Date(t.getFullYear(),t.getMonth(),1).getTime();by[key]=(by[key]||0)+d[k];}r[id]=Object.entries(by).map(([start,change])=>({start:Number(start),change}));}
        else r[id]=[];
      }
      calls.push({request:p,response:r});return r;
    }};
    const cfg={title:'EC-T003-A3-P1 '+spec.id,pv_total:'sensor.pv',grid_import_total:'sensor.imp',grid_export_total:'sensor.exp',grid_price_ct:30,feed_in_ct:8,investment_eur:100,...spec.config};
    const h=document.getElementById('host'),e=document.createElement('energy-cockpit-stats-card');h.replaceChildren();e.setConfig(cfg);h.appendChild(e);e.hass=hass;
    window.__ecA3={calls};return {days,config:cfg};
  },c);
  // Wait for readiness, not expected values.
  await page.waitForFunction(()=>{const e=document.querySelector('#host > energy-cockpit-stats-card');return !!e?._life&&!!e._m&&e._loading===false;},null,{timeout:45000,polling:150});
  await page.waitForTimeout(1700);
  const actual=await host.evaluate(e=>({life:e._life,amo:e.shadowRoot.querySelector('[data-t="amo"]')?.textContent.trim(),earned:e.shadowRoot.querySelector('[data-f="amoEarned"]')?.textContent.trim(),month:e._m,loading:e._loading}));
  const calls=await page.evaluate(()=>window.__ecA3.calls);
  const boundary=Date.parse(c.expected.minStart), checks=[];
  const add=(name,ok,actual,expected)=>checks.push({name:c.id+' '+name,ok,actual,expected});
  add('lifetime PV',actual.life.pv===c.expected.life.pv,actual.life.pv,c.expected.life.pv);
  add('lifetime export and charge',actual.life.exp===c.expected.life.exp&&actual.life.chg===c.expected.life.chg,{exp:actual.life.exp,chg:actual.life.chg},{exp:c.expected.life.exp,chg:c.expected.life.chg});
  add('visible amortisation',actual.amo===c.expected.amo,actual.amo,c.expected.amo);
  add('no requests before local start',calls.length>0&&calls.every(x=>Number.isFinite(Date.parse(x.request.start_time))&&Date.parse(x.request.start_time)>=boundary),calls.map(x=>x.request.start_time),c.expected.minStart);
  return {checks,observations:{fixture,actual,requests:calls}};
}
