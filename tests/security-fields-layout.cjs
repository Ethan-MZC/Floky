'use strict';
// Synthetic reviewer data only, in a fresh offline Chromium profile. The panel
// uses its real frame, styles and event handlers, with no extension privileges.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
const asset = name => fs.readFileSync(path.join(__dirname,'../extension',name),'utf8');
const html = asset('security-panel.html').replace(/<script\b[^>]*><\/script>|<(?:img|link)\b[^>]*>/g,'');
const flow = '1'.repeat(32);
const field = 'u_account.wallet';
const fixture = {version:1,role:'reviewer',flow,revision:9,rules:[],
  steps:[{id:0,kind:'trigger',parent:null},{id:1,kind:'log',parent:null}],
  findings:[{channel:'log',destination:'internal',source:0,via:[],sink:1,category:'credential',
    status:'deny',reason:'credential',masked:false}],
  discovery:{partial:true,fields:[
    {path:field,category:'unknown',locked:false,origins:[
      {kind:'include',use:'read',step:1,method:'PaymentReader.getAddress'},
      {kind:'script',use:'write',step:1,method:''}]},
    {path:'u_account.owner',category:'identifier',locked:true,origins:[
      {kind:'pill',use:'read',step:0,method:''}]},
    {path:'u_demo_'+('controller_'.repeat(5))+'node.endpoint',category:'rpc_endpoint',locked:false,
      origins:[{kind:'script',use:'query',step:1,method:''}]}
  ]}};

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FK_BROWSER});
  try {
    for (const locale of ['ko','en']) {
      const faults=[];
      const page=await browser.newPage({offline:true,colorScheme:locale==='ko'?'light':'dark'});
      page.setDefaultTimeout(4000);
      page.on('pageerror',e=>faults.push(e.message));
      page.on('request',()=>faults.push('unexpected network request'));
      await page.setContent('<body style="margin:0"><div id="host"></div></body>');
      await page.evaluate(css=>{
        const root=document.querySelector('#host').attachShadow({mode:'open'});
        const style=document.createElement('style'),frame=document.createElement('iframe');
        style.textContent=css;frame.id='fk-security-view';
        // As in the Studio binding, dropping the active security projection
        // while open closes the frame and invalidates a pending action.
        frame.flokyBinding={notify(data){
          if (frame.dataset.open && !data) {
            frame.hidden=true;
            frame.dispatchEvent(new Event('floky-view-change'));
          }
        },select(){},back(){}};
        root.append(style,frame);
      },asset('integrated-security.css'));
      const frame=page.frames()[1];
      await frame.setContent(html);
      for(const file of ['diagram.css','security.css']) await frame.addStyleTag({content:asset(file)});
      await frame.evaluate(({locale,fixture})=>{
        const event={addListener(){}};
        window.chrome.i18n={getUILanguage:()=>locale,getMessage:key=>key};
        window.chrome.tabs={onUpdated:event,onActivated:event};
        window.mock={fixture,writes:0};
        window.flokySecurityReader={locate:()=>({key:'flow',documentKey:'doc',instance:{environment:'B'}}),
          read:()=>{
            if(window.mock.republishing){window.mock.republishing=false;return {error:'stale'};}
            return {model:structuredClone(fixture)};
          },
          apply(editor,model,changes) {
            if (editor.key!=='flow' || model.revision!==fixture.revision || !model.editToken ||
                model.editToken!==fixture.editToken || Object.keys(changes).join()!=='u_account.wallet')
              throw Error('Unexpected update');
            window.mock.writes++;
            if (window.mock.writes===1) window.mock.republishing=true;
            fixture.discovery.fields[0].category=changes['u_account.wallet'];
            fixture.editToken=String(window.mock.writes).repeat(32);
            return {revision:++fixture.revision};
          }};
      },{locale,fixture});
      for(const file of ['diagram-icons.js','diagram-tree.js','diagram-viewport.js','security-panel.js'])
        await frame.addScriptTag({content:asset(file)});
      assert.deepEqual(faults,[]);
      await frame.click('.fields-tab');
      await frame.waitForSelector('.field-search');
      const fits=async()=>assert.deepEqual(await frame.evaluate(()=>Array.from(
        document.querySelectorAll('body,aside,.review-list,.field-line,.field-group,.draft-actions,.tabs'))
        .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className)),[]);
      for(const width of [280,320,400,600]){
        await page.setViewportSize({width,height:760});
        await frame.getByLabel(field,{exact:true}).selectOption('wallet_address');
        await fits();
        if (process.env.FK_CAPTURE) await page.screenshot({path:path.join(process.env.FK_CAPTURE,
          'fields-'+locale+'-'+width+'.png')});
        await frame.click('.draft-preview');
        assert.deepEqual(JSON.parse(await frame.locator('.draft-json').inputValue()),
          {revision:10,flowFields:{[flow]:{[field]:'wallet_address'}}});
        await fits();
        await frame.click('.draft-back');
        await frame.locator('.field-undo').first().click();
      }
      await frame.fill('.field-search','PaymentReader');
      assert.equal(await frame.locator('.field-row').count(),1);
      await frame.click('.tabs button:first-child');
      assert.equal(await frame.locator('.field-editor').count(),0);
      await frame.evaluate(()=>{window.mock.fixture.editToken='a'.repeat(32);window.frameElement.dataset.open='true';});
      await frame.click('.fields-tab');
      let written=0;
      for (const width of [280,320,400,600]) {
        await page.setViewportSize({width,height:760});
        const next=written%2?'rpc_endpoint':'wallet_address';
        await frame.getByLabel(field,{exact:true}).selectOption(next);
        await frame.click('.draft-preview');
        await frame.waitForSelector('.draft-apply');
        assert.equal(await frame.locator('.draft-json').count(),0);
        assert.equal(await frame.evaluate(()=>window.mock.writes),written);
        await fits();
        if (process.env.FK_CAPTURE) await page.screenshot({path:path.join(process.env.FK_CAPTURE,
          'apply-'+locale+'-'+width+'.png')});
        await frame.click('.draft-apply');
        await frame.waitForSelector('.apply-success',{timeout:7000});
        written++;
        assert.equal(await frame.evaluate(()=>window.mock.writes),written);
        assert.equal(await frame.getByLabel(field,{exact:true}).inputValue(),next);
        assert.match(await frame.locator('.apply-heading').textContent(),new RegExp('v'+(9+written)));
        await fits();
      }
      assert.deepEqual(faults,[]);
      await page.close();
    }
  } finally {await browser.close();}
  console.log('PASS sensitive field settings · KO/EN · 280–600px · apply, recheck, JSON fallback and reset');
})().catch(error=>{console.error(error);process.exitCode=1;});
