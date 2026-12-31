'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {fixture,execute}=require('./security-ovh.test.cjs');

// Synthetic saved V2 rows exercise the reader, analyzer and existing v1 panel
// contract. No definitions or payloads from the DVT instance are fixtures.
const exitLoop='7444b31c37063110ac85cdd734924bff';
const log='5bc1bcc6531003003bf1d9109ec587d4';
const arg='{{subflow.fork_request_sys_id}}';
const pack=(inputs,extra={})=>gzipSync(JSON.stringify({inputs,...extra})).toString('base64');
const findings=(result,sink)=>result.findings.filter(f=>f.sink===sink);
function saved(){
  const f=fixture();
  f.steps[12].logic_definition=exitLoop;
  f.steps[10].action_type=log;
  f.steps[10].values=pack([{name:'log_level',value:'warn'},{name:'log_message',value:arg}]);
  return f;
}

test('an empty Exit Loop nested under If is control only, and SDK Log traces its message across the call',()=>{
  const f=saved();
  for(const role of ['user','reviewer']){
    const {result}=execute(f,role);
    assert.deepEqual(result.steps[12],{id:12,parent:11,kind:'unknown'});
    assert.deepEqual(findings(result,12),[]);
    assert.equal(result.steps[10].kind,'log');
    assert.deepEqual(findings(result,10),[{source:0,via:[2],sink:10,category:'identifier',
      channel:'log',destination:'internal',status:'deny',reason:'unapproved',masked:false}]);
  }
  f.steps[9].values=pack([{name:'items',value:'{{lookup.Records}}'}]);
  assert.ok(findings(execute(f).result,9).some(x=>x.status==='unknown'));
});

test('Exit Loop rejects unverified inputs, conditions, assignments and a mismatched control id',()=>{
  for(const values of ['',pack([{name:'condition',value:'active=true'}]),
    pack([{name:'text',value:arg}]),pack([],{variables:[{name:'x',value:true}]}),
    pack([],{outputsToAssign:[{name:'x',value:arg}]}),pack([],{dynamicInputs:[{}]})]){
    const f=saved();
    f.steps[12].values=values;
    assert.ok(findings(execute(f).result,12).some(x=>x.status==='unknown'));
  }
  const f=saved();
  f.steps[12].logic_definition='b'.repeat(32);
  assert.ok(findings(execute(f).result,12).some(x=>x.reason==='unsupported'));
});

test('an Exit Loop cannot target a sibling loop or a loop in its caller',()=>{
  const f=saved();
  f.steps[12].parent_ui_id='';
  assert.ok(findings(execute(f).result,12).some(x=>x.reason==='unsupported'));
  const outer={...f.steps[9],sys_id:'b'.repeat(32),flow:f.steps[2].flow,ui_id:'outer',order:'2'};
  f.tables[outer.sys_class_name].push(outer);
  f.tables.sys_hub_flow_component.push(outer);
  Object.assign(f.steps[2],{parent_ui_id:outer.ui_id,order:'3'});
  const {result}=execute(f);
  assert.deepEqual(result.steps[3],{id:3,parent:2,kind:'subflow'});
  assert.equal(result.steps[2].kind,'loop');
  assert.ok(findings(result,13).some(x=>x.reason==='unsupported'));
});

test('SDK Log leaves a plain message unverified and only accepts a fixed, unprotected log level',()=>{
  const f=saved();
  for(const level of ['info','warn','error']){
    f.steps[10].values=pack([{name:'log_level',value:level},{name:'log_message',value:'plain note'}]);
    const {result}=execute(f);
    assert.deepEqual(findings(result,10).map(x=>[x.channel,x.status,x.reason]),[['log','unknown','literal']]);
    assert.doesNotMatch(JSON.stringify(result),/plain note|log_message|log_level/);
  }
  for(const extra of [{value:arg},{value:'info',sensitive:true},{value:'',parameter:{type:'password'}},
    {value:'debug'},{value:'info',scriptActive:true,script:'return unknown();'}]){
    f.steps[10].values=pack([{name:'log_level',...extra},{name:'log_message',value:arg}]);
    const rows=findings(execute(f).result,10);
    assert.ok(rows.some(x=>x.status==='unknown' && x.source===null));
    assert.ok(rows.some(x=>x.status==='deny' && x.source===0));
  }
});

test('SDK Log requires a readable parent and the exact action snapshot, honoring customer pins',()=>{
  const f=saved(),row=f.steps[10],parent=row.action_type_parent;
  row.action_type_parent='';
  f.tables.sys_hub_action_type_snapshot=[];
  assert.equal(execute(f).result.steps[10].kind,'action');
  f.tables.sys_hub_action_type_snapshot.push({sys_id:log,parent_action:parent});
  assert.equal(execute(f).result.steps[10].kind,'log');
  row.action_type_parent=parent;
  row.action_type='a'.repeat(32);
  assert.equal(findings(execute(f).result,10)[0].reason,'unmapped');
  f.policy.actions[parent]={kind:'log',snapshot:row.action_type,values:['log_message']};
  row.action_type=log;
  assert.equal(findings(execute(f).result,10)[0].reason,'unsupported');
});
