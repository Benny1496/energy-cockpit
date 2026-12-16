// External checks against the unmodified upstream demo pages for #95.
import { resolve } from 'node:path';
export async function inspectUI(page,c,output){
  const checks=[],observations={};
  const add=(name,ok,actual,expected)=>checks.push({name,ok:ok===true,actual,expected});
  const host=page.locator('#host > energy-cockpit-stats-card');
  await host.waitFor({state:'visible',timeout:30000});
  if(c.id.endsWith('-touch')){
    const base=c.id==='baseload-touch', selector=base?'.nights > div[title]':'.sc-bars > .sb[title]';
    const bars=host.locator(selector),tip=host.locator('.ttip');
    await page.waitForFunction(sel=>{const r=document.querySelector('#host > energy-cockpit-stats-card')?.shadowRoot;return [...(r?.querySelectorAll(sel)||[])].filter(x=>x.title&&x.getBoundingClientRect().width>0&&x.getBoundingClientRect().height>0).length>=2;},selector,{timeout:45000,polling:150});
    await page.waitForTimeout(1400); // allow original bar animation to finish
    const device=await page.evaluate(()=>({touch:navigator.maxTouchPoints,coarse:matchMedia('(pointer:coarse)').matches,width:innerWidth}));
    add('touch-capable narrow viewport',device.touch>0&&device.coarse&&device.width===c.viewport.width,device,{touch:'>0',coarse:true,width:c.viewport.width});
    const first=bars.first(),last=bars.last();
    const label=await first.getAttribute('title'),endLabel=await last.getAttribute('title'),aria=await first.getAttribute('aria-label');
    add('bar has meaningful native title',!!label&&(base?/\d[\d.,]* W$/.test(label)&&aria===label:/kWh/.test(label)),{label,aria},base?'night and watts, matching aria-label':'energy in kWh');
    const show=async bar=>{
      await bar.tap({timeout:15000});
      await tip.waitFor({state:'visible',timeout:2000});
      return tip.evaluate(t=>{const a=t.getBoundingClientRect(),b=t.parentElement.getBoundingClientRect();return {text:t.textContent,inside:a.left>=b.left-1&&a.right<=b.right+1,tip:{left:a.left,right:a.right},box:{left:b.left,right:b.right},parent:t.parentElement.className};});
    };
    const x=await show(first);observations.first=x;
    add('first tap displays exact title',x.text===label,x.text,label);
    add('first tooltip stays within chart horizontally',x.inside,x,'inside chart');
    await page.screenshot({path:resolve(output,c.id+'-active.png'),timeout:5000});
    const y=await show(last);observations.last=y;
    add('different bar replaces tooltip with exact title',y.text===endLabel&&await tip.count()===1,{...y,count:await tip.count()},endLabel);
    add('last tooltip stays within chart horizontally',y.inside,y,'inside chart');
    await last.tap({timeout:15000});await tip.waitFor({state:'detached',timeout:2000});
    add('second tap on same bar removes tooltip',await tip.count()===0,await tip.count(),0);
    // Measure real elapsed lifetime, no accelerated or overridden clock.
    await first.tap({timeout:15000});const start=performance.now();
    await tip.waitFor({state:'visible',timeout:2000});await page.waitForTimeout(3000);
    const still=await tip.isVisible();await tip.waitFor({state:'detached',timeout:2500});
    const elapsed=Math.round(performance.now()-start);observations.expiry={still,elapsed};
    add('tooltip persists at 3s and expires around 4s',still&&elapsed>=3500&&elapsed<=5500,{still,elapsed},'visible at 3s, gone 3500–5500ms');
  }else{
    await page.waitForFunction(()=>{const r=document.querySelector('#host > energy-cockpit-stats-card')?.shadowRoot;return !!r?.querySelector('[data-f="recD"]')?.textContent.trim()&&/\d/.test(r?.querySelector('[data-f="pvAll"]')?.textContent||'');},null,{timeout:45000,polling:150});
    await page.waitForTimeout(1500);
    const data=await host.evaluate(e=>{const r=e.shadowRoot;return {recordDate:r.querySelector('[data-f="recD"]').textContent.trim(),record:r.querySelector('[data-f="rec"]').textContent.trim(),rows:[...r.querySelectorAll('footer .stat .sv')].map(x=>{const l=x.querySelector('span'),v=x.querySelector('b'),a=l.getBoundingClientRect(),b=v.getBoundingClientRect(),p=x.getBoundingClientRect(),cs=getComputedStyle(l);return {label:l.textContent,value:v.textContent,nowrap:cs.whiteSpace,ellipsis:cs.textOverflow,wrap:getComputedStyle(x).flexWrap,valueNowrap:getComputedStyle(v).whiteSpace,inside:b.right<=p.right+1&&b.left>=p.left-1,nonoverlap:a.right<=b.left+1,width:p.width,labelWidth:a.width,valueWidth:b.width};})};});
    observations.footer=data;
    add('record date is day and month only',/^\d{2}\.\d{2}\.?$/.test(data.recordDate),data.recordDate,'DD.MM. without prefix');
    add('record energy matches fixture maximum',Number.parseFloat(data.record.replace(',','.'))===13,data.record,13);
    add('all five footer rows enforce single-line labels and values',data.rows.length===5&&data.rows.every(x=>x.nowrap==='nowrap'&&x.ellipsis==='ellipsis'&&x.wrap==='nowrap'&&x.valueNowrap==='nowrap'),data.rows,'5 nowrap rows with ellipsis');
    add('footer values fit without label overlap',data.rows.length===5&&data.rows.every(x=>x.inside&&x.nonoverlap&&x.width>0&&x.valueWidth>0),data.rows,'all values within rows and no overlap');
  }
  if(checks.length!==c.expectedAssertions)throw Error('A2 count mismatch');
  return {checks,observations};
}
