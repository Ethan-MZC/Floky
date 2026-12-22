// Offline test. The Studio page is never contacted and the native port is a fixture.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const path=require('node:path');
const root=process.env.FK_EXTENSION || path.resolve(__dirname,'../extension');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FK_BROWSER});
  try{
    for(const lang of ['ko','en']){
      const page=await browser.newPage({viewport:{width:375,height:740},offline:true});
      const errors=[];page.on('pageerror',e=>errors.push(String(e)));
      page.setDefaultTimeout(3000);
      await page.setContent('<html lang="'+lang+'"><main></main></html>');
      await page.addScriptTag({path:path.join(root,'loading.js')});
      await page.addScriptTag({path:path.join(root,'sdk-panel.js')});
      await page.addScriptTag({path:path.join(root,'studio-builder.js')});
      const css=require('node:fs').readFileSync(path.join(root,'sidebar-workspace.css'),'utf8');
      await page.evaluate(css=>{
        const ui=document.querySelector('main').attachShadow({mode:'open'});
        const style=document.createElement('style');style.textContent=':host{--ink:#202735;--fk-ui-font:system-ui}'+css;ui.append(style);
        const t={doc:'test',url:'https://dev123456.service-now.com/$flow-designer.do#/flow-designer/'+'b'.repeat(32),
          name:'QA Log',tabId:1};
        const log={id:'c'.repeat(32),order:'1',text:'Old',suffix:' {{Created_1.current.number}}'};
        const set={id:'d'.repeat(32),name:'QA set'};
        let listener,after;
        window.operations=[];
        Object.assign(window.chrome??={},{
          permissions:{request:async()=>true},
          scripting:{executeScript:async q=>{
            if(q.world==='MAIN')return [{result:{user:'a'.repeat(32),set}}];
            if(q.args[0].operation!=='inspect_core')throw Error('unexpected Studio operation');
            return [{result:window.dirty?'stale':'ready'}];
          }},
          runtime:{connectNative:name=>{
            if(name!=='com.floky.sdk')throw Error('incorrect host');
            return {onDisconnect:{addListener(){}},onMessage:{addListener(fn){listener=fn;}},disconnect(){},
              postMessage(m){
                operations.push(m.op);
                if(m.op==='prepare')after=m.text;
                const replies={inspect:{state:'editor',logs:[log],sets:[set]},
                  prepare:{state:'review',request:'abc',before:log,after,set:set.id,setName:set.name},
                  approve:{state:'completed',set:set.id,setName:set.name}};
                setTimeout(()=>listener(replies[m.op]),5);
              }};
          }}
        });
        window.panel=flokyAdminPanel(ui,()=>t);
        panel.open('New');
      },css);
      const box=page.locator('dialog'),button=()=>box.locator('.sdk-actions button').last();
      await box.locator('select').last().waitFor();
      assert.equal(await box.locator('select').last().inputValue(),'d'.repeat(32));
      assert.equal(await box.locator('input').inputValue(),'New');
      await button().click();
      await box.locator('pre.sdk-after').waitFor();
      assert.equal(await box.locator('pre.sdk-after').textContent(),'New {{Created_1.current.number}}');
      assert.deepEqual(await page.evaluate(()=>operations),['inspect','prepare']);
      assert(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
      if(process.env.FK_SDK_SCREEN && lang==='ko')await page.screenshot({path:process.env.FK_SDK_SCREEN});
      if(lang==='ko'){
        await page.evaluate(()=>window.dirty=true);await button().click();
        await box.getByText(/Inactive \/ Draft/).waitFor();
        assert(!await page.evaluate(()=>operations.includes('approve')));
      }else{
        await button().click();await box.getByText('Server and Update Set verified').waitFor();
        assert.deepEqual(await page.evaluate(()=>operations),['inspect','prepare','approve']);
      }
      assert.deepEqual(errors,[]);await page.close();console.log('PASS',lang,'SDK review');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
