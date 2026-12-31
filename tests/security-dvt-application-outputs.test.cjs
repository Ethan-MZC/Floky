'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const build=require('../enterprise/servicenow/build-separated.cjs');
const id=n=>n.toString(16).padStart(32,'0');
const [app,second,root,snapshot,parent,shared,foreign]=Array.from({length:7},(_,i)=>id(900+i));
const config={scope:'x_decl',catalog:'decl_results',generation:10,publisher:id(701),eventJob:id(702),
  eventScope:id(703),applications:[app,second],applicationOutputs:true};
const header='sys_hub_action_type_snapshot',output='sys_hub_action_output',property='x_decl.security.applications';
const run=(src,env)=>vm.runInNewContext(src,env,{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
function read({apps=[app],change,hidden,denied,settings={},mapped=false,scope=app,actual=parent}={}){
  const row={sys_id:id(700),sys_class_name:'sys_hub_action_instance_v2',flow:root,order:'1',ui_id:'start',
    action_type:snapshot,action_type_parent:parent,values:'[]'};
  const owner={sys_id:snapshot,parent_action:actual,sys_scope:scope,sys_mod_count:'2'};
  const tables={sys_hub_flow_component:[row],sys_hub_action_instance_v2:[row],
    sys_hub_trigger_instance_v2:[{flow:root,trigger_inputs:'[]'}],[header]:[owner],
    [output]:[{model:snapshot,element:'ready',internal_type:'boolean',active:'1',sys_id:id(710),sys_mod_count:'1'}]};
  const reads=[],fields=new Set();
  class Secure {
    constructor(table){this.table=table;}
    isValid(){return !!tables[this.table];}
    isValidField(){return true;}
    addQuery(...args){this.filter=args;}
    setLimit(n){this.limit=n;}
    query(){
      if(this.table===header||this.table===output)reads.push([this.table,this.filter,this.limit]);
      if(this.table===header&&reads.length===3)change?.(owner);
      const [k,op,value]=this.filter;
      this.rows=tables[this.table].filter(r=>op==='IN'?value.split(',').includes(r[k]):r[k]===op);
    }
    next(){this.row=this.rows.shift();return !!this.row;}
    canRead(){return this.table!==denied;}
    getElement(key){return {canRead:()=>this.table!==header||key!==hidden};}
    getValue(key){if(this.table===header)fields.add(key);return this.row[key]??null;}
  }
  const program=build({...config,...settings}).publish.replace('function requirePublisher()',
    'return hierarchy(testRoot, testActions).steps[0]; function requirePublisher()');
  const step=run(program,{testRoot:root,testActions:mapped?{[parent]:{kind:'script'}}:{},global:{JSON},
    sn_scoped_cache:{},GlideRecordSecure:Secure,gs:{getProperty:(k,f)=>apps===null?f:JSON.stringify(apps)}});
  return {declared:JSON.parse(JSON.stringify(step)).declared,reads,fields:[...fields].sort()};
}
test('dynamic declarations read only the approved linked snapshot and compare the owner and outputs twice',()=>{
  const {declared,reads,fields}=read();
  assert.deepEqual(declared,{$ready:'boolean'});
  const pair=[[header,['sys_id','IN',snapshot],2],[output,['model','IN',snapshot],33]];
  assert.deepEqual(reads,[...pair,...pair]);
  assert.deepEqual(fields,['parent_action','sys_id','sys_mod_count','sys_scope']);
  for(const opts of [{mapped:true},{settings:{applicationOutputs:false}},{apps:[]},{apps:[second]},
    {scope:foreign},{actual:shared},{denied:header},{apps:null,settings:{requireSelection:true}},
    {apps:[app,foreign]},...fields.map(hidden=>({hidden}))]){
    const test=read(opts);
    assert.equal(test.declared,undefined);
    assert.ok(!test.reads.some(([t])=>t===output));
  }
  for(const change of [{parent_action:shared},{sys_scope:second},{sys_mod_count:'3'}])
    assert.equal(read({apps:[app,second],change:r=>Object.assign(r,change)}).declared,undefined);
  assert.equal(read({denied:output}).declared,undefined);
  assert.throws(()=>build({...config,applicationOutputs:'true'}));
});
test('dynamic events honor the current selection and prior owner while shared pins keep their own key',()=>{
  const rules=JSON.parse(build({...config,definitions:[shared,parent],outputDefinitions:{[shared]:parent}}).rules);
  for(const table of [header,output]){
    const rule=rules.find(r=>r.table===table),hits=[];
    const row=(key,scope)=>({getValue:k=>k==='sys_scope'?scope:key});
    class Owner {
      get(key,value){this.id=value;return key==='sys_id';}
      getValue(key){return key==='sys_scope'?(this.id===snapshot?app:second):this.id;}
    }
    for(const [next,prior] of [[snapshot,foreign],[foreign,snapshot],[foreign,foreign],[shared,foreign]]){
      const item=key=>row(key,key===snapshot?app:second);
      run(rule.script,{current:item(next),previous:item(prior),GlideRecord:Owner,
        gs:{getProperty:()=>JSON.stringify([app])},x_decl:{FlokySecurityChange:(...args)=>hits.push(args)}});
    }
    assert.deepEqual(hits,[[property,''],['',property],[shared,'']]);
  }
});
