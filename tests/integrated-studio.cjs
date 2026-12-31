// python scripts/integrated.py --config scripts/enterprise.example.json --output dist/integrated-test
// node tests/integrated-studio.cjs
// Only the synthetic package is accepted. Chromium runs offline with a new temporary profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
const folder = path.resolve(process.env.FK_EXTENSION || path.join(__dirname,'../dist/integrated-test/floky'));
const {instances} = require('../scripts/enterprise.example.json');
const flow = '1'.repeat(32), denied = '2'.repeat(32), account = '3'.repeat(32);
const marker = 'private-editor-marker';
const editor = id => '<!doctype html><style>iframe{width:100%;height:800px}</style>' +
  '<iframe src="/editor#/flow-designer/' + id + '"></iframe>';
const content = '<!doctype html><title>Incident routing</title><script>window.g_ck="mock-csrf";</script>' +
  '<main id="app-floweditor"><section class="trigger-section">' +
  '<article class="componentInstance" data-step-id="1" aria-label="Record created" tabindex="0">Record created' +
  '<button role="combobox" aria-label="Priority">Priority</button></article></section>' +
  '<section class="actionContainer"><button aria-label="Add an action after Record created">+</button>' +
  '<article class="componentInstance instance-type-action" data-step-id="2" tabindex="0">' +
  '<a href="#" id="flow_action_0_expand_form" aria-label="Expand Action 1 - Send Email">Send Email</a>' +
  '<input aria-label="Short description" value="' + marker + '"></article>' +
  '<article class="componentInstance instance-type-subflow" data-step-id="3" tabindex="0">' +
  '<a href="#" id="flow_action_1_expand_form" aria-label="Expand Subflow 2 - OVH HOODI Intake">OVH HOODI Intake</a>' +
  '</article></section></main><button aria-label="Save">Save</button>';

function projection(role) {
  const mail = {category:'contact',channel:'email',destination:'partner',masked:false};
  return {result:{version:1,flow,revision:3,role,
    steps:[['trigger',null],['email',null],['subflow',null],['lookup',2]].map(([kind,parent],id)=>({id,kind,parent})),
    findings:[{...mail,source:0,via:[],sink:1,status:'deny',reason:'policy',bindings:[[1,1]]},
      {source:0,via:[2],sink:3,status:'review',reason:'input',channel:'lookup',
        category:'identifier',destination:'internal',masked:false}],
    rules:role==='reviewer' ? [{...mail,decision:'deny'}] : []
  }};
}

async function wait(check, label) {
  const end = Date.now() + 12000;
  while (Date.now()<end) {
    const result = await check();
    if (result) return result;
    await delay(75);
  }
  throw Error('Timed out waiting for ' + label);
}

// Browser-owned side panels aren't exposed by Playwright's pages() collection.
async function panelSession(dev, id, page, environment) {
  const tabs = (await dev.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos;
  const targetId = tabs.find(t=>t.url===page.url())?.targetId;
  assert(targetId);
  await dev.send('Extensions.triggerAction',{id,targetId});
  const target = await wait(async() => (await dev.send('Target.getTargets')).targetInfos.find(t =>
    t.url.startsWith('chrome-extension://'+id+'/sidepanel.html?tab=')), 'native Floky side panel');
  const {sessionId} = await dev.send('Target.attachToTarget',{targetId:target.targetId});
  let seq = 0;
  async function send(method,params) {
    const n = ++seq;
    let listener, timer;
    const reply = new Promise((resolve,reject)=>{
      timer = setTimeout(()=>reject(Error('Panel timeout: '+method)),6000);
      listener = e=>{
        if (e.sessionId!==sessionId) return;
        const data = JSON.parse(e.message);
        if (data.id===n) resolve(data);
      };
      dev.on('Target.receivedMessageFromTarget',listener);
    });
    try {
      await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:n,method,params})});
      const {result,error} = await reply;
      assert(!error && !result?.exceptionDetails,JSON.stringify(error || result?.exceptionDetails));
      return result;
    } finally {
      clearTimeout(timer);
      dev.off('Target.receivedMessageFromTarget',listener);
    }
  }
  async function read(test) {
    const expression = '(()=>{const root=document.querySelector("main")?.shadowRoot;if(!root)return false;' +
      'const q=s=>root.querySelector(s), frame=q("#fk-security-view"), doc=frame?.contentDocument,' +
      'sec=s=>doc?.querySelector(s), visible=e=>!!e?.checkVisibility({visibilityProperty:true})&&e.offsetWidth>0;' +
      'return ('+test+')})()';
    return (await send('Runtime.evaluate',{expression,returnByValue:true,userGesture:true})).result.value;
  }
  const until = test=>wait(()=>read(test),test);
  async function click(selector, child=false) {
    const get = (child?'sec':'q')+'('+JSON.stringify(selector)+')';
    await until('visible('+get+')&&!'+get+'.disabled');
    await read(get+'.click()');
  }
  async function capture(label) {
    if (!process.env.FK_CAPTURE) return;
    await delay(150);
    const {data} = await send('Page.captureScreenshot',{format:'png'});
    const prefix = environment==='A' ? 'integrated-a-' : 'integrated-';
    fs.writeFileSync(path.join(process.env.FK_CAPTURE,prefix+label+'.png'),Buffer.from(data,'base64'));
  }
  return {read,until,click,capture,detach:()=>dev.send('Target.detachFromTarget',{sessionId})};
}

async function run(instance) {
  const builder = id => instance.origin + '/now/workflow-studio/builder/flow/' + id;
  console.log('Integrated Studio',instance.environment);
  const ctx = await chromium.launchPersistentContext('',{
    channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true,locale:'ko',viewport:null,offline:true,
    args:['--window-size=1360,940','--lang=ko','--enable-unsafe-extension-debugging',
      '--disable-background-networking','--disable-quic','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>'],ignoreDefaultArgs:['--disable-extensions']
  });
  try {
    const dev = await ctx.browser().newBrowserCDPSession();
    const {id} = await dev.send('Extensions.loadUnpacked',{path:folder});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    await worker.evaluate(()=>chrome.storage.local.get(null));
    let role='user', admin=false, hold, verify=false;
    const requests=[], unexpected=[];
    await ctx.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.protocol==='chrome-extension:' && url.hostname===id &&
         /^\/(?:icons\/floky-48\.png|fonts\/[\w.-]+\.(?:ttf|woff2))$/.test(url.pathname)) return route.continue();
      if (url.origin===instance.origin && req.method()==='GET' && req.postData()===null) {
        if(req.isNavigationRequest() && url.pathname==='/editor') return route.fulfill({contentType:'text/html',body:content});
        for (const key of [flow,denied]) {
          if(req.isNavigationRequest() && url.href===builder(key)) return route.fulfill({contentType:'text/html',body:editor(key)});
          if(url.href===instance.origin+instance.endpoint+'/'+key) {
            const allowed = key===flow && role!==null;
            const json = allowed ? projection(role) : {};
            requests.push({key,role,headers:req.headers(),allowed});
            if (hold) await hold.promise;
            return route.fulfill({json,status:allowed?200:403,
              headers:{'X-Floky-Projection':'1','Cache-Control':'no-store'}});
          }
        }
        if(url.pathname==='/api/now/ui/user/current_user')
          return route.fulfill({json:{result:{user_sys_id:account}}});
        if(url.pathname==='/api/now/table/sys_user_has_role' &&
           url.searchParams.get('sysparm_query')==='user='+account+'^role.name=admin^state=active')
          return route.fulfill({json:{result:admin?[{user:account,'role.name':'admin',state:'active'}]:[]}});
        // The existing Verify tool may request saved components only after its own button is used.
        if(verify && url.pathname==='/api/now/table/sys_hub_flow_component' &&
            url.searchParams.get('sysparm_query')==='flow='+flow+'^ORDERBYsys_id')
          return route.fulfill({status:403,json:{}});
      }
      unexpected.push(url.protocol+'//'+url.host+url.pathname);
      await route.abort();
    });
    const page=await ctx.newPage();
    await page.goto(builder(flow));
    const {until,click,read,capture,detach}=await panelSession(dev,id,page,instance.environment).catch(async err=>{
      console.error('Synthetic toolbar',await worker.evaluate(async()=>{
        const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
        return [tab.url,await chrome.sidePanel.getOptions({tabId:tab.id}),await chrome.action.getTitle({tabId:tab.id}),
          await chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']})];
      }));
      throw err;
    });
    async function checkToolbar(shown) {
      assert.equal(await read('!!q("#fk-workspaces,header #fk-security")'),false);
      assert.equal(await read('visible(q("header #diagram"))&&visible(q("header #fk-flow-review"))'),true);
      assert.equal(await read('visible(q("#fk-diagram .fk-view-controls #fk-security"))'),shown);
      if (shown) {
        assert.equal(await read('visible(q(".fk-field-tools"))'),false);
        assert.equal(await read('q(".fk-diagram-bar #fk-subflow-refresh svg").getBoundingClientRect().width>0'),true);
        assert.equal(await read('q("#fk-subflow-refresh").innerText.trim()'),'');
        assert.equal(await read('!!q("#fk-subflow-refresh").getAttribute("aria-label")'),true);
        assert.equal(await read('q(".fk-diagram-bar").getBoundingClientRect().bottom<=q(".fk-diagram-scroll").getBoundingClientRect().top'),true);
        assert.equal(await read('q(".fk-diagram-bar").scrollWidth<=q(".fk-diagram-bar").clientWidth+1'),true);
        assert.equal(await read('q("#fk-security").textContent===q("#fk-security span").textContent'),true);
        assert.match(await read('q("#fk-security").getAttribute("aria-label")'),/^Security Check/);
        assert.equal(await read('q("#fk-security svg").getBoundingClientRect().width > 0'),true);
        assert.equal(await read('q("#fk-security").offsetWidth'),await read('q(".fk-view-controls .fk-key-toggle").offsetWidth'));
      }
    }
    async function selectSubflow() {
      await click('[data-fk-finding="3"]',true);
      await until('!!q(".fk-node.fk-trigger[data-fk-path=source]")&&!!q(".fk-node.fk-subflow:is([data-fk-path=sink],[data-fk-path=via])")');
      assert.equal(await read('!!q(".fk-node.fk-action[data-fk-path]")'),false);
      assert.equal(await read('visible(q(".fk-diagram-scroll .fk-graph"))&&!sec(".fk-node,.fk-graph")'),true);
      assert.equal(await read('visible(sec(".transfer-evidence"))'),true);
    }
    try {
      await until('visible(q("#diagram"))&&!q("#diagram").disabled&&visible(q("#fk-flow-review"))');
      await checkToolbar(false);
      await click('#diagram');
      await until('visible(q("#fk-security"))&&visible(q(".fk-node.fk-action[data-fk-security=deny]"))');
      await checkToolbar(true);
      assert.equal(await read('visible(frame)'),false);
      assert.equal(await read('q(".fk-node.fk-action .fk-node-title").textContent'),'Send Email');
      assert.equal(await read('q(".fk-node.fk-subflow .fk-node-title").textContent'),'OVH HOODI Intake');
      assert.match(await read('q(".fk-node.fk-subflow").dataset.fkSecurity'),/^(review|lookup|unknown)$/);
      assert.equal(await read('q("#fk-security span").textContent'),'1');
      assert.equal(await read('visible(q("#fk-bottleneck"))'),false);
      await capture('toolbar');
      await click('#fk-security');
      await until('visible(frame)&&visible(sec(".issue"))&&visible(sec(".transfer-evidence"))');
      assert.equal(await read('visible(q(".fk-diagram-scroll .fk-graph"))'),true);
      assert.equal(await read('!!sec(".fk-node,.fk-graph")'),false);
      assert.match(await read('sec("#role").textContent'),instance.environment==='A'?/On-premise/:/SaaS/);
      assert.equal(await read('!!sec(".tabs button,.review-row,.rule")'),false);
      assert.match(await read('sec(".finding-row .mail-binding").innerText'),/Caller.*Email.*Send Email.*Body.*협력사/s);
      assert.equal(await read('!!q(".fk-properties")'),false);
      assert.doesNotMatch(await read('doc.body.innerText'),/private-editor-marker|mock-csrf/);
      await selectSubflow();
      await capture('subflow');
      await click('[data-fk-finding="1"]',true);
      await until('!!q(".fk-node.fk-trigger[data-fk-path=source]")&&!!q(".fk-node.fk-action[data-fk-path=sink]")');
      assert.equal(await read('!!q(".fk-node.fk-subflow[data-fk-path]")'),false);
      await capture('user');
      await click('#fk-security');
      await until('!visible(frame)&&visible(q(".fk-diagram-scroll .fk-graph"))');
      await checkToolbar(true);
      console.log('PASS Diagram toolbar, automatic badges and evidence beside a single native graph');

      role='reviewer';
      await click('#fk-security');
      await until('!!sec(".review-row")');
      assert.match(await read('sec(".review-row .mail-binding").innerText'),/Caller.*Email.*Send Email.*Body.*협력사/s);
      await capture('reviewer-binding');
      assert.equal(await read('visible(q("#fk-bottleneck"))'),false);
      await selectSubflow();
      await click('.tabs button:last-child',true);
      await until('!!sec(".rule summary")');
      await click('.rule summary',true);
      await until('!!sec(".rule details[open] .proposal")');
      await capture('reviewer');
      role='user';
      hold=Promise.withResolvers();
      const before=requests.length;
      await click('#refresh',true);
      await wait(()=>requests.length>before,'delayed downgrade');
      assert.equal(await read('!!sec(".rule,.review-row")'),false);
      hold.resolve(); hold=null;
      await until('!!sec(".issue")&&!sec(".tabs button,.review-row,.rule")');
      console.log('PASS reviewer preview and removal of policy before delayed downgrade');

      role=null;
      await click('#refresh',true);
      await wait(()=>requests.some(r=>r.key===flow&&!r.allowed),'403 for a revoked role');
      await until('!visible(q("#fk-security"))&&!visible(frame)&&!visible(q("#fk-bottleneck"))');
      assert.equal(await read('!!sec(".rule,.review-row,.transfer-evidence,[data-fk-finding]")'),false);
      await until('visible(q(".fk-diagram-scroll .fk-graph"))&&!q(".fk-node:is([data-fk-security],[data-fk-path])")');
      await checkToolbar(false);
      await capture('revoked');
      verify=true;
      await click('#fk-flow-review');
      await until('visible(q(".fk-review"))');
      await checkToolbar(false);
      await click('#diagram');
      await until('visible(q(".fk-diagram-scroll .fk-graph"))');
      console.log('PASS 403 clears the evidence and badges while Diagram and Verify stay usable');

      // A visible reviewer result must disappear even while the *next* draft's
      // authorization response is still pending.
      role='reviewer';
      await page.reload();
      await click('#fk-security');
      await until('visible(frame)&&!!sec(".review-row")');
      role=null;
      admin=true;
      hold=Promise.withResolvers();
      await page.goto(builder(denied));
      await wait(()=>requests.some(r=>r.key===denied&&!r.allowed),'403 for a different draft');
      await until('!visible(q("#fk-security"))&&!visible(frame)&&visible(q("#panel-content"))');
      assert.equal(await read('!!sec(".rule,.review-row,.transfer-evidence,[data-fk-finding]")'),false);
      assert.equal(await read('!!q(".fk-node:is([data-fk-security],[data-fk-path])")'),false);
      hold.resolve(); hold=null;
      console.log('PASS no stale reviewer content while switching to an unauthorized draft');
      if(instance.environment==='B') {
        await until('visible(q("#fk-bottleneck"))');
        await capture('admin');
        await click('#fk-bottleneck');
        await until('visible(q("#fk-bottleneck-panel .bn-search"))');
        assert.equal(await read('visible(q("#fk-security"))'),false);
        console.log('PASS admin-only bottleneck without app access and no stale security view');
      } else assert.equal(await read('visible(q("#fk-bottleneck"))'),false);
      assert.deepEqual(unexpected,[]);
      for(const r of requests) {
        assert.equal(r.headers['x-usertoken'],'mock-csrf');
        assert.equal(r.headers['x-floky-bindings'],'1');
        assert.equal(r.headers.referer,undefined);
        assert(!JSON.stringify(r.headers).includes(marker));
      }
      console.log('PASS isolated projection GETs ('+requests.length+'), no unexpected network traffic');
    } catch(e) {
      console.error('Synthetic panel',await read('({header:root.querySelector("header")?.innerText,security:visible(q("#fk-security")),iframe:visible(frame),'+
        'nodes:Array.from(root.querySelectorAll(".fk-node"),n=>[n.className,n.dataset.fkSecurity,n.dataset.fkPath]),text:doc?.body?.innerText.slice(0,200)})').catch(()=>null),
        {projections:requests.length,unexpected});
      throw e;
    } finally {hold?.resolve();await detach();}
  } finally {await ctx.close();}
}

(async()=>{
  const config = fs.readFileSync(path.join(folder,'security-config.js'),'utf8');
  assert.deepEqual(JSON.parse(config.split('=').slice(1).join('=').trim().replace(/;$/,'')),{instances});
  for (const instance of instances) await run(instance);
})().catch(e=>{console.error(e);process.exitCode=1;});
