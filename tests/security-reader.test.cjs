const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const modelSource = fs.readFileSync(require.resolve('../extension/security-model.js'),'utf8');
const readerSource = fs.readFileSync(require.resolve('../extension/security-reader.js'),'utf8');
const {instances} = require('../scripts/enterprise.example.json');
const [self,saas] = instances;
const flow = 'a'.repeat(32), other = 'b'.repeat(32);
const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
  'X-Floky-Projection':'1'};
const route = '/now/workflow-studio/builder/flow/'+flow;
const hash = '#/flow-designer/'+flow;
const subHash = '#/sub-flow-designer/'+flow;
const rule = {category:'contact',channel:'http',destination:'partner',masked:false,decision:'deny'};

function projection(role='user') {
  return {
    version:1,flow,revision:5,role,rules:role==='reviewer' ? [{...rule}] : [],
    steps:['trigger','lookup','transform','http'].map((kind,id)=>({id,kind,parent:null})),
    findings:[{source:1,via:[2],sink:3,category:'contact',channel:'http',destination:'partner',
      masked:false,status:'deny',reason:'policy'}]
  };
}
const response = (model=projection()) => Response.json({result:model},{headers});

// Recreate Chrome's separate page, isolated editor and side panel globals. No network or real token.
function fixture(instance=self) {
  const tab = {id:7,url:instance.origin+route};
  const listeners = new Map(), calls = [], injections = [];
  const f = {tab,calls,injections,frames:[],now:30000,respond:()=>response(),editor:true};
  f.addFrame = (href=instance.origin+'/editor.do'+hash) => {
    const location = new URL(href), documentId = 'doc-'+f.frames.length;
    const main = vm.createContext({location,window:{g_ck:'TEST_ONLY'}});
    const isolated = vm.createContext({
      location,AbortController,TextDecoder,setTimeout,clearTimeout,Date:{now:()=>f.now},
      document:{querySelector:selector=>selector.includes('#app-floweditor') && f.editor ? {} : null},
      addEventListener(type,handler) {
        if (!listeners.has(type)) listeners.set(type,[]);
        listeners.get(type).push(handler);
      },
      fetch(url,options) {
        calls.push({url,options});
        return f.respond();
      }
    });
    f.frames.push({documentId,main,isolated});
    return {location,main,isolated};
  };
  f.frame = f.addFrame();
  f.event = (type,data={}) => listeners.get(type)?.forEach(handler=>handler(data));
  f.save = () => f.event('keydown',{isTrusted:true,ctrlKey:true,code:'KeyS'});
  const chrome = {
    tabs:{query:async options=>{
      assert.deepEqual({...options},{currentWindow:true,active:true});
      return [tab];
    }},
    scripting:{async executeScript({target,world,files,func,args=[]}) {
      injections.push({target:structuredClone(target),world,files:structuredClone(files)});
      assert.equal(target.tabId,tab.id);
      const selected = f.frames.filter(frame=>target.allFrames || target.documentIds.includes(frame.documentId));
      return Promise.all(selected.map(async ({documentId,main,isolated})=>{
        const context = world==='MAIN' ? main : isolated;
        if (files) {
          assert.deepEqual([...files],['security-model.js']);
          vm.runInContext(modelSource,context);
          return {documentId};
        }
        const injected = vm.runInContext('('+func.toString()+')',context);
        const result = structuredClone(await injected(...structuredClone(args)));
        if (result?.model) f.onReturn?.(result.model);
        return {documentId,result};
      }));
    }}
  };
  const panel = vm.createContext({chrome,URL,flokySecurityConfig:{instances:[instance]}});
  vm.runInContext(modelSource+'\n'+readerSource,panel);
  f.model = panel.flokySecurityModel;
  f.locate = binding => panel.flokySecurityReader.locate(binding);
  f.read = async located => structuredClone(await panel.flokySecurityReader.read(located || await f.locate()));
  f.apply = async (located,model,changes) =>
    structuredClone(await panel.flokySecurityReader.apply(located,model,changes));
  return f;
}

test('integrated sidebar never requests a result for a different tab, instance, flow or editor document',async()=>{
  for(const instance of [self,saas]){
    const f=fixture(instance);
    const binding={tabId:f.tab.id,origin:instance.origin,documentId:'doc-0',flow};
    for(const changed of [{tabId:12},{origin:'https://other.example'},{flow:other}]){
      assert.equal(await f.locate({...binding,...changed}),null);
    }
    assert.equal(f.injections.length,0);
    assert.equal(await f.locate({...binding,documentId:'other-doc'}),null);
    assert.equal(f.calls.length,0);
    assert.equal(f.injections.some(x=>x.world==='MAIN'),false);
    const editor=await f.locate(binding);
    assert.deepEqual(await f.read(editor),{model:projection()});
    assert.equal(f.calls.length,1);
  }
});

test('a saved Subflow with only action cards uses the same authorized projection as a Flow',async()=>{
  for (const instance of [self,saas]) {
    const f=fixture(instance);
    const binding={tabId:f.tab.id,origin:instance.origin,documentId:'doc-0',flow,subflow:true};
    f.tab.url=instance.origin+'/now/workflow-studio/builder%3Ftable%3Dsys_hub_flow%26sysId%3D'+flow+'%26';
    f.frame.location.hash=subHash;
    f.frame.isolated.document.querySelector=selector=>
      selector.split(',').some(s=>s.trim()==='#app-floweditor .actionContainer') ? {} : null;
    const editor=await f.locate(binding);
    assert.equal(editor?.flow,flow);
    assert.equal(editor.subflow,true);
    assert.deepEqual(await f.read(editor),{model:projection()});
    assert.equal(f.calls[0].options.headers['X-UserToken'],'TEST_ONLY');
    f.respond=()=>new Response(null,{status:403});
    assert.deepEqual(await f.read(editor),{error:'denied'});
    f.frame.location.hash='#/sub-flow-designer/'+other;
    assert.equal(await f.locate(binding),null);
    assert.deepEqual(f.calls.map(c=>c.url),Array(2).fill(instance.origin+instance.endpoint+'/'+flow));
  }
});

test('standalone Subflow URLs require the exact editor route and a unique matching document',async()=>{
  const f=fixture();
  f.frame.location.hash=subHash+'/';
  f.tab.url=f.frame.location.href;
  const editor=await f.locate();
  assert.equal(editor?.subflow,true);
  assert.deepEqual(await f.read(editor),{model:projection()});
  for (const invalid of ['#/subflow-designer/'+flow,subHash+'/other',subHash+'?view=execution',
    subHash+'a',subHash.slice(0,-1),'#/flow-designer/'+flow]) {
    f.frame.location.hash=invalid;
    assert.equal(await f.locate(),null,invalid);
  }
  f.frame.location.hash=subHash;
  f.addFrame();
  assert.equal(await f.locate(),null);
  assert.equal(f.calls.length,1);
});

test('a route type change with the same ID invalidates the binding before and during the GET',async()=>{
  for (const start of [hash,subHash]) {
    const f=fixture(),subflow=start===subHash;
    const binding={tabId:f.tab.id,origin:self.origin,documentId:'doc-0',flow};
    f.frame.location.hash=start;
    const editor=await f.locate({...binding,subflow});
    assert.equal(editor.subflow,subflow);
    assert.equal(!!await f.locate(binding),!subflow);
    assert.equal(await f.locate({...binding,subflow:!subflow}),null);
    assert.equal(await f.locate({...binding,subflow:'true'}),null);
    const change=()=>{f.frame.location.hash=subflow ? hash : subHash;};
    change();
    assert.notEqual((await f.locate()).documentKey,editor.documentKey);
    assert.deepEqual(await f.read(editor),{error:'stale'});
    assert.equal(f.calls.length,0);
    f.frame.location.hash=start;
    f.respond=()=>{change();return response(projection('reviewer'));};
    assert.deepEqual(await f.read(editor),{error:'stale'});
    assert.equal(f.calls.length,1);
  }
});

test('A and B use only the exact approved origin and security API, scoped to one editor document',async()=>{
  for (const instance of [self,saas,{...self,origin:self.origin+':8443',endpoint:'/api/x_site/review/security'}]) {
    const f = fixture(instance);
    const model = projection(instance===saas ? 'reviewer' : 'user');
    f.respond = ()=>response(model);
    const result = await f.read();
    assert.deepEqual(result,{model});
    assert.doesNotMatch(JSON.stringify(result),/TEST_ONLY/);
    assert.equal(f.calls.length,1);
    const [{url,options}] = f.calls;
    assert.equal(url,instance.origin+instance.endpoint+'/'+flow);
    assert.equal(options.method,'GET');
    assert.equal(options.body,undefined);
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.deepEqual({...options.headers},{Accept:'application/json','X-Floky-Bindings':'1',
      'X-Floky-Fields':'1','X-UserToken':'TEST_ONLY'});
    assert.deepEqual(f.injections.map(item=>item.world),['ISOLATED','ISOLATED','MAIN','ISOLATED']);
    for (const injection of f.injections.slice(1))
      assert.deepEqual(injection.target,{tabId:7,documentIds:['doc-0']});
  }
});

function withFields(role='reviewer') {
  return {...projection(role),discovery:{partial:true,fields:[
    {path:'u_account.owner.email',category:'contact',locked:true,origins:[
      {step:0,kind:'pill',use:'read',method:''},
      {step:2,kind:'script',use:'query',method:''}]},
    {path:'u_node.rpc_url',category:'unknown',locked:false,origins:[
      {step:3,kind:'include',use:'write',method:'NodePolicy.saveUrl'}]}
  ]}};
}

const editToken = 'c'.repeat(32);
const editable = () => ({...withFields(),editToken});
const changes = {'u_node.rpc_url':'rpc_endpoint'};
const appliedHeaders = {'Content-Type':'application/json','Cache-Control':'no-store','X-Floky-Applied':'1'};
const applied = () => Response.json({result:{revision:6}},{headers:appliedHeaders});

test('only an editable reviewer projection can opt in to a field patch',async()=>{
  const f=fixture();
  for(const model of [editable(), {...projection('reviewer'),editToken}, {...withFields('user'),editToken},
    ...[null,[],undefined,'',editToken.toUpperCase(),editToken+'a',editToken.slice(1)].map(value=>({...editable(),editToken:value}))]) {
    const expected=model.editToken===editToken && model.role==='reviewer' && !!model.discovery;
    assert.equal(f.model.valid(model,flow),expected);
  }
  const getter=editable();
  Object.defineProperty(getter,'editToken',{get(){throw Error('accessed');}});
  assert.equal(f.model.valid(getter,flow),false);
  f.respond=()=>response(editable());
  assert.deepEqual(await f.read(),{model:editable()});
  f.onReturn=model=>{model.editToken='bad';};
  assert.deepEqual(await f.read(),{error:'unavailable'});
  assert.deepEqual(f.calls.map(c=>c.options.method),['GET','GET']);
});

test('apply posts only the reviewed paths and version to the bound Flow or Subflow',async()=>{
  for (const instance of [self,saas]) for (const subflow of [false,true]) {
    const f=fixture(instance);
    if (subflow) f.frame.location.hash=subHash;
    const editor=await f.locate(), model=editable();
    const draft={...changes,'u_account.owner.email':'credential'};
    f.respond=applied;
    const pending=f.apply(editor,model,draft);
    draft['u_node.rpc_url']='internal';
    model.revision=10;
    assert.deepEqual(await pending,{revision:6});
    assert.equal(f.calls.length,1);
    const [{url,options}]=f.calls;
    assert.equal(url,instance.origin+instance.endpoint+'/'+flow+'/fields');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.deepEqual({...options.headers},{Accept:'application/json','Content-Type':'application/json',
      'X-Floky-Fields':'1','X-UserToken':'TEST_ONLY'});
    assert.deepEqual(JSON.parse(options.body),{revision:5,editToken,
      changes:{...changes,'u_account.owner.email':'credential'}});
    assert.doesNotMatch(options.body,/NodePolicy|origins|TEST_ONLY|steps|rules|findings/);
  }
});

test('unapproved paths, invalid categories, locked changes and malformed edits send no requests',async()=>{
  const f=fixture(), editor=await f.locate();
  const blocked={};
  Object.defineProperty(blocked,'u_node.rpc_url',{enumerable:true,get(){throw Error('accessed');}});
  for (const draft of [null,undefined,{},[],[changes],blocked,{'u_account.owner.email':'identifier'},
    {'u_account.owner.email':'contact'},{...changes,'u_other.name':'credential'},
    {...changes,__proto__:{inherited:true}}, {...changes,[Symbol()]:'contact'}, {...changes,toJSON(){return {};}},
    ...['unknown','rpc_url','',0,null,{},['wallet_address']].map(value=>({'u_node.rpc_url':value}))]) {
    assert.deepEqual(await f.apply(editor,editable(),draft),{error:'invalid'});
  }
  for (const model of [projection(),projection('reviewer'),withFields(),{...editable(),role:'user'},
    {...editable(),flow:other},{...editable(),revision:2147483647}]) {
    assert.deepEqual(await f.apply(editor,model,changes),{error:'invalid'});
  }
  const many=editable();
  many.discovery.fields=Array.from({length:128},(_,i)=>({...many.discovery.fields[1],
    path:'abc.field_'+String(i).padStart(3,'0')}));
  const draft=Object.fromEntries(many.discovery.fields.map(field=>[field.path,'wallet_address']));
  assert.deepEqual(await f.apply(editor,many,{...draft,'abc.field_128':'identifier'}),{error:'invalid'});
  assert.equal(f.calls.length,0);
  assert.equal(f.injections.length,1);
  f.respond=applied;
  assert.deepEqual(await f.apply(editor,many,draft),{revision:6});
  assert.ok(f.calls[0].options.body.length>4000);
});

test('apply rejects stale editors, untrusted targets, changes during submission and missing CSRF',async()=>{
  for (const change of [f=>f.save(),f=>f.addFrame(),f=>{f.tab.id=8;},f=>{f.editor=false;},
    f=>{f.frame.location.hash=subHash;},f=>{f.frame.location.hash='#/flow-designer/'+other;},
    (f,e)=>{e.key='stale';},(f,e)=>{e.instance={...e.instance,endpoint:'/api/x/other/security'};}]) {
    const f=fixture(), editor=await f.locate();
    change(f,editor);
    assert.deepEqual(await f.apply(editor,editable(),changes),{error:'stale'});
    assert.equal(f.calls.length,0);
  }
  for (const value of [null,'','\n','x'.repeat(513)]) {
    const f=fixture(), editor=await f.locate();
    f.frame.main.window.g_ck=value;
    assert.deepEqual(await f.apply(editor,editable(),changes),{error:'denied'});
    assert.equal(f.calls.length,0);
  }
  for (const change of [f=>f.save(),f=>{f.tab.id=9;},f=>{f.frame.location.hash=subHash;}]) {
    const f=fixture(), editor=await f.locate();
    f.respond=()=>{change(f);return applied();};
    assert.deepEqual(await f.apply(editor,editable(),changes),{error:'stale'});
    assert.equal(f.calls.length,1);
  }
});

test('apply fails closed on false success and never relays diagnostics or retries a POST',async()=>{
  for (const [status,error] of [[401,'denied'],[403,'denied'],[409,'stale'],[400,'invalid'],[422,'invalid'],
    [429,'unavailable'],[500,'unavailable']]) {
    const f=fixture(),reply=new Response('SYNTHETIC_DIAGNOSTIC',{status});
    f.respond=()=>reply;
    assert.deepEqual(await f.apply(await f.locate(),editable(),changes),{error});
    assert.equal(reply.bodyUsed,false);
    assert.equal(f.calls.length,1);
  }
  for (const reply of [
    ...[{revision:6},{result:{revision:5}},{result:{revision:'6'}},{result:{revision:7}},
      {result:{revision:6},debug:'SYNTHETIC_RAW'},{result:{revision:6,raw:'SYNTHETIC_RAW'}}]
      .map(payload=>()=>Response.json(payload,{headers:appliedHeaders})),
    ...[{'X-Floky-Applied':'0'},{'Cache-Control':'private'},{'Content-Type':'text/html'},{'Content-Length':'1025'}]
      .map(extra=>()=>Response.json({result:{revision:6}},{headers:{...appliedHeaders,...extra}})),
    ()=>new Response(' '.repeat(1024)+'{"result":{"revision":6}}',{headers:appliedHeaders}),
    ()=>{throw Error('SYNTHETIC_DIAGNOSTIC');}
  ]) {
    const f=fixture();
    f.respond=reply;
    assert.deepEqual(await f.apply(await f.locate(),editable(),changes),{error:'unavailable'});
    assert.equal(f.calls.length,1);
  }
});

test('the same GET negotiates optional field discovery for reviewers only',async()=>{
  for (const instance of [self,saas]) {
    const f=fixture(instance);
    for (const model of [projection(),projection('reviewer'),withFields(),withFields('user')]) {
      const count=f.calls.length;
      f.respond=()=>response(model);
      assert.deepEqual(await f.read(),model.discovery && model.role==='user'?{error:'unavailable'}:{model});
      assert.equal(f.calls.length,count+1);
      assert.equal(f.calls.at(-1).options.headers['X-Floky-Fields'],'1');
    }
    f.respond=()=>response(projection());
    f.onReturn=p=>{p.discovery={partial:false,fields:[]};};
    assert.deepEqual(await f.read(),{error:'unavailable'});
  }
});

test('reviewer field metadata accepts only exact bounded paths, origins and methods',()=>{
  const {model}=fixture(), good=withFields();
  const validate=d=>model.valid({...good,discovery:d},flow);
  const {fields}=good.discovery, [a,b]=fields, [origin]=b.origins;
  const row=field=>validate({partial:false,fields:[field]});
  const method=value=>row({...b,origins:[{...origin,method:value}]});
  assert.ok(validate({partial:false,fields:[]}));
  for (const d of [undefined,null,{partial:0,fields},{partial:true},{fields},
    {partial:true,fields,script:''},{partial:true,fields:[a,a]},{partial:false,fields:[b,a]}]) {
    assert.equal(validate(d),false);
  }
  for (const patch of [{locked:1},{category:'unsupported'},{origins:[]},{value:'SYNTHETIC_RAW'},
    {origins:[origin,,origin]},{origins:[{...origin,code:'return 1;'}]}]) assert.equal(row({...a,...patch}),false);
  const maxPath=['x'.repeat(80),'y'.repeat(80),'z'.repeat(80),'a'.repeat(12)].join('.');
  assert.ok(row({...a,path:maxPath}));
  assert.ok(row({...a,path:'table'+'.a'.repeat(12)}));
  for (const path of [null,[],['x.y'],'table','table.','Table.column','table.*','a..b','table.1','foo.bar\n',
    'abc.'+'x'.repeat(81),maxPath+'a','x'+'.a'.repeat(13),'table.key=value','table.<script>']) {
    assert.equal(row({...a,path}),false);
  }
  for (const patch of [{step:-1},{step:4},{step:0.5},{step:'2'},{kind:'unknown'},{use:'execute'},
    {kind:'script'},{kind:'pill'},{method:undefined}]) {
    assert.equal(row({...b,origins:[{...origin,...patch}]}),false);
  }
  assert.ok(method('A'.repeat(80)+'.'+'_'.repeat(80)));
  for (const value of ['',null,[],'A.b.c','A b','A.b()','A.b\n','1A.b','A.1b','A.'+'b'.repeat(81)]) {
    assert.equal(method(value),false);
  }
  const blocked=structuredClone(good);
  Object.defineProperty(blocked.discovery.fields[0].origins[0],'method',{get(){throw Error('accessed');}});
  assert.equal(model.valid(blocked,flow),false);
  Object.defineProperty(blocked,'discovery',{get(){throw Error('accessed');}});
  assert.equal(model.valid(blocked,flow),false);
});

test('reviewer metadata enforces per-field, field-count and aggregate limits',()=>{
  const {model}=fixture(), data=withFields();
  function valid(count,size) {
    const origins=Array.from({length:size},(_,i)=>({step:1,kind:'include',use:'read',method:'A.read'+i}));
    data.discovery.fields=Array.from({length:count},(_,i)=>({category:'unknown',locked:false,
      path:'abc.field_'+String(i).padStart(3,'0'),origins}));
    return model.valid(data,flow);
  }
  assert.ok(valid(128,4));
  assert.ok(valid(32,16));
  assert.equal(valid(129,1),false);
  assert.equal(valid(33,16),false);
  assert.equal(valid(1,17),false);
});

test('unregistered sites and execution views stop before document injection',async()=>{
  const f = fixture(saas);
  for (const url of [undefined,'about:blank','http://example.service-now.com'+route,
    self.origin+route,'https://different.service-now.com'+route,saas.origin+'.invalid'+route,
    saas.origin+':8443'+route,'https://name@example.service-now.com'+route,
    saas.origin+'/now/home',saas.origin+route+'?view=execution',saas.origin+route+'%26view%3Dexecution']) {
    f.tab.url=url;
    assert.equal(await f.locate(),null);
  }
  assert.equal(f.injections.length,0);
  assert.equal(f.calls.length,0);
});

test('dedicated endpoints, matching origins, matching flows and one editor are mandatory',async()=>{
  for (const endpoint of ['/api/now/table/security',self.endpoint+'?q=1',self.origin+self.endpoint,'/api/x/a']) {
    const f = fixture({...self,endpoint});
    assert.equal(await f.locate(),null);
    assert.equal(f.injections.length,0);
  }
  for (const change of [f=>f.addFrame(), f=>{f.frame.location.hash='#/flow-designer/'+other;},
    f=>{f.frame.location.href=saas.origin+'/'+hash;}, f=>{f.editor=false;}]) {
    const f = fixture();
    change(f);
    assert.equal(await f.locate(),null);
    assert.equal(f.calls.length,0);
  }
  const standalone = fixture();
  standalone.tab.url = standalone.frame.location.href;
  assert.equal((await standalone.locate()).flow,flow);
});

test('permission errors and conflicting saves discard the response without reading its contents',async()=>{
  for (const [status,error] of [[401,'denied'],[403,'denied'],[409,'stale'],[429,'unavailable'],[500,'unavailable']]) {
    const f = fixture(), reply = new Response('SYNTHETIC_DIAGNOSTIC',{status});
    f.respond = ()=>reply;
    assert.deepEqual(await f.read(),{error});
    assert.equal(reply.bodyUsed,false);
    assert.equal(f.calls.length,1);
  }
});

test('missing projection or no-store marks, non-JSON, bad encoding and oversize replies fail closed',async()=>{
  const json = JSON.stringify({result:projection()});
  const replies = [
    ...[{'X-Floky-Projection':''},{'X-Floky-Projection':'2'},{'Cache-Control':'private'},
      {'Content-Type':'text/html'},{'Content-Length':'524289'}]
      .map(overrides=>()=>new Response(json,{headers:{...headers,...overrides}})),
    ()=>new Response(json+' '.repeat(524289),{headers}),
    ()=>new Response(new Uint8Array([255]),{headers}),
    ()=>new Response('{',{headers}),
    ()=>{throw Error('SYNTHETIC_DIAGNOSTIC');}
  ];
  for (const reply of replies) {
    const f = fixture();
    f.respond = reply;
    assert.deepEqual(await f.read(),{error:'unavailable'});
    assert.equal(f.calls.length,1);
    assert.equal(f.calls[0].options.signal.aborted,true);
  }
});

test('raw content is rejected at the response and panel boundaries, including reviewer data',async()=>{
  for (const change of [
    p=>{p.script='SYNTHETIC_RAW';}, p=>{p.steps[1].label='SYNTHETIC_RAW';},
    p=>{p.findings[0].value='SYNTHETIC_RAW';}, p=>{p.rules[0].field='SYNTHETIC_RAW';},
    p=>{p.findings[0].reason='SYNTHETIC_RAW';}
  ]) {
    const f = fixture(), model = projection('reviewer');
    change(model);
    f.respond = ()=>response(model);
    assert.deepEqual(await f.read(),{error:'unavailable'});
    f.respond = ()=>response(projection('reviewer'));
    f.onReturn = change;
    assert.deepEqual(await f.read(),{error:'unavailable'});
  }
  const f = fixture();
  f.respond = ()=>Response.json({result:projection(),message:'SYNTHETIC_RAW'},{headers});
  assert.deepEqual(await f.read(),{error:'unavailable'});
});

test('wrong flow, reviewer rules in user view, invalid paths and unsupported allow decisions are rejected',()=>{
  const f = fixture();
  for (const change of [
    p=>{p.version=2;}, p=>{p.flow=other;}, p=>{p.revision=-1;}, p=>{p.role='admin';},
    p=>{p.role='reviewer';p.findings[0].status='allow';},
    p=>{p.findings[0].status='allow';p.findings[0].source=null;},
    p=>{p.findings[0].status='allow';p.steps[2].kind='script';},
    p=>{p.rules=[rule];}, p=>{p.steps[2].parent=2;}, p=>{p.findings[0].via=[2,2];},
    p=>{p.findings[0].source=3;}, p=>{p.findings[0].sink=4;},
    p=>Object.assign(p.findings[0],{status:'allow',category:'credential'}),
    p=>Object.assign(p.findings[0],{status:'allow',channel:'email'}),
    p=>Object.assign(p.findings[0],{status:'allow',destination:'unknown'}),
    p=>{p.role='reviewer';p.rules=[{...rule,category:'credential',decision:'allow'}];}
  ]) {
    const model = projection();
    change(model);
    assert.equal(f.model.parse({result:model},flow),null);
  }
});

test('trusted save shortcuts and button presses invalidate prior reads, then settle under a new key',async()=>{
  const f = fixture(), before = await f.locate();
  f.event('keydown',{isTrusted:false,ctrlKey:true,code:'KeyS'});
  assert.equal((await f.locate()).key,before.key);
  f.save();
  assert.deepEqual(await f.read(before),{error:'stale'});
  assert.equal(f.calls.length,0);
  const saving = await f.locate();
  assert.equal(saving.serial,before.serial+1);
  assert.equal(saving.settling,true);
  assert.notEqual(saving.key,before.key);
  f.now+=1200;
  const current = await f.locate();
  assert.equal(current.settling,false);
  assert.deepEqual(await f.read(current),{model:projection()});
  f.event('click',{isTrusted:true,composedPath:()=>[{matches:selector=>selector.includes('저장')}]});
  assert.deepEqual(await f.read(current),{error:'stale'});
  assert.equal(f.calls.length,1);
});

test('save or navigation during fetch and during body streaming discards otherwise valid results',async()=>{
  for (const change of [f=>f.save(),f=>{f.frame.location.hash='#/flow-designer/'+other;},
    f=>f.event('hashchange')]) {
    const f = fixture();
    f.respond = ()=>{change(f);return response();};
    assert.deepEqual(await f.read(),{error:'stale'});
  }
  const f = fixture();
  f.respond = ()=>{
    const reply = response();
    const reader = reply.body.getReader();
    return {status:reply.status,headers:reply.headers,body:{getReader:()=>({
      async read() {
        const chunk = await reader.read();
        if (chunk.done) f.save();
        return chunk;
      }
    })}};
  };
  assert.deepEqual(await f.read(),{error:'stale'});
});
