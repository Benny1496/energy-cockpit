// I2: external functional smoke checks for the original demonstration pages.
// All actions use fixture UI or explicitly provided remount(). No live HA or source modification.
export async function smoke(page,c){
  const checks=[],observations={};
  const add=(name,ok,actual,expected)=>checks.push({name,ok:ok===true,actual,expected});
  const eq=(name,a,b)=>add(name,JSON.stringify(a)===JSON.stringify(b),a,b);
  const t=Math.min(c.timeoutMs,30000);
  const kind=c.id.startsWith('wizard')?(new URLSearchParams(c.query).get('card')||'flow'):c.id.startsWith('room')?'room':c.id.startsWith('stats')?'stats':c.id;
  const tag='energy-cockpit-'+kind+'-card'+(c.id.startsWith('wizard')?'-editor':'');
  const host=page.locator('#host > '+tag);
  await host.waitFor({state:'visible',timeout:t});
  const ready=async(sel)=>page.waitForFunction(([tag,sel])=>{const el=document.querySelector('#host > '+tag);return !!el?.shadowRoot?.querySelector(sel);},[tag,sel],{timeout:t,polling:100});
  const read=async()=>host.evaluate(e=>{const r=e.shadowRoot;return {text:r?.querySelector('ha-card')?.innerText||r?.querySelector('.wrap')?.innerText||'',box:e.getBoundingClientRect().width,tag:e.localName};});
  const count=async sel=>host.locator(sel).count();
  const content=async sel=>host.locator(sel).first().textContent({timeout:t});
  const numeric=async sel=>page.waitForFunction(([tag,sel])=>{const v=document.querySelector('#host > '+tag)?.shadowRoot?.querySelector(sel)?.textContent;return !!v&&/\d/.test(v)&&!/NaN|Infinity|undefined/.test(v);},[tag,sel],{timeout:t,polling:100});
  const visibleData=async(sel)=>{await numeric(sel);return (await content(sel)).trim();};
  const roomReady=async(full=false)=>page.waitForFunction(([tag,full])=>{const e=document.querySelector('#host > '+tag);return !!e?._days&&Object.keys(e._days).length>0&&!e._loading&&(!full||!e._partial)&&e.shadowRoot.querySelectorAll('.kpi').length===4;},[tag,full],{timeout:c.timeoutMs-5000,polling:150});
  if(c.id.startsWith('wizard')){
    const name=kind;
    if(name==='devices'){
      const b=host.getByRole('button',{name:'Räume und Geräte aus Bereichen vorschlagen',exact:true});await b.waitFor({state:'visible',timeout:t});
      eq('specific device assistant button',await b.count(),1);
      add('assistant uses supplied form fixture',await host.locator('ha-form').count()>0,await host.locator('ha-form').count(),'>0');
      await host.evaluate(e=>e.addEventListener('config-changed',ev=>{window.__ecI2Wizard=ev.detail.config;},{once:true}));
      await b.click({timeout:t});await page.waitForFunction(()=>!!window.__ecI2Wizard,null,{timeout:t});
      const cfg=await page.evaluate(()=>window.__ecI2Wizard);observations.config=cfg;
      const ds=cfg.rooms.flatMap(r=>r.devices),ids=ds.map(d=>d.power);add('suggestions contain actual assigned devices and exclude infrastructure',cfg.rooms.some(r=>r.name==='Keller')&&cfg.rooms.some(r=>r.name==='Küche')&&['sensor.waermepumpe_leistung','sensor.waschmaschine_leistung','sensor.kuehlschrank_leistung'].every(x=>ids.includes(x))&&!ids.some(x=>/pv_|netz_|batterie_|hausverbrauch/.test(x)),cfg.rooms,'Keller/Küche, three named consumers, no infrastructure');
    }else{
      const a=host.getByRole('button',{name:'Assistent',exact:true}),f=host.getByRole('button',{name:'Alle Felder',exact:true});
      await a.waitFor({state:'visible',timeout:t});eq('wizard mode button',await a.count(),1);eq('all fields mode button',await f.count(),1);
      const next=host.getByRole('button',{name:'Weiter →',exact:true});await next.waitFor({state:'visible',timeout:t});
      if(name==='flow'){
        // The original screenshot fixture schedules progress step 0 at 200ms.
        // Wait for that initialization before real navigation; verify the exact next title.
        await page.waitForFunction(()=>document.readyState==='complete',null,{timeout:t});
        await page.waitForTimeout(350);
        const first=host.getByText('Solaranlage',{exact:true});
        await first.waitFor({state:'visible',timeout:t});
        await next.click({timeout:t});
        const second=host.getByText('Stromnetz',{exact:true});
        await second.waitFor({state:'visible',timeout:t});
        await page.waitForTimeout(250);
        const actual={nextVisible:await second.isVisible(),previousVisible:await first.isVisible(),backVisible:await host.getByRole('button',{name:'← Zurück',exact:true}).isVisible()};
        add('next step changes wizard',actual.nextVisible&&!actual.previousVisible&&actual.backVisible,actual,{nextVisible:true,previousVisible:false,backVisible:true});
      }else{
        const before=await host.innerText();await next.click({timeout:t});
        await page.waitForFunction(([tag,before])=>document.querySelector('#host > '+tag)?.innerText!==before,[tag,before],{timeout:t});
        add('next step changes wizard', (await host.innerText())!==before,(await host.innerText()).slice(0,400),'different step');
      }
      await f.click({timeout:t});await host.locator('ha-form').first().waitFor({state:'visible',timeout:t});
      add('all fields renders fixture form',await host.locator('ha-form').count()>0,await host.locator('ha-form').count(),'>0');
    }
  }else if(c.id==='devices'){
    await ready('.dv');await numeric('.dv .sb');eq('four device rows',await count('.dv'),4);eq('three switched on',await count('.dv.on'),3);
    const v=await read();add('device names visible',['Kühlschrank','Licht','Fernseher','Trockner'].every(x=>v.text.includes(x)),v.text,'four names');
    const powers=await host.locator('.dv .sb').allTextContents();add('actual power values', [48,42,9,0].every(n=>powers.some(x=>new RegExp('(^|[^0-9])'+n+'\\s*W').test(x))),powers,[48,42,9,0]);
    await page.getByRole('button',{name:'Ohne Preis',exact:true}).click({timeout:t});await ready('.dv');await numeric('.dv .sb');eq('no-price remount keeps devices',await count('.dv'),4);
  }else if(c.id==='flow'){
    await ready('[data-k="pv"]');await numeric('[data-k="pv"] .num');
    const state=async()=>host.evaluate(e=>{const r=e.shadowRoot;return {pv:r.querySelector('[data-k="pv"]')?.classList.contains('on'),grid:r.querySelector('[data-k="grid"]')?.classList.contains('on'),home:!!r.querySelector('.core'),bat:!!r.querySelector('[data-k="bat"]'),tag:r.querySelector('[data-k="grid"] .tag')?.textContent,pvNum:r.querySelector('[data-k="pv"] .num')?.textContent};});
    const sun=await state();observations.sun=sun;eq('sun solar active',sun.pv,true);eq('sun house and grid present',sun.home&&sun.grid,true);
    await page.locator('#btn-night').click({timeout:t});await page.waitForFunction(()=>{const e=document.querySelector('#host > energy-cockpit-flow-card');return e?.shadowRoot?.querySelector('[data-k="pv"]')?.classList.contains('on')===false&&e.shadowRoot.querySelector('[data-k="grid"]')?.classList.contains('on');},null,{timeout:t});
    const night=await state();observations.night=night;eq('night solar inactive',night.pv,false);add('grid direction changes',typeof night.tag==='string'&&night.tag.length>0&&night.tag!==sun.tag,[sun.tag,night.tag],'different labels');
    await page.locator('#btn-nobat').click({timeout:t});await page.waitForFunction(()=>{const e=document.querySelector('#host > energy-cockpit-flow-card');return e?.shadowRoot?.querySelector('[data-k="pv"]')?.classList.contains('on')&&!e.shadowRoot.querySelector('[data-k="bat"]');},null,{timeout:t});
    const nb=await state();observations.noBattery=nb;eq('no-battery removes battery',nb.bat,false);eq('solar and home remain',nb.pv&&nb.home,true);
  }else if(kind==='room'){
    await roomReady(c.id==='room-cache');
    const v=await read();eq('four loaded period cards',await count('.kpi'),4);
    add('consumption and costs rendered',await count('table tr.sum')===1&&/\d/.test(await content('tr.sum')),await content('tr.sum'),'one numeric sum row');
    add('named areas shown',['Arbeitsplätze','Chillecke'].every(x=>v.text.includes(x)),v.text.slice(0,3000),'both areas');
    if(c.id==='room-cache'){
      const before=await page.evaluate(()=>({log:window.log.slice(),year:window.card._period('year').kwh,old:window.card._period('prev').kwh,days:Object.keys(window.card._days).length}));
      const old=before.log.filter(x=>x.period==='hour'),d=await page.evaluate(()=>{const n=new Date();n.setHours(0,0,0,0);n.setDate(n.getDate()-57);return n.toISOString().slice(0,10);});
      add('first mount loads historical hourly data',old.length>=2&&old.some(x=>x.from<d&&x.rows>0),before.log,'historical and recent queries');
      await page.evaluate(()=>window.remount());await roomReady(true);
      const after=await page.evaluate(n=>({log:window.log.slice(n),year:window.card._period('year').kwh,old:window.card._period('prev').kwh,days:Object.keys(window.card._days).length}),before.log.length);
      observations.cache={before,after,cutoff:d};eq('remount only one hour query',after.log.map(x=>x.period),['hour']);
      add('remount recent range only',after.log.length===1&&after.log[0].from===d&&after.log[0].rows>0&&after.log[0].rows<old.reduce((n,x)=>n+x.rows,0),after.log,d);
      add('cached annual totals preserved',Math.abs(before.year-after.year)<.001&&Math.abs(before.old-after.old)<.001&&before.days===after.days&&before.old>0,{before,after},'same totals within 0.001 kWh and days');
    }else if(c.id==='room-extra'){
      add('advance and forecast rendered',v.text.toLocaleLowerCase('de-DE').includes('abschlag')&&v.text.toLocaleLowerCase('de-DE').includes('hochrechnung monatsende'),v.text.slice(0,2500),'advance + forecast');
      add('archive and stored entries rendered',v.text.toLocaleLowerCase('de-DE').includes('monatsarchiv')&&v.text.includes('15,12')&&v.text.includes('16,80'),v.text.slice(-3000),'archive with stored costs');
    }else{
      await host.locator('header .tab[data-t="year"]').click({timeout:t});eq('year tab selected',await count('header .tab[data-t="year"].on'),1);add('year table has data',await count('tr.sum')===1&&/\d/.test(await content('tr.sum')),await content('tr.sum'),'numeric year total');
    }
  }else if(kind==='stats'){
    await ready('.money');const cost=await visibleData('[data-t="cost"]');const self=await visibleData('[data-f="autSub"] .kv:first-child b');
    add('cost renders numeric',/\d/.test(cost),cost,'numeric');add('self consumption renders numeric',/\d/.test(self),self,'numeric');
    if(c.id==='stats-charts'){
      await host.locator('.dn-body svg').first().waitFor({state:'visible',timeout:t});add('donut rendered',await count('.dn-body svg')>0,await count('.dn-body svg'),'>0');
      await host.locator('.sc-bars').first().waitFor({state:'visible',timeout:t});add('source chart rendered',await count('.sc-bars > *')>0,await count('.sc-bars > *'),'>0 bars');
      await host.locator('.pc-bars').first().waitFor({state:'visible',timeout:t});add('price chart rendered',await count('.pc-bars > *')>0,await count('.pc-bars > *'),'>0 bars');
    }else{
      const pv=await visibleData('[data-f="pvAll"]');add('lifetime PV value rendered',/\d/.test(pv),pv,'numeric');
      await page.getByRole('button',{name:'Ohne Preis',exact:true}).click({timeout:t});await ready('.money');await page.waitForFunction(()=>{const e=document.querySelector('#host > energy-cockpit-stats-card');return e?._hass&&!e._loading&&e.shadowRoot?.querySelector('[data-t="cost"]')?.textContent.trim()==='—';},null,{timeout:t});
      eq('no price cost unavailable',(await content('[data-t="cost"]')).trim(),'—');add('no price retains energy percentage',/\d/.test(await visibleData('[data-f="autSub"] .kv:first-child b')),await content('[data-f="autSub"] .kv:first-child b'),'numeric');
    }
  }else throw Error('Unsupported I2 scenario: '+c.id);
  if(checks.length!==c.expectedAssertions)throw Error('I2 count '+checks.length+' expected '+c.expectedAssertions);
  return {checks,observations};
}
