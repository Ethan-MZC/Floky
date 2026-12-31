'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Script}=require('node:vm');
const {gzipSync,gunzipSync}=require('node:zlib');
const {execute}=require('./security-ovh.test.cjs');
const {pillFixture,before:prePill}=require('./security-pill.test.cjs');
const build=require('../enterprise/servicenow/build.cjs');

// None of the following strings comes from an instance. Keep the two former
// examples unchanged. Each control varies one aspect of the one-gap example.
const modes=['original','classified','contact','credential','branch','loop','rest','include','combined'];
const param='{{subflow.fork_request_sys_id}}';
const scripts={
  branch:"var ticket = inputs.item.trim(); if (ticket !== '') { outputs.value = ticket; gs.info(ticket); } else { outputs.value = inputs.item; }",
  loop:"var ticket = inputs.item; for (var i=0; i<2; i++) { ticket = ticket + inputs.item; } outputs.value = ticket; gs.info(ticket);",
  rest:'var msg = new sn_ws.RESTMessageV2(); msg.setEndpoint(inputs.item); msg.execute();',
  include:'var helper = new x_example.TicketHelper(); outputs.value = helper.transform(inputs.item);'
};
function pack(data){return gzipSync(JSON.stringify(data)).toString('base64');}
function edit(row,name,value){
  const data=JSON.parse(gunzipSync(Buffer.from(row.values,'base64')));
  data.inputs.find(x=>x.name===name).value=value;
  row.values=pack(data);
}
function advancedFixture(mode='classified',marker='FIXTURE_ONLY_47'){
  assert.ok(modes.includes(mode));
  const f=pillFixture(mode==='original'?'original':'classified');
  if(mode==='contact') edit(f.steps[1],'ah_subject','QA '+marker+'@example.invalid');
  if(mode==='credential' || mode==='combined') edit(f.steps[1],'ah_subject','인증키='+marker);
  if(Object.hasOwn(scripts,mode) || mode==='combined'){
    f.steps[10].values=pack({inputs:[{name:'unregistered',value:param}]});
    f.tables.sys_variable_value[0].value='(function execute(inputs, outputs) { '+
      scripts[mode==='combined'?'branch':mode]+' })(inputs, outputs);';
  }
  return f;
}
// Frozen projections measured with the assembled post-Pill, pre-DLP analyzer.
function before(mode){
  const baseline=prePill('original');
  const rows=baseline.findings.slice();
  const gap=rows.find(r=>r.sink===4 && r.status==='unknown');
  const input=rows.find(r=>r.sink===4 && r.reason==='input');
  if(mode!=='original') rows[rows.indexOf(gap)]={...input,source:3,via:[]};
  if(Object.hasOwn(scripts,mode) || mode==='combined') {
    rows.splice(rows.findIndex(r=>r.sink===13),0,{...gap,sink:10,reason:'opaque'});
  }
  return {steps:baseline.steps,findings:rows};
}
module.exports={modes,advancedFixture,before};

if(require.main===module){
  const source=new Script(build('x_floky',advancedFixture().inventory));
  function run(f,role='user'){
    const {status,result}=execute(f,role,f.inventory?source:undefined);
    assert.equal(status,200);
    assert.doesNotMatch(JSON.stringify(result),/FIXTURE_ONLY|인증키|@example|trim|RESTMessage|TicketHelper|inputs\.|private_|\.invalid/);
    return result.findings;
  }
  for(const role of ['user','reviewer']){
    test('OVH preserves all prior verified evidence and distinguishes patterns, branches and unresolved calls · '+role,()=>{
      for(const mode of modes){
        const rows=run(advancedFixture(mode),role);
        const old=before(mode).findings;
        assert.deepEqual(rows.filter(x=>x.sink!==10 && !(x.source===null && x.sink===1)),
          old.filter(x=>x.sink!==10 && !(x.source===null && x.sink===1)));
        const detected=['contact','credential','combined'].includes(mode);
        const subject=old.find(x=>x.sink===1 && x.source===null);
        assert.deepEqual(rows.filter(x=>x.sink===1 && x.source===null),[
          detected?{...subject,status:'deny',reason:'dlp',category:mode==='contact'?'contact':'credential'}:subject
        ]);
        const action=rows.filter(x=>x.sink===10);
        if(['branch','loop','combined'].includes(mode)){
          assert.deepEqual(action,[{source:0,via:[2],sink:10,category:'identifier',channel:'log',
            destination:'internal',status:'deny',reason:'unapproved',masked:false}]);
        } else if(['rest','include'].includes(mode)){
          assert.deepEqual(action,[{...old.find(x=>x.sink===10),reason:mode==='rest'?'rest':'scoped'}]);
        } else assert.deepEqual(action,[]);
      }
    });
  }
  test('a fixed hit is never silently allowed, even when the corresponding field has an allow',()=>{
    const f=advancedFixture('contact');
    f.policy.rules[0].decision='allow';
    const cases=run(f).filter(x=>x.sink===1);
    assert.deepEqual(cases.map(x=>[x.status,x.reason]),[['allow','policy'],['review','dlp']]);
    edit(f.steps[1],'ah_subject','Call 010-0000-0000 or qa@example.invalid · 인증키=FIXTURE_ONLY');
    assert.deepEqual(run(f).filter(x=>x.reason==='dlp').map(x=>[x.category,x.status]),
      [['credential','deny'],['contact','review']]);
  });
  test('conditional logs retain a possible violation but cannot certify an allowed path',()=>{
    const f=advancedFixture('branch');
    f.policy.rules.push({category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'});
    const row=run(f).find(x=>x.sink===10);
    assert.equal(row.status,'unknown');
    assert.equal(row.reason,'opaque');
    assert.equal(row.source,0);
    assert.deepEqual(row.via,[2]);
    f.tables.sys_variable_value[0].value='outputs.value = inputs.item; gs.info(inputs.item);';
    assert.equal(run(f).find(x=>x.sink===10).status,'allow');
  });
  test('receiver hints cannot be forged by comments, reassignment, a different receiver or a string',()=>{
    const f=advancedFixture('include');
    for(const script of [
      'var x = new global.Helper(); x = inputs.item; outputs.value = x.inspect();',
      'var x = new global.Helper(); outputs.value = y.inspect();',
      '/* var x = new global.Helper(); x.inspect(); */ outputs.value=other(inputs.item);',
      'outputs.value="new global.Helper(); x.inspect();";',
      'var x = new x_example.Helper(); if(inputs.item){x=inputs.item;} outputs.value=x.inspect();'
    ]){
      f.tables.sys_variable_value[0].value=script;
      assert.ok(!run(f).some(x=>x.sink===10 && ['scoped','rest'].includes(x.reason)));
    }
  });
  test('static script parts and their aliases are classified without copying values, labels or inactive scripts',()=>{
    const f=advancedFixture();
    const code=f.tables.sys_variable_value[0];
    code.value="var prefix='qa'; var address=prefix+'@example.invalid'; outputs.value=inputs.item; gs.info(address);";
    const atLog=()=>run(f).filter(x=>x.sink===10);
    assert.deepEqual(atLog().map(x=>[x.category,x.reason,x.status]),[['contact','dlp','deny']]);
    code.value="/* gs.warn('인증키=FIXTURE_ONLY'); */ outputs.value=inputs.item; gs.info(inputs.item);";
    f.steps[10].values=pack({inputs:[{name:'unregistered',value:'safe text',displayValue:'인증키=FIXTURE_ONLY',
      scriptActive:false,script:'qa@example.invalid'}]});
    assert.deepEqual(atLog().map(x=>x.status),['unknown']);
    edit(f.steps[10],'unregistered','인증키=FIXTURE_ONLY');
    assert.deepEqual(atLog().map(x=>[x.category,x.status,x.reason]),[['credential','deny','dlp']]);
  });
  test('mixed payloads keep their pill and each independent literal. Recipients are not message contents',()=>{
    const f=advancedFixture();
    edit(f.steps[1],'ah_body','qa@example.invalid {{trigger.current.caller_id.email}} token=FIXTURE_ONLY');
    assert.deepEqual(run(f).filter(x=>x.sink===1).map(x=>[x.source,x.category,x.reason]),
      [[0,'contact','policy'],[null,'contact','dlp'],[null,'credential','dlp'],[null,'unknown','literal']]);
    edit(f.steps[1],'ah_body','qa@{{trigger.current.caller_id.email}}example.invalid');
    assert.ok(!run(f).some(x=>x.reason==='dlp'));
    edit(f.steps[4],'conditions','request='+param+'^email=qa@example.invalid^token=FIXTURE_ONLY');
    assert.deepEqual(run(f).filter(x=>x.sink===4 && x.reason==='dlp').map(x=>[x.category,x.channel,x.status]),
      [['credential','lookup','deny'],['contact','lookup','review']]);
  });
  test('multiple fields and detected literals propagate independently through variables and subflow outputs',()=>{
    const f=require('./security-ovh.test.cjs').extendedFixture();
    f.steps[2].subflow_inputs=pack({inputs:[{name:'fork_request_sys_id',value:'{{trigger.current.sys_id}}'},
      {name:'private_contact',value:'{{trigger.current.caller_id.email}}'}]});
    const change=value=>{f.steps[18].values=pack({inputs:[],variables:[{name:'request_id',value}]});};
    const out=()=>run(f).filter(x=>x.sink===20);
    change(param+' / {{subflow.private_contact}}');
    assert.deepEqual(out().map(x=>[x.source,x.via,x.category,x.status]),[
      [0,[2,18,19],'identifier','allow'],[0,[2,18,19],'contact','deny']]);
    change('인증키=FIXTURE_ONLY');
    assert.deepEqual(out().map(x=>[x.source,x.via,x.category,x.status,x.reason]),[[18,[19],'credential','deny','dlp']]);
    change(param+' / {{subflow.private_missing}}');
    assert.deepEqual(out().map(x=>x.status),['unknown']);
    change(param+' / {{flow_variable.private_contact}}');
    f.steps[18].values=pack({inputs:[],variables:[
      {name:'request_id',value:param+' / {{flow_variable.private_contact}}'},
      {name:'private_contact',value:'{{subflow.private_contact}}'}]});
    assert.deepEqual(out().map(x=>x.status),['unknown']);
  });
  test('an inline constant can be classified without projecting the AST, its stored fallback or a stale selector',()=>{
    const f=advancedFixture();
    const input={name:'ah_subject',value:'{{trigger.current.sys_id}}',scriptActive:true,
      script:"var label='qa'; return label + '@example.invalid';"};
    const read=()=>{
      f.steps[1].values=pack({inputs:[{name:'ah_to',value:'qa@partner.example'},input]});
      return run(f).filter(x=>x.sink===1);
    };
    assert.deepEqual(read().map(x=>[x.source,x.category,x.status,x.reason]),[[null,'contact','deny','dlp']]);
    input.script="return 'plain';";
    assert.equal(read()[0].status,'unknown');
    input.script="return makeValue('qa@example.invalid');";
    assert.equal(read()[0].reason,'opaque');
    input.scriptActive=false;
    assert.equal(read()[0].category,'identifier');
  });
  test('the local CLI reports only closed fields and no raw fixture fragments',()=>{
    const child=require('node:child_process').spawnSync(process.execPath,
      [require.resolve('../scripts/security-ovh-compare.cjs'),'--advanced'],{encoding:'utf8'});
    assert.equal(child.status,0,child.stderr);
    assert.doesNotMatch(child.stdout,/@|FIXTURE_ONLY|\.sys_id|인증키|\.item|ticket|x_example|\.invalid|[a-f0-9]{32}/i);
    const {advanced}=JSON.parse(child.stdout);
    assert.deepEqual(Object.keys(advanced),modes);
    for(const mode of modes){
      const {before:a,after:b,paths,rules}=advanced[mode];
      assert.deepEqual(rules,{user:0,reviewer:2});
      assert.deepEqual(paths.removed,[]);
      const n=mode==='combined'?2:['branch','loop','contact','credential'].includes(mode)?1:0;
      assert.equal(b.unknown,a.unknown-n);
      assert.equal(b.deny,a.deny+n);
      assert.equal(paths.added.length,n);
    }
  });
}
