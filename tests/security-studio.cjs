// Build scripts/enterprise.py with the example origins first. All traffic stays in fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
const analyze = vm.runInNewContext(require('../enterprise/servicenow/server-source.cjs')('analyzer.js')+'\nanalyzeFlokySecurity');
const {instances} = require('../scripts/enterprise.example.json');
const flow = '1'.repeat(32);
const locale = process.env.FK_LOCALE || 'ko';
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function wait(fn, description) {
  const end = Date.now()+9000;
  for (;;) {
    const result = await fn();
    if (result) return result;
    if (Date.now()>end) throw Error('Timeout: '+description);
    await delay(120);
  }
}
function project(role,revision,fixed) {
  const actions = {}, steps = [];
  function add(model,values={},parent='') {
    const order = steps.length+1, definition = String(order).padStart(32,'0');
    actions[definition] = model;
    steps.push({order,definition,id:'step_'+order,parent,type:['if','else'].includes(model.kind)?'logic':'action',
      inputs:Object.entries(values).map(([name,value])=>({name,value}))});
  }
  add({kind:'lookup',table:'table',output:'record'},{table:'private_table'});
  add({kind:'transform',values:['input'],output:'out'},{input:'{{step_1.record.private_field}}'});
  add({kind:'if'});
  add({kind:'http',values:['body'],targets:['url']},{url:'https://private.example/path',
    body:fixed ? '{{trigger.current.number}}' : '{{step_2.out}}'},'step_3');
  add({kind:'email',values:['body'],targets:['to']},{to:'user@internal.example',body:'{{trigger.current.number}}'},'step_3');
  add({kind:'else'});
  add({kind:'script'}, {}, 'step_6');
  const policy = {revision,actions,fields:{'private_table.private_field':'contact','task.number':'identifier'},
    hosts:{'private.example':'partner','internal.example':'internal'},
    rules:[{category:'contact',channel:'http',destination:'partner',masked:false,decision:'deny'},
      {category:'identifier',channel:'email',destination:'internal',masked:false,decision:'allow'},
      {category:'identifier',channel:'http',destination:'partner',masked:false,decision:'allow'}]};
  return analyze({flow,trigger:{table:'task'},steps},policy,role);
}

(async () => {
  const ctx = await chromium.launchPersistentContext('',{
    channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true,locale,viewport:null,offline:true,
    args:['--window-size=1280,900','--lang='+locale,'--enable-unsafe-extension-debugging',
      '--disable-background-networking','--disable-quic','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>'],ignoreDefaultArgs:['--disable-extensions']
  });
  try {
    const dev = await ctx.browser().newBrowserCDPSession();
    const dist = process.env.FK_SECURITY_DIST || path.resolve(__dirname,'../dist');
    const {id} = await dev.send('Extensions.loadUnpacked',{path:path.resolve(dist,'floky-enterprise')});
    if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
    let role = 'user', revision = 1, error = 0, corrupt = false, calls = 0, pause = false, fixed = false;
    const unexpected = [], requests = [];
    await ctx.route('**/*',async route => {
      const req = route.request(), url = new URL(req.url()), instance = instances.find(i=>i.origin===url.origin);
      if (req.isNavigationRequest()) {
        const shell = url.pathname.startsWith('/now/workflow-studio/');
        const body = shell ? '<iframe src="/editor#/flow-designer/'+flow+'"></iframe>'
          : '<script>window.g_ck="mock-csrf";</script><main id="app-floweditor"><section class="trigger-section">private_value</section><button aria-label="Save">Save</button></main>';
        return route.fulfill({contentType:'text/html',body});
      }
      if (!instance || url.pathname !== instance.endpoint+'/'+flow || url.search || req.method()!=='GET') {
        unexpected.push(url.href); return route.abort();
      }
      calls++; requests.push(req);
      const result = project(role,revision,fixed);
      if (corrupt) result.note = 'private_value';
      if (pause) await delay(900);
      await route.fulfill({status:error || 200,contentType:'application/json',
        headers:{'X-Floky-Projection':'1','Cache-Control':'no-store'},body:JSON.stringify(error ? {message:'private_error'} : {result})});
    });
    const page = await ctx.newPage();
    const open = async url => {
      await page.goto(url);
      const {targetInfos} = await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
      const tab = targetInfos.find(t=>t.url.startsWith(url.split('#')[0]));
      assert(tab,'matching Studio tab');
      await dev.send('Extensions.triggerAction',{id,targetId:tab.targetId});
    };
    await open(instances[0].origin+'/now/workflow-studio/builder/flow/'+flow);
    const target = await wait(async () => (await dev.send('Target.getTargets')).targetInfos.find(t=>
      t.url === 'chrome-extension://'+id+'/security-panel.html'),'native side panel');
    const {sessionId} = await dev.send('Target.attachToTarget',{targetId:target.targetId});
    let seq = 0;
    async function send(method,params) {
      const id = ++seq;
      let receive, timer;
      const reply = new Promise((resolve,reject)=>{
        timer = setTimeout(()=>reject(Error('CDP timeout')),5000);
        receive = e => {
          if (e.sessionId!==sessionId) return;
          const data = JSON.parse(e.message);
          if (data.id===id) resolve(data);
        };
        dev.on('Target.receivedMessageFromTarget',receive);
      });
      try {
        await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
        const {result,error} = await reply;
        assert(!error && !result.exceptionDetails,JSON.stringify(error || result.exceptionDetails));
        return result;
      } finally { clearTimeout(timer); dev.off('Target.receivedMessageFromTarget',receive); }
    }
    const evaluate = async expression => (await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})).result.value;
    const has = selector => evaluate('!!document.querySelector('+JSON.stringify(selector)+')');
    const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    const until = selector => wait(()=>has(selector),selector);
    const capture = async name => {
      if (process.env.FK_CAPTURE) {
        const {data} = await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(process.env.FK_CAPTURE,'security-'+name+'.png'),Buffer.from(data,'base64'));
      }
    };
    const text = () => evaluate('document.body.innerText');
    try {
      await until('#step-4[data-review-mark=target]');
      await until('.fk-data-wire[d]');
      assert(await has('#step-1[data-review-mark=source]'));
      assert(await has('#step-2[data-review-mark=via]'));
      assert(await has('.fk-false #step-7 .unknown'));
      assert(!(await has('aside button')));
      assert.match(await text(),/On-premise/);
      assert.doesNotMatch(await text(),/private_|\.example|mock-csrf/);
      await capture('user');
      if (process.env.FK_CAPTURE) {
        await send('Emulation.setDeviceMetricsOverride',{width:1000,height:840,deviceScaleFactor:1,mobile:false});
        await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
        await delay(200);
        await capture('user-wide');
        await send('Emulation.clearDeviceMetricsOverride');
      }
      await click('summary'); await until('details[open]');
      await click('.cycle'); await until('#step-7[data-review-mark=target]');
      await click('#check'); await until('.plain');
      // A trusted save signal triggers a new read even while overlays are hidden.
      const save = page.frameLocator('iframe').getByRole('button');
      fixed = true;
      await save.click();
      // Sample one settled render. Two reads could combine the old unknown
      // badge with an empty toolbar while the saved design is loading.
      await until('#check:enabled #counts:not(:has(.deny)) .unknown');
      assert(await has('.plain'));
      await click('#check'); await until('#step-7[data-review-mark=target]');
      assert(!(await has('.review-row')));
      role = 'reviewer'; revision = 2; fixed = false;
      await save.click();
      await until('.review-row');
      assert(await has('.review-item.allow'));
      await click('.review-item.unknown button');
      await until('#step-7[data-review-mark=target]');
      await capture('reviewer');
      if (process.env.FK_CAPTURE) {
        await send('Emulation.setDeviceMetricsOverride',{width:1000,height:840,deviceScaleFactor:1,mobile:false});
        await delay(200);
        await capture('reviewer-wide');
        await send('Emulation.clearDeviceMetricsOverride');
      }
      await click('.tabs button:last-child');
      await until('.rule');
      await click('.rule summary');
      await until('.rule details[open] .proposal');
      assert(await has('#counts .deny'));
      assert.match(await text(),/v2/);
      assert.doesNotMatch(await text(),/private_|\.example|mock-csrf/);
      role = 'user'; pause = true;
      let before = calls;
      await click('#refresh'); await wait(()=>calls>before,'delayed role downgrade');
      assert(await has('#refresh:disabled'));
      assert(!(await has('aside button,.review-row,.rule,.fk-node')));
      assert.equal(await evaluate('document.querySelector("#role").textContent'),'');
      await click('#refresh'); // An in-flight downgrade cannot be discarded by a second click.
      await until('.issue');
      assert.equal(calls,before+1);
      assert(!(await has('aside button,.rule')));
      pause = false;
      error = 403;
      await click('#refresh'); await until('#empty:not([hidden])');
      await wait(()=>has('#refresh:enabled'),'denial handled');
      assert(!(await has('.fk-node')));
      error = 0; corrupt = true;
      before = calls;
      await click('#refresh'); await wait(()=>calls>before,'malformed projection');
      await wait(async()=>!(await has('[aria-busy]')),'projection discarded');
      assert(!(await has('.fk-node')));
      assert.doesNotMatch(await text(),/private_/);
      corrupt = false;
      console.log('PASS A · iframe, trace, branches, suggestions, automatic save refresh, server roles, ACL and projection rejection');
      await page.goto(instances[1].origin+'/editor#/flow-designer/'+flow);
      // Re-grant activeTab after cross-origin navigation.
      const {targetInfos} = await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
      const tab = targetInfos.find(t=>t.url.startsWith(instances[1].origin));
      await dev.send('Extensions.triggerAction',{id,targetId:tab.targetId});
      await until('.issue');
      assert.match(await text(),/SaaS/);
      role = 'reviewer'; pause = true; before = calls;
      await click('#refresh'); await wait(()=>calls>before,'request pending');
      await page.goto('https://not-approved.example/editor#/flow-designer/'+flow);
      await until('#empty:not([hidden])'); await delay(1200);
      assert(!(await has('aside button,.fk-node')));
      assert.equal(calls,before+1);
      assert.deepEqual(unexpected,[]);
      for (const req of requests) {
        assert.equal(req.headers()['x-usertoken'],'mock-csrf');
        assert.equal(req.headers().referer,undefined);
        assert.equal(req.postData(),null);
      }
      console.log('PASS B · standalone, navigation while pending, no unapproved API calls, same-origin GET only');
    } catch (err) {
      console.error('Synthetic panel state',calls,await text().catch(()=>null));
      throw err;
    }
  } finally { await ctx.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
