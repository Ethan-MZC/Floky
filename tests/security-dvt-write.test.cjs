'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {fixture,execute}=require('./security-ovh.test.cjs');

// Synthetic V2 templates in the same call frame as a verified single lookup.
const create='2de05916c31332002841b63b12d3aee1',update='f9d01dd2c31332002841b63b12d3aea1';
const table='u_synthetic_request',arg='{{subflow.fork_request_sys_id}}',record='{{lookup.Record}}';
function scenario(snapshot=update){
  const f=fixture(),row=f.steps[13];
  row.action_type=snapshot;
  f.policy.rules.push({category:'identifier',channel:'write',destination:'internal',masked:false,decision:'allow'});
  function run(value,{columns={},extra=[],template={},role='reviewer'}={}){
    const fields={table_name:table,...(snapshot===update?{record}:{}),...columns};
    const inputs=Object.entries(fields).map(([name,value])=>({name,value}));
    inputs.push({name:'values',parameter:{type:'template_value'},value,...template},...extra);
    row.values=gzipSync(JSON.stringify({inputs})).toString('base64');
    const {result}=execute(f,role);
    assert.doesNotMatch(JSON.stringify(result),/private_text|held_for_review|template_value|demo_token/);
    return result.findings.filter(x=>x.sink===13);
  }
  return {run,row,policy:f.policy};
}
const summary=rows=>rows.map(x=>[x.channel,x.destination,x.category,x.status,x.reason]);
const unsupported=rows=>{
  assert.ok(rows.some(x=>x.status==='unknown' && x.reason==='unsupported'));
  assert.ok(!rows.some(x=>x.status==='allow'));
};

test('a single saved update with a fixed state preserves literal uncertainty without a structural gap',()=>{
  const {run}=scenario();
  for(const role of ['user','reviewer']){
    assert.deepEqual(summary(run('state=held_for_review^EQ',{role})),[
      ['write','internal','unknown','unknown','literal']]);
    assert.deepEqual(summary(run('password=demo_token^EQ',{role})),[
      ['write','internal','credential','deny','dlp']]);
    assert.deepEqual(summary(run('request='+arg+'^EQ',{role})),[
      ['write','internal','identifier','allow','policy']]);
  }
  unsupported(run('state=held_for_review^EQ',{columns:{table_name:'u_other'}}));
  unsupported(run('state=held_for_review^EQ',{columns:{record:'{{many.Records}}'}}));
});

test('Create Record traces each saved field, retaining contact DLP and embedded pill evidence for both roles',()=>{
  const {run}=scenario(create);
  for(const role of ['user','reviewer']){
    const rows=run('state=held_for_review^email=qa@partner.example^notes=private_text '+arg+'^EQ',{role});
    assert.deepEqual(summary(rows),[
      ['write','internal','unknown','unknown','literal'],
      ['write','internal','contact','deny','dlp'],
      ['write','internal','identifier','unknown','partial']]);
    assert.equal(rows[2].source,0);
    assert.deepEqual(rows[2].via,[2]);
  }
});

test('mixed and unresolved fields cannot use a known sibling to authorize an SDK write',()=>{
  for(const snapshot of [create,update]){
    const {run,policy}=scenario(snapshot);
    for(const value of ['state=held_for_review^request='+arg,'request='+arg+'^state=held_for_review',
      'notes=private_text '+arg,'request='+arg+'^source={{unregistered.field}}']){
      const rows=run(value);
      assert.ok(rows.some(x=>x.status==='unknown'));
      assert.ok(!rows.some(x=>x.status==='allow'));
      assert.ok(!rows.some(x=>x.reason==='unsupported'));
    }
    assert.equal(run('request='+arg)[0].status,'allow');
    policy.rules.at(-1).decision='deny';
    const mixed=run('state=held_for_review^request='+arg);
    assert.ok(mixed.some(x=>x.status==='deny' && x.reason==='policy'));
    assert.ok(mixed.some(x=>x.status==='unknown' && x.reason==='literal'));
  }
});

test('SDK writes reject duplicate fields, dynamic targets, extra ports and unsupported template encodings',()=>{
  for(const snapshot of [create,update]){
    const {run}=scenario(snapshot);
    for(const value of ['request='+arg+'^request='+arg,'request='+arg+'^ORstate=ready','request='+arg+arg,
      '{{lookup.field}}='+arg,'request='+arg+'^notes={{broken','request='+arg+'^notes=',
      Array.from({length:65},(_,i)=>'a'+i+'='+arg).join('^'),'notes='+'a'.repeat(8192)]){
      unsupported(run(value));
    }
    for(const opts of [{columns:{table_name:arg}},{columns:{table_name:''}},{columns:{extra:''}},
      {template:{parameter:{type:'string'}}},{extra:[{name:'table_name',value:table}]}]){
      unsupported(run('request='+arg,opts));
    }
    const script=run('request='+arg,{template:{scriptActive:true,script:'return "x";'}});
    assert.ok(script.some(x=>x.reason==='opaque'));
    assert.ok(!script.some(x=>x.status==='allow'));
    assert.ok(run('request='+arg+'^request=demo_token^password=demo_token').some(
      x=>x.category==='credential' && x.reason==='dlp' && x.status==='deny'));
  }
});

test('Create requires its exact snapshot and no record input, and cannot override a mismatched customer pin',()=>{
  const {row,policy,run}=scenario(create);
  const value='request='+arg+'^EQ';
  for(const v of ['',null,record]) unsupported(run(value,{columns:{record:v}}));
  row.action_type='d'.repeat(32);
  assert.equal(run(value)[0].reason,'unmapped');
  policy.actions[row.action_type_parent]={kind:'write',snapshot:row.action_type,values:['values']};
  row.action_type=create;
  unsupported(run(value));
});
