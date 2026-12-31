'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Script}=require('node:vm');
const {gzipSync}=require('node:zlib');
const build=require('../enterprise/servicenow/build.cjs');
const {fixture,previous,execute}=require('./security-ovh.test.cjs');
const {actionTables}=require('./security-action-reader.test.cjs');

// Freeze the prior graph-only projection, independent of the new analyzer.
const reasons={1:'literal',4:'reference',10:'unmapped'};
const before={steps:previous.standard.steps,findings:previous.standard.findings.map(f=>
  f.status==='unknown'?{...f,reason:reasons[f.sink]}:f)};
const step='b'.repeat(32);
const pack=inputs=>gzipSync(JSON.stringify({inputs})).toString('base64');
const actionInput='{{subflow.fork_request_sys_id}}';
const scripts={
  local:"var ticket = inputs.item; outputs.value = 'CASE-' + ticket;",
  log:"var ticket = inputs.item; outputs.value = ticket; gs.info('Request ' + ticket);",
  opaque:'outputs.value = formatTicket(inputs.item);'
};
function customFixture(mode='local'){
  const f=fixture();
  const row=f.steps[10],snapshot=row.action_type,parent=row.action_type_parent;
  f.inventory={[snapshot]:{parent,steps:[step]}};
  if(mode==='missing') return f;
  assert.ok(Object.hasOwn(scripts,mode));
  Object.assign(f.tables,actionTables(snapshot,parent,step,
    '(function execute(inputs, outputs) { '+scripts[mode]+' })(inputs, outputs);'));
  // This separate positive control also wires a classified argument to #10.
  if(mode==='log') row.values=pack([{name:'unregistered',value:actionInput}]);
  return f;
}
module.exports={customFixture,before};

if(require.main===module){
  const program=new Script(build('x_floky',customFixture().inventory));
  const run=(f,role='reviewer',source=program)=>execute(f,role,source).result;
  const at=(result,id)=>result.findings.filter(x=>x.sink===id);
  const unchanged=before.findings.filter(f=>f.sink!==10);
  const logged={source:0,via:[2],sink:10,category:'identifier',channel:'log',destination:'internal',
    status:'deny',reason:'unapproved',masked:false};
  for(const role of ['user','reviewer']){
    test('OVH original, pinned local transformation, explicit log and opaque control · '+role,()=>{
      const original=run(customFixture('missing'),role,build());
      assert.deepEqual(original.steps,before.steps);
      assert.deepEqual(original.findings,before.findings);
      for(const mode of ['local','log','opaque']){
        const f=customFixture(mode);
        const p=run(f,role);
        assert.deepEqual(p.steps,before.steps.map(s=>s.id===10?{...s,kind:'custom'}:s));
        assert.deepEqual(p.findings.filter(x=>x.sink!==10),unchanged);
        assert.deepEqual(at(p,10),mode==='local'?[]:mode==='log'?[logged]:
          [{...at(before,10)[0],reason:'opaque'}]);
        assert.deepEqual(p.rules,original.rules);
        assert.doesNotMatch(JSON.stringify(p),/CASE-|ticket|gs\.info|formatTicket|inputs\.item|outputs\.value|bbbbbbb/);
      }
    });
  }
  test('no snapshot reads without approval and no fallback when a policy pin disagrees',()=>{
    const f=customFixture();
    const plain=execute(f,'user',build());
    assert.ok(!plain.reads.includes('sys_hub_step_instance'));
    assert.deepEqual(plain.result.findings,before.findings);
    f.policy.actions[f.steps[10].action_type_parent]={kind:'script',snapshot:'e'.repeat(32)};
    const stale=execute(f,'user',program);
    assert.ok(!stale.reads.includes('sys_hub_step_instance'));
    assert.equal(at(stale.result,10)[0].reason,'unsupported');
    delete f.policy.actions[f.steps[10].action_type_parent];
    f.tables.sys_hub_step_instance=[];
    assert.deepEqual(run(f).findings,before.findings);
  });
  test('a static instruction inside a comment is inert and a real log follows tenant policy',()=>{
    const f=customFixture('log');
    f.policy.rules.push({category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'});
    assert.deepEqual(at(run(f),10),[{...logged,status:'allow',reason:'policy'}]);
    f.tables.sys_variable_value[0].value="/* gs.info(inputs.item) */ outputs.value = 'gs.error(inputs.item)';";
    assert.deepEqual(at(run(f),10),[]);
    f.tables.sys_variable_value[0].value='outputs.value = inputs.item; unknownSideEffect(inputs.item);';
    assert.equal(at(run(f),10)[0].reason,'opaque');
  });
  test('a separate SDK Log step traces the preceding Script output by CID, never by display name',()=>{
    const f=customFixture();
    f.steps[10].values=pack([{name:'unregistered',value:actionInput}]);
    const steps=f.tables.sys_hub_step_instance, id='c'.repeat(32);
    const logType='a03fea9bc712220061f553c6f09763b1';
    steps.push({...steps[0],sys_id:id,cid:'cccccccc-cccc-cccc-cccc-cccccccccccc',order:'2',step_type:logType});
    const link={sys_id:'f'.repeat(32),sys_mod_count:'1',id,field:'log_message',
      table:'var__m_sys_flow_step_definition_input_'+logType,value:'{{step['+steps[0].cid+'].value}}'};
    f.tables.sys_element_mapping.push(link);
    const pin=f.inventory[f.steps[10].action_type];
    pin.steps.push(id);
    const source=new Script(build('x_floky',f.inventory));
    for(const role of ['user','reviewer']) assert.deepEqual(at(run(f,role,source),10),[logged]);
    link.value='{{step[Script].value}}';
    assert.deepEqual(run(f,'reviewer',source).findings,before.findings);
  });
  test('extra dynamic inputs cannot inherit the clean static outcome',()=>{
    const f=customFixture();
    f.steps[10].values=gzipSync(JSON.stringify({inputs:[{name:'unregistered',value:'plain'}],
      dynamicInputs:[{name:'hidden',value:'private'}]})).toString('base64');
    assert.equal(at(run(f),10)[0].status,'unknown');
  });
  test('a script output reaches only subsequent visible consumers in its own loop',()=>{
    const f=customFixture();
    f.steps[10].values=pack([{name:'unregistered',value:actionInput}]);
    const email={...f.steps[1],flow:f.steps[10].flow,sys_id:'d'.repeat(32),
      parent_ui_id:f.steps[9].ui_id,ui_id:'downstream',order:f.steps[11].order,
      values:pack([{name:'ah_to',value:'qa@partner.example'},{name:'ah_body',value:'{{synthetic_10.result}}'}])};
    for(const row of f.steps.slice(11))row.order=String(Number(row.order)+1);
    f.tables.sys_hub_flow_component.push(email);
    f.tables[email.sys_class_name].push(email);
    const path={source:0,via:[2,10],sink:11,category:'identifier',channel:'email',destination:'partner',
      status:'allow',reason:'policy',masked:false};
    assert.deepEqual(at(run(f),11),[path]);
    email.parent_ui_id='';
    assert.equal(at(run(f),11)[0].reason,'reference');
    email.parent_ui_id=f.steps[9].ui_id;
    f.tables.sys_variable_value[0].value='outputs.value = doNotRun(inputs.item);';
    assert.equal(at(run(f),11)[0].status,'unknown');
  });
  test('inline AST resolves only an actual return, ignores stale pills and excludes unsound approvals',()=>{
    const f=customFixture('log');
    const input={name:'unregistered',scriptActive:true,value:'{{subflow.stale}}',
      script:'var ticket = fd_data.subflow_inputs.fork_request_sys_id; return ticket;'};
    f.steps[10].values=pack([input]);
    assert.deepEqual(at(run(f),10),[logged]);
    for(const script of ['return doNotRun();','return fd_data.subflow_inputs.missing;',
      "return '{{subflow.fork_request_sys_id}}';",'gs.info(1); return fd_data.subflow_inputs.fork_request_sys_id;']){
      f.steps[10].values=pack([{...input,script}]);
      assert.equal(at(run(f),10)[0].status,'unknown');
    }
    f.steps[1].values=pack([{name:'ah_to',value:'qa@partner.example'},
      {name:'ah_body',value:'{{trigger.current.sys_id}}',scriptActive:true,
        script:'return fd_data.trigger.current.caller_id.email;'}]);
    assert.deepEqual(at(run(f),1),[before.findings[0]]);
  });
  test('the comparison keeps old evidence, has no raw identifiers and never reads a saved capture',()=>{
    const run=require('node:child_process').spawnSync(process.execPath,
      [require.resolve('../scripts/security-ovh-compare.cjs'),'--actions'],{encoding:'utf8'});
    assert.equal(run.status,0);
    assert.doesNotMatch(run.stdout,/[a-f0-9]{32}|@|ticket|gs\.info|CASE-|inputs\.|outputs\.|\{\{|fork_request|unregistered/);
    const report=JSON.parse(run.stdout);
    for(const [key,n] of Object.entries({missing:3,local:2,log:2,opaque:3})){
      const row=report.actions[key];
      assert.deepEqual([row.before.unknown,row.after.unknown],[3,n]);
      assert.equal(row.paths.common.length,5);
      assert.deepEqual(row.paths.removed,[]);
      assert.deepEqual(row.paths.added,key==='log'?[logged]:[]);
    }
  });
}
