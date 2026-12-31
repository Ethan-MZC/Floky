'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const build=require('../enterprise/servicenow/build-separated.cjs');
const server=require('../enterprise/servicenow/server-source.cjs');
const {designs,basePolicy,defaults,policyFor,project,counts}=require('../docs/examples/blockchain/security.cjs');
require('../extension/security-model.js');
const wire=globalThis.flokySecurityModel;

const id=n=>n.toString(16).padStart(32,'0');
const scope='x_demo',policyKey=scope+'.security.policy',app=id(8001);
const banks=[id(80001),id(80002)];
const config={scope,applications:[app],catalog:'demo_results',generation:1,
  publisher:id(8002),eventJob:id(8003),eventScope:id(8004),fieldDiscovery:true,fieldWrites:true};
const scripts=build(config);
const run=(script,env)=>vm.runInNewContext(script,env,
  {timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});

// The designs are already normalized. Emulate only the saved Flow headers,
// the event queue and the publication envelope. No action or Flow is run.
function instance(){
  const initial=structuredClone(policyFor(designs,basePolicy,defaults,1));
  // Other policies share this property. Force a transition from legacy JSON
  // to more than one page without changing any of the three classifications.
  let sequence=9000;
  while(JSON.stringify(initial).length<3750) initial.fields['u_archive.tag_'+sequence++]='internal';
  const properties={[policyKey]:JSON.stringify(initial),[policyKey+'.v2.banks']:JSON.stringify(banks)};
  for(const bank of banks) for(let i=0;i<18;i++) properties[policyKey+'.v2.'+bank+'.'+i]='[]';
  assert.ok(properties[policyKey].length<=4000);
  const roles=[scope+'.security_user',scope+'.security_reviewer','admin'];
  const gs={isLoggedIn:()=>true,getUserID:()=>id(8005),generateGUID:()=>id(++sequence),
    getUser:()=>({getRoles:()=>roles,getUserRoles:()=>roles,hasRole:r=>roles.includes(r)}),
    getProperty:(name,fallback)=>properties[name]??fallback,
    setProperty:(name,value)=>{assert.ok(Object.hasOwn(properties,name));properties[name]=value;}};
  const roots=designs.map(d=>d.saved.flow);
  class Header {
    constructor(table){assert.equal(table,'sys_hub_flow');}
    isValid(){return true;}
    isValidField(){return true;}
    addQuery(name,flow){assert.equal(name,'sys_id');this.flow=flow;}
    setLimit(n){assert.equal(n,2);}
    query(){this.available=roots.includes(this.flow);}
    next(){const ok=this.available; this.available=false; return ok;}
    canRead(){return true;}
    getElement(){return {canRead:()=>true};}
    getValue(field){return {sys_id:this.flow,sys_scope:app,type:'flow',active:'0',sys_mod_count:'1'}[field];}
  }
  const entries=new Map(),cache={get:(catalog,key)=>catalog===config.catalog?entries.get(key):null};
  const queued=[];
  const env={global:{JSON},gs,GlideRecordSecure:Header,sn_scoped_cache:{ScopedCacheManager:cache},
    GlideDateTime:class {getNumericValue(){return '1812345678000';}},
    FlokySecurityChange:(name,previous)=>{
      queued.push([name,previous]);
      entries.set(api.cacheKey('all'),gs.generateGUID());
    }};
  const api=run(['publication.js','version.js','applications.js'].map(f=>server(f)).join('\n')+
    '\n({policyText,appVector,cacheKey,resultKey,nowMillis})',
    {...env,scope,manifest:{...config,events:true},cache,sysId:/^[a-f0-9]{32}$/});
  for(const key of ['all',...roots]) entries.set(api.cacheKey(key),gs.generateGUID());
  function publish(){
    const policy=JSON.parse(api.policyText());
    for(const {saved} of designs){
      const flow=saved.flow;
      entries.set(api.resultKey(flow),JSON.stringify({at:api.nowMillis(),links:[],
        stamps:api.appVector(flow,[],true),editToken:gs.generateGUID(),
        result:project(saved,policy,'reviewer'),discovery:server.discoverFieldDetails(saved,policy)}));
    }
    return policy;
  }
  function request(flow,data,expected=200){
    const headers={'X-UserToken':'SIMULATED_CSRF','Content-Type':'application/json','X-Floky-Fields':'1'};
    const sent={};
    let status,body;
    run(data?scripts.apply:scripts.results,{...env,
      request:{pathParams:{flow},body:{data},getHeader:name=>headers[name]??null},
      response:{setStatus:n=>{status=n;},setContentType:()=>{},setHeader:(k,v)=>{sent[k]=v;},
        getStreamWriter:()=>({writeString:text=>{body=text;}})}});
    assert.equal(status,expected);
    assert.equal(sent['Cache-Control'],'no-store');
    assert.doesNotMatch(body,/SIMULATED|\.invalid|https:|@|\{\{/);
    if(status!==200){assert.equal(body,'{}');return;}
    if(data){
      assert.equal(sent['X-Floky-Applied'],'1');
      assert.ok(wire.applied(JSON.parse(body),data.revision));
      return;
    }
    const result=wire.parse(JSON.parse(body),flow);
    assert.ok(result && result.editToken);
    return result;
  }
  return {publish,request,properties,queued,roots};
}

const scenarios=[
  ['treasury','wallet_address','email','partner','policy'],
  ['fork','rpc_endpoint','http','external','policy'],
  ['release','credential','write','internal','credential']
];
for(const [key,category,channel,destination,reason] of scenarios){
  test('Apply on '+key+' reclassifies the '+channel+' path and preserves both peer Flows',()=>{
    const {publish,request,properties,queued,roots}=instance();
    const expected=publish(),flow=designs.find(d=>d.flow.key===key).saved.flow;
    const path='u_chain_request.u_notes',before=new Map(roots.map(id=>[id,request(id)]));
    const current=before.get(flow);
    assert.equal(current.discovery.fields.length,9);
    assert.equal(current.discovery.fields.find(f=>f.path===path).category,'free_text');
    assert.equal(counts(current).deny,6);
    assert.ok(current.findings.some(r=>r.sink===9 && r.channel===channel && r.status==='review'));
    const data=wire.fieldPatch(current,flow,{[path]:category});
    assert.ok(data);
    request(flow,data);
    assert.deepEqual(queued,[[policyKey,'']]);
    const head=JSON.parse(properties[policyKey]);
    assert.equal(head.format,'floky-pages-2');
    assert.equal(head.batch,banks[0]);
    assert.equal(Math.ceil(head.length/3600),2);
    const prefix=policyKey+'.v2.'+head.batch+'.';
    const changed=Object.keys(properties).filter(name=>name.startsWith(prefix) && properties[name]!=='[]');
    assert.deepEqual(changed,[prefix+'0',prefix+'1']);
    for(const root of roots) request(root,null,409);
    expected.flowFields[flow][path]=category;
    expected.revision++;
    assert.deepEqual(publish(),expected);
    const after=request(flow);
    assert.equal(after.revision,2);
    assert.equal(after.discovery.fields.find(f=>f.path===path).category,category);
    const {total,deny,percent,suspicious,lookup,unknown}=counts(after);
    assert.deepEqual([total,deny,percent,suspicious,lookup,unknown],[11,7,63.6,0,1,0]);
    assert.ok(after.findings.some(r=>r.sink===9 && r.status==='deny' && r.category===category &&
      r.channel===channel && r.destination===destination && r.reason===reason));
    assert.deepEqual(after.findings.filter(r=>r.sink!==9),current.findings.filter(r=>r.sink!==9));
    for(const root of roots.filter(id=>id!==flow)){
      const peer=request(root);
      assert.equal(peer.revision,after.revision);
      assert.deepEqual(peer.discovery,before.get(root).discovery);
      assert.deepEqual(peer.findings,before.get(root).findings);
    }
  });
}
