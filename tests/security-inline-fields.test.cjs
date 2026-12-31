'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('../enterprise/servicenow/server-source.cjs');
const api=vm.runInNewContext([source('analyzer.js'),source('projection.js'),
  '({analyzeFlokySecurity,collectFlokyFields,validFlokyProjection,validFlokyDiscovery})'].join('\n'),
  {},{contextCodeGeneration:{strings:false,wasm:false}});

// Synthetic R21. The saved Log Message may contain a dormant Data Pill and
// scripts for several ports. Only the active entry for this port is evidence.
const log='5bc1bcc6531003003bf1d9109ec587d4', root='a'.repeat(32);
const table='u_qa_version', digest=table+'.img_digest', client=table+'.client_name', key=table+'.sys_id';
const direct=[
  "var row=new GlideRecordSecure('u_qa_version');",
  "row.addQuery('sys_id','SYNTHETIC_NO_MATCH'); row.setLimit(1); row.query();",
  "if(row.next()){return row.getValue('img_digest');}",
  "return '';"
].join('\n');
const helper={name:'QaVersion',script:[
  'var QaVersion=Class.create();',
  'QaVersion.prototype={initialize:function(){}, readVersion:function(){',
  direct.replace('img_digest','client_name'),
  "}, type:'QaVersion'};"
].join('\n')};
const call='var info = new x_qa.QaVersion(); return info.readVersion();';
const resolve=name=>name==='x_qa.QaVersion'?helper:null;
const nested=(script,outer=true,inner=true)=>({
  name:'log_message',parameter:{name:'log_message',type:'string'},value:'{{trigger.current.dormant}}',
  scriptActive:outer,script:{log_message:{scriptActive:inner,script},
    other:{scriptActive:true,script:"return new GlideRecord('u_other').wrong;"}}
});
const fixture=(...messages)=>({flow:root,trigger:{table},steps:messages.map((message,i)=>({
  id:'log_'+(i+1),type:'action',definition:log,snapshot:log,order:i+1,parent:'',
  inputs:[{name:'log_level',value:'info'},message]
}))});
function policy(){
  return {revision:5,fields:{[table+'.dormant']:'credential'},actions:{},rules:[],hosts:{},
    flowFields:{[root]:{[digest]:'internal',[client]:'identifier'}}};
}
function inspect(flow,{cfg=policy(),role='reviewer',resolver=resolve}={}){
  const collector=api.collectFlokyFields(flow.flow,cfg);
  const report=api.analyzeFlokySecurity(flow,cfg,role,true,collector.add,resolver);
  const details=collector.finish();
  assert.ok(api.validFlokyProjection(report,flow.flow));
  assert.ok(api.validFlokyDiscovery(details,report.steps.length,cfg,flow.flow));
  assert.doesNotMatch(JSON.stringify(report),/u_qa_version|img_digest|client_name|sys_id|QaVersion|readVersion|log_message|dormant/);
  assert.doesNotMatch(JSON.stringify([report,details]),/SYNTHETIC_|GlideRecord|prototype|addQuery|getValue|u_other|trigger\.current|x_qa\./);
  return structuredClone({details,findings:report.findings});
}
const origin=(step,use='read')=>({step,kind:step===2?'include':'script',use,method:step===2?'QaVersion.readVersion':''});

test('R21 V2 active Log inputs list direct and approved Include fields but only returned values reach the sink',()=>{
  const flow=fixture(nested(direct),nested(call,'true','true'));
  const expected={partial:false,fields:[
    {path:client,category:'identifier',locked:false,origins:[origin(2)]},
    {path:digest,category:'internal',locked:false,origins:[origin(1)]},
    {path:key,category:'unknown',locked:false,origins:[origin(1,'query'),origin(2,'query')]}
  ]};
  for(const role of ['user','reviewer']){
    const {details,findings}=inspect(flow,{role});
    assert.deepEqual(details,expected);
    assert.deepEqual(findings.map(f=>[f.sink,f.source,f.channel,f.category,f.status,f.reason]),[
      [1,null,'log','internal','deny','unapproved'],[2,null,'log','identifier','deny','unapproved']
    ]);
  }
  assert.deepEqual(source.discoverFieldDetails(flow,policy(),resolve),expected);
  const flat=fixture({...nested(direct),script:direct},{...nested(call),script:call});
  assert.deepEqual(inspect(flat),inspect(flow));
  const cfg=policy();
  cfg.fields[key]='credential';
  const classified=inspect(flow,{cfg});
  assert.deepEqual(classified.findings,inspect(flow).findings);
  assert.equal(classified.details.fields[2].locked,true);
});

test('an inactive outer switch uses just the saved pill, and an inactive or missing inner port never uses a fallback',()=>{
  const calls=[];
  const resolver=name=>{calls.push(name);return resolve(name);};
  for(const flag of [false,'false']){
    const {details,findings}=inspect(fixture(nested(call,flag)),{resolver});
    assert.deepEqual(details,{partial:false,fields:[{path:table+'.dormant',category:'credential',locked:true,
      origins:[{step:1,kind:'pill',method:'',use:'read'}]}]});
    assert.deepEqual(findings.map(f=>[f.source,f.category]),[[0,'credential']]);
  }
  const missing=nested(call);
  delete missing.script.log_message;
  for(const message of [nested(call,true,false),nested(call,true,'false'),missing,nested(''),nested({}),nested(direct,true,1)]){
    const {details,findings}=inspect(fixture(message),{resolver});
    assert.deepEqual(details,{partial:true,fields:[]});
    assert.deepEqual(findings.map(f=>[f.status,f.reason]),[['unknown','opaque']]);
  }
  assert.deepEqual(calls,[]);
});

test('unapproved Includes, dynamic selectors and broken source stay partial without reviving dormant arguments',()=>{
  for(const script of [call,call.replace('x_qa','x_other'),direct.replace("'img_digest'",'fd_data.flow_var.column'),
    "return new GlideRecord('u_qa_version').getValue(",direct+' /* unfinished']){
    const {details,findings}=inspect(fixture(nested(script)),{resolver:script===call?()=>null:resolve});
    assert.equal(details.partial,true);
    assert.ok(details.fields.every(f=>f.path===key && f.origins[0].use==='query'));
    assert.deepEqual(findings.map(f=>[f.status,f.reason]),[['unknown','opaque']]);
  }
});

test('inline Script reads respect root policy isolation and cannot prove a conditional allow',()=>{
  const flow=fixture(nested(direct),nested(call)),cfg=policy();
  cfg.rules.push({category:'internal',channel:'log',destination:'internal',masked:false,decision:'allow'});
  const {findings}=inspect(flow,{cfg});
  assert.deepEqual(findings.map(f=>[f.status,f.reason]),[['unknown','opaque'],['deny','unapproved']]);
  const other=inspect({...flow,flow:'b'.repeat(32)},{cfg});
  assert.ok(other.details.fields.every(f=>f.category==='unknown'));
  assert.deepEqual(other.findings.map(f=>f.reason),['unclassified','unclassified']);
});
