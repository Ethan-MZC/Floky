// node tests/security-boundary.cjs · requires the example ZIP, Python, Playwright and Chromium.
// FK_PYTHON, FK_PLAYWRIGHT and FK_BROWSER select local executables/modules. No live instance input.
// Scope: observed requests, console output, panel DOM, reader return values and browser storage
// in a fresh synthetic profile. This does not inspect real server responses, disk caches, process
// memory, OS traffic, unobserved browser internals or every transformation of a marker.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {isDeepStrictEqual} = require('node:util');
const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');

const dist = process.env.FK_SECURITY_DIST || path.resolve(__dirname,'../dist');
const archive = path.resolve(dist,'floky-enterprise.zip');
const origins = ['https://studio.corp.example','https://example.service-now.com'];
const endpoint = '/api/x_floky/security_check/security';
const flow = '5'.repeat(32);
const shell = origins[0]+'/now/workflow-studio/builder/flow/'+flow;
const editor = '/editor#/flow-designer/'+flow;
const offsite = 'https://unregistered.example';
const mark = key=>'SYNTHETIC_'+key+'_'+crypto.randomBytes(12).toString('hex');
const raw = mark('EDITOR'), bad = mark('REJECTED'), denied = mark('DENIED');
const tokens = origins.map((_,i)=>mark('SESSION_'+i));
const markers = [raw,bad,denied,...tokens];
const containsMarker = value => markers.some(marker=>value.includes(marker));
const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
let phase = 'archive';
const failures = new Set();
function check(ok,code) {
  if (!ok) { failures.add(code); throw Error(code); }
}
async function until(test,code) {
  const end = Date.now()+10000;
  while (Date.now()<end) {
    const result = await test();
    if (result) return result;
    await pause(100);
  }
  check(false,code);
}

// Read the release ZIP itself. Neither rebuild nor use the developer's unpacked directory.
function unpack(dir) {
  const bytes = fs.readFileSync(archive);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  check(fs.readFileSync(archive+'.sha256','utf8').trim()===digest+'  floky-enterprise.zip','archive checksum');
  const python = process.env.FK_PYTHON || (process.platform==='win32' ? 'python' : 'python3');
  execFileSync(python,['-c',[
    'import io, sys, zipfile',
    'with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:',
    '    if len(z.infolist()) != 19 or sum(e.file_size for e in z.infolist()) > 4194304: sys.exit(1)',
    '    for e in z.infolist():',
    '        if any(not part or part in (".","..") or not all(c.isalnum() or c in "._-" for c in part) for part in e.filename.split("/")): sys.exit(1)',
    '    z.extractall(sys.argv[1])'
  ].join('\n'),dir],{input:bytes,stdio:['pipe','ignore','ignore'],windowsHide:true});
  const read = name=>fs.readFileSync(path.join(dir,name),'utf8');
  const json = read('security-config.js').match(/^globalThis\.flokySecurityConfig = (\{.*\});\s*$/);
  const instances = origins.map((origin,i)=>({origin,environment:i?'B':'A',endpoint}));
  check(json && isDeepStrictEqual(JSON.parse(json[1]),{instances}),'only the synthetic example ZIP is permitted');
  const manifest = JSON.parse(read('manifest.json'));
  check(manifest.permissions.slice().sort().join(',')==='activeTab,scripting,sidePanel' &&
    !manifest.host_permissions && !manifest.optional_host_permissions && !manifest.optional_permissions &&
    !manifest.web_accessible_resources && !manifest.content_scripts,'extension privileges');
  return digest;
}

const pathInfo = {category:'contact',channel:'http',destination:'partner',masked:false};
function projection(role) {
  return {version:1,flow,revision:1,role,
    steps:['trigger','lookup','http'].map((kind,id)=>({kind,id,parent:null})),
    findings:[{...pathInfo,source:1,via:[],sink:2,status:'deny',reason:'policy'}],
    rules:role==='reviewer'?[{...pathInfo,decision:'deny'}]:[]};
}

function requestViolation(url,method,headers,body,navigation,active) {
  const {'x-usertoken':token,...rest} = headers;
  if (method!=='GET' || body || containsMarker(url+JSON.stringify(rest))) return 'request metadata or body';
  if (navigation)
    return token || ![shell,...[...origins,offsite].map(origin=>origin+'/editor')].includes(url)
      ? 'unapproved document request' : null;
  return url!==origins[active]+endpoint+'/'+flow || token!==tokens[active] ||
    headers.referer || headers.authorization || headers.cookie ? 'request destination or session isolation' : null;
}

function calibrate() {
  // Deliberate violations are local objects only and are never sent to a browser.
  const url = origins[0]+endpoint+'/'+flow;
  const headers = {'x-usertoken':tokens[0]};
  check(!requestViolation(url,'GET',headers,null,false,0),'control request');
  for (const [target,fields,body] of [[url+'?q='+raw,headers],[url,{...headers,extra:bad}],
      [url,headers,denied],[url,{...headers,'x-usertoken':tokens[1]}],[origins[1]+endpoint+'/'+flow,headers]])
    check(requestViolation(target,'GET',fields,body,false,0),'request detector control');
}

// The native side panel and its worker are separate CDP targets, not ordinary Playwright pages.
async function watch(dev,targetId,worker=false) {
  const {sessionId} = await dev.send('Target.attachToTarget',{targetId});
  let seq = 0;
  const pending = new Map();
  dev.on('Target.receivedMessageFromTarget',event=>{
    if (event.sessionId!==sessionId) return;
    const msg = JSON.parse(event.message);
    if (msg.id) return pending.get(msg.id)?.(msg);
    const {method,params} = msg;
    if (method==='Network.requestWillBeSent' &&
        (!params.request.url.startsWith('chrome-extension://') || containsMarker(event.message)))
      failures.add('extension target network request');
    if (method==='Network.webSocketCreated') failures.add('extension target WebSocket');
    if (/^DOMStorage\.domStorageItem(Added|Updated)$/.test(method)) failures.add('panel storage write');
    if (/^(Runtime\.consoleAPICalled|Runtime\.exceptionThrown|Log\.entryAdded)$/.test(method) &&
        containsMarker(event.message)) failures.add('extension log marker');
  });
  async function send(method,params={}) {
    const id = ++seq;
    let timer;
    const reply = new Promise(resolve=>{
      pending.set(id,resolve);
      timer = setTimeout(()=>resolve(null),5000);
    });
    try {
      await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
      const msg = await reply;
      check(msg && !msg.error && !msg.result.exceptionDetails,method);
      return msg.result;
    } finally {
      clearTimeout(timer); pending.delete(id);
    }
  }
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  if (!worker) await send('DOMStorage.enable');
  return async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
}

async function storageEmpty() {
  return (!globalThis.document || (!localStorage.length && !sessionStorage.length && !document.cookie)) &&
    !(await indexedDB.databases()).length && !(await caches.keys()).length;
}
const inspectStorage = '('+storageEmpty.toString()+')()';

function monitorPanel(marks) {
  const leaked = text=>text && marks.some(marker=>text.includes(marker));
  const inspect = changes=>{
    if (leaked(document.documentElement.outerHTML) || changes.some(change=>leaked(change.oldValue) ||
        [...change.removedNodes].some(el=>leaked(el.outerHTML || el.textContent)))) globalThis.boundaryLeak=true;
  };
  inspect([]);
  new MutationObserver(inspect).observe(document,{subtree:true,childList:true,attributes:true,
    characterData:true,attributeOldValue:true,characterDataOldValue:true});
  return marks.every(mark=>leaked('prefix'+mark+'suffix'));
}

async function matchesReaderResult(expected) {
  const reader = globalThis.flokySecurityReader;
  const value = await reader.read(await reader.locate());
  const canonical = item=>JSON.stringify(item,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])) : v);
  return canonical(value)===canonical(expected);
}

async function exercise(ctx,dir) {
  let calls = 0, mode = 'user', active = 0;
  let release;
  const observing = new Promise(resolve=>{release=resolve;});
  const nav = new Set([shell,...[...origins,offsite].map(origin=>origin+'/editor')]);
  ctx.on('console',msg=>{ if (containsMarker(msg.text())) failures.add('page console marker'); });
  ctx.on('pageerror',()=>failures.add('unhandled page error'));
  ctx.on('request',req=>{
    const url=req.url().split('#')[0];
    if (/^https?:/.test(url) && !nav.has(url) && !origins.some(origin=>url===origin+endpoint+'/'+flow))
      failures.add('unexpected request');
  });
  await ctx.routeWebSocket('**/*',socket=>{ failures.add('WebSocket'); return socket.close(); });
  await ctx.route('**/*',async route=>{
    const req = route.request(), url = req.url().split('#')[0];
    const violation = requestViolation(url,req.method(),await req.allHeaders(),req.postDataBuffer(),
      req.isNavigationRequest(),active);
    if (violation) { failures.add(violation); return route.abort(); }
    if (req.isNavigationRequest()) {
      const i = origins.indexOf(new URL(url).origin);
      const body = url===shell ? '<iframe src="'+editor+'"></iframe>' :
        '<script>window.g_ck="'+(tokens[i]||'')+'"</script><main id="app-floweditor">'+
        '<section class="trigger-section">'+raw+'</section><textarea>'+raw+'</textarea></main>';
      return route.fulfill({contentType:'text/html',body});
    }
    calls++;
    if (calls===1) await observing;
    const result = projection(mode==='reviewer'?'reviewer':'user');
    if (mode==='malformed') result.findings[0].value=bad;
    const payload = mode==='denied' ? {error:{message:denied}} : {result};
    return route.fulfill({status:mode==='denied'?403:200,contentType:'application/json',
      headers:{'Cache-Control':'no-store','X-Floky-Projection':'1'},body:JSON.stringify(payload)});
  });
  const dev = await ctx.browser().newBrowserCDPSession();
  const {id} = await dev.send('Extensions.loadUnpacked',{path:dir});
  const findTarget = async name=>(await dev.send('Target.getTargets')).targetInfos.find(t=>
    t.url==='chrome-extension://'+id+'/'+name);
  const worker = await watch(dev,(await until(()=>findTarget('security-worker.js'),'worker target')).targetId,true);
  const page = await ctx.newPage();
  async function open(url) {
    await page.goto(url);
    const tabs = await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
    const tab = tabs.targetInfos.find(t=>t.url.split('#')[0]===url.split('#')[0]);
    check(tab,'fixture tab');
    await dev.send('Extensions.triggerAction',{id,targetId:tab.targetId});
  }
  phase = 'A iframe';
  await open(shell);
  const panel = await watch(dev,(await until(()=>findTarget('security-panel.html'),'panel target')).targetId);
  const ready = selector=>until(()=>panel('!document.querySelector("[aria-busy]") && !!document.querySelector('+
    JSON.stringify(selector)+')'),'panel state');
  try {
    await until(()=>panel('!!document.querySelector("#empty")'),'panel initialized');
    check(await panel('('+monitorPanel.toString()+')('+JSON.stringify(markers)+')'),'DOM detector control');
  } finally { release(); }
  await ready('.issue');
  async function inspect(expected) {
    // Compare the reader result inside the extension. Never print or export an actual response.
    const ok = await panel('('+matchesReaderResult.toString()+')('+JSON.stringify(expected)+')');
    check(ok,'reader projection');
    check(await panel('!globalThis.boundaryLeak'),'DOM marker');
    check(await panel(inspectStorage) && await worker(inspectStorage),'extension storage');
    for (const frame of page.frames()) check(await frame.evaluate(storageEmpty),'editor storage');
    check(!(await ctx.cookies()).length,'browser cookies');
  }
  await inspect({model:projection('user')});
  for (const [state,selector] of [['reviewer','.review-row'],['malformed','#empty:not([hidden])'],
    ['user','.issue'],['denied','#empty:not([hidden])']]) {
    phase = 'A '+state;
    mode=state;
    const before=calls;
    await panel('document.querySelector("#refresh").click()');
    await until(()=>calls>before,'refresh request');
    await ready(selector);
    if (state==='malformed' || state==='denied') {
      check(await panel('!document.querySelector(".fk-node,.review-row,.rule,.issue")'),'old result retained');
      await inspect({error:state==='malformed'?'unavailable':'denied'});
    } else await inspect({model:projection(state)});
  }
  phase = 'B standalone';
  mode='user'; active=1;
  await open(origins[1]+editor);
  await ready('.issue');
  await inspect({model:projection('user')});
  phase = 'unregistered origin';
  const before=calls;
  await page.goto(offsite+editor);
  await ready('#empty:not([hidden])');
  await pause(1650);
  check(calls===before && await panel('!globalThis.boundaryLeak && !document.querySelector(".fk-node,.issue")'),
    'navigation cleanup');
  check(await panel(inspectStorage) && await worker(inspectStorage),'final storage');
  return calls;
}

(async()=>{
  const base = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base,'floky-boundary-'));
  try {
    const digest = unpack(dir);
    calibrate();
    phase = 'isolated Chromium';
    const ctx = await chromium.launchPersistentContext('',{
      channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true,viewport:null,
      ignoreDefaultArgs:['--disable-extensions'],
      args:['--enable-unsafe-extension-debugging','--disable-background-networking','--disable-quic',
        '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>']
    });
    let calls;
    try { calls = await exercise(ctx,dir); }
    finally { await ctx.close(); }
    check(!failures.size,'boundary violation');
    console.log('PASS synthetic ZIP '+digest+' · '+calls+' approved GETs · no observed marker escape');
    console.log('Scope: mocked A/B only. No live server, OS traffic, memory or disk-cache verification.');
  } finally {
    if (path.dirname(dir)===base && path.basename(dir).startsWith('floky-boundary-') && fs.realpathSync(dir)===dir)
      fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(()=>{
  // Errors must not echo URLs, payloads, headers or synthetic markers.
  console.error('FAIL synthetic boundary at '+phase+' · '+[...failures].join(', '));
  process.exitCode=1;
});
