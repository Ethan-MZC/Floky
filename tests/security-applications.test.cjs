'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {gzipSync}=require('node:zlib');
const build=require('../enterprise/servicenow/build-separated.cjs');
const {fixture:ovh}=require('./security-ovh.test.cjs');

const id=n=>n.toString(16).padStart(32,'0');
const [selected,other,publisher,eventJob,eventScope,viewer,newFlow,newSubflow,foreign]=
  Array.from({length:9},(_,i)=>id(801+i));
const scope='x_example',policyKey=scope+'.security.policy',appKey=scope+'.security.applications';
const bankKey=policyKey+'.v2.banks',banks=[id(80001),id(80002)];
const slot=(bank,i)=>policyKey+'.v2.'+bank+'.'+i;
const user=scope+'.security_user',reviewer=scope+'.security_reviewer';
const header='sys_hub_flow',versions='sys_hub_flow_snapshot',components='sys_hub_flow_component';
const triggers='sys_hub_trigger_instance_v2';
const definitions=[...new Set(ovh().steps.flatMap(s=>[s.logic_definition,s.action_type,s.action_type_parent]).filter(Boolean))];
const config={scope,catalog:'example_results',generation:8,publisher,eventJob,eventScope,
  applications:[selected],definitions};
const run=(program,env)=>vm.runInNewContext(program,env,
  {timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
const privateData=/synthetic_|@partner|partner\.example|caller_id|incident|sys_hub|fork_request|\{\{|ah_body|SIMULATED_|GlideRecord|Class\.create|x_qa\.Reader|u_unused|\.prototype/i;

// Use the same synthetic OVH design as the fixed-ID tests. A published version
// has fifteen steps. The current editable Subflow deliberately has only one.
function fixture(options={}){
  const scripts=build({...config,...options}),rules=JSON.parse(scripts.rules);
  const {tables,steps,policy}=ovh();
  const [root,parent]=tables[header],snapshot=tables[versions][0];
  Object.assign(root,{type:'flow',active:'0'});
  for(const row of [root,parent,snapshot,...tables[components],...tables[triggers]])row.sys_scope=selected;
  const warnings=[],cache=new Map(),jobs=[],reads=[],writes=[],properties={[policyKey]:JSON.stringify(policy)};
  let sequence=1000;
  function addStep(owner,base,overrides={}){
    const row={...base,sys_id:id(++sequence),sys_scope:owner.sys_scope,flow:owner.sys_id,...overrides};
    tables[components].push(row);
    tables[row.sys_class_name].push(row);
    return row;
  }
  function addFlow(key,app=selected){
    const row={...root,sys_id:key,sys_scope:app};
    tables[header].push(row);
    tables[triggers].push({...tables[triggers][0],flow:key,sys_scope:app});
    addStep(row,steps[1]);
    return row;
  }
  function addSubflow(key,app=selected){
    const row={...parent,sys_id:key,sys_scope:app,active:'0'};
    tables[header].push(row);
    addStep(row,steps[3]);
    return row;
  }
  addStep(parent,steps[3]);
  const outside=addFlow(foreign,other);
  const denied=new Set(),job={sys_id:eventJob,active:'1',run_type:'on_demand',run_as:publisher,
    sys_scope:eventScope,script:'FlokyQAPublishResults();'};
  class Secure {
    constructor(table){this.table=table;this.filters=[];reads.push([table,this.filters]);}
    isValid(){return Object.hasOwn(tables,this.table);}
    isValidField(field){return !(this.table==='sys_hub_flow_logic_instance_v2' && field==='condition');}
    addQuery(...args){this.filters.push(args);}
    setLimit(n){this.limit=n;}
    query(){
      this.rows=tables[this.table].filter(row=>!denied.has(row.sys_id) && this.filters.every(([key,op,value])=>
        op==='IN'?value.split(',').includes(row[key]):row[key]===op)).slice(0,this.limit);
    }
    next(){this.row=this.rows.shift();return !!this.row;}
    canRead(){return !denied.has(this.row.sys_id);}
    getElement(field){return {canRead:()=>!denied.has(this.row.sys_id+'.'+field)};}
    getValue(field){return this.row[field]??null;}
  }
  const manager={
    get:(catalog,key)=>cache.get(catalog+':'+key)??null,
    put(catalog,key,value){writes.push(key);cache.set(catalog+':'+key,value);},
    flushScopedCache(catalog,key){writes.push(key);cache.delete(catalog+':'+key);}
  };
  const gs={
    generateGUID:()=>id(++sequence),isLoggedIn:()=>true,warn:msg=>warnings.push(msg),
    getProperty:(key,fallback)=>properties[key]??fallback,
    executeNow(record){jobs.push(record.key);return id(++sequence);}
  };
  const env={global:{JSON},gs,GlideRecordSecure:Secure,sn_scoped_cache:{ScopedCacheManager:manager},
    GlideDateTime:class {getNumericValue(){return '1812345678000';}}};
  class Job {
    constructor(table){assert.equal(table,'sysauto_script');}
    get(key){this.key=key;return key===job.sys_id;}
    getValue(key){return job[key];}
  }
  const dispatch=run(scripts.dispatch+'\nFlokySecurityChange;',{...env,GlideRecord:Job});
  class OwnerHeader {
    constructor(table){assert.equal(table,'sys_hub_flow_base');}
    get(key){
      this.owner=[...tables[header],...tables[versions]].find(row=>row.sys_id===key);
      return !!this.owner;
    }
    getValue(field){assert.equal(field,'sys_scope');return this.owner[field]??null;}
  }
  function change(table,current,previous=null){
    const rule=rules.find(r=>r.table===table);
    assert.ok(rule,table);
    const row=r=>r&&{...r,getValue:key=>r[key]??null};
    const context={...env,GlideRecord:OwnerHeader,current:row(current),previous:row(previous),
      [scope]:{FlokySecurityChange:dispatch}};
    if(run(rule.condition,context))run(rule.script,context);
  }
  function publish({account=publisher,interactive=false,roles=[]}={}){
    const start=reads.length;
    run(scripts.publish,{...env,gs:{...gs,getUserID:()=>account,getSession:()=>({isInteractive:()=>interactive}),
      getUser:()=>({getRoles:()=>roles})}});
    assert.doesNotMatch([...cache.values(),...warnings].join(''),privateData);
    return reads.slice(start);
  }
  function start(){
    dispatch(policyKey,'');
    assert.deepEqual(jobs,[eventJob]);
    return publish();
  }
  function get(key,{roles=[user],direct=roles,status=200,fields=null,hasRole=r=>roles.includes(r)}={}){
    const start=reads.length,jobCount=jobs.length,writeCount=writes.length;
    const request={pathParams:{flow:key},queryParams:{applications:[other],role:'reviewer',publish:true},
      getHeader:name=>name==='X-Floky-Bindings'?'1':name==='X-Floky-Fields'?fields:null};
    const headers={};
    let body,code;
    const response={setStatus:s=>{code=s;},setHeader:(k,v)=>{headers[k]=v;},setContentType:()=>{},
      getStreamWriter:()=>({writeString:v=>{body=v;}})};
    run(scripts.results,{...env,request,response,gs:{...gs,getUserID:()=>viewer,
      getUser:()=>({getRoles:()=>roles,getUserRoles:()=>direct,hasRole})}});
    for(const [table,filters] of reads.slice(start)){
      assert.ok([header,versions].includes(table),table);
      assert.ok(filters.some(([field])=>field==='sys_id'),'GET must not enumerate the application');
    }
    assert.equal(jobs.length,jobCount);
    assert.equal(writes.length,writeCount);
    assert.equal(headers['Cache-Control'],'no-store');
    assert.equal(code,status);
    assert.doesNotMatch(body,privateData);
    if(code!==200){assert.equal(body,'{}');return;}
    for(const hidden of [publisher,selected,other,snapshot.sys_id])assert.ok(!body.includes(hidden));
    const result=globalThis.flokySecurityModel.parse(JSON.parse(body),key);
    assert.ok(result);
    return result;
  }
  function apply(key,data,{roles=editor.roles,direct=roles,hasRole=r=>roles.includes(r),
    headers={},status=200,trigger=false,failPage=false,afterPage,flushOnCommit=false}={}){
    const start=reads.length,before={...properties},jobCount=jobs.length,updates=[],requests=[];
    const incoming={'x-usertoken':'SIMULATED_CSRF','content-type':'application/json','x-floky-fields':'1',...headers};
    const request={pathParams:{flow:key},body:{data},queryParams:{},
      getHeader:name=>incoming[name.toLowerCase()]??null};
    const sent={};
    let code,body;
    const response={setStatus:s=>{code=s;},setHeader:(k,v)=>{sent[k]=v;},setContentType:()=>{},
      getStreamWriter:()=>({writeString:v=>{body=v;}})};
    function setProperty(name,value){
      const previous=properties[name];
      updates.push({name,value,previous});
      if(failPage && name!==policyKey) return;
      properties[name]=value;
      if(flushOnCommit && name===policyKey) cache.clear();
      if(trigger) change('sys_properties',{name,value},{name,value:previous});
      if(afterPage && name!==policyKey) afterPage(name,updates.length);
    }
    function FlokySecurityChange(name,previous){
      requests.push([name,previous]);
      dispatch(name,previous);
    }
    run(scripts.apply,{...env,request,response,FlokySecurityChange,gs:{...gs,setProperty,getUserID:()=>viewer,
      getUser:()=>({getRoles:()=>roles,getUserRoles:()=>direct,hasRole})}});
    for(const [table,filters] of reads.slice(start)){
      assert.ok([header,versions].includes(table),table);
      assert.ok(filters.some(([field])=>field==='sys_id'),'POST must not enumerate the application');
    }
    assert.equal(sent['Cache-Control'],'no-store');
    assert.equal(code,status);
    assert.doesNotMatch(body+warnings.join(''),privateData);
    const active=JSON.parse(before[policyKey]).batch;
    const target=active===banks[0]?banks[1]:banks[0];
    const slots=Array.from({length:18},(_,i)=>slot(target,i));
    assert.deepEqual(Object.keys(properties),Object.keys(before),'POST must never create or remove a property');
    for(const {name,value,previous} of updates){
      assert.equal(typeof value,'string');
      assert.ok(value.length<=4000);
      if(name!==policyKey){
        assert.ok(slots.includes(name),'only an inactive bank can be written');
        assert.ok(previous,'each page must be pre-provisioned');
      }
    }
    for(const [name,value] of Object.entries(before)){
      if(name!==policyKey && name!==bankKey && !slots.includes(name)) assert.equal(properties[name],value);
    }
    if(code!==200){
      assert.equal(body,'{}');
      assert.equal(sent['X-Floky-Applied'],undefined);
      if(afterPage){
        assert.ok(updates.length>0 && updates.every(u=>u.name!==policyKey));
        assert.equal(properties[policyKey],before[policyKey]);
      }else{
        assert.deepEqual(properties,before);
        if(failPage) assert.ok(updates.length>0);
        else assert.deepEqual(updates,[]);
      }
      assert.equal(jobs.length,jobCount);
      assert.deepEqual(requests,[]);
      return;
    }
    assert.equal(sent['X-Floky-Applied'],'1');
    assert.deepEqual(JSON.parse(body),{result:{revision:data.revision+1}});
    assert.equal(updates.at(-1).name,policyKey);
    assert.equal(JSON.parse(properties[policyKey]).batch,target);
    assert.equal(properties[bankKey],before[bankKey]);
    assert.equal(jobs.length,jobCount+1);
    assert.deepEqual(requests,trigger?[]:[[policyKey,'']]);
    return updates;
  }
  return {root,parent,snapshot,outside,steps,policy,properties,warnings,denied,jobs,cache,
    addStep,addFlow,addSubflow,change,start,publish,get,apply};
}

test('application mode requires bounded, unambiguous scope IDs and an event-only publisher',()=>{
  for(const applications of [[],[selected,selected],['OVH HOODI'],[selected+'^OR'],['global'],
    [null],selected,Array.from({length:17},(_,i)=>id(i+1))]){
    assert.throws(()=>build({...config,applications}));
  }
  for(const invalid of [{roots:{[id(100)]:[]}},{references:{}},{publishedParents:{}},{maxAge:300},
    {eventJob:undefined},{applications:[publisher]},{applications:[eventJob]},{applications:[eventScope]},
    {definitions:[selected]},{definitions:[publisher]},{definitions:[id(7),id(7)]},{requireSelection:'true'}])
    assert.throws(()=>build({...config,...invalid}));
  const scripts=build(config);
  assert.doesNotMatch(scripts.results,/executeNow|sys_hub_flow_component|analyzeFlokySecurity|cache\.put/);
  assert.ok(!scripts.results.includes(publisher));
  assert.ok(JSON.parse(scripts.rules).every(rule=>rule.condition.length<=254 && rule.script.length<=8000));
});

test('OVH is discovered by application, with a pinned version, sealed GET and separate roles',()=>{
  const f=fixture(),key=f.root.sys_id;
  f.get(key,{status:409});
  const reads=f.start();
  assert.deepEqual(f.warnings,[]);
  assert.ok(reads.some(([table,filters])=>table===header && filters.some(([field])=>field==='sys_scope')));
  const normal=f.get(key);
  assert.equal(normal.steps.length,18);
  assert.deepEqual(normal.findings.filter(r=>r.bindings).map(r=>r.bindings),[[[1,1]]]);
  assert.equal(normal.role,'user');
  assert.deepEqual(normal.rules,[]);
  assert.deepEqual(f.get(key,{roles:[user,reviewer],direct:[user]}),normal);
  assert.deepEqual(f.get(key,{roles:[user,reviewer]}),{...normal,role:'reviewer',rules:f.policy.rules});
  f.get(key,{roles:['admin'],status:403});
  f.get(foreign,{status:403});
  assert.equal(f.get(f.parent.sys_id).steps.length,2);
  assert.equal(f.jobs.length,1);
});

const pin={api:'x_qa.Reader',app:selected,id:id(910),version:0,script:
  "var Reader=Class.create(); Reader.prototype={read:function(key){"+
  "var item=new GlideRecordSecure('u_box'); item.addQuery('number',key); "+
  "item.query(); if(item.next()) return item.getValue('u_wallet'); return '';}, "+
  "unused:function(){var row=new GlideRecord('u_unused'); return row.u_private;}, type:'Reader'};"};
const editor={roles:[user,reviewer,'admin'],fields:'1'};
function scriptFixture(options={},prepare=()=>{}){
  const f=fixture({fieldDiscovery:true,scriptIncludes:[pin],...options});
  f.properties[appKey]=JSON.stringify([selected]);
  f.steps[1].values=JSON.stringify({inputs:[
    {name:'ah_to',value:'qa@partner.example'},
    {name:'ah_body',value:'SIMULATED_DORMANT',scriptActive:true,script:{
      ah_body:{scriptActive:true,script:"return new x_qa.Reader().read('SIMULATED_FILTER');"}}}
  ]});
  f.steps[2].subflow_inputs='[]';
  f.policy.fields['u_box.number']='identifier';
  f.policy.flowFields={[f.root.sys_id]:{'u_box.u_wallet':'wallet_address'}};
  prepare(f);
  f.properties[policyKey]=JSON.stringify(f.policy);
  const reads=f.start();
  assert.deepEqual(f.warnings,[]);
  assert.ok(!reads.some(([table])=>['sys_script_include','u_box','u_unused'].includes(table)));
  return f;
}

test('only the publisher receives a bounded, unambiguous Include inventory',()=>{
  const scripts=build({...config,fieldDiscovery:true,scriptIncludes:[pin]});
  assert.ok(scripts.publish.includes(pin.script));
  for(const [name,script] of Object.entries(scripts)){
    if(name==='publish') continue;
    for(const hidden of [pin.api,pin.id,'u_box','u_unused']) assert.ok(!script.includes(hidden),name);
  }
  const item=i=>({...pin,id:id(1000+i),api:pin.api+i});
  for(const invalid of [
    {fieldDiscovery:'true'},{scriptIncludes:{}},{scriptIncludes:[null]},
    {scriptIncludes:[pin,{...item(1),id:pin.id}]},{scriptIncludes:[pin,{...item(1),api:pin.api}]},
    {scriptIncludes:Array.from({length:17},(_,i)=>item(i))},
    {scriptIncludes:Array.from({length:5},(_,i)=>({...item(i),script:'a'.repeat(16384)}))},
    ...[{app:other},{id:eventJob},{version:-1},{version:'0'},{version:0.5},{api:'x_qa.*'},
      {api:'Reader'},{api:'x_qa.Reader.read()'},{script:' '},{script:'x'.repeat(16385)},
      {unexpected:'key'}].map(change=>({scriptIncludes:[{...pin,...change}]}))
  ]) assert.throws(()=>build({...config,...invalid}),/Invalid Floky publication manifest/);
});

test('field names are cached outside the projection and sent only to an opted-in direct reviewer with admin',()=>{
  const f=scriptFixture(),key=f.root.sys_id;
  const record=JSON.parse([...f.cache.values()].find(s=>s.includes('"flow":"'+key+'"')));
  assert.ok(!('discovery' in record.result));
  assert.ok(!JSON.stringify(record).includes(pin.id));
  assert.equal(record.discovery.partial,false);
  const origin={step:1,kind:'include',method:'Reader.read'};
  assert.deepEqual(record.discovery.fields,[
    {path:'u_box.number',category:'identifier',locked:true,origins:[{...origin,use:'query'}]},
    {path:'u_box.u_wallet',category:'wallet_address',locked:false,origins:[{...origin,use:'read'}]}
  ]);
  assert.deepEqual(record.result.findings.filter(r=>r.sink===1).map(r=>[r.category,r.status]),
    [['wallet_address','deny']]);
  for(const options of [
    {fields:'1'},{roles:[user,'admin'],fields:'1'},{roles:[user,reviewer],fields:'1'},
    {...editor,direct:[user,'admin']},{...editor,fields:null},{...editor,fields:'true'},
    {...editor,hasRole:r=>r!=='admin'},{roles:[user,reviewer],fields:'1',hasRole:()=>true}
  ]){
    const result=f.get(key,options);
    assert.ok(!('discovery' in result));
    assert.doesNotMatch(JSON.stringify(result),/u_box|Reader\.read/);
  }
  f.get(key,{...editor,roles:['admin',reviewer],status:403});
  let adminChecks=0;
  f.get(key,{...editor,hasRole:r=>r!=='admin'||++adminChecks===1,status:403});
  assert.equal(adminChecks,2);
  const normal=f.get(key,{roles:editor.roles});
  assert.deepEqual(f.get(key,editor),{...normal,discovery:record.discovery});
  f.denied.add(f.parent.sys_id);
  f.get(key,{...editor,status:403});
});

test('disabling discovery preserves approvals without returning any metadata',()=>{
  for(const fieldDiscovery of [undefined,false]){
    const f=scriptFixture({fieldDiscovery});
    const result=f.get(f.root.sys_id,editor);
    assert.ok(result.findings.some(r=>r.sink===1 && r.category==='wallet_address' && r.status==='deny'));
    assert.ok(!('discovery' in result));
    assert.doesNotMatch([...f.cache.values()].join(''),/u_box|Reader\.read|discovery/);
  }
});

test('unapproved, mismatched and out-of-scope Includes remain partial and do not expose another app’s fields',()=>{
  for(const scriptIncludes of [[],[{...pin,api:'x_qa.Other'}],[{...pin,app:other}]]){
    const f=scriptFixture({applications:[selected,other],scriptIncludes});
    const result=f.get(f.root.sys_id,editor);
    assert.deepEqual(result.discovery,{partial:true,fields:[]});
    assert.ok(result.findings.some(r=>r.sink===1 && r.status==='unknown'));
    assert.doesNotMatch([...f.cache.values()].join(''),/u_box|Reader\.read/);
  }
});

test('an editor cannot receive malformed metadata or labels that disagree with live policy',()=>{
  const f=scriptFixture(),key=f.root.sys_id;
  const [cacheKey,raw]=[...f.cache].find(([,s])=>s.includes('"flow":"'+key+'"'));
  const record=JSON.parse(raw),d=record.discovery;
  const field=d.fields[0],origin=field.origins[0];
  for(const discovery of [undefined,{...d,script:pin.script},{...d,partial:'false'},
    {...d,fields:[field,field]},{...d,fields:[...d.fields].reverse()},
    ...[{locked:false},{category:'unknown'},{path:'u_box.number=SIMULATED_FILTER'},
      {origins:[]},{origins:[{...origin,step:record.result.steps.length}]},
      {origins:[{...origin,method:'Reader.read()'}]},{origins:[{...origin,kind:'script'}]},
      {origins:[{...origin,script:pin.script}]}].map(change=>({...d,fields:[{...field,...change}]}))
  ]){
    f.cache.set(cacheKey,JSON.stringify({...record,discovery}));
    f.get(key,{...editor,status:503});
    assert.ok(!('discovery' in f.get(key,{fields:'1'})));
  }
  f.cache.set(cacheKey,raw);
  f.policy.flowFields[key]['u_box.u_wallet']='credential';
  f.properties[policyKey]=JSON.stringify(f.policy);
  f.get(key,{...editor,status:503});
});

function writableFixture({nearLimit=false}={}){
  const f=scriptFixture({fieldWrites:true},f=>{
    f.properties[bankKey]=JSON.stringify(banks);
    for(const bank of banks) for(let i=0;i<18;i++) f.properties[slot(bank,i)]='[]';
    f.addFlow(newFlow);
    f.policy.flowFields[newFlow]={'u_box.u_wallet':'internal'};
    if(nearLimit){
      // Simulate an almost-full legacy property. The next approved patch
      // introduces a new field and cannot fit into this property any more.
      const local=f.policy.flowFields[newFlow];
      let n=0;
      while(JSON.stringify(f.policy).length<3930) local['u_spare.key'+(++n)]='internal';
      const spare='u_spare.',overhead=JSON.stringify({[spare]:'internal'}).length-1;
      local[spare+'x'.repeat(3990-JSON.stringify(f.policy).length-overhead)]='internal';
      assert.equal(JSON.stringify(f.policy).length,3990);
    }
  });
  const key=f.root.sys_id,model=f.get(key,editor);
  assert.match(model.editToken,/^[0-9a-f]{32}$/);
  const data={revision:model.revision,editToken:model.editToken,changes:{'u_box.u_wallet':'credential'}};
  return {f,key,data};
}

function effectivePolicy(f){
  const pointer=JSON.parse(f.properties[policyKey]);
  assert.equal(pointer.format,'floky-pages-2');
  assert.match(pointer.batch,/^[0-9a-f]{32}$/);
  let text='';
  for(let i=0;i<Math.ceil(pointer.length/3600);i++){
    const page=f.properties[policyKey+'.v2.'+pointer.batch+'.'+i];
    assert.equal(page[0]+page.at(-1),'[]');
    text+=page.slice(1,-1);
  }
  assert.equal(text.length,pointer.length);
  const policy=JSON.parse(text);
  assert.equal(policy.revision,pointer.revision);
  return policy;
}

test('only an explicitly writable application gives a field editor both POST and a token',()=>{
  for(const options of [{},{fieldDiscovery:true},{fieldDiscovery:true,fieldWrites:false}]){
    assert.equal(build({...config,...options}).apply,undefined);
    const f=scriptFixture(options);
    assert.ok(!('editToken' in f.get(f.root.sys_id,editor)));
  }
  for(const invalid of [{fieldWrites:true},{fieldDiscovery:false,fieldWrites:true},
    {fieldDiscovery:true,fieldWrites:'true'}]) assert.throws(()=>build({...config,...invalid}));
  const scripts=build({...config,fieldDiscovery:true,fieldWrites:true,scriptIncludes:[pin]});
  assert.equal(typeof scripts.apply,'string');
  assert.doesNotMatch(scripts.apply,/x_qa\.Reader|u_box|u_unused|sys_script_include|sys_hub_flow_component/);
  assert.doesNotMatch(scripts.results,/setProperty|executeNow|cache\.put/);
  const {f,key}=writableFixture();
  for(const opts of [{fields:'1'},{roles:editor.roles},{...editor,roles:[user,reviewer]},
    {...editor,roles:[user,'admin']},{...editor,direct:[user,'admin']}]){
    assert.ok(!('editToken' in f.get(key,opts)));
  }
});

test('POST rechecks editor privileges, header ACLs, the user token and content type before writing',()=>{
  const {f,key,data}=writableFixture();
  for(const options of [{roles:['admin']},{roles:[user]},{roles:[user,reviewer]},
    {roles:[user,'admin']},{direct:[user,'admin']},{hasRole:r=>r!=='admin'},
    {roles:[user,reviewer],hasRole:()=>true},{headers:{'x-usertoken':null}},
    {headers:{'x-usertoken':''}},{headers:{'x-floky-fields':null}}]){
    f.apply(key,data,{...options,status:403});
  }
  for(const value of [null,'text/plain']){
    f.apply(key,data,{headers:{'content-type':value},status:400});
  }
  f.apply(foreign,data,{status:403});
  for(const denied of [key,key+'.sys_scope',f.parent.sys_id,f.parent.sys_id+'.sys_scope']){
    f.denied.add(denied);
    f.apply(key,data,{status:403});
    f.denied.clear();
  }
});

test('the field patch is restricted to discovered paths and cannot weaken a shared classification',()=>{
  const {f,key,data}=writableFixture();
  for(const changes of [{},[],null,{'u_box.u_wallet':'unknown'},{'u_box.u_wallet':'SIMULATED_UNKNOWN'},
    {'u_box.u_wallet':'wallet_address'},{'u_box.number':'contact'},{'u_box.unread':'internal'},
    {'u_unused.u_private':'internal'},{...data.changes,'u_box.*':'credential'},
    {'u_box.u_wallet':'credential','u_box.number':'internal'}]){
    f.apply(key,{...data,changes},{status:changes===null || Array.isArray(changes)?400:422});
  }
  for(const override of [{flow:newFlow},{rules:[]},{revision:'1'},{editToken:null},{editToken:'invalid'}]){
    f.apply(key,{...data,...override},{status:400});
  }
});

test('write tokens bind to the saved design, root and policy revision',()=>{
  const {f,key,data}=writableFixture();
  f.apply(newFlow,data,{status:409});
  f.apply(key,{...data,revision:data.revision+1},{status:409});
  f.apply(key,{...data,editToken:id(1)},{status:409});
  f.change(components,f.steps[1]);
  f.apply(key,data,{status:409});
  f.publish();
  assert.notEqual(f.get(key,editor).editToken,data.editToken);
  f.apply(key,data,{status:409});
});

test('POST merges only this Flow, advances the policy once and refreshes all results once',()=>{
  for(const trigger of [false,true]){
    const {f,key,data}=writableFixture();
    const sibling=f.get(newFlow,editor);
    const expected=structuredClone(f.policy);
    expected.revision++;
    Object.assign(expected.flowFields[key],data.changes);
    f.apply(key,data,{trigger});
    assert.deepEqual(effectivePolicy(f),expected);
    for(const flow of [key,newFlow]) f.get(flow,{...editor,status:409});
    f.publish();
    const updated=f.get(key,editor),peer=f.get(newFlow,editor);
    assert.deepEqual(updated.rules,expected.rules);
    assert.equal(updated.revision,expected.revision);
    assert.notEqual(updated.editToken,data.editToken);
    assert.ok(updated.findings.some(r=>r.sink===1 && r.status==='deny' && r.category==='credential'));
    assert.equal(updated.discovery.fields.find(r=>r.path==='u_box.u_wallet').category,'credential');
    assert.equal(peer.revision,expected.revision);
    assert.deepEqual(peer.discovery,sibling.discovery);
    assert.deepEqual(peer.findings,sibling.findings);
    assert.deepEqual(f.warnings,[]);
    f.apply(key,data,{status:409});
  }
});

test('after crossing 4000 characters, repeated edits reuse only the inactive bank',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  assert.ok(f.properties[policyKey].length<=4000);
  data.changes['u_box.number']='credential';
  const expected=structuredClone(f.policy);
  expected.revision++;
  Object.assign(expected.flowFields[key],data.changes);
  assert.ok(JSON.stringify(expected).length>4000);
  const pages=f.apply(key,data).slice(0,-1);
  assert.ok(pages.length>=2);
  assert.deepEqual(effectivePolicy(f),expected);
  f.publish();
  const current=f.get(key,editor),sibling=f.get(newFlow,editor);
  assert.equal(current.revision,2);
  assert.deepEqual(current.discovery.fields.map(field=>field.category),['credential','credential']);
  assert.deepEqual(sibling.discovery.fields.map(field=>field.category),['identifier','internal']);
  f.apply(newFlow,{revision:2,editToken:sibling.editToken,changes:{'u_box.u_wallet':'rpc_endpoint'}});
  expected.flowFields[newFlow]['u_box.u_wallet']='rpc_endpoint';
  expected.revision++;
  assert.deepEqual(effectivePolicy(f),expected);
  f.publish();
  assert.deepEqual(f.get(key,editor).discovery,current.discovery);
  const peer=f.get(newFlow,editor);
  assert.equal(peer.revision,3);
  assert.deepEqual(peer.discovery.fields.map(field=>field.category),['identifier','rpc_endpoint']);
  for(const {name,value} of pages) assert.equal(f.properties[name],value);
  f.apply(newFlow,{revision:3,editToken:peer.editToken,changes:{'u_box.u_wallet':'wallet_address'}});
  expected.flowFields[newFlow]['u_box.u_wallet']='wallet_address';
  expected.revision++;
  assert.equal(JSON.parse(f.properties[policyKey]).batch,banks[0]);
  assert.deepEqual(effectivePolicy(f),expected);
  f.publish();
  assert.deepEqual(f.get(key,editor).discovery,current.discovery);
  const again=f.get(newFlow,editor);
  assert.equal(again.revision,4);
  assert.deepEqual(again.discovery.fields.map(field=>field.category),['identifier','wallet_address']);
  assert.deepEqual(f.warnings,[]);
});

test('missing or invalid policy banks and missing required slots fail before the first write',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  const prior=f.get(key,editor);
  for(const invalid of [undefined,'','{','null','{}','[]',JSON.stringify([banks[0]]),
    JSON.stringify([banks[0],banks[0]]),JSON.stringify([...banks,id(80003)]),
    JSON.stringify([banks[0],'not_a_bank']),JSON.stringify([[banks[0]],banks[1]])]){
    f.properties[bankKey]=invalid;
    f.apply(key,data,{status:503});
  }
  f.properties[bankKey]=JSON.stringify(banks);
  for(const missing of [undefined,'']){
    f.properties[slot(banks[0],1)]=missing;
    f.apply(key,data,{status:503});
  }
  assert.deepEqual(f.get(key,editor),prior);
});

test('a registry or page change while staging cannot replace the active policy',()=>{
  for(const conflict of ['registry','next slot','previous slot']){
    const {f,key,data}=writableFixture({nearLimit:true});
    f.apply(key,data);
    f.publish();
    const prior=f.get(key,editor),policy=effectivePolicy(f);
    const next={revision:prior.revision,editToken:prior.editToken,changes:{'u_box.number':'credential'}};
    let changed=false;
    f.apply(key,next,{status:409,afterPage:(name,n)=>{
      if(n===(conflict==='previous slot'?2:1)){
        if(conflict==='registry') f.properties[bankKey]=JSON.stringify([banks[0],id(80003)]);
        else f.properties[slot(banks[1],conflict==='next slot'?1:0)]='[concurrent write]';
        changed=true;
      }
    }});
    assert.equal(changed,true);
    assert.deepEqual(effectivePolicy(f),policy);
    assert.deepEqual(f.get(key,editor),prior);
  }
});

test('the 18-page boundary accepts 64,000 characters and refuses 64,001 before staging',()=>{
  for(const size of [64000,64001]){
    const {f,key,data}=writableFixture({nearLimit:true});
    data.changes['u_box.number']='credential';
    const proposed=structuredClone(f.policy);
    proposed.revision++;
    Object.assign(proposed.flowFields[key],data.changes);
    const labels=proposed.flowFields[newFlow];
    let n=0;
    let left=size-JSON.stringify(proposed).length;
    while(left>94){
      const path='u_limit.extra'+(++n)+'x'.repeat(37);
      labels[path]='internal';
      left-=JSON.stringify({[path]:'internal'}).length-1;
    }
    const extra='u_limit.';
    const overhead=JSON.stringify({[extra]:'internal'}).length-1;
    labels[extra+'y'.repeat(left-overhead)]='internal';
    assert.equal(JSON.stringify(proposed).length,size);
    const seed=structuredClone(f.policy);
    seed.flowFields[newFlow]=labels;
    const raw=JSON.stringify(seed),batch=id(9999);
    let check=0;
    for(let i=0;i<raw.length;i++)check=(check*31+raw.charCodeAt(i))%2147483647;
    for(let i=0;i<Math.ceil(raw.length/3600);i++)
      f.properties[policyKey+'.v2.'+batch+'.'+i]='['+raw.slice(i*3600,(i+1)*3600)+']';
    f.properties[policyKey]=JSON.stringify({format:'floky-pages-2',revision:seed.revision,
      length:raw.length,batch,check});
    if(size===64001){
      f.apply(key,data,{status:422});
      assert.deepEqual(effectivePolicy(f),seed);
    }else{
      assert.equal(f.apply(key,data).length,19);
      assert.deepEqual(effectivePolicy(f),proposed);
      f.publish();
      assert.equal(f.get(key,editor).revision,proposed.revision);
    }
  }
});

test('GET and POST both fail closed after a published local policy page is missing or corrupted',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  const [page]=f.apply(key,data);
  f.publish();
  const active=f.get(key,editor);
  const next={revision:active.revision,editToken:active.editToken,changes:{'u_box.number':'credential'}};
  const tampered=page.value.replace('identifier','credential');
  assert.notEqual(page.value,tampered);
  assert.equal(page.value.length,tampered.length);
  for(const value of [undefined,tampered]){
    f.properties[page.name]=value;
    f.get(key,{...editor,status:503});
    f.apply(key,next,{status:503});
  }
  f.properties[page.name]=page.value;
  assert.deepEqual(f.get(key,editor),active);
});

test('a dropped policy page leaves the previous active policy available',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  data.changes['u_box.number']='credential';
  const prior=f.get(key,editor);
  f.apply(key,data,{failPage:true,status:503});
  assert.deepEqual(f.get(key,editor),prior);
});

test('cache eviction during staging invalidates the editor before the policy pointer moves',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  f.apply(key,data,{afterPage:()=>f.cache.clear(),status:409});
  f.get(key,{...editor,status:409});
  assert.deepEqual(JSON.parse(f.properties[policyKey]),f.policy);
});

test('cache eviction on commit requests one refresh and never submits the mutation twice',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  const updates=f.apply(key,data,{flushOnCommit:true});
  assert.equal(updates.filter(u=>u.name===policyKey).length,1);
  f.get(key,{...editor,status:409});
  f.publish();
  const updated=f.get(key,editor);
  assert.equal(updated.revision,data.revision+1);
  assert.equal(updated.discovery.fields.find(field=>field.path==='u_box.u_wallet').category,'credential');
  f.apply(key,data,{status:409});
});

test('losing administrative access after staging leaves the active policy pointer intact',()=>{
  const {f,key,data}=writableFixture({nearLimit:true});
  const prior=f.get(key,editor);
  let revoked=false;
  f.apply(key,data,{afterPage:()=>{revoked=true;},hasRole:role=>role!=='admin'||!revoked,status:403});
  assert.equal(revoked,true);
  assert.deepEqual(f.get(key,editor),prior);
});

test('an administrator can narrow and expand the active application set within the installed scope',()=>{
  const f=fixture({applications:[selected,other]});
  const choose=apps=>{
    const name=appKey,previous=f.properties[name];
    f.properties[name]=JSON.stringify(apps);
    f.change('sys_properties',{name,value:f.properties[name]},{name,value:previous});
  };
  f.properties[appKey]=JSON.stringify([selected]);
  f.start();
  assert.equal(f.get(f.root.sys_id).steps.length,18);
  f.get(foreign,{status:403});
  choose([other]);
  f.get(f.root.sys_id,{status:403});
  assert.equal(f.jobs.length,2);
  f.publish();
  assert.equal(f.get(foreign).steps.length,2);
  choose([selected,other]);
  assert.equal(f.jobs.length,3);
  f.publish();
  assert.equal(f.get(foreign).steps.length,2);
  assert.equal(f.get(f.root.sys_id).steps.length,18);
});

test('a required selection fails closed on missing, malformed and out-of-scope settings',()=>{
  const f=fixture({requireSelection:true}),key=f.root.sys_id;
  f.properties[appKey]=JSON.stringify([selected]);
  f.start();
  f.get(key);
  for(const value of [undefined,JSON.stringify([other]),'[]','[broken','*',JSON.stringify([selected,other])]){
    f.properties[appKey]=value;
    const reads=f.publish();
    assert.ok(!reads.some(([,filters])=>JSON.stringify(filters).includes(other)));
    f.get(key,{status:403});
    f.get(foreign,{status:403});
  }
});

test('new inactive Flow and standalone Subflow enter through generated rules without a rebuild',()=>{
  const f=fixture();
  f.start();
  const flow=f.addFlow(newFlow),sub=f.addSubflow(newSubflow);
  f.addStep(flow,f.steps[2],{subflow:newSubflow});
  f.change(header,flow);
  f.change(header,sub);
  assert.deepEqual(f.jobs,[eventJob,eventJob]);
  f.get(newFlow,{status:409});
  f.publish();
  assert.deepEqual(f.warnings,[]);
  const result=f.get(newFlow);
  assert.deepEqual(result.steps.map(s=>s.kind),['trigger','email','subflow','lookup']);
  assert.ok(result.findings.some(r=>r.channel==='lookup' && r.source===0 && r.sink===3));
  assert.equal(f.get(newSubflow).steps.length,2);
  // A core component can be global even when the owner belongs to the selected app.
  const added=f.addStep(sub,f.steps[4],{sys_scope:'global'});
  f.change(components,added);
  f.get(newFlow,{status:409});
  f.get(newSubflow,{status:409});
  f.publish();
  assert.equal(f.get(newFlow).steps.length,5);
  assert.equal(f.get(newSubflow).steps.length,3);
});

test('a late Subflow header resolves a previously missing call without a second parent save',()=>{
  const f=fixture(),key=f.root.sys_id;
  f.steps[2].subflow=newSubflow;
  f.start();
  const pending=f.get(key);
  assert.equal(pending.steps.length,3);
  assert.ok(pending.findings.some(r=>r.sink===2 && r.status==='unknown'));
  f.change(header,f.addSubflow(newSubflow));
  assert.equal(f.jobs.length,2);
  f.publish();
  const resolved=f.get(key);
  assert.equal(resolved.steps.length,4);
  assert.ok(resolved.findings.some(r=>r.channel==='lookup' && r.source===0 && r.sink===3));
  assert.equal(f.get(newSubflow).steps.length,2);
});

test('a snapshot edit refreshes its callers without switching to the parent draft',()=>{
  const f=fixture(),key=f.root.sys_id;
  f.start();
  assert.ok(f.get(key).findings.some(r=>r.channel==='lookup' && r.sink===3));
  const step=f.steps[3],previous={...step};
  step.values=gzipSync(JSON.stringify([{name:'table',value:'u_synthetic_request'},
    {name:'conditions',value:'active=true^EQ'}])).toString('base64');
  step.sys_mod_count='2';
  f.change(components,step,previous);
  f.get(key,{status:409});
  f.publish();
  const result=f.get(key);
  assert.equal(result.steps.length,18);
  assert.ok(!result.findings.some(r=>r.channel==='lookup' && r.sink===3));
});

test('moving a Flow out of the application revokes its cached result even before dispatch',()=>{
  const f=fixture(),key=f.root.sys_id,previous={...f.root};
  f.start();
  f.get(key);
  f.root.sys_scope=other;
  f.get(key,{status:403});
  f.change(header,f.root,previous);
  f.publish();
  f.get(key,{status:403});
  const prior={...f.root};
  f.root.sys_scope=selected;
  f.change(header,f.root,prior);
  f.publish();
  assert.equal(f.get(key).steps.length,18);
});

test('an unrelated application save cannot enqueue the publisher or invalidate the selected app',()=>{
  const f=fixture();
  f.start();
  const before=new Map(f.cache);
  f.change(header,f.outside);
  f.change(components,{sys_scope:selected,flow:foreign});
  assert.equal(f.jobs.length,1);
  assert.deepEqual(f.cache,before);
  assert.equal(f.get(f.root.sys_id).steps.length,18);
});

test('an owner event reuses unchanged siblings, and a shared policy edit invalidates every result',()=>{
  const f=fixture(),key=f.root.sys_id;
  const untouched=f.addFlow(newFlow);
  f.start();
  f.change(components,f.steps[1]);
  f.get(key,{status:409});
  assert.equal(f.get(untouched.sys_id).revision,1);
  const reads=f.publish();
  const inspected=reads.filter(([table])=>table===components).map(([,filters])=>filters[0][1]);
  assert.ok(inspected.includes(key));
  assert.ok(!inspected.includes(untouched.sys_id));
  f.properties[policyKey]=JSON.stringify({...f.policy,revision:2});
  f.change('sys_properties',{name:policyKey});
  for(const row of [f.root,f.parent,untouched])f.get(row.sys_id,{status:409});
  f.publish();
  for(const row of [f.root,f.parent,untouched])assert.equal(f.get(row.sys_id).revision,2);
});

test('snapshot publication requires an in-scope parent and does not trust the caller alone',()=>{
  const f=fixture();
  f.parent.sys_scope=other;
  const reads=f.start();
  assert.ok(!reads.some(([table,filters])=>table===components &&
    JSON.stringify(filters).includes(f.snapshot.sys_id)));
  const result=f.get(f.root.sys_id);
  assert.equal(result.steps.length,3);
  assert.ok(result.findings.some(r=>r.sink===2 && r.status==='unknown'));
});

test('out-of-scope Subflow bodies are never read or attributed to another application',()=>{
  const f=fixture();
  f.addSubflow(newSubflow,other);
  f.steps[2].subflow=newSubflow;
  const reads=f.start();
  for(const [table,filters] of reads){
    if(table===header||table===versions)continue;
    assert.ok(!JSON.stringify(filters).includes(newSubflow));
    assert.ok(!JSON.stringify(filters).includes(foreign));
  }
  const result=f.get(f.root.sys_id);
  assert.equal(result.steps.length,3);
  assert.ok(result.findings.some(r=>r.sink===2 && r.status==='unknown'));
  f.get(newSubflow,{status:403});
});

test('GET rechecks root and nested header ACLs, including the application field',()=>{
  const f=fixture(),key=f.root.sys_id;
  f.start();
  for(const blocked of [key,key+'.sys_scope',f.parent.sys_id,f.parent.sys_id+'.sys_scope']){
    f.denied.add(blocked);
    f.get(key,{status:403});
    f.denied.clear();
    assert.equal(f.get(key).steps.length,18);
  }
});

test('GET cannot reuse a cached result whose dependency list was lost or altered',()=>{
  const f=fixture(),key=f.root.sys_id;
  f.start();
  const [cacheKey,raw]=[...f.cache].find(([,text])=>text.includes('"flow":"'+key+'"'));
  const record=JSON.parse(raw);
  assert.deepEqual(record.links,[[f.snapshot.sys_id,f.parent.sys_id]]);
  assert.deepEqual(record.coverage,{missingAction:0,missingLogic:0,declared:0});
  for(const roles of [[user],[user,reviewer]]) assert.ok(!('coverage' in f.get(key,{roles})));
  for(const links of [undefined,[],[[f.snapshot.sys_id]],[[f.snapshot.sys_id,'private_id']]]){
    f.cache.set(cacheKey,JSON.stringify({...record,links}));
    f.get(key,{status:409});
  }
  f.cache.set(cacheKey,raw);
  assert.equal(f.get(key).steps.length,18);
});

test('a wrong or elevated publishing account cannot enumerate any Flow',()=>{
  for(const options of [{interactive:true},{roles:['flow_admin']},{roles:['admin']},{account:viewer}]){
    const f=fixture();
    assert.deepEqual(f.publish(options),[]);
    assert.equal(f.cache.size,0);
  }
});

test('exceeding the header budget stops discovery before publishing a truncated inventory',()=>{
  const f=fixture();
  for(let i=0;i<511;i++)f.addFlow(id(10000+i));
  const reads=f.start();
  assert.deepEqual(f.warnings,['Floky discovery unavailable']);
  assert.ok(reads.every(([table])=>table===header));
  f.get(f.root.sys_id,{status:409});
});
