const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const assert=require('node:assert/strict');
const extension=process.env.FK_EXTENSION || __dirname;
const locale = process.env.FK_LOCALE || 'en';
const korean = /^ko(?:$|[-_])/i.test(locale);
const ui = (en, ko) => korean ? ko : en;
const fixture='https://dev-test.service-now.com/now/workflow-studio/builder/flow/example';
const html='<!doctype html><meta charset=utf-8><h1>Flow editor fixture</h1><test-canvas></test-canvas>';
(async()=>{
  const ctx=await chromium.launchPersistentContext('',{
    channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true,
    // Extensions.loadUnpacked below installs the extension once. Loading it
    // during startup too can leave Playwright holding a stopped worker.
    locale, viewport:null,args:['--window-size=1280,900','--lang='+locale,'--enable-unsafe-extension-debugging'],ignoreDefaultArgs:['--disable-extensions']
  });
  try {
    const dev=await ctx.browser().newBrowserCDPSession();
    const {id}=await dev.send('Extensions.loadUnpacked',{path:extension});
    assert((await dev.send('Extensions.getExtensions')).extensions.some(e=>e.id===id && e.name==='Floky'));
    console.log('Installed actual unpacked extension',id);
    await ctx.route('https://dev-test.service-now.com/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await ctx.route('**/images/icon-data-pill-picker.svg',route=>route.fulfill({contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg"><symbol id="icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></symbol></svg>'}));
    await ctx.route('**/images/qa-spoke.svg*',route=>route.fulfill({contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="#672bcc" d="M16 2 30 16 16 30 2 16Z"/></svg>'}));
    await ctx.route('**/images/qa-missing.svg',route=>route.fulfill({status:404,body:''}));
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(fixture);
    await page.evaluate(()=>{
      const root=document.querySelector('test-canvas').attachShadow({mode:'open'});
      root.innerHTML='<article data-step-id="1" aria-label="1. If"><button aria-label="Select a field">Choose</button><div id="nested"><button aria-label="Add an action inside If">+</button></div></article><button aria-label="Add an action after If">+</button><article data-step-id="2" aria-label="2. Log"><input aria-label="Message"></article>';
      for (const b of root.querySelectorAll('button')) b.onclick=()=>{
        const add=b.textContent==='+', dialog=document.createElement('div');
        dialog.setAttribute('role','dialog');dialog.innerHTML='<input type=search><div role=option tabindex=-1>'+(add?'Update Record':'Priority')+'</div>';
        const option=dialog.lastChild;
        option.onclick=()=>{
          if(add) {const step=document.createElement('article');step.dataset.stepId='3';step.setAttribute('aria-label','3. Update Record');step.textContent='Update Record';b.after(step);}
          else b.textContent='Priority';
          dialog.remove();
        };
        dialog.onkeydown=e=>{if(e.key==='Escape') dialog.remove();};document.body.append(dialog);
      };
    });
    const mac=Boolean(process.env.FK_MAC);await (await ctx.newCDPSession(page)).send('Emulation.setUserAgentOverride',{userAgent:await page.evaluate(()=>navigator.userAgent),platform:mac?'MacIntel':'Win32'});const chord=(mac?'Meta':'Control')+'+Shift+k';const command=async k=>{await page.keyboard.press(chord);await page.keyboard.press(k);};
    if(!process.env.FK_BATCH_ONLY) await page.keyboard.press(chord);
    const panel=page.locator('[data-flowkeys-panel]');
    const nativeUi="document.querySelector('main').shadowRoot";
    const nativeGraph=nativeUi+".querySelector('#fk-diagram')";
    if(process.env.FK_BATCH_ONLY) {
      const {targetInfos}=await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
      const worker=ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
      await worker.evaluate(()=>chrome.storage.local.set({'floky.panelLayout':'floating'}));
      await checkBatch(targetInfos.find(t=>t.url===fixture));
      return;
    }
    let native=await panel.count();
    if(!native) {try {await panel.waitFor({timeout:1200});native=true;}catch{}}
    if(!native) {
      const tabSession=await ctx.newCDPSession(page);
      const {targetInfos}=await dev.send('Target.getTargets',{filter:[{type:'tab'}]});const targetInfo=targetInfos.find(t=>t.url===fixture) || targetInfos[targetInfos.length-1];
      await dev.send('Extensions.triggerAction',{id,targetId:targetInfo.targetId});
      await panel.waitFor({timeout:5000});
    }
    console.log('Real activeTab activation via',native?'registered shortcut':'toolbar action');
    assert.equal(await panel.locator('header strong').textContent(),'Floky');
    assert.equal(await panel.getAttribute('data-design'),'Floky');
    assert.match(await panel.locator('header strong').evaluate(el=>getComputedStyle(el).fontFamily),/Floky Outfit/);
    assert.deepEqual(await page.evaluate(async()=>{
      const loaded=await Promise.all(['400','700'].map(weight=>document.fonts.load(weight+' 16px "Floky UI"','Floky')));
      return loaded.map(faces=>faces.map(face=>[face.weight,face.status]));
    }),[[['400','loaded']],[['700','loaded']]]);
    assert.equal(await panel.getByRole('button',{name:ui('Help','도움말'),exact:true}).count(),1);
    const marked=page.locator('[data-flowkeys-card]');
    assert.equal(await marked.getAttribute('data-step-id'),'1');
    const canvasFocus=()=>page.evaluate(()=>document.querySelector('test-canvas').shadowRoot.activeElement?.getAttribute('aria-label'));
    await page.keyboard.press('ArrowDown');assert.equal(await canvasFocus(),'Add an action inside If');
    await page.keyboard.press('ArrowDown');assert.equal(await canvasFocus(),'Add an action after If');
    await page.keyboard.press('ArrowDown');assert.equal(await marked.getAttribute('data-step-id'),'2');
    await page.keyboard.press('Enter');await page.keyboard.type('fn');
    assert.equal(await page.getByRole('textbox',{name:'Message'}).inputValue(),'fn');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('test-canvas').shadowRoot.activeElement?.dataset.stepId==='2');
    await page.keyboard.press('ArrowUp');
    assert.equal(await canvasFocus(),'Add an action after If');
    await page.keyboard.press('ArrowUp');assert.equal(await canvasFocus(),'Add an action inside If');
    await page.keyboard.press('ArrowUp');assert.equal(await marked.getAttribute('data-step-id'),'1');
    await command('f');
    const input=page.getByRole('searchbox');
    await input.waitFor();await page.waitForFunction(()=>document.activeElement?.type==='search');
    await page.keyboard.type('priority');await page.keyboard.press('ArrowDown');
    await page.waitForFunction(()=>document.activeElement?.getAttribute('role')==='option');
    await page.keyboard.type('2');assert.equal(await input.inputValue(),'priority2');
    await page.keyboard.press('ArrowDown');await page.waitForFunction(()=>document.activeElement?.getAttribute('role')==='option');
    await page.keyboard.press('Enter');await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
    await page.waitForFunction(()=>document.querySelector('test-canvas').shadowRoot.activeElement?.textContent==='Priority');
    await command('n');await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(),0);
    await command('n');await page.keyboard.press('Enter');
    await input.waitFor();await page.waitForFunction(()=>document.activeElement?.type==='search');
    await page.keyboard.press('ArrowDown');await page.waitForFunction(()=>document.activeElement?.getAttribute('role')==='option');
    await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('test-canvas').shadowRoot.querySelector('#nested [data-flowkeys-card]'));
    await page.keyboard.press('ArrowDown');assert.equal(await canvasFocus(),'Add an action after If');
    await page.keyboard.press('Enter');
    await input.waitFor();await page.waitForFunction(()=>document.activeElement?.type==='search');await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.evaluate(()=>{const root=document.querySelector('test-canvas').shadowRoot;const node=root.querySelector('[data-flowkeys-card]');const clone=node.cloneNode(true);clone.removeAttribute('data-flowkeys-card');node.replaceWith(clone);});
    await marked.waitFor({timeout:2000});
    await page.getByRole('button',{name:ui('Turn off','끄기'),exact:true}).click();assert.equal(await marked.count(),0);
    assert.equal(await panel.count(),0);assert.deepEqual(errors,[]);
    await page.evaluate(fixture=>{
      const f=document.createElement('iframe');f.src=fixture+'?frame';document.body.replaceChildren(f);
    },fixture);
    const child=page.frameLocator('iframe');
    await child.getByRole('heading').waitFor();
    await child.getByRole('heading').evaluate(h=>h.outerHTML='<article data-step-id="frame-step">1. If<button disabled aria-label="Add an action">+</button></article>');
    const tabInfo=(await dev.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos.find(t=>t.url===fixture);
    const extWorker=ctx.serviceWorkers().find(w=>w.url().startsWith('chrome-extension://'+id+'/'));
    await extWorker.evaluate(()=>chrome.storage.local.set({'floky.panelLayout':'sidebar'}));
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await child.locator('[data-flowkeys-card]').waitFor();
    await child.locator('[data-native-panel]').waitFor({state:'attached'});
    await extWorker.evaluate(()=>chrome.storage.local.set({'floky.panelLayout':'floating'}));
    await child.locator('[data-native-panel]').waitFor({state:'detached'});
    await page.keyboard.press('n');
    await child.getByText(ui('No insertion point found.','삽입점을 찾지 못했습니다.'),{exact:false}).waitFor();
    assert.equal(await page.locator('[data-flowkeys-panel]').count(),0);
    console.log('PASS activeTab same-origin iframe selection and disabled insertion control');
    const editorUrl=await child.locator('body').evaluate(el=>el.ownerDocument.URL);
    const mountCanvas=async url=>{
      const [frame]=await Promise.all([
        page.waitForEvent('framenavigated',{predicate:frame=>frame.parentFrame() && frame.url()===url}),
        page.locator('iframe').evaluate((el,url)=>{el.src=url;},url)
      ]);
      await frame.locator('body').evaluate(body=>{
        document.title=location.pathname.split('/').pop();
        body.innerHTML='<main id="app-floweditor"><section class="trigger-section"><article data-step-id="one">Record Created</article><article data-step-id="two">Log</article></section></main>';
      });
    };
    await mountCanvas(editorUrl+'&view=execution');
    assert.equal(await child.locator('[data-flowkeys-panel]').count(),0);
    await mountCanvas(editorUrl);
    await child.locator('[data-flowkeys-panel]').waitFor({timeout:5000});
    await page.keyboard.press('ArrowDown');
    assert.equal(await child.locator('[data-flowkeys-card]').getAttribute('data-step-id'),'two');
    await child.locator('#layout').click();
    await child.locator('[data-native-panel]').waitFor({state:'attached'});
    const flowPanel="document.querySelector('main').shadowRoot";
    await inSidePanel(flowPanel+".getElementById('diagram').click()");
    const waitForFlow=url=>inSidePanel(`new Promise(resolve=>{
      const panel=${flowPanel};const poll=()=>{if(panel.querySelector('.fk-node') && panel.querySelector('.fk-diagram-heading')?.textContent===${JSON.stringify(new URL(url).pathname.split('/').pop())}) resolve(true);else requestAnimationFrame(poll);};poll();
    })`);
    await waitForFlow(editorUrl);
    await child.locator('body').evaluate(body=>{
      document.title='Flow Designer - Flow Designer : Flow';
      const name=document.createElement('input');name.id='header-title-input';name.type='hidden';body.append(name);
    });
    await inSidePanel(`new Promise(resolve=>{const poll=()=>${flowPanel}.querySelector('.flow-name').textContent===chrome.i18n.getMessage('workspaceWaiting')?resolve(true):requestAnimationFrame(poll);poll()})`);
    await child.locator('#header-title-input').evaluate(el=>el.value='Late title');
    await inSidePanel(`new Promise(resolve=>{const poll=()=>${flowPanel}.querySelector('.flow-name').textContent==='Late title'?resolve(true):requestAnimationFrame(poll);poll()})`);
    const nextUrl=editorUrl.replace('/example','/another-flow');
    await mountCanvas(nextUrl);
    await child.locator('[data-native-panel]').waitFor({state:'attached',timeout:5000});
    await waitForFlow(nextUrl);
    assert(await inSidePanel(`${flowPanel}.querySelector('header #appearance + #fk-chat svg')!==null && ${flowPanel}.querySelector('header').getBoundingClientRect().top===0`));
    await inSidePanel(flowPanel+".getElementById('fk-chat').click()");
    assert.deepEqual(await inSidePanel(`(()=>{const panel=${flowPanel},log=panel.querySelector('.chat-log');
      return [!!log.querySelector('.chat-brand')?.naturalWidth,panel.querySelector('.chat-quick').hidden,
        !!panel.querySelector('.chat-send[aria-label] svg'),getComputedStyle(panel.getElementById('fk-chat')).borderTopWidth];})()`),[true,true,true,'0px']);
    assert.deepEqual(await inSidePanel(`(async()=>{const p=${flowPanel},q=s=>p.querySelector(s);
      const icons=p.querySelectorAll('.ai-shortcuts img');
      await Promise.all([...icons].map(i=>i.decode()));
      const before=[q('.flow-heading').hidden,!!q('.chat-compose .chat-flow').innerText,icons.length];
      q('.ai-shortcuts [data-provider=claude]').click();
      const profile=q('.ai-service').value;
      q('.mcp-stop').click();q('.chat-more').click();
      const count=p.querySelectorAll('.chat-prompts button').length;
      p.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      return [...before,profile,count,q('.chat-quick').hidden,p.activeElement===q('.chat-more')];})()`),[true,true,5,'claude',3,true,true]);
    console.log('PASS compact chat, offline provider logos, direct profile selection and quick action Escape');
    for(const service of ['gemini','claude']) {
      const check=await inSidePanel(`(async()=>{
        const root=${flowPanel},q=s=>root.querySelector(s),id=${JSON.stringify(service)};
        const permission=chrome.permissions.request,before=window.fetch,timer=window.setTimeout;
        const wait=async(pending=()=>q('.ai-provider').inert)=>{
          const deadline=Date.now()+4000;
          while(pending() && Date.now()<deadline) await new Promise(resolve=>timer(resolve,5));
        };
        let calls=0;
        try {
          chrome.permissions.request=async()=>true;
          window.fetch=async(url,opts)=>{
            if(opts.method==='GET') return Response.json(id==='gemini'?
              {models:[{name:'models/example-chat',supportedGenerationMethods:['generateContent']}]}:{data:[{id:'example-chat'}]});
            if(!calls++) return Response.json({error:{message:'sensitive-error'}},{status:404});
            return Response.json(id==='gemini'?{candidates:[{content:{parts:[{text:'OK'}]}}]}:{content:[{type:'text',text:'OK'}]});
          };
          q('.ai-shortcuts [data-provider='+id+']').click();
          const picker=q('.ai-model-options'),key=q('.ai-secret'),ok=q('.mcp-box .chat-fill');
          const defaults=picker.options.length>=3;
          key.value='test-key';q('.ai-load').click();await wait();
          const listed=picker.value==='example-chat' && !calls;
          ok.click();await wait();
          const retry=key.value==='test-key' && q('.mcp-box').innerText.includes('404') && !q('.mcp-box').innerText.includes('sensitive-error');
          ok.click();await wait();
          const connected=q('.agent-preferences').classList.contains('connected') && key.value==='';
          window.setTimeout=(fn,ms,...args)=>timer(fn,ms===60000?1:ms,...args);
          window.fetch=(_,opts)=>new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('aborted'))));
          const draft=q('textarea');
          draft.value='Tell me about triggers';draft.dispatchEvent(new Event('input'));q('.chat-send').click();
          const timeout=chrome.i18n.getMessage('aiTimeout');
          await wait(()=>!q('.chat-log').textContent.includes(timeout));
          const timedOut=q('.chat-log').textContent.includes(timeout);
          q('.agent-preferences').click();q('.mcp-stop').click();
          return [defaults,listed,retry,connected,calls,timedOut];
        } finally {window.fetch=before;window.setTimeout=timer;chrome.permissions.request=permission;}
      })()`);
      assert.deepEqual(check,[true,true,true,true,2,true],service);
    }
    console.log('PASS Gemini and Claude model pickers, mocked discovery, retry after 404, secret clearing and chat timeout');
    await inSidePanel(`(()=>{const panel=${flowPanel};
      panel.querySelector('.chat-prompts button').click();
      const draft=panel.querySelector('textarea');draft.value='Follow up';draft.dispatchEvent(new Event('input'));
      window.qaBinding={closed:false,request:chrome.permissions.request,connect:chrome.runtime.connectNative};
      chrome.permissions.request=async()=>true;
      chrome.runtime.connectNative=()=>({disconnect(){qaBinding.closed=true},onMessage:{addListener(){}},onDisconnect:{addListener(){}}});
      panel.querySelector('.mcp-start').click();panel.querySelector('.mcp-box .chat-fill').click();
    })()`);
    await mountCanvas(editorUrl);
    await child.locator('[data-native-panel]').waitFor({state:'attached',timeout:5000});
    await waitForFlow(editorUrl);
    assert(await inSidePanel(`(()=>{
      chrome.permissions.request=qaBinding.request;chrome.runtime.connectNative=qaBinding.connect;
      const closed=qaBinding.closed;delete window.qaBinding;
      return closed && ${flowPanel}.querySelector('.mcp-box').hidden;
    })()`));
    console.log('PASS replacing a Studio document closes the old native port before another Flow can be read');
    assert.deepEqual(await inSidePanel(`[${flowPanel}.querySelectorAll('.chat-message').length,${flowPanel}.querySelector('textarea').value]`),[0,'']);
    await mountCanvas(nextUrl);
    await child.locator('[data-native-panel]').waitFor({state:'attached',timeout:5000});
    await waitForFlow(nextUrl);
    assert.deepEqual(await inSidePanel(`[${flowPanel}.querySelectorAll('.chat-message').length,${flowPanel}.querySelector('textarea').value,
      !!${flowPanel}.querySelector('.chat-message.reply .chat-markdown p')]`),[2,'Follow up',true]);
    await inSidePanel(flowPanel+".getElementById('diagram').click()");
    assert(await inSidePanel(`${flowPanel}.querySelector('#fk-chat-view').hidden && ${flowPanel}.querySelector('#fk-flow-review').getBoundingClientRect().height>0`));
    await inSidePanel(flowPanel+".querySelector('#layout').click()");
    await child.locator('[data-native-panel]').waitFor({state:'detached'});
    await child.getByRole('button',{name:ui('Turn off','끄기')}).click();
    await mountCanvas(editorUrl+'&view=execution');
    await mountCanvas(editorUrl);
    await page.waitForTimeout(650);
    assert.equal(await child.locator('[data-flowkeys-panel]').count(),0);
    console.log('PASS native diagram reconnects across Flow switches, per-flow chat and draft restore, execution return and explicit off');
    const rootFlow='a'.repeat(32);
    await page.goto(fixture+'?sysId='+rootFlow);
    await page.evaluate(()=>{
      document.body.innerHTML=`<main id="app-floweditor"><section class="trigger-section"><article class="componentInstance"><a id="flow_trigger_expand_form">Record Created</a></article></section>
        <div class="actionContainer"><div class="stage-container"><button id="addStageBtn-1">Review</button></div>
        <article data-step-id="approval"><a id="flow_action_1_expand_form">Ask For Approval</a><form class="inputFields"><input id="reason" aria-label="Reason" value="review now"></form></article>
        <article class="componentInstance instance-type-flowlogic" data-step-id="decision"><a id="flow_action_2_expand_form">If: rejected</a>
          <form class="inputFields" hidden><input id="condition_name" value="Message is rejected"></form>
          <div hidden><article data-step-id="log"><a id="flow_action_3_expand_form">Log rejection</a></article></div></article>
        <article class="instance-type-flowlogic" data-step-id="fallback"><a id="flow_action_4_expand_form">Else</a><article data-step-id="notify">Notify requester</article></article>
        <article data-step-id="final" style="margin-top:160vh">Finish review</article></div></main>`;
      const input=document.querySelector('#reason');input.focus();input.setSelectionRange(2,5,'backward');
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await panel.waitFor();const reason=page.locator('#reason');
    const focusSession=await ctx.newCDPSession(page);
    await focusSession.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    await panel.locator('#layout').click();await page.locator('[data-native-panel]').waitFor({state:'attached'});
    await whenDiagram(g=>g.getRootNode().querySelector('#fk-input-preview dd')?.textContent==='review now');
    for(const width of [320,620]) {
      const layout=await whenDiagram((g,width)=>{
        const ui=g.getRootNode();ui.host.style.width=width+'px';
        const pair=ui.querySelector('#fk-input-preview dl > div');
        const [field,value]=Array.from(pair.children,el=>el.getBoundingClientRect());
        return [pair.firstChild.textContent,value.top>=field.bottom,pair.scrollWidth<=pair.clientWidth];
      },width);
      assert.deepEqual(layout,['Reason',width===320,true]);
    }
    await inSidePanel("document.querySelector('main').style.removeProperty('width')");
    // Chrome moves keyboard ownership to the native panel. Resume on blank canvas,
    // away from the original input, and verify where subsequent typing lands.
    await page.locator('.actionContainer').click({position:{x:180,y:240}});
    assert.deepEqual(await page.evaluate(()=>[document.hasFocus(),document.activeElement.id]),[true,'reason']);
    assert.deepEqual(await reason.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,5,'backward']);
    await page.keyboard.press('Alt+Shift+g');
    await panel.locator('#diagram[aria-pressed=true]').waitFor({state:'attached'});
    await whenDiagram(g=>!g.hidden);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'reason');
    await page.keyboard.press('Alt+Shift+g');
    await panel.locator('#diagram[aria-pressed=false]').waitFor({state:'attached'});
    await whenDiagram(g=>g.hidden);
    await page.keyboard.type('X');assert.equal(await reason.inputValue(),'reXw now');
    await whenDiagram(g=>g.getRootNode().querySelector('#fk-input-preview dd')?.textContent==='reXw now');
    const loadingText=await inSidePanel(`new Promise(resolve=>{
      const ui=${nativeUi};
      const pending=new MutationObserver(()=>{
        const loading=ui.querySelector('#fk-diagram[aria-busy=true] .fk-diagram-loading[role=status]');
        if(loading) {pending.disconnect();resolve(loading.textContent);}
      });
      pending.observe(ui,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-busy']});
      ui.querySelector('#diagram').click();
    })`);
    assert.equal(loadingText,ui('Reading the flow…','Flow를 읽는 중…'));
    await panel.locator('#fk-diagram .fk-node').first().waitFor({state:'attached'});
    assert.deepEqual(await panel.locator('#fk-diagram .fk-node-title').allTextContents(),
      ['Record Created','Review','Ask For Approval','If: rejected','Log rejection','Else','Notify requester','Finish review']);
    assert.equal(await panel.locator('.fk-lane').first().locator('.fk-node-title').textContent(),'Log rejection');
    assert.deepEqual(await panel.locator('.fk-lane').nth(1).locator('.fk-node-title').allTextContents(),['Else','Notify requester']);
    assert.equal(await panel.locator('.fk-node-note').textContent(),'Message is rejected');
    // The native panel renders asynchronously in a separate Chrome target.
    function whenDiagram(check,...args) {
      return inSidePanel(`new Promise(resolve=>{
        const poll=()=>{
          const graph=${nativeGraph};
          const value=graph && (${check})(graph,...${JSON.stringify(args)});
          if(value) resolve(value);else requestAnimationFrame(poll);
        };
        poll();
      })`);
    }
    const chooseView=value=>whenDiagram((g,value)=>{
      const select=g.querySelector('.fk-view-controls select');
      if(!select) return false;
      select.value=value;select.dispatchEvent(new Event('change'));return true;
    },value);
    assert.equal(await whenDiagram(g=>g.clientWidth && g.querySelectorAll('.fk-node').length===8 &&
      getComputedStyle(g.querySelector('.fk-split')).display),'grid');
    assert.equal(await inSidePanel(nativeGraph+".hasAttribute('aria-busy')"),false);
    assert(await whenDiagram(g=>g.querySelector('.fk-diagram-scroll')?.clientWidth>0));
    assert.deepEqual(await inSidePanel(`(()=>{
      const g=${nativeGraph},panel=g.getRootNode(),menu=g.querySelector('.fk-key-toggle');
      const state=()=>[panel.querySelector('header'),g.querySelector('.fk-map-help'),g.querySelector('.fk-legend')]
        .map(el=>!!el.getClientRects().length);
      const first=state();menu.click();const more=state();menu.click();return [first,more,state()];
    })()`),[[true,false,false],[true,true,true],[true,false,false]]);
    assert.deepEqual(await inSidePanel(`(()=>{
      const g=${nativeGraph},panel=g.getRootNode(),header=panel.querySelector('header');
      const scan=panel.getElementById('fk-flow-review'),left=scan.getBoundingClientRect().left;
      panel.getElementById('fk-chat').click();
      const chatVisible=!!header.clientHeight && !!panel.getElementById('fk-chat-view').clientHeight;
      const same=scan.getBoundingClientRect().left===left && scan.querySelector('svg') &&
        !panel.querySelector('.chat-scan,.fk-review-toggle,.fk-quick-chat') && !header.querySelector('[aria-pressed=true]:not(#fk-chat)');
      panel.getElementById('diagram').click();
      return [chatVisible,same,header.clientHeight,scan.getBoundingClientRect().left===left,g.querySelector('.fk-diagram-scroll').clientHeight>0];
    })()`),[true,true,38,true,true]);
    assert.deepEqual(await whenDiagram(g=>Array.from(g.querySelectorAll('.fk-node>.fk-step-icon'),n=>n.classList[1])),
      ['fk-icon-servicenow','fk-icon-stage','fk-icon-servicenow','fk-icon-if','fk-icon-servicenow','fk-icon-else','fk-icon-action','fk-icon-action']);
    await page.evaluate(()=>{
      const card=id=>document.querySelector('[data-step-id='+id+']');
      card('notify').dataset.spokeName='Example integration';
      card('notify').insertAdjacentHTML('afterbegin','<img class="spoke-icon" src="/images/qa-spoke.svg" alt="">');
      card('log').insertAdjacentHTML('afterbegin','<div class="sect-image"><svg><use href="/images/icon-data-pill-picker.svg#icon"/></svg></div>');
      card('approval').insertAdjacentHTML('afterbegin','<div class="sect-shortcuts"><svg class="action-icon"><path d="M0 0H20V20Z"/></svg></div>');
      card('final').insertAdjacentHTML('afterbegin','<span class="step-icon"><svg viewBox="0 0 40 40"><path d="M2 4h18v9H2Z"/></svg></span>');
    });
    assert(await whenDiagram(g=>g.querySelectorAll('.fk-node .fk-icon-native').length===3));
    async function checkIconFrames(scale) {
      const result=await whenDiagram(g=>{
        const icons=[...g.querySelectorAll('.fk-node>.fk-step-icon')];
        const frames=icons.map(el=>{
          const css=getComputedStyle(el),box=el.getBoundingClientRect(),art=el.querySelector('svg').getBoundingClientRect();
          return [box.width,box.height,art.width,art.height,art.x-box.x,art.y-box.y,
            css.borderWidth,css.borderStyle,css.borderRadius,css.padding,css.backgroundOrigin,css.backgroundSize];
        });
        return [icons.length===g.querySelectorAll('.fk-node').length,
          new Set(icons.map(el=>getComputedStyle(el).borderColor)).size,
          [...new Set(frames.map(row=>JSON.stringify(row)))].map(row=>JSON.parse(row))];
      });
      assert.deepEqual(result,[true,1,[[34*scale,34*scale,18*scale,18*scale,8*scale,8*scale,
        '1px','solid','7px','7px','content-box','contain']]]);
    }
    await checkIconFrames(1);
    assert.deepEqual(await inSidePanel(`(async()=>{
      const el=[...${nativeGraph}.querySelectorAll('.fk-node')].find(n=>n.querySelector('.fk-node-title').textContent==='Finish review');
      const img=new Image();img.src=el.querySelector('.fk-step-icon').style.backgroundImage.slice(5,-2);
      await img.decode();
      const c=document.createElement('canvas');c.width=c.height=img.width;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,c.width,c.height).data,x=[],y=[];
      for(let i=0;i<data.length;i+=4) if(data[i+3]>128){x.push(i/4%c.width);y.push(Math.floor(i/4/c.width));}
      const centered=a=>Math.abs(Math.min(...a)+Math.max(...a)+1-c.width)<=1;
      const span=a=>Math.max(...a)-Math.min(...a)+1;
      return [centered(x),centered(y),span(x)>.95*c.width,Math.abs(span(x)/span(y)-2)<.1];
    })()`),[true,true,true,true]);
    assert.deepEqual(await whenDiagram(g=>[...g.querySelectorAll('.fk-node:has(.fk-icon-native)')].map(card=>{
      const icon=card.querySelector('.fk-step-icon');
      return [card.querySelector('.fk-node-title').textContent,icon.getAttribute('aria-hidden'),
        icon.style.backgroundImage.startsWith('url("data:image/png;base64,'),!icon.querySelector('img,use,script,[href]')];
    })),['Log rejection','Notify requester','Finish review'].map(name=>[name,'true',true,true]));
    await page.evaluate(()=>{
      const next=document.querySelector('[data-step-id=notify]');
      next.textContent='Log';
    });
    assert(await whenDiagram(g=>[...g.querySelectorAll('.fk-node')].some(card=>
      card.querySelector('.fk-node-title').textContent==='Log' && card.querySelector('.fk-icon-action:not(.fk-icon-native)'))));
    await page.evaluate(()=>{
      document.querySelector('[data-step-id=notify]').textContent='Notify requester';
      document.querySelectorAll('.sect-image,.step-icon,.sect-shortcuts').forEach(n=>n.remove());
    });
    await whenDiagram(g=>!g.querySelector('.fk-icon-native'));
    await page.evaluate(()=>{
      const row=document.querySelector('[data-step-id=approval]');
      row.insertAdjacentHTML('afterbegin','<span class="sect-image-gutter" style="background-image:url(/images/qa-spoke.svg?css)"></span>');
      const branch=document.querySelector('[data-step-id=decision]');
      branch.insertAdjacentHTML('afterbegin','<span class="flow-logic-icon"></span>');
      branch.firstElementChild.attachShadow({mode:'open'}).innerHTML='<svg viewBox="0 0 24 24"><g transform="translate(2 2)"><path d="M0 10 10 0 20 10 10 20Z"/></g></svg>';
      document.querySelector('[data-step-id=final]').insertAdjacentHTML('afterbegin','<img class="spoke-icon" src="/images/qa-missing.svg" alt="">');
    });
    assert(await whenDiagram(g=>g.querySelector('.fk-if .fk-icon-native') && g.querySelector('.fk-icon-servicenow.fk-icon-native') &&
      g.querySelectorAll('.fk-icon-native').length===2 && g.querySelector('.fk-icon-action:not(.fk-icon-native) svg')!==null));
    await page.evaluate(()=>document.querySelectorAll('.sect-image-gutter,.flow-logic-icon,.spoke-icon').forEach(n=>n.remove()));
    await whenDiagram(g=>!g.querySelector('.fk-icon-native'));
    console.log('PASS Studio spoke image, inline SVG and symbol, native icon removal, no nested or toolbar icon leakage');
    for(const width of [280,360,427,480,760]) {
      const layout=await whenDiagram((g,width)=>{
        g.getRootNode().host.style.width=width+'px';
        const lanes=g.querySelectorAll('.fk-split > .fk-lane'),pane=g.querySelector('.fk-diagram-scroll');
        const tools=g.querySelector('.fk-view-controls'),header=g.getRootNode().querySelector('header');
        return [lanes[0].offsetTop===lanes[1].offsetTop,lanes[1].offsetLeft>lanes[0].offsetLeft,
          tools.scrollWidth<=tools.clientWidth+1,innerHeight-pane.clientHeight<=40,
          header.scrollWidth<=header.clientWidth+1 && header.clientHeight===38,
          tools.getBoundingClientRect().left>g.querySelector('.fk-overview').getBoundingClientRect().right];
      },width);
      assert.deepEqual(layout,[true,true,true,true,true,true],String(width));
      await whenDiagram(g=>{
        const pane=g.querySelector('.fk-diagram-scroll'),node=g.querySelector('.fk-node[aria-current=step]') || g.querySelector('.fk-node');
        const r=node.getBoundingClientRect(),area=pane.getBoundingClientRect();
        return Math.abs(r.left+r.width/2-area.left-pane.clientWidth/2)<2;
      });
      if(width>=360) assert(await inSidePanel(`(()=>{
        const g=${nativeGraph},bounds=g.querySelector('.fk-diagram-scroll').getBoundingClientRect();
        return [...g.querySelectorAll('.fk-split .fk-card-box')].every(box=>{
          const r=box.getBoundingClientRect();return r.left>=bounds.left && r.right<=bounds.right;
        });
      })()`),String(width));
    }
    await inSidePanel("document.querySelector('main').style.removeProperty('width')");
    // Studio renders annotations as text controls, including in collapsed/read-only steps.
    await page.evaluate(()=>{
      for(const [step,value] of [['decision',''],['log','  Review <owner> & retry  '],['fallback','   ']]) {
        const field=document.createElement('input');
        field.setAttribute('aria-label','Action annotation text field. Type to add a comment. Press Enter to Save.');
        field.placeholder='Add Annotation';field.value=value;field.disabled=step==='log';
        document.querySelector('[data-step-id='+step+']').append(field);
      }
    });
    assert(await whenDiagram(g=>{
      const notes=g.querySelectorAll('.fk-node-annotation');
      return notes.length===1 && notes[0].previousElementSibling?.textContent==='Log rejection' &&
        notes[0].textContent==='Review <owner> & retry';
    }));
    assert(await inSidePanel(`(async()=>{
      await document.fonts.ready;
      const graph=${nativeGraph};
      return [...document.fonts].some(font=>font.family.includes('Floky Inter') && font.status==='loaded') &&
        ['.fk-node-title','.fk-node-annotation','.fk-key','.fk-zoom button','#fk-locate'].every(selector=>
          getComputedStyle(graph.querySelector(selector)).fontFamily.startsWith('"Floky Inter"'));
    })()`));
    const boardAnnotation=page.locator('[data-step-id=decision] > input');
    const originalTrigger=await panel.locator('.fk-trigger').elementHandle();
    await boardAnnotation.fill('승인 거절 사유 확인');
    assert(await whenDiagram(g=>g.querySelector('.fk-if .fk-node-title + .fk-node-annotation')?.textContent==='승인 거절 사유 확인'));
    await boardAnnotation.fill('');
    assert(await whenDiagram(g=>!g.querySelector('.fk-if .fk-node-annotation') && g.querySelectorAll('.fk-node-annotation').length===1));
    assert(await originalTrigger.evaluate(el=>el.isConnected));
    console.log('PASS native diagram annotations follow their owning step, live edits and removal');
    await page.evaluate(()=>document.documentElement.dataset.theme='dark');
    assert(await whenDiagram(g=>g.getRootNode().host.dataset.diagramScheme==='dark'));
    const settingsDialog=panel.locator('#fk-appearance');
    for(const [name,radius,title,lightInk] of [
      ['Supabase','12px','"Floky Inter"','rgb(23, 23, 23)'],
      ['Threads','16px','system-ui','rgb(0, 0, 0)'],
      ['Anthropic','12px','"Floky Source Serif 4"','rgb(20, 20, 19)'],
      ['Tailwind CSS','8px','"Floky Inter"','rgb(54, 65, 83)'],
      ['Floky','8px','"Floky Outfit"','rgb(38, 38, 38)']
    ]) {
      await inSidePanel(nativeUi+".getElementById('appearance').click()");
      await settingsDialog.getByRole('button',{name,exact:true}).click();
      await settingsDialog.locator('button[type=submit]').click();
      await settingsDialog.waitFor({state:'hidden'});
      assert.deepEqual(await whenDiagram((g,name)=>{
        const ui=g.getRootNode();
        return ui.host.dataset.design===name && [getComputedStyle(g.querySelector('.fk-node')).borderRadius,
          getComputedStyle(ui.querySelector('header strong')).fontFamily.split(',')[0]];
      },name),[radius,title]);
      await page.evaluate(()=>document.documentElement.dataset.theme='light');
      assert.deepEqual(await whenDiagram(g=>g.getRootNode().host.dataset.diagramScheme==='light' &&
        [g.getRootNode().host.dataset.design,getComputedStyle(g).color]),[name,lightInk]);
      await page.evaluate(()=>document.documentElement.dataset.theme='dark');
      await whenDiagram(g=>g.getRootNode().host.dataset.diagramScheme==='dark');
    }
    await extWorker.evaluate(()=>chrome.storage.local.set({'floky.appearanceDark':{
      font:'system',body:'#283042',header:'#172031',accent:'#a0c2ff',bodyText:'#edf3ff',focusRing:'#aaccee'
    }}));
    assert(await whenDiagram(g=>getComputedStyle(g.querySelector('.fk-trigger')).backgroundColor==='rgb(40, 48, 66)' &&
      getComputedStyle(g).color==='rgb(237, 243, 255)'));
    await extWorker.evaluate(()=>chrome.storage.local.remove('floky.appearanceDark'));
    await page.evaluate(()=>delete document.documentElement.dataset.theme);
    await page.evaluate(()=>{
      const log=document.querySelector('[data-step-id=log]'),branch=log.parentElement;
      branch.id='reject-path';
      const button=document.createElement('button');
      button.textContent='Show branch';button.setAttribute('aria-controls',branch.id);button.setAttribute('aria-expanded','false');
      button.onclick=()=>setTimeout(()=>{branch.hidden=false;button.setAttribute('aria-expanded','true');},60);
      branch.before(button);
    });
    await inSidePanel("[..."+nativeGraph+".querySelectorAll('button.fk-node')].find(n=>n.textContent.includes('Log rejection')).click()");
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='log');
    await page.evaluate(()=>{
      const log=document.querySelector('[data-step-id=log]'),header=log.querySelector('a');
      header.setAttribute('aria-expanded','false');
      header.onclick=()=>{
        log.dataset.opens=String(Number(log.dataset.opens || 0)+1);
        header.setAttribute('aria-expanded','true');
        setTimeout(()=>{
          const form=document.createElement('form');form.className='inputFields';
          form.innerHTML='<label for="level">Level</label><select id="level" disabled><option>Error</option></select>'+
            '<label for="log-message">Message</label><textarea id="log-message">Provisioning incomplete</textarea>'+
            '<input type="password" aria-label="Password" value="unused-fixture">';
          log.append(form);
        },60);
      };
    });
    const toggleLog=()=>whenDiagram(g=>{
      const card=[...g.querySelectorAll('.fk-card-box')].find(n=>n.querySelector('.fk-node-title')?.textContent==='Log rejection');
      if(card) {card.querySelector('.fk-open').click();return true;}
    });
    {
      // Exercise the native extension panel, including the MAIN-world saved reader.
      const tables=/\/api\/now\/table\/sys_hub_/;
      const ids=['approval','decision','log','fallback','notify','final'];
      const records=ids.map((id,i)=>{
        const logic=['decision','fallback'].includes(id);
        const input=id==='decision'?'{{Created_1.current.priority}}':id==='final'?'{{log.output}}':null;
        return {flow:rootFlow,sys_id:String(i+1).repeat(32),ui_id:id,order:i+1,sys_updated_on:'2026-12-01 10:00:00',
          'action_type_parent.internal_name':id==='log'?'log':id==='notify'?'send_email':'',
          sys_class_name:logic?'sys_hub_flow_logic_instance_v2':'sys_hub_action_instance_v2',
          parent_ui_id:({log:'decision',notify:'fallback'})[id] || '',
          [logic?'logic_definition':'action_type']:{value:'b'.repeat(32),display_value:id},
          values:JSON.stringify(id==='log'?[{parameter:{name:'message',mandatory:true},value:''}]:
            input?[{name:id==='decision'?'condition':'record',value:input+(id==='decision'?'=1':'')}]:[])};
      });
      const api=async route=>{
        assert.equal(route.request().method(),'GET');
        const table=new URL(route.request().url()).pathname.split('/').pop();
        const result=table==='sys_hub_flow_component'?records:table==='sys_hub_trigger_instance_v2'?
          [{flow:rootFlow,sys_id:'c'.repeat(32),sys_updated_on:'2026-12-01 10:00:00',trigger_definition:{value:'d'.repeat(32),display_value:'Record Created'},
            trigger_inputs:'[{"name":"table","value":"incident"}]'}]:records.filter(r=>r.sys_class_name===table);
        await route.fulfill({json:{result}});
      };
      await ctx.route(tables,api);
      await page.evaluate(()=>{window.g_user={userID:'f'.repeat(32)};});
      const reviewKey=key=>whenDiagram((g,key)=>{
        const target=g.getRootNode().activeElement;
        return target && !target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      },key);
      const reviewReady=()=>whenDiagram(g=>g.querySelector('.fk-review-bar button:last-child:not(:disabled)') &&
        !g.querySelector('.fk-review').hidden && g.querySelector('.fk-review').innerText);
      await inSidePanel(nativeUi+".getElementById('fk-flow-review').focus()");
      await reviewKey('v');
      assert.match(await reviewReady(),/업무 목표|business rule/);
      assert.deepEqual(await inSidePanel(`(()=>{
        const g=${nativeGraph},panel=g.querySelector('.fk-review');
        return [panel.querySelectorAll('[data-task] small').length,panel.scrollWidth<=panel.clientWidth,
          g.querySelector('.fk-diagram-scroll').clientHeight,g.querySelector('.fk-map-controls').hidden];
      })()`),[5,true,0,true]);
      const task=key=>inSidePanel(nativeGraph+".querySelector('[data-task="+key+"]').click()");
      await reviewKey('ArrowDown');
      assert.equal(await inSidePanel(nativeUi+".activeElement.dataset.task"),'issues');
      await task('issues');
      assert.match(await reviewReady(),/Log rejection/);
      assert.equal(await inSidePanel(nativeGraph+".querySelectorAll('.fk-review-row').length"),2);
      await reviewKey('n');
      assert.match(await inSidePanel(nativeUi+".activeElement.textContent"),/log|Log rejection/);
      await reviewKey('g');
      assert.match(await inSidePanel(nativeGraph+".querySelector('[data-review-mark=source]').textContent"),/Log rejection/);
      assert.match(await inSidePanel(nativeGraph+".querySelector('[data-review-mark=target]').textContent"),/Finish review/);
      assert(await whenDiagram(g=>g.querySelector('.fk-data-wire')?.getAttribute('d') &&
        g.querySelectorAll('[data-review-caption]').length===2));
      await reviewKey('p');
      assert.equal(await page.locator('[data-step-id=log]').getAttribute('data-opens'),null);
      await reviewKey('ArrowRight');
      assert.match(await inSidePanel(nativeGraph+".querySelector('.fk-review-list').innerText"),/Record Created.*current.priority/);
      const contextId='7'.repeat(32),runApi=/\/api\/now\/(?:table\/sys_flow_context|processflow\/operations\/flow\/context\/)/;
      let runReads=0;
      await ctx.route(runApi,async route=>{
        assert.equal(route.request().method(),'GET');runReads++;
        const url=new URL(route.request().url());
        if(url.pathname.includes('/table/')) {
          assert(url.searchParams.get('sysparm_query').startsWith('flow='+rootFlow+'^'));
          return route.fulfill({json:{result:[{flow:rootFlow,sys_id:contextId,state:'COMPLETE',
            sys_created_on:'2026-12-02 10:01:02'}]}});
        }
        assert(url.pathname.endsWith('/'+contextId));
        const actionOperationsReports=Object.fromEntries([0,2,4,5].map(i=>[records[i].sys_id,
          {operationsCore:{state:i===4?'NOT_RUN':'COMPLETE'},operationsInput:{data:{ah_to:{value:'private@example.invalid'}}}}]));
        return route.fulfill({json:{result:{flowContext:{isTestRun:true,state:'COMPLETE'},flowReport:{
          operationsCore:{context:contextId,state:'COMPLETE'},operationsInput:{data:{current:{value:{priority:'1'}}}},
          flowLogicOperationsReports:{[records[1].sys_id]:{operationsCore:{state:'COMPLETE'},
            operationsInput:{data:{condition:{configurationValue:'{{Created_1.current.priority}}=1'}}}}},
          actionOperationsReports}}}});
      });
      await reviewKey('Escape');
      await task('goal');
      const reviewForm=nativeGraph+".querySelector('.fk-review-form')";
      let examples=0;
      const incidents=/\/api\/now\/table\/incident\?/;
      const dictionary=/\/api\/now\/table\/sys_dictionary\?/;
      await ctx.route(dictionary,async route=>{
        assert.equal(route.request().method(),'GET');
        assert.match(new URL(route.request().url()).searchParams.get('sysparm_query'),/^name=incident\^element=priority\^/);
        return route.fulfill({json:{result:[{name:'incident',element:'priority',column_label:'Priority',internal_type:'integer'}]}});
      });
      await ctx.route(incidents,async route=>{
        examples++;
        const args=new URL(route.request().url()).searchParams;
        assert.equal(route.request().method(),'GET');
        assert.equal(args.get('sysparm_query'),'number=INC0000001^ORDERBYDESCsys_updated_on');
        assert.equal(args.get('sysparm_fields'),'number,priority');
        return route.fulfill({json:{result:[{number:'INC0000001',priority:'1',short_description:'do not display'}]}});
      });
      await inSidePanel(reviewForm+".querySelector('textarea').value='P1만 메일, 항상 로그'");
      await inSidePanel(reviewForm+".querySelector('.fk-goal-ai').click()");
      await whenDiagram(g=>g.querySelector('.fk-review-form')?.innerText.includes(chrome.i18n.getMessage('goalAiConnect')));
      const goalText='P1 장애만 담당자에게 메일을 보내고, 담당자가 없으면 그룹 관리자에게 보내줘. 로그는 항상 남겨줘.';
      await inSidePanel("(()=>{const panel="+nativeUi+";window.qaReview={request:chrome.permissions.request,connect:chrome.runtime.connectNative,"+
        "disconnect(){},postMessage(msg){this.msg=msg},onMessage:{addListener(fn){qaReview.receive=fn}},onDisconnect:{addListener(){}}};"+
        "chrome.permissions.request=async()=>true;chrome.runtime.connectNative=()=>qaReview;"+
        "panel.querySelector('.agent-start').click();panel.querySelector('.mcp-box .chat-fill').click()})()");
      await inSidePanel("qaReview.receive({type:'agentReady',chatgpt:true,models:[],goalReview:true,requirementIR:'1.0'})");
      assert(await inSidePanel(nativeUi+".querySelector('.mcp-box').hidden && !"+nativeUi+".querySelector('.agent-preferences').getClientRects().length"));
      const goalFrame=await inSidePanel("(()=>{const input="+reviewForm+".querySelector('textarea');input.value="+JSON.stringify(goalText)+
        ";input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));return qaReview.msg})()");
      assert.deepEqual(goalFrame,{type:'agentGoal',request:goalFrame.request,text:goalText});
      const proposal=JSON.stringify(require('./tests/verification-fixtures.cjs').incident(false));
      await inSidePanel("qaReview.receive({type:'agentDelta',request:qaReview.msg.request,item:'one',text:"+JSON.stringify(proposal)+"});"+
        "qaReview.receive({type:'agentEnd',request:qaReview.msg.request,state:'done'})");
      await whenDiagram(g=>g.querySelectorAll('.fk-verification p').length===4);
      assert.equal(await inSidePanel(nativeGraph+".querySelectorAll('.fk-review-row').length"),0);
      assert(await inSidePanel(reviewForm+".innerText.includes('REQ-004')"));
      await inSidePanel("(()=>{const p="+nativeUi+";p.getElementById('fk-chat').click();"+
        "const input=p.querySelector('.chat-compose textarea');input.value="+JSON.stringify(goalText+' 이렇게 되는지 검증해볼래?')+
        ";qaReview.msg=null;input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()");
      const chatFrame=await whenDiagram(()=>qaReview.msg);
      assert.equal(chatFrame.type,'agentGoal');
      assert.equal(chatFrame.text,goalText+' 이렇게 되는지');
      await inSidePanel("qaReview.receive({type:'agentDelta',request:qaReview.msg.request,item:'two',text:"+JSON.stringify(proposal)+"});"+
        "qaReview.receive({type:'agentEnd',request:qaReview.msg.request,state:'done'})");
      await whenDiagram(g=>g.getRootNode().querySelector('.chat-result')?.getClientRects().length);
      assert(await inSidePanel(nativeUi+".querySelector('.chat-log').innerText.includes(chrome.i18n.getMessage('verifyPreview'))"));
      await inSidePanel(nativeUi+".querySelector('.chat-result').click()");
      assert(await inSidePanel(reviewForm+".innerText.includes('P1')"));
      await inSidePanel(reviewForm+".querySelector('.fk-verify-confirm').click()");
      await whenDiagram(g=>g.querySelectorAll('.fk-review-row').length===4);
      assert(await inSidePanel(nativeGraph+".querySelector('.fk-review-list').innerText.includes('INCONCLUSIVE')"));
      await inSidePanel(reviewForm+".querySelector('.fk-verify-explain').click()");
      const explanation=await whenDiagram(()=>qaReview.msg?.explain && qaReview.msg);
      assert.equal(explanation.type,'agentGoal');
      assert.doesNotMatch(explanation.text,/INC0000001|Log rejection|Created_1|P1 장애/);
      await inSidePanel("qaReview.receive({type:'agentDelta',request:qaReview.msg.request,item:'three',text:'{}'});"+
        "qaReview.receive({type:'agentEnd',request:qaReview.msg.request,state:'done'})");
      await whenDiagram(g=>g.querySelector('.fk-review-form').innerText.includes(chrome.i18n.getMessage('verifyFailed')));
      await reviewKey('r');
      await whenDiagram(g=>g.querySelector('.fk-review-list')?.innerText.includes(chrome.i18n.getMessage('verify_same')));
      assert.equal(await inSidePanel('qaReview.msg.request'),explanation.request);
      await inSidePanel(reviewForm+".querySelector('.fk-goal-summary').nextElementSibling.click()");
      assert.equal(runReads,0);
      assert.equal(examples,0);
      console.log('PASS chat to isolated goal preview, no run or incident reads, open matched review');
      await inSidePanel(nativeUi+".querySelector('.mcp-box .mcp-stop').click();chrome.permissions.request=qaReview.request;"+
        "chrome.runtime.connectNative=qaReview.connect;delete window.qaReview");
      console.log('PASS isolated Codex goal turn, Ctrl+Enter, recipient mapping and explicit incident read boundary');
      await inSidePanel(`(()=>{
        const p=${nativeUi};window.qaAI={fetch,permissions:chrome.permissions.request,requests:[]};
        chrome.permissions.request=async opts=>{qaAI.permission=opts;return true;};
        window.fetch=async(url,opts)=>{
          const body=JSON.parse(opts.body);
          qaAI.requests.push({url,body});
          return Response.json({choices:[{message:{content:body.messages[0].content.includes('Compile the ServiceNow requirement')?
            (qaAI.override || ${JSON.stringify(proposal)}):body.messages[0].content.includes('STATIC results')?
            JSON.stringify({explanations:JSON.parse(body.messages[1].content).results.map(r=>({id:r.id,text:'Review saved inputs.'}))}):
            qaAI.requests.length===1?'OK':'Provider reply'}}]});
        };
        p.querySelector('.fk-quick-ai').click();
        p.querySelector('.ai-other').click();
        const service=p.querySelector('.ai-service');
        service.value='ollama';service.dispatchEvent(new Event('change'));
        const models=p.querySelector('.ai-model-options');
        models.value='';models.dispatchEvent(new Event('change'));
        p.querySelector('.ai-model').value='test-model';
        p.querySelector('.mcp-box .chat-fill').click();
      })()`);
      await whenDiagram(g=>g.getRootNode().querySelector('.chat-local').textContent==='Ollama');
      assert.deepEqual(await inSidePanel('qaAI.permission'),{origins:['http://localhost/*']});
      const sendChat=text=>inSidePanel(`(()=>{
        const p=${nativeUi},q=p.querySelector('.chat-compose textarea');
        q.value=${JSON.stringify(text)};q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      })()`);
      await sendChat('지금 열려있는 Flow가 뭐야?');
      assert(await inSidePanel(nativeUi+".querySelector('.chat-log').innerText.includes("+nativeUi+".querySelector('.flow-name').textContent)"));
      await sendChat('지금 FLOW 전부 검증해줘');
      await whenDiagram(g=>g.getRootNode().querySelector('.chat-result')?.getClientRects().length);
      assert.equal(await inSidePanel('qaAI.requests.length'),1);
      await inSidePanel(`(()=>{
        const p=${nativeUi},g=${nativeGraph};
        p.querySelector('.chat-result').click();
        p.host.style.setProperty('--fk-world-height','0px');
        [...g.querySelectorAll('.fk-review-row')].find(r=>r.innerText.includes('Finish review')).click();
      })()`);
      await whenDiagram(g=>{
        const a=g.querySelector('.fk-diagram-scroll').getBoundingClientRect();
        const b=g.querySelector('[data-review-mark=target]')?.getBoundingClientRect();
        return b && b.top>=a.top && b.bottom<=a.bottom && b.left>=a.left && b.right<=a.right;
      });
      await inSidePanel(nativeUi+".getElementById('fk-chat').click()");
      await sendChat('Design discussion only');
      await whenDiagram(g=>g.getRootNode().querySelector('.chat-log').innerText.includes('Provider reply'));
      await sendChat('/check '+goalText);
      await whenDiagram(g=>g.getRootNode().querySelector('.chat-result')?.getClientRects().length);
      const frames=await inSidePanel('qaAI.requests');
      assert.equal(frames.length,3);
      assert.equal(frames[2].url,'http://localhost:11434/v1/chat/completions');
      assert.deepEqual(frames[2].body.messages.slice(1),[{role:'user',content:goalText}]);
      await inSidePanel(nativeUi+".querySelector('.chat-result').click()");
      await inSidePanel(reviewForm+".querySelector('.fk-verify-confirm').click()");
      await whenDiagram(g=>g.querySelectorAll('.fk-review-row').length===4);
      await inSidePanel(reviewForm+".querySelector('.fk-verify-explain').click()");
      await whenDiagram(g=>g.querySelector('.fk-verification [role=status]')?.innerText.includes('Review saved inputs.'));
      const sent=await inSidePanel("qaAI.requests.at(-1).body.messages");
      assert.equal(sent.length,2);
      assert.doesNotMatch(sent[1].content,/INC0000001|Design discussion|Created_1|Log rejection/);
      assert.ok(JSON.parse(sent[1].content).references.some(ref=>ref.release==='Zurich'));
      await inSidePanel(reviewForm+".querySelector('.fk-goal-summary').nextElementSibling.click()");
      await inSidePanel(`(()=>{
        qaAI.override=JSON.stringify({status:'needs_clarification',schemaVersion:'1.0',context:{table:'incident'},
          requirements:[],clarifications:['Which priority?'],unsupported:[]});
        const form=${reviewForm};
        form.querySelector('textarea').value='Urgent incidents';form.querySelector('.fk-goal-ai').click();
      })()`);
      await whenDiagram(g=>g.querySelector('.fk-goal-info')?.innerText.includes('Which priority?'));
      assert.equal(await inSidePanel(reviewForm+".querySelectorAll('.fk-verify-confirm').length"),0);
      await inSidePanel(nativeUi+".getElementById('fk-chat').click()");
      console.log('PASS direct explanation uses only evidence, clarification cannot run a rule');
      assert.equal(examples,0);assert.equal(runReads,0);
      await inSidePanel(`(()=>{
        const p=${nativeUi};
        p.querySelector('.agent-preferences').click();p.querySelector('.ai-switch').click();
        if(!p.querySelector('.agent-start').getClientRects().length || p.querySelector('.chat-log').innerText.includes('Provider reply'))
          throw Error('Switch should end direct chat and reopen provider selection');
        p.querySelector('.agent-preferences').click();
        window.fetch=qaAI.fetch;chrome.permissions.request=qaAI.permissions;delete window.qaAI;
        p.getElementById('fk-chat').click();
        p.querySelector('.fk-goal-summary').nextElementSibling.click();
      })()`);
      console.log('PASS direct provider selection, test, chat and isolated P1 verification without Codex');
      await inSidePanel(reviewForm+".querySelector('textarea').value='P1만 메일, 항상 로그'");
      await inSidePanel(`(()=>{
        const form=${reviewForm};
        form.querySelector('.fk-goal-ai').nextElementSibling.click();
        const p=form.querySelectorAll('select')[1];p.value='1';p.dispatchEvent(new Event('change'));
        form.querySelector('input[type=checkbox]').checked=true;
        form.querySelector('.fk-goal-options .fk-review-apply').click();
      })()`);
      assert(await inSidePanel(nativeGraph+".querySelectorAll('[data-verdict=mismatch]').length>0"));
      await inSidePanel(nativeGraph+".querySelector('.fk-review-preview').click()");
      assert(await inSidePanel(nativeGraph+".querySelectorAll('[data-review-outcome=skip]').length>0"));
      await reviewKey('Escape');
      assert.deepEqual(await inSidePanel("(()=>{const g="+nativeGraph+", picker=g.querySelector('.fk-case-picker');"+
        "const visible=()=>[...g.querySelectorAll('.fk-scenario')].filter(el=>el.getClientRects().length).length;"+
        "const before=visible();picker.selectedIndex=1;picker.dispatchEvent(new Event('change'));"+
        "const next=g.querySelectorAll('.fk-scenario')[1].getAttribute('aria-current');"+
        "const all=g.querySelector('.fk-case-bar button:last-child');all.click();const full=g.querySelectorAll('.fk-review-row').length;"+
        "all.click();return [before,next,full>picker.options.length,visible()]})()"),[1,'true',true,1]);
      assert.equal(examples,0);
      await inSidePanel(reviewForm+".querySelector('.fk-sample-options summary').click()");
      await inSidePanel(reviewForm+".querySelector('input[type=text]').value='INC0000001'");
      await inSidePanel(reviewForm+".querySelector('.fk-goal-samples').click()");
      const sample=await whenDiagram(g=>g.querySelector('.fk-review-list').innerText.includes('INC0000001') && g.querySelector('.fk-review-list').innerText);
      assert.doesNotMatch(sample,/do not display/);assert.equal(examples,1);
      assert(await inSidePanel(reviewForm+".innerText.includes(chrome.i18n.getMessage('goalSchemaOK'))"));
      await ctx.unroute(incidents);await ctx.unroute(dictionary);
      await inSidePanel(nativeUi+".getElementById('diagram').click()");
      assert(await inSidePanel(nativeGraph+".querySelector('.fk-diagram-scroll').clientHeight>0"));
      assert.deepEqual(await inSidePanel(`(()=>{
        const g=${nativeGraph},search=g.querySelector('.fk-step-search input');
        search.focus();search.value='#3';search.dispatchEvent(new Event('input'));
        const found=g.querySelector('.fk-view-list').innerText.includes('Log rejection');
        search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
        return [found,g.getRootNode().activeElement?.id];
      })()`),[true,'diagram']);
      await inSidePanel(nativeUi+".getElementById('fk-flow-review').click()");
      assert.match(await reviewReady(),/INC0000001/);assert.equal(examples,1);
      await reviewKey('Escape');
      await task('run');
      assert.equal(runReads,0);
      await inSidePanel(reviewForm+".querySelector('button').click()");
      await whenDiagram(g=>g.querySelector('.fk-review-form select')?.options.length===2);
      await inSidePanel("(()=>{const select="+reviewForm+".querySelector('select');select.selectedIndex=1;select.dispatchEvent(new Event('change'));})()");
      await inSidePanel(reviewForm+".querySelector('.fk-review-apply').click()");
      const evidence=await whenDiagram(g=>g.querySelector('[data-verdict=missing]') && g.querySelector('.fk-review').innerText);
      assert.match(evidence,/P1/);assert.doesNotMatch(evidence,/private@example/);
      assert.equal(runReads,3);
      await inSidePanel(nativeGraph+".querySelector('.fk-review-preview').click()");
      assert(await inSidePanel(nativeGraph+".querySelectorAll('[data-review-outcome=match]').length===3"));
      assert.match(await inSidePanel(nativeGraph+".querySelector('[data-review-outcome=missing]').innerText"),/Notify requester/);
      await ctx.unroute(runApi);
      console.log('PASS L2 branch reachability, L3 Korean goal with common log and L4 selected test versus goal');
      records[2].values=JSON.stringify([{parameter:{name:'message',mandatory:true},value:'private change'}]);
      await reviewKey('r');
      await reviewReady();
      await reviewKey('ArrowRight');
      const delta=await inSidePanel(nativeGraph+".querySelector('.fk-review-list').innerText");
      assert.match(delta,/message/);assert.doesNotMatch(delta,/private change/);
      await reviewKey('Enter');
      await page.locator('#log-message').waitFor();
      assert.equal(await page.locator('[data-step-id=log]').getAttribute('data-opens'),'1');
      await reviewKey('Escape');
      assert.match(await inSidePanel(nativeUi+".activeElement.textContent"),/message/);
      await reviewKey('Escape');
      assert.equal(await inSidePanel(nativeGraph+".querySelectorAll('[data-review-mark]').length"),0);
      await reviewKey('Escape');
      assert(await inSidePanel(nativeGraph+".querySelector('.fk-review').hidden"));
      assert.equal(await inSidePanel(nativeGraph+".querySelector('.fk-data-wire').hasAttribute('d')"),false);
      records.push({...records[1],sys_id:'7'.repeat(32),ui_id:'repeat',order:7,values:'[]'});
      await page.evaluate(()=>{
        document.querySelector('.actionContainer').insertAdjacentHTML('beforeend',
          '<article class="componentInstance sandwich-top" data-step-id="repeat" id="repeat" data-flow-logic-type="DOUNTIL"><a id="flow_action_7_expand_form" aria-label="Expand Action 7 - Do the following until">Do the following</a></article>'+
          '<article class="componentInstance sandwich-bottom" data-step-id="repeat" id="repeat"><a id="flow_action_8_expand_form" aria-label="Expand Action 7 - Do the following until">until</a></article>');
      });
      await whenDiagram(g=>g.querySelectorAll('.fk-node').length===10);
      await inSidePanel(nativeUi+".getElementById('fk-flow-review').click()");
      assert.match(await reviewReady(),/업무 목표|business rule/);
      await reviewKey('Escape');
      await page.evaluate(()=>document.querySelectorAll('.sandwich-top,.sandwich-bottom').forEach(el=>el.remove()));
      await whenDiagram(g=>g.querySelectorAll('.fk-node').length===8);
      console.log('PASS paired Do Until controls match a single saved step');
      await ctx.unroute(tables,api);
      await page.evaluate(()=>{
        delete window.g_user;
        const log=document.querySelector('[data-step-id=log]');
        log.querySelector('form').remove();delete log.dataset.opens;
        log.querySelector('a').setAttribute('aria-expanded','false');
      });
      console.log('PASS saved flow review, keyboard navigation, branch/trigger sources, private input diff and close');
    }
    await chooseView('outline');
    const logRowId=await whenDiagram(g=>{
      const row=g.querySelector('.fk-view-list [aria-current=step]');
      if(!row?.textContent.includes('Log rejection')) return false;
      row.focus();
      return row.dataset.step;
    });
    await page.evaluate(()=>{
      const log=document.querySelector('[data-step-id=log]');
      for(const id of ['check-a','check-b']) {
        const step=document.createElement('article');
        step.dataset.stepId=id;step.textContent='Check reason';
        log.before(step);
      }
    });
    assert(await whenDiagram((g,id)=>{
      const list=g.querySelector('.fk-view-list');
      return list.querySelector('[data-group][aria-expanded=true]') &&
        list.querySelector('[aria-current=step]')?.dataset.step===id && g.getRootNode().activeElement?.dataset.step===id;
    },logRowId));
    await page.evaluate(()=>document.querySelectorAll('#reject-path [data-step-id^="check-"]').forEach(step=>step.remove()));
    assert(await whenDiagram((g,id)=>!g.querySelector('.fk-view-list [data-group]') &&
      g.getRootNode().activeElement?.dataset.step===id,logRowId));
    assert(await whenDiagram(g=>{
      const row=[...g.querySelectorAll('.fk-view-row')].find(el=>el.textContent.includes('Log rejection'));
      if(!row) return false;
      row.focus();
      return !row.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    }));
    const inspect=panel.locator('.fk-properties');
    await inspect.locator('dd').first().waitFor({state:'attached'});
    assert.equal(await inSidePanel(nativeGraph+".querySelector('.fk-view-controls select').value"),'outline');
    await chooseView('map');
    assert.deepEqual(await inspect.locator('dt').allTextContents(),['Level','Message']);
    assert.deepEqual(await inspect.locator('dd').allTextContents(),['Error','Provisioning incomplete']);
    const fieldShortcut=await inSidePanel(`(()=>{
      const g=${nativeGraph},card=g.querySelector('.fk-node[aria-current=step]');
      const press=key=>!card.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      card.focus();
      if(!press('/') || !g.getRootNode().activeElement.matches('.fk-step-search input'))return false;
      card.focus();return press('f');
    })()`);
    assert(fieldShortcut);
    await whenDiagram(g=>{
      const root=g.getRootNode(),q=root.querySelector('#finder:not([hidden]) #fk-query');
      return q && q===root.activeElement && q.getClientRects().length && root.querySelector('#fk-results').innerText.includes('Message');
    });
    await inSidePanel(nativeUi+".activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
    await whenDiagram(g=>g.getRootNode().querySelector('#finder').hidden);
    console.log('PASS keyboard step search and Studio field finder on the focused diagram card');
    await page.locator('#log-message').fill('Group has no members');
    assert(await whenDiagram(g=>g.querySelector('.fk-properties')?.textContent.includes('Group has no members')));
    await page.evaluate(()=>{
      const form=document.querySelector('#log-message').form;
      form.insertAdjacentHTML('beforeend',`<div class="form-group"><label>Record</label><span class="data-pill" contenteditable="false">Trigger➛Task SLA Record</span></div>
        <div class="form-group"><label>Table</label><div class="select2-container"><span class="select2-chosen">Task SLA [task_sla]</span></div>
        <select aria-hidden="true" class="select2-offscreen"><option>task_sla</option></select></div>
        <div class="form-group"><label>Conditions</label><test-filter></test-filter></div>
        <label for="timeout">Enable timeout</label><input type="checkbox" id="timeout" disabled>
        <div><input readonly value="a to z"><button id="sort-script" aria-label="Toggle scripting on for Sort Type"></button></div>
        <div class="form-group"><label>Fields</label><div class="template_picker"><div class="colrow"><div class="colselect"><select disabled><option>Parm1</option></select></div>
        <div class="colfield">Manager of <span class="data-pill" role="button" contenteditable="false">Trigger➛...➛Assigned to<button aria-label="Delete pill: Trigger➛Task➛Assigned to"></button></span></div></div></div></div>`);
      const filter=form.querySelector('test-filter'),root=filter.attachShadow({mode:'closed'});
      filter.innerHTML='<span slot="record"><span title="Delete pill: Trigger➛Task SLA Record➛Sys ID"></span></span>';
      root.innerHTML='<div role="group" aria-label="Entering individual predicate row"><input readonly value="Has breached"><input readonly value="is"><input readonly value="true"><button disabled aria-label="Remove Has breached is true"></button></div>'+
        '<div role="group" aria-label="Entering individual predicate row"><slot name="record"></slot><button disabled aria-label="Remove Sys ID is {{SLA Task_1.task_sla_record.sys_id}}"></button></div>';
    });
    const readSla=g=>{
      const rows=g.querySelectorAll('.fk-properties dt');return Object.fromEntries([...rows].map(n=>[n.textContent,n.nextElementSibling.textContent]));
    };
    await whenDiagram(g=>[...g.querySelectorAll('.fk-properties dd')].some(n=>n.textContent==='Has breached is true'));
    const sla=await whenDiagram(readSla);
    assert.deepEqual([sla.Record,sla.Table,sla.Conditions,sla['Enable timeout'],sla['Sort Type'],sla['Fields · Parm1']],
      ['Trigger➛Task SLA Record','Task SLA [task_sla]','Sys ID is Trigger➛Task SLA Record➛Sys ID','false','a to z','Manager of Trigger➛Task➛Assigned to']);
    await toggleLog();await inspect.waitFor({state:'detached'});
    await toggleLog();await inspect.waitFor({state:'attached'});
    assert.equal(await page.locator('[data-step-id=log]').getAttribute('data-opens'),'1');
    await page.evaluate(()=>{
      document.querySelector('[data-step-id=final]').textContent='Archive review';
      document.querySelector('[data-step-id=log]').remove();
    });
    await page.waitForFunction(()=>document.querySelector('[data-flowkeys-panel]').shadowRoot.querySelector('#fk-diagram').textContent.includes('Archive review'));
    assert.equal(await panel.locator('.fk-lane').first().locator('.fk-node').count(),0);
    await page.evaluate(()=>{
      document.querySelector('.actionContainer').innerHTML=`<div role="tree">
        <div role="treeitem" aria-level="1" data-step-id="loop" data-logic-type="for_each">For Each item</div>
        <div role="treeitem" aria-level="2" class="instance-type-action">If needed, notify owner</div>
        <div role="treeitem" aria-level="1" class="instance-type-subflow" data-step-id="audit">Audit</div></div>
        <article data-step-id="parallel" data-logic-type="parallel">In parallel
          <article data-step-id="one">Notify team</article><article data-step-id="two">Update record</article></article>
        <div data-error-handler><article data-step-id="error">Send incident</article></div>`;
    });
    await panel.locator('.fk-loop').waitFor({state:'attached'});
    assert.equal(await panel.locator('.fk-card-box:has(>.fk-loop) + .fk-children .fk-action .fk-node-title').textContent(),'If needed, notify owner');
    assert.equal(await panel.locator('.fk-subflow .fk-node-title').textContent(),'Audit');
    assert.deepEqual(await panel.locator('.fk-parallel-lanes > .fk-lane .fk-node-title').allTextContents(),['Notify team','Update record']);
    assert.equal(await panel.locator('.fk-graph > .fk-lane-label + .fk-sequence .fk-node-title').textContent(),'Send incident');
    assert(await whenDiagram(g=>['loop','subflow','parallel','error'].every(k=>g.querySelector('.fk-icon-'+k+' svg path'))));
    {
      const audit='b'.repeat(32),verify='c'.repeat(32);
      const action='sys_hub_action_instance_v2',logic='sys_hub_flow_logic_instance_v2',call='sys_hub_sub_flow_instance_v2';
      const ref=(value,display_value)=>({value,display_value});
      const packed=entries=>require('node:zlib').gzipSync(JSON.stringify(entries)).toString('base64');
      const definitions=[
        {flow:rootFlow,sys_class_name:call,ui_id:'audit',subflow:ref(audit,'Audit')},
        {flow:rootFlow,sys_class_name:call,ui_id:'repeat',subflow:ref(audit,'Audit')},
        {flow:audit,sys_class_name:call,ui_id:'check',order:'2',parent_ui_id:'branch',subflow:ref(verify,'Verify')},
        {flow:audit,sys_class_name:logic,ui_id:'branch',order:'1',logic_definition:ref('if','If'),
          values:JSON.stringify([{name:'condition',value:'{{subflow.status}}=pending^ORpriority=1^active=true^NQcount>3'}])},
        {flow:audit,sys_class_name:action,ui_id:'after',order:'10',action_type_parent:ref('log','Log'),comment:'Audit complete',
          values:packed([{name:'message',parameter:{label:'Message'},value:'{{check.output}}'},
            {name:'variables',children:[{parameter:{label:'Enabled'},value:false},{name:'Count',value:0}]},
            {name:'fields',parameter:{type:'template_value'},value:'status=open^notes=a^^b'},
            {name:'api_key',value:'must-not-be-shown'},{name:'dynamic',scriptActive:true,value:'doNotRun()'}])},
        {flow:verify,sys_class_name:call,ui_id:'again',order:'1',subflow:ref(audit,'Audit')},
        {flow:verify,sys_class_name:logic,ui_id:'done',order:'2',logic_definition:ref('end','End'),values:'not-valid-data'}
      ];
      const api=/\/api\/now\/table\/sys_hub_/;
      const requests=[];
      let denied=true;
      await ctx.route(api,async route=>{
        const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').pop();
        const params=url.searchParams,fields=params.get('sysparm_fields').split(',');
        const [flow,uid]=params.get('sysparm_query').split('^').map(part=>part.split('=')[1]);
        requests.push([req.method(),url.origin,flow,table,fields]);
        if(denied) return route.fulfill({status:403,body:''});
        const records=definitions.filter(r=>r.flow===flow && (!uid || uid===r.ui_id) &&
          (table==='sys_hub_flow_component' || table===r.sys_class_name));
        await route.fulfill({json:{result:records.map(row=>Object.fromEntries(fields.map(key=>
          [key,typeof row[key]==='object'?row[key]:ref(row[key] ?? '',row[key] ?? '')])))}});
      });
      const doubleClickCall=selector=>whenDiagram((g,selector)=>{
        const card=g.querySelector(selector);
        if(!card) return false;
        for(const [type,detail] of [['click',1],['click',2],['dblclick',2]])
          card.dispatchEvent(new MouseEvent(type,{bubbles:true,detail}));
        return true;
      },selector);
      const startUrl=page.url();
      const callLayout=g=>{
        const call=g.querySelector('button.fk-subflow'),next=call.closest('.fk-unit').nextElementSibling.querySelector('.fk-node');
        const a=call.getBoundingClientRect(),b=next.getBoundingClientRect();
        return [b.x-a.x,b.top-a.bottom];
      };
      const beforeExpansion=await whenDiagram(callLayout);
      await doubleClickCall('button.fk-subflow');
      await whenDiagram(g=>/access|조회 권한/.test(g.querySelector('.fk-diagram-notice').textContent));
      assert.equal(await panel.locator('.fk-substep').count(),0);
      denied=false;
      // Observe the animation on the first rendered frame, independent of
      // how long the simulated ServiceNow lookup takes.
      const expandWithMotion=reduce=>inSidePanel(async send=>{
        await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduce?'reduce':'no-preference'}]});
        try {
          const expression=`new Promise(resolve=>{
            const graph=${nativeGraph},card=graph.querySelector('button.fk-subflow');
            const observer=new MutationObserver(()=>{
              const body=graph.querySelector('.fk-subflow-body');
              if(!body) return;
              observer.disconnect();
              resolve(body.getAnimations().some(a=>a.effect.getKeyframes()[0].clipPath?.includes('100%')));
            });
            observer.observe(graph,{subtree:true,childList:true});
            card.focus();
            card.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',ctrlKey:true}));
          })`;
          return (await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
        } finally {await send('Emulation.setEmulatedMedia',{features:[]});}
      });
      assert.equal(await expandWithMotion(false),true);
      assert.deepEqual(await whenDiagram(g=>g.querySelector('.fk-true .fk-substep.fk-subflow') &&
        [...g.querySelectorAll('.fk-substep .fk-node-title')].map(n=>n.textContent)),['If','Verify','Log']);
      assert(await whenDiagram(g=>g.querySelector('.fk-subflow-body .fk-node-annotation')?.textContent==='Audit complete' &&
        g.querySelector('.fk-path [aria-current=page]')?.textContent==='Audit' &&
        g.querySelector('button.fk-subflow').getAttribute('aria-expanded')==='true'));
      const loaded=requests.length;
      await chooseView('pills');
      assert(await whenDiagram(g=>g.querySelector('.fk-view-list')?.textContent.includes('Verify · output')));
      await chooseView('calls');
      assert(await whenDiagram(g=>g.querySelectorAll('.fk-view-list [aria-expanded]').length===2));
      await chooseView('map');
      assert.equal(requests.length,loaded);
      await page.waitForFunction(()=>document.querySelector('[data-step-id=audit][data-floky-diagram-selected]'));
      assert.equal(await whenDiagram(g=>g.querySelector('#fk-subflow-refresh:not([hidden])')?.textContent),
        ui('Refresh','새로고침'));
      await inSidePanel(nativeGraph+".querySelector('.fk-substep.fk-if').click()");
      assert.equal(await whenDiagram(g=>g.querySelector('.fk-subflow-body .fk-prop-condition')?.textContent),
        '(Subflow → status = pending\nOR priority = 1)\nAND active = true\nOR\ncount > 3');
      await inSidePanel(nativeGraph+".querySelector('.fk-substep.fk-action + .fk-open').click()");
      assert.deepEqual(await whenDiagram(g=>g.querySelector('.fk-substep.fk-action[aria-expanded=true]') &&
        [...g.querySelectorAll('.fk-subflow-body dd')].map(el=>el.textContent)),
        ['#2 Verify → output','false','0','status = open\nnotes = a^b','••••••','[Script]']);
      assert.equal(loaded,requests.length);
      await doubleClickCall('.fk-substep.fk-subflow');
      await whenDiagram(g=>g.querySelectorAll('.fk-subflow-body').length===2 &&
        g.querySelector('.fk-path [aria-current=page]').textContent==='Verify');
      assert.deepEqual(await whenDiagram(callLayout),beforeExpansion);
      assert(await whenDiagram(g=>{
        const branches=[...g.querySelectorAll('.fk-subflow-body')];
        const space=g.querySelector('.fk-map-space').getBoundingClientRect();
        return g.querySelector('.fk-call-links')?.getAttribute('d')?.split('M').length===3 && branches.every(body=>{
          const card=body.previousElementSibling.firstElementChild.getBoundingClientRect(),box=body.getBoundingClientRect();
          const label=body.firstElementChild.getBoundingClientRect();
          return box.left>card.right && Math.abs(label.top+label.height/2-card.top-card.height/2)<2 &&
            space.right>=box.right && space.bottom>=box.bottom;
        });
      }));
      await inSidePanel(nativeGraph+".querySelector('.fk-substep.fk-end').click()");
      await whenDiagram(g=>g.querySelector('.fk-subflow-body .fk-prop-empty')?.textContent);
      assert.equal(await panel.locator('.fk-subflow-body .fk-properties').count(),3);
      await doubleClickCall('.fk-subflow-body .fk-subflow-body button.fk-subflow');
      await whenDiagram(g=>/already appears|이미 포함/.test(g.querySelector('.fk-diagram-notice').textContent));
      await inSidePanel(nativeGraph+".querySelector('.fk-path button:last-of-type').click()");
      await whenDiagram(g=>g.querySelectorAll('.fk-subflow-body').length===1 &&
        g.querySelector('.fk-path [aria-current=page]').textContent==='Audit');
      await page.evaluate(()=>{
        const list=document.querySelector('.actionContainer');
        for(let i=0;i<55;i++) list.insertAdjacentHTML('beforeend','<article data-step-id="spacer'+i+'">Review '+i+'</article>');
        list.insertAdjacentHTML('beforeend','<article data-step-id="repeat" class="instance-type-subflow">Audit</article>');
      });
      await whenDiagram(g=>g.querySelectorAll('button.fk-subflow:not(.fk-substep)').length===2);
      const beforeRepeat=requests.length;
      await doubleClickCall('button.fk-subflow:not(.fk-substep)[aria-expanded=false]');
      await whenDiagram(g=>g.querySelectorAll('.fk-preview-tab').length===2 &&
        g.querySelectorAll('.fk-subflow-body').length===2);
      assert(await whenDiagram(g=>{
        const [a,b]=[...g.querySelectorAll('.fk-subflow-body')].map(body=>body.getBoundingClientRect());
        const names=[...g.querySelectorAll('.fk-preview-tab button:first-child')].map(el=>el.textContent);
        return a.bottom<b.top && names[0]!==names[1] && names.every(name=>name.endsWith('Audit'));
      }));
      const both=requests.length;
      assert.equal(both,beforeRepeat,'a second call site must reuse the definition without a lookup');
      await page.waitForFunction(()=>document.querySelector('[data-step-id=repeat][data-floky-diagram-selected]'));
      const travel=await inSidePanel(`new Promise(resolve=>{
        const g=${nativeGraph},pane=g.querySelector('.fk-diagram-scroll');
        pane.scrollTop=pane.scrollHeight;
        const start=pane.scrollTop,frames=new Set(),time=performance.now();
        const child=g.querySelector('.fk-substep');
        g.querySelector('.fk-preview-tab button').click();
        const sample=now=>{
          frames.add(pane.scrollTop);
          if(now-time<850) return requestAnimationFrame(sample);
          resolve([(start-pane.scrollTop)/pane.clientHeight,frames.size,child.isConnected]);
        };
        requestAnimationFrame(sample);
      })`);
      assert(travel[0]>2 && travel[1]>3 && travel[2],'smooth long-distance tab switch without graph replacement: '+travel);
      await whenDiagram(g=>g.querySelector('.fk-preview-tab:first-child [aria-pressed=true]') &&
        g.querySelector('button.fk-subflow[aria-current=step]')===g.querySelector('button.fk-subflow'));
      await page.waitForFunction(()=>document.querySelector('[data-step-id=audit][data-floky-diagram-selected]'));
      // Real board clicks must follow the call site, even for two identical
      // definitions and when clicking the same step again after panning away.
      const followBoardCall=async (id,index)=>{
        await page.locator('[data-step-id='+id+']').click();
        await whenDiagram((g,index)=>{
          const card=g.querySelectorAll('button.fk-subflow:not(.fk-substep)')[index];
          const active=g.querySelector('.fk-preview-tab [aria-pressed=true]');
          const body=g.getRootNode().getElementById(card.id+'-body');
          const area=g.querySelector('.fk-diagram-scroll').getBoundingClientRect();
          const first=body.querySelector('.fk-substep').getBoundingClientRect();
          return active?.getAttribute('aria-controls')===body.id && card.matches('[aria-current=step]') &&
            first.top>=area.top && first.bottom<=area.bottom && first.left>=area.left && first.right<=area.right;
        },index);
      };
      await followBoardCall('repeat',1);
      await inSidePanel(nativeGraph+".querySelector('.fk-diagram-scroll').scrollTo(0,0)");
      await followBoardCall('repeat',1);
      await followBoardCall('audit',0);
      assert.equal(requests.length,both,'board clicks should reuse the open preview');
      await inSidePanel(nativeGraph+".querySelector('.fk-preview-tab:last-child button:last-child').click()");
      await whenDiagram(g=>g.querySelectorAll('.fk-subflow-body').length===1 &&
        g.querySelectorAll('.fk-subflow-body .fk-properties').length===2);
      await page.locator('[data-step-id=repeat]').click();
      await whenDiagram(g=>g.querySelector('button.fk-subflow[aria-current=step][aria-expanded=false]') &&
        g.querySelectorAll('.fk-subflow-body').length===1);
      assert.equal(both,requests.length);
      await inSidePanel(nativeGraph+".querySelector('.fk-path button').click()");
      await whenDiagram(g=>g.querySelector('.fk-path').hidden && !g.querySelector('.fk-substep'));
      assert.equal(await expandWithMotion(true),false);
      assert.equal(requests.length,both,'reopening a collapsed preview uses the same source data');
      await doubleClickCall('button.fk-subflow');
      await whenDiagram(g=>!g.querySelector('.fk-subflow-body') && !g.querySelector('.fk-diagram-heading').hidden);
      assert.equal(page.url(),startUrl);
      assert(requests.every(([method,origin,,,fields])=>method==='GET' && origin===new URL(startUrl).origin &&
        fields.every(field=>!/(?:script|input|output)/.test(field))));
      assert.deepEqual(requests.filter(r=>r[2]===rootFlow).map(r=>r[3]),[call,call],'one rejected lookup and one retry');
      assert.deepEqual(requests.filter(r=>r[3]==='sys_hub_flow_component').map(r=>r[2]),[audit,verify]);
      // A new diagram is a fresh read. Even simultaneous opens share in-flight
      // requests, but each call site gets its own expandable fields.
      const toggleDiagram=()=>inSidePanel(nativeUi+".getElementById('diagram').click()");
      await toggleDiagram();await whenDiagram(g=>g.hidden);
      await toggleDiagram();await whenDiagram(g=>!g.hidden && g.querySelectorAll('button.fk-subflow').length===2);
      await whenDiagram(g=>{
        for(const card of g.querySelectorAll('button.fk-subflow')) card.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        return true;
      });
      await whenDiagram(g=>g.querySelectorAll('.fk-subflow-body').length===2);
      assert.equal(requests.slice(both).filter(r=>r[2]===rootFlow).length,1);
      assert.equal(requests.slice(both).filter(r=>r[2]===audit).length,4);
      const refreshPreview=()=>inSidePanel(nativeGraph+".querySelector('#fk-subflow-refresh').click()");
      await inSidePanel(nativeGraph+".querySelector('.fk-substep.fk-action').click()");
      await whenDiagram(g=>g.querySelector('.fk-substep.fk-action[aria-expanded=true]'));
      await doubleClickCall('.fk-substep.fk-subflow');
      await whenDiagram(g=>g.querySelectorAll('.fk-preview-tab').length===3);
      await inSidePanel(nativeGraph+".querySelector('.fk-preview-tab:nth-child(2) button').click()");
      await page.waitForFunction(()=>document.querySelector('[data-step-id=repeat][data-floky-diagram-selected]'));
      await inSidePanel(nativeGraph+".querySelector('.fk-preview-tab:last-child button').click()");
      await page.waitForFunction(()=>document.querySelector('[data-step-id=audit][data-floky-diagram-selected]'));
      await inSidePanel(nativeGraph+".querySelector('.fk-preview-tab:first-child button').click()");
      await whenDiagram(g=>g.querySelector('.fk-preview-tab:first-child [aria-pressed=true]'));
      // Both clicks use the same panel snapshot, before a round trip to Studio.
      await inSidePanel(`(()=>{
        const tabs=${nativeGraph}.querySelectorAll('.fk-preview-tab [aria-controls]');
        tabs[1].click();tabs[2].click();
      })()`);
      await whenDiagram(g=>g.querySelector('.fk-preview-tab:last-child [aria-pressed=true]') &&
        g.querySelector('button.fk-subflow[aria-current=step]')===g.querySelector('button.fk-subflow'));
      await inSidePanel(nativeGraph+".querySelector('.fk-preview-tab:first-child button').click()");
      await whenDiagram(g=>g.querySelector('.fk-preview-tab:first-child [aria-pressed=true]'));
      denied=true;
      await refreshPreview();
      await whenDiagram(g=>/Refresh failed|새로고침에 실패/.test(g.querySelector('.fk-diagram-notice').textContent));
      assert.equal(await panel.locator('.fk-subflow-body').count(),3);
      denied=false;
      const beforeRefresh=requests.length;
      const log=definitions.find(row=>row.ui_id==='after');
      log.comment='Updated audit';log.values=packed([{name:'message',value:'Updated input'}]);
      await refreshPreview();
      await whenDiagram(g=>[...g.querySelectorAll('.fk-substep .fk-node-annotation')].filter(n=>n.textContent==='Updated audit').length===2 &&
        g.querySelector('.fk-subflow-body dd')?.textContent==='Updated input' &&
        g.querySelectorAll('.fk-subflow-body').length===3 && !g.querySelector('.fk-diagram-notice').textContent);
      assert.deepEqual(requests.slice(beforeRefresh).map(r=>r[2]),[audit,audit,audit,audit]);
      await doubleClickCall('button.fk-subflow:not(.fk-substep)');
      await whenDiagram(g=>g.querySelectorAll('.fk-subflow-body').length===1);
      await doubleClickCall('button.fk-subflow:not(.fk-substep)');
      await whenDiagram(g=>[...g.querySelectorAll('.fk-substep .fk-node-annotation')].filter(n=>n.textContent==='Updated audit').length===2);
      assert.equal(requests.length,beforeRefresh+4,'reopening must use the refreshed cache');
      console.log('PASS shared Subflow refresh, preserved details and children, failed refresh retry, Studio caller selection');
      await whenDiagram(g=>{
        for(const card of g.querySelectorAll('button.fk-subflow:not(.fk-substep)')) card.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        return true;
      });
      await whenDiagram(g=>!g.querySelector('.fk-subflow-body'));
      await ctx.unroute(api);
      console.log('PASS shared Subflow cache, concurrent reads, reset on diagram close, smooth long-distance navigation');
      console.log('PASS right-side nested Subflows, branch order, reduced motion, keyboard, access retry, recursion, breadcrumbs and collapse');
    }
    await page.evaluate(()=>{
      document.querySelector('.actionContainer').innerHTML=`<article data-step-id="vars" class="instance-type-flowlogic" data-logic-type="set_flow_variables">Set Flow Variables</article>
        <article data-step-id="lookup" data-spoke-name="ServiceNow Core">Look Up Group Member Records</article>
        <article data-step-id="d">If: group empty
        <span class="condition-summary">Look Up Records → Count is 0</span>
        <article data-step-id="log"><button id="flow_action_3_expand_form" aria-expanded="false" aria-controls="log-properties">Log error</button>
        <input aria-label="Action annotation text field. Type to add a comment. Press Enter to Save." value="Record why provisioning stopped."></article><article data-logic-type="end_flow" data-step-id="stop">End Flow</article>
        </article><article data-step-id="next">Else If: user missing<article data-step-id="notify">Notify</article></article>
        <article data-step-id="after">Continue provisioning</article>
        <section id="log-properties" hidden><input aria-label="Action" value="Log" readonly>
        <select aria-label="Level" disabled><option>Error</option></select>
        <textarea aria-label="Message">The provisioning group has no members.</textarea></section>`;
      document.querySelector('#flow_action_3_expand_form').onclick=event=>{
        event.currentTarget.setAttribute('aria-expanded','true');
        document.querySelector('#log-properties').hidden=false;
      };
    });
    await panel.locator('button.fk-end').waitFor({state:'attached'});
    assert(await whenDiagram(g=>{
      const split=g.querySelector('.fk-split'),[yes,no]=split.children;
      return yes.querySelector('button.fk-end') && yes.classList.contains('fk-stops') &&
        getComputedStyle(yes,'::after').display==='none' && !no.classList.contains('fk-stops') &&
        no.querySelector('.fk-elseif') && yes.getAttribute('aria-label')==='true' && no.getAttribute('aria-label')==='false' &&
        yes.firstChild.textContent===chrome.i18n.getMessage('diagramYes') && no.firstChild.textContent===chrome.i18n.getMessage('diagramNo') &&
        g.querySelector('.fk-action .fk-node-kind').textContent==='Action' && g.querySelector('.fk-if .fk-node-kind').textContent==='Flow Logic';
    }));
    await whenDiagram(g=>{
      const node=[...g.querySelectorAll('.fk-card-box')].find(n=>n.querySelector('.fk-node-title')?.textContent==='Log error');
      if(node) {node.querySelector('.fk-open').click();return true;}
    });
    await page.locator('#log-properties').waitFor();
    assert(await whenDiagram(g=>g.querySelector('.fk-properties')?.textContent.includes('The provisioning group has no members.')));
    assert(await whenDiagram(g=>g.querySelector('.fk-if .fk-icon-if') && g.querySelector('.fk-elseif .fk-icon-elseif') &&
      g.querySelector('.fk-end .fk-icon-end') && g.querySelectorAll('button.fk-node').length===g.querySelectorAll('button.fk-node>.fk-step-icon').length));
    assert(await inSidePanel(nativeGraph+".querySelector('.fk-wires').textContent === ''"));
    if(process.env.FK_DIAGRAM_PREVIEW) {
      await inSidePanel(async send=>{
        await send('Emulation.setDeviceMetricsOverride',{width:840,height:1000,deviceScaleFactor:1,mobile:false});
        await send('Runtime.evaluate',{awaitPromise:true,expression:`new Promise(resolve=>{
          const g=${nativeGraph},pane=g.querySelector('.fk-diagram-scroll');
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            pane.scrollTo({top:0,left:(pane.scrollWidth-pane.clientWidth)/2,behavior:'instant'});
            requestAnimationFrame(()=>resolve(true));
          }));
        })`});
        const {data}=await send('Page.captureScreenshot',{format:'png'});
        require('node:fs').writeFileSync(process.env.FK_DIAGRAM_PREVIEW,Buffer.from(data,'base64'));
      });
    }
    // A guard that exits this loop lets only the other branch reach the next step.
    await page.evaluate(()=>{
      document.querySelector('.actionContainer').innerHTML=`<article data-step-id="loop" data-logic-type="for_each" aria-label="For Each">
        <article data-step-id="guard" data-logic-type="if" aria-label="If Gate Passed is false">
          <article data-step-id="exit" data-logic-type="exit_loop">Exit Loop</article></article>
        <article data-step-id="next-node" class="instance-type-subflow">Single Node Execution</article></article>
        <article data-step-id="after-loop">After loop</article>`;
    });
    await panel.locator('.fk-exitloop').waitFor({state:'attached'});
    assert(await whenDiagram(g=>g.querySelector('.fk-true.fk-stops .fk-exitloop') &&
      !!g.querySelector('.fk-false.fk-continues')));
    await page.locator('[data-step-id=next-node]').click();
    assert(await whenDiagram(g=>g.querySelector('.fk-subflow[aria-current=step]') &&
      !!g.querySelector('.fk-false > .fk-route-label') && !g.querySelector('.fk-true > .fk-route-label')));
    await chooseView('path');
    assert(await whenDiagram((g,branch)=>[...g.querySelectorAll('.fk-view-list button')].some(row=>
      row.textContent.includes('Gate Passed') && row.querySelector('small')?.textContent.startsWith(branch)),ui('False','거짓')));
    await page.locator('[data-step-id=after-loop]').click();
    assert(await whenDiagram(g=>g.querySelector('.fk-view-list [aria-current=step]')?.textContent.includes('After loop') &&
      !g.querySelector('.fk-view-list').textContent.includes('Gate Passed')));
    await chooseView('map');
    // Studio's list view draws indentation in the gutter. These rows share
    // a DOM parent even across the nested If, its Else and the outer Else If.
    await page.evaluate(()=>{
      const list=document.querySelector('.actionContainer');
      list.replaceChildren();
      const name=document.createElement('input');
      name.id='header-title-input';name.type='hidden';name.value=document.title || 'QA draft';
      document.body.append(name);
      const rows=[
        [21,3,'IF','If approved'],[23,4,'IF','If development instance exists'],
        [25,4,'ELSEIF','Else If'],[28,4,'ELSE','Else'],[29,5,'SETFLOWVARIABLES','Set Flow Variables'],
        [30,5,'','Give User AES Access'],[31,5,'IF','If Provisioning was not successful'],
        [32,6,'','Send Notification'],[33,6,'','Send Notification'],[34,6,'','Update Request Record'],
        [35,6,'END','End Flow'],[36,5,'ELSE','Else'],[37,6,'','Send Notification'],
        [38,6,'END','End Flow'],[39,3,'ELSEIF','Else If rejected'],[40,4,'END','End Flow']
      ];
      for(const [number,depth,type,title] of rows) {
        const row=document.createElement('div');
        row.className='actionContainer';row.dataset.positionDepth='componentInstance_'+(number-1)+'_'+depth;
        row.innerHTML='<div><div class="componentInstance instance-type-'+(type?'flowlogic':'action')+'">'+
          '<div class="section-item" data-position-order="'+number+'"><div class="sect-main">'+
          (number===34?'':'<div class="sect-image-gutter" data-depth="'+depth+'" data-flow-logic-type="'+type+'"></div>')+
          '<a id="flow_action_'+(number-1)+'_expand_form" aria-label="Expand Action '+number+' - '+title+'">'+title+'</a></div></div></div></div>';
        list.append(row);
      }
    });
    const splitFor=number=>panel.locator('.fk-unit').filter({has:page.locator(':scope > .fk-card-box > button > .fk-step-number').filter({hasText:new RegExp('^'+number+'$')})}).locator(':scope > .fk-split');
    const inner=splitFor(31);
    await inner.waitFor({state:'attached'});
    assert.equal(await panel.locator('.fk-node:has(.fk-icon-variables) .fk-node-title').textContent(),'Set Flow Variables');
    const numbers=(split,lane)=>split.locator(':scope > .fk-'+lane+' .fk-step-number').allTextContents();
    assert.deepEqual(await numbers(inner,'true'),['32','33','34','35']);
    assert.deepEqual(await numbers(inner,'false'),['36','37','38']);
    assert.equal(await inner.locator(':scope > .fk-lane.fk-stops').count(),2);
    assert.deepEqual(await numbers(splitFor(21),'false'),['39','40']);
    assert.deepEqual(await numbers(splitFor(23),'false'),['25','28','29','30','31','32','33','34','35','36','37','38']);
    assert(await whenDiagram(g=>{
      const nodes=[...g.querySelectorAll('button.fk-node')];
      if(nodes.length!==17) return false;
      return nodes.every(n=>{
        const badge=n.querySelector('.fk-step-number')?.getBoundingClientRect(),icon=n.querySelector('.fk-step-icon').getBoundingClientRect();
        const title=n.querySelector('.fk-node-title').getBoundingClientRect();
        return icon.right<=title.left && (!badge || badge.right<icon.left && !nodes.some(other=>{
          const r=other.getBoundingClientRect();
          return r.right>badge.left && r.left<badge.right && r.bottom>badge.top && r.top<badge.bottom;
        }));
      });
    }));
    await page.locator('#flow_action_36_expand_form').click();
    await whenDiagram(g=>g.querySelector('.fk-node[aria-current=step] .fk-step-number')?.textContent==='37');
    await chooseView('path');
    assert(await whenDiagram(g=>g.querySelector('.fk-view-list [aria-current=step]')?.textContent.includes('#37') &&
      g.querySelectorAll('.fk-view-list button').length>1));
    await chooseView('outline');
    assert(await whenDiagram(g=>g.querySelector('.fk-view-list [aria-current=step]')?.textContent.includes('#37')));
    const searchResult=await whenDiagram(g=>{
      const input=g.querySelector('.fk-view-controls input');
      input.value='#37';input.dispatchEvent(new Event('input'));
      return [...g.querySelectorAll('.fk-view-list button')].map(row=>row.dataset.step);
    });
    assert.deepEqual(searchResult,[await whenDiagram(g=>g.querySelector('.fk-node[aria-current=step]').id)]);
    await chooseView('map');
    await whenDiagram(g=>g.querySelector('.fk-route-wire')?.getAttribute('d') && g.querySelector('.fk-false>.fk-route-label'));
    assert(await whenDiagram(g=>{
      const node=g.querySelector('[aria-current=step]'),pane=g.querySelector('.fk-diagram-scroll');
      if(!node?.closest('.fk-false') || node.querySelector('.fk-step-number')?.textContent!=='37') return false;
      const r=node.getBoundingClientRect(),p=pane.getBoundingClientRect();
      const aligned=(delta,offset,max)=>Math.abs(Math.min(max,Math.max(0,offset+delta))-offset)<3;
      return pane.scrollWidth>pane.clientWidth && pane.scrollLeft>0 &&
        Math.abs(r.left-p.left+(r.width-pane.clientWidth)/2)<2 &&
        aligned(r.top-p.top+(r.height-pane.clientHeight)/2,pane.scrollTop,pane.scrollHeight-pane.clientHeight);
    }));
    const zoomResult=await whenDiagram(g=>{
      const pane=g.querySelector('.fk-diagram-scroll'),card=g.querySelector('[aria-current=step]');
      const map=g.querySelector('.fk-overview'),windowRect=map.querySelector('.fk-mini-window');
      if(!windowRect || !map.querySelector('g rect')) return false;
      const before=card.getBoundingClientRect(),x=before.left+before.width/2,y=before.top+before.height/2;
      const wheel=modifier=>pane.dispatchEvent(new WheelEvent('wheel',{
        ...modifier,clientX:x,clientY:y,deltaY:-100,bubbles:true,cancelable:true
      }));
      const normal=wheel({}),modified=wheel({metaKey:true});
      const after=card.getBoundingClientRect();
      return [normal,!modified,after.width>before.width,
        Math.abs(after.left+after.width/2-x)<2,Math.abs(after.top+after.height/2-y)<2];
    });
    assert.deepEqual(zoomResult,[true,true,true,true,true]);
    assert(await whenDiagram(g=>{
      const pane=g.querySelector('.fk-diagram-scroll'),mini=g.querySelector('.fk-overview');
      const scale=new DOMMatrix(getComputedStyle(g.querySelector('.fk-graph')).transform).a;
      const rect=mini.querySelector('.fk-mini-window');
      return scale>1 && Math.abs((Number(rect.getAttribute('x'))-mini.querySelector('svg').viewBox.baseVal.x)*scale-pane.scrollLeft)<2 &&
        Math.abs(Number(rect.getAttribute('height'))*scale-pane.clientHeight)<2 &&
        mini.querySelectorAll('g rect').length===g.querySelectorAll('.fk-node').length &&
        mini.querySelector('path').getAttribute('d')===g.querySelector('.fk-wires path').getAttribute('d');
    }));
    for(const [selector,scale] of [['last-child',3],['first-child',.25]]) {
      await inSidePanel(`{const b=${nativeGraph}.querySelector('.fk-zoom button:${selector}');for(let i=0;i<13;i++) b.click();}`);
      await checkIconFrames(scale);
    }
    await inSidePanel(nativeGraph+".querySelector('.fk-zoom button:nth-child(2)').click()");
    await checkIconFrames(1);
    console.log('PASS centered Studio artwork, consistent icon frames at 25%, 100% and 300%');
    console.log('PASS Studio branches and terminals, pointer-anchored zoom, minimap bounds and shared rails');
    // Studio can unmount every descendant and recreate its rows after acknowledging a fold.
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    await whenDiagram(g=>g.hidden);
    await page.evaluate(()=>{
      const list=document.querySelector('.actionContainer');
      list.replaceChildren();
      const steps=[
        [1,0,'If outer',true],[2,1,'If inner',true],[3,2,'Send notification',false],
        [4,0,'Else',true],[5,4,'Send notification',false]
      ];
      function mount(parentId) {
        for(const [num,parent,title,group] of steps.filter(step=>step[1]===parentId)) {
          const row=document.createElement('article'),header=document.createElement('a');
          row.className='componentInstance instance-type-'+(group?'flowlogic':'action');
          row.dataset.stepId='branch-test-'+num;
          if(parent) row.dataset.parentStepId='branch-test-'+parent;
          header.id='flow_action_'+(num-1)+'_expand_form';header.href='#';header.textContent=title;
          header.setAttribute('aria-label','Expand Action '+num+' - '+title);
          const host=parent ? list.querySelector('[data-step-id="branch-test-'+parent+'"]') : list;
          host.append(row);row.append(header);
          if(group) {
            const toggle=document.createElement('a');
            toggle.href='#';toggle.id='instancegroup_false'+(num-1);row.prepend(toggle);
            toggle.onclick=e=>{
              e.preventDefault();
              const expand=toggle.id.includes('false');
              toggle.id='instancegroup_'+expand+(num-1);
              if(expand) setTimeout(()=>{if(row.isConnected && toggle.id.includes('true')) mount(num);},60);
              else row.querySelectorAll('article').forEach(child=>child.remove());
            };
          } else {
            const note=document.createElement('textarea');note.setAttribute('aria-label','Annotation text field');
            note.value='Branch note '+num;row.append(note);
            if(num===5) {
              const duplicate=document.createElement('button');
              duplicate.id='flow_action_4_duplicate_component_instance_icon_4';
              duplicate.textContent='Duplicate';row.append(duplicate);
              duplicate.onclick=()=>{
                row.dataset.copies=String(1+Number(row.dataset.copies || 0));
                const copy=document.createElement('article'),heading=header.cloneNode(true);
                copy.className=row.className;copy.dataset.stepId='qa-copy';copy.dataset.parentStepId=row.dataset.parentStepId;
                heading.id='flow_action_5_expand_form';heading.setAttribute('aria-label','Expand Action 6 - '+title);
                copy.append(heading);row.after(copy);
              };
            }
            header.onclick=e=>{
              e.preventDefault();
              const form=document.createElement('form');form.className='inputFields';
              form.innerHTML='<input aria-label="Message" value="Message '+num+'">';row.append(form);
              header.setAttribute('aria-expanded','true');
            };
          }
        }
      }
      mount(0);
    });
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    const hiddenCard=()=>whenDiagram(g=>{
      const card=[...g.querySelectorAll('.fk-false .fk-node')].find(n=>n.querySelector('.fk-step-number')?.textContent==='5');
      return card?.querySelector('.fk-node-annotation')?.textContent==='Branch note 5' &&
        g.querySelector('.fk-true .fk-true .fk-node-annotation')?.textContent==='Branch note 3';
    });
    assert(await hiddenCard());
    assert.deepEqual(await page.locator('a[id^=instancegroup_]').evaluateAll(links=>links.map(a=>a.id)),['instancegroup_false0','instancegroup_false3']);
    await nativeStep(3);
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='branch-test-3');
    assert.deepEqual(await page.locator('a[id^=instancegroup_]').evaluateAll(links=>links.map(a=>a.id)),['instancegroup_true0','instancegroup_true1','instancegroup_false3']);
    await page.locator('#instancegroup_true0').evaluate(a=>a.click());
    await page.waitForFunction(()=>!document.querySelector('[data-step-id="branch-test-3"]'));
    assert(await hiddenCard());
    await whenDiagram(g=>{
      const card=g.querySelector('.fk-false button.fk-action');
      if(!card) return;
      card.focus();card.click();
      card.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      return true;
    });
    await page.waitForFunction(()=>document.querySelector('[data-step-id="branch-test-5"] form'));
    assert.equal(await page.locator('#instancegroup_false0').count(),1);
    assert(await whenDiagram(g=>g.querySelector('.fk-properties')?.textContent.includes('Message 5')));
    const messages=await inSidePanel(`(()=>{
      const root=${nativeUi};root.getElementById('fk-chat').click();
      root.querySelector('.chat-prompts button:first-child').click();
      const input=root.querySelector('.chat-compose textarea');input.value='#5';
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      input.value='Send notification';
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      const replies=[...root.querySelectorAll('.chat-message.reply')].map(el=>el.textContent);
      root.getElementById('fk-chat').click();return replies;
    })()`);
    assert.match(messages[0],/Action/);assert.match(messages[1],/false/);assert.match(messages[1],/Branch note 5/);
    assert.match(messages[1],/#4 · Else/);
    assert.match(messages[2],/#3 · Send notification/);assert.match(messages[2],/#5 · Send notification/);
    assert.doesNotMatch(messages[2],/Branch note/);
    console.log('PASS initially unmounted branches, immediate card click and Enter during reveal, exact properties and local chat lookup');
    await checkMcp(inSidePanel,nativeUi);
    const chat=code=>inSidePanel("(()=>{const root="+nativeUi+",form=root.querySelector('.chat-review'),"+
      "draft=root.querySelector('textarea'),after=form.querySelector('input'),fill=form.querySelector('.chat-fill');"+code+"})()");
    const propose=text=>chat("draft.value="+JSON.stringify(text)+";draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));"+
      "return [!form.hidden,form.querySelector('strong').textContent,form.querySelector('.chat-before').textContent,after.value,fill.disabled];");
    const result=key=>whenDiagram((g,key)=>{
      const root=g.getRootNode();
      return root.querySelector('.chat-review').hidden &&
        root.querySelector('.chat-message:last-child > div')?.textContent===chrome.i18n.getMessage(key);
    },key);
    const note5=page.locator('[data-step-id="branch-test-5"] textarea');
    await chat("root.getElementById('fk-chat').click();root.querySelector('.chat-prompts button:last-child').click()");
    assert.equal(await chat("return draft.value.trim()"),ui('Annotation:','주석:'));
    const preview5=await propose('주석: P1 #3 <owner>');
    assert.match(preview5[1],/#5 · Send notification.*false/);
    assert.deepEqual(preview5.slice(2),['Branch note 5','P1 #3 <owner>',false]);
    assert(await chat("root.host.style.width='320px'; const fits=form.clientWidth>0 && form.scrollWidth<=form.clientWidth && form.contains(root.activeElement);"+
      "root.host.style.removeProperty('width');after.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));"+
      "return fits && root.activeElement===fill && !form.hidden"));
    assert.equal(await note5.inputValue(),'Branch note 5');
    assert(await chat("after.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return form.hidden && root.activeElement===draft && draft.value.endsWith('P1 #3 <owner>')"));
    assert.equal(await note5.inputValue(),'Branch note 5');
    assert.equal((await propose('Annotation: Branch note 5'))[4],true);
    await note5.evaluate(field=>{field.value='Manual edit';field.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});
    await result('chatExpired');
    assert.equal(await note5.inputValue(),'Manual edit');
    assert(await chat("return draft.value.endsWith('Branch note 5')"));
    await note5.evaluate(field=>{field.readOnly=true;});
    assert.equal((await propose('/note Read only'))[2],'Manual edit');
    await chat("fill.click()");
    await result('chatUnavailable');
    assert.equal(await note5.inputValue(),'Manual edit');
    await note5.evaluate(field=>{field.readOnly=false;});
    assert.equal((await propose('선택한 단계에 “야간 온콜 확인”이라고 주석 달아 줘'))[3],'야간 온콜 확인');
    await note5.evaluate(field=>{field.value='Unannounced edit';});
    await chat("fill.click()");
    await result('chatExpired');
    assert.equal(await note5.inputValue(),'Unannounced edit');
    await whenDiagram(g=>g.querySelector('[aria-current=step] .fk-node-annotation')?.textContent==='Unannounced edit');
    await note5.evaluate(field=>{
      field.dataset.events='0';
      field.oninput=()=>field.dataset.events=String(Number(field.dataset.events)+1);
    });
    assert.equal((await propose('Annotation: P2'))[0],true);
    await chat("after.value='P1 <owner>';after.dispatchEvent(new Event('input'));fill.click();fill.click()");
    await result('chatFilled');
    assert.deepEqual(await note5.evaluate(field=>[field.value,field.dataset.events,document.activeElement===field]),['P1 <owner>','1',true]);
    await whenDiagram(g=>g.querySelector('[aria-current=step] .fk-node-annotation')?.textContent==='P1 <owner>' &&
      g.querySelector('.fk-true .fk-true .fk-node-annotation')?.textContent==='Branch note 3');
    assert.equal((await propose('/note Stale selection'))[0],true);
    await chat("root.getElementById('fk-chat').click()");
    await nativeStep(3);
    await result('chatExpired');
    const third=page.locator('[data-step-id="branch-test-3"]');
    assert.equal(await third.locator('textarea').inputValue(),'Branch note 3');
    await third.evaluate(row=>{
      row.querySelector('textarea').remove();
      const button=document.createElement('button');
      button.id='flow_action_2_add_comments_icon_2';button.textContent='Annotation';
      button.onmousedown=()=>button.dataset.primary='yes';
      button.onclick=()=>{
        if(!row.hasAttribute('data-expanded')) {
          row.querySelector('[id$="_expand_form"]').setAttribute('aria-expanded','true');
          row.dataset.expanded='true';return;
        }
        if(button.dataset.primary) setTimeout(()=>{
          const field=document.createElement('input');field.setAttribute('aria-label','Action annotation text field');
          row.append(field);
        },70);
      };
      row.append(button);
    });
    await whenDiagram(g=>g.querySelector('[aria-current=step] .fk-step-number')?.textContent==='3' &&
      !g.querySelector('[aria-current=step] .fk-node-annotation'));
    await chat("root.getElementById('fk-chat').click()");
    assert.equal((await propose('주석: 첫 메모'))[0],true);
    assert.equal(await third.locator('input').count(),0);
    await chat("fill.click()");
    await result('chatFilled');
    assert.equal(await third.locator('input').inputValue(),'첫 메모');
    await chat("root.getElementById('fk-chat').click()");
    console.log('PASS local annotation preview, cancel, read-only, stale value and selection, same-name steps and single input');
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    await whenDiagram(g=>g.hidden);
    await page.evaluate(()=>{
      const list=document.querySelector('.actionContainer');
      list.innerHTML='<article data-step-id="delayed"><a href="#" id="instancegroup_false0">Toggle</a><a id="flow_action_0_expand_form">If delayed</a></article>';
      const toggle=list.querySelector('a'),button=document.querySelector('[data-flowkeys-panel]').shadowRoot.getElementById('diagram');
      toggle.onclick=e=>{
        e.preventDefault();
        if(toggle.id==='instancegroup_true0') {
          toggle.id='instancegroup_false0';toggle.dataset.restored='true';return;
        }
        if(!toggle.dataset.restored) {
          setTimeout(()=>{toggle.id='instancegroup_true0';},90);
          queueMicrotask(()=>button.click());
        }
      };
    });
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    await page.waitForFunction(()=>document.querySelector('#instancegroup_false0')?.dataset.restored==='true');
    await whenDiagram(g=>g.hidden);
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    assert(await whenDiagram(g=>g.querySelector('.fk-diagram-notice')?.textContent && g.querySelector('.fk-if')?.textContent.includes('If delayed')));
    console.log('PASS closing during discovery restores a delayed fold; an unresponsive toggle reports a partial diagram');
    // Identical labels must still select the exact step, in both directions.
    await page.evaluate(()=>{
      const list=document.querySelector('.actionContainer');
      list.style.cssText='overflow:auto;height:360px';list.replaceChildren();
      for(let i=1;i<=32;i++) {
        const card=document.createElement('article');
        card.dataset.stepId=String(i);card.className=i===20?'componentInstance instance-type-flowlogic':'instance-type-action';
        card.style.cssText='height:105px';card.textContent=i===20?'If: approval':'Update record';list.append(card);
      }
    });
    await panel.locator('.fk-step-number').filter({hasText:/^32$/}).waitFor({state:'attached'});
    await panel.locator('.fk-node-title').filter({hasText:/^If: approval$/}).waitFor({state:'attached'});
    const initialStep=await panel.locator('.fk-node').first().elementHandle();
    function nativeStep(number) {
      return whenDiagram((g,number)=>{
        const badge=[...g.querySelectorAll('.fk-step-number')].find(el=>el.textContent===String(number));
        if(badge) {badge.closest('button').click();return true;}
      },number);
    }
    await nativeStep(20);
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='20' && document.activeElement.hasAttribute('data-flowkeys-card'));
    assert(await initialStep.evaluate(el=>el.isConnected));
    await page.waitForFunction(()=>{
      const node=document.activeElement.getBoundingClientRect(),pane=document.querySelector('.actionContainer').getBoundingClientRect();
      return Math.abs((node.top+node.bottom-pane.top-pane.bottom)/2)<2;
    });
    await page.locator('[data-step-id="15"]').click();
    function centeredInDiagram(number) {
      return whenDiagram((g,number)=>{
        const n=g.querySelector('[aria-current=step]'),pane=g.querySelector('.fk-diagram-scroll');
        if(n?.querySelector('.fk-step-number')?.textContent!==String(number)) return false;
        return Math.abs(n.getBoundingClientRect().top+n.offsetHeight/2-pane.getBoundingClientRect().top-pane.clientHeight/2)<3;
      },number);
    }
    assert(await centeredInDiagram(15));
    await inSidePanel(nativeGraph+".querySelector('.fk-diagram-scroll').scrollTop=0");
    await page.locator('[data-step-id="15"]').click();
    assert(await centeredInDiagram(15));
    await nativeStep(21);
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='21');
    await inSidePanel(nativeUi+".querySelector('#layout').click()");
    await page.locator('[data-native-panel]').waitFor({state:'detached'});await focusSession.detach();
    console.log('PASS responsive native diagram, theme, bidirectional selection and centering, repeated clicks, hidden branches and offscreen steps');
    await page.goto(fixture);
    await page.evaluate(()=>{
      document.body.innerHTML='<main id="app-floweditor"><section class="trigger-section"><button id="flow_trigger_add_toggle">+</button><a href="#" id="flow_trigger_text_toggle">Add a trigger</a></section><button id="flow_action_btnToggleAction">Add an Action, Flow Logic, or Subflow</button></main>';
      const section=document.querySelector('.trigger-section');
      section.style.cssText='padding:16px 24px;background:white';
      section.querySelector('a').style.marginLeft='12px';
      const nativeStyle=document.createElement('style');
      nativeStyle.textContent='#flow_trigger_text_toggle:focus{outline:none!important}';
      document.head.append(nativeStyle);
      section.querySelector('a').onclick=e=>{
        e.preventDefault();
        setTimeout(()=>{
          section.innerHTML='<div class="componentInstance"><div id="picker2col_wrapper_select_trigger"><input id="action-picker-search-input"><button class="button-left" data-name="Created" data-index="1" aria-label="Category Record: Created">Created</button><button class="button-left" data-name="Created or Updated" data-index="2">Created or Updated</button></div></div>';
          const first=section.querySelector('button');
          setTimeout(()=>first.focus(),120);
          first.onclick=()=>{section.firstChild.innerHTML='<a id="flow_trigger_expand_form">Record Created</a><form class="inputFields"><input aria-label="Trigger table"></form>';};
        },30);
      };
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await page.getByText(ui(/Insertion point · Add Trigger \(1\/2\)/,/삽입 위치 · Add Trigger \(1\/2\)/)).first().waitFor();
    const marker=page.locator('[data-flowkeys-insertion-target]');
    const triggerRow=page.locator('.trigger-section');
    assert.equal(await marker.getAttribute('id',{timeout:2000}),'flow_trigger_text_toggle');
    assert.equal(await marker.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    assert.equal(await triggerRow.evaluate(el=>getComputedStyle(el).outlineStyle),'dashed');
    const triggerPixels=await triggerRow.screenshot();
    const painted=await page.evaluate(async png=>{
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const data=ctx.getImageData(4,4,img.width-8,img.height-8).data;
      let count=0;for(let i=0;i<data.length;i+=4) if(data[i]===0 && data[i+1]===119 && data[i+2]===73) count++;
      return count;
    },triggerPixels.toString('base64'));
    assert(painted>60,'Expected a visible Floky focus ring around Add a trigger inside the active row');
    await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.id),'flow_action_btnToggleAction');
    assert.equal(await marker.getAttribute('id'),'flow_action_btnToggleAction');
    assert.equal(await triggerRow.getAttribute('data-flowkeys-insertion-row'),null);
    await page.keyboard.press('ArrowUp');assert.equal(await page.evaluate(()=>document.activeElement.id),'flow_trigger_text_toggle');
    assert.equal(await marker.getAttribute('id'),'flow_trigger_text_toggle');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='action-picker-search-input');
    assert.equal(await marker.count(),0);
    assert.equal(await triggerRow.getAttribute('data-flowkeys-insertion-row'),null);
    await page.waitForTimeout(175);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'action-picker-search-input');
    await page.evaluate(()=>document.addEventListener('keyup',e=>{
      if(e.key==='Enter' && document.querySelector('form.inputFields')) document.body.dataset.triggerSubmit='unexpected';
    }));
    await page.keyboard.type('Created');await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Created');
    await page.keyboard.press('Enter');await page.getByText('Record Created',{exact:true}).waitFor();
    await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='Trigger table');
    assert.equal(await page.locator('body').getAttribute('data-trigger-submit'),null);
    await command('n');
    assert.equal(await page.getByText(ui(/Insertion point · Add Trigger/,/삽입 위치 · Add Trigger/)).count(),0);
    console.log('PASS empty Flow → Add Trigger → search focus after Studio autofocus → keyboard Record Created → trigger input');
    await page.goto(fixture);
    await (await ctx.newCDPSession(page)).send('Emulation.setUserAgentOverride',{userAgent:await page.evaluate(()=>navigator.userAgent),platform:mac?'MacIntel':'Win32'});
    await page.evaluate(()=>{
      document.body.innerHTML='<section id="app-floweditor"><div class="trigger-section"><div class="componentInstance form active"><a href="#" id="flow_trigger_expand_form">Record Created</a><form class="inputFields"><button type="button" id="picker2col_opener_select_trigger">Created</button><div id="s2id_flow_trigger_table_label" class="select2-container"><input aria-label="Table" role="combobox" class="select2-focusser"><a role="button" aria-hidden="true" class="select2-choice"><span class="select2-chosen">Select a Table</span><span class="select2-arrow">▼</span></a></div></form></div></div><div class="actionContainer"><div class="componentInstance" id="if-1"><a href="#" id="flow_action_1_expand_form">If</a><form class="inputFields" hidden><div class="condition-row"><input placeholder="Condition Label"><button type="button" class="dot_walk_btn">…</button><select><option>is</option></select></div></form></div></div></section>';
      document.querySelector('#flow_action_1_expand_form').onclick=e=>{e.preventDefault();document.querySelector('#if-1 form').hidden=false;};
      function open(className, opener) {
        const box=document.createElement('div');box.className=className;
        box.innerHTML='<input type="text" role="combobox"><ul role="listbox"><li role="option">Sample</li></ul>';
        document.body.append(box);box.querySelector('input').focus();
        const chosen=opener.closest('.select2-container')?.querySelector('.select2-chosen');
        if(chosen) {
          const commit=()=>{chosen.textContent='Sample';box.remove();opener.focus();};
          box.querySelector('[role=option]').onclick=commit;
          box.addEventListener('keydown',e=>{if(e.key==='Enter') commit();});
        }
        box.addEventListener('keydown',e=>{if(e.key==='Escape'){box.remove();opener.focus();}});
      }
      document.addEventListener('mousedown',e=>{
        if (e.target.closest('.select2-choice')) open('select2-drop',e.target.closest('.select2-container').querySelector('.select2-focusser') || e.target);
      });
      document.querySelector('.dot_walk_btn').onclick=e=>open('dot-walk-picker',e.target);
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await page.waitForSelector('.trigger-section .componentInstance[data-flowkeys-card]');
    await page.getByRole('button',{name:ui('Help','도움말')}).click();
    assert.equal(await panel.locator('#guide').getAttribute('aria-expanded'),'true');
    assert((await panel.locator('#help kbd').allTextContents()).includes(mac?'⌘+Enter':'Ctrl+Enter'));
    await page.getByRole('button',{name:ui('Link step','카드 연결'),exact:true}).click();
    await page.locator('#app-floweditor').evaluate(e=>{const label=document.createElement('span');label.textContent='Canvas margin';e.append(label);});
    await page.getByText('Canvas margin').click();
    await page.getByText(ui(/Could not link/,/연결할 수 없습니다/)).waitFor();
    await page.getByRole('button',{name:ui('Link field','필드 연결'),exact:true}).click();
    await page.locator('.select2-arrow').click();
    assert.equal(await page.locator('.select2-drop').count(),0);
    await page.getByText(ui(/Linked · Select a Table/,/연결됨 · Select a Table/)).waitFor();
    assert.equal(await page.locator('#app-floweditor[data-flowkeys-card]').count(),0);
    await page.locator('.select2-container').evaluate(el=>{
      const replacement=el.cloneNode(true);replacement.removeAttribute('data-flowkeys-focus');el.replaceWith(replacement);
    });
    await command('f');
    const evidence=()=>page.evaluate(()=>({active:document.activeElement.outerHTML.slice(0,170),message:document.querySelector('[data-flowkeys-panel]').shadowRoot.querySelector('output').textContent, platform:navigator.platform}));
    console.log('Select2',await evidence());
    await page.waitForFunction(()=>document.activeElement.closest('.select2-drop'),null,{timeout:3500});
    await page.keyboard.type('incident');
    assert.equal(await page.locator('.select2-drop input').inputValue(),'incident');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('.select2-focusser'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('.trigger-section [data-flowkeys-card]'),null,{timeout:3500}).catch(async e=>{console.log(await evidence());throw e;});
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await page.locator('.condition-row').waitFor();
    await command('f');
    await page.waitForFunction(()=>document.activeElement.closest('.dot-walk-picker'));
    await page.keyboard.type('record');await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('.dot_walk_btn'));
    assert.equal(await marked.getAttribute('id'),'if-1');
    console.log('PASS PDI-shaped trigger and If boundaries, capture before Select2 mousedown, portalled search, Escape restore, row pill selection');
    await page.evaluate(()=>{
      const card=document.querySelector('#if-1');
      const fields=document.createElement('div');fields.id='field_values_template_fields';
      for(const [field,id,value] of [['Short description','short_description','Laptop request'],['Order','order','20'],['Assignment group','assignment_group','Change Management']]) {
        const row=document.createElement('div');row.className='colrow';
        row.innerHTML='<div class="select2-container"><a class="select2-choice"><span class="select2-chosen"></span></a></div><div id="field_values_colfield"><input><button type="button" class="dot_walk_btn">…</button></div>';
        row.querySelector('span').textContent=field;
        const input=row.querySelector('input');input.id=id;input.value=value;fields.append(row);
      }
      const blank=document.createElement('div');blank.className='colrow';
      blank.innerHTML='<div class="select2-container"><input class="select2-focusser" tabindex="-1"><a class="select2-choice select2-default"><span class="select2-chosen">Select a field</span></a></div>';
      fields.append(blank);card.append(fields);
      const group=document.createElement('div');group.className='componentInstance instance-type-new';
      group.innerHTML='<button id="flow_action_btnToggleAction" aria-label="Add action, flow logic, or subflow to end of flow">+</button><button>Add an Action, Flow Logic, or Subflow</button>';
      card.after(group);
      group.firstChild.onclick=()=>setTimeout(()=>{
        const kinds=document.createElement('div');kinds.className='newactionflowsection-div';
        for(const [id,text] of [['newAction','Action'],['newFlowLogic','Flow Logic'],['newSubflow','Subflow']]) {
          const b=document.createElement('button');b.id='flow_action_'+id;b.textContent=text;kinds.append(b);
          b.onclick=()=>{
            const surface=document.createElement('div');surface.className='action-picker-component';
            if(id==='newFlowLogic') {
              setTimeout(()=>{
                surface.className='instance-lists flowlogic-picker-choices action-picker-only';
                const search=document.createElement('input');search.id='action-picker-search-input';search.placeholder='Search Flow Logics';
                const list=document.createElement('ul');list.className='flowlogic-picker-list';list.setAttribute('role','listbox');
                list.style.cssText='max-height:46px;overflow:auto';
                for(const label of ['If','Unavailable','Else If','Else','For Each']) {
                  const li=document.createElement('li');li.setAttribute('role','option');li.tabIndex=-1;
                  const hit=document.createElement('button');hit.textContent=label;hit.disabled=label==='Unavailable';
                  hit.onclick=()=>{document.body.dataset.logic=label;surface.remove();};
                  li.append(hit);list.append(li);
                }
                search.oninput=()=>{for(const li of list.children) li.hidden=!li.textContent.toLowerCase().includes(search.value.toLowerCase());};
                surface.onkeydown=e=>{if(e.key==='Escape')surface.remove();};
                surface.append(search,list);group.append(surface);
              },30);
              return;
            }
            surface.innerHTML='<input id="action-picker-search-input"><button class="spoke">ServiceNow Core</button><button class="rm-btn-action">Create or Update Record</button><button class="rm-btn-info">Help</button><button class="rm-btn-action" aria-label="Update Record">Update Record</button>';
            const search=surface.querySelector('input');
            if(id==='newSubflow') {
              surface.id='picker2col_choices_select_subflow';surface.className='picker-choices';
              search.id='picker2col_search_select_subflow';
            }
            search.onkeydown=e=>{if(e.key==='ArrowDown' && !search.value){e.preventDefault();surface.querySelector('.spoke').focus();}};
            search.oninput=()=>surface.dataset.query=search.value;
            surface.onkeydown=e=>{if(e.key==='Escape')surface.remove();};
            for(const hit of surface.querySelectorAll('.rm-btn-action')) hit.onclick=()=>{
              const step=document.createElement('article');step.dataset.stepId='added';step.textContent=hit.textContent;
              surface.remove();
              setTimeout(()=>group.before(step),130);
              setTimeout(()=>{
                const form=document.createElement('form');form.className='inputFields';
                form.innerHTML='<div style="height:460px"></div><input disabled><div class="form-group"><label class="control-label" for="new-input">Record</label><br><input id="new-input"></div><div style="height:480px"></div><div class="form-group"><label for="last-input">Last input</label><br><input id="last-input"></div>';
                step.append(form);
              },340);
            };
            kinds.append(surface);
          };
        }
        group.append(kinds);document.querySelector('.trigger-section input').focus();
      },25);
    });
    page.setDefaultTimeout(6000);
    const lookup=page.getByRole('combobox',{name:ui('Find fields','필드 검색')});
    await command('f');await lookup.fill('nothing found');assert.equal(await page.locator('#fk-results [role=option]').count(),1);
    const dockedPanel=page.locator('[data-flowkeys-panel][data-native-panel]');
    const toSidebar=panel.getByRole('button',{name:ui('Switch to right sidebar','오른쪽 사이드바로 전환')});
    const floatingLabel=ui('Switch to floating window','플로팅 창으로 전환');
    async function checkMcp(evaluate,root,empty=false) {
      // No changes to Chrome's registered native hosts. Optionally run the
      // packaged launcher and SDK while forwarding the port frames here.
      async function nativeBridge() {
        const {bridge,macLauncher}=await import('./mcp/test/transport.mjs');
        return process.platform==='darwin'?bridge(...macLauncher()):bridge();
      }
      const host=process.env.FK_MCP_QA ? await nativeBridge() : null;
      const run=code=>evaluate('(()=>{const panel='+root+',box=panel.querySelector(".mcp-box");'+code+'})()');
      const send=frame=>run('return new Promise(resolve=>{qaPort.postMessage=resolve;qaPort.read('+JSON.stringify(frame)+')})');
      async function read(args={},name='get_flow') {
        if(host) return host.read(args,send,name);
        const type={get_flow:'read',propose_edit:'propose',propose_flow:'plan',get_edit_result:'result',
          search_actions:'actions',get_capabilities:'capabilities',validate_plan:'validate',propose_changes:'changes',get_action_schema:'schema'}[name];
        const reply=await send({type,request:crypto.randomUUID(),code:'12345678',scope:'selection',...args});
        if(reply.error) {
          assert.deepEqual(Object.keys(reply).sort(),['error','request']);
          return {isError:true,content:[{text:reply.error+' 12345678'}]};
        }
        return {structuredContent:reply.flow || reply.edit || reply.data};
      }
      try {
        assert.deepEqual(await run(`
          panel.querySelector('#fk-chat').click();
          window.qaPort={request:chrome.permissions.request,connect:chrome.runtime.connectNative,
            onMessage:{addListener(f){qaPort.read=f}},onDisconnect:{addListener(){}},
            disconnect(){qaPort.closed=true}};
          chrome.permissions.request=async spec=>{qaPort.permissions=spec.permissions;return true};
          chrome.runtime.connectNative=name=>{qaPort.name=name;return qaPort};
          panel.querySelector('.mcp-start').click();
          return [box.hidden,!!qaPort.permissions,chrome.runtime.getManifest().optional_permissions];`),[false,false,['nativeMessaging']]);
        await run("box.querySelector('.chat-fill').click()");
        assert.deepEqual(await run('return [qaPort.name,qaPort.permissions]'),['com.floky.bridge',['nativeMessaging']]);
        const first=await read();
        assert(first.isError);
        const code=first.content[0].text.match(/\d{8}/)[0];
        const pair=token=>run("box.querySelector('input').value="+JSON.stringify(token)+";box.querySelector('.chat-fill').click();return box.querySelector('input').hidden");
        assert.equal(await pair('00000000'),false);
        assert((await read({scope:'outline'})).isError);
        assert.equal(await pair(code),true);
        const {structuredContent:view}=await read();
        if(empty) {
          assert.equal(view.step,null);
          assert.equal(view.name,'Source');
          if(process.env.FK_ENGINE_QA) {
            await run("box.querySelector('.catalog-allow').click()");
            const context=async()=>{
              const {session,revision}=(await read({scope:'outline'})).structuredContent;
              return {session,revision};
            };
            async function approve(goal,cancel=false) {
              const batch={...await context(),goal};
              const dry=await read(batch,'validate_plan');
              assert.equal(dry.structuredContent?.executable,true,JSON.stringify([goal,dry]));
              const propose=()=>read({...batch,request_id:id},'propose_changes'),id=crypto.randomUUID();
              const review=await propose();
              assert.equal(review.structuredContent?.state,'pending_review',JSON.stringify(review));
              const shown=await run("return panel.querySelector('.chat-review .chat-before').textContent");
              if(goal.kind==='notify_existing') assert.match(shown,/Caller.*Active.*Number.*Assigned to.*Notify user/s);
              if(goal.kind==='notification_subject') {
                assert.match(shown,/INC001 · 요약 없음/);
                assert.match(shown,/return .*fd_data\._1__look_up_record\.record\.number/);
              }
              const count=await page.evaluate(()=>events.length);
              await run(cancel?"panel.querySelector('.chat-review .chat-actions button').click()":
                "const b=panel.querySelector('.chat-review .chat-fill');b.click();b.click()");
              const deadline=Date.now()+50000;
              while(!await run("return panel.querySelector('.chat-review').hidden")) {
                assert(Date.now()<deadline,'Engine review timed out');
                await page.waitForTimeout(250);
              }
              const result=(await propose()).structuredContent;
              assert.equal(result?.state,cancel?'canceled':'completed',JSON.stringify([result,await page.evaluate(()=>events),await page.locator('body').innerText()]));
              if(cancel) assert.equal(await page.evaluate(()=>events.length),count);
              console.log('PASS engine',goal.kind,result.state);
            }
            await approve({kind:'incident_created'});
            const now=await context();
            const search=async query=>(await read({...now,scope:'instance',query},'search_actions')).structuredContent.actions[0].ref;
            const lookup=await search('Look Up Record'),notify=await search('Notify user');
            const supported=await read({...now,engine:2,action_ref:notify},'get_capabilities');
            assert.deepEqual(supported.structuredContent.support.fields[0].forms,['pill']);
            const goal={kind:'notify_existing',customer:'caller',status:'active',recipient:'existing_assignee',count:'latest',lookup,notify};
            await approve(goal,true);
            await approve(goal);
            const events=await page.evaluate(()=>window.events);
            assert.equal(events[1].conditions,'caller_id={{trigger.current.caller_id}}^active=true^number!={{trigger.current.number}}');
            assert.equal(events[3].recipient,'{{row0.Record.assigned_to}}');
            await approve({kind:'urgent_last',priority:1},true);
            await approve({kind:'undo'});
            await approve({kind:'redo'});
            assert.deepEqual(await page.evaluate(()=>window.events.slice(-3)),events.slice(1));
            const subject={kind:'notification_subject',policy:'auto',fallback:'요약 없음'};
            const source=(await read({scope:'outline'})).structuredContent;
            const policy=await read({...await context(),engine:2,step_ref:source.steps.at(-1).ref,field:'subject'},'get_capabilities');
            assert.equal(policy.structuredContent?.scripts.write,true,JSON.stringify(policy));
            assert.equal(policy.structuredContent.scripts.executed,false);
            assert((await read({...await context(),goal:{...subject,policy:'native_only'}},'validate_plan')).isError);
            const pending={...await context(),goal:subject,request_id:'withdraw_scripts'};
            const show=()=>read(pending,'propose_changes');
            assert.equal((await show()).structuredContent.state,'pending_review');
            const prior=await page.evaluate(()=>window.events.length);
            await run("box.querySelector('.native-only').click()");
            assert.equal((await show()).structuredContent.state,'expired');
            assert((await read({...await context(),goal:subject},'validate_plan')).isError);
            assert.equal(await page.evaluate(()=>window.events.length),prior);
            await run("box.querySelector('.native-only').click()");
            console.log('PASS script opt-out expires review and blocks new calculations before any write');
            await approve(subject,true);
            await approve(subject);
            await approve({kind:'undo'});
            await approve({kind:'redo'});
            await approve({kind:'urgent_last',priority:1});
            assert.equal(await page.evaluate(()=>window.events.at(-1)),'nested move');
            const updated=(await read({scope:'outline'})).structuredContent;
            assert.equal(updated.steps.at(-1).parent,updated.steps.at(-2).ref);
            assert.equal(updated.steps[1].parent,null);
            const insertBefore=await read({...await context(),operations:[{type:'insert_branch',logic:'if',ref:'earlier',
              position:'first',condition:{field:'priority',operator:'equals',value:'1'}}]},'validate_plan');
            assert(insertBefore.isError && /change position|script_renumber/.test(insertBefore.content[0].text),JSON.stringify(insertBefore));
            console.log('PASS preserved saved script source and blocked renumbering');
            return;
          }
          const args={session:view.session,revision:view.revision,operation:'build_incident',priority:1,
            request_id:'new_if',message:'P1 생성 확인'};
          const preview=(await read(args,'propose_flow')).structuredContent;
          assert.equal(preview.state,'pending_review');
          assert.deepEqual(await page.evaluate(()=>window.events),[]);
          await run("const b=panel.querySelector('.chat-review .chat-fill');b.click();b.click()");
          await page.waitForFunction(()=>window.events.length===3,null,{timeout:30000});
          await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
          const result=(await read({session:view.session,proposal_id:preview.proposal_id},'get_edit_result')).structuredContent;
          assert.equal(result.state,'created');
          assert.equal((await read(args,'propose_flow')).structuredContent.state,'created');
          assert.deepEqual(await page.evaluate(()=>window.events),['Incident [incident]',['If','=','1'],['child',args.message]]);
          const after=(await read({scope:'outline'})).structuredContent;
          assert.equal(after.steps.length,3);
          assert.equal(after.steps[2].parent,after.steps[1].ref);
          assert(!JSON.stringify([after,result]).includes(args.message));
          const base={session:after.session,revision:after.revision};
          const batch={...base,operations:[
            {type:'insert_branch',ref:'high',logic:'else_if',after:after.steps[1].ref,
              condition:{field:'priority',operator:'equals',value:'2'}},
            {type:'move',target:after.steps[2].ref,parent:'high'},
            {type:'insert',kind:'end_flow',ref:'end',parent:'high',position:'last'}
          ]};
          const capability=await read(base,'get_capabilities');
          assert(capability.structuredContent.execute.includes('move'));
          const schema=await read({...base,step_ref:after.steps[2].ref},'get_action_schema');
          assert.equal(schema.structuredContent?.fields[0]?.name,'message',JSON.stringify(schema));
          assert(!JSON.stringify(schema).includes(args.message));
          const fieldDry=await read({...base,operations:[{type:'set_value',target:after.steps[2].ref,
            field:'message',value:'Dry run only'}]},'validate_plan');
          assert.equal(fieldDry.structuredContent?.executable,false,JSON.stringify(fieldDry));
          assert.deepEqual(fieldDry.structuredContent.changed,[after.steps[2].ref]);
          const dry=await read(batch,'validate_plan');
          assert.equal(dry.structuredContent?.executable,true,JSON.stringify(dry));
          const proposeBatch=()=>read({...batch,request_id:'batch1'},'propose_changes');
          const review=(await proposeBatch()).structuredContent;
          assert.equal(review.state,'pending_review');
          assert.deepEqual((await proposeBatch()).structuredContent,review);
          assert.equal(await page.evaluate(()=>events.length),3);
          const shown=await run("return panel.querySelector('.chat-review .chat-before').textContent");
          assert(shown.includes('Else If') && shown.includes('End Flow') && shown.includes('priority = 2'));
          assert(!shown.includes('fk-step-'));
          assert(await run("return panel.querySelectorAll('.chat-before .chat-tree').length===2 && !!panel.querySelector('.chat-tree .changed')"));
          await run("panel.querySelector('.chat-review .chat-fill').click()");
          await page.waitForFunction(()=>events.includes('End Flow'),null,{timeout:22000}).catch(async()=>{
            assert.fail(JSON.stringify([await page.evaluate(()=>events),await proposeBatch(),await run("return panel.querySelector('.plan-status').textContent")]));
          });
          await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
          const final=(await proposeBatch()).structuredContent;
          assert.equal(final.state,'completed',JSON.stringify([final,await page.evaluate(()=>events)]));
          assert.equal(final.execution.completed,3);
          assert.equal(final.execution.requiresInspection,false);
          assert.deepEqual(final.execution.records.map(r=>r.ref),['high',after.steps[2].ref,'end']);
          assert.deepEqual(await page.evaluate(()=>events.slice(3)),[['If','=','2'],'move','End Flow']);
          console.log('PASS validated batch, approval, duplicate guard, Else If, move and End Flow with saved definition checks');
          const snapshot=(await read({scope:'outline'})).structuredContent;
          const now={session:snapshot.session,revision:snapshot.revision};
          const search=()=>read({...now,scope:'instance',query:'Format'},'search_actions');
          assert((await search()).isError);
          await run("box.querySelector('.catalog-allow').click()");
          const intentSearch=await read({...now,scope:'intent',query:'텍스트 형식을 변환해 줘'},'search_actions');
          assert.equal(intentSearch.structuredContent?.discovery.candidates[0].name,'QA Format Text',JSON.stringify(intentSearch));
          const catalogResult=await search();
          const item=catalogResult.structuredContent?.actions[0];
          assert.equal(item?.name,'QA Format Text',JSON.stringify(catalogResult));
          assert(!JSON.stringify(item).includes('e'.repeat(32)));
          const meta=(await read({...now,action_ref:item.ref},'get_action_schema')).structuredContent;
          assert.equal(meta.outputs[0].name,'summary');
          assert.equal(meta.fields.length,4);
          const addition={...now,operations:[{type:'insert',kind:'action',ref:'format',action_ref:item.ref,name:item.name,
            inputs:[{field:'subject',value:'New literal'},{field:'enabled',value:true},{field:'count',value:3},{field:'table',value:'incident'}]}]};
          const validation=await read(addition,'validate_plan');
          assert.equal(validation.structuredContent?.executable,true,JSON.stringify(validation));
          const insert=()=>read({...addition,request_id:'catalog1'},'propose_changes');
          const reviewAction=(await insert()).structuredContent;
          assert.equal(reviewAction.state,'pending_review');
          assert.equal(await page.evaluate(()=>events.length),6);
          const previewText=await run("return panel.querySelector('.chat-review .chat-before').textContent");
          assert(previewText.includes('QA Spoke') && previewText.includes('New literal') && previewText.includes('incident'));
          await run("panel.querySelector('.chat-review .chat-fill').click()");
          await page.waitForFunction(()=>events.length===7,null,{timeout:18000}).catch(async()=>{
            assert.fail(JSON.stringify([await page.evaluate(()=>events),await insert(),await run("return panel.querySelector('.plan-status').textContent")]));
          });
          await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
          const saved=(await insert()).structuredContent;
          assert.equal(saved.state,'completed',JSON.stringify(saved));
          assert.deepEqual(await page.evaluate(()=>events.slice(6)),[['incident','New literal','true','3']]);
          console.log('PASS instance search, explicit scope, custom action insert, four typed inputs, approval and V2 readback');
          await run("box.querySelector('.mcp-stop').click()");
          console.log('PASS MCP approved empty draft → trigger → Priority If → nested Log once, redacted readback');
          await checkSidebarAgent(run);
          return;
        }
        assert.equal(view.step.number,'5');assert.match(view.step.branch,/false/);
        assert.equal(view.ancestors.at(-1).number,'4');
        assert(!view.steps);
        const {structuredContent:full}=await read({scope:'outline'});
        assert.deepEqual(full.step,view.step);
        assert.deepEqual(full.steps.filter(s=>s.title==='Send notification').map(s=>s.number),['3','5']);
        assert.doesNotMatch(JSON.stringify([view,full]),/annotation|notes|Branch note|Message 5|service-now|branch-test/);
        const note=page.locator('[data-step-id="branch-test-5"] textarea');
        const args={session:view.session,revision:view.revision,step_ref:view.step.ref,operation:'set_annotation',
          request_id:'qa_01',value:'에이전트 제안 <test>'};
        const propose=(change={})=>read({...args,...change},'propose_edit');
        const check=async proposal_id=>(await read({session:view.session,proposal_id},'get_edit_result')).structuredContent;
        const plan={session:view.session,revision:view.revision,operation:'create_incident',priority:1,
          flow_name:'Agent test',application:'OVH HOODI',message:'P1 incident created',request_id:'draft_review'};
        const preview=(await read(plan,'propose_flow')).structuredContent;
        assert.equal(preview.state,'pending_review');
        assert.equal(preview.step_ref,null);
        const summary=await run("return panel.querySelector('.chat-review').textContent");
        for(const field of [plan.flow_name,plan.application,plan.message,'Priority is 1']) assert(summary.includes(field));
        assert.deepEqual((await read(plan,'propose_flow')).structuredContent,preview);
        assert((await read({...plan,priority:2},'propose_flow')).isError);
        await run("panel.querySelector('.chat-review .chat-actions button').click()");
        assert.equal((await check(preview.proposal_id)).state,'canceled');
        assert.equal((await read(plan,'propose_flow')).structuredContent.state,'canceled');
        const log={session:view.session,revision:view.revision,request_id:'not_empty',message:'sample'};
        assert((await read({...log,operation:'build_incident',priority:1},'propose_flow')).isError);
        assert((await read({...log,operation:'append_if_log',priority:1},'propose_flow')).isError);
        const blocked=(await read({...log,operation:'append_log'},'propose_flow')).structuredContent;
        await run("const b=panel.querySelector('.chat-review .chat-fill');b.click();b.click()");
        await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
        assert.equal((await check(blocked.proposal_id)).state,'unavailable');
        assert.equal((await read({scope:'outline'})).structuredContent.steps.length,full.steps.length);
        await run("panel.querySelector('.plan-status').click()");
        console.log('PASS MCP draft review, target checks, conflict, cancellation and idempotency');
        assert((await propose({step_ref:view.ancestors.at(-1).ref})).isError);
        assert((await propose({revision:view.revision+1})).isError);
        const firstEdit=(await propose()).structuredContent;
        assert.equal(firstEdit.state,'pending_review');
        assert.deepEqual((await propose()).structuredContent,firstEdit);
        assert((await propose({value:'conflict'})).isError);
        assert((await propose({request_id:'busy'})).isError);
        assert.equal(await note.inputValue(),'Branch note 5');
        assert.equal(await run("return panel.querySelector('.chat-review input').value"),args.value);
        await run("panel.querySelector('.chat-review .chat-actions button').click()");
        assert.equal((await check(firstEdit.proposal_id)).state,'canceled');
        assert.equal((await propose()).structuredContent.state,'canceled');
        const second=(await propose({request_id:'qa_02'})).structuredContent;
        await run("const review=panel.querySelector('.chat-review');review.querySelector('input').value='사용자 수정';"+
          "review.querySelector('.chat-fill').click();review.querySelector('.chat-fill').click()");
        await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden &&
          g.querySelector('[aria-current=step] .fk-node-annotation')?.textContent==='사용자 수정');
        assert.equal(await note.inputValue(),'사용자 수정');
        const completed=await check(second.proposal_id);
        assert.equal(completed.state,'filled');assert(completed.user_modified);
        assert.doesNotMatch(JSON.stringify(completed),/사용자 수정|Branch note/);
        assert((await propose({request_id:'stale'})).isError);
        const current=(await read()).structuredContent;
        assert(current.revision>view.revision);
        const next=(await propose({revision:current.revision,request_id:'qa_03'})).structuredContent;
        await note.evaluate(field=>{field.value='Branch note 5';field.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});
        await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
        assert.equal((await check(next.proposal_id)).state,'expired');
        const source=(await read()).structuredContent;
        const copyArgs={session:view.session,revision:source.revision,step_ref:source.step.ref,
          operation:'duplicate_action',request_id:'duplicate_once'};
        const copy=(await read(copyArgs,'propose_edit')).structuredContent;
        assert.equal(copy.state,'pending_review');
        assert.equal(await page.locator('[data-step-id="qa-copy"]').count(),0);
        assert(await run("const f=panel.querySelector('.chat-review');return f.querySelector('label').hidden && "+
          "f.querySelector('.chat-fill').textContent===chrome.i18n.getMessage('mcpCopy')"));
        await run("const b=panel.querySelector('.chat-review .chat-fill');b.click();b.click()");
        await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
        assert.equal((await check(copy.proposal_id)).state,'created');
        assert.equal((await read(copyArgs,'propose_edit')).structuredContent.state,'created');
        assert.equal(await page.locator('[data-step-id="branch-test-5"]').getAttribute('data-copies'),'1');
        assert.equal(await page.locator('[data-step-id="qa-copy"]').count(),1);
        const withCopy=(await read({scope:'outline'})).structuredContent;
        assert.equal(withCopy.steps.length,full.steps.length+1);
        assert.equal(withCopy.steps.at(-1).branch,source.step.branch);
        assert((await propose({request_id:'old_selection_after_copy'})).isError);
        await nativeStep(5);
        await whenDiagram(g=>g.querySelector('[aria-current=step] .fk-step-number')?.textContent==='5');
        await page.locator('[data-step-id="qa-copy"]').evaluate(el=>el.remove());
        await whenDiagram((g,count)=>g.querySelectorAll('button.fk-node:not(.fk-substep)').length===count,full.steps.length);
        console.log('PASS user-approved MCP action creation beside selected source, exactly once');
        const refresh=(await read()).structuredContent;
        assert.equal(refresh.step.number,'5');
        const outstanding=await propose({revision:refresh.revision,step_ref:refresh.step.ref,request_id:'qa_04'});
        assert.equal(outstanding.structuredContent?.state,'pending_review',outstanding.content?.[0]?.text);
        assert(await run("box.querySelector('.mcp-stop').click();return qaPort.closed && box.hidden && panel.querySelector('.chat-review').hidden"));
        assert.equal(await note.inputValue(),'Branch note 5');
        console.log('PASS MCP proposal, duplicate, cancel, user correction, stale revision, changed field, disconnect and result privacy');
        console.log('PASS MCP consent, pairing, selected branch, redacted outline and disconnect'+(host?' with Windows bridge and SDK':''));
      } finally {
        await run(`if(window.qaPort) {
          chrome.permissions.request=qaPort.request;chrome.runtime.connectNative=qaPort.connect;delete window.qaPort;
          panel.querySelector('#fk-chat').click();
        }`);
        await host?.close();
      }
    }
    async function checkChatMarkdown(run,prompt,inject) {
      const {request}=await prompt('**literal prompt**');
      const delta=text=>inject({type:'agentDelta',request,item:'md',text});
      await delta('## 확인\n\n**우선');
      await delta('순위**와 `Priority`를 확인하세요.\n\n');
      assert(await run(`return new Promise(resolve=>{
        const poll=()=>panel.querySelector('.chat-message:last-child h2')?.textContent==='확인' &&
          panel.querySelector('.chat-message:last-child strong')?.textContent==='우선순위'
          ?resolve(true):requestAnimationFrame(poll);
        poll();
      })`));
      const source='  const a = "<b>&"; // '+ 'long'.repeat(100)+'\n';
      await delta('3. Review\n   - *nested*\n\n> note\n\n| Field | Value |\n| :--- | ---: |\n');
      await delta('| Priority | ~~Low~~ |\n\n```javascript\n'+source+'``');
      await delta('`\n\n[Docs](https://example.org/guide) ![alt](https://example.org/hidden.png)\n'+
        '<b>literal</b> <img src=x onerror=alert(1)>\n[bad](javascript:alert(1)) [file](file:///test) [bad](data:text/html,hello)');
      await inject({type:'agentEnd',request,state:'done'});
      assert.deepEqual(await run(`const log=panel.querySelector('.chat-log'),body=log.lastElementChild.lastElementChild;
        const question=log.lastElementChild.previousElementSibling.lastElementChild;
        const a=body.querySelector('a'),pre=body.querySelector('pre');
        return [question.textContent,question.childElementCount,body.querySelector('p code')?.textContent,
          body.querySelector('ol')?.start,body.querySelector('ol ul em')?.textContent,body.querySelector('blockquote')?.textContent,
          body.querySelector('table th')?.textContent,body.querySelector('td s')?.textContent,
          body.querySelector('figcaption span')?.textContent,pre?.textContent,
          a?.href,a?.target,a?.rel,body.querySelectorAll('a').length,
          body.querySelectorAll('img,script,b,iframe,svg,[onerror]').length,body.textContent.includes('<b>literal</b>'),
          body.textContent.includes('alt'),log.scrollWidth<=log.clientWidth,pre.scrollWidth>pre.clientWidth]`),
        ['**literal prompt**',0,'Priority',3,'nested','note','Field','Low','javascript',source,
          'https://example.org/guide','_blank','noopener noreferrer',1,0,true,true,true,true]);
      assert.equal(await run(`let copied;
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:t=>{copied=t;}}});
        try {panel.querySelector('.chat-message:last-child figure button').click();return copied;}
        finally {delete navigator.clipboard;}`),source);
      console.log('PASS streamed Markdown, table, nested list, code copy, literal prompts, safe links and inert HTML');
    }
    async function checkSidebarAgent(run) {
      // Only the synthetic draft is ever sent to the opt-in live Codex test.
      assert.equal(new URL(page.url()).hostname,'dev-test.service-now.com');
      await page.evaluate(require('./studio-builder.test.cjs').mount,{batch:true,incident:true});
      await whenDiagram(g=>g.querySelectorAll('.fk-graph button.fk-node').length===1 && g.textContent.includes('Incident Created'));
      const native=process.env.FK_CODEX_QA ? (await import('./mcp/test/native-codex.mjs')).nativeCodex() : null;
      const inject=msg=>run('qaPort.read('+JSON.stringify(msg)+')');
      const prompt=text=>run("const input=panel.querySelector('textarea');input.value="+JSON.stringify(text)+
        ";input.dispatchEvent(new Event('input'));panel.querySelector('.chat-send').click();return qaPort.frame");
      try {
        assert(await run(`panel.querySelector('.agent-preferences').click();
          const b=panel.querySelector('.agent-signin');
          if(!b.getClientRects().length || b.textContent!==chrome.i18n.getMessage('agentSignIn')) return false;
          panel.querySelector('.agent-setup').click();
          const correct=box.querySelector('code').textContent===chrome.runtime.id && !box.hidden;
          box.querySelector('.mcp-stop').click();return correct;`));
        if(!native) {
          await run(`qaPort.postMessage=f=>qaPort.frame=f;
            panel.querySelector('.agent-signin').click();
            box.querySelector('.chat-fill').click()`);
          await inject({type:'agentReady',models:[],canSignIn:true,chatgpt:true});
          assert(await run("return qaPort.frame.type==='agentLogin' && box.querySelector('.agent-settings').hidden"));
          await run('qaPort.open=chrome.windows.create;chrome.windows.create=async opts=>{qaPort.popup=opts};');
          try {
            await inject({type:'agentLoginUrl',url:'https://auth.openai.com/authorize?state=test'});
            assert(await run("return qaPort.popup.type==='popup' && qaPort.popup.url==='https://auth.openai.com/authorize?state=test'"));
            await inject({type:'agentReady',models:[],canSignIn:true,chatgpt:true});
            assert(await run("return box.querySelector('small').textContent===chrome.i18n.getMessage('agentChatGPT')"));
          } finally {
            await run("chrome.windows.create=qaPort.open;box.querySelector('.mcp-stop').click();qaPort.frame=null");
          }
          console.log('PASS visible ChatGPT sign-in, setup ID, explicit reauthentication and separate browser window');
        }
        assert.deepEqual(await run("qaPort.name=null;qaPort.closed=false;qaPort.postMessage=f=>qaPort.frame=f;"+
          "const input=panel.querySelector('textarea');input.value='Private local draft';input.dispatchEvent(new Event('input'));"+
          "panel.querySelector('.agent-start').click();return [box.hidden,qaPort.name]"),[false,null]);
        await run("box.querySelector('.chat-fill').click()");
        assert.equal(await run('return qaPort.name'),'com.floky.codex');
        if(!native) {
          await inject({type:'agentLoginRequired'});
          assert(await run("return box.querySelector('.chat-fill').textContent===chrome.i18n.getMessage('agentSignIn')"));
          assert(await run("box.querySelector('.chat-fill').click();return qaPort.frame.type==='agentLogin'"));
          await run("qaPort.open=chrome.windows.create;chrome.windows.create=async ()=>{}");
          try {await inject({type:'agentLoginUrl',url:'https://chatgpt.com/authorize?state=test'});}
          finally {await run("chrome.windows.create=qaPort.open");}
          await run("qaPort.frame=null");
        }
        const boot=native?await native.next():{type:'agentReady',chatgpt:true,discovery:true,model:'demo',effort:'medium',models:[
          {model:'demo',label:'Demo',efforts:['medium'],defaultEffort:'medium'},
          {model:'other',label:'Long display name for another model',efforts:['high','low'],defaultEffort:'high'}]};
        assert.equal(boot.type,'agentReady');await inject(boot);
        assert(boot.models.length>0);
        assert.deepEqual(await run(`const prefs=panel.querySelector('.agent-preferences');
          const idle=box.hidden && !!prefs.getClientRects().length;
          prefs.click();const expanded=!!box.querySelector('.agent-settings').getClientRects().length;
          prefs.click();return [idle,expanded,box.hidden,qaPort.closed]`),[true,true,true,false]);
        const chosen=await run("const m=box.querySelector('.agent-model'),e=box.querySelector('.agent-effort');"+
          (native?"":"m.value='other';m.dispatchEvent(new Event('change'));if(e.value!=='high')return null;e.value='low';")+
          "return [m.value,e.value,m.options.length]");
        assert.deepEqual(chosen,native?[boot.model,boot.effort,boot.models.length]:['other','low',2]);
        assert.deepEqual(await run("return [box.querySelector('input').hidden,panel.querySelector('textarea').value,qaPort.frame || null]"),[true,'',null]);
        if(!native) {
          assert(await run("return !panel.querySelector('.catalog-open') && box.querySelector('.catalog-allow').checked"));
          const ask=await prompt('텍스트 형식을 변환하는 단계를 추가해 줘.');
          const request=crypto.randomUUID();
          await inject({type:'read',request,scope:'outline'});
          const response=await run("return new Promise(resolve=>{const poll=()=>qaPort.frame?.request==="+JSON.stringify(request)+
            "?resolve(qaPort.frame):requestAnimationFrame(poll);poll()})");
          const candidate=response.flow.discovery?.candidates[0];
          assert.equal(candidate?.name,'QA Format Text',JSON.stringify(response));
          assert.equal(candidate.fields.length,4);assert.equal(candidate.outputs[0].name,'summary');
          assert(!JSON.stringify(response).includes('Private local draft'));
          await inject({type:'agentDelta',request:ask.request,item:'candidate',text:'QA Format Text'});
          await inject({type:'agentEnd',request:ask.request,state:'done'});
          console.log('PASS natural Korean request automatically discovers an unseen matching action and schema on the first read');
        }
        const responseFor=request=>run("return new Promise(resolve=>{const poll=()=>qaPort.frame?.request==="+JSON.stringify(request)+
          "?resolve(qaPort.frame):requestAnimationFrame(poll);poll()})");
        async function readOutline() {
          const request=crypto.randomUUID();
          await inject({type:'read',request,scope:'outline'});
          return (await responseFor(request)).flow;
        }
        const answer=async(ask,text)=>{
          await inject({type:'agentDelta',request:ask.request,item:'reply',text});
          await inject({type:'agentEnd',request:ask.request,state:'done'});
        };
        if(!native) {
          const ask=await prompt('기존 장애 티켓을 찾아줘');
          const flow=await readOutline();
          assert.equal(flow.discovery.decision,'record_count');
          assert(await run("return !panel.querySelector('.chat-choice').hidden && panel.querySelector('.chat-choice button').disabled"));
          await answer(ask,'How many?');
          const choice=await run("const b=panel.querySelector('.chat-choice button:last-child');b.click();return qaPort.frame");
          assert.equal(choice.type,'agentAsk');assert.match(choice.text,/모두|all/);
          assert(await run("return panel.querySelector('.chat-choice').hidden && panel.querySelector('.chat-review').hidden"));
          await answer(choice,'All matches');
          assert.deepEqual(await page.evaluate(()=>window.events),[]);
          console.log('PASS conversational business choices require no action name and cannot approve a write');
        }
        let lastFlow;
        for(const state of ['canceled','created']) {
          const ask=await prompt('현재 Flow를 새로 조회하고 맨 끝에 Test log 라는 문구로 Global Log 하나를 추가하도록 append_log를 제안해 줘. 결과를 한국어로 한 문장으로 알려줘.');
          assert.equal(ask.type,'agentAsk');assert(!ask.text.includes('Private local draft'));
          assert.deepEqual([ask.model,ask.effort],chosen.slice(0,2));
          assert(await run("return box.querySelector('.ai-provider').hidden && box.querySelector('.agent-model').disabled && box.querySelector('.agent-effort').disabled"));
          if(native) native.send(ask);
          let flow,reviewed=false,done=false;
          const answers=[];
          const queue=[{type:'read',request:crypto.randomUUID(),scope:'outline'}];
          for(let count=0;count<1500 && !done;count++) {
            const frame=native?await native.next():queue.shift();
            if(frame.type==='agentDelta') {
              if(answers.at(-1)?.item!==frame.item) answers.push({item:frame.item,text:''});
              answers.at(-1).text+=frame.text;await inject(frame);continue;
            }
            if(frame.type==='agentEnd') {
              assert.equal(frame.state,'done');await inject(frame);done=true;break;
            }
            assert(['read','plan','result'].includes(frame.type),frame.type);
            if(frame.type==='plan') {
              assert.equal(frame.operation,'append_log');assert.equal(frame.message,'Test log');
              assert(!reviewed);reviewed=true;
              await inject(frame);
              await whenDiagram(g=>!g.getRootNode().querySelector('.chat-review').hidden);
              assert.deepEqual(await page.evaluate(()=>window.events),[]);
              assert.notEqual(await run('return qaPort.frame.request'),frame.request);
              const selector=state==='created'?'.chat-fill':'.chat-actions button';
              await run("panel.querySelector('.chat-review "+selector+"').click()");
            } else await inject(frame);
            const result=await run("return new Promise(resolve=>{const poll=()=>qaPort.frame?.request==="+JSON.stringify(frame.request)+
              "?resolve(qaPort.frame):requestAnimationFrame(poll);poll()})");
            assert(!result.error,result.error);
            if(frame.type==='read') {
              flow=result.flow;lastFlow=flow;assert.equal(flow.name,'Source');
              assert(!JSON.stringify(flow).includes('Private local draft'));
              if(!native) queue.push({type:'plan',request:crypto.randomUUID(),session:flow.session,revision:flow.revision,
                request_id:'test_'+state,operation:'append_log',message:'Test log'});
            }
            if(frame.type==='plan') {
              assert.equal(result.edit.state,state);
              if(!native) queue.push({type:'agentDelta',request:ask.request,item:'test',text:'<b>literal</b> '},
                {type:'agentDelta',request:ask.request,item:'test',text:state},{type:'agentEnd',request:ask.request,state:'done'});
            }
            if(native) native.send(result);
          }
          assert(done && reviewed && answers.some(a=>a.text.length));
          assert(await run("return !box.querySelector('.agent-model').disabled"));
          assert(await run(`const expected=${JSON.stringify(answers.map(a=>a.text))};
            const bodies=[...panel.querySelectorAll('.chat-message.agent > .chat-markdown')].slice(-expected.length);
            return expected.every((text,i)=>{
              const body=document.createElement('div');flokyRenderMarkdown(body,text);
              return body.isEqualNode(bodies[i]);
            })`));
          assert.deepEqual(await page.evaluate(()=>window.events),state==='created'?[['root','Test log']]:[]);
          console.log('PASS sidebar → Codex → MCP → review → '+state+' → sidebar'+(native?' with live App Server and native host':' with synthetic transport'));
        }
        if(!native) {
          const follow=await prompt('방금 추가한 단계가 있어?');
          const current=await readOutline();
          assert.equal(current.session,lastFlow.session);
          assert(current.revision>lastFlow.revision && current.steps.some(s=>s.title.includes('Log')));
          assert.equal(current.discovery,undefined);
          await answer(follow,'One log');
          // Force the same editor's Studio port to be rebound while the Codex port stays open.
          const count=await run("return panel.querySelectorAll('.chat-message.agent').length");
          assert(await run(`return (async()=>{
            const key='floky.editor.'+new URLSearchParams(location.search).get('tab');
            const saved=await chrome.storage.session.get(key);
            await chrome.storage.session.remove(key);
            await new Promise(resolve=>setTimeout(resolve,100));
            const retained=!qaPort.closed && panel.querySelector('textarea').disabled;
            await chrome.storage.session.set(saved);
            return retained;
          })()`));
          await whenDiagram(g=>!!g.querySelector('.fk-graph') && !g.getRootNode().querySelector('textarea').disabled);
          assert.equal(await run("return panel.querySelectorAll('.chat-message.agent').length"),count);
          const askAgain=await prompt('방금 만든 단계 뒤에 두 번째 기록을 남겨줘');
          assert.equal(askAgain.type,'agentAsk');
          const fresh=await readOutline();
          assert.equal(fresh.session,lastFlow.session);
          assert(fresh.revision>current.revision && fresh.steps.some(s=>s.title.includes('Log')),JSON.stringify(fresh));
          const second=crypto.randomUUID();
          await inject({type:'plan',request:second,session:fresh.session,revision:fresh.revision,
            request_id:'second',operation:'append_log',message:'Second log'});
          await whenDiagram(g=>!g.getRootNode().querySelector('.chat-review').hidden);
          assert.deepEqual(await page.evaluate(()=>window.events),[['root','Test log']]);
          await run("panel.querySelector('.chat-review .chat-fill').click()");
          assert.equal((await responseFor(second)).edit.state,'created');
          await answer(askAgain,'Second step ready');
          assert.deepEqual(await page.evaluate(()=>window.events),[['root','Test log'],['root','Second log']]);
          assert(await run("return !qaPort.closed && panel.activeElement===panel.querySelector('textarea')"));
          console.log('PASS first approval → same editor reconnect → fresh outline → second approval in one conversation');
          const third=await prompt('이제 텍스트 형식을 변환하는 단계도 추가해 줘.');
          const outline=await readOutline();
          const {toolReply}=await import('./mcp/tools.mjs');
          const candidate=toolReply('read','outline',{flow:outline}).structuredContent.discovery.candidates[0];
          assert.equal(candidate.name,'QA Format Text');
          assert.equal(outline.session,fresh.session);
          assert.equal(outline.steps.filter(s=>s.title.includes('Log')).length,2);
          const change={session:outline.session,revision:outline.revision,comparison:{mode:'priority',priority:1},operations:[
            {type:'insert',kind:'action',name:candidate.name,action_ref:candidate.ref,ref:'format',
             inputs:[{field:'subject',value:'Third'},{field:'enabled',value:true},{field:'count',value:3},{field:'table',value:'incident'}]}]};
          const validation=crypto.randomUUID();
          await inject({type:'validate',request:validation,...change});
          const result=await responseFor(validation);
          assert(result.data?.executable,JSON.stringify(result));
          assert.equal(result.data.routes.length,2);
          const request=crypto.randomUUID();
          await inject({type:'changes',request,request_id:'third',...change});
          await whenDiagram(g=>!g.getRootNode().querySelector('.chat-review').hidden);
          assert.equal(await page.evaluate(()=>events.length),2);
          assert(await run(`const apply=panel.querySelector('.chat-review .chat-fill');
            const buttons=panel.querySelectorAll('.chat-route');
            if(!apply.disabled || buttons.length!==2) return false;
            buttons[1].click();
            const preview=panel.querySelector('.chat-tree:last-child');
            if(apply.disabled || !preview.textContent.includes('priority = 1')) return false;
            buttons[0].click();
            return buttons[0].getAttribute('aria-pressed')==='true' &&
              !panel.querySelector('.chat-tree:last-child').textContent.includes('priority = 1') &&
              panel.querySelector('.chat-tree:last-child .changed').textContent.includes('Third')`));
          assert.equal(await page.evaluate(()=>events.length),2);
          await run("panel.querySelector('.chat-review .chat-fill').click()");
          // Wait for the four-field action to save before timing the panel transition.
          await page.waitForFunction(()=>events.length===3,null,{timeout:18000});
          await whenDiagram(g=>g.getRootNode().querySelector('.chat-review').hidden);
          assert.deepEqual(await page.evaluate(()=>events.slice(2)),[['incident','Third','true','3']]);
          const saved=toolReply('changes',null,await responseFor(request)).structuredContent;
          assert.equal(saved.state,'completed',JSON.stringify(saved));
          assert.equal(saved.selected_option,1);
          await answer(third,'Saved');
          const check=await prompt('전체 흐름을 요약해줘');
          const updated=await readOutline();
          assert.equal(updated.session,outline.session);
          assert(updated.steps.some(s=>s.title.includes(candidate.name)));
          assert(!updated.discovery);
          await answer(check,'Three actions');
          console.log('PASS same conversation finds a new action, validates, previews, verifies saved inputs and answers a follow-up');
          await checkChatMarkdown(run,prompt,inject);
          const ask=await prompt('Stop test');const stop=await run("panel.querySelector('.agent-halt').click();return qaPort.frame");
          assert.deepEqual(stop,{type:'agentStop',request:ask.request});
          await inject({type:'read',request:crypto.randomUUID(),scope:'outline'});
          await inject({type:'agentEnd',request:ask.request,state:'stopped'});
          const resumed=await prompt('현재 상태를 알려줘');
          assert.equal(resumed.type,'agentAsk');
          assert.equal((await readOutline()).session,fresh.session);
          await answer(resumed,'OK');
          assert.equal(await run("return panel.querySelectorAll('.chat-message.agent b').length"),0);
        }
        assert.deepEqual(await run("box.querySelector('.mcp-stop').click();return [qaPort.closed,panel.querySelector('textarea').value,"+
          "panel.querySelectorAll('.chat-message.agent').length,JSON.stringify(sessionStorage).includes('append_log')]"),
          [true,'Private local draft',0,false]);
        console.log('PASS isolated local draft, streaming, session cleanup and agent response privacy');
      } finally {await native?.close();}
    }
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
    const nativeRoot="document.querySelector('main').shadowRoot";
    assert.deepEqual(await panel.locator('header button').evaluateAll(buttons=>buttons.map(button=>[button.id,
      button.title.startsWith(button.getAttribute('aria-label')) && !!button.title && !button.textContent.trim() && !!button.querySelector('svg')])),
      [['appearance',true],['layout',true],['diagram',true],['guide',true],['off',true]]);
    const selectedResult=await lookup.getAttribute('aria-activedescendant');
    await lookup.evaluate(el=>el.setSelectionRange(2,5,'backward'));
    const fullWidth=await page.evaluate(()=>innerWidth);
    const sidebarIcon=await toSidebar.locator('path').last().getAttribute('d');
    for(const docked of [true,false]) {
      if(docked) await toSidebar.click();
      else await inSidePanel(nativeRoot+".querySelector('[role=combobox]').setSelectionRange(4,7);"+nativeRoot+".querySelector('#layout').click()");
      await dockedPanel.waitFor({state:docked ? 'attached' : 'detached'});
      if(docked) {
        await page.waitForFunction(width=>innerWidth<width,fullWidth);
        assert.equal(await inSidePanel(nativeRoot+".querySelector('#layout').title"),floatingLabel);
        assert.notEqual(await inSidePanel(nativeRoot+".querySelector('#layout path:last-child').getAttribute('d')"),sidebarIcon);
        assert.equal(await inSidePanel(nativeRoot+".querySelector('[role=combobox]').value"),'nothing found');
        const fullHeightSearch=()=>whenDiagram(g=>{
          const root=g.getRootNode();
          return root.querySelector('#help').hidden && root.querySelector('#fk-results').clientHeight>242 &&
            root.querySelector('.fk-finder-label').control===root.querySelector('[role=combobox]');
        });
        assert.equal(await inSidePanel(nativeRoot+".activeElement?.getAttribute('role')"),'combobox');
        assert.deepEqual(await inSidePanel("Array.of('selectionStart','selectionEnd','selectionDirection').map(k=>"+nativeRoot+".activeElement[k])"),[2,5,'backward']);
        const helpWasOpen=(await panel.locator('#guide').getAttribute('aria-expanded'))==='true';
        if(!helpWasOpen) await fullHeightSearch();
        await inSidePanel(nativeRoot+".querySelector('#guide').click()");
        await panel.locator('#guide[aria-expanded="'+!helpWasOpen+'"]').waitFor({state:'attached'});
        if(helpWasOpen) await fullHeightSearch();
        await inSidePanel(nativeRoot+".querySelector('#guide').click()");
        await inSidePanel("(()=>{const field="+nativeRoot+".querySelector('[role=combobox]');field.value='order';field.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await page.waitForFunction(()=>document.querySelector('[data-flowkeys-panel]').shadowRoot.querySelector('[role=combobox]').value==='order');
        await lookup.fill('nothing found');
        await inSidePanel("new Promise(resolve=>{const ready=()=>{if("+nativeRoot+".querySelector('[role=combobox]').value==='nothing found')resolve(true);else requestAnimationFrame(ready)};ready()})");
      }
      if(!docked) assert.deepEqual(await lookup.evaluate(el=>[el.selectionStart,el.selectionEnd]),[4,7]);
      assert.equal(await lookup.inputValue(),'nothing found');
      assert.equal(await lookup.getAttribute('aria-activedescendant'),selectedResult);
      assert(await lookup.evaluate(el=>el.matches(':focus')));
    }
    await page.waitForFunction(width=>innerWidth===width,fullWidth);
    console.log('PASS sidebar round trip preserves field search and focus');
    await lookup.press('Enter');await page.waitForFunction(()=>document.activeElement.closest('.select2-drop') && document.activeElement.value==='nothing found');
    await page.keyboard.press('Escape');
    await command('f');await lookup.fill('Change Management');await lookup.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='assignment_group');
    await command('f');await lookup.fill('order');await lookup.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='order' && document.activeElement.value==='20');
    await page.evaluate(()=>{
      const canvas=document.querySelector('#app-floweditor'), row=canvas.querySelector('.instance-type-new');
      canvas.classList.add('fd-ap-scrollable');
      canvas.style.cssText='height:210px;overflow-y:auto;overflow-anchor:none';
      const style=document.createElement('style');
      style.textContent='.action-picker-component > button{display:block;height:27px}';
      document.head.append(style);
      for(let i=0;i<18;i++) {
        const step=document.createElement('article');
        step.dataset.stepId='existing-'+i;step.textContent=(i+1)+'. Existing Action';
        step.style.height='52px';row.before(step);
      }
      row.firstChild.addEventListener('click',()=>{
        const rect=row.firstChild.getBoundingClientRect(), view=canvas.getBoundingClientRect();
        row.dataset.visibleAtOpen=String(rect.top>=view.top && rect.bottom<=view.bottom);
      });
    });
    await command('n');
    await page.waitForFunction(()=>document.activeElement.id==='flow_action_newAction');
    assert.equal(await page.locator('.instance-type-new').getAttribute('data-visible-at-open'),'true');
    assert.match(await page.locator('[data-flowkeys-row-caption]').innerText(),ui(/Insertion point/,/삽입 위치/));
    await page.keyboard.press('ArrowRight');assert.equal(await page.evaluate(()=>document.activeElement.id),'flow_action_newFlowLogic');
    await page.keyboard.press('Enter');
    await page.getByPlaceholder('Search Flow Logics').waitFor();
    await page.waitForFunction(()=>document.activeElement.placeholder==='Search Flow Logics');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Else If');
    await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'For Each');
    await page.keyboard.press('ArrowUp');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Else');
    assert.match(await panel.locator('output').innerText(),/Else · ↑↓/);
    if(process.env.FK_PREVIEW) await panel.locator('section').screenshot({path:process.env.FK_PREVIEW});
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.id==='flow_action_newFlowLogic');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='picker2col_search_select_subflow');
    await page.keyboard.press('ArrowDown');await page.keyboard.type('Sub');
    assert.equal(await page.locator('#picker2col_search_select_subflow').inputValue(),'Sub');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#picker2col_search_select_subflow'));
    await page.waitForFunction(()=>document.activeElement.id==='flow_action_newSubflow');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='action-picker-search-input');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(()=>document.activeElement.className==='spoke');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.id==='flow_action_newAction');
    await command('n');await page.waitForFunction(()=>document.activeElement.id==='flow_action_newAction');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='action-picker-search-input');
    const searchBox=page.locator('#action-picker-search-input');
    assert(await searchBox.evaluate(el=>{
      const canvas=el.closest('.fd-ap-scrollable'), bounds=canvas.getBoundingClientRect();
      const last=el.parentElement.querySelector('.rm-btn-action:last-child');
      return canvas.scrollTop>800 && el.getBoundingClientRect().top>=bounds.top && last.getBoundingClientRect().bottom<=bounds.bottom+1;
    }));
    await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.className),'spoke');
    await page.keyboard.type('Rec');assert.equal(await searchBox.inputValue(),'Rec');
    await page.keyboard.press('ArrowDown');await page.keyboard.type('ord');
    assert.equal(await page.locator('.action-picker-component').getAttribute('data-query'),'Record');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Backspace');assert.equal(await searchBox.inputValue(),'Recor');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('/');
    assert.deepEqual(await searchBox.evaluate(n=>[n.selectionStart,n.selectionEnd]),[0,5]);
    await page.keyboard.type('Record');await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Create or Update Record');
    assert.equal(await page.locator('[data-step-id=added]').count(),0);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Update Record');
    const ime=await ctx.newCDPSession(page);
    await ime.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Process',code:'KeyG',windowsVirtualKeyCode:229});
    assert(await searchBox.evaluate(n=>n===document.activeElement));
    await ime.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
    await ime.send('Input.insertText',{text:'한'});
    assert.equal(await searchBox.inputValue(),'Record한');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('/');
    await page.locator('#app-floweditor').evaluate(el=>el.style.cssText='height:210px;overflow-y:auto');
    await page.keyboard.type('Update Record');await page.keyboard.press('Enter');
    await page.getByText('Update Record',{exact:true}).waitFor();
    assert((await page.locator('[data-step-id=added]').textContent()).startsWith('Update Record'));
    await lookup.waitFor();assert(await lookup.evaluate(el=>el.matches(':focus')));
    await page.waitForFunction(visibleRow,'new-input');
    await page.locator('#new-input').evaluate(el=>{
      const spacer=document.createElement('div');spacer.style.height='240px';
      el.closest('.form-group').before(spacer);
    });
    await page.waitForFunction(visibleRow,'new-input');
    const canvas=page.locator('#app-floweditor');
    await canvas.hover({position:{x:30,y:40}});await page.mouse.wheel(0,-360);
    await page.waitForFunction(()=>document.getElementById('new-input').getBoundingClientRect().top>document.querySelector('#app-floweditor').getBoundingClientRect().bottom);
    const manual=await canvas.evaluate(el=>el.scrollTop);
    await canvas.evaluate(el=>el.append(document.createElement('span')));
    await page.waitForTimeout(180);
    assert.equal(await canvas.evaluate(el=>el.scrollTop),manual);
    console.log('PASS 18 preceding Actions, offscreen insertion, visible search and results, delayed form layout, manual scroll override');
    await page.evaluate(()=>{
      const opener=document.createElement('button');opener.id='picker2col_opener_select_action';
      const card=document.querySelector('[data-step-id=added]');card.prepend(opener);opener.focus();
    });
    await page.waitForFunction(label=>document.querySelector('[data-flowkeys-panel]').shadowRoot.activeElement?.getAttribute('aria-label')===label,ui('Find fields','필드 검색'));
    await lookup.fill('Record');await lookup.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='new-input');
    function visibleRow(id) {
      const el=document.getElementById(id), box=document.querySelector('#app-floweditor');
      const rect=box.getBoundingClientRect(), label=el.labels[0].getBoundingClientRect();
      return box.scrollTop>0 && label.top>=rect.top && el.getBoundingClientRect().bottom<=rect.bottom;
    }
    assert(await page.evaluate(visibleRow,'new-input'));
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.activeElement.id==='last-input');
    await page.waitForFunction(visibleRow,'last-input');
    await page.evaluate(()=>{
      const form=document.querySelector('[data-step-id=added] form');
      form.parentElement.classList.add('instance-type-action');
      form.parentElement.setAttribute('aria-label','Update Record');
      for(const [field,title] of [['approval_field','Approval Field'],['journal_field','Journal Field'],['approval_reason','Approval Reason']]) {
        const group=document.createElement('div');group.className='form-group dynamic-field_name';
        if(field==='journal_field') group.style.marginTop='320px';
        group.innerHTML='<label class="control-label"></label><div class="field-element"><div class="select2-container"><input tabindex="-1" class="select2-focusser select2-offscreen"><a class="select2-choice"><span class="select2-chosen">Select a field</span></a></div></div><button type="button" class="dot_walk_btn"></button>';
        group.querySelector('label').textContent=title;group.querySelector('.field-element').id=field;
        const pill=group.querySelector('button');pill.setAttribute('aria-label','Data Pill Picker for '+title);
        pill.innerHTML='<svg><use href="/images/icon-data-pill-picker.svg#icon"></use></svg>';
        pill.onclick=()=>{
          document.body.dataset.pill=field;
          if(field!=='approval_reason') return;
          const picker=document.createElement('div');
          picker.className='dot-walk-picker';
          picker.innerHTML='<input aria-label="Search data pills"><button type="button">Record</button>';
          form.append(picker);
          picker.querySelector('button').onclick=()=>{
            pill.dataset.value='Record';
            picker.remove();
            pill.focus();
          };
        };
        group.querySelector('a').addEventListener('mousedown',()=>document.body.dataset.field=field);
        if(field==='approval_reason') group.querySelector('.field-element').innerHTML='<div class="data-pill-container tag_input_wrapper form-control" style="border:1px solid;border-radius:6px;padding:4px 8px;overflow:auto"><div role="textbox" aria-label="Approval Reason" contenteditable="true">Border QA</div></div>';
        form.append(group);
      }
    });
    await panel.locator('#guide').click();
    await command('f');
    assert.equal(await panel.locator('header').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(245, 245, 245)');
    assert.match(await panel.locator('[role=option][aria-selected=true]').evaluate(el=>getComputedStyle(el).boxShadow),/rgb\(0, 119, 73\).*inset/);
    const includePills=panel.getByRole('checkbox',{name:ui('Include data pill pickers','데이터 필 선택기도 표시')});
    await lookup.fill('');
    assert(await includePills.isVisible());
    const plainCount=await panel.getByRole('option').count();
    await includePills.check();assert(await panel.getByRole('option').count()>plainCount);
    await includePills.uncheck();assert.equal(await panel.getByRole('option').count(),plainCount);
    await lookup.fill('Select a field');
    if(process.env.FK_FIELD_PREVIEW) await panel.locator('section').screenshot({path:process.env.FK_FIELD_PREVIEW});
    assert.deepEqual(await page.locator('#fk-results [role=option]').allTextContents(),
      ['Approval Field Select a field','Journal Field Select a field']);
    const previewed=page.locator('.dynamic-field_name [data-flowkeys-focus]');
    for(const [key,field] of [[null,'approval_field'],['ArrowDown','journal_field'],['ArrowUp','approval_field']]) {
      if(key) await lookup.press(key);
      assert.deepEqual(await previewed.evaluateAll(nodes=>nodes.map(n=>n.closest('.field-element').id)),[field]);
      assert(await previewed.evaluate(el=>el.matches('.select2-choice')));
      assert(await previewed.evaluate(el=>{
        const bounds=el.closest('#app-floweditor').getBoundingClientRect();
        const label=el.closest('.form-group').querySelector('label').getBoundingClientRect();
        return label.top>=bounds.top && el.getBoundingClientRect().bottom<=bounds.bottom+1 &&
          getComputedStyle(el).outlineStyle==='solid';
      }));
      assert(await lookup.evaluate(el=>el.matches(':focus')));
      assert.equal(await page.locator('.select2-drop:visible').count(),0);
    }
    await lookup.fill('approval reason border');
    assert(await previewed.evaluate(el=>el.matches('.tag_input_wrapper') && getComputedStyle(el).outlineOffset==='-2px'));
    await lookup.press('Enter');
    assert(await page.getByRole('textbox',{name:'Approval Reason',exact:true}).evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    await lookup.fill('missing preview target');
    assert.equal(await previewed.count(),0);
    await lookup.fill('journal select');
    await lookup.press('Escape');
    assert.equal(await previewed.count(),0);
    await command('f');
    await lookup.fill('journal select');await lookup.press('Enter');
    await page.waitForFunction(()=>document.body.dataset.field==='journal_field' && document.activeElement.closest('.select2-drop'));
    await page.keyboard.press('Escape');
    await lookup.waitFor();assert.equal(await lookup.inputValue(),'journal select');
    for(const [id,query,byMouse] of [['journal_field','journal select',false],['approval_field','approval select',true]]) {
      await lookup.fill(query);await lookup.press('Enter');
      const search=page.locator('.select2-drop input');
      await search.press('f');
      assert.equal(await search.inputValue(),'f');
      if(byMouse) await page.locator('.select2-drop [role=option]').click();
      else await search.press('Enter');
      await page.keyboard.press('f');
      assert(await lookup.evaluate(el=>el.matches(':focus')));
      assert.equal(await page.locator('#'+id+' .select2-chosen').textContent(),'Sample');
    }
    await lookup.fill(ui('data pill','데이터 필'));
    const pillOption=page.getByRole('option',{name:'Approval Reason · Data Pill Picker',exact:true});
    assert.equal(await pillOption.innerText(),'Approval Reason');
    const original=await page.locator('button[aria-label="Data Pill Picker for Approval Reason"] use').getAttribute('href');
    assert.equal(new URL(await pillOption.locator('use').getAttribute('href'),fixture).href,new URL(original,fixture).href);
    await page.waitForFunction(()=>document.querySelector('[data-flowkeys-panel]').shadowRoot.querySelector('[role=option] svg use')?.getBBox().width>0);
    await lookup.fill('approval reason data pill');await lookup.press('Enter');
    await page.waitForFunction(()=>document.body.dataset.pill==='approval_reason');
    assert.equal(await panel.locator('output svg[aria-label="Data Pill Picker"]').count(),1);
    const pillSearch=page.getByRole('textbox',{name:'Search data pills'});
    await pillSearch.press('f');
    assert.equal(await pillSearch.inputValue(),'f');
    await page.locator('.dot-walk-picker button').press('Enter');
    const pillButton=page.getByRole('button',{name:'Data Pill Picker for Approval Reason',exact:true});
    assert(await pillButton.evaluate(el=>el===document.activeElement && el.dataset.value==='Record'));
    await page.keyboard.press('f');
    assert(await lookup.evaluate(el=>el===el.getRootNode().activeElement));
    await page.keyboard.type('journal');
    assert.equal(await lookup.inputValue(),'journal');
    assert.equal(await pillButton.getAttribute('data-value'),'Record');
    await lookup.press('Escape');
    console.log('PASS F searches inside the open data pill picker, then opens field search immediately after committing the pill');
    await page.locator('[data-step-id=added] form').evaluate(form=>form.insertAdjacentHTML('beforeend',
      '<label>Due Date<select id="test-due"><option>None</option><option>Approve</option></select></label><label>Enabled<input id="test-enabled" type="checkbox"></label>'));
    const due=page.locator('#test-due'), checkbox=page.locator('#test-enabled');
    await due.focus();await due.selectOption({label:'Approve'});await page.keyboard.press('f');
    assert(await lookup.evaluate(el=>el.matches(':focus')));
    assert.equal(await due.inputValue(),'Approve');
    await lookup.press('Escape');await checkbox.press('Space');await page.keyboard.press('f');
    assert(await lookup.evaluate(el=>el.matches(':focus')));
    assert(await checkbox.isChecked());
    await lookup.press('Escape');
    const textField=page.locator('#new-input');
    await textField.fill('');await textField.press('f');await textField.press('F2');
    assert(await lookup.evaluate(el=>el.matches(':focus')));
    assert.equal(await textField.inputValue(),'f');
    await lookup.press('Escape');
    console.log('PASS immediate field search from Select2, native select and checkbox, plus F2 while typing');
    console.log('PASS delayed Action, label and field visible inside nested scrolling canvas, Tab to offscreen input, contextual Select2 search and named data pill activation');
    await page.evaluate(()=>{
      const opener=document.querySelector('#picker2col_opener_select_trigger');
      opener.onclick=()=>{
        const surface=document.createElement('div');surface.className='trigger-picker-component';
        surface.innerHTML='<button class="rm-btn-trigger">Record Updated</button>';document.body.append(surface);
        surface.firstChild.onclick=()=>{
          surface.remove();setTimeout(()=>{
            const group=document.createElement('div');group.className='form-group';
            group.innerHTML='<label class="control-label" for="trigger-table">Updated table</label><input id="trigger-table">';
            opener.closest('form').replaceChildren(group);
          },210);
        };
      };
    });
    await page.locator('#picker2col_opener_select_trigger').click();
    await page.getByRole('button',{name:'Record Updated'}).click();
    await page.waitForFunction(()=>document.activeElement.id==='trigger-table');
    console.log('PASS native trigger selection and focus after asynchronous form replacement');
    await page.evaluate(()=>{
      const menu=document.createElement('div');menu.className='action-picker-component';
      menu.innerHTML='<button class="rm-btn-action">Another action</button>';document.body.append(menu);
      menu.firstChild.onclick=()=>{
        menu.remove();
        setTimeout(()=>{
          const step=document.createElement('article');step.dataset.stepId='late';
          step.innerHTML='<input aria-label="Late input">';document.querySelector('#app-floweditor').append(step);
        },450);
      };
    });
    await page.getByRole('button',{name:'Another action'}).click();
    await page.locator('#trigger-table').click();
    await page.keyboard.type('keep editing');
    await page.getByRole('textbox',{name:'Late input'}).waitFor();
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'trigger-table');
    console.log('PASS manual editing cancels deferred focus');
    await page.locator('#flow_action_newFlowLogic').click();
    await page.keyboard.type('else if');
    await page.waitForFunction(()=>document.activeElement.placeholder==='Search Flow Logics' && document.activeElement.value==='else if');
    assert.equal(await page.locator('.flowlogic-picker-choices input').count(),1);
    assert.equal(await page.locator('.flowlogic-picker-list input').count(),0);
    assert.deepEqual(await page.locator('.flowlogic-picker-list [role=option]:visible').allTextContents(),['Else If']);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.body.dataset.logic),'Else If');
    await page.evaluate(()=>{
      const group=document.querySelector('.instance-type-new');
      group.style.cssText='width:850px;background:white';
      group.firstChild.textContent='×';group.firstChild.nextElementSibling.hidden=true;
      group.querySelector('.newactionflowsection-div').style.display='inline-flex';
      for(const b of group.querySelectorAll('button')) b.style.minHeight='32px';
      group.firstChild.setAttribute('aria-label','Close picker to add action, flow logic, or subflow');
      const wrapper=document.createElement('div');wrapper.className='drop-target-wrapper';
      wrapper.innerHTML='<div class="addInstanceBtn"><a aria-label="Add Action, Flow Logic, or Subflow as the first and only child of 2 - If"></a></div>';
      group.before(wrapper);
      const before=document.createElement('button');before.setAttribute('aria-label','Add Action, Flow Logic, or Subflow before first action -1 -');
      group.before(before);
      wrapper.before(before);
    });
    await command('n');
    const caption=page.locator('[data-flowkeys-row-caption]');
    await caption.waitFor();
    const labels=[await caption.innerText()];
    await page.keyboard.press('ArrowDown');labels.push(await caption.innerText());
    assert(labels.some(text=>text.includes(ui('Inside the 2. If branch','2. If 분기 안'))),labels.join(' / '));
    assert(labels.some(text=>text.includes(ui('Before the first action','첫 Action 앞'))),labels.join(' / '));
    if(!(await caption.innerText()).includes(ui('branch','분기 안')))await page.keyboard.press('ArrowDown');
    const activeRow=page.locator('[data-flowkeys-insertion-row]');
    await page.waitForFunction(()=>document.querySelector('[data-flowkeys-row-caption]')?.hasAttribute('data-inline'));
    const labelRect=await caption.locator('span').boundingBox();
    const toggle=activeRow.locator('#flow_action_btnToggleAction');
    assert((await toggle.boundingBox()).x+100<labelRect.x);
    if(process.env.FK_ROW_PREVIEW) await activeRow.screenshot({path:process.env.FK_ROW_PREVIEW});
    assert.equal(await toggle.getAttribute('aria-label'),'Close picker to add action, flow logic, or subflow');
    await activeRow.evaluate(n=>n.style.width='200px');
    await page.waitForFunction(()=>{
      const row=document.querySelector('[data-flowkeys-insertion-row]'), caption=row?.nextElementSibling;
      return caption?.matches('[data-flowkeys-row-caption]') &&
        caption.getBoundingClientRect().top>=row.getBoundingClientRect().bottom-1;
    });
    await page.keyboard.press('Escape');
    assert.equal(await caption.count(),0);assert.equal(await activeRow.count(),0);
    console.log('PASS spoke and result type-to-search, slash replacement, Backspace, Korean composition, Subflow and field picker search, wide and narrow insertion rows');
    console.log('PASS Flow Logic arrows, disabled option, Enter, Escape, mouse opening, contextual branch and first-row captions');
    await page.evaluate(()=>{
      const section=document.createElement('section');section.id='between-test';
      section.innerHTML='<article data-step-id="six"><a href="#" id="flow_action_5_expand_form" aria-label="Expand Action 6 - Global - Update Record">Update Record</a></article><div style="height:340px"></div><div class="drop-target-wrapper"><div class="addInstanceBtn"><a href="#" role="button" style="opacity:0" data-isdroppable="true" aria-label="Add Action, Flow Logic, or Subflow after 6 - Update Record">+</a></div></div><article data-step-id="seven">7. If</article><div style="height:400px"></div>';
      document.querySelector('#app-floweditor').append(section);
      section.querySelector('article a').onclick=e=>e.preventDefault();
      const drop=section.querySelector('.drop-target-wrapper');
      drop.querySelector('a').onclick=e=>{
        e.preventDefault();
        const row=document.createElement('div');row.className='instance-type-new';
        row.innerHTML='<button id="flow_action_newAction">Action</button><button id="flow_action_newFlowLogic">Flow Logic</button><button id="flow_action_newSubflow">Subflow</button><button id="flow_action_btnToggleAction" aria-label="Close picker to add action">×</button>';
        row.lastChild.onclick=()=>{
          row.remove();
          const plus=drop.querySelector('a'),replacement=plus.cloneNode(true);
          replacement.onclick=plus.onclick;plus.remove();
          setTimeout(()=>drop.querySelector('.addInstanceBtn').append(replacement),100);
        };
        drop.after(row);
        row.firstChild.onclick=()=>{
          const menu=document.createElement('div');menu.className='action-picker-component';
          menu.innerHTML='<input id="action-picker-search-input"><button class="rm-btn-action">Ask For Approval</button>';
          row.append(menu);
        };
      };
    });
    const between=page.locator('#between-test');
    await between.locator('article a').click();
    await command('n');
    assert.match(await caption.innerText(),ui(/After 6\. Update Record/,/6\. Update Record 뒤/));
    assert(await between.locator('[data-isdroppable]').evaluate(el=>{
      const box=el.closest('#app-floweditor').getBoundingClientRect(),r=el.getBoundingClientRect();
      return getComputedStyle(el).opacity==='1' && r.top>=box.top && r.bottom<=box.bottom;
    }));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('#between-test #flow_action_newAction'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('#between-test #action-picker-search-input'));
    await between.locator('.instance-type-new').evaluate(el=>el.remove());
    await page.waitForFunction(()=>document.activeElement.matches('#between-test [data-isdroppable]'));
    await between.locator('article a').focus();
    await panel.locator('[data-card-action=add] kbd').filter({hasText:'N'}).waitFor();
    assert.equal(await panel.locator('[data-card-action=field] kbd').innerText(),'F');
    const keyDialog=panel.locator('#fk-appearance');
    async function openKeys() {
      await panel.locator('#appearance').click();await keyDialog.locator('[data-view=keys]').click();
    }
    const addKey=keyDialog.locator('[data-shortcut=add]');
    const recordKey=async(button,key)=>{await button.click();assert.equal(await button.textContent(),ui('Press a key','키를 입력하세요'));await button.press(key);};
    await openKeys();await recordKey(addKey,'f');await keyDialog.locator('[type=submit]').click();
    assert(await keyDialog.isVisible());assert.equal(await addKey.getAttribute('aria-invalid'),'true');
    await recordKey(addKey,'Escape');assert.equal(await addKey.textContent(),'F');
    await recordKey(addKey,'Shift+j');assert.equal(await addKey.textContent(),'J');
    await recordKey(addKey,'j');assert.equal(await addKey.textContent(),'J');await keyDialog.locator('[type=submit]').click();
    await keyDialog.waitFor({state:'hidden'});
    await between.locator('article a').focus();
    await panel.locator('[data-card-action=add] kbd').filter({hasText:'J'}).waitFor();
    assert.equal(await panel.locator('#help kbd[data-key=add]').textContent(),'J');
    await page.keyboard.press('n');assert(await between.locator('article a').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('j');assert(await between.locator('[data-isdroppable]').evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Escape');await page.keyboard.press(chord);
    assert.equal(await panel.locator('[data-command=add] kbd').innerText(),'J');
    await page.keyboard.press('j');assert(await between.locator('[data-isdroppable]').evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Escape');await openKeys();assert.equal(await addKey.textContent(),'J');
    await keyDialog.locator('#fk-default').click();await keyDialog.locator('#fk-cancel').click();
    await openKeys();assert.equal(await addKey.textContent(),'J');
    await keyDialog.locator('#fk-default').click();await keyDialog.locator('[type=submit]').click();
    await keyDialog.waitFor({state:'hidden'});
    console.log('PASS remapped canvas and menu commands, hints, conflicts, cancellation and reset');
    for(const firstKey of ['ArrowDown','n']) {
      await between.locator('article a').focus();
      await page.keyboard.press(firstKey);
      assert(await between.locator('[data-isdroppable]').evaluate(el=>document.activeElement===el));
      await page.keyboard.press('ArrowDown');
      assert.equal(await marked.getAttribute('data-step-id'),'seven');
      await page.keyboard.press('ArrowUp');
      assert(await between.locator('[data-isdroppable]').evaluate(el=>document.activeElement===el));
      await page.keyboard.press('ArrowUp');
      assert.equal(await marked.getAttribute('data-step-id'),'six');
    }
    await between.locator('article a').focus();
    await page.keyboard.press('n');
    assert.match(await caption.innerText(),ui(/After 6\. Update Record/,/6\. Update Record 뒤/));
    await page.keyboard.press('Escape');
    assert(await between.locator('article a').evaluate(el=>document.activeElement===el));
    await page.keyboard.press('n');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('#between-test #flow_action_newAction'));
    for(const type of ['Action','Flow Logic','Subflow']) assert(await between.getByRole('button',{name:type,exact:true}).isVisible());
    await page.keyboard.press('ArrowRight');assert(await between.locator('#flow_action_newFlowLogic').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('ArrowRight');assert(await between.locator('#flow_action_newSubflow').evaluate(el=>el===document.activeElement));
    assert.equal(await between.locator('#action-picker-search-input').count(),0);
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('#between-test #action-picker-search-input'));
    await page.keyboard.type('nf');assert.equal(await between.locator('#action-picker-search-input').inputValue(),'nf');
    await between.locator('#action-picker-search-input').evaluate(el=>el.onkeydown=e=>{if(e.key==='Escape') el.closest('.instance-type-new').remove();});
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.matches('#between-test #flow_action_newAction'));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.matches('#between-test [data-isdroppable]'));
    assert.match(await caption.innerText(),ui(/After 6\. Update Record/,/6\. Update Record 뒤/));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.id==='flow_action_5_expand_form');
    await page.keyboard.press('n');await page.keyboard.press('Enter');
    await between.locator('#flow_action_newAction').press('Enter');
    await between.locator('.rm-btn-action').evaluate(button=>{
      button.textContent='Stale result';
      button.onclick=()=>{button.dataset.clicks=String(Number(button.dataset.clicks || 0)+1);};
      button.previousElementSibling.oninput=()=>setTimeout(()=>{button.textContent='Ask For Approval';},240);
    });
    const actionQuery=between.locator('#action-picker-search-input');
    await actionQuery.fill('Ask For Approval');
    await actionQuery.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#between-test .rm-btn-action')?.dataset.clicks==='1');
    await between.evaluate(el=>el.remove());
    console.log('PASS transparent insertion after selected step 6, visible preview and scoped Action search before existing step 7');
    await page.evaluate(()=>{
      const log=[];
      for(const i of [7,8]) {
        const card=document.createElement('article');
        card.className='componentInstance instance-type-action';card.dataset.stepId=String(i);
        card.innerHTML='<a href="#" id="flow_action_'+i+'_expand_form">Action '+i+'</a><form class="inputFields" hidden><label>Message</label><textarea aria-label="Message"></textarea></form>';
        const form=card.querySelector('form');
        if(i===8) card.firstChild.textContent='8. Ask For Approval';
        card.firstChild.onclick=e=>{e.preventDefault();form.hidden=!form.hidden;};
        for(const [op,id,parent] of [
          ['duplicate','flow_action_'+i+'_duplicate_component_instance_icon_'+i,card],
          ['annotation','flow_action_'+i+'_add_comments_icon_'+i,card],
          ['delete','flow_action_btnDelete',form],['cancel','flow_action_btnCancel',form],['done','flow_action_btnDone',form]
        ]) {
          const b=document.createElement('button');b.type='button';b.id=id;b.textContent=op;
          if(op==='annotation') b.onmousedown=()=>b.dataset.primary='true';
          b.onclick=()=>{log.push(i+'/'+op);document.body.dataset.operations=JSON.stringify(log);
            if(op==='annotation' && b.dataset.primary==='true'){
              setTimeout(()=>{const n=document.createElement('input');n.setAttribute('aria-label','Action annotation text field');card.append(n);},45);
            }
            if(op==='delete') setTimeout(()=>{
              const overlay=document.createElement('div');
              overlay.innerHTML='<div class="instanceDeleteModal" role="dialog" tabindex="-1"><button id="instanceDeleteModal_cancelButton">Cancel</button><button id="instanceDeleteModal_confirmButton">Delete</button></div>';
              const [cancel,confirm]=overlay.querySelectorAll('button');
              cancel.onclick=()=>{overlay.remove();b.focus();};
              confirm.onclick=()=>{
                overlay.remove();b.focus();
                setTimeout(()=>{
                  const previous=card.previousElementSibling;
                  previous.replaceWith(previous.cloneNode(true));card.remove();
                },220);
              };
              document.body.append(overlay);overlay.firstChild.focus();
            },45);
          };
          parent.append(b);
        }
        document.querySelector('#app-floweditor').append(card);
      }
      document.querySelector('[data-step-id="7"] form').hidden=false;
    });
    const subject=page.locator('[data-step-id="8"]');
    await subject.locator('a').focus();
    await page.keyboard.press('d');
    await subject.locator('a').focus();
    await page.keyboard.press('a');
    await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='Action annotation text field');
    await page.keyboard.press('Escape');
    await subject.locator('[aria-label="Action annotation text field"]').evaluate(el=>el.remove());
    assert(await subject.locator('form').isHidden());
    await panel.locator('[data-card-action=field]').click();await lookup.waitFor();
    const actionDetails=panel.locator('#card-actions');
    assert.equal(await actionDetails.getAttribute('open'),null);
    await actionDetails.locator('summary').click();assert(await panel.locator('[data-card-action=annotation]').isVisible());
    await actionDetails.locator('summary').click();
    await lookup.press('Escape');await page.waitForFunction(()=>document.activeElement.dataset.stepId==='8');
    await panel.locator('[data-card-action=duplicate]').waitFor();
    if(process.env.FK_CARD_PREVIEW) await panel.locator('section').screenshot({path:process.env.FK_CARD_PREVIEW});
    await page.keyboard.press('f');await lookup.waitFor();
    await lookup.pressSequentially('nf');assert.equal(await lookup.inputValue(),'nf');
    await lookup.press('Escape');await page.waitForFunction(()=>document.activeElement.dataset.stepId==='8');
    await page.keyboard.press('Enter');await lookup.waitFor();
    await lookup.fill('later');
    await subject.locator('form').evaluate(f=>{const n=document.createElement('input');n.setAttribute('aria-label','Later field');f.append(n);});
    await panel.getByRole('option',{name:'Later field'}).waitFor();assert.equal(await lookup.inputValue(),'later');
    const msg=subject.locator('textarea');
    await lookup.fill('message');await lookup.press('Enter');await msg.pressSequentially('daxcenf');
    assert.equal(await msg.inputValue(),'daxcenf');
    await msg.press('Escape');assert.equal(await lookup.inputValue(),'message');
    await lookup.press('Escape');assert(await subject.evaluate(n=>n===document.activeElement));
    await panel.locator('[data-card-action=duplicate]').click();
    await panel.locator('[data-card-action=annotation]').click();
    await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='Action annotation text field');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.dataset.stepId==='8');await page.keyboard.press('c');
    await msg.focus();await page.keyboard.press((mac?'Meta':'Control')+'+Enter');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(document.body.dataset.operations)),['8/duplicate','8/annotation','8/duplicate','8/annotation','8/cancel','8/done']);
    await subject.focus();await page.keyboard.press('x');
    await page.waitForFunction(()=>document.activeElement.id==='instanceDeleteModal_cancelButton');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.dataset.stepId==='8');
    await subject.locator('#flow_action_btnDone').evaluate(n=>n.disabled=true);
    await page.keyboard.press(chord);assert(!(await panel.locator('[data-command=done]').isVisible()));
    await page.keyboard.press('e');assert.equal(await page.evaluate(()=>JSON.parse(document.body.dataset.operations).length),7);
    await command('x');await page.waitForFunction(()=>document.activeElement.id==='instanceDeleteModal_cancelButton');
    await page.keyboard.press('ArrowLeft');assert.equal(await page.evaluate(()=>document.activeElement.id),'instanceDeleteModal_cancelButton');
    await page.keyboard.press('Enter');assert.equal(await subject.count(),1);
    await command('x');await page.waitForFunction(()=>document.activeElement.id==='instanceDeleteModal_cancelButton');
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await subject.waitFor({state:'detached'});assert.equal(await page.locator('[data-step-id="7"]').count(),1);
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='7' && document.activeElement.hasAttribute('data-flowkeys-card'));
    await page.keyboard.press('ArrowUp');
    assert.notEqual(await page.evaluate(()=>document.activeElement.dataset.stepId),'7');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(()=>document.activeElement.dataset.stepId==='7');
    const other=page.locator('[data-step-id="7"]');
    await other.evaluate(card=>{
      const button=document.createElement('button');button.id='picker2col_opener_select_action';button.textContent='Choose Action';
      button.onclick=()=>setTimeout(()=>{
        const surface=document.createElement('div');surface.className='action-picker-component';
        surface.innerHTML='<input id="action-picker-search-input"><button class="module">Core</button>';
        const input=surface.firstChild, module=surface.lastChild;
        input.onkeydown=e=>{if(e.key==='ArrowDown')module.focus();};
        card.append(surface);
        setTimeout(()=>{module.focus();card.dataset.autofocus='finished';},150);
      },25);
      card.append(button);
    });
    await other.getByRole('button',{name:'Choose Action'}).click();
    await page.waitForFunction(()=>document.querySelector('[data-step-id="7"]').dataset.autofocus==='finished' && document.activeElement.id==='action-picker-search-input');
    const propSearch=other.locator('#action-picker-search-input');
    assert.equal(await propSearch.evaluate(n=>getComputedStyle(n).caretColor===getComputedStyle(n).color || getComputedStyle(n).caretColor==='auto'),true);
    await page.keyboard.type('Update Record');assert.equal(await propSearch.inputValue(),'Update Record');
    await page.keyboard.press('ArrowDown');assert(await other.locator('.module').evaluate(n=>n===document.activeElement));
    console.log('PASS native delete confirmation, Escape and arrow keys, scoped confirmation, delayed Action property caret, immediate typing and deliberate navigation');
    console.log('PASS automatic Action field finder, direct text edit, scoped duplicate/annotation/cancel/done/delete, disabled command and delete cancellation');
    await page.goto(fixture);
    await page.evaluate(()=>{
      document.body.innerHTML='<main><article data-step-id="only"><a id="flow_action_0_expand_form">Update Record</a><button id="flow_action_btnDelete">Delete</button></article></main>';
      const canvas=document.querySelector('main');
      canvas.querySelector('button').onclick=()=>{
        const modal=document.createElement('div');
        modal.className='instanceDeleteModal';modal.setAttribute('role','dialog');
        modal.innerHTML='<button id="instanceDeleteModal_cancelButton">Cancel</button><button id="instanceDeleteModal_confirmButton">Delete</button>';
        modal.lastChild.onclick=()=>{
          modal.remove();canvas.firstChild.remove();
          setTimeout(()=>{canvas.innerHTML='<a id="flow_trigger_text_toggle" href="#">Add a trigger</a><button>Add an Action, Flow Logic, or Subflow</button>';},220);
        };
        document.body.append(modal);
      };
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});await marked.waitFor();
    await page.getByRole('button',{name:'Delete',exact:true}).click();
    await page.locator('#instanceDeleteModal_confirmButton').click();
    await page.waitForFunction(()=>document.activeElement.textContent==='Add an Action, Flow Logic, or Subflow' && document.activeElement.hasAttribute('data-flowkeys-insertion-target'));
    await page.keyboard.press('ArrowUp');await page.waitForFunction(()=>document.activeElement.id==='flow_trigger_text_toggle');
    console.log('PASS confirmed Record deletion restores keyboard navigation after a delayed redraw or an empty canvas');
    await page.goto(fixture);
    await (await ctx.newCDPSession(page)).send('Emulation.setUserAgentOverride',{userAgent:await page.evaluate(()=>navigator.userAgent),platform:mac?'MacIntel':'Win32'});
    await page.evaluate(()=>{
      const makeRow=(group,index)=>{
        const row=document.createElement('div');row.className='condition-row';
        row.innerHTML='<button type="button" class="and-btn" id="orBtnANDCondition1">and</button><button type="button" class="or-btn">or</button><select disabled><option>is</option></select><button type="button" class="remove">Remove</button>';
        for(const b of row.querySelectorAll('button')) {
          b.setAttribute('aria-label',b.className==='remove'?'Remove Condition set '+group+' condition '+index:
            "Add '"+b.textContent.toUpperCase()+"' Condition in condition set "+group+' after condition '+index);
          b.onclick=()=>{if(b.className==='remove')row.remove();else row.after(makeRow(group,index+1));};
        }
        return row;
      };
      document.body.innerHTML='<main class="actionContainer"></main>';
      for(const [i,label] of ['If','Else If'].entries()) {
        const card=document.createElement('article');card.className='componentInstance instance-type-flowlogic';card.dataset.stepId='logic'+i;
        card.innerHTML='<a href="#" id="flow_action_'+i+'_expand_form">'+label+'</a><form class="inputFields" hidden><input id="condition_name"><button type="button" id="ifbtnAddConditionsSet">Add another condition set</button><button type="button">Done</button></form>';
        const form=card.querySelector('form'),group=form.querySelector('#ifbtnAddConditionsSet');
        group.before(makeRow(1,1));
        group.onclick=()=>group.before(makeRow(2,1));
        card.firstChild.onclick=e=>{e.preventDefault();form.hidden=!form.hidden;};
        card.firstChild.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();form.hidden=!form.hidden;}};
        document.querySelector('main').append(card);
      }
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await marked.waitFor();
    await page.getByRole('link',{name:'Else If'}).press('Enter');
    const logicQuery=page.getByRole('combobox',{name:ui('Find conditions and buttons','조건 및 버튼 검색')}), rowCount=id=>page.locator('[data-step-id="'+id+'"] .condition-row').count();
    await logicQuery.waitFor();
    for(const name of ['Condition Label','Group 1 · Condition 1 · Delete condition','OR · Add a new condition group']) {
      assert.equal(await panel.getByRole('option',{name,exact:true}).count(),1);
    }
    await logicQuery.fill('AND');await logicQuery.press('Enter');
    assert.equal(await rowCount('logic1'),2);assert.equal(await rowCount('logic0'),1);
    await logicQuery.fill(ui('group1 condition2 OR','그룹1 조건2 OR'));assert.equal(await panel.getByRole('option').count(),1);await logicQuery.press('Enter');
    assert.equal(await rowCount('logic1'),3);
    await logicQuery.fill(ui('new group','새 그룹'));await logicQuery.press('Enter');
    await logicQuery.fill(ui('group 2 condition 1 delete','그룹 2 조건 1 삭제'));await logicQuery.press('Enter');
    assert.equal(await rowCount('logic1'),3);
    await logicQuery.press('Escape');await command('f');await logicQuery.fill('operator');assert.equal(await panel.getByRole('option').count(),0);
    await logicQuery.fill(ui('Condition Label','조건 레이블'));await logicQuery.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'condition_name');
    const conditionLabel=page.locator('[data-step-id=logic1] #condition_name');
    await conditionLabel.evaluate(el=>{
      const clip=document.createElement('div');clip.style.overflow='hidden';
      el.before(clip);clip.append(el);
      clip.insertAdjacentHTML('afterend','<input aria-label="Single line"><textarea aria-label="Notes"></textarea>');
      el.focus();
    });
    await conditionLabel.fill('something');
    assert.equal(await panel.locator('output .fk-field-value').innerText(),'something');
    await conditionLabel.press('F2');await logicQuery.fill('something');
    const current=panel.getByRole('option',{name:'Condition Label · something',exact:true});
    assert.equal(await current.locator('b').innerText(),'something');
    assert(await conditionLabel.evaluate(el=>parseFloat(getComputedStyle(el).outlineOffset)<=-parseFloat(getComputedStyle(el).outlineWidth)));
    await logicQuery.fill('');
    await conditionLabel.evaluate(el=>{el.value='<sample>';el.dispatchEvent(new Event('change',{bubbles:true}));});
    await panel.locator('[aria-selected=true] .fk-field-value').filter({hasText:'<sample>'}).waitFor();
    assert(await logicQuery.evaluate(el=>el.matches(':focus')));
    await logicQuery.press('Enter');
    assert(await conditionLabel.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing:true})) && el.matches(':focus')));
    await conditionLabel.fill('');
    assert.equal(await panel.locator('output .fk-field-value').count(),0);
    await conditionLabel.press('Enter');
    const singleLine=page.getByRole('textbox',{name:'Single line'}), notes=page.getByRole('textbox',{name:'Notes'});
    assert(await singleLine.evaluate(el=>el.matches(':focus')));
    await singleLine.fill('next');await singleLine.press('Enter');
    assert(await notes.evaluate(el=>el.matches(':focus')));
    await notes.fill('line 1');await notes.press('End');await notes.press('Enter');await page.keyboard.type('line 2');
    assert.equal(await notes.inputValue(),'line 1\nline 2');
    await notes.evaluate(el=>el.insertAdjacentHTML('afterend','<input aria-label="Last text field">'));
    const lastText=page.getByRole('textbox',{name:'Last text field'});
    await lastText.fill('end');await lastText.press('Enter');
    assert(await logicQuery.evaluate(el=>el.matches(':focus')));
    assert.equal(await panel.locator('[role=option][aria-selected=true] .fk-field-value').innerText(),'end');
    await logicQuery.press('Escape');
    console.log('PASS live Condition Label values, inset focus ring and single-line Enter navigation');
    const opSelect=page.locator('[data-step-id=logic1] .condition-row select').first();
    await opSelect.evaluate(el=>{
      el.disabled=false;el.add(new Option('is not','!='));el.add(new Option('is empty','ISEMPTY'));
      const value=document.createElement('div');value.contentEditable='true';el.after(value);
      el.onchange=()=>{el.dataset.committed=el.value;value.hidden=el.value==='ISEMPTY';};
    });
    await command('f');await logicQuery.fill(ui('Operator','연산자'));
    assert.equal(await panel.getByRole('option').count(),3);
    await logicQuery.fill('is not');await logicQuery.press('Enter');
    assert.equal(await opSelect.getAttribute('data-committed'),'!=');
    await page.keyboard.type('keyboard QA');
    assert.equal(await opSelect.evaluate(el=>el.nextElementSibling.textContent),'keyboard QA');
    await command('f');await logicQuery.fill('is');await logicQuery.press('Enter');
    assert.equal(await opSelect.getAttribute('data-committed'),'is');
    assert(await opSelect.evaluate(el=>el.nextElementSibling===document.activeElement));
    await command('f');await logicQuery.fill('is empty');await logicQuery.press('Enter');
    assert(await opSelect.evaluate(el=>el===document.activeElement && el.nextElementSibling.hidden));
    console.log('PASS scoped Else If AND, per-row OR, separate group, row removal, disabled operator and text editing');
    await opSelect.evaluate(el=>{
      el.nextElementSibling.remove();
      el.onchange=null;el.value='is';
      el.insertAdjacentHTML('afterend','<div id="s2id_condition" class="select2-container"><a class="select2-choice"><span class="select2-chosen">Select a choice</span></a></div><select id="condition" class="select2-offscreen" aria-hidden="true"><option></option><option value="1">1 - Critical</option><option value="2">2 - High</option></select>');
      const container=el.nextElementSibling, select=container.nextElementSibling;
      container.querySelector('a').onmousedown=()=>{
        const popup=document.createElement('div');popup.className='select2-drop';
        popup.innerHTML='<input aria-owns="qa-choice-results"><ul id="qa-choice-results"></ul>';
        for(const option of select.options) {
          if(!option.label) continue;
          const li=document.createElement('li');li.className='select2-result-selectable';
          const label=document.createElement('span');label.className='select2-result-label';label.textContent=option.label;
          li.append(label);popup.querySelector('ul').append(li);
          li.onmouseup=()=>{select.value=option.value;container.querySelector('span').textContent=option.label;popup.remove();};
        }
        document.body.append(popup);
      };
    });
    await command('f');await logicQuery.fill(ui('group 1 condition 1 is','그룹 1 조건 1 is'));await logicQuery.press('Enter');
    const choiceQuery=page.getByRole('combobox',{name:ui('Find a value','목록 값 검색')});
    await choiceQuery.fill('High');assert.equal(await panel.getByRole('option').count(),1);
    await choiceQuery.press('Enter');
    assert.equal(await page.locator('#condition').inputValue(),'2');
    await page.waitForFunction(()=>!document.querySelector('.select2-drop') && document.activeElement?.closest('[data-flowkeys-panel],.componentInstance'));
    await page.locator('#condition').evaluate(select=>{
      const box=select.previousElementSibling;
      box.classList.add('select2-dropdown-open');
      box.insertAdjacentHTML('afterbegin','<input class="select2-focusser" id="choice-proxy">');
      const menu=document.createElement('div');
      menu.className='select2-drop select2-drop-active';
      menu.innerHTML='<input id="choice-proxy_search"><ul><li class="select2-result-selectable"><span class="select2-result-label">1 - Critical</span></li></ul>';
      const search=menu.firstChild,label=menu.querySelector('span');
      select.value='1';
      search.oninput=()=>setTimeout(()=>{label.textContent='2 - High';},180);
      search.onkeydown=e=>{if(e.key==='Enter') select.value='1';};
      label.onmouseup=()=>{select.value='2';menu.remove();box.classList.remove('select2-dropdown-open');};
      document.body.append(menu);search.focus();
    });
    await page.locator('#choice-proxy_search').fill('High');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#condition').value==='2');
    console.log('PASS row-specific Choice operator → value search → native Select2 selection');
    await page.evaluate(()=>{
      const card=document.createElement('section');card.className='trigger-section';
      card.innerHTML='<div class="componentInstance"><a id="flow_trigger_expand_form">Created</a><form class="inputFields"><button type="button" id="adv_trigger_toggle_button" aria-expanded="false">Advanced Options</button><input aria-label="Run session" hidden><button type="button" id="flow_trigger_btn_delete">Delete</button><button type="button" id="flow_trigger_btn_cancel">Cancel</button><button type="button" id="flow_trigger_btn_done">Done</button></form></div>';
      document.body.append(card);
      card.querySelector('form').onclick=e=>{
        if(e.target.id==='adv_trigger_toggle_button') {
          const input=card.querySelector('input');input.hidden=!input.hidden;e.target.setAttribute('aria-expanded',String(!input.hidden));
        } else card.dataset.result=e.target.id;
      };
    });
    await page.locator('#adv_trigger_toggle_button').focus();await command('f');
    const triggerQuery=page.getByRole('combobox',{name:ui('Find fields','필드 검색')});
    await triggerQuery.fill(ui('Advanced Options','고급 옵션'));await triggerQuery.press('Enter');
    await triggerQuery.fill('Run session');assert.equal(await panel.getByRole('option').count(),1);
    await triggerQuery.fill('Advanced Options');await triggerQuery.press('Enter');
    await triggerQuery.fill('Run session');assert.equal(await panel.getByRole('option').count(),0);
    for(const name of ['Done','Cancel','Delete']) {
      await triggerQuery.fill(name);await triggerQuery.press('Enter');
      assert.equal(await page.locator('.trigger-section').getAttribute('data-result'),'flow_trigger_btn_'+name.toLowerCase());
      await command('f');
    }
    console.log('PASS trigger Advanced Options expansion, child filter, collapse, Done, Cancel and Delete scope');
    await triggerQuery.press('Escape');
    await page.evaluate(()=>{
      const card=document.createElement('article');card.dataset.actionInstanceId='dynamic-qa';
      card.innerHTML='<form class="inputFields"><input aria-label="Table"></form>';document.body.append(card);
    });
    const dynamic=page.locator('[data-action-instance-id=dynamic-qa]');
    await dynamic.locator('input').focus();await command('f');
    await lookup.fill('Field Values');assert.equal(await panel.getByRole('option').count(),0);
    await dynamic.evaluate(card=>{
      const group=document.createElement('div');group.className='form-group';
      group.innerHTML='<label class="control-label">Field Values</label><div class="template_picker"><div class="rows"></div><button type="button" class="btn-add-fv">Add field value</button></div>';
      card.querySelector('form').append(group);
      const add=group.querySelector('button');
      add.onclick=()=>{
        add.disabled=true;
        setTimeout(()=>{
          const row=document.createElement('div');row.className='colrow';
          row.innerHTML='<div class="colselect"><div class="select2-container"><a class="select2-choice select2-default"><span class="select2-chosen">Select a field</span></a></div></div><div class="colfield"></div>';
          group.querySelector('.rows').append(row);
          row.querySelector('a').onmousedown=()=>{
            const popup=document.createElement('div');popup.className='select2-drop';popup.innerHTML='<input type="search"><button type="button">Short description</button>';
            document.body.append(popup);
            popup.querySelector('button').onclick=()=>{
              popup.remove();row.querySelector('a').classList.remove('select2-default');
              row.querySelector('span').textContent='Short description';
              row.querySelector('.colfield').innerHTML='<input hidden><textarea id="short_description"></textarea>';add.disabled=false;
            };
          };
        },120);
      };
    });
    const addFieldResult=panel.getByRole('option',{name:'Field Values · Add field value',exact:true});
    await addFieldResult.waitFor();await lookup.fill('Short description');
    await lookup.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('.select2-drop input') && document.activeElement.value==='Short description');
    await dynamic.evaluate(card=>{
      const field=card.querySelector('.colrow .select2-container'), replacement=field.cloneNode(true);
      replacement.querySelector('a').onmousedown=field.querySelector('a').onmousedown;
      document.querySelector('.select2-drop').remove();
      field.replaceWith(replacement);
    });
    await page.waitForFunction(()=>document.activeElement.matches('.select2-drop input') && document.activeElement.value==='Short description');
    assert.equal(await dynamic.locator('.colrow').count(),1);
    await page.locator('.select2-drop button').press('Enter');
    await dynamic.locator('textarea').focus();await command('f');await lookup.fill(ui('short_description value','short_description 값'));await lookup.press('Enter');
    await page.keyboard.type('dynamic QA');assert.equal(await dynamic.locator('textarea').inputValue(),'dynamic QA');
    await command('f');await lookup.fill('Field Values');await addFieldResult.waitFor();await lookup.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('.select2-drop input'));
    assert.equal(await dynamic.locator('.colrow').count(),2);
    console.log('PASS dynamic template discovery, seeded new row search, value focus, and explicit second row');
    // Model the PDI Select2 portal. Only the native widget can commit a row.
    await page.keyboard.press('Escape');
    const people=['1'.repeat(32),'2'.repeat(32)];
    await page.route('**/api/now/table/sys_user?*',route=>{
      const query=new URL(route.request().url()).searchParams;
      assert.equal(query.get('sysparm_query'),'sys_idIN'+people.join(','));
      return route.fulfill({json:{result:people.map((sys_id,i)=>({sys_id,user_name:'alex.'+(i+1)}))}});
    });
    await dynamic.evaluate((card,people)=>{
      const row=document.createElement('div');
      row.className='colrow';
      row.innerHTML='<div class="colselect"><div class="select2-container"><a class="select2-choice"><span class="select2-chosen">Assigned to</span></a></div></div><div class="colfield"><div class="select2-container select2-reference" id="s2id_field_values_assigned_to_3"><input class="select2-focusser" id="fixture-person"><a class="select2-choice"><span class="select2-chosen">Original</span></a></div></div>';
      card.querySelector('.rows').append(row);
      const metadata=new WeakMap();
      window.$j=el=>({data:k=>k==='select2-data' && metadata.get(el)});
      row.onmousedown=e=>{
        if(!e.target.closest('.select2-reference')) return;
        const field=row.querySelector('.select2-reference');
        field.classList.add('select2-dropdown-open');
        const popup=document.createElement('div');
        popup.className='select2-drop select2-drop-active';
        popup.innerHTML='<input id="fixture-person_search" aria-owns="fixture-results"><ul class="select2-results" id="fixture-results"></ul>';
        document.body.append(popup);
        const input=popup.querySelector('input'),list=popup.querySelector('ul');
        let selected=0;
        input.oninput=()=>{
          const states={load:['select2-searching','Searching...'],empty:['select2-no-results','No matches found'],denied:['select2-error','403 Forbidden'],error:['select2-error','Search failed']};
          list.replaceChildren();
          if(states[input.value]) {
            const li=document.createElement('li');[li.className,li.textContent]=states[input.value];list.append(li);return;
          }
          people.forEach((id,i)=>{
            const li=document.createElement('li');li.className='select2-result-selectable';
            li.innerHTML='<div role="option" class="select2-result-label" id="person-'+i+'">Alex Kim</div>';
            metadata.set(li,{id});list.append(li);
          });
        };
        input.onkeydown=e=>{
          if(e.key==='ArrowDown') {e.preventDefault();selected=1;}
          if(!['Enter','Escape'].includes(e.key)) return;
          e.preventDefault();
          if(e.key==='Enter') {row.dataset.selected=people[selected];field.querySelector('.select2-chosen').textContent='Alex Kim';}
          field.classList.remove('select2-dropdown-open');
          field.replaceWith(field.cloneNode(true));popup.remove();
        };
      };
    },people);
    const openPerson=async()=>{
      await dynamic.locator('#fixture-person').focus();await command('f');
      await lookup.fill(ui('assigned_to value','assigned_to 값'));await lookup.press('Enter');
      await page.waitForFunction(()=>document.activeElement.id==='fixture-person_search');
    };
    await openPerson();
    const personQuery=page.locator('#fixture-person_search');
    for(const [q,msg] of [['load',ui('Searching records…','참조 검색 중…')],['empty',ui('No records found.','검색 결과가 없습니다.')],['denied',ui('You don’t have permission to search these records.','참조 검색 권한이 없습니다.')],['error',ui('The record search failed.','참조 검색에 실패했습니다.')]]) {
      await personQuery.fill(q);await panel.getByText(msg,{exact:true}).waitFor();
    }
    await personQuery.press('Escape');
    await lookup.waitFor();assert.equal(await lookup.inputValue(),ui('assigned_to value','assigned_to 값'));
    assert.equal(await dynamic.locator('#s2id_field_values_assigned_to_3 .select2-chosen').innerText(),'Original');
    await openPerson();await personQuery.fill('Alex');
    await page.getByRole('option',{name:'Alex Kim · alex.1'}).waitFor();
    await page.getByRole('option',{name:'Alex Kim · alex.2'}).waitFor();
    await personQuery.press('ArrowDown');await personQuery.press('Enter');
    await page.waitForFunction(()=>document.activeElement.id==='fixture-person');
    assert.equal(await dynamic.locator('.colrow[data-selected]').getAttribute('data-selected'),people[1]);
    console.log('PASS duplicate assignee identity, reference statuses, exact Enter commit, Escape and focus after replacement');
    await dynamic.evaluate(card=>{
      const form=document.createElement('div');
      form.innerHTML='<div class="select2-reference"><abbr role="button" class="select2-search-choice-close">Clear group</abbr></div><input id="values_assignment_group_9" sn-atf-component-value="previous" value="previous"><button id="flow_action_btnDone" type="button">Save group</button>';
      const clear=form.querySelector('abbr'),input=form.querySelector('input');
      clear.onmousedown=()=>{input.value='';setTimeout(()=>input.setAttribute('sn-atf-component-value',''),180);};
      form.lastChild.onclick=()=>{form.dataset.saved=input.getAttribute('sn-atf-component-value');};
      card.append(form);
    });
    await dynamic.getByRole('button',{name:'Clear group'}).click();
    await dynamic.getByRole('button',{name:'Save group'}).click();
    await dynamic.locator('[data-saved=""]').waitFor();
    await dynamic.locator('[data-saved]').evaluate(el=>el.remove());
    console.log('PASS immediate Done waits for the cleared reference key');
    await page.goto(fixture);
    await page.evaluate(()=>{
      document.body.innerHTML='<main id="app-floweditor"><div class="instance-component-stage-container"><div class="stage-container"></div><article data-step-id="stage-action"><a id="flow_action_0_expand_form">Approval</a></article></div></main>';
      const area=document.querySelector('.stage-container');
      const css=document.createElement('style');
      css.textContent='.stage-container.isEmpty{visibility:hidden;opacity:0}';
      document.head.append(css);
      let label='Add a Stage',version=0;
      function close() {
        area.classList.toggle('isEmpty',label==='Add a Stage');
        area.innerHTML='<button id="addStageBtn-'+(++version)+'"></button>';
        const button=area.firstChild;button.textContent=label;
        button.onclick=()=>{
          area.classList.remove('isEmpty');
          area.innerHTML='<button id="btn_StagesCreateNewPopover_qa" aria-expanded="false">New Stage</button>';
          const create=area.firstChild;
          create.onclick=()=>{
            const open=area.querySelector('.stages-create-new-popover');
            create.setAttribute('aria-expanded',String(!open));
            if(open) {open.remove();return;}
            const form=document.createElement('div');form.className='stages-create-new-popover';
            form.innerHTML='<button disabled>Done</button><input name="label" aria-label="Stage Name"><input name="value" aria-label="Value">';
            area.append(form);
            form.oninput=()=>{form.firstChild.disabled=!(form.children[1].value && form.children[2].value);};
            form.firstChild.onclick=()=>{label=form.children[1].value;area.dataset.value=form.children[2].value;close();};
          };
        };
      }
      close();
      document.querySelector('main').addEventListener('mousedown',e=>{
        if(e.target===e.currentTarget && area.querySelector('[aria-expanded]')) close();
      });
    });
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await marked.waitFor();
    await page.keyboard.press('ArrowUp');
    const stageSlot=page.locator('button[id^=addStageBtn-]');
    assert(await stageSlot.evaluate(el=>el===document.activeElement));
    const appearanceButton=panel.getByRole('button',{name:ui('Settings','설정'),exact:true});
    const appearanceModal=panel.getByRole('dialog',{name:ui('Settings','설정')});
    await appearanceButton.click();await appearanceModal.getByRole('button',{name:'Stratosphere Light',exact:true}).click();
    await appearanceModal.getByRole('button',{name:ui('Save','저장'),exact:true}).click();
    await page.waitForFunction(()=>document.activeElement.id.startsWith('addStageBtn-'));
    await page.keyboard.press('ArrowDown');assert(!(await stageSlot.evaluate(el=>el===document.activeElement)));
    await page.keyboard.press('ArrowUp');await page.waitForFunction(()=>document.activeElement.id.startsWith('addStageBtn-'));
    await appearanceButton.click();await appearanceModal.locator('#fk-default').click();
    await page.waitForFunction(()=>document.activeElement.id.startsWith('addStageBtn-'));
    assert(await stageSlot.evaluate(el=>el.checkVisibility({visibilityProperty:true,opacityProperty:true})));
    await page.keyboard.press('Enter');
    const newStage=page.getByRole('button',{name:'New Stage'});
    await page.waitForFunction(()=>document.activeElement.textContent==='New Stage');
    await newStage.press('Enter');await page.getByRole('textbox',{name:'Stage Name'}).press('Escape');
    await page.waitForFunction(()=>document.activeElement.textContent==='New Stage');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.id.startsWith('addStageBtn-'));
    await page.keyboard.press('Enter');await newStage.press('Enter');
    await page.waitForFunction(()=>document.activeElement.name==='label');
    await page.keyboard.type('QA Review');
    const finishStage=(mac?'Meta':'Control')+'+Enter';
    await page.keyboard.press(finishStage);
    assert.equal(await page.locator('.stages-create-new-popover').count(),1);
    await page.keyboard.press('Enter');await page.keyboard.type('qa_review');
    assert.equal(await page.getByRole('textbox',{name:'Value'}).inputValue(),'qa_review');
    await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
    assert(await page.getByRole('textbox',{name:'Value'}).evaluate(el=>el===document.activeElement));
    await page.keyboard.press(finishStage);
    await page.waitForFunction(()=>document.activeElement.textContent==='QA Review');
    assert.equal(await page.locator('.stage-container').getAttribute('data-value'),'qa_review');
    await page.keyboard.press('ArrowDown');assert.equal(await marked.getAttribute('data-step-id'),'stage-action');
    console.log('PASS Stage label and value, keyboard Done, focus after theme reset, nested Escape and next action');
    await extWorker.evaluate(()=>chrome.storage.local.remove(['floky.appearanceLight','floky.appearanceDark']));
    // Model Studio's active header, opaque form and insertion row in a light canvas.
    await page.evaluate(()=>{
      const sample=document.createElement('div');sample.id='rail-fixture';
      sample.style.cssText='font-family:fantasy;position:fixed;inset:10px auto auto 10px;width:260px;z-index:2147483647;color-scheme:light;background:white';
      sample.innerHTML='<article data-step-id="rail" data-flowkeys-card><header class="section-item" style="background:pink"><div class="sect-main" style="background:pink;height:32px"><a id="flow_action_rail_expand_form">Ask For Approval</a></div></header><form style="background:white;height:48px;margin:0"></form></article><div data-flowkeys-insertion-row><div style="background:white;height:32px">Add an Action</div></div>';
      document.body.append(sample);
    });
    const font=appearanceModal.locator('#fk-font');
    const tile=name=>appearanceModal.getByRole('button',{name,exact:true});
    const selected=appearanceModal.locator('.fk-tile[aria-pressed=true]');
    const nativeName='ServiceNow';
    const addPalette=appearanceModal.locator('#fk-add-palette'), position=appearanceModal.locator('[data-view=position]');
    const editSelected=()=>appearanceModal.locator('.fk-palette:has([aria-pressed=true]) .fk-tools button').first().click();
    const chooseLight=async()=>{
      await tile('Stratosphere Light').click();await font.selectOption('georgia');await editSelected();
    };
    const bodyRed=appearanceModal.getByRole('spinbutton',{name:ui('Body R','본문 R'),exact:true});
    const bodyHex=appearanceModal.getByRole('textbox',{name:ui('Body HEX','본문 HEX'),exact:true});
    const save=appearanceModal.getByRole('button',{name:ui('Save','저장'),exact:true});
    async function assertNativeSelection() {
      assert.equal(await page.locator('#rail-fixture header').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 192, 203)');
      assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
      assert.equal(await page.locator('#rail-fixture article').evaluate(n=>getComputedStyle(n).fontFamily),'fantasy');
    }
    await appearanceButton.click();assert.equal(await selected.textContent(),'Floky');
    assert.equal(await font.inputValue(),'outfitInter');
    assert.equal(await selected.locator('.fk-tile-name').getAttribute('data-default'),ui('Default','기본값'));
    const builtIns=await appearanceModal.locator('.fk-tile-name').allTextContents();
    const designSpecs={
      Supabase:{body:['#ffffff','#1c1c1c'],button:['#3ecf8e','#3ecf8e'],ink:['#171717','#171717'],field:'6px',radius:'6px',title:'"Floky Inter"'},
      Floky:{body:['#ffffff','#0a0a0a'],button:['#00dc82','#00dc82'],ink:['#171717','#171717'],field:'6px',radius:'6px',title:'"Floky Outfit"'},
      Threads:{body:['#ffffff','#101010'],button:['#000000','#ffffff'],ink:['#ffffff','#000000'],field:'16px',radius:'10px',title:'system-ui',secondary:['#fafafa','#1e1e1e']},
      Anthropic:{body:['#faf9f5','#141413'],button:['#141413','#faf9f5'],ink:['#faf9f5','#141413'],field:'8px',radius:'10px',title:'"Floky Source Serif 4"',secondary:['#e8e6dc','#30302e']},
      'Tailwind CSS':{body:['#ffffff','#030712'],button:['#000000','#ffffff'],ink:['#ffffff','#030712'],field:'8px',radius:'32px',title:'"Floky Inter"'}
    };
    assert.deepEqual(builtIns,['Floky',nativeName,'Supabase','Threads','Anthropic','Tailwind CSS','Orbital Luminous','Stratosphere Light']);
    assert(await appearanceModal.locator('.fk-palette:has(.fk-tools)').evaluateAll(tiles=>tiles.every(tile=>{
      const card=tile.querySelector('.fk-tile').getBoundingClientRect();
      const [gear,remove]=Array.from(tile.querySelectorAll('.fk-tools button'),b=>b.getBoundingClientRect());
      return gear.left>=card.left && gear.top>=card.top && gear.bottom<=card.bottom && gear.right<=card.right &&
        (!remove || remove.left>=gear.right && remove.right<=card.right && card.right-remove.right<=8 && remove.top-card.top<=8);
    })));
    await tile(nativeName).click();assert(await font.isHidden());await save.click();await appearanceModal.waitFor({state:'hidden'});
    await assertNativeSelection();
    await appearanceButton.click();assert.equal(await selected.textContent(),nativeName);
    await tile('Orbital Luminous').click();await save.click();await appearanceModal.waitFor({state:'hidden'});
    const railImage=await page.locator('#rail-fixture').screenshot();
    const samples=await page.evaluate(async base64=>{
      const image=new Image();image.src='data:image/png;base64,'+base64;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      return [[190,24],[190,32],[190,55],[190,103]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
    },railImage.toString('base64'));
    assert.deepEqual(samples,[[224,234,248],[17,107,145],[242,246,252],[242,246,252]]);
    await page.locator('#rail-fixture form').evaluate(n=>{n.innerHTML='<label>Reason<input placeholder="Approval" value="Review"></label><select><option>Approve</option></select>';});
    const setMode=async mode=>{
      await page.evaluate(m=>{document.documentElement.dataset.theme=m;},mode);
      await page.waitForFunction(m=>document.querySelector('[data-flowkeys-panel]')?.dataset.scheme===m,mode);
    };
    async function checkTextContrast() {
      const ratios=await page.locator('#rail-fixture article').evaluate(n=>{
        const lum=color=>{
          const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
          return .2126*c[0]+.7152*c[1]+.0722*c[2];
        };
        const pairs=[['header a','header'],['label','form'],['input','input'],['input','input','::placeholder'],['select','select']];
        if(n.querySelector('.data_pill')) pairs.push(['button','button'],['button + button','button + button'],['.data_pill','.data_pill']);
        return pairs.map(([selector,bg,pseudo])=>{
          const a=lum(getComputedStyle(n.querySelector(selector),pseudo).color),b=lum(getComputedStyle(n.querySelector(bg)).backgroundColor);
          return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        });
      });
      assert(ratios.every(n=>n>=4.5),JSON.stringify(ratios));
    }
    await checkTextContrast();
    await page.emulateMedia({colorScheme:'light'});await setMode('dark');
    assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(11, 14, 20)');
    await checkTextContrast();
    await appearanceButton.click();assert.equal(await appearanceModal.evaluate(n=>getComputedStyle(n).colorScheme),'dark');
    await tile('Stratosphere Light').click();await save.click();await appearanceModal.waitFor({state:'hidden'});
    await checkTextContrast();
    await setMode('light');assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(242, 246, 252)');
    await setMode('dark');assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(16, 24, 41)');
    await page.locator('#rail-fixture form').evaluate(form=>{
      form.classList.add('inputFields');
      form.insertAdjacentHTML('beforeend','<button type="button" id="flow_action_btnDone">Done</button><button type="button">Cancel</button><span class="data_pill">Record</span>');
    });
    for(const mode of ['dark','light']) {
      await setMode(mode);
      for(const name of builtIns) {
        await appearanceButton.click();
        await tile(name).click();
        await save.click();await appearanceModal.waitFor({state:'hidden'});
        if(name===nativeName) {await assertNativeSelection();continue;}
        await checkTextContrast();
        const spec=designSpecs[name];
        if(!spec) {
          assert.equal(await panel.getAttribute('data-design'),null);
          continue;
        }
        const color=pair=>'rgb('+pair[Number(mode==='dark')].slice(1).match(/../g).map(c=>parseInt(c,16)).join(', ')+')';
        const surface=color(spec.body),primary=color(spec.button);
        assert.equal(await panel.getAttribute('data-design'),name);
        assert.deepEqual(await page.locator('#rail-fixture article').evaluate(n=>{
          const style=selector=>getComputedStyle(n.querySelector(selector));
          return [style('form').backgroundColor,style('input').borderRadius,style('button').backgroundColor,
            style('button').color,style('button').borderRadius,style('button + button').backgroundColor,style('.data_pill').borderRadius,
            style('header a').fontFamily.split(',')[0],style('input').fontFamily.split(',')[0]];
        }),[surface,spec.field,primary,color(spec.ink),spec.radius,color(spec.secondary || spec.body),name==='Floky'?'6px':'999px',
          spec.title,name==='Threads'?'system-ui':'"Floky Inter"'],name+' '+mode);
        await appearanceButton.click();
        assert.equal(await selected.textContent(),name);
        assert.deepEqual(await appearanceModal.locator('.fk-sample-button,button[type=submit]').evaluateAll(nodes=>nodes.map(n=>{
          const css=getComputedStyle(n);return [css.backgroundColor,css.color,css.borderRadius];
        })),Array(2).fill([primary,color(spec.ink),spec.radius]));
        assert.equal(await appearanceModal.evaluate(n=>getComputedStyle(n).backgroundColor),surface);
        assert(await page.evaluate(async()=> (await Promise.all(['Inter','Outfit','Source Serif 4','JetBrains Mono','IBM Plex Mono'].map(family=>
          document.fonts.load('500 16px "Floky '+family+'"','Floky')))).every(faces=>faces.length && faces.every(face=>face.status==='loaded'))));
        if(process.env.FK_MODE_PREVIEW) await appearanceModal.screenshot({path:process.env.FK_MODE_PREVIEW+'-'+name.replaceAll(' ','-')+'-'+mode+'.png'});
        await appearanceModal.locator('#fk-cancel').click();
      }
      await appearanceButton.click();await tile('Orbital Luminous').click();
      if(process.env.FK_MODE_PREVIEW) await appearanceModal.screenshot({path:process.env.FK_MODE_PREVIEW+'-'+mode+'.png'});
      await save.click();await appearanceModal.waitFor({state:'hidden'});
    }


    await page.locator('#rail-fixture form').evaluate(form=>form.querySelectorAll('button,.data_pill').forEach(n=>n.remove()));
    console.log('PASS five design previews, typography, primary and secondary controls, paired sidebar and canvas themes');
    await appearanceButton.click();
    assert.equal(await font.locator('option').count(),14);
    assert.equal(await font.locator('option[value=floky]').innerText(),'AnonymicePro Nerd Font Propo');
    await chooseLight();
    await bodyHex.fill('#gh');await save.click();
    assert(await appearanceModal.isVisible());assert(await bodyHex.evaluate(el=>el.validity.patternMismatch));
    await bodyHex.fill('aBc');assert.equal(await bodyRed.inputValue(),'170');
    await bodyHex.press('Tab');assert.equal(await bodyHex.inputValue(),'#aabbcc');
    await bodyHex.fill('#00F9fb');assert.equal(await bodyRed.inputValue(),'0');
    await bodyRed.fill('300');
    await save.click();assert(await appearanceModal.isVisible());assert.equal(await bodyRed.evaluate(e=>e.validity.rangeOverflow),true);
    await bodyRed.fill('175');
    assert.equal(await bodyHex.inputValue(),'#aff9fb');
    assert.equal(await appearanceModal.locator('.fk-sample').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(175, 249, 251)');
    assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(242, 246, 252)');
    await page.keyboard.press('Escape');await appearanceModal.waitFor({state:'hidden'});
    await appearanceButton.click();assert.equal(await selected.textContent(),'Orbital Luminous');
    await chooseLight();await bodyRed.fill('175');
    const setHex=(label,color)=>appearanceModal.getByRole('textbox',{name:label+' HEX',exact:true}).fill(color);
    const colorGroup=appearanceModal.locator('#fk-color-group');
    assert.equal(await appearanceModal.locator('.fk-colors tbody tr:visible').count(),4);
    await setHex(ui('Header text','헤더 글자'),'#165432');
    await colorGroup.selectOption('colorInputs');
    await setHex(ui('Input background','입력칸 배경'),'#123456');
    await setHex(ui('Control border','컨트롤 테두리'),'#345678');
    await setHex(ui('Focus outline','포커스 테두리'),'#6789ab');
    await colorGroup.selectOption('colorControls');
    await setHex(ui('Button text','버튼 글자'),'#456789');
    await setHex(ui('Data pill background','데이터 필 배경'),'#56789a');
    await save.click();await appearanceModal.waitFor({state:'hidden'});
    assert.equal(await page.locator('#rail-fixture header a').evaluate(n=>getComputedStyle(n).color),'rgb(22, 84, 50)');
    const styledForm=page.locator('#rail-fixture form');
    await styledForm.evaluate(form=>{
      form.classList.add('inputFields');
      form.insertAdjacentHTML('beforeend','<button type="button">Done</button><span class="data_pill">Record</span>');
      form.querySelector('input').setAttribute('data-flowkeys-focus','');
    });
    assert.deepEqual(await styledForm.evaluate(form=>{
      const input=getComputedStyle(form.querySelector('input'));
      return [input.backgroundColor,input.borderColor,input.outlineColor,getComputedStyle(form.querySelector('button')).color,
        getComputedStyle(form.querySelector('.data_pill')).backgroundColor];
    }),['rgb(18, 52, 86)','rgb(52, 86, 120)','rgb(103, 137, 171)','rgb(69, 103, 137)','rgb(86, 120, 154)']);
    assert.equal(await page.locator('#rail-fixture form').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(175, 249, 251)');
    assert.equal(await page.locator('#rail-fixture header').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(59, 111, 217)');
    assert.equal(await page.locator('#rail-fixture header').evaluate(n=>getComputedStyle(n).borderBottomColor),'rgb(255, 94, 26)');
    assert.match(await page.locator('#rail-fixture article').evaluate(n=>getComputedStyle(n).fontFamily),/Georgia/);
    await appearanceButton.click();await appearanceModal.locator('#fk-default').click();
    await appearanceModal.waitFor({state:'hidden'});assert.equal(await panel.getAttribute('data-design'),'Floky');
    await appearanceButton.click();await chooseLight();await bodyRed.fill('175');
    await save.click();await appearanceModal.waitFor({state:'hidden'});
    await page.locator('#rail-fixture article').evaluate(n=>n.removeAttribute('data-flowkeys-card'));
    assert.equal(await page.locator('#rail-fixture header').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 192, 203)');
    console.log('PASS selected header, divider, form and insertion colors on a light canvas, and native header after deselection');

    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await appearanceButton.click();
    assert.equal(await selected.count(),1);assert.equal(await font.inputValue(),'georgia');await editSelected();assert.equal(await bodyRed.inputValue(),'175');
    await position.click();await appearanceModal.locator('#fk-panel-position').selectOption('top-left');
    await appearanceModal.locator('#fk-modal-position').selectOption('top-right');
    await save.click();await appearanceModal.waitFor({state:'hidden'});
    assert.equal(await panel.evaluate(n=>n.getBoundingClientRect().left),12);
    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await appearanceButton.click();await position.click();assert.equal(await appearanceModal.locator('#fk-panel-position').inputValue(),'top-left');
    assert.equal(await appearanceModal.evaluate(n=>Math.round(innerWidth-n.getBoundingClientRect().right)),12);
    assert.equal(await appearanceModal.evaluate(n=>Math.round(n.getBoundingClientRect().top)),12);

    await appearanceModal.locator('#fk-default').click();await appearanceModal.waitFor({state:'hidden'});
    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await appearanceButton.click();assert.equal(await selected.textContent(),'Floky');assert.equal(await font.inputValue(),'outfitInter');
    if(process.env.FK_APPEARANCE_PREVIEW) {
      await appearanceModal.screenshot({path:process.env.FK_APPEARANCE_PREVIEW});
    }
    await appearanceModal.locator('#fk-cancel').click();
    for(const [light,dark] of [['Supabase','Floky'],['Threads','Anthropic'],['Anthropic','Tailwind CSS']]) {
      const choices=[['light',light],['dark',dark]];
      for(const [mode,name] of choices) {
        await setMode(mode);await appearanceButton.click();await tile(name).click();await save.click();
        await appearanceModal.waitFor({state:'hidden'});
      }
      await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
      for(const [mode,name] of choices) {
        await setMode(mode);await appearanceButton.click();
        assert.equal(await selected.textContent(),name);
        assert.equal(await panel.getAttribute('data-design'),name);
        await editSelected();
        assert.equal(await appearanceModal.locator('.fk-sample').getAttribute('data-design'),name);
        await appearanceModal.locator('#fk-cancel').click();
      }
    }
    await appearanceButton.click();await appearanceModal.locator('#fk-default').click();
    await appearanceModal.waitFor({state:'hidden'});
    for(const mode of ['light','dark']) {
      await setMode(mode);
      assert.equal(await panel.getAttribute('data-design'),'Floky');
      assert.equal(await panel.evaluate(el=>el.style.getPropertyValue('--fk-primary')),'#00dc82');
    }
    await extWorker.evaluate(async()=>{
      const key='floky.appearanceDark',saved=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:{...saved,design:'Nuxt'},'floky.appearanceLight':{mode:'studio'}});
    });
    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    for(const [mode,name] of [['light',nativeName],['dark','Floky']]) {
      await setMode(mode);await appearanceButton.click();
      assert.equal(await selected.textContent(),name);
      assert.equal(await panel.getAttribute('data-design'),mode==='dark'?'Floky':null);
      await appearanceModal.locator('#fk-cancel').click();
    }
    console.log('PASS eight palettes, ServiceNow native styling, independent selections after reload, copy preview and Floky reset');
    await extWorker.evaluate(()=>chrome.storage.local.remove(['floky.appearanceLight','floky.appearanceDark','floky.appearancePosition']));
    await setMode('dark');
    await extWorker.evaluate(()=>chrome.storage.local.set({'floky.appearance':{font:'georgia',body:'#101112',header:'#232425',accent:'#919293'}}));
    await appearanceButton.click();assert.equal(await selected.count(),0);assert.equal(await font.inputValue(),'georgia');
    await addPalette.click();assert.equal(await bodyRed.inputValue(),'16');
    await colorGroup.selectOption('colorAccents');
    assert.equal(await appearanceModal.getByRole('spinbutton',{name:ui('Primary R','핵심 R'),exact:true}).inputValue(),'145');
    await appearanceModal.locator('#fk-cancel').click();
    await setMode('light');await appearanceButton.click();assert.equal(await selected.textContent(),'Floky');
    assert.equal(await appearanceModal.evaluate(n=>getComputedStyle(n).colorScheme),'light');await appearanceModal.locator('#fk-cancel').click();
    // Both per-mode entries must win over the old shared record on the next load.
    await appearanceButton.click();await tile('Orbital Luminous').click();await save.click();
    await appearanceModal.waitFor({state:'hidden'});
    await setMode('dark');await appearanceButton.click();
    await appearanceModal.locator('#fk-default').click();await appearanceModal.waitFor({state:'hidden'});
    for(const mode of ['dark','light']) {
      await setMode(mode);await appearanceButton.click();
      assert.equal(await selected.textContent(),'Floky');await appearanceModal.locator('#fk-cancel').click();
    }
    async function dragTo(handle,windowBox,x,y) {
      const start=await handle.boundingBox(),box=await windowBox.boundingBox();
      const px=start.x+8,py=start.y+8;
      await page.mouse.move(px,py);await page.mouse.down();
      await page.mouse.move(px+x-box.x,py+y-box.y,{steps:8});await page.mouse.up();
    }
    async function near(windowBox,x,y) {
      const box=await windowBox.boundingBox();
      assert(Math.abs(box.x-x)<2 && Math.abs(box.y-y)<2,JSON.stringify(box));
    }
    await dragTo(panel.locator('header strong'),panel,140,76);await near(panel,140,76);
    await appearanceButton.click();await position.click();
    await dragTo(appearanceModal.locator('h2'),appearanceModal,92,60);
    await near(appearanceModal,92,60);
    await page.waitForFunction(()=>document.querySelector('[data-flowkeys-panel]').shadowRoot.querySelector('#fk-modal-position').value==='dragged');
    await appearanceModal.locator('#fk-cancel').click();
    await toSidebar.press('Space');
    await dockedPanel.waitFor({state:'attached'});
    const floatingPoint=await extWorker.evaluate(async()=>(await chrome.storage.local.get('floky.panelPosition'))['floky.panelPosition']);
    const contexts=()=>extWorker.evaluate(()=>chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']}));
    assert((await contexts()).some(c=>c.documentUrl.includes('/sidepanel.html?tab=')));
    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await dockedPanel.waitFor({state:'attached'});
    const sectionBox=await panel.locator('section').boundingBox();
    assert(sectionBox.width<=1 && sectionBox.height<=1);
    const studioSession=await ctx.newCDPSession(page);
    await studioSession.send('Emulation.setUserAgentOverride',{userAgent:await page.evaluate(()=>navigator.userAgent),platform:mac?'MacIntel':'Win32'});
    for(const source of ['studio','sidebar','browser']) {
      await page.waitForFunction(width=>innerWidth<width,fullWidth);
      if(source==='studio') await page.keyboard.press(chord);
      if(source==='sidebar') await inSidePanel(nativeRoot+".querySelector('#guide').dispatchEvent(new KeyboardEvent('keydown',"+
        "{code:'KeyK',shiftKey:true,bubbles:true,composed:true,"+(mac?'metaKey':'ctrlKey')+":true}))",mac?'MacIntel':'Win32');
      if(source==='browser') await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
      await panel.waitFor({state:'detached'});
      await page.waitForFunction(width=>innerWidth===width,fullWidth);
      await page.waitForFunction(()=>!document.querySelector('[data-flowkeys-card],[data-flowkeys-insertion-row]'));
      await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
      await dockedPanel.waitFor({state:'attached'});
    }
    console.log('PASS activation shortcut turns off docked Floky from Studio, sidebar and browser action; reactivation restores it');
    await inSidePanel(nativeRoot+".querySelector('#layout').click()");
    await dockedPanel.waitFor({state:'detached'});
    const viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
    const floatingBox=await panel.boundingBox();
    await near(panel,floatingPoint.x*(viewport.width-floatingBox.width),floatingPoint.y*(viewport.height-floatingBox.height));
    console.log('PASS native side panel context, keyboard toggle, reload and floating position restore');
    await appearanceButton.click();await position.click();
    assert.equal(await appearanceModal.locator('#fk-panel-position').inputValue(),'dragged');
    assert.equal(await appearanceModal.locator('#fk-modal-position').inputValue(),'dragged');
    await near(appearanceModal,92,60);
    await page.setViewportSize({width:800,height:600});
    const rect=await appearanceModal.boundingBox();assert(rect.x>=0 && rect.y>=0 && rect.x+rect.width<=801 && rect.y+rect.height<=601);
    await appearanceModal.locator('#fk-cancel').click();
    console.log('PASS global reset with legacy colors, draggable panel and dialog, reload and viewport resize');
    const customCount=()=>extWorker.evaluate(async()=>(await chrome.storage.local.get('floky.paletteLibrary'))['floky.paletteLibrary']?.custom.length || 0);
    const existing=await customCount();
    await appearanceButton.click();await addPalette.click();
    await appearanceModal.locator('#fk-palette-name').fill('QA palette');
    await bodyHex.fill('#246');await save.click();await appearanceModal.waitFor({state:'hidden'});
    assert.equal(await customCount(),existing+1);
    await appearanceButton.click();assert.equal(await selected.innerText(),'QA palette');
    await editSelected();assert.equal(await bodyHex.inputValue(),'#224466');
    await bodyHex.fill('#135');await save.click();await appearanceModal.waitFor({state:'hidden'});
    await appearanceButton.click();await editSelected();assert.equal(await bodyHex.inputValue(),'#113355');
    for(let i=existing+1;i<10;i++) await addPalette.click();
    assert(await addPalette.isDisabled());
    await save.click();await appearanceModal.waitFor({state:'hidden'});assert.equal(await customCount(),10);
    await appearanceButton.click();assert(await addPalette.isDisabled());
    const removeTest=appearanceModal.getByRole('button',{name:ui('Remove palette · QA palette','팔레트 제거 · QA palette'),exact:true});
    await tile('QA palette').hover();await removeTest.click();assert(await addPalette.isEnabled());
    await appearanceModal.locator('#fk-cancel').click();
    await appearanceButton.click();assert(await tile('QA palette').isVisible());await removeTest.click();
    await save.click();await appearanceModal.waitFor({state:'hidden'});assert.equal(await customCount(),9);
    await appearanceButton.click();assert.equal(await tile('QA palette').count(),0);await addPalette.click();
    await extWorker.evaluate(async()=>{
      const key='floky.paletteLibrary';
      const current=await chrome.storage.local.get(key);
      await chrome.storage.local.set({[key]:{...current[key],revision:crypto.randomUUID()}});
    });
    await save.click();await appearanceModal.getByRole('alert').filter({hasText:ui(/another tab/,/다른 탭/)}).waitFor();
    assert.equal(await customCount(),9);await appearanceModal.locator('#fk-cancel').click();
    console.log('PASS direct custom palettes, editing, ten-slot limit, removal, cancellation and stale edits');
    const legacySettings={
      appearance:{font:'georgia',body:'#101112',header:'#232425',accent:'#919293'},
      appearancePosition:{panel:'top-left',modal:'center'},appearanceLight:{mode:'studio'},appearanceDark:{mode:'studio'},
      panelPosition:'bottom-left',modalPosition:'top-right',shortcuts:{duplicate:'Q'},
      paletteLibrary:{custom:[],hidden:['Quantum Lilac'],revision:'existing'}
    };
    await page.reload();
    await extWorker.evaluate(async settings=>{
      await chrome.storage.local.clear();
      await chrome.storage.local.set({...settings,'floky.panelPosition':'top-left',unrelated:'keep'});
    },legacySettings);
    await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    await appearanceButton.click();await position.click();
    assert.equal(await appearanceModal.locator('#fk-panel-position').inputValue(),'top-left');
    const migrated=await extWorker.evaluate(()=>chrome.storage.local.get(null));
    for(const [name,value] of Object.entries(legacySettings)) {
      assert(!Object.hasOwn(migrated,name),name);
      assert.deepEqual(migrated['floky.'+name],name==='panelPosition'?'top-left':value);
    }
    assert.equal(migrated.unrelated,'keep');assert.equal(migrated['floky.storageVersion'],1);
    await extWorker.evaluate(()=>chrome.storage.local.set({shortcuts:'unrelated later value'}));
    await page.reload();await dev.send('Extensions.triggerAction',{id,targetId:tabInfo.targetId});
    const reactivated=await extWorker.evaluate(()=>chrome.storage.local.get(['shortcuts','floky.shortcuts']));
    assert.deepEqual(reactivated,{shortcuts:'unrelated later value','floky.shortcuts':legacySettings.shortcuts});
    console.log('PASS one-time settings migration, prefixed values take precedence, unrelated keys survive');
    console.log('PASS paired light/dark palettes, independent settings, Studio theme over browser preference, placeholder and control contrast, legacy migration');
    console.log('PASS appearance presets, font, RGB and HEX synchronization and validation, draft cancellation, saved canvas styles, persistence and reset');
    await checkBatch(tabInfo);
    async function checkBatch(tabInfo) {
    await page.goto(fixture+'?sysId='+'a'.repeat(32));
    await page.evaluate(require('./studio-builder.test.cjs').mount,{batch:true});
    const tabs=(await dev.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos;
    const match=tabs.find(t=>t.url===page.url()) || tabInfo;
    await dev.send('Extensions.triggerAction',{id,targetId:match.targetId});
    await panel.locator('#layout').click({timeout:5000});
    await page.locator('[data-native-panel]').waitFor({state:'attached'});
    await whenDiagram(g=>g.getRootNode().querySelector('.flow-name')?.textContent==='Source');
    await inSidePanel(nativeUi+".querySelector('#diagram').click()");
    await whenDiagram(g=>g.querySelector('.fk-graph .fk-empty'));
    await checkMcp(inSidePanel,nativeUi,true);
    assert.deepEqual(errors,[]);
    }
    console.log('PASS field/value search, direct value focus, forwarding new field query, duplicate insertion deduplication, category keyboard selection and exact action insertion');
    console.log('PASS navigation, portal search, option selection, field focus return, branch cancel, nested insertion, new card focus, native Escape, teardown');
  } finally {await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});



