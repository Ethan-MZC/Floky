'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const build=require('../enterprise/servicenow/build.cjs');
const {fixture,execute}=require('./security-ovh.test.cjs');

// Exercise the same reader and policy as a normal Flow but pass the root
// kind from the server, never from a client request or inferred trigger count.
const source=new vm.Script(build().replace('hierarchy(flow, policy.actions)',
  'hierarchy(flow, policy.actions, allowChild, true)'));
const read=(f,role='user',allowChild=()=>false)=>execute(f,role,source,'x_floky',{allowChild},true);
const trigger='sys_hub_trigger_instance_v2', components='sys_hub_flow_component';
const action='sys_hub_action_instance_v2', logic='sys_hub_flow_logic_instance_v2';
const values=inputs=>JSON.stringify({inputs:Object.entries(inputs).map(([name,value])=>({name,value}))});

function standalone(body='{{lookup.Record.caller_id.email}}'){
  const f=fixture(), t=f.tables, header=t.sys_hub_flow[0];
  header.type='subflow';
  t[trigger]=[];
  const lookup={...f.steps[3],flow:header.sys_id,order:'1',values:values({table:'incident'})};
  const send={...f.steps[1],order:'2',values:values({ah_to:'qa@partner.example',ah_body:body})};
  const output={...f.steps[7],flow:header.sys_id,order:'3',parent_ui_id:'',
    values:JSON.stringify({inputs:[],outputsToAssign:[{name:'accepted',value:'false'}]})};
  t[components]=[lookup,send,output];
  t[action]=[lookup,send];
  t[logic]=[output];
  return f;
}

test('a Subflow opened by itself has no fabricated trigger input or missing trigger gap',()=>{
  for(const role of ['user','reviewer']){
    const {status,result}=read(standalone(),role);
    assert.equal(status,200);
    assert.equal(result.rules.length,role==='user'?0:2);
    assert.deepEqual(result.steps.map(s=>s.kind),['trigger','lookup','email','assign_outputs']);
    assert.deepEqual(result.findings,[{source:1,via:[],sink:2,category:'contact',channel:'email',
      destination:'partner',status:'deny',reason:'policy',masked:false,bindings:[[1,1]]}]);
  }
});

test('standalone caller parameters and trigger aliases remain unresolved at the point of use',()=>{
  for(const path of ['subflow.email','inputs.email','subflow_inputs.email','trigger.current.caller_id.email']){
    const {status,result}=read(standalone('{{'+path+'}}'));
    assert.equal(status,200);
    assert.deepEqual(result.findings,[{source:null,via:[],sink:2,category:'unknown',channel:'email',
      destination:'partner',status:'unknown',reason:'reference',masked:false}]);
  }
});

test('a standalone root expands only authorized nested calls and never borrows parent arguments',()=>{
  const f=fixture();
  f.tables.sys_hub_flow[0].type='subflow';
  f.tables[trigger]=[];
  const restricted=read(f);
  assert.equal(restricted.result.steps.length,3);
  assert.ok(restricted.result.findings.some(row=>row.sink===2&&row.reason==='partial'));
  const {status,result}=read(f,'user',id=>id===f.steps[2].subflow);
  assert.equal(status,200);
  assert.equal(result.steps.length,18);
  assert.equal(result.steps[3].parent,2);
  assert.ok(result.findings.some(row=>row.sink===3&&row.reason==='reference'));
  assert.ok(result.findings.every(row=>row.source!==0&&row.sink!==0&&!row.bindings));
});

test('an ordinary Flow cannot opt into a standalone analysis by hiding its trigger',()=>{
  const f=standalone();
  f.tables.sys_hub_flow[0].type='flow';
  assert.equal(read(f).status,422);
  assert.equal(execute(f).status,403);
});

test('a standalone root requires a readable stable header, no trigger and matching component reads',()=>{
  for(const mutate of [
    t=>{t.sys_hub_flow=[];},
    t=>{t[trigger]=fixture().tables[trigger];},
    t=>{t[components]=[];},
    t=>{t[action].pop();},
    t=>{delete t[action][0].sys_mod_count;},
    t=>{let n=0;Object.defineProperty(t[action][0],'sys_mod_count',{get:()=>String(++n)});},
    t=>{let n=0;Object.defineProperty(t.sys_hub_flow[0],'sys_mod_count',{get:()=>String(++n)});}
  ]){
    const f=standalone();
    mutate(f.tables);
    const {status,result}=read(f);
    assert.ok([403,409,422].includes(status));
    assert.equal(result,null);
  }
});
