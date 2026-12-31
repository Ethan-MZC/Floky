'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {gzipSync}=require('node:zlib');
const build=require('../enterprise/servicenow/build.cjs');
require('../extension/review-schema.js');
require('../extension/security-model.js');

// The old OVH HOODI projection contained ordinals, parents, kinds and decisions.
// No tenant IDs, source values or saved API response are needed to run this test.
const parents=[null,null,null,2,2,2,5,5,2,2,9,9,11,2,2,14,2,16];
const kinds=['trigger','email','subflow','lookup','lookup','unknown','unknown','unknown','lookup',
  'unknown','action','unknown','unknown','action','unknown','unknown','unknown','unknown'];
const logicSteps=[5,6,7,9,11,12,14,15,16,17];
const rules=['contact','identifier'].map((category,i)=>({
  category,channel:'email',destination:'partner',masked:false,decision:i?'allow':'deny'
}));
const mail={source:0,via:[],sink:1,category:'contact',channel:'email',destination:'partner',
  status:'deny',reason:'policy',masked:false};
const subject={...mail,source:null,category:'unknown',status:'unknown',reason:'unclassified'};
const lookup=sink=>({source:0,via:[2],sink,category:'identifier',channel:'lookup',destination:'internal',
  status:'review',reason:'input',masked:false});
const gap=(sink,reason='unsupported')=>({source:null,via:[],sink,category:'unknown',channel:'unknown',
  destination:'unknown',status:'unknown',reason,masked:false});
const baseline={
  steps:kinds.map((kind,id)=>({id,parent:parents[id],kind})),
  findings:[mail,subject,lookup(3),gap(4),lookup(4),lookup(8),gap(10),gap(13),
    ...logicSteps.flatMap(n=>[gap(n,'opaque'),gap(n)])].sort((a,b)=>a.sink-b.sink),
  rules
};

// All ten logic kinds, assignments, action bindings and values below are synthetic
// hypotheses. The original projection did not disclose what these steps do.
const {logic,effects,actions}=globalThis.flokyReviewSchema;
const sdk=(kind,output)=>Object.keys(effects).find(key=>effects[key]===kind &&
  (!output || Object.hasOwn(actions[key],output)));
const single=sdk('lookup','Record'),many=sdk('lookup','Records'),send=sdk('mail'),update=sdk('update');
const action='sys_hub_action_instance_v2',branch='sys_hub_flow_logic_instance_v2';
const call='sys_hub_sub_flow_instance_v2',components='sys_hub_flow_component';
const id=n=>n.toString(16).padStart(32,'0');
const root=id(101),snapshot=id(102),parent=id(103);
const mailParent=id(401),singleParent=id(403),manyParent=id(404);
const pack=object=>gzipSync(JSON.stringify(object)).toString('base64');
const entries=object=>Object.entries(object).map(([name,value])=>({name,value}));
const param='{{subflow.fork_request_sys_id}}';
const condition=param+'ISNOTEMPTY^EQ';
const requestTable='u_synthetic_request';

function fixture(){
  const policy={revision:1,fields:{'incident.caller_id.email':'contact','incident.sys_id':'identifier'},
    hosts:{'partner.example':'partner'},rules:structuredClone(rules),actions:{
      [mailParent]:{kind:'email',targets:['ah_to','ah_cc','ah_bcc'],values:['ah_body','ah_subject']},
      [singleParent]:{kind:'lookup',table:'table',conditions:['conditions'],output:'Record'},
      [manyParent]:{kind:'lookup',table:'table',conditions:['conditions']}
    }};
  const tables={
    sys_hub_flow:[{sys_id:root,sys_mod_count:'1'},
      {sys_id:parent,type:'subflow',active:'1',sys_mod_count:'1'}],
    sys_hub_flow_snapshot:[{sys_id:snapshot,parent_flow:parent,type:'subflow',sys_mod_count:'1'}],
    sys_hub_trigger_instance_v2:[{flow:root,trigger_inputs:pack(entries({table:'incident'}))}],
    [components]:[],[action]:[],[branch]:[],[call]:[]
  };
  const steps=[];
  function add(n,type,fields){
    const row={sys_id:id(200+n),flow:n>2?snapshot:root,sys_mod_count:'1',sys_class_name:type,
      ui_id:n===3?'lookup':n===4?'many':'synthetic_'+n,order:String(n>2?n-2:n),
      parent_ui_id:parents[n]>2?steps[parents[n]].ui_id:'',...fields};
    steps[n]=row;
    tables[components].push(row);
    tables[type].push(row);
  }
  function act(n,definition,fields,version=id(300+n)){
    add(n,action,{action_type_parent:definition,action_type:version,values:pack({inputs:entries(fields)})});
  }
  function control(n,kind,inputs={},extra={}){
    add(n,branch,{logic_definition:logic[kind],values:pack({inputs:entries(inputs),...extra})});
  }
  act(1,mailParent,{ah_to:'qa@partner.example',ah_body:'{{trigger.current.caller_id.email}}',
    ah_subject:'synthetic subject'},send);
  add(2,call,{subflow:snapshot,subflow_inputs:pack({inputs:entries({
    fork_request_sys_id:'{{trigger.current.sys_id}}'
  })})});
  act(3,singleParent,{table:requestTable,conditions:'sys_id='+param+'^EQ'},single);
  act(4,manyParent,{table:requestTable,conditions:'other={{unregistered.field}}^request='+param+'^EQ'},many);
  control(5,'IF',{condition});
  control(6,'SET_FLOW_VARIABLES',{},{variables:entries({is_ready:'true'})});
  control(7,'ASSIGN_SUBFLOW_OUTPUTS',{},{outputsToAssign:entries({accepted:'false'})});
  act(8,singleParent,{table:requestTable,conditions:'request='+param+'^EQ'},single);
  control(9,'FOR_EACH',{items:'{{many.Records}}'});
  act(10,id(410),{unregistered:'synthetic custom input'});
  control(11,'IF',{condition});
  control(12,'ENDFLOW');
  // Only the synthetic snapshot equals the SDK action ID. The parent has no policy mapping.
  act(13,id(413),{table_name:requestTable,record:id(513),values:'request='+param},update);
  control(14,'IF',{condition});
  control(15,'SET_FLOW_VARIABLES',{},{variables:entries({has_result:'true'})});
  control(16,'ELSE');
  control(17,'ASSIGN_SUBFLOW_OUTPUTS',{},{outputsToAssign:entries({has_result:'false'})});
  return {tables,steps,policy};
}

// Append a hypothetical return path, first preserving the conditional End Flow.
function earlyExitFixture(){
  const f=fixture();
  function append(n,example,order,values){
    const row={...f.steps[example],sys_id:id(200+n),ui_id:'synthetic_'+n,parent_ui_id:'',
      order:String(order),values:pack(values)};
    f.steps[n]=row;
    f.tables[components].push(row);
    f.tables[row.sys_class_name].push(row);
  }
  append(18,6,16,{inputs:[],variables:entries({request_id:param})});
  append(19,7,17,{inputs:[],outputsToAssign:entries({export_id:'{{flow_variable.request_id}}'})});
  append(20,1,3,{inputs:entries({ah_to:'qa@partner.example',ah_body:'{{synthetic_2.export_id}}'})});
  return f;
}

// Only the positive control removes the conditional exit. The two extended
// cases share their input/output connections and the same policy.
function extendedFixture(){
  const f=earlyExitFixture();
  f.steps[12].logic_definition=logic.DO_IN_PARALLEL;
  return f;
}

// No instance, network, business tables, Flow execution or updates are exposed to the VM.
function instance(f,role,scope){
  const roles=[scope+'.security_user'];
  if(role==='reviewer') roles.push(scope+'.security_reviewer');
  const gs={isLoggedIn:()=>true,getUserID:()=>id(104),
    getUser:()=>({getRoles:()=>roles,getUserRoles:()=>roles,hasRole:r=>roles.includes(r)}),
    getProperty:key=>key===scope+'.security.policy'?JSON.stringify(f.policy):''};
  const reads=[];
  class Secure {
    constructor(table){this.table=table;this.filters=[];reads.push(table);}
    isValid(){return Object.hasOwn(f.tables,this.table);}
    isValidField(key){return !(this.table===branch && key==='condition');}
    addQuery(...args){this.filters.push(args);}
    setLimit(n){this.limit=n;}
    query(){
      this.rows=f.tables[this.table].filter(row=>this.filters.every(([field,value,list])=>
        value==='IN'?list.split(',').includes(row[field]):row[field]===value)).slice(0,this.limit);
    }
    next(){this.row=this.rows.shift();return !!this.row;}
    canRead(){return true;}
    getElement(){return {canRead:()=>true};}
    getValue(key){return this.row[key]??null;}
  }
  return {env:{global:{JSON},gs,GlideRecordSecure:Secure},reads};
}

// Accept a second assembled resource for offline comparisons.
function execute(f,role='user',source=build(),scope='x_floky',platform={},bindings=false){
  const {env,reads}=instance(f,role,scope);
  let status,body;
  const request={pathParams:{flow:root}},headers={};
  if(bindings) request.getHeader=key=>key==='X-Floky-Bindings'?'1':null;
  const response={setStatus:code=>{status=code;},setContentType:type=>{headers.type=type;},
    setHeader:(key,value)=>{headers[key]=value;},getStreamWriter:()=>({writeString:value=>{body=value;}})};
  const program=typeof source==='string'?new vm.Script(source):source;
  program.runInNewContext({...env,...platform,request,response},
    {timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
  assert.equal(headers['Cache-Control'],'no-store');
  assert.ok(reads.every(t=>Object.hasOwn(f.tables,t)));
  assert.doesNotMatch(body,/synthetic|fork_request|caller_id|incident|@partner|\{\{|unregistered|request_id|export_id|flow_variable/);
  const result=globalThis.flokySecurityModel.parse(JSON.parse(body),root);
  assert.equal(!!result,status===200);
  return {status,result,reads};
}
// Captured once with the previous direct analyzer for both roles. These are
// synthetic expectations after SDK mapping, distinct from the 24-gap baseline.
const resolvedKinds=['trigger','email','subflow','lookup','lookup','if','set_variables',
  'assign_outputs','lookup','loop','action','if','end','write','if','set_variables','else','assign_outputs'];
const syntheticWrite={...lookup(13),channel:'write',status:'deny',reason:'unapproved'};
const standard={
  steps:baseline.steps.map(s=>({...s,kind:resolvedKinds[s.id]})),
  findings:[mail,subject,lookup(3),gap(4),lookup(4),lookup(8),gap(10),syntheticWrite]
};
const extended={
  steps:[...standard.steps.map(s=>s.id===12?{...s,kind:'parallel'}:s),
    {id:18,parent:2,kind:'set_variables'},{id:19,parent:2,kind:'assign_outputs'},
    {id:20,parent:null,kind:'email'}],
  findings:[...standard.findings,gap(18),gap(19),{...subject,sink:20,reason:'unsupported'}]
};
const earlyExit={steps:[...standard.steps,...extended.steps.slice(18)],findings:extended.findings};
const previous={standard,extended,earlyExit};
module.exports={fixture,earlyExitFixture,extendedFixture,execute,baseline,previous};

if(require.main===module){
  const literal={...subject,reason:'literal'};
  const expected=[mail,literal,lookup(3),gap(4,'reference'),lookup(4),lookup(8),gap(10,'unmapped'),syntheticWrite];
  const returned={...mail,via:[2,18,19],sink:20,category:'identifier',status:'allow'};

  test('OVH contact finding points to Caller Email in Body, independent of the fixed subject',()=>{
    for(const role of ['user','reviewer']){
      const f=fixture(), prior=execute(f,role);
      const detailed=execute(f,role,build(),'x_floky',{},true);
      assert.equal(detailed.status,200);
      assert.deepEqual(detailed.reads,prior.reads);
      assert.deepEqual(detailed.result.findings.filter(x=>x.bindings),[{...mail,bindings:[[1,1]]}]);
      delete detailed.result.findings[0].bindings;
      assert.deepEqual(detailed.result,prior.result);
    }
  });

  test('OVH baseline preserves 18 positions and 24 unresolved findings on 14 distinct steps',()=>{
    const unknown=baseline.findings.filter(f=>f.status==='unknown');
    assert.equal(baseline.steps.length,18);
    assert.equal(baseline.findings.length,28);
    assert.equal(unknown.length,24);
    assert.equal(new Set(unknown.map(f=>f.sink)).size,14);
    assert.deepEqual(unknown.filter(f=>f.reason==='opaque').map(f=>f.sink),logicSteps);
    assert.deepEqual(baseline.findings.filter(f=>f.status!=='unknown'),[mail,lookup(3),lookup(4),lookup(8)]);
  });

  test('synthetic OVH inputs resolve ten logic steps and an update without losing the original paths',()=>{
    const source=new vm.Script(build());
    const f=fixture();
    for(const role of ['user','reviewer']){
      const {status,result}=execute(f,role,source);
      assert.equal(status,200);
      assert.equal(result.role,role);
      assert.deepEqual(result.rules,role==='user'?[]:baseline.rules);
      assert.deepEqual(result.steps,previous.standard.steps);
      assert.deepEqual(result.findings,expected);
      assert.deepEqual(result.findings.filter(f=>f.status==='unknown'),[literal,gap(4,'reference'),gap(10,'unmapped')]);
    }
  });

  test('a hypothetical child assignment and output feed only the added partner email in both roles',()=>{
    const f=extendedFixture();
    assert.equal(fixture().steps[12].logic_definition,logic.ENDFLOW);
    assert.equal(f.steps[12].logic_definition,logic.DO_IN_PARALLEL);
    for(const role of ['user','reviewer']){
      const {status,result}=execute(f,role);
      assert.equal(status,200);
      assert.equal(result.role,role);
      assert.deepEqual(result.rules,role==='user'?[]:rules);
      assert.deepEqual(result.steps,previous.extended.steps);
      assert.deepEqual(result.findings,[...expected,returned]);
    }
  });

  test('the comparison CLI reports only role counts, de-identified evidence and design changes',()=>{
    const {spawnSync}=require('node:child_process');
    const run=spawnSync(process.execPath,[require.resolve('../scripts/security-ovh-compare.cjs')],{encoding:'utf8'});
    assert.equal(run.status,0);
    assert.equal(run.stderr,'');
    assert.doesNotMatch(run.stdout,/[0-9a-f]{32}|@|\{\{|partner\.example|synthetic_|request_id|export_id|incident|caller_id|sys_hub|flow_variable|"(?:flow|revision|decision|role)"/i);
    const report=JSON.parse(run.stdout);
    assert.equal(report.synthetic,true);
    assert.equal(report.designOnly,true);
    const early=report.hypotheticalEarlyExit;
    assert.deepEqual(early.before,report.hypotheticalReturn.before);
    assert.equal(early.after.unknown,5);
    assert.deepEqual(early.after.unresolved,[...report.standard.after.unresolved,
      {sink:19,reason:'conditional'},{sink:20,reason:'reference'}]);
    assert.deepEqual(early.paths,report.standard.paths);
    for(const [result,extra] of [[report.standard,false],[report.hypotheticalReturn,true]]){
      assert.equal(result.steps,extra?21:18);
      assert.deepEqual(result.rules,{user:0,reviewer:2});
      assert.deepEqual([result.before.findings,result.before.unknown,result.before.unknownSteps],
        extra?[11,6,6]:[8,3,3]);
      assert.deepEqual(result.before.unresolved.map(f=>f.sink),extra?[1,4,10,18,19,20]:[1,4,10]);
      assert.deepEqual(result.before.unresolved.map(f=>f.reason),
        ['unclassified',...Array(extra?5:2).fill('unsupported')]);
      assert.deepEqual(result.after,{findings:extra?9:8,deny:2,review:3,allow:extra?1:0,
        unknown:3,unknownSteps:3,unresolved:[{sink:1,reason:'literal'},{sink:4,reason:'reference'},
          {sink:10,reason:'unmapped'}]});
      assert.deepEqual(result.paths,{common:[mail,lookup(3),lookup(4),lookup(8),syntheticWrite],
        removed:[],added:extra?[returned]:[]});
    }
  });

  test('the same synthetic paths are available from exact SDK snapshots without customer action maps',()=>{
    const f=fixture();
    f.policy.actions={};
    const {status,result}=execute(f);
    assert.equal(status,200);
    assert.deepEqual(result.findings,expected);
  });

  test('missing payloads stay unknown even when all ten control IDs are mapped',()=>{
    const f=fixture();
    for(const i of logicSteps) f.steps[i].values='';
    f.steps[13].action_type=id(999);
    const {result}=execute(f);
    const gaps=result.findings.filter(x=>x.status==='unknown');
    assert.equal(gaps.length,14);
    assert.deepEqual(gaps.map(x=>x.sink),[1,4,5,6,7,9,10,11,12,13,14,15,16,17]);
    assert.deepEqual(result.findings.filter(x=>x.status!=='unknown'),[mail,lookup(3),lookup(4),lookup(8)]);
    for(const i of logicSteps) f.steps[i].logic_definition=id(1000+i);
    const unresolved=baseline.findings.map(row=>{
      if(row.status!=='unknown') return row;
      if(row.sink===1) return literal;
      if(row.sink===4) return gap(4,'reference');
      if([10,13].includes(row.sink)) return gap(row.sink,'unmapped');
      return row;
    });
    assert.deepEqual(execute(f).result.findings,unresolved);
  });

  test('mirror inputs, loop visibility and assignment slots must match the control definition',()=>{
    const f=fixture();
    const variables=entries({has_result:'true'});
    f.steps[6].values=pack({inputs:variables,variables,outputsToAssign:[],decisionTableInputs:[],
      dynamicInputs:[],workflowInputs:[]});
    assert.deepEqual(execute(f).result.findings,expected);
    f.steps[6].values=pack({inputs:entries({has_result:'false'}),variables});
    f.steps[7].values=pack({inputs:[],outputsToAssign:entries({accepted:param})});
    f.steps[9].values=pack({inputs:entries({items:'{{lookup.Records}}'})});
    f.steps[12].values=pack({inputs:entries({condition})});
    f.steps[15].values=pack({inputs:[],outputsToAssign:variables});
    f.steps[16].values=pack({inputs:[],variables});
    f.steps[17].values=pack({inputs:[],outputsToAssign:[...variables,...variables]});
    const gaps=execute(f).result.findings.filter(x=>x.status==='unknown');
    assert.deepEqual(gaps.map(x=>x.sink),[1,4,6,7,9,10,12,15,16,17]);
    const sibling=fixture();
    sibling.steps[4].parent_ui_id=sibling.steps[3].ui_id;
    assert.ok(execute(sibling).result.findings.some(x=>x.sink===9 && x.status==='unknown'));
  });

  test('a mismatched customer pin cannot fall back to SDK mapping or a second policy key',()=>{
    const f=fixture();
    f.policy.actions[mailParent].snapshot=id(999);
    f.policy.actions[send]={...f.policy.actions[mailParent],snapshot:send};
    f.policy.actions[f.steps[13].action_type_parent]={kind:'script'};
    f.policy.actions[logic.IF]={kind:'end'};
    const {result}=execute(f);
    assert.deepEqual(result.findings.filter(x=>x.sink===1),[gap(1)]);
    assert.deepEqual(result.findings.filter(x=>x.sink===13),[gap(13,'opaque')]);
    assert.deepEqual(result.findings.filter(x=>x.sink===5),[gap(5)]);
    delete f.policy.actions[mailParent];
    assert.deepEqual(execute(f).result.findings.filter(x=>x.sink===1),[mail,literal]);
  });

  test('a mapped update needs a record from the target table and an unambiguous assignment',()=>{
    const f=fixture(),step=f.steps[13];
    const fields={table_name:requestTable,record:'{{lookup.Record}}',values:'request='+param+'^EQ'};
    f.policy.rules.push({category:'identifier',channel:'write',destination:'internal',masked:false,decision:'allow'});
    function write(overrides){
      step.values=pack({inputs:entries({...fields,...overrides})});
      return execute(f,'reviewer').result.findings.filter(x=>x.sink===13);
    }
    assert.deepEqual(write({}).map(x=>x.status),['allow']);
    for(const override of [
      {record:'{{many.Records}}'},{record:'{{lookup.record}}'},{record:''},{table_name:'u_other'},
      {table_name:param},{values:'request='+param+'^request='+param},{values:'notes=synthetic^request='+param},
      {values:'request={{unregistered.field}}'},{values:'request=javascript:synthetic()'},{extra_input:'synthetic'}
    ]){
      const paths=write(override);
      assert.ok(paths.some(x=>x.status==='unknown'));
      assert.ok(!paths.some(x=>x.status==='allow'));
    }
  });

  function customLogFixture(){ return require('./security-custom.test.cjs').customFixture('log'); }
  function classifiedPill(){ return require('./security-pill.test.cjs').pillFixture('classified'); }
  function dlpAndBranch(){ return require('./security-local-analysis.test.cjs').advancedFixture('combined'); }
  for(const make of [fixture,earlyExitFixture,extendedFixture,customLogFixture,classifiedPill,dlpAndBranch]) test('a snapshot event replaces the cached OVH finding for both roles · '+make.name,()=>{
    const f=make(),scope='x_floky',publisher=id(600),eventJob=id(601),eventScope=id(602);
    const refs=new Set(f.steps.flatMap(s=>[s.logic_definition,s.action_type,s.action_type_parent]).filter(Boolean));
    const previous=id(998);
    refs.add(previous);
    const scripts=require('../enterprise/servicenow/build-separated.cjs')({
      scope,catalog:'ovh_results',generation:1,publisher,eventJob,eventScope,roots:{[root]:[snapshot]},
      publishedParents:{[snapshot]:parent},references:{[root]:[...refs]},customActions:f.inventory
    });
    const records=new Map(),warnings=[],jobs=[];
    const cache={
      get:(catalog,key)=>records.get(catalog+':'+key)??null,
      put:(catalog,key,value)=>records.set(catalog+':'+key,value),
      flushScopedCache:(catalog,key)=>records.delete(catalog+':'+key)
    };
    const platform={sn_scoped_cache:{ScopedCacheManager:cache},
      GlideDateTime:class {getNumericValue(){return '1800000000000';}}};
    const warning=message=>warnings.push(message);
    const job={active:'1',run_type:'on_demand',run_as:publisher,sys_scope:eventScope,
      script:'FlokyQAPublishResults();'};
    let sequence=602;
    const dispatch=vm.runInNewContext(scripts.dispatch+'\nFlokySecurityChange;',{
      ...platform,gs:{generateGUID:()=>id(++sequence),warn:warning,executeNow:row=>{jobs.push(row.key);return id(++sequence);}},
      GlideRecord:class {
        constructor(table){assert.equal(table,'sysauto_script');}
        get(key){this.key=key;return key===eventJob;}
        getValue(name){return job[name];}
      }
    });
    const read=role=>execute(f,role,scripts.results,scope,platform);
    function publish(){
      const {env,reads}=instance(f,'publisher',scope);
      Object.assign(env.gs,{getUserID:()=>publisher,getSession:()=>({isInteractive:()=>false}),
        getUser:()=>({getRoles:()=>[scope+'.publisher']}),warn:warning});
      vm.runInNewContext(scripts.publish,{...env,...platform},{timeout:2000});
      assert.deepEqual(warnings,[]);
      assert.ok(reads.includes(components) && reads.includes(branch));
      assert.equal(records.size,2);
    }
    // Keep both header revisions constant. Only the approved change event can expire the old result.
    f.steps[13].action_type=previous;
    dispatch(root,'');
    assert.deepEqual(jobs,[eventJob]);
    assert.equal(read('user').status,409);
    publish();
    for(const role of ['user','reviewer']){
      const old=read(role);
      assert.equal(old.status,200);
      if(make===fixture){
        const detail=execute(f,role,scripts.results,scope,platform,true);
        assert.deepEqual(detail.result.findings.filter(x=>x.bindings),[{...mail,bindings:[[1,1]]}]);
        delete detail.result.findings[0].bindings;
        assert.deepEqual(detail.result,old.result);
      }
      assert.equal(old.result.steps[13].kind,'action');
      assert.deepEqual(old.result.findings.filter(row=>row.sink===13),[gap(13,'unmapped')]);
      assert.deepEqual(old.result.rules,role==='user'?[]:rules);
    }
    const oldKeys=new Set(records.keys());
    f.steps[13].action_type=update;
    f.steps[13].sys_mod_count='2';
    dispatch(update,previous);
    assert.deepEqual(jobs,[eventJob,eventJob]);
    for(const role of ['user','reviewer']) assert.equal(read(role).status,409);
    publish();
    assert.ok([...records.keys()].some(key=>!oldKeys.has(key)));
    const saved=new Map(records);
    for(const role of ['user','reviewer']){
      const cached=read(role);
      assert.equal(cached.status,200);
      assert.deepEqual(cached.result,execute(f,role,build(scope,f.inventory)).result);
      assert.equal(cached.result.steps[13].kind,'write');
      assert.deepEqual(cached.result.findings.filter(row=>row.sink===13),[syntheticWrite]);
      if(make===extendedFixture) assert.deepEqual(cached.result.findings.filter(row=>row.sink===20),[returned]);
      const queries=[lookup(3),lookup(4),lookup(8)];
      if (make===classifiedPill || make===dlpAndBranch) queries.splice(1,0,{...lookup(4),source:3,via:[]});
      assert.deepEqual(cached.result.findings.filter(f=>f.channel==='lookup'),queries);
      assert.deepEqual(cached.result.rules,role==='user'?[]:rules);
      assert.deepEqual([...new Set(cached.reads)],['sys_hub_flow']);
    }
    assert.deepEqual(records,saved);
    assert.deepEqual(jobs,[eventJob,eventJob]);
    if (f.inventory) {
      assert.doesNotMatch(scripts.results,/analyzeFlokyAction|readFlokyAction|parseFlokyScript|sys_variable_value/);
      assert.doesNotMatch([...records.values()].join(''),/ticket|inputs\.item|gs\.info|bbbbbbbb|unregistered|CASE-/);
      if (make===dlpAndBranch) {
        assert.doesNotMatch(scripts.results,/classifyFlokyLiteral|analyzeFlokyScript/);
        assert.doesNotMatch([...records.values()].join(''),/FIXTURE_ONLY|인증키|\.trim\(|@example\.invalid/);
        for (const role of ['user','reviewer']) {
          const rows=read(role).result.findings;
          assert.ok(rows.some(r=>r.reason==='dlp' && r.category==='credential' && r.status==='deny'));
          assert.ok(rows.some(r=>r.channel==='log' && r.sink===10 && r.status==='deny'));
        }
        // Simulate one save reported four times. Only the latest input
        // may be published, and a read while queued cannot start more work.
        const {advancedFixture}=require('./security-local-analysis.test.cjs');
        for (const [i,mode] of ['contact','combined','credential','classified'].entries()) {
          const changed=advancedFixture(mode);
          f.steps[1].values=changed.steps[1].values;
          f.tables.sys_variable_value[0].value=changed.tables.sys_variable_value[0].value;
          f.tables.sys_variable_value[0].sys_mod_count=String(i+2);
          dispatch(i%2?snapshot:root,'');
          for (const role of ['user','reviewer']) assert.equal(read(role).status,409);
        }
        assert.equal(jobs.length,3);
        publish();
        for(const role of ['user','reviewer']) {
          const result=read(role).result;
          assert.deepEqual(result,execute(f,role,build(scope,f.inventory)).result);
          assert.deepEqual(result.findings.filter(x=>x.status==='unknown'),[literal]);
          assert.ok(!result.findings.some(x=>x.reason==='dlp'||x.sink===10));
        }
        return;
      }
      if (make===classifiedPill) {
        assert.doesNotMatch([...records.values()].join(''),/Record\.sys_id|\|string|u_synthetic_request|\{\{/);
        f.steps[4].values=fixture().steps[4].values;
        f.steps[4].sys_mod_count='2';
        dispatch(snapshot,'');
        for(const role of ['user','reviewer']) assert.equal(read(role).status,409);
        publish();
        for(const role of ['user','reviewer']){
          const result=read(role).result;
          assert.deepEqual(result,execute(f,role,build(scope,f.inventory)).result);
          assert.deepEqual(result.findings.filter(row=>row.sink===4),[gap(4,'reference'),lookup(4)]);
        }
        return;
      }
      assert.ok(read('user').result.findings.some(x=>x.sink===10 && x.status==='deny' && x.channel==='log'));
      const scriptRow=f.tables.sys_variable_value[0];
      scriptRow.sys_mod_count='2';
      scriptRow.value='outputs.value = inputs.item;';
      const rule=JSON.parse(scripts.rules).find(r=>r.table==='sys_variable_value');
      const env={current:{...scriptRow,getValue:k=>scriptRow[k]},previous:null,gs:{warn:warning},
        [scope]:{FlokySecurityChange:dispatch}};
      assert.equal(vm.runInNewContext(rule.condition,env),true);
      vm.runInNewContext(rule.script,env);
      assert.deepEqual(jobs,[eventJob,eventJob,eventJob]);
      for(const role of ['user','reviewer']) assert.equal(read(role).status,409);
      publish();
      for(const role of ['user','reviewer']){
        const result=read(role).result;
        assert.equal(result.steps[10].kind,'custom');
        assert.ok(!result.findings.some(x=>x.sink===10));
      }
    }
  });

  test('an unregistered snapshot, script condition or hidden assignment cannot inherit a verified result',()=>{
    const f=fixture();
    f.steps[5].values=pack({inputs:[{name:'condition',value:condition,scriptActive:true}]});
    f.steps[6].values=pack({inputs:[],variables:[{name:'has_result',value:'true',scriptActive:true}]});
    f.steps[7].values=pack({inputs:[],outputsToAssign:entries({accepted:'false'}),dynamicInputs:entries({x:'true'})});
    f.steps[13].action_type=id(999);
    const {status,result}=execute(f);
    assert.equal(status,200);
    for(const n of [5,6,7,13]) assert.ok(result.findings.some(f=>f.sink===n && f.status==='unknown'),'step '+n);
    assert.deepEqual(result.findings.filter(f=>f.status!=='unknown'),[mail,lookup(3),lookup(4),lookup(8)]);
  });
}
