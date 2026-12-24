// Native Home Assistant frontend benchmark. All entities and credentials are synthetic.
// The actual HA components are used without replacement; the card editor is mounted
// inside the HA app's shadow root, with no live card preview and no saved changes.
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const [sourceArg,outArg]=process.argv.slice(2);
assert.ok(sourceArg&&outArg);
const source=resolve(sourceArg),out=resolve(outArg);
const {chromium}=createRequire(join(source,'tools/browser-ci/package.json'))('playwright-core');
const base='http://127.0.0.1:8123',clientId=base+'/',sleep=ms=>new Promise(r=>setTimeout(r,ms));
assert.equal(process.env.HA_URL,base,'only the isolated loopback HA is permitted');
const report={source:process.env.SOURCE_SHA,harness:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,haVersion:null,scope:'native HA frontend with standard default_config and recorder excluding synthetic states, isolated editor mount without preview; desktop and mobile viewport emulation',cases:[],errors:[],success:false};
let tokens,browser;
async function api(path,{method='GET',body,auth=true,form=false}={}){
 const headers={};if(auth){assert.ok(tokens?.access_token,'missing isolated token');headers.Authorization='Bearer '+tokens.access_token;}
 if(body!==undefined)headers['Content-Type']=form?'application/x-www-form-urlencoded':'application/json';
 const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:form?new URLSearchParams(body):JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!response.ok)throw Error(method+' '+path+' HTTP '+response.status);
 return response.json();
}
const definitions=new Map();
function makeConfig(size){
 function sensor(id,unit='W'){const eid='sensor.perf_'+id;definitions.set(eid,{unit_of_measurement:unit,friendly_name:'Synthetic '+id});return eid;}
 const c={type:'custom:energy-cockpit-flow-card',title:'Synthetic editor '+size,style:'3d',language:'de',pv:{entity:sensor('pv'),coupling:'ac'},pv2:{entity:sensor('dc_pv'),coupling:'dc',extra:[{entity:sensor('pv_voltage','V')}]},grid:{entity:sensor('grid')},battery:{power:sensor('shunt'),soc:sensor('soc','%'),extra:[{entity:sensor('bank_voltage','V')}]},inverter:{entity:sensor('inv_ac'),dc_entity:sensor('inv_dc'),mppt_entity:sensor('mppt')},consumer_lines:'compact'};
 const groups=size==='large'?[6,4,6,11,5,8]:[2];
 c.consumer_groups=groups.map((n,g)=>({name:'Group '+g,items:Array.from({length:n},(_,i)=>({name:'Device '+i,entity:sensor('consumer_'+g+'_'+i)}))}));
 if(size==='large')c.battery.modules=Array.from({length:3},(_,p)=>({name:'Pack '+p,soc:sensor('pack_soc_'+p,'%'),power:sensor('pack_power_'+p),capacity_kwh:14.3,extra:[{entity:sensor('pack_voltage_'+p,'V')}],cell_voltages:Array.from({length:16},(_,i)=>sensor('cell_'+p+'_'+i,'V'))}));
 return c;
}
const configs={small:makeConfig('small'),large:makeConfig('large')};
const tickId='sensor.perf_tick';definitions.set(tickId,{friendly_name:'Synthetic test feed',unit_of_measurement:'W'});
for(let i=0;definitions.size<1500;i++)definitions.set('sensor.perf_filler_'+i,{friendly_name:'Synthetic filler '+i,unit_of_measurement:'W'});
async function setState(id,state){return api('/api/states/'+id,{method:'POST',body:{state:String(state),attributes:definitions.get(id)}});}
const stat=a=>{if(!a.length)return null;const b=[...a].sort((x,y)=>x-y);return {samples:a.length,medianMs:b[Math.floor(b.length/2)],p95Ms:b[Math.ceil(b.length*.95)-1],maxMs:b.at(-1),totalMs:b.reduce((x,y)=>x+y,0)};};
let stamp=0;
try{
 const initial=await api('/api/onboarding',{auth:false});
 assert.ok(initial.find(x=>x.step==='user'&&!x.done),'fresh instance required');
 const user=await api('/api/onboarding/users',{method:'POST',auth:false,body:{name:'Synthetic Editor Test',username:'editor_perf',password:randomBytes(24).toString('hex'),client_id:clientId,language:'en'}});
 assert.ok(user.auth_code);
 const token=await api('/auth/token',{method:'POST',auth:false,form:true,body:{grant_type:'authorization_code',code:user.auth_code,client_id:clientId}});
 assert.ok(token.access_token&&token.refresh_token&&token.expires_in);
 tokens={...token,hassUrl:base,clientId,expires:Date.now()+token.expires_in*1000};
 await api('/api/onboarding/core_config',{method:'POST'});
 await api('/api/onboarding/analytics',{method:'POST'});
 await api('/api/onboarding/integration',{method:'POST',body:{client_id:clientId,redirect_uri:clientId}});
 const onboarding=await api('/api/onboarding',{auth:false});assert.ok(onboarding.every(x=>x.done),'all onboarding steps complete');
 let ha=await api('/api/config');for(let i=0;i<20&&!ha.components?.includes('default_config');i++){await sleep(1000);ha=await api('/api/config');}report.haVersion=ha.version;assert.equal(ha.version,process.env.HA_VERSION);assert.ok(ha.components?.includes('default_config')&&ha.components?.includes('recorder'),'standard HA frontend environment required');report.standardComponents=['default_config','recorder'];
 const bundleResponse=await fetch(base+'/local/ec-perf/energy-cockpit.js',{signal:AbortSignal.timeout(20000),redirect:'error'});assert.ok(bundleResponse.ok,'tagged bundle must be served');
 const digest=b=>createHash('sha256').update(b).digest('hex');report.bundleSha256=digest(await readFile(join(source,'dist/energy-cockpit.js')));assert.equal(digest(Buffer.from(await bundleResponse.arrayBuffer())),report.bundleSha256,'served bundle matches tag');
 report.frontendVersion=(await readFile(join(out,'frontend-version.txt'),'utf8')).trim();assert.equal(report.frontendVersion,process.env.EXPECTED_FRONTEND);
 report.imageIdentity=(await readFile(join(out,'image-identity.txt'),'utf8')).trim();
 const entries=[...definitions.entries()];
 for(let i=0;i<entries.length;i+=20){await Promise.all(entries.slice(i,i+20).map(([id,a])=>setState(id,a.unit_of_measurement==='V'?3.3:42)));}
 const seeded=(await api('/api/states')).filter(s=>s.entity_id.startsWith('sensor.perf_')).length;
 assert.equal(seeded,1500);report.syntheticStates=seeded;
 browser=await chromium.launch({headless:true});report.browser=browser.version();
 console.log(JSON.stringify({haVersion:report.haVersion,frontendVersion:report.frontendVersion,syntheticStates:seeded,browser:report.browser}));
 scenarioLoop: for(const profile of ['desktop','phone'])for(const size of ['small','large'])for(const live of [false,true]){
  const id=profile+'/'+size+'/'+(live?'live-feed':'no-feed'),errors=[],wsFailures=[];let phase='baseline';
  const safe=v=>String(v??'').replace(/(?:Bearer\\s+)[^\\s]+/gi,'Bearer [redacted]').replace(/eyJ[A-Za-z0-9_.-]{20,}/g,'[redacted]').replace(/[a-f0-9]{48}/gi,'[redacted]').slice(0,1000);
  const context=await browser.newContext({viewport:profile==='phone'?{width:390,height:844}:{width:1200,height:900},isMobile:profile==='phone',hasTouch:profile==='phone',locale:'en-US'});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  // Only the loopback test server may be accessed by the browser.
  await page.route('**/*',route=>{const url=route.request().url();return url.startsWith(base+'/')||url.startsWith('data:')||url.startsWith('blob:')?route.continue():route.abort();});
  page.on('pageerror',e=>errors.push({phase,name:safe(e.name),message:safe(e.message||e),stack:safe(e.stack)}));
  // Capture command identities and failed response metadata only, never raw frames or authentication payloads.
  page.on('websocket',ws=>{
   const pending=new Map();
   ws.on('framesent',({payload})=>{try{const m=JSON.parse(String(payload));if(Number.isInteger(m.id)&&typeof m.type==='string')pending.set(m.id,m.type);}catch{}});
   ws.on('framereceived',({payload})=>{try{const m=JSON.parse(String(payload));if(m.type==='result'&&Number.isInteger(m.id)){const command=pending.get(m.id);pending.delete(m.id);if(m.success===false&&wsFailures.length<100)wsFailures.push({phase,command:safe(command),code:safe(m.error?.code),message:safe(m.error?.message)});}}catch{}});
  });
  await page.addInitScript(({token,origin})=>{
   if(location.origin!==origin)return;
   localStorage.setItem('hassTokens',JSON.stringify(token));
   window.ecDiagnosticPhase='baseline';window.ecNativeDiagnostics=[];
   function clean(v){return String(v??'').replace(/(?:Bearer\s+)[^\s]+/gi,'Bearer [redacted]').replace(/eyJ[A-Za-z0-9_.-]{20,}/g,'[redacted]').replace(/[a-f0-9]{48}/gi,'[redacted]').slice(0,1000);}
   function record(kind,reason,extra={}){
    const r=reason&&typeof reason==='object'?reason:{message:reason};
    if(window.ecNativeDiagnostics.length<50)window.ecNativeDiagnostics.push({kind,phase:window.ecDiagnosticPhase,code:clean(r.code??r.error?.code),message:clean(r.message??r.error?.message),name:clean(r.name),stack:clean(r.stack),...extra});
   }
   window.addEventListener('unhandledrejection',ev=>record('unhandledrejection',ev.reason));
   window.addEventListener('error',ev=>{if(ev instanceof ErrorEvent)record('error',ev.error??ev.message,{filename:clean(ev.filename),line:ev.lineno});});
  },{token:tokens,origin:base});
  let stopFeed=false,feedPromise=null,feedError=null,sent=0;
  const partial={id,profile,size,live,native:false,interactions:[],updatesObserved:0};
  try{
   await page.goto(base+'/editor-perf/editor',{waitUntil:'domcontentloaded',timeout:45000});
   await page.waitForFunction(()=>{const root=document.querySelector('home-assistant');return root?.hass?.config?.version&&Object.keys(root.hass.states).filter(k=>k.startsWith('sensor.perf_')).length===1500&&typeof window.loadCardHelpers==='function';},{},{timeout:60000});
   assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.config.version),report.haVersion);
   await sleep(1200);
   const startupDiagnostics=await page.evaluate(()=>window.ecNativeDiagnostics??[]);
   if(errors.length||startupDiagnostics.length)throw Error('Isolated HA app reported errors before editor loaded');
   phase='bundle';await page.evaluate(()=>window.ecDiagnosticPhase='bundle');
   await page.addScriptTag({url:base+'/local/ec-perf/energy-cockpit.js'});
   await page.evaluate(async()=>{
    const root=document.querySelector('home-assistant');
    if(!root?.shadowRoot||!window.WD||!customElements.get('energy-cockpit-flow-card-editor'))throw Error('Real HA app or tagged editor unavailable');
    if(!await window.WD.ensureForm())throw Error('Real HA form could not be loaded');
    const native=customElements.get('ha-form');
    if(!native||typeof native.prototype.render!=='function'||!('updateComplete' in native.prototype))throw Error('Native Lit HA form missing');
   });
   phase='mount';await page.evaluate(()=>window.ecDiagnosticPhase='mount');
   const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');
   const startMetrics=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
   await page.evaluate(({config,live,tickId})=>{
    const root=document.querySelector('home-assistant'),editor=document.createElement('energy-cockpit-flow-card-editor');
    const host=document.createElement('div');host.id='ec-perf-host';
    host.style.cssText='position:fixed;inset:0;z-index:100000;overflow:auto;background:var(--primary-background-color,#fff);color:var(--primary-text-color,#202020);padding:12px;box-sizing:border-box';
    editor.style.cssText='display:block;width:100%;max-width:780px;margin:0 auto';host.appendChild(editor);
    const p={root,host,editor,live,tickId,initial:structuredClone(config),configEvents:0,updatesObserved:0,longTasks:[],frameGaps:[],running:true,mountStart:performance.now(),completed:null};
    window.ecPerf=p;
    editor.addEventListener('config-changed',ev=>{p.configEvents++;p.lastConfig=structuredClone(ev.detail.config);editor.setConfig(ev.detail.config);});
    p.observer=new PerformanceObserver(list=>{for(const t of list.getEntries())p.longTasks.push({start:t.startTime,duration:t.duration});});p.observer.observe({entryTypes:['longtask']});
    root.shadowRoot.appendChild(host);editor.hass=root.hass;editor.setConfig(structuredClone(config));
    let lastTick=root.hass.states[tickId]?.state,lastFrame=performance.now();
    const frame=now=>{
      if(!p.running)return;p.frameGaps.push(now-lastFrame);lastFrame=now;
      const h=root.hass,t=h.states[tickId]?.state;
      if(p.live&&t!==lastTick){lastTick=t;p.updatesObserved++;editor.hass=h;}
      requestAnimationFrame(frame);
    };requestAnimationFrame(frame);
    p.main=()=>editor.querySelector('ha-form:not([data-package-index])');
    p.section=path=>{let form=p.main(),section;for(const name of path.split('/')){section=[...(form?.shadowRoot?.querySelector('.root')?.children??[])].find(el=>el.localName==='ha-form-expandable'&&el.schema?.name===name);if(!section)return;form=section.shadowRoot?.querySelector('ha-form');}return section;};
    p.panel=name=>p.section(name)?.shadowRoot?.querySelector('ha-expansion-panel');
    p.countMounted=form=>{const a={forms:0,selectors:0,sections:0};if(!form?.shadowRoot)return a;a.forms++;for(const el of form.shadowRoot.querySelector('.root')?.children??[]){if(el.localName==='ha-selector')a.selectors++;if(el.localName==='ha-form-expandable'){a.sections++;const child=p.countMounted(el.shadowRoot?.querySelector('ha-form'));for(const k of Object.keys(a))a[k]+=child[k];}}return a;};
    p.countSchema=s=>{const a={fields:0,sections:0,entitySelectors:0};for(const x of s??[]){if(x.schema){a.sections++;const b=p.countSchema(x.schema);for(const k of Object.keys(a))a[k]+=b[k];}else{a.fields++;if(x.selector?.entity)a.entitySelectors++;}}return a;};
   },{config:configs[size],live,tickId});
   await page.waitForFunction(()=>{const p=window.ecPerf;return ['pv','grid','battery','consumer_groups'].every(name=>p.panel(name)?.shadowRoot?.querySelector('#summary'))&&p.main()?.shadowRoot?.querySelector('ha-selector');},{},{timeout:60000});
   partial.mount=await page.evaluate(()=>{const p=window.ecPerf,f=p.main();return {elapsedMs:performance.now()-p.mountStart,native:f instanceof customElements.get('ha-form')&&!!f.shadowRoot&&!!f.shadowRoot.querySelector('ha-selector'),schema:p.countSchema(f.schema),mounted:p.countMounted(f),stateCount:Object.keys(p.root.hass.states).filter(k=>k.startsWith('sensor.perf_')).length};});
   partial.native=partial.mount.native;assert.ok(partial.native);assert.equal(partial.mount.stateCount,1500);
   assert.equal(partial.mount.schema.fields,size==='large'?847:484,'same full schema as PERF-001');
   phase='interaction';await page.evaluate(()=>window.ecDiagnosticPhase='interaction');
   if(live){
    feedPromise=(async()=>{while(!stopFeed){await setState(tickId,++stamp);sent++;await sleep(150);}})().catch(e=>{feedError=String(e.message||e);});
   }
   for(let round=0;round<2;round++){const sequence=['pv','grid','battery'].flatMap(name=>[[name,true],[name,false]]);sequence.push(['consumer_groups',true]);if(round===0)sequence.push(['consumer_groups/0',true],['consumer_groups/0/items',true],['consumer_groups/0/items',false],['consumer_groups/0',false]);sequence.push(['consumer_groups',false]);for(const [name,expanded] of sequence){
     await page.evaluate(({name,expanded})=>{
      const p=window.ecPerf,panel=p.panel(name),summary=panel?.shadowRoot?.querySelector('#summary');
      if(!summary||panel.expanded===expanded)throw Error('Unexpected panel state '+name);
      summary.setAttribute('data-ec-perf-target','active');p.completed=null;
      let start=null;
      summary.addEventListener('click',()=>{start=performance.now();},{capture:true,once:true});
      panel.addEventListener('expanded-changed',()=>{
       const change=performance.now();
       requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const child=p.section(name).shadowRoot.querySelector('ha-form');
        p.completed={name,expected:expanded,expanded:panel.expanded,eventMs:start===null?null:change-start,paintProxyMs:start===null?null:performance.now()-start,nativeChild:!!child?.shadowRoot,visibleChildSelectors:child?.shadowRoot?.querySelectorAll('ha-selector').length??0};
       }));
      },{once:true});
     },{name,expanded});
     const wallStart=performance.now();
     await page.locator('[data-ec-perf-target="active"]').click({timeout:15000});
     await page.waitForFunction(()=>window.ecPerf.completed!==null,{},{timeout:15000});
     const measurement=await page.evaluate(({name})=>{const p=window.ecPerf;const m=p.completed;p.panel(name).shadowRoot.querySelector('#summary').removeAttribute('data-ec-perf-target');return m;},{name});
     measurement.playwrightWallMs=performance.now()-wallStart;measurement.round=round;
     partial.interactions.push(measurement);
     assert.equal(measurement.expanded,expanded);assert.ok(measurement.eventMs!==null&&measurement.paintProxyMs!==null);
     if(expanded){assert.ok(measurement.nativeChild,'opened native nested form');if(name!=='consumer_groups'&&!name.endsWith('/items'))assert.ok(measurement.visibleChildSelectors>0,'opened actual form selectors');}
     await sleep(350); // allow the native 300 ms expansion transition to finish
   }}
   stopFeed=true;if(feedPromise)await feedPromise;if(feedError)throw Error(feedError);
   const end=await page.evaluate(()=>{const p=window.ecPerf;p.running=false;p.observer.disconnect();return {updatesObserved:p.updatesObserved,configEvents:p.configEvents,longTasks:p.longTasks,frameGaps:p.frameGaps,mainConnected:p.main()?.isConnected,mountedFinal:p.countMounted(p.main())};});
   Object.assign(partial,end,{updatesSent:sent});
   assert.equal(partial.interactions.length,20);assert.ok(partial.mainConnected);
   assert.equal(partial.configEvents,0,'opening/closing must not alter config');
   if(live)assert.ok(partial.updatesObserved>=8,'not enough observed native backend ticks');else assert.equal(partial.updatesObserved,0);
   const endMetrics=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
   partial.cdpDelta=Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount'].filter(k=>startMetrics[k]!=null&&endMetrics[k]!=null).map(k=>[k,endMetrics[k]-startMetrics[k]]));
   const open=partial.interactions.filter(x=>x.expanded),close=partial.interactions.filter(x=>!x.expanded);
   partial.summary={openEvent:stat(open.map(x=>x.eventMs)),openPaintProxy:stat(open.map(x=>x.paintProxyMs)),closePaintProxy:stat(close.map(x=>x.paintProxyMs)),longTasks:stat(partial.longTasks.map(x=>x.duration)),frameGaps:stat(partial.frameGaps)};
   partial.browserDiagnostics=await page.evaluate(()=>window.ecNativeDiagnostics??[]);partial.wsFailures=wsFailures;
   assert.deepEqual(errors,[]);assert.deepEqual(partial.browserDiagnostics,[]);
   report.cases.push(partial);
   console.log(JSON.stringify({id,fields:partial.mount.schema.fields,selectors:partial.mount.schema.entitySelectors,mountMs:partial.mount.elapsedMs,interactions:partial.interactions.length,updatesSent:sent,updatesObserved:partial.updatesObserved,summary:partial.summary,cdp:partial.cdpDelta}));
  }catch(e){
   const browserDiagnostics=await Promise.race([page.evaluate(()=>window.ecNativeDiagnostics??[]).catch(()=>[]),sleep(2000).then(()=>[])]);
   report.errors.push({id,phase,message:String(e.message||e),pageErrors:errors,browserDiagnostics,wsFailures,partial});
   console.error(JSON.stringify({id,phase,message:safe(e.message||e),pageErrors:errors.slice(0,4),browserDiagnostics:browserDiagnostics.slice(0,4),wsFailures:wsFailures.slice(0,8),completedInteractions:partial.interactions.length}));
   if(phase==='baseline'&&(errors.length||browserDiagnostics.length))break scenarioLoop;
  }finally{stopFeed=true;if(feedPromise)await feedPromise;await context.close();}
 }
 assert.equal(report.cases.length,8,'all eight native scenarios required');assert.deepEqual(report.errors,[]);report.success=true;
}catch(e){if(!report.errors.length)report.errors.push({stage:'setup or final',message:String(e.message||e)});throw e;}
finally{if(browser)await browser.close();await writeFile(join(out,'editor-native-performance.json'),JSON.stringify(report,null,2)+'\n');}
