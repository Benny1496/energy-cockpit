import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(new URL('../../tools/browser-ci/package.json',import.meta.url));
const {chromium}=require('playwright-core');
const evidence=process.argv[2];if(!evidence||!process.env.CHROME_PATH)throw Error('missing evidence or installed Chrome');
mkdirSync(evidence,{recursive:true});
const paths={'/':'test/acdc/native-layout.html','/test/_icons.js':'test/_icons.js','/test/_theme.js':'test/_theme.js','/dist/energy-cockpit.js':'dist/energy-cockpit.js','/inter.woff2':'tools/browser-ci/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'};
const server=createServer((req,res)=>{const url=new URL(req.url,'http://127.0.0.1').pathname,p=paths[url];if(!p){res.writeHead(url==='/favicon.ico'?204:404);res.end();return;}res.setHeader('content-type',p.endsWith('html')?'text/html; charset=utf-8':p.endsWith('woff2')?'font/woff2':'text/javascript; charset=utf-8');res.end(readFileSync(resolve(p)));});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;const rows=[];
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox','--hide-scrollbars']});
 const page=await browser.newPage({viewport:{width:1592,height:1000},deviceScaleFactor:1});
 const fixedTime=new Date('2026-12-18T15:00:00Z');
 await page.clock.setFixedTime(fixedTime);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port+'/?still=1');
 await page.waitForFunction(()=>window.nativeReady===true);
 const inspect=()=>page.evaluate(()=>{
  const e=document.querySelector('energy-cockpit-flow-card'),r=e.shadowRoot,q=s=>r.querySelector(s),text=s=>q(s)?.textContent.trim()??null;
  const box=x=>{if(!x)return null;const p=x.getBoundingClientRect();return {l:p.left,r:p.right,t:p.top,b:p.bottom,x:(p.left+p.right)/2,y:(p.top+p.bottom)/2,w:p.width,h:p.height};};
  const get=k=>{const el=q('[data-k="'+k+'"]');if(!el)return null;return {box:box(el),label:el.querySelector('.lbl')?.textContent,value:el.querySelector('.val')?.innerText,status:el.querySelector('.tag')?.textContent,sub:el.querySelector('.sub')?.innerText,svg:q('[data-o="'+k+'"] svg')?.outerHTML};};
  const homeSvg=q('[data-o="home"] svg'),wrap=q('.wrap'),home=box(q('[data-o="home"]')),groups=[...r.querySelectorAll('.grp')].map(e=>({label:e.querySelector('.lbl')?.innerText??e.innerText,html:e.innerText}));
  const leaves=[...r.querySelectorAll('.node .lbl,.node .num,.node .unit,.node .tag,.node .sub')].filter(e=>e.getClientRects().length&&e.clientWidth>0);
  return {now:Date.now(),pv:get('pv'),pv2:get('pv2'),grid:get('grid'),bat:get('bat'),home,homeSvg:homeSvg?.outerHTML,homeValue:text('.core .num'),homeUnit:text('.core .unit'),mix:text('.mix'),trees:[...(homeSvg?.querySelectorAll('circle')??[])].filter(c=>c.getAttribute('fill')==='url(#homegr)').length,
    compact:wrap.classList.contains('cmp'),stage:box(q('.stage')),layout:getComputedStyle(q('.layout')).gridTemplateAreas,groups,header:!!q('header'),cardWidth:e.getBoundingClientRect().width,pageWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
    clipped:leaves.filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.textContent),
    pv2Active:!!q('.link[data-l="pv2"].on'),font:getComputedStyle(document.body).fontFamily,fontLoaded:[...document.fonts].some(f=>f.family==='Inter'&&f.status==='loaded')};
 });
 for(const font of ['inter','system'])for(const width of [1592,1100,393,304]){
   await page.setViewportSize({width,height:1000});
   await page.evaluate(async font=>{document.body.className=font;if(font==='inter')await document.fonts.load('14px Inter');await document.fonts.ready;},font);
   for(const variant of ['night','day']){
    let n=0;const tag=[font,width,variant].join('/');const eq=(a,b,l)=>{assert.deepEqual(a,b,tag+' '+l);n++;};const ok=(a,l)=>{assert.ok(a,tag+' '+l);n++;};
    const states=[];
    for(const added of [false,true]){
      await page.evaluate(({variant,added})=>window.mountNative(variant,added),{variant,added});
      await page.waitForFunction(()=>{const e=document.querySelector('energy-cockpit-flow-card');return !!e?.shadowRoot?.querySelector('[data-o="home"] svg')&&e.shadowRoot.querySelector('.core .num')?.textContent!=='—';});
      await page.waitForTimeout(700);
      const d=await inspect();states.push(d);
      eq(d.now,fixedTime.getTime(),'fixed snapshot time');eq(d.pageWidth,width,'viewport');eq(d.cardWidth,width,'native card width');ok(d.scrollWidth<=width+1,'page not horizontally clipped');ok(d.header,'original header');ok(d.groups.length>=6,'original consumer groups');
      ok(font==='inter'?d.font.startsWith('Inter')&&d.fontLoaded:d.font.startsWith('system-ui'),'font');
      ok(d.homeSvg&&d.pv.svg&&d.grid.svg&&d.bat.svg,'original drawings');
      ok(!d.compact?d.trees>0:true,'original detailed trees when noncompact');
      eq(!!d.pv2,added,'extra tile only when enabled');
      if(added){ok(d.pv2.svg&&d.pv2.label.includes('DC-PV'),'native PV2 graphical tile');eq(d.pv2Active,false,'zero placeholder never active');ok(d.pv.box.b<=d.pv2.box.t+1,'second PV below original PV');ok(d.grid.box.b<=d.bat.box.t+1,'grid over battery');ok(d.pv.box.r<=d.home.x&&d.pv2.box.r<=d.home.x&&d.grid.box.l>=d.home.x&&d.bat.box.l>=d.home.x,'four corners around native house');}
      if(variant==='night'&&font==='inter')await page.screenshot({path:resolve(evidence,'native-'+width+'-'+(added?'extra':'original')+'.png'),animations:'disabled'});
    }
    const [a,b]=states;
    eq(b.homeSvg,a.homeSvg,'house SVG byte-for-byte identical, including trees/ring');
    eq(b.trees,a.trees,'tree count');eq(b.homeValue,a.homeValue,'house power unchanged');eq(b.homeUnit,a.homeUnit,'house unit unchanged');eq(b.mix,a.mix,'same original source mix with zero placeholder');
    for(const k of ['pv','grid','bat']){eq(b[k].svg,a[k].svg,k+' original SVG identical');eq(b[k].value,a[k].value,k+' original value');eq(b[k].status,a[k].status,k+' original status');eq(b[k].label,a[k].label,k+' original label');eq(b[k].sub,a[k].sub,k+' original details');}
    eq(b.groups,a.groups,'original consumer group contents unchanged');eq(b.compact,a.compact,'same original mode');
    // Keep diagnostics, not an unconditional pixel/overflow claim for the existing card.
    rows.push({font,width,variant,assertions:n,treeCount:a.trees,clippedOriginal:a.clipped,clippedExtra:b.clipped,layout:b.layout});console.log(tag+' '+n+' trees='+a.trees);
   }
 }
 assert.equal(rows.length,16);assert.equal(new Set(rows.map(r=>r.font+'/'+r.width+'/'+r.variant)).size,16);assert.deepEqual(errors,[]);
 const assertions=rows.reduce((s,r)=>s+r.assertions,0);
 const screenshotNames=[1592,1100,393,304].flatMap(w=>['original','extra'].map(x=>'native-'+w+'-'+x+'.png'));
 for(const name of screenshotNames){const buf=readFileSync(resolve(evidence,name));assert.equal(buf.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(buf.length>1024);}
 writeFileSync(resolve(evidence,'native-layout-summary.json'),JSON.stringify({cases:rows.length,assertions,failed:0,screenshots:screenshotNames,rows},null,2));
 console.log('NATIVE CASES='+rows.length+' ASSERTIONS='+assertions);
}finally{await browser?.close();await new Promise(r=>server.close(r));}
