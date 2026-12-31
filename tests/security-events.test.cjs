'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const build=require('../enterprise/servicenow/build-separated.cjs');

const id=n=>n.toString(16).padStart(32,'0');
const [a,b,c,child,parent,action,shared,other,publisher,eventJob,app]=
  Array.from({length:11},(_,n)=>id(101+n));
const roots={[a]:[child],[b]:[child],[c]:[]};
const references={[a]:[action,shared],[b]:[shared],[c]:[]};
const config={scope:'x_example',catalog:'example_security',generation:7,publisher,eventJob,eventScope:app,
  roots,publishedParents:{[child]:parent},references};
const scripts=build(config);
const rules=JSON.parse(scripts.rules);
const policy=config.scope+'.security.policy';
const cacheKey=root=>'v3.'+config.generation+'.'+root;
const queue=cacheKey('queued');
const warning='Floky change dispatch unavailable';
const job={sys_id:eventJob,active:'1',run_type:'on_demand',run_as:publisher,
  sys_scope:app,script:'FlokyQAPublishResults();'};
const run=(source,env)=>vm.runInNewContext(source,env,
  {timeout:1000,contextCodeGeneration:{strings:false,wasm:false}});

// The generated Business Rule runs separately from the server-only Script Include.
// Expose only its named entry point to the rule. Record all reads and writes from both.
function fixture(options={}){
  const selected=options.scripts||scripts;
  const calls=[],warnings=[],operations=[],cache=new Map(),before=new Map();
  let sequence=1000;
  for(const root of Object.keys(roots)){
    const key=cacheKey(root),token=id(++sequence);
    before.set(root,token);
    cache.set(key,token);
    cache.set(key+'.'+token,'old publication');
  }
  const manager={
    get(catalog,key){
      operations.push(['get',catalog,key]);
      options.onRead?.(cache,key);
      return cache.get(key)??null;
    },
    put(catalog,key,value){
      operations.push(['put',catalog,key,value]);
      if(options.failPut===key) throw Error('private cache failure');
      if(options.rejectPut===key) return;
      cache.set(key,options.supersede===key?id(4000):value);
    },
    flushScopedCache(catalog,key){
      operations.push(['flush',catalog,key]);
      if(options.failFlush===key) throw Error('private cleanup failure');
      cache.delete(key);
    }
  };
  class Record {
    constructor(table){operations.push(['open',table]);}
    get(key){operations.push(['read',key]);this.key=key;return key===eventJob && !options.missing;}
    getValue(field){return {...job,...options.job}[field]??null;}
  }
  const gs={
    // Workflow Studio can have a different application selected from the job owner.
    getCurrentApplicationId:()=>other,
    generateGUID:()=>id(++sequence),
    warn:message=>warnings.push(message),
    executeNow(record){
      operations.push(['execute',record.key]);
      if(options.fail) throw Error('private failure '+publisher);
      return options.noReceipt ? null : id(++sequence);
    }
  };
  const dispatch=run(selected.dispatch+'\nFlokySecurityChange;',
    {gs,GlideRecord:Record,sn_scoped_cache:{ScopedCacheManager:manager},Date:{now:()=>options.now??1812345678000}});
  function change(table,current,previous=null){
    const rule=JSON.parse(selected.rules).find(r=>r.table===table);
    assert.ok(rule,'missing rule for '+table);
    const row=data=>data && {...data,getValue:field=>data[field]??null};
    const env={current:row(current),previous:row(previous),gs,
      [config.scope]:{FlokySecurityChange(...args){calls.push(args);dispatch(...args);}}};
    const count=calls.length;
    const matches=Boolean(run(rule.condition,env));
    if(matches) run(rule.script,env);
    return calls.length!==count;
  }
  return {cache,before,calls,warnings,operations,change,dispatch};
}

function expectChange(f,affected,{schedule=true}={}){
  const writes=f.operations.filter(([op,,key])=>op==='put' && key!==queue);
  if(schedule) assert.match(f.cache.get(queue),/^\d{13}:[a-f0-9]{32}$/);
  else assert.equal(f.cache.has(queue),false);
  assert.deepEqual(writes.map(([,catalog,key])=>[catalog,key]).sort(),
    affected.map(root=>[config.catalog,cacheKey(root)]).sort());
  for(const [root,old] of f.before){
    const key=cacheKey(root),token=f.cache.get(key);
    if(affected.includes(root)){
      assert.match(token,/^[0-9a-f]{32}$/);
      assert.notEqual(token,old);
      assert.equal(f.cache.has(key+'.'+old),false);
      assert.equal(f.cache.has(key+'.'+token),false);
    }else{
      assert.equal(token,old);
      assert.equal(f.cache.get(key+'.'+old),'old publication');
    }
  }
  const reads=f.operations.filter(([op])=>op==='open'||op==='read'||op==='execute');
  const expected=[['open','sysauto_script'],['read',eventJob]];
  if(schedule) expected.push(['execute',eventJob]);
  assert.deepEqual(reads,expected);
  if(schedule) assert.equal(f.operations.at(-1)[0],'execute');
  assert.deepEqual(f.warnings,schedule?[]:[warning]);
}

test('only pinned Action snapshots and their internal metadata invalidate the corresponding roots',()=>{
  const inner=id(4000),pin={parent:id(4001),steps:[inner]};
  const version=build({...config,customActions:{[action]:pin}});
  for(const [table,key,value] of [
    ['sys_hub_step_instance','action',action], ['sys_hub_action_input','model',action],
    ['sys_hub_action_output','model',action], ['sys_hub_step_ext_input','model_id',inner],
    ['sys_hub_step_ext_output','model_id',inner], ['sys_hub_input_scripts','instance',inner],
    ['sys_variable_value','document_key',inner], ['sys_element_mapping','id',action],
    ['sys_element_mapping','id',inner]
  ]){
    const f=fixture({scripts:version});
    assert.equal(f.change(table,{[key]:id(5050)}),false);
    assert.equal(f.change(table,{[key]:id(5050)},{[key]:value}),true);
    expectChange(f,[a]);
  }
  for(const invalid of [{[other]:pin},{[action]:{...pin,steps:[]}},
    {[action]:{...pin,steps:[inner,inner]}},{[action]:{...pin,steps:[eventJob]}},
    {[action]:{...pin,source:'private_code'}}]) assert.throws(()=>build({...config,customActions:invalid}));
});

test('event artifacts separate the server-only scheduler from rules, GET and periodic builds',()=>{
  for(const script of [scripts.rules,scripts.results]){
    assert.ok(!script.includes(eventJob) && !script.includes(publisher));
    assert.doesNotMatch(script,/executeNow|sysauto_script/);
  }
  assert.doesNotMatch(scripts.results,/FlokySecurityChange/);
  assert.equal(new Set(rules.map(r=>r.table)).size,rules.length);
  const periodic=build({...config,maxAge:360,eventJob:undefined,eventScope:undefined,references:undefined});
  assert.deepEqual(Object.keys(periodic).sort(),['publish','results']);
  const noRefs=build({...config,references:{[a]:[],[b]:[],[c]:[]}});
  assert.ok(!JSON.parse(noRefs.rules).some(r=>r.table==='sys_hub_action_type_definition'));
});

test('one approved flow edit invalidates only its own publication before one scheduled request',()=>{
  for(const [table,field] of [['sys_hub_flow','sys_id'],['sys_hub_trigger_instance_v2','flow'],
    ['sys_hub_flow_component','flow'],['sys_hub_pill_compound','attached_to']]){
    const f=fixture();
    const row={[field]:a,comment:'private value',script:other};
    assert.equal(f.change(table,row),true);
    assert.deepEqual(f.calls,[[a,'']]);
    expectChange(f,[a]);
  }
});

test('a shared snapshot, its parent or a shared Action invalidates both dependent roots once',()=>{
  for(const [table,row] of [['sys_hub_flow_snapshot',{sys_id:child}],['sys_hub_flow',{sys_id:parent}],
    ['sys_hub_flow_component',{flow:child}],['sys_hub_pill_compound',{attached_to:child}],
    ['sys_hub_action_type_definition',{sys_id:shared}],['sys_hub_action_type_snapshot',{sys_id:shared}],
    ['sys_hub_flow_logic_definition',{sys_id:shared}],['sys_transform_definition',{sys_id:shared}]]){
    const f=fixture();
    assert.equal(f.change(table,row,row),true);
    expectChange(f,[a,b]);
  }
  const f=fixture();
  f.change('sys_hub_action_type_definition',{sys_id:action});
  expectChange(f,[a]);
});

test('policy save or rename refreshes all roots without passing policy text to dispatch',()=>{
  for(const [current,previous] of [[policy,null],[policy,'x_other.security.policy'],['unrelated',policy]]){
    const f=fixture();
    assert.equal(f.change('sys_properties',{name:current,value:'private policy'},
      previous && {name:previous,value:'private prior policy'}),true);
    assert.deepEqual(f.calls,[[current===policy?policy:'',previous===policy?policy:'']]);
    expectChange(f,[a,b,c]);
  }
});

test('moving a component checks both owners, deduplicates overlaps and drops unapproved keys',()=>{
  for(const [to,from,affected] of [[c,a,[a,c]],[other,a,[a]],[b,other,[b]],[child,b,[a,b]]]){
    const f=fixture();
    assert.equal(f.change('sys_hub_flow_component',{flow:to},{flow:from}),true);
    assert.deepEqual(f.calls,[[to===other?'':to,from===other?'':from]]);
    expectChange(f,affected);
  }
});

test('unrelated changes and unapproved direct arguments cannot touch cache or schedule jobs',()=>{
  const f=fixture();
  for(const {table} of rules){
    const row={sys_id:other,flow:other,attached_to:other,name:'x_other.security.policy',value:a};
    assert.equal(f.change(table,row,row),false);
  }
  assert.equal(f.change('sys_hub_action_type_definition',{sys_id:a}),false);
  assert.equal(f.change('sys_hub_flow',{sys_id:action}),false);
  for(const key of [null,undefined,'',other,publisher,eventJob,'__proto__','constructor','toString',
    [a],{toString:()=>a},a+'^OR',policy+'.extra']) f.dispatch(key,key);
  assert.deepEqual(f.calls,[]);
  assert.deepEqual(f.operations,[]);
  assert.deepEqual(f.warnings,[]);
});

test('job lookup and configuration failures leave affected roots pending without scheduling',()=>{
  for(const options of [{missing:true},{job:{active:'0'}},{job:{run_type:'periodically'}},
    {job:{run_as:other}},{job:{run_as:null}},{job:{sys_scope:other}},{job:{script:'other();'}}]){
    const f=fixture(options);
    f.change('sys_hub_flow',{sys_id:a});
    expectChange(f,[a],{schedule:false});
  }
});

test('a scheduler exception yields a generic warning after old entries have been invalidated',()=>{
  const f=fixture({fail:true});
  f.change('sys_hub_flow_snapshot',{sys_id:child});
  assert.deepEqual(f.warnings,[warning]);
  assert.equal(f.operations.filter(([op])=>op==='execute').length,1);
  assert.deepEqual(f.operations.at(-1),['flush',config.catalog,queue]);
  assert.ok(!f.cache.has(queue));
  for(const root of [a,b]) assert.notEqual(f.cache.get(cacheKey(root)),f.before.get(root));
});

test('silent cache and scheduler failures do not restore a superseded result',()=>{
  const f=fixture({rejectPut:cacheKey(a)});
  f.dispatch(a);
  assert.equal(f.cache.has(cacheKey(a)),false);
  assert.deepEqual(f.warnings,['Floky change invalidation unavailable']);
  const g=fixture({noReceipt:true});
  g.dispatch(b);
  assert.notEqual(g.cache.get(cacheKey(b)),g.before.get(b));
  assert.deepEqual(g.warnings,[warning]);
});

test('long watch lists fit PDI columns and prefilter in the rule before dispatch',()=>{
  const refs=Array.from({length:25},(_,n)=>id(1000+n));
  const scripts=build({...config,references:{...references,[c]:refs}});
  const list=JSON.parse(scripts.rules);
  assert.ok(list.every(r=>r.condition.length<=254 && r.script.length<=8000));
  const rule=list.find(r=>r.table==='sys_hub_action_type_snapshot');
  const calls=[];
  for(const item of [other,refs[13]]) {
    const env={current:{sys_id:item,getValue:()=>item},previous:null,
      [config.scope]:{FlokySecurityChange:value=>calls.push(value)}};
    if(run(rule.condition,env)) run(rule.script,env);
  }
  assert.deepEqual(calls,[refs[13]]);
});

test('a cold start seeds missing approved roots only on an approved event',()=>{
  for(const old of [null,'private-invalid-token']){
    const f=fixture();
    f.cache.clear();
    if(old) f.cache.set(cacheKey(a),old);
    f.dispatch(other);
    assert.deepEqual(f.operations,[]);
    f.dispatch(a);
    for(const root of [a,b,c]) assert.match(f.cache.get(cacheKey(root)),/^[a-f0-9]{32}$/);
    assert.equal(f.cache.size,4);
    assert.match(f.cache.get(queue),/^\d{13}:[a-f0-9]{32}$/);
    assert.equal(f.operations.filter(([op])=>op==='execute').length,1);
    assert.ok(!f.operations.some(([op])=>op==='flush'));
    assert.deepEqual(f.operations.at(-1),['execute',eventJob]);
    assert.deepEqual(f.warnings,[]);
  }
});

test('evicting a pointer does not republish healthy peers or revive an orphan result',()=>{
  const f=fixture(), orphan=cacheKey(b)+'.'+f.before.get(b);
  f.cache.delete(cacheKey(b));
  f.change('sys_hub_flow',{sys_id:a});
  assert.notEqual(f.cache.get(cacheKey(b)),f.before.get(b));
  assert.equal(f.cache.get(orphan),'old publication');
  assert.equal(f.cache.get(cacheKey(c)),f.before.get(c));
  assert.deepEqual(f.operations.filter(([op])=>op==='put').map(x=>x[2]),[cacheKey(a),cacheKey(b),queue]);
  assert.equal(f.operations.filter(([op])=>op==='execute').length,1);
});

test('a newer token arriving during recovery survives without a second invalidation',()=>{
  let reads=0;
  const f=fixture({onRead(cache,key){
    if(key===cacheKey(b) && ++reads===2) cache.set(key,id(4000));
  }});
  f.cache.delete(cacheKey(b));
  f.dispatch(a);
  assert.equal(f.cache.get(cacheKey(b)),id(4000));
  assert.ok(!f.operations.some(([op,,key])=>op==='put'&&key===cacheKey(b)));
  assert.deepEqual(f.warnings,[]);
});

test('a failed token write clears the affected pointer and lets other dependents schedule',()=>{
  for(const key of [a,child]){
    const f=fixture({failPut:cacheKey(a)});
    f.dispatch(key);
    assert.equal(f.cache.has(cacheKey(a)),false);
    assert.deepEqual(f.warnings,['Floky change invalidation unavailable']);
    assert.equal(f.cache.get(cacheKey(c)),f.before.get(c));
    if(key===child){
      assert.notEqual(f.cache.get(cacheKey(b)),f.before.get(b));
      assert.deepEqual(f.operations.at(-1),['execute',eventJob]);
    }else{
      assert.ok(!f.operations.some(([op])=>op==='open'||op==='execute'));
    }
  }
});

test('discarding an old payload is optional once a fresh pointer is stored',()=>{
  const options={},f=fixture(options);
  const oldKey=cacheKey(a)+'.'+f.before.get(a);
  options.failFlush=oldKey;
  f.dispatch(child);
  assert.equal(f.cache.has(oldKey),true);
  for(const root of [a,b]) assert.notEqual(f.cache.get(cacheKey(root)),f.before.get(root));
  assert.deepEqual(f.operations.at(-1),['execute',eventJob]);
  assert.deepEqual(f.warnings,[]);
});

test('a concurrent token takes precedence without a second schedule or cache flush',()=>{
  const f=fixture({supersede:cacheKey(a)});
  f.dispatch(a);
  assert.equal(f.cache.get(cacheKey(a)),id(4000));
  assert.ok(f.operations.every(([op])=>op==='get'||op==='put'));
  assert.deepEqual(f.warnings,[]);
});

test('a burst of edits rotates every token but schedules once across roots, without extending the deadline',()=>{
  const start=1812345678000,options={now:start},f=fixture(options);
  const unbatched=fixture({rejectPut:queue});
  const jobs=()=>f.operations.filter(([op])=>op==='execute').length;
  const dirty=new Set();
  for(const [table,row] of [['sys_hub_flow_component',{flow:a}],['sys_hub_trigger_instance_v2',{flow:a}],
    ['sys_hub_flow',{sys_id:a}],['sys_hub_flow_snapshot',{sys_id:child}]]){
    assert.ok(f.change(table,row));
    assert.ok(unbatched.change(table,row));
    dirty.add(f.cache.get(cacheKey(a)));
    options.now+=100;
  }
  assert.equal(dirty.size,4);
  assert.notEqual(f.cache.get(cacheKey(b)),f.before.get(b));
  assert.equal(f.cache.get(cacheKey(c)),f.before.get(c));
  assert.equal(unbatched.operations.filter(([op])=>op==='execute').length,4);
  assert.equal(jobs(),1);
  options.now=start+14999;
  f.dispatch(a);
  assert.equal(jobs(),1);
  options.now++;
  f.dispatch(b);
  assert.equal(jobs(),2);
  // Clock rollback and malformed markers should never suppress fresh work.
  options.now=start;
  f.dispatch(a);
  f.cache.set(queue,'malformed');
  f.dispatch(b);
  assert.equal(jobs(),4);
});

test('a failed schedule or unavailable marker cannot prevent a subsequent delivery',()=>{
  for(const settings of [{fail:true},{noReceipt:true},{failPut:queue},{rejectPut:queue}]){
    const f=fixture(settings);
    f.dispatch(a);
    assert.ok(!f.cache.has(queue));
    const pending=f.cache.get(cacheKey(a));
    settings.fail=settings.noReceipt=false;
    f.dispatch(b);
    assert.equal(f.operations.filter(([op])=>op==='execute').length,2);
    assert.equal(f.cache.get(cacheKey(a)),pending);
    assert.equal(f.cache.get(cacheKey(c)),f.before.get(c));
  }
});

test('a corrupted pointer on an unaffected peer is seeded only for an approved change',()=>{
  const f=fixture();
  const bad='corrupt value';
  f.cache.set(cacheKey(c),bad);
  f.dispatch(other);
  assert.equal(f.cache.get(cacheKey(c)),bad);
  f.dispatch(b);
  assert.match(f.cache.get(cacheKey(c)),/^[a-f0-9]{32}$/);
  assert.notEqual(f.cache.get(cacheKey(c)),f.before.get(c));
  assert.equal(f.cache.get(cacheKey(a)),f.before.get(a));
});

test('event manifests require a distinct job and bounded, explicit references for every root',()=>{
  const many=(offset,count)=>Array.from({length:count},(_,n)=>id(offset+n));
  for(const invalid of [{eventScope:undefined},{eventScope:eventJob},{eventScope:publisher},{eventScope:a},
    {eventJob:null},{eventJob:publisher},{eventJob:a},{eventJob:child},
    {eventJob:parent},{eventJob:'A'.repeat(32)},{eventJob:undefined,maxAge:360},{maxAge:360},
    {references:null},{references:[]},{references:{}},{references:{[a]:[],[b]:[],[other]:[]}},
    {references:{...references,[other]:[]}},
    ...[null,{},'bad',[action,action],[eventJob],[publisher],['bad'],many(1000,257)]
      .map(refs=>({references:{...references,[a]:refs}})),
    {references:{[a]:many(1000,256),[b]:many(2000,256),[c]:[other]}}]){
    assert.throws(()=>build({...config,...invalid}),/Invalid Floky publication manifest/);
  }
});
