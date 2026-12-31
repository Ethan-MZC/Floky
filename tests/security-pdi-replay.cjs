// node tests/security-pdi-replay.cjs user.json reviewer.json
// node tests/security-pdi-replay.cjs --synthetic
// node tests/security-pdi-replay.cjs --synthetic-ovh
// node tests/security-pdi-replay.cjs --synthetic-return
// node tests/security-pdi-replay.cjs --synthetic-action
// node tests/security-pdi-replay.cjs --synthetic-pill
// node tests/security-pdi-replay.cjs --synthetic-dlp
// node tests/security-pdi-replay.cjs --blockchain=treasury  (or fork, release)
// node tests/security-pdi-replay.cjs --check-pair [--expect-trace] user.json reviewer.json
// Pair mode needs only Node. --expect-trace implies --check-pair and requires a classified
// argument path through a Subflow to a nested sink. Expanded child steps alone do not qualify.
// Each input must be {result: ...} with its Flow ID replaced by 32 ones. Never use a HAR,
// session, credentials, raw records or a live URL. Files stay local and are never printed.
// This exercises the installed UI against offline HTTP fixtures. It cannot verify provenance,
// real account permissions, server analysis, live traffic, or whether the two source IDs matched.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {randomBytes} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');

// Optional subdirectory under dist/pdi-qa for a specific build under test.
const build = process.env.FK_PDI_BUILD || '';
if (build && !/^[a-z0-9_-]{1,32}$/i.test(build)) throw Error('Invalid local build name');
const dist = process.env.FK_SECURITY_DIST || path.resolve(__dirname,'../dist/pdi-qa',build);
const dir = path.resolve(dist,'floky-enterprise');
const flow = '1'.repeat(32);
const argv = process.argv.slice(2);
const returned = argv.includes('--synthetic-return');
const custom = argv.includes('--synthetic-action');
const pill = argv.includes('--synthetic-pill');
const dlp = argv.includes('--synthetic-dlp');
const ovh = dlp || pill || custom || returned || argv.includes('--synthetic-ovh');
const blockchain = argv.find(arg=>/^--blockchain=(treasury|fork|release)$/.test(arg));
const synthetic = !!blockchain || ovh || argv.includes('--synthetic');
const expectTrace = argv.includes('--expect-trace');
const checkPair = expectTrace || argv.includes('--check-pair');
const args = argv.filter(arg=>![blockchain,'--synthetic','--synthetic-ovh','--synthetic-return','--synthetic-action','--synthetic-pill','--synthetic-dlp','--expect-trace','--check-pair'].includes(arg));
const marker = 'FIXTURE_'+randomBytes(18).toString('hex');
const secret = 'MOCK_'+randomBytes(18).toString('hex');
const tainted = text=>text.includes(marker) || text.includes(secret);
const read = name=>fs.readFileSync(path.join(dir,name),'utf8');
let phase = 'local package and input validation';
const faults = new Set();
function requireCheck(ok,code) {
  if (!ok) { faults.add(code); throw Error(code); }
}
async function wait(test,code) {
  const end = Date.now()+9000;
  while (Date.now()<end) {
    const value = await test();
    if (value) return value;
    await new Promise(resolve=>setTimeout(resolve,80));
  }
  requireCheck(false,code);
}

function example(role) {
  if (blockchain) {
    requireCheck(!ovh && !argv.includes('--synthetic'),'choose one synthetic case');
    const {designs,basePolicy,defaults,policyFor,project}=require('../docs/examples/blockchain/security.cjs');
    const design=designs.find(d=>'--blockchain='+d.flow.key===blockchain);
    const result=project(design.saved,policyFor(designs,basePolicy,defaults,1),role);
    requireCheck(result.findings.every(f=>f.status!=='unknown') &&
      new Set(result.findings.filter(f=>f.status==='deny').map(f=>f.sink)).size*2>=result.steps.length,
      'blockchain baseline');
    return {result:{...result,flow}};
  }
  if (ovh) {
    const {fixture,extendedFixture,execute}=require('./security-ovh.test.cjs');
    const f=dlp ? require('./security-local-analysis.test.cjs').advancedFixture('combined',secret) :
      pill ? require('./security-pill.test.cjs').pillFixture('classified') :
      custom ? require('./security-custom.test.cjs').customFixture('log') : returned ? extendedFixture() : fixture();
    const {status,result}=execute(f,role,require('../enterprise/servicenow/build.cjs')('x_floky',f.inventory));
    requireCheck(status===200 && result.role===role,'synthetic OVH analysis');
    if (dlp) requireCheck(!tainted(JSON.stringify(result)) &&
      result.findings.some(x=>x.sink===1 && x.category==='credential' && x.reason==='dlp' && x.status==='deny') &&
      result.findings.some(x=>x.sink===10 && x.channel==='log' && x.source===0 && x.via[0]===2 && x.status==='deny'),
      'local literal or script evidence');
    if (pill) requireCheck(result.findings.some(f=>f.source===3 && f.sink===4 && !f.via.length &&
      f.channel==='lookup' && f.category==='identifier' && f.reason==='input' && f.status==='review'),
      'missing direct lookup input');
    return {result:{...result,flow}};
  }
  const blocked = {category:'contact',channel:'log',destination:'internal',masked:false};
  const allowed = {category:'identifier',channel:'http',destination:'partner',masked:false};
  return {result:{version:1,flow,revision:8,role,
    steps:[['trigger',null],['subflow',null],['subflow',1],['log',2],['subflow',null],['http',1]]
      .map(([kind,parent],id)=>({kind,parent,id})),
    findings:[
      {...blocked,source:0,via:[1,2],sink:3,status:'deny',reason:'policy'},
      {category:'unknown',channel:'unknown',destination:'unknown',masked:false,
        source:null,via:[],sink:4,status:'unknown',reason:'unsupported'},
      {...allowed,source:0,via:[1],sink:5,status:'allow',reason:'policy'}
    ],
    rules:role==='reviewer'?[{...blocked,decision:'deny'},{...allowed,decision:'allow'}]:[]
  }};
}

function inputs() {
  requireCheck(synthetic ? !args.length : args.length===2 && args.every(arg=>!arg.startsWith('--')),
    'provide user.json reviewer.json or explicit --synthetic');
  const source = checkPair ? fs.readFileSync(require.resolve('../extension/security-model.js'),'utf8') :
    read('security-model.js');
  const schema = vm.runInNewContext(source+'\nglobalThis.flokySecurityModel',
    {},{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
  return ['user','reviewer'].map((role,index)=>{
    let payload;
    if (synthetic) payload=example(role);
    else {
      const stat = fs.lstatSync(args[index]);
      requireCheck(stat.isFile() && stat.size<=524288,'expected a bounded local JSON file');
      payload=JSON.parse(fs.readFileSync(args[index],'utf8').replace(/^\uFEFF/,''));
    }
    const model = schema.parse(payload,flow);
    requireCheck(model && model.role===role && model.flow===flow,'rejected input format, role or identifier');
    return model;
  });
}

function pairSummary([user,reviewer]) {
  // The analyzer projects identical findings including allow for both roles.
  // Only the panel filters allowed paths out of a user's issue list.
  for (const key of ['version','flow','revision','steps','findings']) {
    requireCheck(isDeepStrictEqual(user[key],reviewer[key]),'paired '+key+' mismatch');
  }
  const {steps,findings,revision}=user;
  const ancestors=steps.map(()=>[]);
  for (const {id,parent} of steps) {
    if (parent!==null) ancestors[id]=[...ancestors[parent],parent];
  }
  const callsAt=id=>ancestors[id].filter(i=>steps[i].kind==='subflow');
  const summary={
    revision,steps:steps.length,subflowCalls:steps.filter(s=>s.kind==='subflow').length,
    nestedSteps:steps.filter(s=>callsAt(s.id).length).length,
    rules:{user:user.rules.length,reviewer:reviewer.rules.length},
    findings:findings.length,decisions:{allow:0,deny:0,review:0,unknown:0},
    unknownReasons:{},missingSource:0,argumentPaths:0,classifiedArgumentPaths:0,
    lookupInputs:0,lookupArgumentPaths:0,maxArgumentDepth:0
  };
  for (const f of findings) {
    summary.decisions[f.status]++;
    if (f.channel==='lookup') summary.lookupInputs++;
    if (f.status==='unknown') summary.unknownReasons[f.reason]=(summary.unknownReasons[f.reason]||0)+1;
    if (f.source===null) { summary.missingSource++; continue; }
    const calls=f.via.filter(id=>steps[id].kind==='subflow');
    const customLog=steps[f.sink].kind==='custom' && f.channel==='log';
    if (!calls.length || !['trigger','lookup'].includes(steps[f.source].kind) ||
        f.channel==='unknown' || (!customLog && steps[f.sink].kind!==f.channel)) continue;
    // A child lookup starts inside its own call. Require only the boundaries crossed
    // after that source, in invocation order, never a similarly shaped sibling call.
    const stack=callsAt(f.source);
    for (const id of f.via) {
      requireCheck(isDeepStrictEqual(callsAt(id),stack),'invalid argument ancestry');
      if (steps[id].kind==='subflow') stack.push(id);
      else if (steps[id].kind==='assign_outputs') requireCheck(stack.pop(),'return outside a Subflow');
      else requireCheck(['transform','set_variables','custom','loop'].includes(steps[id].kind),'invalid intermediate step');
    }
    requireCheck(isDeepStrictEqual(callsAt(f.sink),stack),'invalid argument sink ancestry');
    summary.argumentPaths++;
    if (f.channel==='lookup') summary.lookupArgumentPaths++;
    if (f.status!=='unknown' && f.category!=='unknown') summary.classifiedArgumentPaths++;
    summary.maxArgumentDepth=Math.max(summary.maxArgumentDepth,calls.length);
  }
  summary.unknownSteps=new Set(findings.filter(f=>f.status==='unknown').map(f=>f.sink)).size;
  summary.unknownReasonTypes=Object.keys(summary.unknownReasons).length;
  return summary;
}

async function attach(dev,targetId,isPanel) {
  const {sessionId} = await dev.send('Target.attachToTarget',{targetId});
  const pending = new Map();
  let serial=0;
  dev.on('Target.receivedMessageFromTarget',event=>{
    if (event.sessionId!==sessionId) return;
    const msg=JSON.parse(event.message);
    if (msg.id) return pending.get(msg.id)?.(msg);
    if (msg.method==='Network.requestWillBeSent' &&
        (!msg.params.request.url.startsWith('chrome-extension://') || tainted(event.message)))
      faults.add('extension network request');
    if (msg.method==='Network.webSocketCreated') faults.add('extension socket');
    if (/^DOMStorage\.domStorageItem(Added|Updated)$/.test(msg.method)) faults.add('panel storage write');
    if (/consoleAPICalled|exceptionThrown|entryAdded/.test(msg.method) && tainted(event.message))
      faults.add('extension log marker');
  });
  async function send(method,params={}) {
    const id=++serial;
    let timer;
    const reply = new Promise(resolve=>{
      pending.set(id,resolve);
      timer=setTimeout(()=>resolve(null),5000);
    });
    try {
      await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
      const message=await reply;
      requireCheck(message && !message.error && !message.result.exceptionDetails,method);
      return message.result;
    } finally { clearTimeout(timer); pending.delete(id); }
  }
  for (const domain of ['Network','Runtime','Log',...(isPanel?['DOMStorage']:[])]) await send(domain+'.enable');
  return async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
}

// Execute inside the packaged panel. Only booleans and counts leave the renderer.
function comparePanel(model) {
  const $=selector=>document.querySelector(selector);
  const all=selector=>[...document.querySelectorAll(selector)];
  const card=id=>$('#step-'+id);
  const reviewer=model.role==='reviewer';
  const unknown=model.findings.filter(f=>f.status==='unknown');
  const steps=new Set(unknown.map(f=>f.sink)).size;
  const reasons=new Set(unknown.map(f=>f.reason)).size;
  const totals=($('#counts .unknown')?.textContent.match(/\d+/g) || []).map(Number);
  if (steps ? totals.length!==2 || totals[0]!==steps || totals[1]!==reasons : totals.length) return false;
  if (all('.fk-node').length!==model.steps.length || !model.steps.every(s=>card(s.id))) return false;
  for (const s of model.steps) {
    if (s.kind==='custom' && !/Custom Action|사용자 지정 액션/.test(card(s.id).textContent)) return false;
    if (s.kind==='set_variables' && !/Set Flow Variables|Flow 변수 설정/.test(card(s.id).textContent)) return false;
    if (s.kind==='assign_outputs' && !/Assign Subflow Outputs|하위 Flow 출력 할당/.test(card(s.id).textContent)) return false;
  }
  if (reviewer) {
    if (!$('.tabs') || all('.review-row').length!==model.findings.length-unknown.length+steps ||
        all('.review-item.unknown').length!==steps || $('.issue')) return false;
  } else if ($('aside button,.review-item,.rule') || !$('aside').hidden ||
             !!$('.issue')!==model.findings.some(f=>f.status!=='allow')) return false;
  const calls=model.steps.filter(s=>s.kind==='subflow');
  let expanded=0;
  for (const call of calls) {
    const node=card(call.id), unit=node.closest('.fk-unit');
    const children=model.steps.filter(step=>step.parent===call.id);
    const note=node.querySelector('.fk-node-note')?.textContent;
    const label=children.length ? /^(Nested steps below|하위 단계 포함)$/ : /^(Nested design unverified|하위 설계 미확인)$/;
    if (!label.test(note) || unit.classList.contains('security-call')!==!!children.length ||
        !children.every(child=>unit.contains(card(child.id)))) return false;
    if (children.length) expanded++;
  }
  // The panel separates internal filters from the issue carousel. Walk both
  // lists through the same controls a user can reach, including mixed sinks.
  const tone=f=>f.reason==='input' ? 'evidence' : f.status;
  const priority={deny:0,unknown:1,review:2,evidence:3,allow:4};
  const visible=model.findings.filter(f=>reviewer || f.status!=='allow')
    .sort((a,b)=>priority[tone(a)]-priority[tone(b)] || a.sink-b.sink);
  const reviews=visible.filter(f=>tone(f)==='review').length;
  if (reviews!==Number($('#counts .review:not(.unknown)')?.textContent.match(/\d+$/)?.[0] || 0)) return false;
  let traced=0,depth=0,row=-1,path=0,directLookups=0;
  for (const [i,f] of visible.entries()) {
    const previous=visible[i-1];
    const nextPath=f.status==='unknown' && previous?.status==='unknown' && previous.sink===f.sink;
    if (nextPath) {
      const select=$('.unknown-paths');
      if (!select) return false;
      select.selectedIndex=++path;
      select.dispatchEvent(new Event('change'));
    } else {
      row++; path=0;
    }
    if (!nextPath && reviewer) all('.review-row')[row].click();
    else if (i && tone(f)==='evidence' && tone(visible[i-1])!=='evidence') {
      if (card(f.sink).dataset.reviewMark!=='target') card(f.sink).click();
      if (!$('.issue.evidence')) {
        const link=all('.issue .fold').find(b=>/^(Lookup input|조회 조건)$/.test(b.textContent));
        if (!link) return false;
        link.click();
      }
    }
    else if (i && !nextPath) $('.issue .cycle').click();
    if (f.status==='unknown') {
      const paths=unknown.filter(item=>item.sink===f.sink);
      const types=[...new Set(paths.map(item=>item.reason))];
      const notes=all('.unknown-reason');
      if (notes.length!==types.length ||
          notes[types.indexOf(f.reason)]?.getAttribute('aria-current')!=='true' ||
          (paths.length>1 && (all('.unknown-paths option').length!==paths.length ||
            $('.unknown-paths').selectedIndex!==path))) return false;
    } else if ($('.unknown-reason,.unknown-paths')) return false;
    if (card(f.sink).dataset.reviewMark!=='target' || $('#fk-diagram').dataset.tone!==tone(f)) return false;
    if (f.reason==='dlp' && f.category==='credential') {
      const detail=$(reviewer ? '.review-item.deny .review-detail' : '.issue');
      if (!/credential pattern|인증 정보 패턴/.test(detail?.querySelector('.explanation')?.textContent)) return false;
    }
    if (tone(f)==='evidence' && !(reviewer ?
        $('.review-item.evidence [aria-expanded=true]') : $('.issue.evidence'))) return false;
    if (f.source!==null && (card(f.source).dataset.reviewMark!=='source' || !$('.fk-data-wire[d]'))) return false;
    // A previous lookup's output can filter another lookup inside the same
    // Subflow. It must not be drawn or counted as an incoming argument.
    if (tone(f)==='evidence' && !f.via.length && model.steps[f.source]?.kind==='lookup') {
      const detail=$(reviewer ? '.review-item.evidence .review-detail' : '.issue.evidence');
      if ($('[data-review-mark=via]') || detail?.querySelector('.lineage')?.textContent!=='#'+f.source+' → #'+f.sink ||
          !/This step uses the input|이 단계에서 입력값으로/.test(detail.querySelector('.explanation')?.textContent)) return false;
      directLookups++;
    }
    const via=f.via.filter(id=>model.steps[id].kind==='subflow');
    if (!via.length || f.source===null) continue;
    const labels={subflow:/^(Input|인자)$/,custom:/^(Action|액션)$/,loop:/^(Item|반복 항목)$/,set_variables:/^(Variable|변수)$/,assign_outputs:/^(Output|출력)$/};
    for (const [i,id] of f.via.entries()) {
      const kind=model.steps[id].kind;
      if (card(id).dataset.reviewMark!=='via' ||
          labels[kind] && !labels[kind].test(card(id).querySelector('.mark')?.textContent)) return false;
      if (kind==='subflow') {
        const unit=card(id).closest('.fk-unit');
        if (!unit.matches('.security-call') || !unit.contains(card(f.via[i+1] ?? f.sink))) return false;
      }
    }
    traced++; depth=Math.max(depth,via.length);
  }
  return {calls:calls.length,expanded,traced,depth,directLookups};
}

async function replay(ctx,instance,models) {
  const editor=instance.origin+'/editor', api=instance.origin+instance.endpoint+'/'+flow;
  const counts=[0,0,0];
  let index=0;
  await ctx.setOffline(true);
  ctx.on('request',req=>{
    if (/^https?:/.test(req.url()) && ![editor,api].includes(req.url().split('#')[0])) faults.add('unapproved URL');
  });
  ctx.on('console',msg=>{if (tainted(msg.text())) faults.add('editor log marker');});
  await ctx.routeWebSocket('**/*',socket=>{ faults.add('socket'); return socket.close(); });
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=req.url().split('#')[0];
    const {'x-usertoken':token,...headers}=await req.allHeaders();
    const safe=req.method()==='GET' && !req.postDataBuffer() && !headers.authorization && !headers.cookie &&
      !headers.referer && !tainted(url+JSON.stringify(headers));
    if (safe && req.isNavigationRequest() && !token && url===editor)
      return route.fulfill({contentType:'text/html',body:'<script>window.g_ck="'+secret+'"</script>'+
        '<main id="app-floweditor"><section class="trigger-section">'+marker+'</section></main>'});
    if (!safe || req.isNavigationRequest() || token!==secret || url!==api) {
      faults.add('unapproved request or marker'); return route.abort();
    }
    counts[index]++;
    if (index===2) return route.fulfill({status:403,headers:{'Cache-Control':'no-store'},
      contentType:'application/json',body:'{}'});
    return route.fulfill({headers:{'X-Floky-Projection':'1','Cache-Control':'no-store'},
      contentType:'application/json',body:JSON.stringify({result:models[index]})});
  });
  const dev=await ctx.browser().newBrowserCDPSession();
  const {id}=await dev.send('Extensions.loadUnpacked',{path:dir});
  const target=name=>wait(async()=>(await dev.send('Target.getTargets')).targetInfos.find(t=>
    t.url==='chrome-extension://'+id+'/'+name)?.targetId,'extension target');
  await attach(dev,await target('security-worker.js'),false);
  const page=await ctx.newPage();
  await page.goto(editor+'#/flow-designer/'+flow);
  const tabs=await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
  const tab=tabs.targetInfos.find(t=>t.url.split('#')[0]===editor);
  requireCheck(tab,'mock editor tab');
  await dev.send('Extensions.triggerAction',{id,targetId:tab.targetId});
  const panel=await attach(dev,await target('security-panel.html'),true);
  const cleanPanel=()=>panel('!localStorage.length && !sessionStorage.length && !document.cookie && !'+
    JSON.stringify([marker,secret])+'.some(m=>document.documentElement.outerHTML.includes(m))');
  const refresh=async(selector,role)=>{
    index=role;
    const before=counts[index];
    const cleared=await panel('document.querySelector('+JSON.stringify(selector)+').click();'+
      'document.querySelector(".workspace").hidden && !document.querySelector(".rule,.review-row,.fk-node") && '+
      '!document.querySelector("#role").textContent');
    if (role===2) requireCheck(cleared,'reviewer data hidden before the API responds');
    await wait(()=>counts[index]>before,'mock API refresh');
    await wait(()=>panel('!document.querySelector("[aria-busy]")'),'panel idle');
  };
  async function checkPanel() {
    const result=await panel('('+comparePanel.toString()+')('+JSON.stringify(models[index])+')');
    requireCheck(result,'role or subflow presentation');
    requireCheck(await cleanPanel(),'panel data boundary');
    if (pill || dlp) requireCheck(result.directLookups===1,'direct lookup presentation');
    if (ovh) requireCheck(result.depth===1 && result.expanded===1 && result.calls===1 &&
      result.traced===(dlp || custom || returned && index ? 5 : 4),'synthetic OVH evidence paths');
    else if (blockchain) requireCheck(result.calls===0,'unexpected blockchain subflow');
    else if (synthetic) requireCheck(result.depth===2 && result.expanded===2 && result.calls===3 &&
      result.traced===(index?2:1),'synthetic trace control');
    return result;
  }
  phase='user replay';
  await wait(()=>panel('!!document.querySelector(".fk-node") && !document.querySelector("[aria-busy]")'),'user view');
  const user=await checkPanel();
  phase='reviewer replay';
  await refresh('#refresh',1);
  const reviewer=await checkPanel();
  await refresh('.tabs button:last-child',1);
  const decisions=models[1].rules.map(r=>r.decision);
  requireCheck(await panel('!!document.querySelector(".tabs button:last-child[aria-pressed=true]") && '+
    'document.querySelectorAll(".rule").length==='+decisions.length+' && '+JSON.stringify(decisions)+
    '.every((decision,i)=>document.querySelectorAll(".rule")[i].querySelector(".flag").classList.contains(decision))'),
    'reviewer rules');
  if (blockchain) {
    const expected=['wallet_address','rpc_endpoint'].map(key=>models[1].findings.some(f=>f.category===key));
    requireCheck(await panel(`(()=>{
      const detected=document.querySelector('.detected-categories')?.textContent;
      const configured=[...document.querySelectorAll('.rule .headline')].map(item=>item.textContent);
      const labels=document.documentElement.lang==='ko'?['지갑 주소','RPC 주소']:['Wallet address','RPC endpoint'];
      return labels.every((name,i)=>configured.includes(name) && detected?.includes(name)===${JSON.stringify(expected)}[i]);
    })()`),'configured versus detected address classes');
  }
  requireCheck(await cleanPanel(),'reviewer policy boundary');
  phase='observed PDI denial shape when reopening a collapsed reviewer policy';
  await panel('document.querySelector("#check").click()');
  requireCheck(await panel('document.querySelector("aside").hidden && !document.querySelector(".rule")'),
    'collapsed policy hidden');
  await refresh('#check',2);
  await wait(()=>panel(`document.querySelector('.workspace').hidden &&
    !document.querySelector('.fk-node,.review-row,.rule') && !document.querySelector('#role').textContent &&
    !document.querySelector('#empty').hidden &&
    /Access denied|검사 권한/.test(document.querySelector('#empty').textContent)`),'clear denied preview');
  requireCheck(await cleanPanel(),'denial boundary');
  phase='role reset';
  await refresh('#refresh',0);
  await checkPanel();
  requireCheck(!(await ctx.cookies()).length && counts.every(n=>n>0),'mock profile boundary');
  return {user,reviewer,counts};
}

(async()=>{
  const models=inputs();
  if (checkPair) {
    phase='role pair comparison';
    const summary=pairSummary(models);
    console.log(JSON.stringify(summary));
    if (summary.lookupInputs) console.log('Lookup inputs are query conditions. They do not establish transmission.');
    if (expectTrace) requireCheck(summary.classifiedArgumentPaths>0,'no classified Subflow argument path');
    console.log('PASS offline pair comparison · '+(synthetic?'synthetic self-test':'two anonymized inputs, provenance unverified'));
    return;
  }
  const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
  const match=read('security-config.js').match(/^globalThis\.flokySecurityConfig = (\{.*\});\s*$/);
  const {instances}=JSON.parse(match[1]);
  const [instance]=instances;
  requireCheck(instances.length===1 && instance.environment==='B' &&
    /^https:\/\/[a-z0-9-]+\.service-now\.com$/.test(instance.origin) &&
    /^\/api\/(?!now\/)[a-z][a-z0-9_]{0,63}\/[a-z][a-z0-9_]{0,63}\/security$/.test(instance.endpoint),
    'unexpected test package configuration');
  phase='isolated Chromium';
  const ctx=await chromium.launchPersistentContext('',{
    channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true,viewport:null,offline:true,
    ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging','--disable-background-networking','--disable-quic',
      '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>']
  });
  let result;
  try { result=await replay(ctx,instance,models); }
  finally { await ctx.close(); }
  requireCheck(!faults.size,'observed boundary violation');
  console.log('PASS offline UI replay · '+(synthetic?'synthetic self-test':'two local files, provenance unverified'));
  for (const [i,role] of ['user','reviewer'].entries()) {
    const {calls,expanded,traced,depth,directLookups}=result[role];
    console.log(role+' · '+result.counts[i]+' mocked GETs · '+expanded+'/'+calls+' calls with child steps · '+
      (traced?traced+' highlighted argument path(s), max depth '+depth:'no visible argument path verified')+
      (directLookups?' · '+directLookups+' direct lookup path(s)':''));
  }
  console.log(result.counts[2]+' mocked 403 GET(s) · prior reviewer details cleared.');
  if (models.some(m=>m.findings.some(f=>f.channel==='lookup')))
    console.log('Lookup inputs are query conditions. They do not establish transmission.');
  console.log('No live requests or account checks. Synthetic markers checked in observed requests, logs and panel snapshots.');
})().catch(()=>{
  console.error('FAIL offline '+(checkPair?'check':'replay')+' at '+phase+' · '+[...faults].join(', '));
  process.exitCode=1;
});
