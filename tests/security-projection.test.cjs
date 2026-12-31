const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const read = file=>fs.readFileSync(require.resolve(file),'utf8');
const serverContext = vm.createContext({},{codeGeneration:{strings:false,wasm:false}});
vm.runInContext('Object.hasOwn=Number.isInteger=Array.prototype.includes=undefined;',serverContext);
const valid = vm.runInContext(read('../enterprise/servicenow/projection.js')+'\nvalidFlokyProjection',serverContext);
const source = require('../enterprise/servicenow/server-source.cjs');
const analyze = vm.runInContext(source('analyzer.js')+'\nanalyzeFlokySecurity',serverContext);
const browser = vm.runInNewContext(read('../extension/security-model.js')+'\nglobalThis.flokySecurityModel');
const flow = 'a'.repeat(32);

function sample() {
  const path={category:'contact',channel:'http',destination:'partner',masked:true};
  return {version:1,flow,role:'reviewer',revision:4,
    steps:['trigger','lookup','subflow','transform','http'].map((kind,id)=>({kind,id,parent:id>2?2:null})),
    findings:[{...path,source:1,via:[2,3],sink:4,status:'allow',reason:'policy'}],
    rules:[{...path,decision:'allow'}]};
}
function check(p,expected,id=flow) {
  assert.equal(browser.valid(p,id),expected,'browser model');
  assert.equal(valid(p,id),expected,'server projection');
}

function mail() {
  const p=sample();
  p.steps[4].kind='email';
  p.rules=[];
  Object.assign(p.findings[0],{source:0,via:[2],channel:'email',masked:false,status:'deny',bindings:[[1,1]]});
  return p;
}

test('v1 mail denials may carry bounded contact mappings from the trigger or a lookup for either role',()=>{
  for(const role of ['user','reviewer']) for(const source of [0,1]) for(const destination of ['partner','internal','external']){
    const p=mail();
    p.role=role;
    const f=p.findings[0];
    Object.assign(f,{source,destination});
    check(p,true);
    f.bindings=[[1,1],[1,2],[1,3],[1,4],[1,5],[2,1],[9,4],[10,5]];
    f.reason='unapproved';
    check(p,true);
    assert.deepEqual(browser.parse(JSON.parse(JSON.stringify({result:p})),flow),p);
    p.steps[3].kind='subflow';
    p.steps[4].parent=3;
    f.via=[2,3];
    check(p,true);
    p.steps[4].parent=null;
    f.via=[];
    check(p,true);
    delete f.bindings;
    check(p,true);
  }
});

test('mail mappings cannot imply delivery through a different step, conversion or disconnected Subflow',()=>{
  for (const fields of [
    {source:null},{source:2,via:[]},{source:3,via:[]},{via:[]},{via:[2,3]},
    {channel:'http'},{channel:'unknown'},{category:'credential'},{category:'personal'},
    {status:'allow'},{status:'review'},{status:'unknown'},{masked:true},{masked:0},
    {reason:'dlp'},{reason:'credential'},{reason:'dynamic'},{reason:'unsupported'},
    {destination:'unknown'},{destination:'example.test'},{input:'SYNTHETIC_PRIVATE'}
  ]) {
    const p=mail();
    Object.assign(p.findings[0],fields);
    check(p,false);
  }
  for(const change of [
    p=>p.steps[4].kind='http',
    p=>p.steps[4].parent=null,
    p=>{p.steps[3].kind='subflow';p.steps[4].parent=3;},
    p=>{p.steps[3].kind='subflow';p.steps[3].parent=null;p.steps[4].parent=3;p.findings[0].via=[2,3];},
    p=>{p.steps[1].kind='action';p.findings[0].source=1;},
    p=>{p.steps[3].kind='set_variables';p.findings[0].via=[2,3];},
    p=>{p.steps[3].kind='custom';p.findings[0].via=[2,3];}
  ]) {
    const p=mail();
    change(p);
    check(p,false);
  }
});

test('contact and mail input codes are unique ordered integer pairs, never arbitrary fields or labels',()=>{
  for(const value of [
    undefined,null,{},[],1,'Caller',[[1]],[[1,1,1]],[[1,1],[1,1]],[[1,2],[1,1]],[[2,1],[1,5]],
    [[1,1],[1,2],[1,3],[1,4],[1,5],[2,1],[2,2],[2,3],[2,4]],
    {0:[1,1],length:1},[{0:1,1:1,length:2}],['SYNTHETIC_PRIVATE'],[['caller_id.email','ah_body']],
    [[11,1]],[[1,6]],...[-1,0,1.1,NaN,Infinity,false,true,null,'1',{},[1]].flatMap(code=>[[[code,1]],[[1,code]]])
  ]) {
    const p=mail();
    p.findings[0].bindings=value;
    check(p,false);
    assert.equal(browser.parse({result:p},flow),null);
  }
});

test('both validators reject sparse or augmented bindings and never invoke accessors or serializers',()=>{
  let invoked=false;
  const unexpected=()=>{invoked=true;return 'SYNTHETIC_PRIVATE';};
  for(const change of [
    row=>Object.defineProperty(row,'bindings',{get:unexpected}),
    row=>Object.defineProperty(row,'bindings',{enumerable:false}),
    row=>{Object.setPrototypeOf(row,{bindings:row.bindings});delete row.bindings;},
    row=>{row.bindings.raw='SYNTHETIC_PRIVATE';},
    row=>{row.bindings[0].raw='SYNTHETIC_PRIVATE';},
    row=>{delete row.bindings[0];},
    row=>{delete row.bindings[0][0];},
    row=>Object.defineProperty(row.bindings,'0',{get:unexpected}),
    row=>Object.defineProperty(row.bindings[0],'1',{get:unexpected}),
    row=>Object.defineProperty(row.bindings,'toJSON',{value:unexpected}),
    row=>Object.setPrototypeOf(row.bindings[0],{toJSON:unexpected}),
    row=>Object.defineProperty(row.bindings[0],'extra',{value:'SYNTHETIC_PRIVATE'})
  ]) {
    const p=mail();
    change(p.findings[0]);
    check(p,false);
  }
  assert.equal(invoked,false);
});

function lookup() {
  const p=sample();
  p.steps[4].kind='lookup';
  p.findings=[{source:0,via:[2,3],sink:4,category:'identifier',channel:'lookup',destination:'internal',
    masked:false,status:'review',reason:'input'}];
  p.rules=[];
  return p;
}

test('known lookup inputs can come directly from a trigger, a lookup, or through a Subflow and transform',()=>{
  const p=lookup();
  check(p,true);
  check({...p,role:'user'},true);
  const row=p.findings[0];
  check({...p,findings:[{...row,source:1,masked:true}]},true);
  check({...p,findings:[{...row,via:[],sink:1}]},true);
  check({...p,findings:[{...row,category:'credential',status:'deny',reason:'credential'}]},true);
});

test('lookup evidence never grants permission and cannot be projected as an outbound channel',()=>{
  for (const fields of [
    {category:'credential'}, {category:'unknown'}, {category:'other'}, {masked:'false'},
    {source:null}, {source:2,via:[3]}, {via:[1,2]}, {sink:3,via:[2]},
    {destination:'external'}, {destination:'partner'}, {destination:'unknown'},
    {channel:'log'}, {channel:'unknown'}, {status:'allow',reason:'policy'},
    {status:'deny',reason:'credential'}, {status:'unknown',reason:'unsupported'},
    {category:'credential',reason:'credential'}, {category:'credential',status:'deny'},
    {reason:'policy'}, {reason:'opaque'}, {condition:'SYNTHETIC_PRIVATE'}
  ]) {
    const p=lookup();
    Object.assign(p.findings[0],fields);
    check(p,false);
  }
  for (const decision of ['deny','allow']) {
    const p=lookup();
    p.rules=[{category:'identifier',channel:'lookup',destination:'internal',masked:false,decision}];
    check(p,false);
  }
});

test('strict pair replay counts Subflow lookup arguments separately from direct conditions',t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'floky-lookup-'));
  const roles=['user','reviewer'];
  const files=roles.map(role=>path.join(folder,role+'.json'));
  t.after(()=>{
    for (const file of files) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  });
  const p=lookup();
  p.flow='1'.repeat(32);
  for (const nested of [true,false]) {
    if (!nested) Object.assign(p.findings[0],{sink:1,via:[]});
    files.forEach((file,i)=>fs.writeFileSync(file,JSON.stringify({result:{...p,role:roles[i]}})));
    const run=spawnSync(process.execPath,[require.resolve('./security-pdi-replay.cjs'),'--expect-trace',...files],
      {encoding:'utf8',windowsHide:true});
    assert.equal(run.status,nested?0:1,run.stderr);
    const summary=JSON.parse(run.stdout.split('\n')[0]);
    assert.equal(summary.lookupInputs,1);
    assert.equal(summary.lookupArgumentPaths,nested?1:0);
    assert.equal(summary.decisions.review,1);
    assert.match(run.stdout,/do not establish transmission/);
  }
});

test('analyzer output and serialized projections match the browser for both roles',()=>{
  const definition='c'.repeat(32), query='d'.repeat(32);
  const policy={revision:3,actions:{[definition]:{kind:'log',values:['message']},
      [query]:{kind:'lookup',table:'table',conditions:['conditions']}},
    hosts:{},fields:{'task.number':'identifier'},
    rules:[{category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'}]};
  const document={flow,trigger:{table:'task'},steps:[
    {order:1,id:'event',type:'action',definition,parent:'',inputs:[{name:'message',value:'{{trigger.current.number}}'}]},
    {order:2,id:'other',type:'unknown',parent:'',inputs:[]},
    {order:3,id:'query',type:'action',definition:query,parent:'',inputs:[
      {name:'table',value:'task'},{name:'conditions',value:'number={{trigger.current.number}}'}
    ]}
  ]};
  for (const role of ['user','reviewer']) {
    const p=analyze(document,policy,role);
    assert.equal(p.rules.length,role==='user'?0:1);
    assert.deepEqual([...p.findings].map(f=>f.status),['allow','unknown','review']);
    assert.equal(p.findings[2].channel,'lookup');
    assert.equal(p.findings[2].reason,'input');
    check(p,true);
    check(JSON.parse(JSON.stringify(p)),true);
  }
});

test('a reviewer projection can only be reduced to user after removing all rules',()=>{
  const p=sample();
  check(p,true);
  check({...p,role:'user'},false);
  check({...p,role:'user',rules:[]},true);
  check({...p,role:'admin',rules:[]},false);
  check({...p,rules:[]},false);
  for (const fields of [{category:'personal'},{channel:'log'},{destination:'internal'},
      {masked:false},{decision:'deny'}]) {
    check({...p,rules:[{...p.rules[0],...fields}]},false);
  }
});

test('unknown sources and incomplete paths remain representable without granting allow',()=>{
  const p=sample();
  const gap={source:null,via:[2,3],sink:4,category:'unknown',channel:'unknown',destination:'unknown',
    status:'unknown',reason:'opaque',masked:false};
  for (const status of ['unknown','deny','review']) {
    check({...p,findings:[{...gap,status}]},true);
    check({...p,findings:[{...gap,status,sink:0,via:[]}]},true);
  }
  check({...p,findings:[{...gap,status:'allow'}]},false);
  for (const via of [[0],[1,1],[3,2],[4],[-1],['2'],null])
    check({...p,findings:[{...gap,via}]},false);
});

function missing(reason,kind,channel='unknown',destination='unknown') {
  const p=sample();
  p.steps[4].kind=kind;
  p.findings=[{source:null,via:[],sink:4,category:'unknown',channel,destination,
    status:'unknown',reason,masked:false}];
  p.rules=[];
  return p;
}

test('a Custom Action can pass a value to a supported sink within the same call',()=>{
  for(const channel of ['email','http','log','write','lookup']){
    const p=channel==='lookup'?lookup():sample();
    p.steps[3].kind='custom';
    p.steps[4].kind=channel;
    if(channel!=='lookup'){
      const destination=['write','log'].includes(channel)?'internal':'partner';
      Object.assign(p.findings[0],{channel,destination});
      Object.assign(p.rules[0],{channel,destination});
    }
    check(p,true);
    check({...p,role:'user',rules:[]},true);
    // A Custom Action is neither a call boundary nor a Subflow return.
    p.steps[3].parent=null;
    check(p,false);
    p.steps[3].parent=2;
    p.steps[4].parent=null;
    check(p,false);
  }
});

test('only internal logging can terminate a classified path at a Custom Action',()=>{
  const p=sample();
  p.steps[4].kind='custom';
  const log={channel:'log',destination:'internal'};
  Object.assign(p.findings[0],log);
  Object.assign(p.rules[0],log);
  check(p,true);
  check({...p,role:'user',rules:[]},true);
  check({...p,rules:[]},false);
  const row=p.findings[0];
  check({...p,findings:[{...row,status:'deny',reason:'credential',category:'credential'}]},true);
  check({...p,findings:[{...row,source:0,via:[2],status:'deny'}]},true);
  check({...p,findings:[{...row,via:[]}]},false);
  check({...p,findings:[{...row,source:3,via:[]}]},false);
  check({...p,findings:[{...row,script:'SYNTHETIC_PRIVATE'}]},false);
  for(const fields of [{channel:'custom'},{channel:'http'},{channel:'email'},{channel:'write'},
    {channel:'lookup'},{destination:'external'},{destination:'partner'},{destination:'unknown'}]){
    const rules=[{...p.rules[0],...fields}];
    check({...p,rules,findings:[{...row,...fields}]},false);
    for(const status of ['unknown','deny','review']){
      check({...p,rules:[],findings:[{...row,...fields,status}]},false);
    }
  }
});

test('a Custom Action inspection gap cannot stand in for a logged value or an approval',()=>{
  for(const reason of ['partial','opaque','unsupported','reference','rest','scoped']){
    const p=missing(reason,'custom');
    check(p,true);
    check({...p,role:'user'},true);
    for(const fields of [{status:'deny'},{status:'allow'},{source:1},{via:[2]},
      {category:'personal'},{masked:true},{destination:'internal'},{raw:'SYNTHETIC_PRIVATE'}])
      check({...p,findings:[{...p.findings[0],...fields}]},false);
  }
  for(const reason of ['unmapped','conditional','literal','unclassified','policy'])
    check(missing(reason,'custom'),false);
  for(const reason of ['literal','reference']){
    check(missing(reason,'custom','log','internal'),true);
    check(missing(reason,'custom','log','partner'),false);
    check(missing(reason,'custom','email','internal'),false);
  }
});

test('literal pattern hits never certify an allow or carry input text across the projection',()=>{
  const p=missing('dlp','email','email','partner');
  const hit=p.findings[0];
  Object.assign(hit,{category:'credential',status:'deny'});
  check(p,true);
  check({...p,role:'user'},true);
  for(const change of [{status:'allow'},{status:'review'},{category:'identifier'},{channel:'log'},
    {via:[2]},{source:0},{source:1},{source:2,via:[3],status:'allow'},{raw:'SYNTHETIC_PRIVATE'}])
    check({...p,findings:[{...hit,...change}]},false);
  Object.assign(hit,{source:2,via:[3],category:'contact',status:'review'});
  check(p,true);
  p.steps[4].parent=null;
  check(p,false);
  for(const reason of ['rest','scoped']) check(missing(reason,'email'),false);
});

test('wallet and RPC evidence stays categorical across the server and panel boundary',()=>{
  for (const category of ['wallet_address','rpc_endpoint']) {
    const p=sample();
    p.rules[0].category=p.findings[0].category=category;
    check(p,true);
    const d=missing('dlp','log','log','internal');
    Object.assign(d.findings[0],{category,status:'deny'});
    d.rules=[{category,channel:'log',destination:'internal',masked:false,decision:'deny'}];
    check(d,true);
    check({...d,role:'user',rules:[]},true);
    check({...d,role:'user'},false);
    for (const extra of [{status:'allow'},{bindings:[[1,1]]},{raw:'SYNTHETIC_PRIVATE'},
      {field:'u_demo.u_wallet'},{category:'https://rpc.invalid'}])
      check({...d,findings:[{...d.findings[0],...extra}]},false);
    check({...d,rules:[{...d.rules[0],field:'u_demo.u_wallet'}]},false);
  }
});

test('literal, unresolved reference and unmapped action describe only missing evidence in both roles',()=>{
  const cases=[missing('reference','lookup'),missing('unmapped','action'),
    missing('conditional','assign_outputs'),missing('conditional','set_variables')];
  for (const channel of ['email','http','log','write']) {
    for (const reason of ['literal','reference']) cases.push(missing(reason,channel,channel,'internal'));
  }
  for (const p of cases) {
    for (const role of ['reviewer','user']) {
      const packet=JSON.parse(JSON.stringify({result:{...p,role}}));
      check(packet.result,true);
      assert.equal(browser.parse(packet,flow),packet.result);
    }
    for (const fields of [
      {status:'allow'},{status:'deny'},{status:'review'},{source:0},{source:1},{via:[2]},
      {category:'contact'},{category:'credential'},{masked:'false'},
      {reason:'SYNTHETIC_PRIVATE'},{destination:'SYNTHETIC_PRIVATE'},{channel:'SYNTHETIC_PRIVATE'},
      {value:'SYNTHETIC_PRIVATE'},{pill:'SYNTHETIC_PRIVATE'},{definition:'SYNTHETIC_PRIVATE'}
    ]) {
      const bad={...p,findings:[{...p.findings[0],...fields}]};
      check(bad,false);
      assert.equal(browser.parse({result:bad},flow),null);
    }
  }
  for (const bad of [
    missing('literal','email'),missing('literal','email','http'),missing('literal','lookup','lookup'),
    missing('reference','email','write'),missing('reference','lookup','lookup','internal'),
    missing('conditional','lookup'),missing('conditional','set_variables','email'),
    missing('unmapped','unknown'),missing('unmapped','action','email'),
    missing('unmapped','action','unknown','partner')
  ]) check(bad,false);
  for (const reason of ['literal','reference','unmapped']) {
    for (const p of [sample(),lookup()]) {
      p.findings[0].reason=reason;
      check(p,false);
    }
  }
});

test('variable assignments and nested Subflow outputs can carry an allowed value or a lookup condition',()=>{
  for (const p of [sample(),lookup()]) {
    const kind=p.steps[4].kind;
    p.steps=['trigger','lookup','subflow','if','set_variables','assign_outputs','transform',kind]
      .map((kind,id)=>({kind,id,parent:[null,null,null,2,3,3,null,null][id]}));
    Object.assign(p.findings[0],{via:[2,4,5,6],sink:7});
    check(p,true);
    check({...p,role:'user',rules:[]},true);
    const row=p.findings[0];
    check({...p,findings:[{...row,via:[2,3,4,5,6]}]},false);
    check({...p,findings:[{...row,via:[2,4,6]}]},false);
    check({...p,findings:[{...row,via:[4,5,6]}]},false);
    // A return from a sibling call must not stand in for the selected call.
    const sibling=structuredClone(p);
    sibling.steps[3]={id:3,parent:null,kind:'subflow'};
    sibling.steps[4].parent=2;
    check(sibling,false);
    check({...p,findings:[{...row,via:[2,5,4,6]}]},false);
    check({...p,findings:[{...row,via:[2,4,5,6],output:'SYNTHETIC_PRIVATE'}]},false);
    p.steps[5].parent=2;
    check(p,true);
    // The presence of a call earlier in the path cannot stand in for ancestry.
    p.steps[5].parent=null;
    check(p,false);
    p.steps[5].parent=3;
    p.steps[3].parent=null;
    check(p,false);
    // A top-level assignment may still appear as a diagram node in legacy responses.
    p.findings[0].via=[4,6];
    check(p,true);
  }
});

test('only items from an enclosing loop and a visible lookup can be projected through that loop',()=>{
  for (const p of [sample(),lookup()]) {
    const last=p.steps[4].kind;
    p.steps=['trigger','lookup','loop','subflow','transform',last]
      .map((kind,id)=>({kind,id,parent:[null,null,null,2,3,3][id]}));
    Object.assign(p.findings[0],{source:1,via:[2,3,4],sink:5});
    check(p,true);
    check({...p,role:'user',rules:[]},true);
    for(const change of [
      q=>q.findings[0].source=0,
      q=>q.steps[1].kind='transform',
      q=>q.steps[5].parent=2,
      q=>q.steps[3].parent=null,
      q=>q.steps[4].kind='loop',
      q=>q.findings[0].via=[2,4],
      q=>q.steps[5].parent=null
    ]){
      const bad=structuredClone(p);
      change(bad);
      check(bad,false);
    }
  }
});

test('every wire field is required, extra keys and arbitrary values are rejected at all levels',()=>{
  for (const select of [p=>p,p=>p.steps[1],p=>p.rules[0],p=>p.findings[0]]) {
    for (const key of Object.keys(select(sample()))) {
      const p=sample();
      delete select(p)[key];
      check(p,false);
    }
    for (const key of ['raw','__proto__','constructor','prototype','hasOwnProperty']) {
      const p=sample();
      Object.defineProperty(select(p),key,{value:'SYNTHETIC_PRIVATE',enumerable:true});
      check(JSON.parse(JSON.stringify(p)),false);
    }
  }
  for (const fields of [{category:'other'},{destination:'other'},{channel:'other'},{masked:'true'},
    {source:'1'},{source:4},{source:null},{sink:8},{sink:1.5},{status:'approved'},{reason:'other'}]) {
    const p=sample();
    Object.assign(p.findings[0],fields);
    check(p,false);
  }
  for (const invalid of [null,[],{},'invalid',true,123]) check(invalid,false);
});

test('allow requires a known source, supported via steps, channel, policy and non-credential class',()=>{
  const p=sample();
  for (const mutate of [
    q=>q.steps[1].kind='action',q=>q.steps[2].kind='script',q=>q.steps[4].kind='email',
    q=>q.findings[0].reason='unsupported',q=>q.rules[0].decision='unknown',
    q=>q.rules[0].category=q.findings[0].category='credential',
    q=>q.rules[0].destination=q.findings[0].destination='unknown'
  ]) {
    const q=sample();
    mutate(q);
    check(q,false);
  }
  p.findings[0].source=0;
  check(p,true);
  p.findings[0].category='credential';
  check({...p,role:'user',rules:[]},false);
  p.findings[0].status='deny';
  p.findings[0].reason='credential';
  check({...p,role:'user',rules:[]},true);
});

test('identity, step indices, integer limits and all collection caps match the extension',()=>{
  const p=sample();
  check(p,false,'b'.repeat(32));
  for (const id of [flow.toUpperCase(),'abc',1,null]) check({...p,flow:id},false,id);
  for (const revision of [-1,0.5,2147483648,Infinity,NaN,'0']) check({...p,revision},false);
  for (const mutate of [
    q=>q.version=2,q=>q.steps=[],q=>q.steps[0].kind='action',q=>q.steps[1].id=2,
    q=>q.steps[1].kind='trigger',q=>q.steps[2].parent=0,q=>q.steps[3].parent=3,
    q=>q.steps[3].parent=4,q=>q.steps[3].parent=1.5
  ]) {
    const q=sample();
    mutate(q);
    check(q,false);
  }
  const steps=Array.from({length:500},(_,id)=>({id,parent:null,kind:id===0?'trigger':id===499?'http':'transform'}));
  const via=Array.from({length:16},(_,i)=>i+1);
  const f={...p.findings[0],via,source:0,sink:499};
  const full={...p,steps,revision:2147483647,rules:Array(256).fill(p.rules[0]),findings:Array(1000).fill(f)};
  check(full,true);
  check({...full,steps:[...steps,{id:500,kind:'unknown',parent:null}]},false);
  check({...full,rules:[...full.rules,p.rules[0]]},false);
  check({...full,findings:[...full.findings,f]},false);
  check({...full,findings:[{...f,via:[...via,17]}]},false);
});

test('server rejects non-JSON accessors, inherited values, serialization hooks and sparse arrays',()=>{
  let invoked=false;
  const unexpected=()=>{invoked=true;return 'SYNTHETIC_PRIVATE';};
  for (const mutate of [
    p=>Object.defineProperty(p,'role',{get:unexpected}),
    p=>Object.defineProperty(p.steps,'1',{get:unexpected}),
    p=>Object.defineProperty(p.findings[0],'toJSON',{value:unexpected}),
    p=>Object.setPrototypeOf(p,{toJSON:unexpected}),
    p=>{Object.setPrototypeOf(p,{role:p.role});delete p.role;},
    p=>Object.setPrototypeOf(p.rules[0],{unapproved:true}),
    p=>{delete p.findings[0].via[0];},
    p=>{p.steps.extra='SYNTHETIC_PRIVATE';}
  ]) {
    const p=sample();
    mutate(p);
    assert.equal(valid(p,flow),false);
  }
  assert.equal(invoked,false);
  check(Object.assign(Object.create(null),sample()),true);
});
