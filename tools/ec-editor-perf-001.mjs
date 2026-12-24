// Runs only in isolated CI. Real tagged Energy Cockpit editor; intentionally mocked ha-form.
// Timings describe editor JavaScript, NOT the Home Assistant form renderer or real-user latency.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const [sourceArg, outArg] = process.argv.slice(2);
assert.ok(sourceArg && outArg);
const source = resolve(sourceArg), out = resolve(outArg);
const require = createRequire(join(source, 'tools/browser-ci/package.json'));
const { chromium } = require('playwright-core');
const bundle = await readFile(join(source, 'dist/energy-cockpit.js'));
const report = {source:process.env.SOURCE_SHA,harness:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,scope:'actual tagged editor, mock ha-form, synthetic states; no HA renderer or real lag reproduction',cases:[],errors:[],success:false};
const browser = await chromium.launch({headless:true});
report.browser = browser.version();
try {
 for (const profile of ['desktop','phone']) for (const size of ['small','large']) for (const live of [false,true]) {
   const page = await browser.newPage({viewport:profile==='phone'?{width:390,height:844}:{width:1200,height:900},isMobile:profile==='phone',hasTouch:profile==='phone',locale:'de-DE'});
   const id = profile+'/'+size+'/'+(live?'interleaved-60':'no-updates');
   const errors=[];
   page.on('pageerror', e=>errors.push(String(e.stack||e)));
   try {
    await page.route('**/*', route=>{
      const u=route.request().url();
      if(u==='http://editor.test/') return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><script src="/energy-cockpit.js"></script><body></body>'});
      if(u==='http://editor.test/energy-cockpit.js') return route.fulfill({contentType:'application/javascript',body:bundle});
      errors.push('Unexpected request: '+u);return route.abort();
    });
    await page.goto('http://editor.test/');
    await page.evaluate(({size})=>{
      const metrics={main:{schema:0,hass:0,data:0},pack:{schema:0,hass:0,data:0},translate:0,translateMs:[],schemaBuild:0,schemaBuildMs:[],configEvents:0};
      window.metrics=metrics;
      customElements.define('ha-form',class extends HTMLElement{
        get kind(){return this.hasAttribute('data-package-index')?'pack':'main';}
        set hass(v){metrics[this.kind].hass++;this._h=v;}get hass(){return this._h;}
        set schema(v){metrics[this.kind].schema++;this._s=v;}get schema(){return this._s;}
        set data(v){metrics[this.kind].data++;this._d=v;}get data(){return this._d;}
      });
      const wd=window.WD;
      if(!wd||typeof wd.flowForm!=='function'||typeof wd.trSchema!=='function') throw Error('Editor instrumentation unavailable');
      const tr=wd.trSchema;let depth=0;
      wd.trSchema=function(...args){
        const top=depth++===0,t=performance.now();
        try{return tr.apply(this,args);}finally{depth--;if(top){metrics.translate++;metrics.translateMs.push(performance.now()-t);}}
      };
      const build=wd.flowForm;
      wd.flowForm=function(...args){const t=performance.now();try{return build.apply(this,args);}finally{metrics.schemaBuild++;metrics.schemaBuildMs.push(performance.now()-t);}};
      const states=Object.fromEntries(Array.from({length:1500},(_,i)=>['sensor.synthetic_'+i,{state:'42',attributes:{friendly_name:'Synthetic '+i,unit_of_measurement:'W'}}]));
      function sensor(id,u='W'){states['sensor.'+id]={state:'42',attributes:{friendly_name:id,unit_of_measurement:u}};return 'sensor.'+id;}
      const c={type:'custom:energy-cockpit-flow-card',title:'Synthetic editor',style:'3d',language:'de',pv:{entity:sensor('pv'),coupling:'ac'},pv2:{entity:sensor('dc_pv'),coupling:'dc',extra:[{entity:sensor('pv_voltage','V')}]},grid:{entity:sensor('grid')},battery:{power:sensor('shunt'),soc:sensor('soc','%'),extra:[{entity:sensor('bank_voltage','V')}]},inverter:{entity:sensor('inv_ac'),dc_entity:sensor('inv_dc'),mppt_entity:sensor('mppt')},consumer_lines:'compact'};
      const groups=size==='large'?[6,4,6,11,5,8]:[2];
      c.consumer_groups=groups.map((n,g)=>({name:'Group '+g,items:Array.from({length:n},(_,i)=>({name:'Device '+i,entity:sensor('consumer_'+g+'_'+i)}))}));
      if(size==='large')c.battery.modules=Array.from({length:3},(_,p)=>({name:'Pack '+p,soc:sensor('pack_soc_'+p,'%'),power:sensor('pack_power_'+p),capacity_kwh:14.3,extra:[{entity:sensor('pack_voltage_'+p,'V')}],cell_voltages:Array.from({length:16},(_,i)=>sensor('cell_'+p+'_'+i,'V'))}));
      window.original=structuredClone(c);window.config=structuredClone(c);
      window.hass={language:'de',locale:{language:'de',number_format:'language'},states,localize:()=>''};
      const editor=document.createElement('energy-cockpit-flow-card-editor');window.editor=editor;
      editor.addEventListener('config-changed',ev=>{metrics.configEvents++;window.config=structuredClone(ev.detail.config);editor.setConfig(window.config);});
      const start=performance.now();document.body.appendChild(editor);editor.hass=window.hass;editor.setConfig(structuredClone(c));window.started=start;
      window.countSchema=(schema)=>{const a={fields:0,sections:0,entitySelectors:0};for(const s of schema||[]){if(s.schema){a.sections++;const child=window.countSchema(s.schema);for(const k of Object.keys(a))a[k]+=child[k];}else{a.fields++;if(s.selector?.entity)a.entitySelectors++;}}return a;};
    },{size});
    const main=page.locator('ha-form:not([data-package-index])');
    await main.waitFor({state:'attached',timeout:10000});
    const result=await page.evaluate(async({live,size})=>{
      const editor=window.editor, form=editor.querySelector('ha-form:not([data-package-index])'),m=window.metrics;
      const snapshot=()=>structuredClone(m);
      const initial={elapsedMs:performance.now()-window.started,counts:window.countSchema(form.schema),groupItems:window.countSchema(form.schema.find(s=>s.name==='consumer_groups').schema.filter(x=>x.schema).flatMap(x=>x.schema.filter(y=>y.name==='items').flatMap(y=>y.schema))),counters:snapshot()};
      const phaseStart=snapshot(), editMs=[],updateMs=[];
      function update(i){
        const states={...window.hass.states};
        const id='sensor.synthetic_'+(i%1500);states[id]={...states[id],state:String(i)};
        window.hass={...window.hass,states};const t=performance.now();editor.hass=window.hass;updateMs.push(performance.now()-t);
      }
      for(let i=0;i<12;i++){
        if(live)for(let k=0;k<5;k++)update(i*5+k);
        const value={...structuredClone(window.config),title:'Edit '+i};
        form.data=value;
        const t=performance.now();
        form.dispatchEvent(new CustomEvent('value-changed',{detail:{value},bubbles:true,composed:true}));
        editMs.push(performance.now()-t);
        await new Promise(r=>requestAnimationFrame(r));
      }
      const after=snapshot();
      const packBefore=structuredClone(window.config.battery.modules??[]);
      const preserve=JSON.stringify(packBefore)===JSON.stringify(window.original.battery.modules??[])&&JSON.stringify(window.config.consumer_groups)===JSON.stringify(window.original.consumer_groups);
      return {initial,phaseStart,after,editMs,updateMs,preserve,finalTitle:window.config.title,sensors:Object.keys(window.hass.states).length,mainStillConnected:form.isConnected};
    },{live,size});
    assert.equal(result.after.configEvents-result.phaseStart.configEvents,12,'12 edits must emit exactly 12 config events');
    assert.equal(result.finalTitle,'Edit 11');
    assert.ok(result.preserve,'groups and modules preserved');
    assert.ok(result.mainStillConnected,'main form not replaced during identical-schema edits');
    assert.equal(result.updateMs.length,live?60:0);
    assert.equal(result.after.main.hass-result.phaseStart.main.hass,live?60:0,'main form hass forwarding count');
    assert.equal(result.after.schemaBuild-result.phaseStart.schemaBuild,12,'dynamic rebuild count');
    assert.equal(result.after.translate-result.phaseStart.translate,12,'dynamic translation count');
    // Separately inspect the actual package editor, its 16 cell selectors and HA forwarding.
    let packageDiagnostic=null;
    if(size==='large'){
      const panel=page.locator('details[data-hy-packages]');
      await panel.locator('summary').click();
      await panel.locator('[data-package-index="0"] [data-package-action="edit"]').click();
      const pack=panel.locator('ha-form[data-package-index="0"]');
      await pack.waitFor({state:'attached',timeout:10000});
      packageDiagnostic=await page.evaluate(()=>{
        const form=window.editor.querySelector('ha-form[data-package-index="0"]'),m=window.metrics;
        const before=m.pack.hass,mainBefore=m.main.hass;
        for(let i=0;i<10;i++)window.editor.hass={...window.hass,stamp:i};
        return {counts:window.countSchema(form.schema),cellRows:form.schema.find(s=>s.name==='cell_voltages').schema.length,packUpdates:m.pack.hass-before,mainUpdates:m.main.hass-mainBefore};
      });
      assert.equal(packageDiagnostic.cellRows,17,'16 populated cells and one free');
      assert.equal(packageDiagnostic.packUpdates,10);assert.equal(packageDiagnostic.mainUpdates,10);
      await panel.locator('[data-package-action="cancel"]').click();
    }
    assert.deepEqual(errors,[]);
    const stats=a=>{if(!a.length)return null;const b=[...a].sort((x,y)=>x-y);return {samples:a.length,medianMs:b[Math.floor(b.length/2)],p95Ms:b[Math.ceil(b.length*.95)-1],maxMs:b.at(-1),totalMs:b.reduce((x,y)=>x+y,0)};};
    const row={id,profile,size,live,...result,packageDiagnostic,summary:{edit:stats(result.editMs),update:stats(result.updateMs),schemaBuild:stats(result.after.schemaBuildMs.slice(result.phaseStart.schemaBuildMs.length)),translate:stats(result.after.translateMs.slice(result.phaseStart.translateMs.length))}};
    report.cases.push(row);
    console.log(JSON.stringify({id,fields:result.initial.counts,groupItems:result.initial.groupItems,mainHass:result.after.main.hass-result.phaseStart.main.hass,schemaBuilds:result.after.schemaBuild-result.phaseStart.schemaBuild,translations:result.after.translate-result.phaseStart.translate,packageDiagnostic,summary:row.summary}));
   }catch(e){report.errors.push({id,message:String(e.stack||e),pageErrors:errors});console.error(id,String(e));}
   finally{await page.close();}
 }
 assert.equal(report.cases.length,8,'all eight scenarios required');
 assert.deepEqual(report.errors,[]);
 for(const profile of ['desktop','phone']) for(const live of [false,true]){
   const small=report.cases.find(x=>x.profile===profile&&x.live===live&&x.size==='small');
   const large=report.cases.find(x=>x.profile===profile&&x.live===live&&x.size==='large');
   assert.ok(large.initial.counts.fields>small.initial.counts.fields,'large schema must be larger');
 }
 report.success=true;
}finally{
 await browser.close();
 await writeFile(join(out,'editor-performance.json'),JSON.stringify(report,null,2)+'\n');
}
