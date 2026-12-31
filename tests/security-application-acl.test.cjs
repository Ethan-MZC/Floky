'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const build = require('../enterprise/servicenow/application-acl.cjs');

const id = n => n.toString(16).padStart(32,'0');
const [app,second,other,publisher,flow,sub,snapshot] = Array.from({length:7},(_,i)=>id(i+1));
const config = {scope:'x_example',publisher,applications:[app,second],requireSelection:true};
const scripts = build(config);
const direct = ['sys_hub_flow','sys_hub_flow.*'];
const base = ['sys_hub_flow_base','sys_hub_flow_block.*'];
const version = 'sys_hub_flow_snapshot.*';
const steps = ['sys_hub_flow_component','sys_hub_flow_component.*','sys_hub_trigger_instance_v2',
  'sys_hub_sub_flow_instance_v2.*','sys_hub_flow_logic_instance_v2.*'];
const pill = 'sys_hub_pill_compound';
const all = [...direct,...base,version,...steps,pill];
const selection = JSON.stringify([app]);
test('optional scope field grants retain the selected header and snapshot predicates',()=>{
  const expanded=build({...config,scopeFields:true});
  assert.equal(Object.keys(expanded).length,13);
  assert.equal(expanded['sys_hub_flow.sys_scope'],scripts['sys_hub_flow.*']);
  assert.equal(expanded['sys_hub_flow_snapshot.sys_scope'],scripts[version]);
});
const root = {sys_id:flow,sys_scope:app,type:'flow'};
const child = {sys_id:sub,sys_scope:app,type:'subflow'};
const snap = {...child,sys_id:snapshot,parent_flow:sub};

// Run each generated Global ACL without exposing any business fields. A mock
// access outside the header schema fails the test even if the ACL catches it.
function evaluate(name,options={}) {
  const records = {
    sys_hub_flow:{[flow]:root,[sub]:child,...options.flows},
    sys_hub_flow_snapshot:{[snapshot]:snap,...options.snapshots}
  };
  const invalid = [], lookups = [], properties = [];
  class Record {
    constructor(table) { this.table = table; }
    get(field,key) {
      if (!Object.hasOwn(records,this.table) || field !== 'sys_id' || !/^[0-9a-f]{32}$/.test(key))
        invalid.push([this.table,field,key]);
      lookups.push([this.table,key]);
      if (options.readError) throw Error('unavailable');
      this.row = records[this.table]?.[key];
      return !!this.row;
    }
    getValue(field) {
      if (!['sys_id','sys_scope','type','parent_flow'].includes(field)) invalid.push(field);
      return this.row?.[field] ?? null;
    }
  }
  const fields = direct.includes(name) ? root : name===version ? snap :
    base.includes(name) ? {sys_id:flow} : name===pill ? {attached_to:flow} : {flow};
  const current = {getValue(field) {
    if (!Object.hasOwn(fields,field)) invalid.push(field);
    return (options.row || fields)[field] ?? null;
  }};
  const gs = {
    getUserID:()=>options.user ?? publisher,
    getSession:()=>({isInteractive:()=>Object.hasOwn(options,'interactive')?options.interactive:false}),
    getProperty(property,fallback) {
      properties.push(property);
      if (options.propertyError) throw Error('unavailable');
      return options.missing ? fallback : (options.raw ?? selection);
    }
  };
  const env = {current,gs,GlideRecord:Record,answer:true};
  vm.runInNewContext((options.scripts || scripts)[name],env,{timeout:1000});
  assert.deepEqual(invalid,[]);
  assert.deepEqual(properties,options.noProperty ? [] : [config.scope+'.security.applications']);
  if (options.noLookup) assert.deepEqual(lookups,[]);
  return env.answer;
}

test('only replaces the 11 publisher ACLs, with no new shared definition grants',()=>{
  assert.deepEqual(Object.keys(scripts).sort(),[...all].sort());
  for (const name of all) assert.equal(evaluate(name),true,name);
  for (const bad of [{publisher:app},{scope:"x_bad'()"},{publisher:'admin'},{requireSelection:1},
    {applications:[]},{applications:[app,app]},{applications:[app,'*']},{applications:'all'},
    {applications:new Array(1)},{applications:[publisher]},{applications:[id(80)],eventScope:id(80)},
    {applications:Array.from({length:17},(_,i)=>id(100+i))}])
    assert.throws(()=>build({...config,...bad}),/Invalid/);
});

test('each ACL rejects another user or interactive context before any property or header read',()=>{
  for (const name of all) for (const opts of [{user:other},{interactive:true},{interactive:undefined}])
    assert.equal(evaluate(name,{...opts,noProperty:true,noLookup:true}),false,name);
});

test('malformed, absent, duplicate, unknown or disabled selections fail closed',()=>{
  for (const opts of [{propertyError:true},{missing:true},...[
    '', '[]','[','null','{}','["*"]','[1]',selection+' '.repeat(2048),JSON.stringify([app,app]),
    JSON.stringify([app,other]),JSON.stringify([[app]]),JSON.stringify([second])
  ].map(raw=>({raw}))]) {
    assert.equal(evaluate(direct[0],opts),false);
    assert.equal(evaluate(pill,opts),false);
  }
  const fallback = build({...config,requireSelection:false});
  assert.equal(evaluate(steps[0],{scripts:fallback,missing:true}),true);
  assert.equal(evaluate(steps[0],{scripts:fallback,raw:'[]'}),false);
  assert.equal(evaluate(direct[0],{raw:JSON.stringify([second,app])}),true);
});

test('admit new Flow and Subflow IDs by selected application and supported header type only',()=>{
  for (const name of direct) {
    assert.equal(evaluate(name,{row:{...child,sys_id:id(71)},noLookup:true}),true);
    for (const row of [{...root,sys_scope:other},{...root,sys_scope:second},{...root,type:'action'},
      {...root,sys_id:'untrusted'}]) assert.equal(evaluate(name,{row,noLookup:true}),false);
  }
  for (const name of [...base,...steps,pill]) {
    const field = base.includes(name) ? 'sys_id' : name===pill ? 'attached_to' : 'flow';
    for (const key of [flow,sub,snapshot])
      assert.equal(evaluate(name,{row:{[field]:key,sys_scope:other}}),true);
    for (const key of ['',flow+'^ORtype=flow',{},[flow],null])
      assert.equal(evaluate(name,{row:{[field]:key},noLookup:true}),false);
    const row = {[field]:flow,sys_scope:app};
    for (const item of [{...root,sys_scope:other},{...root,type:'action'},{...root,sys_id:sub},null])
      assert.equal(evaluate(name,{row,flows:{[flow]:item}}),false);
    assert.equal(evaluate(name,{row,readError:true}),false);
  }
});

test('snapshots and their components require the same selected application and parent type',()=>{
  const raw = JSON.stringify([app,second]);
  for (const [row,parent] of [[{...snap,sys_scope:second},child],[{...snap,type:'flow'},child],
    [snap,{...child,sys_scope:other}],[snap,null],[{...snap,parent_flow:snapshot},child],
    [{...snap,parent_flow:'bad'},child]]) {
    const opts = {raw,flows:{[sub]:parent},snapshots:{[snapshot]:row}};
    assert.equal(evaluate(version,{...opts,row}),false);
    assert.equal(evaluate(base[1],{...opts,row:{sys_id:snapshot}}),false);
    assert.equal(evaluate(steps[0],{...opts,row:{flow:snapshot}}),false);
  }
});
