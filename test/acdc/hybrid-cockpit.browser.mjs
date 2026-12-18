import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(new URL('../../tools/browser-ci/package.json',import.meta.url));
const {chromium}=require('playwright-core');
const evidence=process.argv[2];if(!evidence||!process.env.CHROME_PATH)throw Error('Missing evidence or installed Chrome path');
mkdirSync(evidence,{recursive:true});
const base=JSON.parse(readFileSync(new URL('./uv-cases.json',import.meta.url),'utf8')).baseline;
const keys=['acPv','grid','dcPv','battery','conversion'];
// Expected values are explicit and independent of the renderer.
const cases=[
 {id:'V01',values:[800,400,0,250,940],dir:['pv-to-ac','idle','pv-to-dc','dc-to-battery','dc-to-ac'],power:[800,0,400,250,150]},
 {id:'V02',set:{s:0,q:0,mi:0,di:4,a:220,b:200,g:500},values:[0,0,500,200,280],dir:['idle','grid-to-ac','idle','dc-to-battery','ac-to-dc'],power:[0,500,0,200,200]},
 {id:'V03',set:{s:0,q:0,mi:0,di:-6,a:-280,b:-300,g:20},values:[0,0,20,-300,300],dir:['idle','grid-to-ac','idle','battery-to-dc','dc-to-ac'],power:[0,20,0,300,300]},
 {id:'V04',set:{di:-8,a:-380,b:0,g:-300},values:[800,400,-300,0,880],dir:['pv-to-ac','ac-to-grid','pv-to-dc','idle','dc-to-ac'],power:[800,300,400,0,400]},
 {id:'V05',set:{mi:'unavailable'},values:[800,'unknown',0,250,940],dir:['pv-to-ac','idle','unknown','dc-to-battery','dc-to-ac'],power:[800,0,'unknown',250,150]},
 {id:'V06',set:{du:0},values:[800,400,0,250,940],dir:['pv-to-ac','idle','pv-to-dc','dc-to-battery','unknown'],power:[800,0,400,250,'unknown']},
 {id:'V07',time:{di:null},values:[800,400,0,250,940],dir:['pv-to-ac','idle','pv-to-dc','dc-to-battery','unknown'],power:[800,0,400,250,'unknown']},
 {id:'V08',time:{b:97000},values:[800,400,0,250,940],dir:['pv-to-ac','idle','unknown','unknown','unknown'],power:[800,0,'unknown','unknown','unknown']},
 {id:'V09',set:{a:140},values:[800,400,0,250,660],dir:['pv-to-ac','idle','pv-to-dc','dc-to-battery','unknown'],power:[800,0,400,250,'unknown']},
 {id:'V10',contract:{dcBusConfirmed:false},values:[800,400,0,250,940],dir:['pv-to-ac','idle','unknown','unknown','unknown'],power:[800,0,'unknown','unknown','unknown']},
 {id:'V11',contract:{enabled:false},mode:'standard'},
 {id:'V12',time:{b:101000},values:[800,400,0,250,940],dir:['pv-to-ac','idle','pv-to-dc','unknown','dc-to-ac'],power:[800,0,400,'unknown',150]},
 {id:'V13',roles:{dcPvInput:{kind:'absent'},mpptOutput:{kind:'absent'}},values:[800,0,0,250,940],dir:['pv-to-ac','idle','idle','dc-to-battery','dc-to-ac'],power:[800,0,0,250,150],absent:true},
 {id:'V14',contract:{acBoundaryConfirmed:false},values:[800,400,0,250,'unknown'],dir:['unknown','unknown','pv-to-dc','dc-to-battery','unknown'],power:['unknown','unknown',400,250,'unknown']},
 {id:'V15',soc:null,values:[800,400,0,250,940],dir:['pv-to-ac','idle','pv-to-dc','dc-to-battery','dc-to-ac'],power:[800,0,400,250,150]},
 {id:'V16',soc:0,set:{s:8000,mi:60,q:3050,di:-20,a:-950,b:2000,g:-6000},values:[8000,3000,-6000,2000,2950],dir:['pv-to-ac','ac-to-grid','pv-to-dc','dc-to-battery','dc-to-ac'],power:[8000,6000,3000,2000,1000]}
];
function args(c){
 const a=structuredClone(base);a.contract.pvReference='bus-output';a.presentation={soc:Object.hasOwn(c,'soc')?c.soc:25};
 Object.assign(a.contract,c.contract);Object.assign(a.contract.roles,c.roles);
 for(const [k,v] of Object.entries(c.set??{}))a.states['sensor.ec_'+k].state=v;
 for(const [k,v] of Object.entries(c.time??{})){const attrs=a.states['sensor.ec_'+k].attributes;if(v===null)delete attrs.sample_ms;else attrs.sample_ms=v;}
 return a;
}
const fileMap={'/':'hybrid-cockpit.html','/hybrid-cockpit.mjs':'hybrid-cockpit.mjs','/hybrid-visual.mjs':'hybrid-visual.mjs','/ha-adapter.mjs':'ha-adapter.mjs','/hybrid-reference.mjs':'hybrid-reference.mjs'};
const server=createServer((req,res)=>{
 if(req.url==='/inter.woff2'){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve('tools/browser-ci/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')));return;}
 const upstream={'/upstream-common.js':'src/common.js','/upstream-flow-3d.js':'src/flow-3d.js'}[req.url];
 if(upstream){res.setHeader('content-type','text/javascript; charset=utf-8');res.end(readFileSync(resolve(upstream)));return;}
 const f=fileMap[req.url];if(!f){res.writeHead(req.url==='/favicon.ico'?204:404);res.end();return;}
 res.setHeader('content-type',f.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');res.end(readFileSync(new URL('./'+f,import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;const rows=[];let total=0;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1100,height:670}});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('requestfailed',r=>errors.push(r.url()+' '+r.failure()?.errorText));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.waitForFunction(()=>window.cockpitPrototypeReady===true);
 for(const font of ['inter','system'])for(const width of [1100,900,768,393,377,360,344,320,304]){
  await page.setViewportSize({width,height:670});
  await page.evaluate(async font=>{document.body.className='s3d '+font;if(font==='inter')await document.fonts.load('14px Inter');await document.fonts.ready;},font);
  for(const c of cases){
   let count=0;const tag=[font,width,c.id].join('/');
   const eq=(actual,expected,label)=>{assert.deepEqual(actual,expected,tag+' '+label);count++;};
   const ok=(actual,label)=>{assert.ok(actual,tag+' '+label);count++;};
   const mode=await page.evaluate(a=>window.renderCase(a),args(c));
   eq(mode,c.mode??'hybrid','mode');
   const d=await page.evaluate(()=>{
    const stage=document.querySelector('#stage'),house=document.querySelector('#house');
    const card=k=>stage.querySelector('[data-card="'+k+'"]');
    const box=e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,x:(r.left+r.right)/2,y:(r.top+r.bottom)/2};};
    const nodes=[card('ac'),card('dc'),card('grid'),card('battery'),house];
    return {hidden:stage.hidden,fallbackHidden:document.querySelector('#fallback').hidden,visibleCards:[...stage.querySelectorAll('[data-card]')].filter(e=>e.getClientRects().length).length,measurements:nodes.map(n=>({w:n.dataset.w,status:n.dataset.status,text:n.querySelector('.value').textContent})),
      boxes:nodes.map(box),stage:box(stage),width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
      svgCount:stage.querySelectorAll('.route').length,converterCount:stage.querySelectorAll('[data-card=converter],[data-line=grid-battery]').length,
      lines:[...stage.querySelectorAll('.route')].map(e=>{const s=getComputedStyle(e),len=e.getTotalLength();return {key:e.dataset.line,w:e.dataset.w,direction:e.dataset.direction,active:e.dataset.active,quality:e.dataset.quality,start:e.hasAttribute('marker-start'),end:e.hasAttribute('marker-end'),animation:s.animationName,geometry:Number.isFinite(len)&&len>0};}),
      overflows:nodes.flatMap(n=>[n,...n.querySelectorAll('h2,.value,.status')]).filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).length,
      font:getComputedStyle(document.body).fontFamily,fontLoaded:[...document.fonts].some(f=>f.family==='Inter'&&f.status==='loaded'),
      percentage:/\d\s*%/.test(house.innerText),assets:nodes.map(n=>({available:n.querySelector('.asset').dataset.available,svg:n.querySelectorAll('.asset>svg').length,aria:n.querySelector('.asset>svg')?.getAttribute('aria-label')??null})),soc:card('battery').querySelector('.soc').hidden?'unknown':card('battery').dataset.soc,socText:card('battery').querySelector('.soc').textContent,ring:stage.dataset.ring,ringCount:house.querySelectorAll('[data-neutral-ring]').length,coloredRing:[...house.querySelectorAll('.asset polyline:not([data-neutral-ring])')].some(e=>/stroke:\s*rgb\(/.test(e.getAttribute('style')??'')),endpoints:(()=>{const r=house.querySelector('[data-neutral-ring]');if(!r)return null;const t=stage.getBoundingClientRect(),q=r.getBoundingClientRect(),svg=stage.querySelector('#routes');const points=['acPv','grid','conversion'].map(k=>svg.querySelector('[data-line='+k+']')).map(e=>{const p=e.getPointAtLength(e.getTotalLength());return [p.x,p.y]});const expected=[[q.left-t.left,(q.top+q.bottom)/2-t.top],[q.right-t.left,(q.top+q.bottom)/2-t.top],[(q.left+q.right)/2-t.left,q.bottom-t.top]];return points.every((p,i)=>Math.abs(p[0]-expected[i][0])<1.6&&Math.abs(p[1]-expected[i][1])<1.6);})(),duplicateIds:(()=>{const ids=[...stage.querySelectorAll('[id]')].map(e=>e.id);return ids.length-new Set(ids).size;})()};
   });
   eq(d.hidden,!!c.mode,'stage visibility');eq(d.fallbackHidden,!c.mode,'fallback');
   eq(d.visibleCards,c.mode?0:4,'exact visible cards');
   eq(d.svgCount,5,'five net paths');eq(d.converterCount,0,'no visible inverter or grid-battery shortcut');
   ok(!d.percentage,'no unsupported source attribution');eq(d.width,width,'actual viewport');eq(d.scrollWidth,width,'no horizontal page overflow');
   ok(font==='inter'?d.font.startsWith('Inter')&&d.fontLoaded:d.font.startsWith('system-ui'),'font');
   eq(d.lines.map(l=>l.key),keys,'stable IDs');
   if(c.mode){ok(d.lines.every(l=>l.active==='false'&&!l.start&&!l.end),'hidden mode clears routes');ok(d.assets.every(a=>a.svg===0),'opt-out clears all 3D assets');eq(d.ring,'unavailable','no stale ring');}
   else{
    eq(d.measurements.map(m=>m.w),c.values.map(String),'tile watts');
    eq(d.measurements[1].status==='absent',!!c.absent,'absent not unavailable');
    for(let i=0;i<5;i++){const m=d.measurements[i];if(c.values[i]==='unknown'||(i===1&&c.absent))eq(m.text,'—','unknown or absent not zero');else ok(m.text.endsWith(' W'),'known power');}
    const [ac,dc,g,b,h]=d.boxes;
    ok(ac.b<=dc.t&&g.b<=b.t,'vertical stacking');
    ok(ac.r<=h.l&&dc.r<=h.l&&h.r<=g.l&&h.r<=b.l,'four corners around house');
    ok(ac.y<h.y&&g.y<h.y&&dc.y>h.y&&b.y>h.y,'house centered vertically');
    ok(Math.abs(ac.x-dc.x)<1&&Math.abs(g.x-b.x)<1,'columns aligned');
    eq(d.overflows,0,'no clipped card or house text');
    const soc=Object.hasOwn(c,'soc')?c.soc:25;
    const available=[true,c.values[1]!=='unknown'&&!c.absent,true,soc!==null,c.values[4]!=='unknown'];
    eq(d.assets.map(a=>a.svg),available.map(v=>v?1:0),'only valid assets');
    eq(d.assets.map(a=>a.available),available.map(String),'asset states');
    eq(d.assets.map(a=>a.aria),['PV AC','PV DC','Stromnetz','Akku','Haus'].map((l,i)=>available[i]?l:null),'original drawing accessible labels');
    eq(d.soc,soc===null?'unknown':String(soc),'independent SOC, zero is real');
    eq(d.socText,soc===null?'':'Ladestand '+soc+' %','SOC display');
    eq(d.ring,available[4]?'original-neutral':'unavailable','neutral ring');
    eq(d.ringCount,available[4]?1:0,'one neutral ring');
    ok(!d.coloredRing,'no unverified colored source segments');
    eq(d.endpoints,available[4]?true:null,'paths terminate at actual house ring');
    eq(d.duplicateIds,0,'no SVG ID collisions');
    for(let i=0;i<5;i++){const l=d.lines[i],expected=c.dir[i],p=c.power[i],active=typeof p==='number'&&p>0,back=active&&['ac-to-grid','battery-to-dc','ac-to-dc'].includes(expected);
     eq(l.direction,expected,'direction '+l.key);eq(l.w,String(p),'line watts '+l.key);
     eq(l.active,String(active),'active '+l.key);eq(l.start,back,'start marker '+l.key);eq(l.end,active&&!back,'end marker '+l.key);
     eq(l.animation,active?'forward':'none','animation '+l.key);ok(l.geometry,'nonempty geometry '+l.key);
     if((l.key==='dcPv'||l.key==='conversion')&&active)eq(l.quality,'estimated','derived measurement marked');
    }
   }
   if(c.id==='V01'&&[1100,393,304].includes(width))await page.screenshot({path:resolve(evidence,'V01-'+font+'-'+width+'.png'),animations:'disabled'});
   if(['V02','V03','V04','V05','V15','V16'].includes(c.id)&&width===393&&font==='inter')await page.screenshot({path:resolve(evidence,c.id+'-inter-393.png'),animations:'disabled'});
   rows.push({font,width,case:c.id,assertions:count});total+=count;console.log(tag+' '+count);
  }
 }
 assert.equal(rows.length,288);assert.equal(new Set(rows.map(r=>r.font+'/'+r.width+'/'+r.case)).size,288);
 for(const name of ['V01-inter-1100.png','V01-inter-393.png','V01-inter-304.png','V01-system-1100.png','V01-system-393.png','V01-system-304.png',...['V02','V03','V04','V05','V15','V16'].map(k=>k+'-inter-393.png')]){
  const buf=readFileSync(resolve(evidence,name));assert.equal(buf.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(buf.length>1024);assert.equal(buf.readUInt32BE(16),Number(name.match(/-(\d+)\.png$/)[1]));
 }
 writeFileSync(resolve(evidence,'screenshot-inventory.json'),JSON.stringify({count:12,verifiedPngHeaders:true},null,2));
 assert.deepEqual(errors,[]);
 writeFileSync(resolve(evidence,'visual-summary.json'),JSON.stringify({cases:rows.length,assertions:total,failed:0,chrome:browser.version(),rows},null,2));
 console.log('VISUAL CASES='+rows.length+' ASSERTIONS='+total);
}finally{await browser?.close();await new Promise(r=>server.close(r));}
