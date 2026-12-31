const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const fs=require('node:fs'),vm=require('node:vm');
require('../extension/review-paths.js');
require('../extension/review-execution.js');
require('../extension/review-evidence.js');
require('../extension/review-schema.js');
require('../extension/flow-review.js');
require('../extension/verification-contract.js');
require('../extension/verification-engine.js');
const P=globalThis.flokyReviewPaths,X=globalThis.flokyReviewExecution;
test('explicit chat checks use a read-only goal, without taking over edits or notes',()=>{
  const goal='P1 장애만 담당자에게 메일을 보내고, 담당자가 없으면 그룹 관리자에게 보내줘. 로그는 항상 남겨줘.';
  assert.equal(P.reviewIntent(goal+' 검증해볼래?'),goal);
  assert.equal(P.reviewIntent('이 Flow 검사해줘'),'');
  for(const s of ['지금 FLOW 전부 검증해줘','현재 열려 있는 플로우 전체 검사해줘','이 Flow의 모든 단계 검증해줘','Check this entire flow','Verify all steps in this flow'])
    assert.equal(P.reviewIntent(s),'',s);
  assert.equal(P.reviewIntent('이 Flow에서 P1 메일 전부 검증해줘'),'이 Flow에서 P1 메일 전부');
  assert.equal(P.reviewIntent('/check P1 mail'),'P1 mail');
  assert.equal(P.reviewIntent('Can you verify that P1 sends email?'),'P1 sends email?');
  assert.equal(P.reviewIntent('P1 메일이 가는지 확인해줘'),'P1 메일이 가는지');
  for(const s of ['주석: 검사해줘','그룹 관리자에게 보내줘','P1 조건 수정하고 검증해줘','Check and change priority','검사 방법 설명해줘'])
    assert.equal(P.reviewIntent(s),null,s);
});
const {analyze,compare}=globalThis.flokyFlowReview;
const reader=fs.readFileSync(require.resolve('../extension/subflow-reader.js'),'utf8')+'\nreadSubflow';
const flow='a'.repeat(32),account='b'.repeat(32);
const origin='https://example.service-now.com',href=origin+'/now/workflow-studio/builder/flow/'+flow;
const action='sys_hub_action_instance_v2',logic='sys_hub_flow_logic_instance_v2';
const json=JSON.stringify;
const node=(instance,number,kind='action',parent=null)=>({instance,id:'node-'+instance,name:'Same name',number,kind,parent});
function fixture() {
  const tree=[node('start',null,'trigger'),node('stage',null,'stage'),node('first',1),
    node('if',2,'if'),node('inner',3,'action','node-if'),node('last',4)];
  const records=tree.slice(2).map((n,i)=>({
    sys_id:String(i+1).repeat(32),flow,ui_id:n.instance,order:n.number,parent_ui_id:i===2?'if':'',
    sys_class_name:i===1?logic:action,comment:'do not return this note',
    [i===1?'logic_definition':'action_type']:{value:'e'.repeat(32),display_value:'private title'},values:'[]'
  }));
  const trigger={flow,sys_id:'c'.repeat(32),trigger_definition:{value:'d'.repeat(32),display_value:'Created'},
    trigger_inputs:json([{name:'table',value:'incident'}])};
  const tables={sys_hub_flow_component:records,sys_hub_trigger_instance_v2:[trigger],
    [action]:[records[0],records[2],records[3]],[logic]:[records[1]]};
  const window={g_user:{userID:account},g_ck:'session header'},location={origin,href};
  const requests=[];
  const options={window,location,URLSearchParams,AbortSignal,TextDecoder,TextEncoder,crypto,Blob,atob,DecompressionStream,
    async fetch(url,init) {
      const u=new URL(url),key=u.pathname.split('/').pop();
      requests.push(key);
      if(key===logic && u.searchParams.get('sysparm_query')==='flow='+'e'.repeat(32)+'^ORDERBYsys_id')
        return {ok:true,json:async()=>({result:tables.snapshot})};
      assert.equal(u.origin,origin);assert.equal(init.credentials,'same-origin');
      assert.equal(init.method || 'GET','GET');assert.equal(init.cache,'no-store');
      if(key==='sys_flow_context') assert(['flow='+flow+'^ORDERBYDESCsys_created_on','flow='+flow+'^sys_id='+runId].includes(u.searchParams.get('sysparm_query')));
      else if(key===runId) assert.equal(u.pathname,'/api/now/processflow/operations/flow/context/'+runId);
      else if(key==='incident') {
        assert(['1','2'].includes(u.searchParams.get('sysparm_limit')));
        assert.equal(u.searchParams.get('sysparm_display_value'),'false');
        assert.equal(init.redirect,'error');
        return {ok:!!tables.incident,json:async()=>({result:tables.incident(u.searchParams)})};
      } else if(typeof tables[key]==='function') {
        assert.equal(init.redirect,'error');
        return {ok:true,json:async()=>({result:tables[key](u.searchParams)})};
      } else if(key!=='current_user') assert.equal(u.searchParams.get('sysparm_query'),'flow='+flow+'^ORDERBYsys_id');
      const result=tables[key];
      return {ok:!!result,json:async()=>({result})};
    }};
  const read=async(part='review',params={})=>structuredClone(await vm.runInNewContext(reader,options)(flow,part,{url:href,...params}));
  return {tree,records,tables,read,trigger,window,location,requests};
}

test('Verify explains an active SDK Log script without changing partial checks or retaining its text',async()=>{
  const {tree,records,read}=fixture(),schema=globalThis.flokyReviewSchema;
  const id=effect=>Object.keys(schema.effects).find(k=>schema.effects[k]===effect);
  const body="var helper = new x_demo.SyntheticReader(); return helper.readSecret();";
  const message={name:'log_message',scriptActive:true,script:{log_message:{scriptActive:'true',script:body}}};
  async function inspect(inputs,effect='log'){
    records[0].action_type.value=id(effect);
    records[0].values=json([{name:'log_level',value:'info'},...inputs]);
    const saved=await read('review',{schema}),report=analyze(tree,saved);
    assert.doesNotMatch(json([saved,report.issues]),/SyntheticReader|readSecret|x_demo|scriptActive|private_dormant/);
    const issue=report.issues.find(i=>i.step==='node-first' && i.code==='reviewPartial');
    if(issue){
      assert.equal(report.partial,true);
      const ir=globalThis.flokyVerification.flowIR(report);
      assert.ok(ir.partial && ir.diagnostics.some(d=>d.code==='reviewPartial'));
      assert.doesNotMatch(json(ir),/inlineLog|SyntheticReader|readSecret|private_dormant/);
    }
    return issue;
  }
  for(const input of [message,{...message,value:'private_dormant',scriptActive:'true'},
    {...message,value:'',script:body}]){
    assert.deepEqual(await inspect([input]),{step:'node-first',code:'reviewPartial',inlineLog:true});
  }
  for(const inputs of [[{...message,scriptActive:false}],[{...message,script:{other:message.script.log_message}}],
    [{...message,script:{log_message:{scriptActive:false,script:body}}}],
    [{...message,script:{log_message:{scriptActive:true,script:' '}}}],
    [{...message,sensitive:true}],[message,message]]){
    assert.deepEqual(await inspect(inputs),{step:'node-first',code:'reviewPartial'});
  }
  assert.deepEqual(await inspect([message],'mail'),{step:'node-first',code:'reviewPartial'});
  assert.equal(await inspect([{...message,value:'fixed',scriptActive:false}]),undefined);
});

test('nested review keeps only verified effects, memoizes shared calls and bounds cycles',async()=>{
  const f=fixture(),schema=globalThis.flokyReviewSchema,child='c'.repeat(32);
  const call='sys_hub_sub_flow_instance_v2',log=Object.keys(schema.effects).find(k=>schema.effects[k]==='log');
  const root=[1,2].map(i=>({flow,sys_class_name:call,sys_id:String(i).repeat(32),ui_id:'call'+i,order:i,
    subflow:child,display_text:'Call',subflow_inputs:'[]',parent_ui_id:'',sys_updated_on:'2026-12-01 00:00:00'}));
  const inner={flow:child,sys_class_name:action,sys_id:'3'.repeat(32),ui_id:'inner',order:1,
    action_type_parent:log,action_type:log,display_text:'Log',values:json([{name:'log_message',value:'private_nested_message'}]),
    parent_ui_id:'',sys_updated_on:'2026-12-01 00:00:00'};
  const nested=p=>p.get('sysparm_query').startsWith('flow='+child+'^');
  const tables=f.tables;
  tables.sys_hub_flow_component=p=>nested(p)?[inner]:root;
  tables.sys_hub_trigger_instance_v2=p=>nested(p)?[]:[f.trigger];
  tables[call]=p=>nested(p)?[inner]:root;
  tables[action]=p=>nested(p)?[inner]:[];
  const result=await f.read('review',{schema,nested:true});
  assert.deepEqual(result.steps.map(r=>r.nested?.effects),[['log'],['log']]);
  assert.equal(f.requests.filter(t=>t==='sys_hub_flow_component').length,2);
  assert.doesNotMatch(json(result),/private_nested_message/);
  const tree=[node('start',null,'trigger'),node('call1',1,'subflow'),node('call2',2,'subflow')];
  const {document,rule}=require('./verification-fixtures.cjs'),V=globalThis.flokyVerification;
  const verify=saved=>V.verify(V.flowIR(analyze(tree,saved)),document([rule(1,[],'log',null,'exactlyOnce')])).results[0];
  assert.equal(verify(result).verdict,'FAIL');
  Object.assign(inner,{sys_class_name:call,subflow:flow,subflow_inputs:'[]'});
  delete inner.action_type_parent;delete inner.action_type;
  const cycle=await f.read('review',{schema,nested:true});
  assert.equal(cycle.steps[0].nested.error,'cycle');
  assert.equal(verify(cycle).verdict,'INCONCLUSIVE');
});

test('saved integer threshold and typed approval rule retain only the whitelisted reference',async()=>{
  const f=fixture(),schema=globalThis.flokyReviewSchema;
  const ask=Object.keys(schema.effects).find(k=>schema.effects[k]==='approval');
  f.records[1].condition='{{trigger.current.u_amount_krw}}>=1000000';
  const input={name:'approval_conditions',parameter:{type:'approval_rules'},
    value:'ApprovesRejectsAnyU[{{trigger.current.assignment_group.manager}}]'};
  for(const row of f.tables[action]) row.action_type_parent=ask;
  f.records[2].values=json([input]);
  const saved=await f.read('review',{schema});
  assert.equal(saved.steps[1].inputs[0].clauses[0].value,1000000);
  assert.equal(saved.steps[2].inputs[0].singleApprover,true);
  assert.equal(saved.steps[2].effect,'approval');
  input.value+='OrApprovesAllM';
  f.records[2].values=json([input]);
  assert.equal((await f.read('review',{schema})).steps[2].inputs[0].singleApprover,undefined);
});

test('Table API → SDK identity → verified P1 routing and common log, never trust an action caption',async()=>{
  const f=fixture(),schema=globalThis.flokyReviewSchema;
  const {fixture:sample,incident}=require('./verification-fixtures.cjs');
  const {tree,steps}=sample();
  const records=steps.map((s,i)=>{
    const isLogic=s.type==='logic';
    const effect=Object.keys(schema.effects).find(k=>schema.effects[k]===s.effect);
    const values=s.inputs.map(input=>({name:input.name,value:input.clauses?
      (s.id==='p1'?'{{trigger.current.priority}}=1':'{{trigger.current.assigned_to}}ISNOTEMPTY'):
      '{{trigger.'+input.refs[0].output+'}}'}));
    return {sys_id:String(i+1).repeat(32),flow,ui_id:s.id,order:s.order,parent_ui_id:s.parent,
      sys_class_name:isLogic?logic:action,values:json(values),
      [isLogic?'logic_definition':'action_type_parent']:{value:isLogic?schema.logic[tree[i+1].kind.toUpperCase()]:effect,
        display_value:isLogic?'Branch':s.effect==='log'?'Log':'Send Email'}};
  });
  f.tables.sys_hub_flow_component=records;
  f.tables[action]=records.filter(r=>r.sys_class_name===action);
  f.tables[logic]=records.filter(r=>r.sys_class_name===logic);
  const verify=async()=>{
    const v=globalThis.flokyVerification;
    const report=analyze(tree,await f.read('review',{schema}));
    return v.verify(v.flowIR(report),incident()).results;
  };
  assert.deepEqual((await verify()).map(r=>r.verdict),Array(4).fill('PASS'));
  records[4].values=json([{name:'ah_to',value:'{{trigger.current.caller_id.email}}'}]);
  assert.equal((await verify())[1].verdict,'FAIL');
  records[4].action_type_parent.value='b'.repeat(32);
  assert.equal((await verify())[1].verdict,'INCONCLUSIVE');
});

test('SDK output choices are joined through the snapshot ID, with one consistent value across OR and NQ',async()=>{
  const {tree,records,read,tables}=fixture();
  const schema=globalThis.flokyReviewSchema;
  const [parent,{approval_state:{choices}}]=Object.entries(schema.actions).find(([,a])=>a.approval_state);
  tables.sys_hub_action_type_snapshot=()=>[{sys_id:records[0].action_type.value,parent_action:parent}];
  const pill='{{first.approval_state}}';
  records[1].condition=pill+'=approved^OR'+pill+'=rejected^NQ'+pill+'=skipped^'+pill+'=approved';
  const report=analyze(tree,await read('review',{schema}));
  assert.equal(report.simulation.count,choices.length);
  const guard=report.evidence.find(i=>i.code==='reviewGuardCases');
  assert.equal(guard.yes,2);
  assert.equal(guard.no,choices.length-2);
  assert.deepEqual(report.issues,[]);
  records[1].condition=pill+'=invented';
  assert(analyze(tree,await read('review',{schema})).issues.some(i=>i.code==='reviewSchemaRisk'));
});

test('custom outputs use their own model and type, with no private constants or inferred success on denial',async()=>{
  const {tree,records,read,tables}=fixture(),schema=globalThis.flokyReviewSchema;
  const model=records[0].action_type_parent='9'.repeat(32);
  records[1].condition='{{first.quality_gate}}=sapphire';
  tables.sys_hub_action_output=p=>{
    assert.equal(p.get('sysparm_query'),'modelIN'+model+'^ORDERBYsys_id');
    return [{model,element:'quality_gate',internal_type:'choice'}];
  };
  const saved=await read('review',{schema});
  assert(!json(saved).includes('sapphire'));
  const report=analyze(tree,saved);
  assert.deepEqual(report.issues,[]);
  assert.equal(report.simulation.evaluated,2);
  delete tables.sys_hub_action_output;
  assert(analyze(tree,await read('review',{schema})).issues.some(i=>i.code==='reviewGuardUnknown'));
});

test('configuration reads are restricted to simple boolean references and missing records stay unknown',async()=>{
  const {tree,records,tables,read,requests}=fixture(),schema=globalThis.flokyReviewSchema;
  const row=records[0];
  row.sys_class_name=logic;row.logic_definition={value:schema.logic.SET_FLOW_VARIABLES,display_value:'renamed'};
  tables[logic].unshift(tables[action].shift());tree[2].kind='logic';
  const parameter={name:'enabled_flag',type:'boolean'};
  const script=body=>json([{parameter,value:'',scriptActive:true,script:{enabled_flag:{script:body}}}]);
  row.values=script("/* comment */ return gs.getProperty('sample.qa_enabled');");
  records[1].condition='{{flow_variable.enabled_flag}}=true';
  const name='sample.qa_enabled';
  tables.sys_properties=p=>p.get('sysparm_fields')==='name,type'?[{name,type:'boolean'}]:[{name,value:'false'}];
  const saved=await read('review',{schema}),report=analyze(tree,saved);
  assert(!json(saved).includes(name));
  assert.equal(report.simulation.count,2);
  assert.equal(report.evidence.find(e=>e.code==='reviewProperty').output,'false');
  assert.deepEqual(report.issues,[]);
  tables.sys_properties=()=>[];
  assert(analyze(tree,await read('review',{schema})).issues.some(i=>i.code==='reviewPropertyRecordUnknown'));
  const count=requests.filter(r=>r==='sys_properties').length;
  for(const body of ["return gs.getProperty('sample.secret');","return gs.getProperty('sample.qa_enabled'); doSomething()"]) {
    row.values=script(body);
    assert(analyze(tree,await read('review',{schema})).issues.some(i=>i.code==='reviewPartial'));
  }
  assert.equal(requests.filter(r=>r==='sys_properties').length,count);
});

test('a bottom-tested loop can reach its guard without a writer, while an early end bypasses that guard',()=>{
  const tree=[{...node('loop',1,'loop'),studioType:'DOUNTIL'},node('producer',2,'action','node-loop'),
    node('accepted',3,'if','node-loop'),node('exit',4,'end','node-accepted'),
    node('retry',5,'elseif','node-loop'),node('writer',6,'logic','node-retry')];
  const test=(source,output,value)=>({source,output,value,op:'=',type:'boolean'});
  const condition=(...tests)=>[{name:'condition',tests,refs:tests.map(({source,output})=>({source,output}))}];
  const inputs=[condition(test('producer','ok',true),test('flow_variable','ready',true)),[],
    condition(test('producer','ok',true)),[],condition(test('producer','again',true)),
    [{name:'ready',refs:[],boolean:false}]];
  const steps=tree.map((n,i)=>({id:n.instance,order:n.number,parent:n.parent?.slice(5) || '',
    type:n.kind==='action'?'action':'logic',inputs:inputs[i],assignment:n.kind==='logic'}));
  const report=analyze(tree,{steps});
  assert.equal(report.simulation.count,4);
  assert.equal(report.simulation.repeats,2);
  assert.equal(report.simulation.evaluated,4);
  assert(report.issues.some(i=>i.code==='reviewUnassigned' && i.step==='node-loop'));
  assert(report.issues.some(i=>i.code==='reviewSingleOutcome' && i.step==='node-loop'));
  assert(!report.issues.some(i=>i.code==='reviewOrder'));
  const metric=report.evidence.find(i=>i.code==='reviewUntilCases');
  assert.deepEqual([metric.yes,metric.no],[0,2]);
});

test('AI prioritization only accepts distinct IDs for locally simulated test routes',()=>{
  const examples=[{route:[1,2],outcome:'repeat',label:'private'},{route:[1,3],outcome:'end'},
    {route:[1,'private'],outcome:'end'}, {route:[1],outcome:'unknown'}];
  const sample=globalThis.flokyReviewSample({simulation:{examples}});
  assert.doesNotMatch(sample.prompt,/private|unknown/);
  assert.deepEqual(sample.parse('[2,1]').map(e=>e.route),[[1,3],[1,2]]);
  for(const response of ['[]','[0]','[3]','[1,1]','["1"]','{"ok":true}','[1] execute']) assert.throws(()=>sample.parse(response));
});

test('joins by instance even with repeated names, ignores stages and follows gzip values and direct conditions',async()=>{
  const {tree,records,read}=fixture();
  records[0].values=gzipSync(json([{name:'title',value:'literal {{Created_1.current.number}} {{Created_1.current.number}}',
    displayValue:'{{not_a_source.foo}}'}])).toString('base64');
  records[1].condition='{{first.value}}=true';
  records[2].values=json([{parameter:{name:'message'},value:'{{first.value}} / {{trigger.current.priority}}'}]);
  const saved=await read(),report=analyze(tree,saved);
  assert.deepEqual(report.issues,[{step:'node-if',code:'reviewGuardUnknown'}]);
  assert.deepEqual(report.links.map(l=>[l.source,l.output,l.step,l.input]),[
    ['node-start','current.number','node-first','title'],['node-first','value','node-if','condition'],
    ['node-first','value','node-inner','message'],['node-start','current.priority','node-inner','message']
  ]);
  assert.doesNotMatch(json(saved),/private title|literal|not_a_source|session header|return this note/);
  assert.ok(!json(saved).includes(account));
});

test('distinguishes forward and self references, possible branch escapes and unresolved sources',async()=>{
  const {tree,records,read,trigger}=fixture();
  trigger.trigger_definition.display_value='Updated';
  records[0].values=json([{name:'one',value:'{{first.self}} {{last.later}} {{Created_1.current.number}}'}]);
  records[3].values=json([{name:'two',value:'{{inner.result}} {{missing.number}} {{first.ok}}'}]);
  const report=analyze(tree,await read());
  assert.equal(report.partial,true);
  assert.deepEqual(report.issues.map(i=>[i.code,i.output]),[
    ['reviewOrder','self'],['reviewOrder','later'],['reviewBranch','result'],
    ['reviewUnresolved','current.number'],['reviewUnresolved','number'],['reviewGuardUnknown',undefined]
  ]);
  assert.equal(report.links.length,4);
});

test('Do Until tests direct body outputs after iteration, but never accepts unrelated forward references',async()=>{
  const {tree,records,read}=fixture();
  Object.assign(tree[3],{kind:'loop',studioType:'DOUNTIL'});
  records[1].condition='{{inner.approval_state}}=approved^{{last.test}}=true^{{if.self}}=false';
  records[1].values=json([{name:'initial',value:'{{inner.state}}'}]);
  records[2].values=json([{name:'record',value:'{{Created_1.current}}'}]);
  const saved=await read(),report=analyze(tree,saved);
  assert(report.links.some(i=>i.output==='current' && i.source==='node-start'));
  const forward=r=>r.issues.filter(i=>i.code==='reviewOrder').map(i=>i.output);
  assert.deepEqual(forward(report),['state','test','self']);
  tree[3].studioType='WHILE';
  assert.deepEqual(forward(analyze(tree,saved)),['state','approval_state','test','self']);
  tree[3].studioType='DOUNTIL';
  tree[5].parent=tree[4].id;saved.steps[3].parent='inner';
  assert(analyze(tree,saved).issues.some(i=>i.code==='reviewBranch' && i.output==='test'));
});

test('opaque approval record IDs are never displayed as output fields',async()=>{
  const {records,read}=fixture(),group='f'.repeat(32);
  records[0].values=json([{name:'approval_conditions',value:'{{group.'+group+'}}'}]);
  const saved=await read();
  assert(saved.steps[0].partial);
  assert(!json(saved).includes(group));
});

test('only explicitly required, empty values without defaults are flagged',async()=>{
  const {tree,records,read}=fixture();
  records[0].values=json([false,0,' ',null,'text'].map((value,i)=>({value,parameter:{mandatory:true,name:'item'+i}})).concat(
    {name:'defaulted',parameter:{required:true,defaultValue:false},value:''},{name:'optional',value:''}));
  const report=analyze(tree,await read());
  assert.deepEqual(report.issues.map(i=>[i.code,i.input]),[['reviewRequired','item2'],['reviewRequired','item3'],['reviewGuardUnknown',undefined]]);
});

test('unreadable fields, malformed references and scripts limit the review without leaking content',async()=>{
  const {tree,records,read,trigger}=fixture();
  trigger.trigger_inputs='unreadable';
  records[0].values=json([{name:'password',value:'privateValue'},{name:'auth',label:'API key',value:'privateValue'},
    {name:'task',value:'{{first.privateValue}}',scriptActive:'true'},
    {name:'key',value:'function () {return "{{first.privateValue}}";}'},
    {name:'address',value:'{{first.token}}'}, {name:'message',value:'{{malformed}}'},
    {name:'nested',value:{expression:'{{first.privateValue}}'}},{name:'ref',transform:true,value:'{{first.privateValue}}'}]);
  records[1].values='broken';delete records[2].values;
  records[3].values=json([{name:'safe',value:'{{first.output}}'}]);
  const saved=await read(),report=analyze(tree,saved);
  assert.equal(report.partial,true);
  assert.deepEqual(report.issues.map(i=>i.code),[...Array(4).fill('reviewPartial'),'reviewGuardUnknown']);
  assert.deepEqual(report.links.map(i=>i.output),['output']);
  assert.doesNotMatch(json(saved),/privateValue|malformed|password|token|function|scriptActive/);
});

test('map can review matched steps without a saved trigger, but cannot certify the trigger or compare runs',async()=>{
  const {tree,read,tables}=fixture();
  const {analyzeMap}=globalThis.flokyFlowReview;
  tree[0].name='Service Catalog';
  tables.sys_hub_trigger_instance_v2=[];
  const saved=await read();
  assert.equal(saved.trigger,null);
  assert.throws(()=>analyze(tree,saved),/reviewMismatch/);
  const report=analyzeMap(tree,saved);
  assert.equal(saved.trigger,null);
  assert.equal(report.rows.size,4);
  assert.ok(report.partial && report.trigger.screenOnly && report.trigger.partial);
  assert.equal(report.paths.filter,null);
  assert.equal(report.trigger.table,undefined);
  assert.equal(report.identifiable,false);
  assert.equal(compare(report,report),null);
  assert.ok(report.issues.some(i=>i.code==='reviewGuardUnknown' && i.step===tree[0].id));
  for(const change of [{instance:'other'},{parent:'unknown'},{kind:'subflow'},{number:7},{error:true}])
    assert.throws(()=>analyzeMap(tree.map((n,i)=>i===2?{...n,...change}:n),saved),/reviewMismatch/);
  assert.throws(()=>analyzeMap(tree.concat({...tree[0],id:'extra'}),saved),/reviewMismatch/);
  assert.throws(()=>analyzeMap(tree,{...saved,trigger:undefined}),/reviewMismatch/);
  assert.throws(()=>analyzeMap(tree.slice(0,1),{...saved,steps:[]}),/reviewMismatch/);
  saved.steps[0].record=undefined;
  assert.throws(()=>analyzeMap(tree,saved),/reviewMismatch/);
});

test('rejects mismatched identity, order, type, ancestry, duplicate records, errors and partial trees',async()=>{
  const {tree,read}=fixture(),saved=await read();
  for(const change of [{instance:'other'},{parent:'unknown'},{kind:'subflow'},{number:7},{error:true}])
    assert.throws(()=>analyze(tree.map((n,i)=>i===2?{...n,...change}:n),saved),/reviewMismatch/);
  assert.throws(()=>analyze(tree.slice(1),saved),/reviewMismatch/);
  assert.throws(()=>analyze(null,saved),/reviewMismatch/);
  saved.steps[1].record=saved.steps[0].record;
  assert.throws(()=>analyze(tree,saved),/reviewMismatch/);
});

test('fails closed on denied reads, duplicate component IDs and navigation while reading',async()=>{
  for(const fail of ['denied','duplicate','before','during','account']) {
    const {read,location,tables,window,requests}=fixture();
    if(fail==='denied') delete tables[action];
    if(fail==='duplicate') tables.sys_hub_flow_component=Array(4).fill(tables[action][0]);
    if(fail==='before') location.href+='#another';
    const pending=read();
    if(fail==='during') location.href+='#another';
    if(fail==='account') window.g_user.userID='7'.repeat(32);
    assert.equal((await pending).error,'subflowFailed',fail);
    if(fail==='before') assert.deepEqual(requests,[]);
  }
});

test('missing account or record IDs allow review but cannot establish a comparison',async()=>{
  const {tree,read,tables,window,records}=fixture(),before=analyze(tree,await read());
  delete window.g_user;
  assert.equal(compare(before,analyze(tree,await read())),null);
  tables.current_user={user_sys_id:account};
  assert.deepEqual(compare(before,analyze(tree,await read())),[]);
  tables.current_user.user_sys_id='9'.repeat(32);
  assert.equal(compare(before,analyze(tree,await read())),null);
  tables.current_user.user_sys_id=account;delete records[0].sys_id;
  assert.equal(compare(before,analyze(tree,await read())),null);
  assert.equal(compare(before,{...before,flow:'different'}),null);
});

test('diff shows only affected fields and never discloses the original or replacement literal',async()=>{
  const {tree,read,records}=fixture();
  records[0].values=json([{name:'text',value:'previous literal'}]);
  const before=analyze(tree,await read());
  records[0].values=json([{name:'text',value:'replacement literal'}]);
  records[2].comment='updated note';
  assert.deepEqual(compare(before,analyze(tree,await read())),[
    {code:'reviewInput',input:'text',step:'node-first'},{code:'reviewUpdated',step:'node-inner'}
  ]);
  records[0].values='unreadable';
  assert.deepEqual(compare(before,analyze(tree,await read())).map(c=>c.code),['reviewUpdated']);
});

test('insertion does not look like moves, swaps leave siblings alone and recycled IDs are replaced',()=>{
  function report(ids,replace=false) {
    const tree=ids.map((id,i)=>node(id,i+1));
    return analyze(tree,{flow,account,steps:ids.map((id,i)=>({
      id,record:replace && id==='b'?'replacement':id,type:'action',parent:'',order:i+1,inputs:[]
    }))});
  }
  const original=report(['a','b','c']);
  assert.deepEqual(compare(original,report(['x','a','b','c'])),[{code:'reviewAdded',step:'node-x'}]);
  assert.deepEqual(compare(original,report(['b','a','c'])).map(r=>r.step),['node-b','node-a']);
  assert.deepEqual(compare(original,report(['a','b','c'],true)).map(r=>r.code),['reviewRemoved','reviewAdded']);
});

const runId='8'.repeat(32),stamp='2026-12-01 12:00:00',created='2026-12-02 12:00:00';
const condition=(field,value,op='=')=>({field,value,op,source:'trigger'});
function design(spec) {
  const tree=[node('start',null,'trigger')],steps=[];
  for(const [i,{id,kind='action',parent='',when,effect,inputs=[],studioType}] of spec.entries()) {
    tree.push({...node(id,i+1,kind,parent?'node-'+parent:null),studioType});
    steps.push({id,order:i+1,type:kind==='action'?'action':'logic',parent,effect,
      record:String(i+1).padStart(32,'0'),updated:stamp,inputs:when?[{name:'condition',clauses:when,refs:[]}]:inputs});
  }
  return analyze(tree,{steps,flow,account,trigger:{created:true,incident:true,updated:stamp}});
}
const gate=(id,p,parent='',kind='if')=>({id,kind,parent,when:[condition('priority',p)]});
const mail=(id,parent='',to='assigned_to')=>({id,parent,effect:'mail',inputs:[
  {name:'ah_to',digest:to,direct:true,refs:[{source:'trigger',output:'current.'+to+'.email'}]},
  {name:'ah_subject',digest:'same',refs:[]}
]});

test('L2 recognizes contradictory AND, shadowed Else If, nested conditions and End Flow',()=>{
  const report=design([gate('a',1),gate('b',2,'a'),gate('c',1,'','elseif'),
    {id:'other',kind:'else'},{id:'end',kind:'end',parent:'other'},
    {id:'both',kind:'if',when:[condition('priority',2),condition('priority',3)]},
    {id:'done',kind:'end'},mail('never')]);
  assert.deepEqual(report.paths.warnings.map(w=>[w.code,w.step]),[
    ['reviewUnreachable','node-b'],['reviewUnreachable','node-c'],
    ['reviewContradiction','node-both'],['reviewUnreachable','node-never']
  ]);
  assert.equal(P.evaluate(report.paths,{priority:2})[6],P.NO);
  assert.equal(P.evaluate(report.paths,{priority:1})[6],P.YES);
});

test('L2 branch joins preserve common actions and retain uncertainty on unknown exits',()=>{
  const paths=design([{id:'check',kind:'if'},mail('a','check'),{id:'fallback',kind:'else'},mail('b','fallback'),{id:'common',effect:'log'}]).paths;
  assert.deepEqual([...P.evaluate(paths,{})],[P.MAY,P.MAY,P.MAY,P.MAY,P.YES]);
  assert(!paths.warnings.some(w=>w.code==='reviewDuplicateMail'));
  const exits=design([{id:'conditional',kind:'if'},{id:'quit',kind:'end',parent:'conditional'},mail('a')]);
  assert.equal(P.evaluate(exits.paths,{})[2],P.MAY);
});

test('L2 limits loop execution and flags repeated lookup and same recipient/subject, preserving independent paths',()=>{
  const paths=design([{id:'repeat',kind:'loop',studioType:'WHILE',when:[condition('active',true)]},
    {id:'fetch',parent:'repeat',effect:'lookup'},mail('first','repeat'),mail('second')]).paths;
  assert.deepEqual(paths.warnings.map(w=>w.code),['reviewLoopInvariant','reviewLoopQuery','reviewLoopMail','reviewDuplicateMail']);
  assert.equal(P.evaluate(paths,{active:false})[1],P.NO);
  const split=design([gate('a',1),mail('x','a'),gate('b',2),mail('y','b')]);
  assert(!split.paths.warnings.some(w=>w.code==='reviewDuplicateMail'));
});

test('L2 reader extracts only safe conjunctions and direct type hints, keeps unsupported conditions unknown',async()=>{
  const f=fixture();
  f.records[1].condition='{{Created_1.current.priority}}=1^{{trigger.current.assigned_to}}ISEMPTY^EQ';
  f.records[2].values=json([{name:'check',parameter:{type:'boolean'},value:'{{trigger.current.assigned_to}}'}]);
  const report=analyze(f.tree,await f.read());
  assert.equal(P.evaluate(report.paths,{priority:1,assigned_to:false})[2],P.YES);
  assert.equal(P.evaluate(report.paths,{priority:2,assigned_to:false})[2],P.NO);
  assert.equal(report.issues[0].code,'reviewTypeRisk');
  for(const raw of ['{{trigger.current.priority}}=1^ORpriority=3','{{trigger.current.priority}}=1^NQpriority=4',
    '{{Created_1.current.priority}}=1^privateLiteral=true','javascript:privateLiteral()']) {
    f.records[1].condition=raw;
    const saved=await f.read();
    assert.doesNotMatch(json(saved),/privateLiteral/);
    assert.equal(P.evaluate(analyze(f.tree,saved).paths,{priority:2})[2],P.MAY);
  }
});

const manualMail=(priority=1,audience='any',common=false)=>({target:'mail',priority,audience,common});
test('L3 manual goal distinguishes missing assignee fallback',()=>{
  const rule=manualMail(1,'fallback');
  const prefix=[gate('p',1),{id:'who',kind:'if',parent:'p',when:[condition('assigned_to',true)]},mail('send','who')];
  const bad=P.assess(design(prefix).paths,rule);
  assert.equal(bad.length,24);assert.equal(bad[0].status,'match');
  assert.equal(bad[1].status,'missing');assert.equal(bad[1].expectation,'manager');
  const unsafe=design([...prefix,{id:'else',kind:'else',parent:'p'},mail('manager','else','assignment_group.manager')]);
  assert.equal(P.assess(unsafe.paths,rule)[2].status,'mismatch');
  const good=design([...prefix,{id:'else',kind:'elseif',parent:'p',when:[condition('assignment_group.manager',true)]},
    mail('manager','else','assignment_group.manager')]);
  const checks=P.assess(good.paths,rule);
  assert.deepEqual(checks.slice(0,6).map(r=>r.status),['match','match','match','match','blocked','blocked']);
  assert(checks.slice(6).every(r=>r.status==='match'));
});

test('L3 flags unintended behavior outside P1, common logging and unresolved recipients',()=>{
  const model=design([gate('gate',1),{id:'log',effect:'log',parent:'gate'},mail('mail')]).paths;
  const items=P.assess(model,manualMail(1,'any',true));
  assert.equal(items[2].status,'mismatch');assert.equal(items[3].status,'missing');
  const ambiguous=design([{id:'custom',effect:'mail'}]);
  assert.equal(P.assess(ambiguous.paths,manualMail(0,'assigned'))[0].status,'unknown');
  assert.equal(P.assess(ambiguous.paths,{target:'step:custom',priority:0,audience:'any'})[0].status,'match');
});

test('runtime time offsets and approval outcomes reject ambiguous clock values and free text',async()=>{
  const f=await runFixture(),entry=f.actionOperationsReports[f.records[0].sys_id];
  f.result.flowReport.operationsCore.startTime='2026-12-18T01:00:00Z';
  Object.assign(entry.operationsCore,{startTime:'2026-12-18T01:00:01Z',endTime:'2026-12-18T01:30:00.001Z'});
  entry.operationsOutput={data:{approval_state:{value:'approved'}}};
  const get=async()=>(await f.fetchRun()).execution.steps.find(s=>s.key===f.records[0].sys_id);
  assert.equal((await get()).elapsedMs,1800001);
  assert.equal((await get()).approval,'approved');
  entry.operationsCore.endTime='2026-12-18 01:30:00';
  entry.operationsOutput.data.approval_state.value='private';
  assert.equal((await get()).elapsedMs,undefined);
  assert.equal((await get()).approval,undefined);
});
async function runFixture() {
  const f=fixture();
  f.trigger.sys_updated_on=stamp;
  for(const row of f.records) row.sys_updated_on=stamp;
  f.records[1].condition='{{trigger.current.priority}}=1';
  f.records[2]['action_type_parent.internal_name']='send_email';
  f.records[2].values=json([{name:'ah_to',value:'{{trigger.current.assigned_to.email}}'}]);
  const report=analyze(f.tree,await f.read());
  const context={sys_id:runId,flow,state:'COMPLETE',sys_created_on:created};
  const actionOperationsReports={};
  const address='tester@example.invalid';
  for(const r of f.tables[action]) actionOperationsReports[r.sys_id]={
    operationsCore:{state:'COMPLETE',error:''},operationsInput:{data:{ah_to:{value:address}}}
  };
  const result={flowContext:{flowId:flow,state:'COMPLETE',isTestRun:true},
    flowReport:{operationsCore:{context:runId,state:'COMPLETE'},actionOperationsReports,
      flowLogicOperationsReports:{[f.records[1].sys_id]:{operationsCore:{state:'COMPLETE'},
        operationsInput:{data:{condition:{configurationValue:'{{trigger.current.priority}}=1'}}}}},
      operationsInput:{data:{current:{value:{priority:'1',assigned_to:{sys_id:account,email:address},short_description:'private note'}}}}}};
  f.tables.sys_flow_context=[context];f.tables[runId]=result;
  return {...f,report,context,result,actionOperationsReports,
    list:()=>f.read('reviewRuns',{account:report.account}),
    fetchRun:()=>f.read('reviewRun',{account:report.account,id:runId})};
}

test('L4 reads one test, redacts record and recipient, and independently compares business and path results',async()=>{
  const f=await runFixture(),rule=manualMail(1,'assigned');
  assert.deepEqual((await f.list()).contexts,[{id:runId,state:'complete',created}]);
  assert(!f.requests.includes(runId));
  const {execution}=await f.fetchRun();
  assert.doesNotMatch(json(execution),/@|private note|short_description|session header/);
  assert.deepEqual(execution.facts,{priority:1,assigned_to:true});
  const good=X.compare(f.report,execution,rule,{priority:2});
  assert.equal(good.manual,false);assert(good.results.every(r=>r.status==='match'));
  f.actionOperationsReports[f.records[2].sys_id].operationsCore.state='NOT_RUN';
  const blocked=X.compare(f.report,(await f.fetchRun()).execution,rule);
  assert.equal(blocked.results[0].status,'missing');
  assert.equal(blocked.results[2].status,'mismatch');
  delete f.actionOperationsReports[f.records[2].sys_id];
  const missing=X.compare(f.report,(await f.fetchRun()).execution,rule);
  assert.equal(missing.results[0].status,'unknown');
  assert.equal(missing.results[2].status,'unknown');
});

test('L4 blocks a live run, another flow, unavailable report, wrong context, account switch and stale results',async()=>{
  const f=await runFixture(),{execution}=await f.fetchRun();
  assert.throws(()=>X.compare(f.report,{...execution,created:stamp}),/runStale/);
  assert.throws(()=>X.compare(f.report,{...execution,account:'other'}),/runMismatch/);
  f.result.flowContext.isTestRun=false;
  assert.equal((await f.fetchRun()).error,'runTestOnly');
  f.result.flowContext.isTestRun=true;f.result.flowReport.operationsCore.context='9'.repeat(32);
  assert.ok((await f.fetchRun()).error);
  delete f.result.flowReport;assert.equal((await f.fetchRun()).error,'runNoReport');
  f.context.state='WAITING';assert.equal((await f.fetchRun()).error,'runPending');
  f.context.flow='9'.repeat(32);assert.ok((await f.list()).error);
  f.context.flow=flow;f.window.g_user.userID='9'.repeat(32);assert.ok((await f.list()).error);
});

test('L4 allows explicitly labeled missing facts but never treats missing reports or failed actions as success',async()=>{
  const f=await runFixture(),rule=manualMail();
  const {execution}=await f.fetchRun();execution.facts={};
  assert.equal(X.compare(f.report,execution,rule).results[0].status,'unknown');
  const assumed=X.compare(f.report,execution,rule,{priority:2});
  assert.equal(assumed.manual,true);assert.equal(assumed.results[0].status,'mismatch');
  execution.steps[1].state='failed';
  const failed=X.compare(f.report,execution,rule,{priority:1});
  assert.equal(failed.results[0].status,'unknown');assert.equal(failed.results[2].status,'failed');
  execution.steps[1].state='complete';execution.steps.push({...execution.steps[1]});
  assert.throws(()=>X.compare(f.report,execution,rule),/runMismatch/);
});

test('L4 compares only readable literal inputs and never exports runtime text or script results',async()=>{
  const f=await runFixture(),row=f.records[2],entry=f.actionOperationsReports[row.sys_id];
  row.values=json([{name:'ah_subject',value:'example internal text'},
    {name:'log_message',value:'{{trigger.current.number}}'}]);
  const report=analyze(f.tree,await f.read());
  for(const [raw,status] of [['example internal text','match'],['replaced runtime text','mismatch'],['••••','unknown'],[null,'unknown']]) {
    entry.operationsInput.data.ah_subject={value:raw};
    const {execution}=await f.fetchRun();
    const values=X.compare(report,execution,null).results.filter(i=>i.field);
    assert.deepEqual(values,[{step:'node-inner',field:'ah_subject',status}]);
    assert.doesNotMatch(json(execution),/example internal|replaced runtime|@/);
  }
});

test('L4 snapshot IDs require a unique mapped UI identity, never a similar label or position',async()=>{
  const f=await runFixture();
  const key=f.records[2].sys_id;
  f.actionOperationsReports.snapshot=f.actionOperationsReports[key];delete f.actionOperationsReports[key];
  let execution=(await f.fetchRun()).execution;
  assert.equal(X.compare(f.report,execution,null).extra,1);
  f.result.flow={actionInstances:[{id:'snapshot',uiId:'inner'}]};
  execution=(await f.fetchRun()).execution;
  assert.equal(X.compare(f.report,execution,null).extra,0);
  assert(X.compare(f.report,execution,null).results.every(r=>r.status==='match'));
  f.result.flowContext.flowId='9'.repeat(32);
  assert.ok((await f.fetchRun()).error);
});

test('Only a matching immutable snapshot can map approval output conditions to their source',async()=>{
  const f=await runFixture(),snapshot='e'.repeat(32),producer='8'.repeat(32);
  const condition={name:'condition',value:'{{'+producer+'.approval_state}}=approved'};
  const report=f.result.flowReport;
  report.flowId=snapshot;
  delete report.flowLogicOperationsReports;
  f.result.flow={id:snapshot,actionInstances:[{id:producer,uiUniqueIdentifier:'ask'}],
    flowLogicInstances:[{id:f.records[1].sys_id,uiUniqueIdentifier:'if',inputs:[condition]}]};
  const read=async()=> (await f.fetchRun()).execution.steps.find(step=>step.ui==='if')?.conditions;
  assert.deepEqual(await read(),[{source:'ask',field:'approval_state',op:'=',value:'approved'}]);
  f.result.flow.id='f'.repeat(32);
  assert.ok((await f.fetchRun()).error);
});

const routingGoal=manualMail(1,'fallback',true);

test('PDI Studio joins mixed operations to immutable UI identifiers and retains proof boundaries',async()=>{
  const f=await runFixture(),snapshot='e'.repeat(32),logicId='7'.repeat(32),actionId='8'.repeat(32);
  const report=f.result.flowReport,ops=report.actionOperationsReports;
  delete report.flowLogicOperationsReports;
  report.flowId=snapshot;
  report.operationsInput.data.current={value:account};
  const guard={name:'condition',value:'{{Created_1.current.priority}}=1'};
  const to={name:'ah_to',value:'{{Created_1.current.assigned_to.email}}'};
  const subject={name:'ah_subject',value:'QA synthetic title'};
  f.records[2].values=json([to,subject]);
  const saved=analyze(f.tree,await f.read());
  f.result.flow={id:snapshot,
    actionInstances:[{id:actionId,uiUniqueIdentifier:'inner',inputs:[to,subject]}],
    flowLogicInstances:[{id:logicId,uiUniqueIdentifier:'if',inputs:[guard]}]};
  const condition={displayValue:'1 - Critical=1',evaluated:true};
  ops[logicId]={instanceReference:logicId,operationsCore:{state:'COMPLETE',error:'evaluated'},
    operationsInput:{data:{condition}}};
  ops[actionId]=ops[f.records[2].sys_id];delete ops[f.records[2].sys_id];
  const literal={value:subject.value,displayValue:subject.value,inputUsed:false};
  ops[actionId].operationsInput.data.ah_subject=literal;
  const read=async()=> (await f.fetchRun()).execution;
  const execution=await read(),check=X.compare(saved,execution,routingGoal);
  assert.equal(check.extra,0);assert.equal(check.unverified,0);assert.equal(check.derived,true);
  assert.deepEqual(check.facts,{priority:1});
  assert.equal(check.results.find(r=>r.field==='ah_subject').status,'match');
  assert.equal(check.results.find(r=>r.route).route,'assigned');
  assert.equal(check.results[0].status,'unknown');
  assert.doesNotMatch(json(execution),/synthetic title|tester@|Critical/);
  literal.displayValue='other';
  assert.equal(X.compare(saved,await read()).results.find(r=>r.field==='ah_subject').status,'unknown');
  condition.evaluated=false;
  assert.ok((await f.fetchRun()).error);
  condition.displayValue='2 - High=1';
  delete ops[actionId];
  const skipped=X.compare(saved,await read());
  assert.equal(skipped.facts.priority,2);
  assert.equal(skipped.results.find(r=>r.seen==='unreported').status,'unknown');
  guard.value='{{Created_1.current.priority}}=4';
  const executionCopy=await read();
  assert.throws(()=>X.compare(saved,executionCopy),/runConditionChanged/);
  ops[logicId].instanceReference=actionId;
  assert.ok((await f.fetchRun()).error);
});

test('Only a simple evaluated reference test supplies a missing historical role',async()=>{
  const f=await runFixture(),id=f.records[1].sys_id,report=f.result.flowReport;
  report.operationsInput.data.current={value:account};
  report.flowId='e'.repeat(32);
  const input={name:'condition',value:'{{trigger.current.assigned_to}}ISNOTEMPTY'};
  f.records[1].condition=input.value;
  const saved=analyze(f.tree,await f.read());
  f.result.flow={id:report.flowId,flowLogicInstances:[{id,uiUniqueIdentifier:'if',inputs:[input]}]};
  report.flowLogicOperationsReports[id].operationsInput.data.condition={evaluated:false};
  const read=async()=>X.compare(saved,(await f.fetchRun()).execution);
  assert.equal((await read()).facts.assigned_to,false);
  report.operationsInput.data.current={value:{assigned_to:account}};
  await assert.rejects(read(),/runMismatch/);
  input.scriptActive=true;assert.equal((await read()).unverified,1);
});
test('Goal interpretation rejects legacy partial responses, invented keys and ambiguous output',()=>{
  const C=globalThis.flokyContract;
  const ir=require('./verification-fixtures.cjs').incident();
  assert.deepEqual(C.parse(json(ir)),ir);
  for(const bad of [{...routingGoal,status:'ok'},{...ir,query:'active=true'},{...ir,status:'needs_clarification'},
      {...ir,script:'do something'},{...ir,context:{table:'invented'}}]) assert.throws(()=>C.parse(json(bad)));
  assert.throws(()=>C.parse('not json'));
});

test('Current Incident lookup rechecks the saved trigger, reduces PII and distinguishes unknown from empty',async()=>{
  const f=fixture(),{account,trigger}=await f.read();
  const lookup=(overrides={})=>f.read('reviewIncidents',{account,trigger:trigger.digest,number:'INC0000001',
    priority:1,audience:'fallback',...overrides});
  let data={number:'INC0000001',priority:'1',assigned_to:'',assignment_group:'1'.repeat(32),
    'assignment_group.manager':'2'.repeat(32),'assignment_group.manager.email':'manager@example.invalid',short_description:'sensitive'};
  f.tables.incident=p=>{
    assert.equal(p.get('sysparm_query'),'number=INC0000001^ORDERBYDESCsys_updated_on');
    assert(!p.get('sysparm_fields').includes('short_description'));
    return [data];
  };
  const result=await lookup();
  assert.deepEqual(result.samples,[{number:'INC0000001',facts:{priority:1,assigned_to:false,
    assignment_group:true,'assignment_group.manager':true},contact:'present'}]);
  assert.doesNotMatch(json(result),/@|sensitive|1111111111|2222222222|session header/);
  data.assigned_to='3'.repeat(32);data['assigned_to.email']='';
  const empty=(await lookup()).samples[0];
  assert.equal(empty.contact,'empty');assert.equal(P.expected(routingGoal,empty.facts),'assigned');
  delete data['assigned_to.email'];assert.equal((await lookup()).samples[0].contact,'unknown');
  delete data.assigned_to;assert.equal(P.expected(routingGoal,(await lookup()).samples[0].facts),null);
  data.assigned_to='';delete data['assignment_group.manager'];
  assert.equal(P.expected(routingGoal,(await lookup()).samples[0].facts),null);
  data.assignment_group='';
  assert.equal(P.expected(routingGoal,(await lookup()).samples[0].facts),'unavailable');
  data.number='INC0000099';assert.ok((await lookup()).error);
  const count=f.requests.filter(t=>t==='incident').length;
  for(const bad of [{account:'other'},{trigger:'other'},{number:'INC0000001^ORactive=true'},{priority:10},{audience:'caller'}])
    assert.ok((await lookup(bad)).error);
  f.trigger.trigger_inputs=json([{name:'table',value:'task'}]);assert.ok((await lookup()).error);
  assert.equal(f.requests.filter(t=>t==='incident').length,count);
});

test('Incident sampling uses at most five narrow GETs, handles denied reads and account switches',async()=>{
  const f=fixture(),{account,trigger}=await f.read();
  const lookup=()=>f.read('reviewIncidents',{account,trigger:trigger.digest,number:'',priority:1,audience:'fallback'});
  const filters=[];
  f.tables.incident=p=>{
    assert.equal(p.get('sysparm_limit'),'1');filters.push(p.get('sysparm_query'));return [];
  };
  assert.deepEqual(await lookup(),{samples:[]});assert.equal(filters.length,5);
  assert.match(filters[1],/^priority=1\^assigned_toISEMPTY\^assignment_group.managerISNOTEMPTY/);
  assert.match(filters[4],/^priority!=1/);
  delete f.tables.incident;assert.ok((await lookup()).error);
  f.tables.incident=()=>{f.window.g_user.userID='d'.repeat(32);return [];};
  assert.ok((await lookup()).error);
});

test('L2 and L4 accept the manager reference, never infer it from group presence, and reject stale execution guards',async()=>{
  const f=await runFixture(),key=f.records[1].sys_id;
  f.records[1].condition='{{Created_1.current.assignment_group.manager}}ISNOTEMPTY';
  const managed=analyze(f.tree,await f.read());
  assert.equal(managed.paths.byId.get('if').tests[0].field,'assignment_group.manager');
  const data=f.result.flowReport.operationsInput.data;
  data['current.assignment_group']={value:account};
  assert.equal((await f.fetchRun()).execution.facts['assignment_group.manager'],undefined);
  data['current.assignment_group.manager']={value:'4'.repeat(32)};
  assert.equal((await f.fetchRun()).execution.facts['assignment_group.manager'],true);
  const configured=f.result.flowReport.flowLogicOperationsReports[key].operationsInput.data.condition;
  configured.configurationValue='Trigger - Record Created➛...➛Priority&#x3D;4';
  configured.value='4 - Low=4';
  const old=(await f.fetchRun()).execution;
  assert.throws(()=>X.compare(f.report,old,null),/runConditionChanged/);
  delete configured.configurationValue;
  const unknown=X.compare(f.report,(await f.fetchRun()).execution,null);
  assert.equal(unknown.unverified,1);assert(!unknown.results.some(r=>r.status==='match'));
});

// Sanitized observations from the new inactive PDI flow. The Studio UI was
// observed directly. The API envelope and step identities below are synthetic.
test('PDI replay of nine routing tests distinguishes missing mail from successful log steps and detects the old P4 guard',()=>{
  const model=p=>design([gate('p',p),
    {id:'a',parent:'p',kind:'if',when:[condition('assigned_to',true)]},
    {id:'userLog',parent:'a',effect:'log'},
    {id:'g',parent:'p',kind:'elseif',when:[condition('assignment_group.manager',true)]},
    {id:'managerLog',parent:'g',effect:'log'},{id:'always',effect:'log'}]);
  const goal=routingGoal;
  const cases=[
    [1,1,1,false,false,false,'001'],[1,1,1,true,true,undefined,'101'],
    [1,1,1,false,true,false,'001'],[1,1,1,false,true,false,'001'],[1,1,2,undefined,undefined,undefined,'001'],
    [4,4,4,false,true,true,'011'],[1,4,4,false,true,true,'011'],[1,1,4,false,true,true,'001'],[1,1,1,true,true,undefined,'101']
  ];
  for(const [saved,used,priority,assigned_to,assignment_group,manager,actual] of cases) {
    const report=model(saved),run=model(used),facts={priority,assigned_to,assignment_group,'assignment_group.manager':manager};
    const order=['userLog','managerLog','always'];
    const execution={account,flow,state:'complete',created,facts,steps:run.paths.items.map(row=>({
      type:row.type,key:row.record,conditions:row.tests,state:actual[order.indexOf(row.id)]==='1'?'complete':'skipped'
    }))};
    if(saved!==used) {assert.throws(()=>X.compare(report,execution,goal),/runConditionChanged/);continue;}
    assert.equal(report.issues.length,0);
    const check=X.compare(report,execution,goal);
    assert(check.results.filter(r=>!r.target).every(r=>r.status==='match'));
    assert.equal(check.results.find(r=>r.target==='log').status,'match');
    if(priority===1 && assigned_to) assert.equal(P.assess(report.paths,goal,[facts])[0].status,'missing');
  }
});

test('Trigger filters also constrain common logging and unknown filters never prove success',async()=>{
  const f=fixture();
  for(const [raw,want] of [['',P.YES],['^EQ',P.YES],[' ^EQ ',P.YES],['priority=1^EQ',P.NO],
    ['priority=1',P.NO],['priority=1^ORactive=true',P.MAY],['^EQ^EQ',P.MAY]]) {
    f.trigger.trigger_inputs=json([{name:'table',value:'incident'},{name:'conditions',value:raw}]);
    const report=analyze(f.tree,await f.read());
    assert.equal(P.evaluate(report.paths,{priority:2})[3],want);
    assert.equal(P.evaluate(report.paths,{priority:1})[3],want===P.MAY?P.MAY:P.YES);
  }
});
test('Dictionary resolution is bounded by the confirmed goal and detects custom references and ACL gaps',async()=>{
  const fields={priority:'integer',assigned_to:'sys_user',email:'email',assignment_group:'sys_user_group',manager:'sys_user'};
  const asked=[];
  const read=async({dictionary:{table,field}})=>{
    asked.push(table+'.'+field);
    const kind=fields[field];
    return !kind?{error:'incomplete'}:{field:{name:field,type:kind.startsWith('sys_')?'reference':kind,table:kind}};
  };
  assert.equal(await P.checkFields('any',read),'verified');assert.deepEqual(asked,['incident.priority']);
  assert.equal(await P.checkFields('fallback',read),'verified');assert.equal(asked.length,6);
  fields.manager='sys_user_group';assert.equal(await P.checkFields('fallback',read),'mismatch');
  delete fields.manager;assert.equal(await P.checkFields('fallback',read),'unknown');
});
test('L4 falls back to an identified execution snapshot and refuses the mutable draft as proof',async()=>{
  const f=await runFixture(),snapshot='e'.repeat(32);
  delete f.result.flowReport.flowLogicOperationsReports;
  f.result.flow={id:snapshot};f.result.flowReport.flowId=snapshot;
  const row={flow:snapshot,sys_id:'7'.repeat(32),ui_id:'if',values:'[]',condition:'{{trigger.current.priority}}=4'};
  f.tables.snapshot=[row];
  const read=async()=>X.compare(f.report,(await f.fetchRun()).execution,null);
  await assert.rejects(read(),/runConditionChanged/);
  row.condition='{{trigger.current.priority}}=1';assert.equal((await read()).unverified,0);
  f.result.flow.id=flow;f.result.flowReport.flowId=flow;assert.equal((await read()).unverified,1);
});

test('Independent manager and assignee branches expose unintended dual delivery even when both references exist',()=>{
  const model=design([gate('p',1),{id:'assigned',parent:'p',kind:'if',when:[condition('assigned_to',true)]},
    mail('first','assigned'),{id:'managed',parent:'p',kind:'if',when:[condition('assignment_group.manager',true)]},
    mail('second','managed','assignment_group.manager')]).paths;
  const rows=P.assess(model,routingGoal);
  assert(rows.some(r=>r.status==='mismatch' && r.step==='node-second' && r.facts.priority===1 &&
    r.facts.assigned_to && r.facts['assignment_group.manager']));
  assert(!rows.some(r=>!r.facts.assignment_group && r.facts['assignment_group.manager']));
});

test('Only isolated numeric dot walks yield local map comparisons',async()=>{
  for(const [condition,op] of [['{{first.task.state}}!=3','!='],['{{first.task.state}}=3^EQ','='],
    ['{{first.task.state}}!=3^OR{{first.task.state}}=4',undefined],['{{first.other.level}}!=42','!=']]){
    const f=fixture();f.records[1].condition=condition;
    const result=await f.read();
    const test=result.steps[1].inputs[0]?.mapTests?.[0];
    assert.equal(test?.op,op,condition);
    if(test)assert.equal(test.value,condition.includes('42')?42:3);
  }
});


test('Read-only review parses compound ordinals only for the actual child of a parallel lane',async()=>{
  const f=fixture();
  const [outer,lane,child,last]=f.records;
  const logicDefinition=lane.logic_definition;
  for(const row of [outer,lane]){
    row.sys_class_name=logic;
    row.logic_definition=logicDefinition;
    delete row.action_type;
  }
  f.tables[logic]=[outer,lane];
  f.tables[action]=[child,last];
  lane.parent_ui_id=outer.ui_id;
  child.order='2➛3';
  f.tree[2].kind='parallel';
  f.tree[3].kind='logic';
  f.tree[3].parent=f.tree[2].id;
  const saved=await f.read(),{analyzeMap}=globalThis.flokyFlowReview;
  assert.deepEqual(saved.steps.map(s=>s.order),[1,2,3,4]);
  assert.equal(saved.steps[2].laneOrder,2);
  assert.equal(analyzeMap(f.tree,saved).rows.get(child.ui_id).step.number,3);
  // Earlier renderers showed the leading number on both cards.
  f.tree[4].number=2;
  assert.equal(analyzeMap(f.tree,saved).rows.get(child.ui_id).step.number,3);
  assert.equal(f.tree[4].number,2);
  assert.throws(()=>analyze(f.tree,saved),/reviewMismatch/);
  for(const patch of [{laneOrder:1},{parent:outer.ui_id},{id:'different'},{order:7}]){
    const copy=structuredClone(saved);
    Object.assign(copy.steps[2],patch);
    assert.throws(()=>analyzeMap(f.tree,copy),/reviewMismatch/);
  }
  f.tree[2].kind='if';
  assert.throws(()=>analyzeMap(f.tree,saved),/reviewMismatch/);
  child.order='2➛3 extra';
  assert.equal((await f.read()).reason,'reviewUnsupported');
  f.location.href+='?changed=1';
  assert.equal((await f.read()).reason,'reviewChangedDocument');
});
