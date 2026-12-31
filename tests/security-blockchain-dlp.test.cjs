'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('../enterprise/servicenow/server-source.cjs');
const sample = require('../enterprise/servicenow/policy.example.json');
require('../extension/security-model.js');
const api = vm.runInNewContext(source('analyzer.js')+'\n'+source('projection.js')+
  '\n({classifyFlokyLiteral, analyzeFlokySecurity, analyzeFlokyAction, validFlokyProjection})',
  {}, {contextCodeGeneration:{strings:false,wasm:false}});
const scan = text => structuredClone(api.classifyFlokyLiteral(text));
const wallet = '0x'+'ab43Be91'.repeat(5);
const rpc = 'endpoint=https://rpc.invalid';
const log = 'd'.repeat(32), mail = 'c'.repeat(32);
const step = (definition,inputs) => ({type:'action',definition,parent:'',
  inputs:Object.entries(inputs).map(([name,value])=>({name,value}))});
const flow = (...steps) => ({flow:'1'.repeat(32),trigger:{table:'u_request'},
  steps:steps.map((step,i)=>({...step,order:i+1,id:'step_'+(i+1)}))});
function inspect(doc,config=sample,role='reviewer') {
  const report=structuredClone(api.analyzeFlokySecurity(doc,config,role,true));
  assert.ok(api.validFlokyProjection(report,doc.flow));
  assert.ok(globalThis.flokySecurityModel.valid(report,doc.flow));
  assert.deepEqual(report.rules,role==='reviewer'?config.rules:[]);
  assert.doesNotMatch(JSON.stringify(report),/SIMULATED_|0xab43|\.invalid|@|u_request|u_rpc|\{\{|u_payee/);
  return report.findings.map(f=>[f.sink,f.category,f.status,f.reason]);
}

test('wallet detection requires an EVM address token or a labelled simulation marker',()=>{
  for (const text of [wallet,'payee='+wallet.toUpperCase(),'지갑 주소：'+wallet,
    'wallet=SIMULATED_ADDRESS_P15','<p>address=SIMULATED_ADDRESS_P15</p>'])
    assert.deepEqual(scan(text),['wallet_address']);
  for (const text of [wallet+'f',wallet.slice(0,-1),'0x'+'a'.repeat(64),'hash_'+wallet,
    'wallet=0x1234...','address=SIMULATED','SIMULATED_ADDRESS_P15','지갑 주소=[REDACTED]'])
    assert.deepEqual(scan(text),[]);
});

test('RPC candidates require a valid host and clear context, even in HTML or JSON',()=>{
  for (const text of [rpc,'<p>'+rpc+'</p>', 'RPC 주소：wss://beacon.invalid:8546',
    '{"rpcEndpoint":"https://provider.invalid/v2"}','ETH_RPC_URL=http://192.0.2.16:8545',
    'json-rpc: ws://localhost:8546','rpc_endpoint=https://private.node.invalid/path'])
    assert.deepEqual(scan(text),['rpc_endpoint']);
  for (const text of ['endpoint=https://unrelated.invalid','RPC documentation https://docs.invalid/rpc',
    'RPC=ftp://rpc.invalid','rpc=http://300.0.0.1','rpc=http://192.0.2.1:0',
    'rpc=https://private..invalid','rpc=https://-node.invalid','rpc=wss://node.invalid:65536',
    'rpc=***', 'rpc_endpoint is pending','rpc=https://'+'a'.repeat(65000)]) assert.deepEqual(scan(text),[]);
});

test('opt-in rules classify static email and log fragments alongside dynamic references without exposing values',()=>{
  const doc=flow(step(mail,{to:'partner@qa.invalid',body:
    'wallet=SIMULATED_ADDRESS_P15 | owner@treasury.invalid | {{trigger.current.u_note}}'}),
  step(log,{message:rpc+' | api_key=SIMULATED_RPC_ONLY'}));
  const expected=[[1,'unknown','unknown','unclassified'],[1,'contact','deny','dlp'],
    [1,'wallet_address','deny','dlp'],[2,'credential','deny','dlp'],[2,'rpc_endpoint','deny','dlp']];
  for (const role of ['reviewer','user']) assert.deepEqual(inspect(doc,sample,role),expected);
  const legacy={...sample,fields:{},rules:[]};
  assert.deepEqual(inspect(doc,legacy),[expected[0],expected[1],expected[3]]);
  assert.deepEqual(inspect(doc,{...legacy,rules:sample.rules.filter(r=>r.category==='wallet_address')}),
    expected.slice(0,4));
  const split=flow(step(log,{message:wallet.slice(0,22)+'{{trigger.current.u_note}}'+wallet.slice(22)}));
  assert.deepEqual(inspect(split),[expected[0]]);
});

test('field declarations and literal opt-in stay scoped to one Flow and never grant an automatic allow',()=>{
  const doc=flow(step(log,{message:'{{trigger.current.u_payee}}'}),step(log,{message:wallet}),
    step(log,{message:'{{trigger.current.u_rpc}}'}));
  const config={...sample,fields:{},rules:[],flowFields:{
    [doc.flow]:{'u_request.u_payee':'wallet_address','u_request.u_rpc':'rpc_endpoint'}}};
  assert.deepEqual(inspect(doc,config),[[1,'wallet_address','deny','unapproved'],
    [2,'wallet_address','deny','dlp'],[3,'rpc_endpoint','deny','unapproved']]);
  assert.deepEqual(inspect({...doc,flow:'2'.repeat(32)},config),[[1,'unknown','unknown','unclassified'],
    [2,'unknown','unknown','literal'],[3,'unknown','unknown','unclassified']]);
  config.rules=[{category:'wallet_address',channel:'log',destination:'internal',masked:false,decision:'allow'}];
  assert.deepEqual(inspect(doc,config).slice(0,2),[[1,'wallet_address','allow','policy'],
    [2,'wallet_address','review','dlp']]);
});

test('verified custom scripts keep six independent literal classes and retain no script or text',()=>{
  const text=['secret=SIMULATED_ONLY','qa@example.invalid','000229-3000000','4111-1111-1111-1111',
    wallet,rpc].join(' | ');
  const action=api.analyzeFlokyAction({inputs:[],outputs:{},steps:[{kind:'script',
    cid:'aabbccdd-1111-2222-3333-000000000001',inputs:{},outputs:[],script:'gs.warn("'+text+'");'}]});
  const labels=['credential','contact','personal','financial','wallet_address','rpc_endpoint'];
  assert.deepEqual(structuredClone(action),{inputs:[],outputs:{},logs:[labels.map(x=>':'+x)]});
  const doc=flow({...step('9'.repeat(32),{}),snapshot:'8'.repeat(32),custom:action});
  assert.deepEqual(inspect(doc),labels.map(x=>[1,x,'deny','dlp']));
  assert.ok(inspect(doc,{...sample,fields:{},rules:[]}).every(([,tag])=>!labels.slice(4).includes(tag)));
});
