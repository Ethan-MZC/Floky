'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {fixture,execute}=require('./security-ovh.test.cjs');

// Use synthetic saved V2 rows throughout, including the reader and panel
// contract. A recognized condition says nothing about which path executes.
const approval='f8f2e9920b10030085c083eb37673abd';
const pack=(inputs,extra={})=>gzipSync(JSON.stringify({inputs,...extra})).toString('base64');
const guard=term=>pack([{name:'condition',value:term+'^EQ'}]);
const mail=value=>pack([{name:'ah_to',value:'qa@partner.example'},{name:'ah_body',value}]);
const rows=(result,sink)=>result.findings.filter(x=>x.sink===sink);
function sdkFixture(){
  const f=fixture();
  for(const n of [3,4]) delete f.policy.actions[f.steps[n].action_type_parent];
  f.steps[4].values=pack([{name:'table',value:'u_synthetic_request'}]);
  return f;
}
function checked(result,id){
  assert.equal(result.steps[id].kind,'if');
  assert.deepEqual(rows(result,id),[]);
}
function unknown(result,id){
  const findings=rows(result,id);
  assert.ok(findings.length && findings.every(x=>x.status==='unknown'),JSON.stringify(findings));
}

test('a filter-only lookup policy inherits the exact SDK output without borrowing classification from the filter',()=>{
  const f=fixture(),row=f.steps[3],model=f.policy.actions[row.action_type_parent];
  delete model.output;
  const log=f.steps[10];
  log.action_type='5bc1bcc6531003003bf1d9109ec587d4';
  log.values=pack([{name:'log_level',value:'info'},{name:'log_message',value:'{{lookup.Record.owner}}'}]);
  f.steps[5].values=guard('{{many.Count}}>0^{{lookup.status}}=1');
  for(const role of ['user','reviewer']){
    const {result}=execute(f,role);
    checked(result,5);
    const [item]=rows(result,10);
    assert.deepEqual([item.status,item.reason,item.source],['unknown','unclassified',3]);
    assert.ok(!Object.hasOwn(model,'output'));
  }
  f.policy.fields['u_synthetic_request.owner']='contact';
  assert.equal(rows(execute(f).result,10)[0].status,'deny');
  for(const other of [{output:'Other'},{snapshot:'f'.repeat(32)},{conditions:['other']},{table:'other'}]){
    f.policy.actions[row.action_type_parent]={...model,...other};
    unknown(execute(f).result,10);
  }
  f.policy.actions[row.action_type_parent]=model;
  row.action_type=f.steps[4].action_type;
  unknown(execute(f).result,10);
});

test('visible SDK list Count and single lookup status can be checked together as conditions',()=>{
  const f=sdkFixture();
  f.steps[5].values=guard('{{many.Count}}>0^{{lookup.status}}=1');
  for(const role of ['user','reviewer']) checked(execute(f,role).result,5);
  for(const ref of ['many.fake_count','lookup.Count','many.status','synthetic_8.status']){
    f.steps[5].values=guard('{{'+ref+'}}=1');
    unknown(execute(f).result,5);
  }
  f.steps[14].values=guard('{{synthetic_8.status}}=1');
  checked(execute(f).result,14);
  f.steps[8].parent_ui_id=f.steps[5].ui_id;
  unknown(execute(f).result,14);
});

test('an exact approval_state port can explain a guard without validating the approval action',()=>{
  const f=sdkFixture(),approvalStep=f.steps[10],condition=f.steps[11];
  approvalStep.action_type=approval;
  approvalStep.values=pack([{name:'table',value:'u_synthetic_request'},
    {name:'record',value:'{{lookup.Record}}'},{name:'approval_conditions',value:'private_rule'}]);
  condition.values=guard('{{synthetic_10.approval_state}}=approved');
  for(const role of ['user','reviewer']){
    const {result}=execute(f,role);
    unknown(result,10);
    checked(result,11);
    assert.doesNotMatch(JSON.stringify(result),/approval_state|private_rule/);
  }
  condition.values=guard('{{synthetic_10.fake_approval_state}}=approved');
  unknown(execute(f).result,11);
  condition.values=guard('{{synthetic_10.approval_state}}=approved');
  approvalStep.action_type='f'.repeat(32);
  unknown(execute(f).result,11);
});

test('a stored boolean Flow variable explains an IF but never classifies a later email body',()=>{
  const f=sdkFixture(),flag={name:'ready',value:'1',parameter:{type:'boolean'}};
  f.steps[6].parent_ui_id='';
  f.steps[6].values=pack([],{variables:[flag]});
  f.steps[11].values=guard('{{flow_variable.ready}}=true');
  const send=f.steps[13];
  send.action_type=f.steps[1].action_type;
  send.action_type_parent=f.steps[1].action_type_parent;
  send.values=mail('{{flow_variable.ready}}');
  for(const role of ['user','reviewer']){
    const {result}=execute(f,role);
    checked(result,11);
    assert.equal(result.steps[13].kind,'email');
    unknown(result,13);
  }
  f.steps[6].values=pack([],{variables:[{...flag,scriptActive:true,script:'return true;'}]});
  unknown(execute(f).result,11);
});

function returning(output,test){
  const f=sdkFixture(),root=f.steps[2].flow,pill='{{synthetic_2.'+output.name+'}}';
  f.steps[7].values=pack([],{outputsToAssign:[output]});
  f.steps[12].logic_definition=globalThis.flokyReviewSchema.logic.DO_IN_PARALLEL;
  function append(example,order,values){
    const row={...f.steps[example],sys_id:String(order).repeat(32),flow:root,ui_id:'caller_'+order,
      parent_ui_id:'',order:String(order),values};
    f.tables.sys_hub_flow_component.push(row);
    f.tables[row.sys_class_name].push(row);
  }
  append(5,3,guard(pill+test));
  append(1,4,mail(pill));
  return f;
}

test('a branch can declare a boolean Subflow return for caller control without proving a payload',()=>{
  const f=returning({name:'accepted',parameter:{type:'boolean'},value:'1'},'=true');
  for(const role of ['user','reviewer']){
    const {result}=execute(f,role);
    assert.equal(result.steps[7].parent,5);
    checked(result,18);
    assert.equal(result.steps[19].kind,'email');
    unknown(result,19);
  }
  f.steps[7].values=pack([],{outputsToAssign:[{name:'another',parameter:{type:'boolean'},value:'1'}]});
  unknown(execute(f).result,18);
});

test('a typed integer Subflow return can expose lookup Count to a caller guard only',()=>{
  const f=returning({name:'total',parameter:{type:'integer'},value:'{{many.Count}}'},'>0');
  f.steps[7].parent_ui_id='';
  const {result}=execute(f);
  checked(result,18);
  unknown(result,19);
});
