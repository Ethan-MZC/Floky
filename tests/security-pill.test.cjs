'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Script}=require('node:vm');
const {gzipSync,gunzipSync}=require('node:zlib');
const {customFixture,before:graphOnly}=require('./security-custom.test.cjs');
const {execute}=require('./security-ovh.test.cjs');
const build=require('../enterprise/servicenow/build.cjs');

// The same local-only #10 as in the prior two-gap case. There is no original
// pill in the redacted PDI response. Keep the untouched example separate.
const modes=['original','unclassified','classified','credential','ambiguous'];
const field='u_synthetic_request.sys_id';
const pack=value=>gzipSync(JSON.stringify(value)).toString('base64');
function edit(row,change){
  const data=JSON.parse(gunzipSync(Buffer.from(row.values,'base64')));
  change(data.inputs);
  row.values=pack(data);
}
function pillFixture(mode='original'){
  assert.ok(modes.includes(mode));
  const f=customFixture('local');
  if(mode==='original') return f;
  // A separate stored reference in the SDK's annotated format. The type
  // annotation is never used as a policy classification or a transform.
  edit(f.steps[4],inputs=>{
    const filter=inputs.find(i=>i.name==='conditions');
    filter.value=filter.value.replace('{{unregistered.field}}','{{lookup.Record.sys_id|string}}');
  });
  if(mode!=='unclassified') f.policy.fields[field]=mode==='credential'?'credential':'identifier';
  if(mode==='ambiguous') {
    // A copied input with an extra transform cannot certify its source.
    edit(f.steps[4],inputs=>{
      const filter=inputs.find(i=>i.name==='conditions');
      filter.value=filter.value.replace('|string','|string|mask');
    });
  }
  return f;
}
const priorSteps=graphOnly.steps.map(s=>s.id===10?{...s,kind:'custom'}:s);
const priorFindings=graphOnly.findings.filter(row=>row.sink!==10);
function before(mode){
  const findings=priorFindings.slice();
  if(mode!=='original'){
    const i=findings.findIndex(row=>row.sink===4 && row.status==='unknown');
    // The previous tokenizer collected direct matches before its fallback.
    const [gap]=findings.splice(i,1);
    findings.splice(i+1,0,{...gap,reason:'unsupported'});
  }
  return {steps:priorSteps,findings};
}
module.exports={pillFixture,before,modes};

if(require.main===module){
  const source=new Script(build('x_floky',pillFixture().inventory));
  function run(f,role='user'){
    const {result,status}=execute(f,role,f.inventory?source:undefined);
    assert.equal(status,200);
    assert.doesNotMatch(JSON.stringify(result),/Record\.sys_id|\.item\.|\|string|label_cache|private_|fd_transform/);
    return result.findings;
  }
  const original=before('original').findings;
  const arg=original.find(x=>x.sink===4 && x.source===0);
  const restored={...arg,source:3,via:[]};
  const unknown=original.find(x=>x.sink===4 && x.source===null);
  const expected={
    original:unknown,unclassified:{...unknown,source:3,reason:'unclassified'},
    classified:restored,credential:{...restored,category:'credential',status:'deny',reason:'credential'},
    ambiguous:{...unknown,reason:'unsupported'}
  };
  function query(f,token,attributes={}){
    edit(f.steps[4],inputs=>{
      const filter=inputs.find(i=>i.name==='conditions');
      filter.value='other='+token+'^request={{subflow.fork_request_sys_id}}^EQ';
      Object.assign(filter,attributes);
    });
    return run(f).filter(x=>x.sink===4);
  }
  for(const role of ['user','reviewer']){
    test('OVH Data Pill evidence is distinct from a field classification · '+role,()=>{
      for(const mode of modes){
        const rows=run(pillFixture(mode),role);
        assert.deepEqual(rows.filter(x=>x.sink!==4),original.filter(x=>x.sink!==4));
        assert.deepEqual(rows.filter(x=>x.sink===4),[expected[mode],arg]);
        assert.deepEqual(rows.filter(x=>x.sink===1 && x.status==='unknown').map(x=>x.reason),['literal']);
      }
    });
  }
  test('an annotated local selector must have an exact visible producer and port, even with plausible labels',()=>{
    const f=pillFixture('classified');
    const good='{{lookup.Record.sys_id|string}}';
    assert.deepEqual(query(f,'{{lookup.Record.sys_id}}'),[restored,arg]);
    for(const value of ['{{unknown.Record.sys_id|string}}','{{synthetic_8.Record.sys_id|string}}',
      '{{lookup.record.sys_id|string}}','{{lookup.Record..sys_id|string}}',
      '{{lookup.Record.sys_id|unknown}}','{{lookup.Record.sys_id|records}}',
      '{{lookup.Record.sys_id|string|mask}}','{'+good+'}','{{lookup.Record.sys_id|string|meta:a:b:c}}',
      '{{trigger.current.sys_id|string}}','{{many.Records.sys_id|string}}']){
      const rows=query(f,value,{displayValue:good,label:good,script:good,scriptActive:false});
      assert.ok(rows.some(r=>r.reason==='input' && r.source===0),value);
      assert.ok(rows.some(r=>r.status==='unknown'),value);
      assert.ok(!rows.some(r=>r.source===3),value);
    }
    assert.ok(query(f,good,{scriptActive:true,script:'return unknown();'}).every(x=>x.status==='unknown'));
    const pinned=pillFixture('classified');
    pinned.policy.actions[pinned.steps[3].action_type_parent].snapshot='e'.repeat(32);
    assert.deepEqual(query(pinned,good),[unknown,arg]);
  });
  test('typed selectors follow the saved variable, input and return chain without treating type as approval',()=>{
    const {extendedFixture}=require('./security-ovh.test.cjs');
    const f=extendedFixture();
    const token='{{trigger.current.sys_id|string}}';
    f.steps[2].subflow_inputs=pack({inputs:[{name:'fork_request_sys_id',value:token}]});
    f.steps[18].values=pack({inputs:[],variables:[{name:'request_id',value:'{{subflow.fork_request_sys_id|string}}'}]});
    f.steps[19].values=pack({inputs:[],outputsToAssign:[{name:'export_id',value:'{{flow_variable.request_id|string}}'}]});
    edit(f.steps[20],entries=>{entries.find(x=>x.name==='ah_body').value='{{synthetic_2.export_id|string}}';});
    const last=()=>run(f).filter(x=>x.sink===20);
    assert.deepEqual(last(),[{...arg,via:[2,18,19],sink:20,channel:'email',destination:'partner',status:'allow',reason:'policy'}]);
    f.policy.fields['incident.sys_id']='credential';
    assert.equal(last()[0].reason,'credential');
    f.steps[2].subflow_inputs=pack({inputs:[{name:'fork_request_sys_id',value:'{{trigger.current.caller_id|string}}'}]});
    f.steps[18].values=pack({inputs:[],variables:[{name:'request_id',value:'{{subflow.fork_request_sys_id.email}}'}]});
    assert.equal(last()[0].status,'unknown');
  });
  function loopFixture(){
    const f=customFixture('log');
    f.policy.fields[field]='identifier';
    edit(f.steps[9],inputs=>{inputs[0].value='{{many.Records|records}}';});
    edit(f.steps[10],inputs=>{inputs[0].value='{{synthetic_9.item.sys_id|string}}';});
    for(const mapping of f.tables.sys_element_mapping) mapping.value=mapping.value.replace('}}','|string}}');
    return f;
  }
  test('the current item comes from the multi-record lookup, never its query argument',()=>{
    const log={...restored,source:4,via:[9],sink:10,channel:'log',status:'deny',reason:'unapproved'};
    const f=loopFixture();
    for(const role of ['user','reviewer']){
      assert.deepEqual(run(f,role).filter(x=>x.sink===10),[log]);
    }
    f.policy.fields[field]='contact';
    assert.deepEqual(run(f).filter(x=>x.sink===10),[{...log,category:'contact'}]);
    delete f.policy.fields[field];
    assert.deepEqual(run(f).filter(x=>x.sink===10),[{...log,category:'unknown',status:'unknown',reason:'unclassified'}]);
  });
  test('item access is local to a verified collection and its loop body',()=>{
    for(const mutate of [
      f=>{f.steps[10].parent_ui_id='';},
      f=>{f.steps[10].parent_ui_id=f.steps[5].ui_id;},
      f=>{f.steps[4].action_type='f'.repeat(32);},
      f=>{edit(f.steps[9],inputs=>{inputs[0].value='{{lookup.Records|records}}';});},
      f=>{edit(f.steps[9],inputs=>{inputs[0].value='{{many.Records|string}}';});},
      f=>{edit(f.steps[10],inputs=>{inputs[0].value='{{many.Records.sys_id|string}}';});},
      f=>{f.tables.sys_element_mapping[0].value='{{action.unregistered|string|mask}}';}
    ]){
      const f=loopFixture();
      mutate(f);
      const rows=run(f).filter(x=>x.sink===10);
      assert.ok(rows.length && rows.every(x=>x.status==='unknown' && x.source===null),String(mutate));
    }
  });
  test('compound list and current item selectors use only the local snapshot and remain subject to ACL evidence',()=>{
    const f=loopFixture(),ids=['aaaaaaaa-1111-1111-1111-111111111111','bbbbbbbb-2222-2222-2222-222222222222'];
    f.tables.sys_hub_pill_compound=ids.map((ui_id,i)=>({ui_id,attached_to:f.steps[4].flow,
      sys_id:String(i+1).repeat(32),sys_mod_count:'1',transform_compositions:'[]',extra_info:'',
      source_ui_id:'',transform_definition_id:'',prescription:i?'{{synthetic_9.item.sys_id}}':'{{many.Records}}'}));
    ids.forEach((id,i)=>edit(f.steps[9+i],inputs=>{inputs[0].value='{{fd_transform:'+id+'}}';}));
    const atLog=()=>run(f).find(x=>x.sink===10);
    assert.equal(atLog().source,4);
    f.tables.sys_hub_pill_compound[0].attached_to=f.steps[1].flow;
    assert.equal(atLog().status,'unknown');
  });
  test('offline comparison reports the known gap, additional lookup path and higher risk control without metadata',()=>{
    const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('../scripts/security-ovh-compare.cjs'),'--pills'],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.doesNotMatch(result.stdout,/[0-9a-f]{32}|@|\{\{|synthetic_|caller_id|incident|\.sys_id|\|string|fork_request/);
    const {pills}=JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(pills),modes);
    assert.deepEqual(pills.unclassified.after.unresolved[1],{sink:4,reason:'unclassified',source:3,via:[]});
    for(const mode of modes){
      const row=pills[mode],extra=['classified','credential'].includes(mode);
      assert.deepEqual([row.before.unknown,row.after.unknown],[2,extra?1:2]);
      assert.deepEqual([row.before.deny,row.after.deny],[2,mode==='credential'?3:2]);
      assert.equal(row.paths.common.length,5);
      assert.deepEqual(row.paths.removed,[]);
      assert.deepEqual(row.paths.added,extra?[expected[mode]]:[]);
    }
  });
}
