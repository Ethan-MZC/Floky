'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const vm=require('node:vm');
const source=require('../enterprise/servicenow/server-source.cjs');
const build=require('../enterprise/servicenow/build.cjs');
const {execute}=require('./security-ovh.test.cjs');
const {customFixture}=require('./security-custom.test.cjs');

const script=[
  "var row = new GlideRecordSecure('u_payout');",
  "var payee = '';",
  "if (row.get('u_request', inputs.item)) {",
  "  payee = row.getValue('u_wallet');",
  "  gs.warn(payee);",
  "}",
  "outputs.value = payee;"
].join('\n');
const field='u_payout.u_wallet', query='u_payout.u_request';
const at=(result,n)=>result.findings.filter(f=>f.sink===n);
const pack=inputs=>gzipSync(JSON.stringify({inputs})).toString('base64');
const wrap=body=>'(function execute(inputs, outputs) {\n'+body+'\n})(inputs, outputs);';

function withReader(){
  const f=customFixture('log');
  f.tables.sys_variable_value[0].value=wrap(script);
  const mail={...f.steps[1],flow:f.steps[10].flow,sys_id:'d'.repeat(32),
    parent_ui_id:f.steps[9].ui_id,ui_id:'consumer',order:f.steps[11].order,
    values:pack([{name:'ah_to',value:'qa@partner.example'},{name:'ah_body',value:'{{synthetic_10.result}}'}])};
  for(const step of f.steps.slice(11))step.order=String(Number(step.order)+1);
  f.tables.sys_hub_flow_component.push(mail);
  f.tables[mail.sys_class_name].push(mail);
  f.policy.flowFields={[f.steps[1].flow]:{[field]:'wallet_address',[query]:'credential'}};
  return f;
}

test('approved Script Step distinguishes query fields from logs and subsequent action output consumers',()=>{
  const f=withReader();
  const deployed=build('x_floky',f.inventory);
  for(const role of ['user','reviewer']){
    const {result,reads}=execute(f,role,deployed);
    assert.ok(!reads.includes('u_payout'));
    assert.ok(at(result,10).some(r=>r.channel==='log'&&r.category==='wallet_address'&&r.status==='deny'&&r.source===null));
    assert.ok(at(result,11).some(r=>r.channel==='email'&&r.category==='wallet_address'&&r.status==='deny'&&r.source===10));
    assert.ok(![...at(result,10),...at(result,11)].some(r=>r.category==='credential'));
    assert.doesNotMatch(JSON.stringify(result),/u_payout|u_wallet|u_request|payee|GlideRecord|gs\.warn/);
  }
  const noPin=execute(f,'reviewer',build());
  assert.ok(!noPin.reads.includes('sys_hub_step_instance'));
  assert.equal(at(noPin.result,10)[0].reason,'unmapped');
  assert.ok(!noPin.result.findings.some(r=>r.category==='wallet_address'));
});

test('Script Step readings use only the current root policy and cannot certify an allow',()=>{
  const f=withReader();
  const deployed=build('x_floky',f.inventory);
  for(const [channel,destination] of [['log','internal'],['email','partner']])
    f.policy.rules.push({category:'wallet_address',channel,destination,masked:false,decision:'allow'});
  const review=execute(f,'reviewer',deployed).result;
  for(const n of [10,11]) assert.ok(at(review,n).some(r=>r.category==='wallet_address'&&r.status==='unknown'));
  f.policy.flowFields={['f'.repeat(32)]:{[field]:'wallet_address'}};
  const unclassified=execute(f,'reviewer',deployed).result;
  for(const n of [10,11]) assert.ok(at(unclassified,n).some(r=>r.reason==='unclassified'));
});

test('dynamic access preserves independent evidence but cannot turn a guarded binding into a clean approval',()=>{
  const f=withReader();
  const deployed=build('x_floky',f.inventory);
  f.tables.sys_variable_value[0].value=wrap(script.replace('gs.warn(payee);',
    'gs.warn(payee); gs.info(row.getValue(inputs.item));'));
  const mixed=execute(f,'user',deployed).result;
  assert.ok(at(mixed,10).some(r=>r.status==='unknown'&&r.reason==='partial'));
  assert.ok(at(mixed,10).some(r=>r.status==='deny'&&r.category==='wallet_address'));
  f.tables.sys_variable_value[0].value=wrap([
    "var row = new GlideRecord('u_payout');",
    "if (row.get('u_request', inputs.item)) { gs.warn(inputs.item); }",
    'outputs.value=inputs.item;'
  ].join('\n'));
  f.policy.rules.push({category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'});
  const guarded=execute(f,'user',deployed).result;
  assert.ok(at(guarded,10).some(r=>r.source===0&&r.category==='identifier'&&r.status==='unknown'));
  f.tables.sys_variable_value[0].value=wrap(script.replace('inputs.item','inputs.wrong'));
  const invalid=execute(f,'user',deployed).result;
  assert.equal(at(invalid,10)[0].reason,'opaque');
  assert.ok(!at(invalid,11).some(r=>r.category==='wallet_address'));
});

test('approved Script Include reads remain local while a separate Log step consumes the field by CID',()=>{
  const api=vm.runInNewContext(source('analyzer.js')+'\nanalyzeFlokyAction',{},
    {contextCodeGeneration:{strings:false,wasm:false}});
  const cid='00000000-0000-0000-0000-000000000001';
  const ref='{{step['+cid+'].result}}';
  const definition={inputs:['key'],outputs:{value:ref},steps:[
    {cid,kind:'script',inputs:{item:'{{action.key}}'},outputs:['result'],
      script:wrap('var helper = new x_qa.Wallet(); outputs.result = helper.read(inputs.item);')},
    {cid:'00000000-0000-0000-0000-000000000002',kind:'log',message:ref}
  ]};
  const include={name:'Wallet',script:[
    'var Wallet = Class.create();',
    'Wallet.prototype = {',
    '  initialize: function() {},',
    '  read: function(key) {',
    "    var row = new GlideRecordSecure('u_payout');",
    "    if (row.get('u_request', key)) { return row.getValue('u_wallet'); }",
    "    return '';",
    '  },',
    "  type: 'Wallet'",
    '};'
  ].join('\n')};
  const unresolved=api(definition,()=>null);
  assert.ok(unresolved.opaque && unresolved.scoped);
  const summary=api(definition,apiName=>apiName==='x_qa.Wallet'?include:null);
  assert.ok(summary.reads.fields.some(r=>r.path===field&&r.use==='read'&&r.include==='Wallet.read'));
  assert.ok(summary.reads.fields.some(r=>r.path===query&&r.use==='query'));
  for(const deps of [summary.logs[0],summary.outputs.$value]){
    assert.ok(deps.includes('@'+field));
    assert.ok(!deps.includes('@'+query));
  }
  const trigger={table:'u_trigger'};
  const flow={flow:'2'.repeat(32),trigger,steps:[
    {id:'read',order:1,type:'action',parent:'',definition:'3'.repeat(32),snapshot:'4'.repeat(32),
      custom:summary,inputs:[{name:'key',value:'{{trigger.current.number}}'}]}
  ]};
  const policy={revision:1,fields:{},actions:{},hosts:{},rules:[]};
  assert.deepEqual(source.discoverFlowFields(flow,policy),[query,field,'u_trigger.number']);
  const details=source.discoverFieldDetails(flow,policy);
  assert.deepEqual(details.fields.find(f=>f.path===field).origins,
    [{step:1,kind:'include',method:'Wallet.read',use:'read'}]);
  assert.deepEqual(details.fields.find(f=>f.path===query).origins,
    [{step:1,kind:'include',method:'Wallet.read',use:'query'}]);
  assert.doesNotMatch(JSON.stringify(summary),/GlideRecordSecure|Class\.create|inputs\.item|step\[|prototype/);
});

test('an unverified dependency cannot promote a query or a write target to a transmission',()=>{
  const graph=vm.runInNewContext(source('../analysis/flow-graph.js')+'\nbuildFlokyGraph',{},
    {contextCodeGeneration:{strings:false,wasm:false}});
  const doc={flow:'1'.repeat(32),trigger:{table:'u_trigger'},
    steps:[{id:'script',order:1,type:'action',parent:''}]};
  const used=[];
  const g=graph(doc,()=>({kind:'custom'}),{scriptField(path){used.push(path);return {source:null,via:[]};}});
  const facts=[];
  g.walk((id,step,action,cursor)=>cursor.action({
    outputs:{},logs:[['@'+field,'@'+query,'@u_table.unverified']],
    reads:{fields:[{path:field,use:'write'},{path:query,use:'query'}]}
  },{},values=>facts.push(...values)));
  assert.deepEqual(used,[]);
  assert.deepEqual(facts.map(m=>m.reason),['opaque','opaque','opaque']);
});
