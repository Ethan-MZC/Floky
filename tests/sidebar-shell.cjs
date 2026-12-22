// Real toolbar activation against offline, unrelated and simulated Studio pages.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.FK_PLAYWRIGHT||'playwright');
const extension=process.env.FK_EXTENSION||path.resolve(__dirname,'../extension');
const capture=process.env.FK_MAP_CAPTURE;
(async()=>{
  const ctx=await chromium.launchPersistentContext('',{channel:'chromium',executablePath:process.env.FK_BROWSER,
    headless:true,args:['--enable-unsafe-extension-debugging'],ignoreDefaultArgs:['--disable-extensions']});
  try{
    const dev=await ctx.browser().newBrowserCDPSession();
    const {id}=await dev.send('Extensions.loadUnpacked',{path:extension});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    await worker.evaluate(()=>chrome.storage.local.get(null));
    const page=await ctx.newPage();
    await ctx.route('https://**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Floky test</title><main></main>'}));
    const wait=async check=>{
      for(let i=0;i<80;i++){const ok=await check();if(ok)return ok;await page.waitForTimeout(100);}
      throw Error('Timeout '+check);
    };
    const targets=async()=> (await dev.send('Target.getTargets')).targetInfos;
    const current=async()=> (await targets()).find(t=>t.url.startsWith('chrome-extension://'+id+'/sidepanel.html?'));
    const launch=async()=>{
      const {targetInfos}=await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
      await dev.send('Extensions.triggerAction',{id,targetId:targetInfos.find(t=>t.url===page.url()).targetId});
      try {await wait(current);}catch(e){
        console.log(await ctx.serviceWorkers()[0]?.evaluate(async()=>{
          const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
          const tabId=tab.id;
          return [tab.url,await chrome.sidePanel.getOptions({tabId}),await chrome.action.getTitle({tabId}),await chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']})];
        }));throw e;
      }
    };
    const panel=expression=>inSidePanel('(()=>{const root=document.querySelector("main")?.shadowRoot;return root&&('+expression+')})()');
    const screenshot=async name=>{
      if(!capture)return;
      await inSidePanel(async send=>{
        await send('Emulation.setDeviceMetricsOverride',{width:400,height:650,deviceScaleFactor:1,mobile:false});
        await page.waitForTimeout(300);
        const result=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
        fs.writeFileSync(path.join(capture,name+'.png'),Buffer.from(result.data,'base64'));
      });
    };
    await page.goto('https://example.test/');
    await launch();
    await wait(()=>panel("root.querySelector('.fk-empty-state h2')?.textContent.includes('PDI')"));
    assert.equal(await page.locator('[data-flowkeys-panel]').count(),0);
    assert.equal(await panel("root.querySelectorAll('header button:disabled').length"),4);
    await screenshot('pdi');
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    await page.goto('https://dev-test.service-now.com/now/workflow-studio/home');
    await launch();
    await wait(()=>panel("root.querySelector('.fk-empty-state h2')?.textContent.includes('Flow')"));
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    await worker.evaluate(()=>chrome.storage.local.set({'floky.panelLayout':'sidebar'}));
    await page.goto('https://dev-test.service-now.com/now/workflow-studio/builder/flow/example');
    await page.evaluate(()=>{
      document.title='Incident Mail';
      document.body.innerHTML='<main id="app-floweditor"><section class="trigger-section"><article data-step-id="1" aria-label="1. Incident Created" tabindex="0">Incident Created<button role="combobox" aria-label="Priority">Priority</button><button role="combobox" aria-label="Assigned to">Assignee</button></article></section><section class="actionContainer"><button aria-label="Add an action after Incident Created">+</button><article data-step-id="2" tabindex="0">Send Email<input aria-label="Subject"></article></section></main>';
    });
    await launch();
    await wait(()=>panel("!!root.querySelector('.fk-field-tools:not([hidden]) [data-tool=field]:enabled')"));
    assert.deepEqual(await panel("Array.from(root.querySelectorAll('header button'),b=>b.querySelector('svg').dataset.lucide)"),
      ['settings','app-window','workflow','list-checks','x']);
    assert.equal(await panel("root.querySelectorAll('#fk-chat,.chat-view,.chat-compose,.chat-log').length"),0);
    await screenshot('sidebar');
    await panel("root.querySelector('[data-tool=add]:enabled').click()");
    await page.waitForSelector('[data-flowkeys-preview-origin]',{timeout:3500});
    await page.keyboard.press('Escape');
    await wait(()=>panel("!!root.querySelector('[data-tool=field]:enabled')"));

    await panel("root.querySelector('[data-tool=field]').click()");
    await wait(()=>panel("!!root.querySelector('#finder:not([hidden]) input[role=combobox]')"));
    await screenshot('fields');
    await panel("root.querySelector('#finder input[role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await wait(()=>panel("!!root.querySelector('#finder[hidden]')"));
    await panel("root.getElementById('fk-flow-review').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review:not([hidden])')"));
    assert.ok(await panel("root.querySelector('.fk-field-tools').clientHeight>0"));
    await panel("root.querySelector('[data-tool=field]:enabled').click()");
    await wait(()=>panel("root.querySelector('#finder:not([hidden]) input')?.clientHeight>0"));
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review[hidden]')"));
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    console.log('PASS no-PDI state, Studio home, Lucide navigation, field search, add step, direct review, diagram and close');
    async function inSidePanel(expression,platform) {
      // Chrome exposes the browser-owned panel as a CDP target outside ctx.pages().
      const {targetInfos}=await dev.send('Target.getTargets');
      const target=targetInfos.find(t=>t.url.startsWith('chrome-extension://'+id+'/sidepanel.html?'));
      assert(target,'native side panel target');
      const {sessionId}=await dev.send('Target.attachToTarget',{targetId:target.targetId});
      let sequence=0;
      async function send(method,params) {
        const id=++sequence;
        let receive,timer;
        const reply=new Promise((resolve,reject)=>{
          timer=setTimeout(()=>reject(new Error('No response from native panel for '+(params?.expression || method).slice(-500))),6000);
          receive=event=>{
            if(event.sessionId!==sessionId) return;
            const data=JSON.parse(event.message);
            if(data.id===id) resolve(data);
          };
          dev.on('Target.receivedMessageFromTarget',receive);
        });
        try {
          await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
          const response=await reply;
          if(response.error || response.result.exceptionDetails) assert.fail(JSON.stringify(response));
          return response.result;
        } finally {clearTimeout(timer);dev.off('Target.receivedMessageFromTarget',receive);}
      }
      try {
        if(platform) await send('Emulation.setUserAgentOverride',{platform,userAgent:await page.evaluate(()=>navigator.userAgent)});
        if(typeof expression==='function') return await expression(send);
        return (await send('Runtime.evaluate',{expression,returnByValue:true,userGesture:true,awaitPromise:true})).result.value;
      } finally {await dev.send('Target.detachFromTarget',{sessionId});}
    }
  }finally{await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
