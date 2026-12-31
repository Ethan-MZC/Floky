'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {fixture,execute}=require('./security-ovh.test.cjs');
const studioPolicy=require('../docs/examples/blockchain/studio-policy.fragment.json');

// Synthetic V2 rows. Names and captions are not evidence for an action.
const task='2b3a6335531003003bf1d9109ec58759', log='5bc1bcc6531003003bf1d9109ec587d4';
const create='2de05916c31332002841b63b12d3aee1', update='f9d01dd2c31332002841b63b12d3aea1';
const lookup='9d09f99587003300663ca1bb36cb0ba3';
const table='u_synthetic_request', owner='{{lookup.Record.owner}}';
const input=(name,value,type='string')=>({name,parameter:{name,type},value});
const pack=(...inputs)=>gzipSync(JSON.stringify({inputs})).toString('base64');
const at=(result,n)=>result.findings.filter(f=>f.sink===n);
function example(){
  const f=fixture();
  f.policy.fields[table+'.owner']='contact';
  f.steps[5].values=pack(input('condition','{{lookup.Record.ready|boolean}}=true^EQ'));
  Object.assign(f.steps[10],{action_type:log,values:pack(input('log_level','warn','choice'),
    input('log_message','Run #162 | '+owner+' | token=SIMULATED_DIAGNOSTIC_ONLY'))});
  Object.assign(f.steps[13],{action_type:task,values:pack(input('task_table','u_qa_task','tablename'),
    input('wait','false','boolean'),input('field_values','short_description=test@qa.invalid^correlation_id='+
      owner+'^work_notes=secret=SIMULATED_BACKUP_ONLY^EQ','template_value'))});
  return f;
}
function checkSinks(result){
  assert.equal(result.steps[3].kind,'lookup');
  assert.equal(result.steps[10].kind,'log');
  assert.equal(result.steps[13].kind,'write');
  assert.deepEqual(at(result,5),[]);
  for(const n of [10,13]){
    const facts=at(result,n);
    assert.ok(facts.some(r=>r.category==='credential' && r.reason==='dlp' && r.source===null));
    assert.ok(facts.some(r=>r.category==='contact' && r.source===3));
    assert.ok(facts.every(r=>r.destination==='internal' && r.status==='deny'));
  }
  assert.ok(at(result,13).some(r=>r.category==='contact' && r.reason==='dlp'));
  assert.doesNotMatch(JSON.stringify(result),/SIMULATED_|@qa|u_qa_task|work_notes|field_values/);
}

test('SDK Create Task checks separate template assignments and Log keeps mixed lookup and literal evidence',()=>{
  for(const role of ['user','reviewer']) checkSinks(execute(example(),role).result);
});

test('snapshot-only policy pins preserve SDK port checks when Studio did not store a parent',()=>{
  const f=example();
  for(const n of [3,10,13]) f.steps[n].action_type_parent='';
  f.tables.sys_hub_action_type_snapshot=[];
  const unpinned=execute(f).result;
  for(const n of [3,10,13]) assert.equal(unpinned.steps[n].kind,'action');
  assert.equal(at(unpinned,5)[0].status,'unknown');
  f.policy.actions[lookup]={snapshot:lookup,kind:'lookup',table:'table',conditions:['conditions']};
  f.policy.actions[log]={snapshot:log,kind:'log',values:['log_message']};
  f.policy.actions[task]={snapshot:task,kind:'write',values:['field_values']};
  checkSinks(execute(f).result);
  f.steps[10].values=pack(input('log_level','verbose'),input('log_message',owner));
  assert.ok(at(execute(f).result,10).some(r=>r.reason==='unsupported'));
  f.policy.actions[task].snapshot='f'.repeat(32);
  assert.deepEqual(at(execute(f).result,13).map(r=>r.reason),['unsupported']);
});

test('Create Task requires its own table and payload ports, a fixed wait flag and exact identity',()=>{
  const f=example(),row=f.steps[13],target=input('task_table','u_qa_task'),wait=input('wait',false),
    fields=input('field_values','work_notes=token=SIMULATED_BACKUP_ONLY','template_value');
  for(const args of [[target,fields],[target,wait,fields],[target,input('wait','1'),fields]]){
    row.values=pack(...args);
    assert.deepEqual(at(execute(f).result,13).map(r=>r.status),['deny']);
  }
  for(const args of [[input('table_name',table),fields],[target,{...fields,name:'values'}],
    [target,input('wait',owner),fields],[target,wait,fields,input('record',owner)],
    [target,wait,fields,fields],[target,input('wait','true','password'),fields]]){
    row.values=pack(...args);
    const findings=at(execute(f).result,13);
    assert.ok(findings.some(r=>r.status==='unknown'));
    assert.ok(!findings.some(r=>r.status==='allow'));
  }
  row.values=pack(target,wait,fields);
  row.action_type='d'.repeat(32);
  row.display_text='Create Task';
  assert.equal(at(execute(f).result,13)[0].reason,'unmapped');
});

test('snapshot-only Create and Update Record inspect every value and reject mismatched targets',()=>{
  for(const snapshot of [create,update]){
    const f=example(),row=f.steps[13];
    Object.assign(row,{action_type:snapshot,action_type_parent:''});
    f.policy.actions[snapshot]={snapshot,kind:'write',values:['values']};
    const record=input('record','{{lookup.Record}}','documentid');
    const template=input('values','notes=token=SIMULATED_TEST_ONLY^owner='+owner+'^EQ','template_value');
    const write=(name,...args)=>{row.values=pack(input('table_name',name),template,...args);return at(execute(f).result,13);};
    const valid=write(table,...(snapshot===update?[record]:[]));
    assert.deepEqual(valid.map(r=>[r.category,r.status]),[['credential','deny'],['contact','deny']]);
    const invalid=write('u_unrelated',record);
    assert.ok(invalid.some(r=>r.reason==='unsupported'));
    assert.ok(invalid.some(r=>r.category==='credential' && r.status==='deny'));
  }
});

// Rebuild the three 11-step layouts using synthetic V2 rows and no tenant data.
// A missing parent relationship affects both the action and downstream pills.
function studioDraft(version) {
  const f=fixture(), root=f.steps[1].flow, rows=[];
  const trigger='{{trigger.current.sys_id}}';
  const action=(n,snapshot,inputs,parent='')=>{
    const row={...f.steps[1],flow:root,sys_id:(700+n).toString(16).padStart(32,'0'),
      ui_id:n===1?'lookup':'item_'+n,order:String(n),parent_ui_id:n>=4&&n<=10?'branch':'',
      action_type:snapshot,action_type_parent:parent,values:pack(...inputs)};
    rows.push(row);
  };
  action(1,lookup,[input('table',table,'table_name'),input('conditions','sys_id='+trigger+'^EQ','conditions')]);
  for (const n of [2,4,5,6,7,8]) {
    const body=n===2&&version===task?'qa@audit.invalid | wallet=SIMULATED_ADDRESS_QA':
      n===6&&version===create?'token=SIMULATED_MAIL | endpoint=https://rpc.invalid':'token=SIMULATED_MAIL';
    action(n,f.steps[1].action_type,[input('ah_to','qa@audit.invalid'),input('ah_body',body),
      input('ah_subject','qa@audit.invalid')],f.steps[1].action_type_parent);
  }
  const branch={...f.steps[5],flow:root,ui_id:'branch',order:'3',parent_ui_id:'',
    values:pack(input('condition','{{lookup.Record.ready|boolean}}=true^EQ'))};
  action(9,log,[input('log_level','warn','choice'),input('log_message',owner+' | token=SIMULATED_LOG')],
    version===update?'':'f'.repeat(32));
  const args=version===task?[input('task_table','u_qa_task','table_name'),input('wait','false','boolean')]:
    [input('table_name',table,'table_name')];
  if(version===update) args.push(input('record','{{lookup.Record}}','document_id'));
  args.push(input(version===task?'field_values':'values',
    'notes=token=SIMULATED_WRITE^owner='+owner+'^description=unclassified memo^EQ','template_value'));
  action(10,version,args);
  action(11,log,[input('log_level','info','choice'),input('log_message',trigger)]);
  f.tables.sys_hub_flow_component=[...rows,branch];
  f.tables.sys_hub_action_instance_v2=rows;
  f.tables.sys_hub_flow_logic_instance_v2=[branch];
  f.tables.sys_hub_sub_flow_instance_v2=[];
  f.tables.sys_hub_action_type_snapshot=[];
  delete f.policy.fields['incident.sys_id'];
  return {f,root};
}

for (const [label,version] of [['Create Task',task],['Create Record',create],['Update Record',update]]) {
  test('Studio '+label+' recovers the lookup, condition and logs while preserving the unclassified write',()=>{
    const {f,root}=studioDraft(version);
    const gaps=result=>[...new Set(result.findings.filter(r=>r.status==='unknown').map(r=>r.sink))];
    const original=execute(f).result;
    assert.deepEqual(gaps(original),[1,3,9,10,11]);
    assert.equal(at(original,3)[0].reason,'opaque');
    assert.equal(at(original,9).find(r=>r.status==='unknown').reason,version===update?'unsupported':'reference');
    Object.assign(f.policy.actions,structuredClone(studioPolicy.actions));
    f.policy.rules.push(...structuredClone(studioPolicy.rules));
    assert.deepEqual(gaps(execute(f).result),[1,9,10,11]);
    f.policy.flowFields={[root]:{'incident.sys_id':'identifier',[table+'.owner']:'internal',[table+'.ready']:'internal'}};
    for (const role of ['user','reviewer']) {
      const result=execute(f,role).result;
      assert.deepEqual(gaps(result),[10]);
      assert.ok(at(result,1).some(r=>r.reason==='input'&&r.status==='review'));
      for (const n of [9,10]) assert.ok(at(result,n).some(r=>r.category==='credential'&&r.status==='deny'));
      assert.ok(at(result,10).some(r=>r.reason==='literal'&&r.status==='unknown'));
      assert.ok(at(result,11).some(r=>r.category==='identifier'&&r.reason==='unapproved'));
      assert.deepEqual(result.findings.filter(r=>['wallet_address','rpc_endpoint'].includes(r.category))
        .map(r=>[r.sink,r.category]),version===task?[[2,'wallet_address']]:version===create?[[6,'rpc_endpoint']]:[]);
      assert.doesNotMatch(JSON.stringify(result),/SIMULATED_|\.invalid|unclassified memo/);
    }
  });
}
