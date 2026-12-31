'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {gzipSync}=require('node:zlib');
const build=require('../enterprise/servicenow/build-separated.cjs');
require('../extension/security-model.js');

const key=n=>n.toString(16).padStart(32,'0');
const root=key(101),child=key(102),other=key(103),account=key(104),publisher=key(105);
const header='sys_hub_flow', snapshots='sys_hub_flow_snapshot', components='sys_hub_flow_component';
const action='sys_hub_action_instance_v2',call='sys_hub_sub_flow_instance_v2';
const trigger='sys_hub_trigger_instance_v2',pills='sys_hub_pill_compound';
const user='x_floky.security_user',reviewer='x_floky.security_reviewer';
const config={scope:'x_floky',catalog:'floky_results',generation:1,maxAge:300,roots:{[root]:[child]},publisher};
const scripts=build(config);
const gzip=items=>gzipSync(JSON.stringify(items)).toString('base64');
const privateData=/private_|caller_id|incident|sys_hub|sys_id|fork_request|@partner|partner\.example|fd_transform|prescription|\{\{|data-pillvalue/i;

function fixture(){
  const id='abcdef00-1234-4abc-8def-abcdef123456';
  const token='{{fd_transform:'+id+'}}';
  const shared={parent_ui_id:'',sys_mod_count:'1',comment:'private_comment'};
  const invocation={...shared,flow:root,sys_class_name:call,sys_id:key(4),ui_id:'private_call',
    order:'1',subflow:child,subflow_inputs:gzip([{name:'fork_request_sys_id',value:'{{trigger.current.sys_id}}'}])};
  const query={...shared,flow:child,sys_class_name:action,sys_id:key(5),ui_id:'private_lookup',
    order:'1',action_type:key(15),action_type_parent:key(25),values:gzip([
      {name:'table',value:'u_private_fork'},{name:'conditions',value:'request={{subflow.fork_request_sys_id}}^EQ'}
    ])};
  const send={...shared,flow:root,sys_class_name:action,sys_id:key(6),ui_id:'private_mail',
    order:'2',action_type:key(16),action_type_parent:key(26),values:gzip([
      {name:'ah_to',value:'private_qa@partner.example'},
      {name:'ah_body',value:'<span data-pillvalue="'+token+'">private_value</span>'}
    ])};
  const tables={
    [header]:[{sys_id:root,sys_mod_count:'8'},{sys_id:child,type:'subflow',sys_mod_count:'4'},
      {sys_id:other,type:'subflow',sys_mod_count:'4'}],
    [snapshots]:[], [components]:[invocation,query,send],[call]:[invocation],[action]:[query,send],
    [trigger]:[{flow:root,trigger_inputs:gzip([{name:'table',value:'incident'}])}],
    [pills]:[{attached_to:root,ui_id:id,sys_id:key(7),sys_mod_count:'1',transform_compositions:'[]',
      transform_definition_id:'',source_ui_id:'',extra_info:'',prescription:'{{trigger.current.caller_id.email}}'}]
  };
  const policy={revision:9,fields:{'incident.sys_id':'identifier','incident.caller_id.email':'contact'},
    actions:{[key(25)]:{kind:'lookup',table:'table',conditions:['conditions']},
      [key(26)]:{kind:'email',targets:['ah_to'],values:['ah_body']}},
    hosts:{'partner.example':'partner'},
    rules:[{category:'contact',channel:'email',destination:'partner',masked:false,decision:'deny'}]};
  return {tables,policy,cache:new Map(),now:1812345678000,warnings:[]};
}

// Each generation and GET runs in a fresh VM. Only the platform state survives.
function execute(f,program,request){
  const reads=[],queries=[],fields=[],events=[],headers={};
  let status,body,checks=0,properties=0,gets=0;
  class Secure {
    constructor(table){ this.table=table;this.filters=[];reads.push(table); }
    isValid(){ return Object.hasOwn(f.tables,this.table); }
    isValidField(field){ return field!==f.invalidField; }
    addQuery(...args){ this.filters.push(args); }
    setLimit(n){ this.limit=n; }
    query(){
      queries.push([this.table,...this.filters]);
      this.rows=f.tables[this.table].filter(row=>this.filters.every(([field,op,values])=>
        op==='IN'?values.split(',').includes(row[field]):row[field]===op)).slice(0,this.limit);
    }
    next(){ this.row=this.rows.shift();return !!this.row; }
    canRead(){ return (!f.denied || this.row.sys_id!==f.denied) && this.table!==f.deniedTable; }
    getElement(field){
      return {canRead:()=>field!==f.deniedField || this.row.sys_id!==f.deniedFieldId};
    }
    getValue(field){ fields.push(field);return this.row[field]??null; }
  }
  const cache={
    get(catalog,id){
      events.push(['get',catalog,id]);
      f.beforeGet?.(++gets);
      return f.cache.get(catalog+':'+id)??null;
    },
    put(catalog,id,value){
      events.push(['put',catalog,id]);
      f.beforePut?.(id);
      if(f.putFails) throw Error('private_cache_error');
      f.cache.set(catalog+':'+id,value);
      f.afterPut?.(id);
    },
    flushScopedCache(catalog,id){
      events.push(['flush',catalog,id]);f.cache.delete(catalog+':'+id);
    }
  };
  const gs={
    warn(message){ f.warnings.push(message); },
    executeNow(){ events.push(['executeNow']); },
    eventQueue(){ events.push(['eventQueue']); },
    eventQueueScheduled(){ events.push(['eventQueueScheduled']); },
    isLoggedIn(){ return !f.loggedOut; },
    getUserID(){
      checks++;
      if(!request) return Object.hasOwn(f,'publisherId')?f.publisherId:publisher;
      return checks>1 && f.switchUser?other:account;
    },
    getSession(){ return {isInteractive:()=>Object.hasOwn(f,'interactive')?f.interactive:false}; },
    getUser(){
      if(!request) return {getRoles:()=>Object.hasOwn(f,'publisherRoles')?f.publisherRoles:['fd_read_flows']};
      const roles=checks>1 && f.revoke?[user]:f.roles||[user];
      return {getRoles:()=>roles,getUserRoles:()=>f.direct||[],
        hasRole:role=>role!==f.inactive && (roles.includes(role)||roles.includes('admin'))};
    },
    getProperty(name){
      if(name!=='x_floky.security.policy') throw Error('private_wrong_property');
      f.beforePolicy?.(++properties);
      return JSON.stringify(f.policy);
    }
  };
  const env={global:{JSON},gs,GlideRecordSecure:Secure,sn_scoped_cache:{ScopedCacheManager:cache},
    GlideDateTime:class {getNumericValue(){return String(f.now);}}};
  if(request) Object.assign(env,{request,response:{
    setStatus(value){status=value;},setContentType(value){headers.type=value;},
    setHeader(k,v){headers[k]=v;},getStreamWriter(){return {writeString(value){body=value;}};}
  }});
  vm.runInNewContext(program,env,{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
  assert.doesNotMatch(JSON.stringify(f.warnings),privateData);
  assert.ok(!JSON.stringify(f.warnings).includes(publisher));
  return {reads,queries,fields,events,headers,status,body};
}
function publish(f,program=scripts.publish){
  const before=f.warnings.length;
  const result=execute(f,program);
  assert.deepEqual(f.warnings.slice(before),[]);
  assert.ok(result.events.some(([op])=>op==='put'));
  for(const [key,value] of f.cache){
    assert.doesNotMatch(value,privateData);
    assert.ok(!key.includes(publisher) && !value.includes(publisher));
  }
  return result;
}
function get(f,expected=200,program=scripts.results,id=root){
  // User-selected policy, role and action parameters must have no effect.
  const request={pathParams:{flow:id},queryParams:{publish:true,regenerate:true,role:'reviewer',
    root:other,dependencies:[other],policy:'private_request',catalog:'private_other'}};
  const response=execute(f,program,request);
  const {reads,events,headers,status,body,fields}=response;
  assert.ok(reads.every(t=>[header,snapshots].includes(t)),JSON.stringify(reads));
  assert.ok(fields.every(k=>['sys_id','sys_mod_count','type','parent_flow','active'].includes(k)));
  assert.ok(events.every(([op])=>op==='get'),JSON.stringify(events));
  assert.equal(headers.type,'application/json');
  assert.equal(headers['Cache-Control'],'no-store');
  assert.equal(headers['X-Floky-Projection'],status===200?'1':undefined);
  assert.equal(status,expected);
  assert.doesNotMatch(body,privateData);
  assert.ok(!body.includes(publisher));
  if(status!==200) {
    assert.equal(body,'{}');
    return response;
  }
  const result=globalThis.flokySecurityModel.parse(JSON.parse(body),id);
  assert.ok(result);
  return {...response,result};
}

test('only the publishing script contains the required account ID, independently of the GET user',()=>{
  assert.ok(scripts.publish.includes('var publisher = "'+publisher+'"'));
  assert.ok(!scripts.results.includes(publisher));
  const alternate=build({...config,publisher:key(333)});
  assert.equal(alternate.results,scripts.results);
  assert.ok(!alternate.publish.includes(publisher));
  const f=fixture();
  f.publisherRoles='fd_read_flows, x_example.flow_admin_viewer';
  publish(f);
  get(f);
  const blocked=execute(f,alternate.publish);
  assert.deepEqual(blocked.reads,[]);
  assert.equal(f.cache.size,0);
});

test('publisher identity, noninteractive session and effective roles are required before source reads',()=>{
  for(const settings of [
    {publisherId:account},{publisherId:null},{interactive:true},{interactive:'false'},{interactive:undefined},
    {publisherRoles:['admin']},{publisherRoles:'fd_read_flows, security_admin'},
    {publisherRoles:['fd_read_flows','flow_admin']},{publisherRoles:['ADMIN']},
    {publisherRoles:null},{publisherRoles:{}},{publisherRoles:[undefined]},
    {publisherRoles:'[fd_read_flows, flow_admin]'}
  ]){
    const f=fixture();
    publish(f);
    let policyReads=0;
    Object.assign(f,settings,{beforePolicy(){policyReads++;}});
    const denied=execute(f,scripts.publish);
    assert.deepEqual(denied.reads,[]);
    assert.equal(policyReads,0);
    assert.deepEqual(denied.events.map(([op])=>op),['flush']);
    assert.equal(f.cache.size,0);
    assert.deepEqual(f.warnings,['Floky publication unavailable (403)']);
  }
});

test('publisher guard runs again immediately before writing the shared result',()=>{
  for(const change of [{publisherId:other},{interactive:true},{publisherRoles:['security_admin']}]){
    const f=fixture();
    publish(f);
    f.beforePolicy=n=>{if(n===2)Object.assign(f,change);};
    const denied=execute(f,scripts.publish);
    assert.ok(denied.reads.includes(components));
    assert.deepEqual(denied.events.map(([op])=>op),['flush']);
    assert.equal(f.cache.size,0);
    assert.deepEqual(f.warnings,['Floky publication unavailable (403)']);
  }
});

test('scheduled publisher stores only projected data, while GET reads headers and separates roles',()=>{
  const f=fixture();
  assert.equal(get(f,409).events.length,1);
  assert.equal(f.cache.size,0);
  const run=publish(f);
  for(const table of [components,call,action,pills])assert.ok(run.reads.includes(table));
  assert.equal(f.cache.size,1);
  assert.doesNotMatch([...f.cache.values()][0],/abcdef00|private|ah_body|ah_to|<span/);
  const original=[...f.cache.values()][0];
  const normal=get(f).result;
  assert.equal(normal.role,'user');
  assert.deepEqual(normal.rules,[]);
  assert.deepEqual(normal.findings,[
    {source:0,via:[1],sink:2,category:'identifier',channel:'lookup',destination:'internal',
      masked:false,status:'review',reason:'input'},
    {source:0,via:[],sink:3,category:'contact',channel:'email',destination:'partner',
      masked:false,status:'deny',reason:'policy'}
  ]);
  f.roles=[user,reviewer];
  assert.equal(get(f).result.role,'user');
  f.direct=[reviewer];
  const reviewed=get(f).result;
  assert.deepEqual(reviewed,{...normal,role:'reviewer',rules:f.policy.rules});
  assert.equal([...f.cache.values()][0],original);
});

test('stored rich-text mail pill maps to the Body on both roles only for a bindings-aware reader',()=>{
  const f=fixture();
  publish(f);
  const before=[...f.cache.values()];
  for(const role of ['user','reviewer']){
    f.direct=role==='reviewer'?[reviewer]:[];
    f.roles=[user,...f.direct];
    const legacy=get(f).result;
    assert.equal(legacy.findings[1].bindings,undefined);
    for(const version of ['1','2',null]){
      const response=execute(f,scripts.results,{pathParams:{flow:root},getHeader:k=>k==='X-Floky-Bindings'?version:null});
      assert.equal(response.status,200);
      assert.doesNotMatch(response.body,privateData);
      assert.ok(response.reads.every(t=>[header,snapshots].includes(t)));
      const result=globalThis.flokySecurityModel.parse(JSON.parse(response.body),root);
      assert.equal(result.role,role);
      assert.deepEqual(result.findings[1].bindings,version==='1'?[[1,1]]:undefined);
      delete result.findings[1].bindings;
      assert.deepEqual(result,legacy);
    }
  }
  assert.deepEqual([...f.cache.values()],before);
});

test('GET never schedules, traverses components or rebuilds a missing publication',()=>{
  const f=fixture();
  assert.doesNotMatch(scripts.results,/publishFloky|analyzeFlokySecurity|sys_hub_flow_component|cache\.put/);
  for(const [id,status] of [[root,409],[child,403],[other,403],['private_id',400]]){
    assert.equal(get(f,status,scripts.results,id).reads.includes(components),false);
  }
  assert.equal(f.cache.size,0);
  assert.deepEqual(f.warnings,[]);
  publish(f);
  f.deniedTable=components;
  assert.equal(get(f).result.findings.length,2);
});

test('active base grants, session identity and reviewer status are rechecked after cache access',()=>{
  const f=fixture();
  publish(f);
  for(const settings of [{roles:['admin']},{inactive:user},{loggedOut:true},{roles:[reviewer],direct:[reviewer]}]){
    const result=get({...f,...settings},403);
    assert.deepEqual(result.events,[]);
    assert.deepEqual(result.reads,[]);
  }
  get({...f,switchUser:true},403);
  get({...f,roles:[user,reviewer],direct:[reviewer],revoke:true},403);
});

test('a pinned published snapshot requires its exact active parent and never reads snapshot data on GET',()=>{
  const f=fixture();
  const [snapshot]=f.tables[header].splice(1,1);
  f.tables[snapshots].push({...snapshot,parent_flow:other});
  const parent=f.tables[header][1];
  parent.active='1';
  const pair=build({...config,publishedParents:{[child]:other}});
  publish(f,pair.publish);
  assert.deepEqual([...new Set(get(f,200,pair.results).reads)],[header]);
  assert.equal(get({...f,deniedField:'active',deniedFieldId:other},403,pair.results).events.length,0);
  parent.active='0';
  get(f,403,pair.results);
  parent.active='1';
  parent.sys_mod_count='5';
  get(f,409,pair.results);
  f.tables[snapshots][0].parent_flow=key(999);
  execute(f,pair.publish);
  assert.equal(f.cache.size,0);
  assert.throws(()=>build({...config,publishedParents:{[child]:root}}));
  assert.throws(()=>build({...config,publishedParents:{[other]:child}}));
});

test('root, child, and snapshot parent ACLs gate the complete cached response',()=>{
  const f=fixture();
  publish(f);
  for(const denied of [root,child]){
    assert.deepEqual(get({...f,denied},403).events,[]);
    assert.deepEqual(get({...f,deniedField:'sys_mod_count',deniedFieldId:denied},403).events,[]);
  }
  const [snapshot]=f.tables[header].splice(1,1);
  f.tables[snapshots].push({...snapshot,parent_flow:other});
  publish(f);
  get(f);
  for(const denied of [child,other])get({...f,denied},403);
  get({...f,deniedField:'parent_flow',deniedFieldId:child},403);
});

test('publication only inspects approved subflows, including their version identity',()=>{
  const f=fixture();
  publish(f);
  const alternate=build({...config,roots:{[root]:[other]}});
  // The other subflow has the same revision counter but a different ID.
  get(f,409,alternate.results);
  const narrow=build({...config,roots:{[root]:[]}});
  const run=publish(f,narrow.publish);
  assert.ok(!run.queries.some(([, ...filters])=>filters.some(([,value])=>value===child)));
  const result=get(f,200,narrow.results).result;
  assert.equal(result.findings[0].status,'unknown');
  assert.ok(!result.steps.some(s=>s.kind==='lookup'));
  assert.ok(result.findings.some(r=>r.status==='deny'));
});

test('TTL, generation, publication races and source revision changes discard stale projections',()=>{
  const f=fixture();
  publish(f);
  get({...f,now:f.now+299999});
  get({...f,now:f.now+300000},409);
  get({...f,now:f.now-1},409);
  get(f,409,build({...config,generation:2}).results);
  get({...f,policy:{...f.policy,revision:10}},409);
  for(const row of f.tables[header].slice(0,2)){
    const prior=row.sys_mod_count;
    row.sys_mod_count='11';
    get(f,409);
    row.sys_mod_count=prior;
  }
  f.beforeGet=count=>{if(count===2)f.cache.clear();};
  get(f,409);
  publish(f);
  f.beforeGet=count=>{if(count===1)f.tables[header][1].sys_mod_count='12';};
  get(f,409);
});

test('changes after the initial header and cache checks discard a pending GET',()=>{
  for(const [status,change] of [
    [403,f=>{f.denied=child;}],
    [409,f=>{f.now+=config.maxAge*1000;}],
    [409,f=>{f.policy.revision++;}]
  ]){
    const f=fixture();
    publish(f);
    f.beforePolicy=n=>{if(n===1)change(f);};
    get(f,status);
  }
});

test('a failed second root invalidates only its own cache entry',()=>{
  const f=fixture(),second=key(201);
  const program=build({...config,roots:{[root]:[child],[second]:[]}});
  f.tables[header].push({sys_id:second,sys_mod_count:'2'});
  f.tables[trigger].push({...f.tables[trigger][0],flow:second});
  const send={...f.tables[action][1],flow:second,sys_id:key(202),order:'1',values:gzip([
    {name:'ah_to',value:'private_copy@partner.example'},
    {name:'ah_body',value:'{{trigger.current.caller_id.email}}'}
  ])};
  f.tables[components].push(send);
  f.tables[action].push(send);
  publish(f,program.publish);
  assert.equal(f.cache.size,2);
  assert.equal(get(f,200,program.results,second).result.findings.length,1);
  f.denied=second;
  execute(f,program.publish);
  assert.equal(f.warnings.length,1);
  assert.equal(f.cache.size,1);
  delete f.denied;
  get(f,409,program.results,second);
  assert.equal(get(f,200,program.results).result.findings.length,2);
});

test('poisoned projections and malformed cache data cannot cross either role boundary',()=>{
  const f=fixture();
  publish(f);
  const [[id,raw]]=f.cache;
  for(const poison of [
    r=>r.result.steps[2].label='private_name',r=>r.result.role='user',
    r=>r.result.flow=other,r=>r.result.findings[0].reason='private_script',
    r=>r.result.findings[0].destination='external',r=>r.result.findings[0].status='allow',
    r=>r.result.findings[1].via=[1,1],r=>r.result.rules[0].debug='private_rule'
  ]){
    const record=JSON.parse(raw);
    poison(record);
    f.cache.set(id,JSON.stringify(record));
    get(f,503);
    get({...f,roles:[user,reviewer],direct:[reviewer]},503);
  }
  for(const broken of ['private_error','x'.repeat(524289)]){
    f.cache.set(id,broken);
    get(f,503);
  }
});

test('cached permissions must agree with the server policy even at the same revision',()=>{
  const f=fixture();
  const rule=f.policy.rules[0];
  // JSON property order is not part of a rule's meaning.
  f.policy.rules[0]={decision:rule.decision,masked:rule.masked,category:rule.category,
    destination:rule.destination,channel:rule.channel};
  publish(f);
  get(f);
  const [[id,raw]]=f.cache;
  const record=JSON.parse(raw);
  record.result.rules[0].decision='allow';
  record.result.findings[1].status='allow';
  f.cache.set(id,JSON.stringify(record));
  get(f,503); // an allow cannot carry the cached denial's display metadata
  delete record.result.findings[1].bindings;
  f.cache.set(id,JSON.stringify(record));
  get(f,409);
  get({...f,roles:[user,reviewer],direct:[reviewer]},409);
  f.cache.set(id,raw);
  f.policy.rules[0].destination='internal';
  get(f,409);
});

test('a failed or changed publication invalidates the previously cached result without logging inputs',()=>{
  for(const settings of [{denied:child},{deniedTable:components},{putFails:true},
    {beforePolicy(n){if(n===2)this.policy.revision++;}}]){
    const f=fixture();
    publish(f);
    Object.assign(f,settings);
    const run=execute(f,scripts.publish);
    assert.ok(run.events.some(([op])=>op==='flush'));
    assert.equal(f.cache.size,0);
    assert.equal(f.warnings.length,1);
    assert.match(f.warnings[0],/^Floky publication unavailable \(\d+\)$/);
  }
});

const eventConfig={...config,maxAge:undefined,eventJob:key(300),eventScope:key(301),references:{[root]:[key(25)]}};
const eventKey=config.catalog+':v3.1.'+root;
const queueKey=config.catalog+':v3.1.queued';

// Run the generated rule and dispatch function in separate VM contexts. The job
// is only recorded here. Publication and each GET use independent user sessions.
function deliver(f,pair,table,owner){
  const requests=[];
  const job={active:'1',run_type:'on_demand',run_as:publisher,sys_scope:eventConfig.eventScope,
    script:'FlokyQAPublishResults();'};
  class ConfigRow {
    constructor(name){assert.equal(name,'sysauto_script');}
    get(id){return id===eventConfig.eventJob;}
    getValue(field){return job[field];}
  }
  const gs={generateGUID:()=>key(++f.sequence),warn:message=>f.warnings.push(message),
    executeNow(record){assert.ok(record instanceof ConfigRow);requests.push(record);return key(900);}};
  const cache={get:(name,id)=>f.cache.get(name+':'+id)??null,
    put:(name,id,value)=>f.cache.set(name+':'+id,value),
    flushScopedCache:(name,id)=>f.cache.delete(name+':'+id)};
  const run=(code,env)=>vm.runInNewContext(code,env,{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
  const dispatch=run(pair.dispatch+'\nFlokySecurityChange;',{
    gs,GlideRecord:ConfigRow,sn_scoped_cache:{ScopedCacheManager:cache}});
  const rule=JSON.parse(pair.rules).find(item=>item.table===table);
  const env={gs,previous:null,current:{...owner,getValue:field=>owner[field]},
    [config.scope]:{FlokySecurityChange:dispatch}};
  if(run(rule.condition,env)) run(rule.script,env);
  assert.deepEqual(f.warnings,[]);
  return requests.length;
}

test('event delivery to projected GET keeps non-admin users separate through recovery and revocation',()=>{
  const f=fixture(),pair=build(eventConfig);
  f.sequence=700;
  const actor={roles:[user],deniedTable:components};
  const review={...actor,roles:[user,reviewer],direct:[reviewer]};
  const read=(who,code=200,id=root)=>get({...f,...who},code,pair.results,id);
  assert.equal(deliver(f,pair,header,{sys_id:other}),0);
  read(review,403,other);
  read(actor,409);
  assert.equal(f.cache.size,0);
  assert.equal(deliver(f,pair,header,{sys_id:root}),1);
  read(review,409);
  publish(f,pair.publish);
  const basic=read(actor).result,privileged=read(review).result;
  assert.deepEqual(basic.rules,[]);
  assert.deepEqual(privileged,{...basic,role:'reviewer',rules:f.policy.rules});
  assert.equal(basic.findings.filter(x=>x.status==='deny'&&x.channel==='email').length,1);
  assert.deepEqual(basic.findings.find(x=>x.channel==='lookup').via,[1]);
  assert.equal(read({...review,direct:[]}).result.role,'user');
  for(const who of [actor,review]){
    read(who,403,other);
    read({...who,denied:child},403);
  }
  read({roles:['admin']},403);
  read({...review,revoke:true},403);
  read({roles:[]},403);
  const token=f.cache.get(eventKey);
  f.cache.delete(eventKey);
  const orphan=new Map(f.cache);
  read(actor,409);
  read(review,409);
  assert.equal(deliver(f,pair,header,{sys_id:other}),0);
  assert.deepEqual(f.cache,orphan);
  assert.equal(deliver(f,pair,components,{flow:child}),1);
  assert.notEqual(f.cache.get(eventKey),token);
  read(review,409);
  publish(f,pair.publish);
  assert.deepEqual(read(actor).result,basic);
  assert.deepEqual(read(review).result,privileged);
  f.policy.revision++;
  read(actor,409);
  assert.equal(deliver(f,pair,'sys_properties',{name:config.scope+'.security.policy'}),1);
  publish(f,pair.publish);
  assert.equal(read(review).result.revision,f.policy.revision);
  assert.deepEqual(read(actor).result.rules,[]);
});

test('one pending job consumes the latest event and a change during publication schedules a successor',()=>{
  const f=fixture(),pair=build(eventConfig);
  f.sequence=700;
  const save=()=>deliver(f,pair,header,{sys_id:root});
  assert.equal(save(),1);
  const first=f.cache.get(eventKey);
  assert.equal(deliver(f,pair,components,{flow:child}),0);
  assert.equal(save(),0);
  const second=f.cache.get(eventKey);
  assert.notEqual(first,second);
  assert.ok(f.cache.has(queueKey));
  get(f,409,pair.results);
  const denied=execute({...f,interactive:true,warnings:[]},pair.publish);
  assert.deepEqual(denied.reads,[]);
  assert.ok(f.cache.has(queueKey));
  publish(f,pair.publish);
  assert.equal(f.cache.has(queueKey),false);
  assert.ok(!f.cache.has(eventKey+'.'+first));
  assert.ok(f.cache.has(eventKey+'.'+second));
  get(f,200,pair.results);
  assert.equal(save(),1);
  const older=f.cache.get(eventKey);
  let replacement;
  f.afterPut=()=>{
    delete f.afterPut;
    replacement=save();
  };
  publish(f,pair.publish);
  assert.equal(replacement,1);
  assert.ok(f.cache.has(queueKey));
  assert.equal(f.cache.has(eventKey+'.'+older),false);
  get(f,409,pair.results);
  publish(f,pair.publish);
  get(f,200,pair.results);
});

test('a delivered event repairs a stale, missing or malformed peer without running analysis on healthy peers',()=>{
  const second=key(201),otherKey=config.catalog+':v3.1.'+second;
  const pair=build({...eventConfig,roots:{[root]:[child],[second]:[]},
    references:{[root]:[key(25)],[second]:[key(26)]}});
  const f=fixture();
  f.sequence=700;
  const peer={sys_id:second,sys_mod_count:'1'};
  const send={...f.tables[action][1],flow:second,order:'1',sys_id:key(202),
    values:gzip([{name:'ah_to',value:'private_qa@partner.example'},
      {name:'ah_body',value:'{{trigger.current.caller_id.email}}'}])};
  f.tables[header].push(peer);
  f.tables[trigger].push({...f.tables[trigger][0],flow:second});
  f.tables[action].push(send);
  f.tables[components].push(send);
  function update(){
    assert.equal(deliver(f,pair,header,{sys_id:root}),1);
    const run=publish(f,pair.publish);
    get(f,200,pair.results,second);
    return run.queries.filter(([t,...args])=>t===components && args.some(([,id])=>id===second)).length;
  }
  assert.equal(update(),1);
  const packet=otherKey+'.'+f.cache.get(otherKey);
  const old=f.cache.get(packet);
  f.now++;
  assert.equal(update(),0);
  assert.equal(f.cache.get(packet),old);
  for(const corrupt of ['missing','malformed','shape','header','policy','rules']){
    let status=409;
    if(corrupt==='missing') f.cache.delete(packet);
    if(corrupt==='malformed') { f.cache.set(packet,'private_bad_json'); status=503; }
    if(corrupt==='shape'){
      const snapshot=JSON.parse(f.cache.get(packet));
      snapshot.result.secret='private_value';
      f.cache.set(packet,JSON.stringify(snapshot));
      status=503;
    }
    if(corrupt==='header') peer.sys_mod_count='2';
    if(corrupt==='policy') f.policy.revision++;
    if(corrupt==='rules') f.policy.rules[0].decision='allow';
    get(f,status,pair.results,second);
    assert.equal(update(),1,corrupt);
    assert.equal(update(),0,corrupt);
  }
});

test('event publication retries one transient write, stops on a new token and keeps failures pending',()=>{
  const pair=build(eventConfig);
  for(const mode of ['once','permanent','superseded','lost pointer']){
    const f=fixture(),token=key(401);
    f.cache.set(eventKey,token);
    let writes=0;
    f.beforePut=()=>{
      writes++;
      if(mode==='superseded') f.cache.set(eventKey,key(402));
      if(mode!=='lost pointer' && (writes===1 || mode==='permanent')) throw Error('private_write');
    };
    if(mode==='lost pointer') f.afterPut=()=>f.cache.delete(eventKey);
    const result=execute(f,pair.publish);
    assert.equal(writes,mode==='once'||mode==='permanent'?2:1);
    assert.equal(result.queries.filter(([t,...args])=>t===components && args.some(([,id])=>id===root)).length,1);
    get(f,mode==='once'?200:409,pair.results);
    if(mode==='lost pointer') assert.equal(f.cache.has(eventKey+'.'+token),false);
    if(mode==='superseded') assert.equal(f.cache.get(eventKey),key(402));
    if(mode==='permanent'){
      assert.equal(f.warnings.length,1);
      delete f.beforePut;
      publish(f,pair.publish);
      get(f,200,pair.results);
    }
  }
});

test('event publisher skips roots without tokens and GET cannot schedule or write even on a miss',()=>{
  const f=fixture(),pair=build(eventConfig);
  assert.doesNotMatch(pair.results,/\b(?:executeNow|eventQueue|eventQueueScheduled|publishFloky|analyzeFlokySecurity)\b|cache\.(?:put|flushScopedCache)/);
  publish(f); // A periodic publication must not satisfy a missing event token.
  const before=new Map(f.cache);
  const skipped=execute(f,pair.publish);
  assert.deepEqual(skipped.reads,[]);
  assert.ok(skipped.events.every(([op])=>op==='get'));
  get(f,409,pair.results);
  assert.deepEqual(f.cache,before);
  f.cache.set(eventKey,'private_invalid_token');
  assert.deepEqual(execute(f,pair.publish).reads,[]);
  get(f,409,pair.results);
  f.cache.set(eventKey,key(401));
  get(f,409,pair.results);
  assert.equal(f.cache.size,before.size+1);
  assert.deepEqual(f.warnings,[]);
});

test('event results stay valid after six idle minutes and duplicate deliveries do not read source rows',()=>{
  const f=fixture(),pair=build(eventConfig),token=key(401);
  f.cache.set(eventKey,token);
  const first=publish(f,pair.publish);
  assert.ok(first.reads.includes(components));
  assert.equal(f.cache.get(eventKey),token);
  assert.ok(f.cache.has(eventKey+'.'+token));
  const saved=new Map(f.cache);
  const normal=get(f,200,pair.results);
  assert.equal(normal.result.role,'user');
  assert.deepEqual(normal.result.rules,[]);
  assert.equal(normal.result.findings.length,2);
  assert.ok(!normal.body.includes(token));
  f.now+=360001;
  assert.equal(get(f,200,pair.results).body,normal.body);
  const duplicate=execute(f,pair.publish);
  assert.deepEqual(duplicate.reads,[]);
  assert.ok(duplicate.events.every(([op])=>op==='get'));
  const review=get({...f,roles:[user,reviewer],direct:[reviewer]},200,pair.results);
  assert.deepEqual(review.result,{...normal.result,role:'reviewer',rules:f.policy.rules});
  get({...f,denied:child},403,pair.results);
  get(f,409,build({...eventConfig,generation:2}).results);
  get({...f,policy:{...f.policy,revision:10}},409,pair.results);
  assert.deepEqual(f.cache,saved);
  assert.deepEqual(f.warnings,[]);
});

test('an event for one root skips the other even when both depend on the same child',()=>{
  const f=fixture(),second=key(201);
  const pair=build({...eventConfig,roots:{[second]:[child],[root]:[child]},
    references:{[second]:[key(25)],[root]:[key(25)]}});
  f.cache.set(eventKey,key(401));
  const run=publish(f,pair.publish);
  assert.ok(!run.queries.some(([, ...filters])=>filters.some(([,value])=>value===second)));
  assert.ok(run.queries.some(([, ...filters])=>filters.some(([,value])=>value===child)));
  get(f,200,pair.results);
});

test('token changes during GET or publication suppress old results even when header versions match',()=>{
  const f=fixture(),pair=build(eventConfig);
  f.cache.set(eventKey,key(401));
  publish(f,pair.publish);
  f.beforePolicy=n=>{if(n===1)f.cache.set(eventKey,key(402));};
  get(f,409,pair.results);
  delete f.beforePolicy;
  get(f,409,pair.results);
  f.beforePolicy=n=>{if(n===1)f.cache.set(eventKey,key(403));};
  execute(f,pair.publish);
  delete f.beforePolicy;
  assert.equal(f.cache.get(eventKey),key(403));
  get(f,409,pair.results);
  publish(f,pair.publish);
  assert.ok(f.cache.has(eventKey+'.'+key(403)));
  get(f,200,pair.results);
  f.cache.delete(eventKey);
  get(f,409,pair.results);
});

test('late completion of an earlier event cannot erase the newer publication',()=>{
  const f=fixture(),pair=build(eventConfig);
  f.cache.set(eventKey,key(401));
  let newer;
  f.beforePolicy=()=>{
    delete f.beforePolicy; // Complete the newer worker before the first one resumes.
    f.cache.set(eventKey,key(402));
    publish(f,pair.publish);
    newer=f.cache.get(eventKey+'.'+key(402));
  };
  execute(f,pair.publish);
  assert.ok(newer);
  assert.equal(f.cache.get(eventKey),key(402));
  assert.equal(f.cache.get(eventKey+'.'+key(402)),newer);
  get(f,200,pair.results);
});

test('an unapproved worker or temporary write failure leaves the event pending for a retry',()=>{
  const pair=build(eventConfig);
  for(const settings of [{publisherId:account},{interactive:true},{publisherRoles:['admin']},{putFails:true}]){
    const f=fixture();
    f.cache.set(eventKey,key(401));
    const attempt=execute({...f,...settings},pair.publish);
    if(!settings.putFails) assert.deepEqual(attempt.reads,[]);
    else assert.ok(attempt.events.some(([op])=>op==='put'));
    assert.equal(f.cache.get(eventKey),key(401));
    get(f,409,pair.results);
    publish(f,pair.publish);
    get(f,200,pair.results);
  }
});

test('build rejects malformed or excessive manifests before creating either entry point',()=>{
  for(const invalid of [
    {publisher:undefined},{publisher:null},{publisher:'A'.repeat(32)},{publisher:root},{publisher:child},
    {publisher:'not_an_id'},{publisher:[publisher]},
    {scope:'global'},{scope:"x_floky'"},{catalog:'not valid'},{generation:0},{generation:1.5},
    {maxAge:29},{maxAge:901},{roots:{}},{roots:[]},{roots:{not_a_flow:[]}},
    {roots:{[root]:[root]}},{roots:{[root]:[child,child]}},{roots:{[root]:['invalid']}},
    {roots:{[root]:Array.from({length:13},(_,n)=>key(n))}},
    {roots:Object.fromEntries(Array.from({length:33},(_,n)=>[key(n),[]]))}
  ])assert.throws(()=>build({...config,...invalid}),/Invalid Floky publication manifest/);
  const custom=build({...config,scope:'x_company_floky'});
  for(const script of Object.values(custom)){
    assert.match(script,/'x_company_floky'/);
    assert.doesNotMatch(script,/\/\* (?:MANIFEST|INSERT)/);
    assert.doesNotThrow(()=>new vm.Script(script));
  }
});
