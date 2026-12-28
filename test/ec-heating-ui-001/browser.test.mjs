import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';

const [harness,source,out]=process.argv.slice(2).map(p=>resolve(p));
assert.ok(harness&&source&&out);
await mkdir(out,{recursive:true});
const {chromium}=createRequire(resolve(source,'tools/browser-ci/package.json'))('playwright-core');
const root=resolve(harness,'test');
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    const file=path==='/reference/common.js'?resolve(source,'src/common.js'):resolve(root,'.'+path);
    if(path!=='/reference/common.js'&&!file.startsWith(root+sep)){res.writeHead(403).end();return;}
    const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'}[extname(file)];
    if(!mime){res.writeHead(404).end();return;}
    res.writeHead(200,{'content-type':mime});res.end(await readFile(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1280,height:1000},reducedMotion:'reduce'});
const results=[],errors=[];let checks=0;
page.on('pageerror',e=>errors.push(String(e)));
page.on('response',r=>{if(r.status()>=400&&r.url().includes('/ec-heating-'))errors.push(r.status()+' '+r.url());});
const check=(actual,expected,msg)=>{assert.deepEqual(actual,expected,msg);checks++;};
const scenario=async(name,fn)=>{const before=checks;try{await fn();results.push({name,pass:true,checks:checks-before});console.log('PASS',name,checks-before);}catch(e){results.push({name,pass:false,error:String(e),checks:checks-before});throw e;}};
const setup=(kind,opts={})=>page.evaluate(([k,o])=>window.ecSetup(k,o),[kind,opts]);
const card=()=>page.locator('ec-heating-preview').first();
const group=k=>card().locator('[data-group="'+k+'"]');
const series=k=>card().locator('[data-series="'+k+'"]');
const reading=(g,r)=>group(g).locator('[data-role="'+r+'"] .value');
const groups=()=>card().locator('[data-group]').evaluateAll(es=>es.map(e=>e.dataset.group));
const allGroups=['heat_source','tank','heating_circuit','hot_water','heater','pv'];
const roleStatus=(g,r)=>group(g).locator('[data-role="'+r+'"]').getAttribute('data-status');
const texts=()=>page.evaluate(()=>({events:window.ecEvents,services:window.ecServices}));
const measure=k=>series(k).locator('.measure').innerText();
const shot=async n=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(out,n+'.png'),fullPage:true,animations:'disabled'});};
async function layout(width){
  await page.setViewportSize({width,height:900});
  const metrics=await card().evaluate(e=>{
    const host=e.getBoundingClientRect(),tiles=[...e.shadowRoot.querySelectorAll('.tile')];
    return {within:tiles.every(t=>{const r=t.getBoundingClientRect();return r.left>=host.left-1&&r.right<=host.right+1&&t.scrollWidth<=t.clientWidth+1;}),noOverlap:tiles.every((t,i)=>tiles.slice(i+1).every(u=>{const a=t.getBoundingClientRect(),b=u.getBoundingClientRect();return Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1;})),pageFits:document.documentElement.scrollWidth<=innerWidth+1};
  });
  check(metrics,{within:true,noOverlap:true,pageFits:true},'layout '+width);
}
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/ec-heating-ui-001/index.html');
  await page.waitForFunction(()=>typeof window.ecSetup==='function');
  await scenario('oil desktop and genuine glass donut',async()=>{
    await setup('oil');check(await groups(),allGroups);check(await group('heat_source').locator('img').evaluate(async e=>{await e.decode();return e.naturalWidth>0;}),true);
    check(await group('tank').locator('.visual').getAttribute('data-level'),'62.5');
    check(await group('tank').locator('svg.wdn').count(),1);
    check(await reading('tank','content').innerText(),'1.250 L');
    check(await reading('heater','power').innerText(),'0 W');
    check(await reading('pv','generation').innerText(),'2.057,7 W');
    check(await card().locator('[data-edge][data-active=false]').count(),5);
    check(await texts(),{events:[],services:[]});
    await layout(1280);await shot('01-oil-desktop');
  });
  await scenario('one calendar selector and independent native units',async()=>{
    check(await card().locator('.periods').count(),1);check(await card().locator('[data-period]').count(),4);
    check(await measure('fuel'),'2,4 L');check(await measure('electricity'),'1,2 kWh');
    check(await measure('delivered_heat'),'14 kWh');check(await measure('heater_energy'),'0 kWh');
    await card().locator('[data-period=week]').click();
    check(await measure('fuel'),'11 L');check(await measure('heater_energy'),'4,2 kWh');
    await card().locator('[data-period=month]').click();
    check(await measure('fuel'),'45 L');check(await measure('electricity'),'32 kWh');
    await card().locator('[data-period=year]').click();
    check(await measure('fuel'),'600 L');check(await measure('delivered_heat'),'1.500 kWh');
    check(await card().locator('[aria-pressed=true]').getAttribute('data-period'),'year');
    check(await series('fuel').locator('.bar').count(),5);
    check(await texts(),{events:[],services:[]});
  });
  await scenario('gas grid no tank or fuel connection',async()=>{
    await setup('gasgrid');check(await groups(),allGroups.filter(k=>k!=='tank'));
    check(await measure('fuel'),'2,4 m³');check(await card().locator('[data-edge=fuel]').count(),0);
    check(await group('heat_source').locator('h2').innerText(),'Gasheizung');
  });
  await scenario('gas tank mass remains separate',async()=>{
    await setup('gastank');check(await groups(),allGroups);check(await reading('tank','content').innerText(),'1.250 kg');check(await measure('fuel'),'2,4 kg');check(await measure('electricity'),'1,2 kWh');await shot('02-gas-tank');
  });
  await scenario('heat pump without tank or fuel',async()=>{
    await setup('hp');check(await groups(),allGroups.filter(k=>k!=='tank'));check(await series('fuel').count(),0);check(await reading('heat_source','electric_power').innerText(),'1.800 W');check(await measure('delivered_heat'),'14 kWh');await shot('03-heat-pump');
  });
  await scenario('warm water only and empty configuration',async()=>{
    await setup('water');check(await groups(),['hot_water','heater','pv']);check(await card().locator('[data-edge]').count(),2);check(await series('heater_energy').count(),1);check(await reading('hot_water','temperature_1').innerText(),'55,3 °C');
    await setup('empty');check(await groups(),[]);check(await card().locator('.stats').count(),0);check(await card().locator('[data-edge]').count(),0);check(await card().locator('.empty').count(),1);
  });
  await scenario('invalid and unavailable values are not zero',async()=>{
    await setup('bad');check(await group('tank').locator('.visual').getAttribute('data-level'),'unknown');check(await reading('tank','level').innerText(),'—');check(await roleStatus('tank','level'),'unavailable');check(await measure('fuel'),'—');check(await series('fuel').getAttribute('data-status'),'invalid');check(await series('electricity').getAttribute('data-status'),'unavailable');check(await series('electricity').locator('.bars').count(),0);check(await reading('heater','power').innerText(),'0 W');check(await card().locator('.detail').count(),0);
    await setup('oil',{noLevel:true});check(await group('tank').locator('.visual').getAttribute('data-level'),'62.5');
    await setup('oil',{onlyTotal:true,noLinks:true});check(await measure('heater_energy'),'—');check(await series('heater_energy').getAttribute('data-status'),'missing');check(await card().locator('[data-edge]').count(),0);
  });
  await scenario('only native more-info from real interaction',async()=>{
    await setup('oil');check(await texts(),{events:[],services:[]});
    await group('heat_source').locator('button.detail').click();
    await group('heater').locator('button.detail').focus();await page.keyboard.press('Enter');
    check(await texts(),{events:[{entityId:'sensor.generator'},{entityId:'input_number.heater_set'}],services:[]});
    await setup('oil',{preview:true});check(await card().locator('.detail').count(),0);await group('heater').click();check(await texts(),{events:[],services:[]});
    await setup('oil',{action:{action:'toggle',entity:'switch.ww_pump'}});check(await group('heater').locator('.detail').count(),0);await group('heater').click();check(await texts(),{events:[],services:[]});
  });
  await scenario('mobile narrow and long labels, light and auto themes',async()=>{
    await setup('long');await layout(393);await shot('04-mobile-dark');await layout(320);await shot('05-mobile-320');
    await setup('oil',{theme:'hell'});check(await card().getAttribute('data-theme'),'hell');check(await card().evaluate(e=>getComputedStyle(e).getPropertyValue('--txt').trim()),'#0f172a');await layout(393);await shot('06-mobile-light');
    await setup('oil',{theme:'auto',dark:false});check(await card().getAttribute('data-theme'),'hell');
    await setup('oil',{theme:'auto',dark:true});check(await card().getAttribute('data-theme'),'dunkel');await layout(1280);
  });
  await scenario('two independent cards and no duplicate global SVG ids',async()=>{
    await setup('oil');await setup('gastank',{append:true});check(await page.locator('ec-heating-preview').count(),2);
    const ids=await page.locator('ec-heating-preview').evaluateAll(cards=>cards.flatMap(c=>[...c.shadowRoot.querySelectorAll('svg [id]')].map(e=>e.id)));
    check(new Set(ids).size,ids.length);await page.locator('ec-heating-preview').nth(1).locator('[data-period=month]').click();check(await card().locator('[aria-pressed=true]').getAttribute('data-period'),'today');
    check(errors,[]);check(await texts(),{events:[],services:[]});
  });
}finally{
  await writeFile(resolve(out,'browser.json'),JSON.stringify({runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,harnessSha:process.env.GITHUB_SHA,referenceSha:process.env.SOURCE_SHA,checks,scenarios:results,errors},null,2));
  await browser.close();await new Promise(r=>server.close(r));
}
assert.equal(results.length,10);assert.ok(results.every(x=>x.pass));console.log('PASS: '+results.length+' scenarios, '+checks+' assertions');
