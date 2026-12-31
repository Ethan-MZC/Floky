'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('../enterprise/servicenow/server-source.cjs');
const separated = require('../enterprise/servicenow/build-separated.cjs');
const {fixture,execute} = require('./security-ovh.test.cjs');
const analyze = vm.runInNewContext(source('analyzer.js')+'\nanalyzeFlokySecurity', {},
  {contextCodeGeneration:{strings:false,wasm:false}});
const root='a'.repeat(32), copy='b'.repeat(32), child='c'.repeat(32);
const lookup='d'.repeat(32), log='e'.repeat(32), guard='f'.repeat(32);

function policy() {
  return {revision:4, fields:{'u_request.ref':'identifier','u_request.signer.email':'contact'},
    flowFields:{
      [root]:{'u_request.ref':'credential','u_vault.address':'internal'},
      [copy]:{'u_vault.address':'free_text'},
      [child]:{'u_vault.address':'credential'}
    },
    actions:{[lookup]:{kind:'lookup',table:'table',output:'Record',conditions:['conditions']},
      [log]:{kind:'log',values:['message']},[guard]:{kind:'if'}}, hosts:{},
    rules:[{category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'}]};
}
function saved() {
  const step=(order,definition,values,other={})=>({id:'step_'+order,order,parent:'',type:'action',definition,
    inputs:Object.entries(values).map(([name,value])=>({name,value})),...other});
  const nested={flow:child,trigger:{table:null},steps:[
    step(1,lookup,{table:'u_vault',conditions:'vault={{subflow.request.vault}}'}),
    step(2,log,{message:'{{step_1.Record.address|string}}'}),
    step(3,log,{message:'{{subflow.request.signer.email}}'})
  ]};
  return {flow:root,trigger:{table:'u_request'},steps:[
    step(1,guard,{}, {type:'logic',logic:{condition:'{{trigger.current.ready}}=true'}}),
    step(2,log,{message:'{{trigger.current.ref}} {{trigger.current.ref}}'},{parent:'step_1'}),
    step(3,'',{request:'{{trigger.current}}'},{type:'subflow',child:nested,target:child}),
    step(4,log,{message:'{{trigger.current.address}}'})
  ]};
}
function check(doc, config, role) {
  const result=structuredClone(analyze(doc,config,role,true));
  assert.ok(globalThis.flokySecurityModel.valid(result,doc.flow));
  assert.doesNotMatch(JSON.stringify(result),/u_request|u_vault|flowFields|signer|address|\{\{/);
  assert.equal(result.rules.length,role==='reviewer'?config.rules.length:0);
  return result.findings.map(f=>[f.sink,f.category,f.status]);
}

test('each root classifies exact trigger and nested lookup paths, without mutating a shared policy',()=>{
  const doc=saved(), config=policy(), before=structuredClone(config);
  for(const role of ['user','reviewer']){
    assert.deepEqual(check(doc,config,role),[
      [2,'credential','deny'],[4,'unknown','unknown'],[5,'internal','deny'],
      [6,'contact','deny'],[7,'unknown','unknown']
    ]);
    assert.deepEqual(check({...doc,flow:copy},config,role),[
      [2,'identifier','allow'],[4,'unknown','unknown'],[5,'free_text','review'],
      [6,'contact','deny'],[7,'unknown','unknown']
    ]);
    const legacy={...config};
    delete legacy.flowFields;
    assert.deepEqual(check({...doc,flow:'1'.repeat(32)},config,role),check(doc,legacy,role));
  }
  assert.deepEqual(config,before);
});

test('local field discovery uses resolved references, never input labels, bare tables or hidden branches',()=>{
  const doc=saved(), config=policy();
  doc.steps[1].inputs[0].displayValue='{{trigger.current.display_only}}';
  doc.steps[3].inputs[0].value+=' {{step_1.Record.unresolved}}';
  doc.steps.push({...doc.steps[3],id:'step_5',order:5,
    inputs:[{name:'message',scriptActive:true,script:'unsupported()',value:'{{trigger.current.inactive}}'}]},
    {...doc.steps[2].child.steps[0],id:'step_6',order:6,parent:'step_1',inputs:[{name:'table',value:'u_hidden'}]},
    {...doc.steps[3],id:'step_7',order:7,inputs:[{name:'message',value:'{{step_6.Record.address}}'}]});
  assert.deepEqual(source.discoverFlowFields(doc,config),[
    'u_request.address','u_request.ready','u_request.ref','u_request.signer.email','u_request.vault','u_vault.address'
  ]);
  // Neither discovery nor assigning a label to a guard creates a transfer.
  const findings=check(doc,config,'user');
  config.flowFields[root]['u_request.ready']='credential';
  assert.deepEqual(check(doc,config,'user'),findings);
});

test('invalid maps, malformed IDs, unknown classes and weakened global labels fail closed for every root',()=>{
  const doc=saved(), config=policy();
  config.fields['u_vault.key']='credential';
  for(const flowFields of [null, [], 'invalid', {'*':{}}, {[copy.toUpperCase()]:{}}, {[root]:null}, {[root]:[]},
    {[copy]:{'u_request.ref':'free_text'}}, {[copy]:{'u_vault.key':'identifier'}},
    {[root]:{'u_vault':'contact'}}, {[root]:{'u_vault.*':'contact'}}, {[root]:{'u_vault.key':'unknown'}},
    {[root]:{'u_vault.address':{}}}, JSON.parse('{"__proto__":{}}')]){
    assert.throws(()=>analyze(doc,{...config,flowFields},'user'),/Invalid security configuration/);
  }
  config.flowFields[root]['u_vault.key']='credential';
  assert.doesNotThrow(()=>analyze(doc,config,'reviewer'));
});

test('direct and published decisions agree, stale policy revisions expire and the cache contains no paths',()=>{
  const f=fixture(), scope='x_floky', publisher='7'.repeat(32);
  const id=f.steps[1].flow, snapshot=f.steps[3].flow, parent=f.tables.sys_hub_flow_snapshot[0].parent_flow;
  const pair=separated({scope,catalog:'test_results',generation:1,maxAge:300,publisher,
    roots:{[id]:[snapshot]},publishedParents:{[snapshot]:parent}});
  const records=new Map(), warnings=[];
  const platform={GlideDateTime:class {getNumericValue(){return '1800000000000';}},
    sn_scoped_cache:{ScopedCacheManager:{
      get:(_,key)=>records.get(key)??null,put:(_,key,value)=>records.set(key,value),
      flushScopedCache:(_,key)=>records.delete(key)
    }},
    publisherGs:{getUserID:()=>publisher,getUser:()=>({getRoles:()=>[]}),getSession:()=>({isInteractive:()=>false}),
      getProperty:()=>JSON.stringify(f.policy),warn:message=>warnings.push(message)}};
  const publishThenGet='(function(gs){'+pair.publish+'})(publisherGs);\n'+pair.results;
  const read=(role,script=pair.results)=>execute(f,role,script,scope,platform);
  f.policy.flowFields={[id]:{'incident.sys_id':'credential'}};
  const cached=read('user',publishThenGet);
  assert.equal(cached.status,200);
  assert.equal(cached.result.findings.find(f=>f.sink===3).status,'deny');
  assert.deepEqual(cached.result,execute(f,'user').result);
  assert.deepEqual(read('reviewer').result,execute(f,'reviewer').result);
  assert.doesNotMatch([...records.values()].join(''),/flowFields|incident|sys_id|caller_id/);
  delete f.policy.flowFields;
  f.policy.revision++;
  assert.equal(read('user').status,409);
  assert.equal(read('user',publishThenGet).result.findings.find(f=>f.sink===3).status,'review');
  assert.deepEqual(warnings,[]);
});
