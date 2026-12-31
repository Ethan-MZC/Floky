'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const build=require('../enterprise/servicenow/build-separated.cjs');
const {fixture}=require('./security-ovh.test.cjs');

const table='sys_hub_action_output';
const id=n=>n.toString(16).padStart(32,'0');
const action=fixture().steps[10];
const snapshot=action.action_type,parent=action.action_type_parent;
const outputDefinitions={[snapshot]:parent};
const config={scope:'x_dvt',catalog:'dvt_results',generation:9,eventScope:id(701),eventJob:id(702),
  publisher:id(703),applications:[id(704)],definitions:[snapshot,parent],outputDefinitions};
const port=(element='ready',internal_type='boolean',n=1)=>({
  model:snapshot,sys_id:id(800+n),sys_mod_count:'2',active:'1',element,internal_type,
  name:'var__m_sys_hub_action_output_'+snapshot,default_value:'PRIVATE',label:'PRIVATE'
});
const run=(source,env)=>vm.runInNewContext(source,env,
  {timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});

// Stop the assembled publisher before analysis to inspect only its internal
// metadata. The production entry point never projects output names or types.
function read({rows=[port()],change,setup,hidden,denied,wrongOwner,settings={},role}={}) {
  const f=fixture(),reads=[],fields=new Set();
  f.tables[table]=rows;
  setup?.(f);
  class Secure {
    constructor(name){this.table=name;this.filters=[];}
    isValid(){return Object.hasOwn(f.tables,this.table);}
    isValidField(key){return this.table!=='sys_hub_flow_logic_instance_v2'||key!=='condition';}
    addQuery(...args){this.filters.push(args);}
    setLimit(n){this.limit=n;}
    query(){
      if(this.table===table){
        reads.push([this.filters,this.limit]);
        if(reads.length===2)change?.(rows);
      }
      this.rows=f.tables[this.table].filter(row=>this.filters.every(([key,op,list])=>
        this.table===table && wrongOwner || (op==='IN'?list.split(',').includes(row[key]):row[key]===op)
      )).slice(0,this.limit);
      if(this.table===table && reads.length===2)this.rows.reverse();
    }
    next(){this.row=this.rows.shift();return !!this.row;}
    canRead(){return this.table!==table || !denied;}
    getElement(key){return {canRead:()=>this.table!==table || key!==hidden};}
    getValue(key){if(this.table===table)fields.add(key);return this.row[key]??null;}
  }
  const program=build({...config,...settings}).publish.replace('function requirePublisher()',
    'var testData=hierarchy(root,testPolicy.actions); '+
    'return testRole ? analyzeFlokySecurity(testData,testPolicy,testRole) : testData; function requirePublisher()');
  const data=run(program,{root:f.steps[1].flow,testPolicy:f.policy,testRole:role,global:{JSON},
    sn_scoped_cache:{},GlideRecordSecure:Secure});
  if(role)return JSON.parse(JSON.stringify(data));
  const steps=JSON.parse(JSON.stringify(data)).steps[1].child.steps;
  return {steps,declared:steps[7].declared,reads,fields:[...fields].sort(),data,policy:f.policy};
}

test('a typed custom output can explain control without authorizing the producer or a later payload',()=>{
  const source=require('../enterprise/servicenow/server-source.cjs')('analyzer.js');
  for (const [options,checked] of [[{},true],[{denied:true},false],[{change:r=>r.pop()},false],
    [{rows:[port('different')]},false]]) {
    const {data,policy}=read(options);
    const steps=data.steps[1].child.steps;
    const pill='{{synthetic_10.ready}}';
    steps[8].inputs=[{name:'condition',value:pill+'=true'}];
    steps[10].inputs.find(input=>input.name==='values').value='request='+pill;
    const result=run(source+'\nanalyzeFlokySecurity(data,policy,"user");',{data,policy});
    assert.equal(result.findings.some(x=>x.sink===11),!checked);
    for (const sink of [10,13]) assert.ok(result.findings.some(x=>x.sink===sink&&x.status==='unknown'));
    assert.doesNotMatch(JSON.stringify(result),/ready|PRIVATE|synthetic_10/);
  }
});

test('only stable active scalar declarations on the exact child action snapshot are available',()=>{
  const rows=[port(),port('summary','string',2),port('quantity','integer',3),port('result','choice',4),
    port('private_row','reference',5),{...port('disabled','boolean',6),active:'0'}];
  const result=read({rows,setup:f=>{
    for(const n of [3,4])Object.assign(f.steps[n],{action_type:snapshot,action_type_parent:n===3?parent:id(500)});
  }});
  assert.deepEqual(result.declared,{$ready:'boolean',$summary:'string',$quantity:'integer',$result:'choice'});
  assert.deepEqual(result.steps[0].declared,result.declared);
  assert.equal(result.steps[1].declared,undefined);
  assert.deepEqual(result.reads,Array(2).fill([[['model','IN',snapshot]],33]));
  assert.deepEqual(result.fields,['active','element','internal_type','model','sys_id','sys_mod_count']);
});

test('a typed output resolves its own guard, never the producer or an email containing the output',()=>{
  function setup(f) {
    const pill='{{synthetic_10.ready}}';
    f.steps[11].values=JSON.stringify([{name:'condition',value:pill+'=true^EQ'}]);
    Object.assign(f.steps[13],{action_type:f.steps[1].action_type,action_type_parent:f.steps[1].action_type_parent,
      parent_ui_id:f.steps[9].ui_id,values:JSON.stringify([{name:'ah_body',value:pill},
        {name:'ah_to',value:'qa@partner.example'}])});
  }
  for(const role of ['user','reviewer']){
    const result=read({setup,role});
    assert.ok(result.findings.some(f=>f.sink===10 && f.reason==='unmapped'));
    assert.ok(!result.findings.some(f=>f.sink===11));
    assert.ok(result.findings.some(f=>f.sink===13 && f.status==='unknown'));
    assert.doesNotMatch(JSON.stringify(result),/ready|synthetic_|PRIVATE|var__m_|partner\.example/);
    const hidden=read({setup,role,hidden:'element'});
    assert.ok(hidden.findings.some(f=>f.sink===11 && f.status==='unknown'));
  }
});

test('missing pins, mismatched parents and mapped actions do not request any output schema',()=>{
  for(const options of [
    {settings:{outputDefinitions:undefined}},
    {setup:f=>{f.steps[10].action_type=id(501);}},
    {setup:f=>{f.steps[10].action_type_parent=id(501);}},
    ...[snapshot,parent].map(key=>({setup:f=>{f.policy.actions[key]={kind:'script'};}}))
  ]){
    const result=read(options);
    assert.equal(result.declared,undefined);
    assert.deepEqual(result.reads,[]);
  }
});

test('changed, ambiguous, inaccessible and truncated declarations supply no evidence',()=>{
  for(const options of [
    {rows:[]},{denied:true},{rows:[port(),port('ready','string',2)]},
    {rows:[port(),port('other','string')]},{rows:[port('a.b')]},
    {rows:[{...port(),model:parent}],wrongOwner:true},
    {rows:Array.from({length:33},(_,i)=>port('out_'+i,'string',i))},
    ...['model','sys_id','sys_mod_count','active','element','internal_type'].map(hidden=>({hidden})),
    ...Object.entries({model:parent,sys_id:id(990),sys_mod_count:'3',active:'0',
      element:'different',internal_type:'choice'}).map(([key,value])=>({change:r=>{r[0][key]=value;}})),
    {change:r=>r.push(port('additional','choice',3))},{change:r=>r.pop()}
  ])assert.equal(read(options).declared,undefined);
});

test('output declarations are deployment pins, independent of policy and custom implementation reads',()=>{
  for(const options of [
    {definitions:[snapshot]},{definitions:[parent]},{outputDefinitions:null},{outputDefinitions:[]},
    {outputDefinitions:{[snapshot]:snapshot}},{outputDefinitions:{[snapshot]:[parent]}},
    {customActions:{[snapshot]:{parent,steps:[id(711)]}}},
    {applications:undefined,roots:{[id(710)]:[]},references:{[id(710)]:[]},definitions:undefined}
  ])assert.throws(()=>build({...config,...options}));
  const scripts=build(config);
  assert.doesNotMatch(scripts.results,/sys_hub_action_output|readDeclarations|outputTargets/);
  const rules=JSON.parse(scripts.rules);
  assert.equal(rules.filter(rule=>rule.table===table).length,1);
  assert.ok(!rules.some(rule=>rule.table==='sys_hub_action_input'));
  const rule=rules.find(rule=>rule.table===table),changes=[];
  const row=model=>({model,getValue:key=>key==='model'?model:''});
  for(const [next,prior] of [[snapshot,parent],[parent,snapshot],[parent,id(901)]]){
    const env={current:row(next),previous:row(prior),x_dvt:{FlokySecurityChange:(...args)=>changes.push(args)}};
    if(run(rule.condition,env))run(rule.script,env);
  }
  assert.deepEqual(changes,[[snapshot,''],['',snapshot]]);
});
