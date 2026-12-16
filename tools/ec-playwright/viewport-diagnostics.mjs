// Separate viewport diagnostics, never changes original test results or product CSS.
import { readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { registerReferenceFont } from './font-diagnostics.mjs';
export async function inspectViewports(browser,origin,output,mode,fontPath,sourceSha){
  const report={kind:'additional-viewport-diagnostic',sourceSha,mode,runId:process.env.GITHUB_RUN_ID,harnessSha:process.env.GITHUB_SHA,rows:[],complete:false};
  for(const [width,textSize] of [[320,'normal'],[360,'gross'],[393,'sehr_gross']]){
    for(const variant of ['fixed-card','natural-mobile-width']){
      const id=width+'-'+textSize+'-'+variant,viewport={width:variant==='fixed-card'?width+16:width,height:1000};
      const row={id,width,textSize,variant,viewport,pageErrors:[],requestErrors:[],console:[]};report.rows.push(row);
      let ctx,page;
      try{
        ctx=await browser.newContext({locale:'de-DE',timezoneId:'Europe/Berlin',viewport,deviceScaleFactor:1,serviceWorkers:'block'});
        await ctx.route('**/*',async route=>{
          const u=route.request().url();
          if(u.startsWith(origin+'/')||u.startsWith('data:')||u.startsWith('blob:'))return route.continue();
          const icon=/^https:\/\/cdn\.jsdelivr\.net\/npm\/@mdi\/svg@7\.4\.47\/svg\/([a-z0-9-]+)\.svg$/.exec(u);
          if(icon&&route.request().method()==='GET'){
            try{return await route.fulfill({status:200,contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:await readFile(new URL('./node_modules/@mdi/svg/svg/'+icon[1]+'.svg',import.meta.url))});}catch(e){row.requestErrors.push(String(e));return route.abort();}
          }
          row.requestErrors.push('Blocked '+u);return route.abort();
        });
        await registerReferenceFont(ctx,mode,fontPath);
        page=await ctx.newPage();
        page.on('pageerror',e=>row.pageErrors.push(String(e)));
        page.on('crash',()=>row.pageErrors.push('page crashed'));
        page.on('requestfailed',q=>row.requestErrors.push(q.url()+' '+q.failure()?.errorText));
        page.on('response',q=>{if(q.status()>=400)row.requestErrors.push(q.status()+' '+q.url());});
        page.on('console',q=>{if(['warning','error'].includes(q.type()))row.console.push(q.type()+': '+q.text());});
        const nav=await page.goto(origin+'/test/flow-3d.html?still=1',{waitUntil:'domcontentloaded',timeout:30000});
        if(!nav?.ok())throw Error('Navigation failure');
        await page.evaluate(async({width,textSize,variant})=>{
          // Same inputs as the original two layout loops, using the original fixture helpers.
          const host=document.getElementById('host');
          if(variant==='fixed-card'){host.style.maxWidth='none';host.style.width=width+'px';host.style.height='0';}
          else{host.style.maxWidth='none';host.style.width='';host.style.height='';}
          if(textSize==='normal')mount({...cases.zwei,fit_screen:false,compact:'immer'},hassFor());
          else mount({...base,fit_screen:false,compact:'immer',text_size:textSize},hassFor({'sensor.pv':S(12340),'sensor.grid':S(-8765),'sensor.bat':S(-9999)}));
          await wait(500);
        },{width,textSize,variant});
        row.measurement=await page.evaluate(()=>{
          const card=document.querySelector('#host > energy-cockpit-flow-card'),root=card.shadowRoot,wrap=root.querySelector('.wrap');
          const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height};};
          const nodes=[...root.querySelectorAll('.node[data-k]')].filter(n=>n.offsetParent).map(n=>{
            const b=rect(n);
            const elements=[...n.querySelectorAll('.lbl,.val,.num,.unit,.tag,.soc-row')].filter(x=>x.offsetParent).map(x=>{
              const r=rect(x),cs=getComputedStyle(x),range=document.createRange();range.selectNodeContents(x);
              const limit=x.classList.contains('soc-row')?1.8*Math.max(...[x,...x.children].map(y=>parseFloat(getComputedStyle(y).fontSize)*1.25)):null;
              return {className:x.className,text:x.textContent.trim(),rect:r,scrollWidth:x.scrollWidth,clientWidth:x.clientWidth,textWidth:range.getBoundingClientRect().width,contentWidth:x.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),fontFamily:cs.fontFamily,fontSize:cs.fontSize,letterSpacing:cs.letterSpacing,padding:[cs.paddingLeft,cs.paddingRight],fits:x.scrollWidth<=x.clientWidth+1&&r.right<=b.right+0.5&&r.left>=b.left-0.5&&(limit===null||r.height<limit)};
            });
            return {key:n.dataset.k,rect:b,elements,fits:elements.every(x=>x.fits)};
          });
          return {innerWidth,documentWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,card:rect(card),host:rect(card.parentElement),wrap:wrap.className,config:{compact:card._c.compact,textSize:card._c.text_size||'normal'},fontLoad:window.__ecInterLoad||null,nodes,bad:nodes.filter(n=>!n.fits).map(n=>n.key)};
        });
        const session=await ctx.newCDPSession(page);await session.send('DOM.enable');await session.send('CSS.enable');
        const {root}=await session.send('DOM.getDocument',{depth:0});
        const {nodeId:card}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#host > energy-cockpit-flow-card'});
        const {node}=await session.send('DOM.describeNode',{nodeId:card,depth:1,pierce:true});
        const {nodeIds}=await session.send('DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[node.shadowRoots[0].backendNodeId]});
        row.glyphs=[];
        for(const n of row.measurement.nodes.filter(n=>['pv','pv2','grid','bat','bat2'].includes(n.key))){
          for(const kind of ['tag','num']){
            if(!n.elements.some(e=>e.className.split(/\s+/).includes(kind)&&e.text))continue;
            const {nodeId}=await session.send('DOM.querySelector',{nodeId:nodeIds[0],selector:'.node[data-k="'+n.key+'"] .'+kind});
            if(!nodeId)throw Error('Missing glyph target '+n.key+'/'+kind);
            const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
            row.glyphs.push({key:n.key,kind,fonts});
          }
        }
        await page.screenshot({path:resolve(output,'viewport-'+id+'.png'),fullPage:true,timeout:10000});
        const glyphs=row.glyphs.flatMap(x=>x.fonts).filter(x=>x.glyphCount>0);
        const m=row.measurement;
        row.complete=m.innerWidth===viewport.width&&m.wrap.includes('cmp')&&m.config.textSize===textSize&&m.nodes.length>0&&m.nodes.every(x=>x.elements.length>0)&&glyphs.length>0&&(mode!=='inter'||(m.fontLoad?.status==='loaded'&&glyphs.some(f=>f.isCustomFont&&/Inter/i.test(f.familyName))))&&(variant!=='fixed-card'||Math.abs(m.card.width-width)<=1)&&row.pageErrors.length===0&&row.requestErrors.length===0;
        console.log('VIEWPORT '+mode+' '+id+' card='+m.card.width+' bad='+m.bad.join(',')+' complete='+row.complete);
      }catch(e){row.error=String(e.stack||e);row.complete=false;}
      finally{if(ctx)await ctx.close();}
    }
  }
  report.complete=report.rows.length===6&&report.rows.every(x=>x.complete);
  await writeFile(resolve(output,'viewport-diagnostics.json'),JSON.stringify(report,null,2)+'\n');
  if(!report.complete)throw Error('Incomplete viewport diagnostics '+mode);
}
