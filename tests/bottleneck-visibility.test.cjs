'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const origin='https://example.service-now.com',url=origin+'/$flow-designer.do#/flow-designer/'+'1'.repeat(32);
const settle=()=>new Promise(done=>setImmediate(done));

// Exercise the real panel binding, toolbar and role refresh without a browser session.
function fixture(integrated=true){
  const elements=[],listeners={},timers=new Set(),reads=[];
  function element(){
    const node={value:'',hidden:false,children:[],focus(){},before(){},addEventListener(){},insertBefore(){},add(){},
      setAttribute(){},removeAttribute(){},querySelectorAll(){return [];},
      append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;}};
    elements.push(node);return node;
  }
  const document={hidden:false,documentElement:{lang:'en'},createElement:element,
    addEventListener:(name,fn)=>listeners[name]=fn};
  const toolbar=element(),content=element(),ui={host:element(),querySelector:()=>toolbar,
    getElementById:id=>elements.find(n=>n.id===id)};
  const f={reads,content,access:{error:'admin'},timers};
  const env=vm.createContext({
    document,window:{addEventListener:document.addEventListener},Option:class{},
    crypto:require('node:crypto').webcrypto,flokyLucide:element,flokyBottleneckInsights:()=>({}),
    flokyBottleneckExplorer:()=>({}),flokyPatterns:()=>({}),flokyBottleneckModel:require('../extension/bottleneck-model'),
    readBottleneck:require('../extension/bottleneck-reader'),
    flokySecurityConfig:integrated?{instances:[{origin}]}:undefined,
    setTimeout(fn,ms){assert.equal(ms,15000);timers.add(fn);return fn;},clearTimeout(fn){timers.delete(fn);},
    chrome:{scripting:{async executeScript(req){
      if(req.func!==env.readBottleneck)return [];
      reads.push(req);
      return [{result:await f.access}];
    }}}
  });
  vm.runInContext(fs.readFileSync(require.resolve('../extension/bottleneck-panel.js'),'utf8'),env);
  const panel=env.flokyBottleneckPanel(ui,content,17,()=>{});
  return Object.assign(f,panel,{nav:ui.getElementById('fk-bottleneck'),page:ui.getElementById('fk-bottleneck-panel'),
    async tick(){assert.equal(timers.size,1);const [run]=timers;timers.clear();await run();},
    visibility(hidden){document.hidden=hidden;listeners.visibilitychange();}});
}

test('Combined toolbar checks only active admin access and closes the open tool on revocation',async()=>{
  const f=fixture();
  assert.equal(f.nav.hidden,true);
  f.bind('doc',url,'Draft');f.bind('doc',url,'Draft');
  await settle();
  assert.equal(f.reads.length,1);
  assert.equal(f.nav.hidden,true);
  f.access={role:'reviewer'};
  await f.tick();
  assert.equal(f.nav.hidden,true);
  f.access={admin:true,calls:2};
  await f.tick();
  assert.equal(f.nav.hidden,false);
  await f.nav.onclick();
  assert.equal(f.page.hidden,false);
  assert.equal(f.reads.length,4);
  f.access={error:'http403'};
  await f.tick();
  assert.equal(f.nav.hidden,true);
  assert.equal(f.nav.disabled,true);
  assert.equal(f.page.hidden,true);
  assert.equal(f.content.hidden,false);
  for(const {args,target} of f.reads){
    assert.equal(args[1],'');assert.equal(args[3].accessOnly,true);
    assert.equal(target.tabId,17);assert.equal(target.documentIds[0],'doc');
  }
});

test('Combined toolbar ignores stale grants and stops checking hidden, disconnected or unapproved editors',async()=>{
  const f=fixture();
  let resolve;
  f.access=new Promise(done=>resolve=done);
  f.bind('old',url,'Draft');
  f.bind('other',url.replace('.com/','.com.evil/'),'Draft');
  resolve({admin:true});await settle();
  assert.equal(f.nav.hidden,true);assert.equal(f.reads.length,1);assert.equal(f.timers.size,0);
  f.access={admin:true};
  f.bind('new',url,'Draft');await settle();
  assert.equal(f.nav.hidden,false);
  f.visibility(true);
  assert.equal(f.timers.size,0);assert.equal(f.nav.hidden,true);
  f.visibility(false);await settle();
  assert.equal(f.nav.hidden,false);assert.equal(f.reads.length,3);
  f.bind(null,'','');
  assert.equal(f.nav.hidden,true);assert.equal(f.timers.size,0);
});

test('Public toolbar retains its click-time admin check without background requests',async()=>{
  const f=fixture(false);
  f.bind('doc',url,'Draft');
  assert.equal(f.nav.hidden,false);assert.equal(f.reads.length,0);
  await f.nav.onclick();
  assert.equal(f.reads.length,1);assert.equal(f.page.hidden,false);assert.equal(f.timers.size,0);
});
