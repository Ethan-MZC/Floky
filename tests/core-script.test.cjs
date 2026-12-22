const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['core-model','core-planner','core-bindings','core-fields','core-registry','core-goals','core-script',
  'core-execution','studio-core','action-catalog','flow-context']) require('../extension/'+file+'.js');
const C=globalThis.flokyCore,S=globalThis.flokyStudioCore;
const permission={permission:true,scope:'QA',adapter:true,key:'scope'};
const goal={kind:'notification_subject',fallback:'요약 없음',policy:'auto'};
const code='return fd_data._2__look_up_record.record.number;';
function fixture(script) {
  const lookup=id=>C.includeRecord({kind:'action',instance:id,id,scriptName:'look_up_record',name:'Look Up Record',
    digest:id,spoke:'Global',incidentRecord:true,outputs:[]});
  const flow=C.model({flow:'demo',editable:true,complete:true,steps:[
    C.includeRecord({id:'t',kind:'trigger',name:'Incident Created',outputs:[]}),
    lookup('first'),lookup('second'),
    {kind:'if',instance:'gate',id:'gate',name:'If',digest:'gate',condition:{source:'second',output:'Record.assigned_to',operator:'not_empty'}},
    {kind:'action',instance:'send',id:'send',name:'Notify',parent:'gate',digest:'send',shellDigest:'shell',
      flowValues:{subject:{kind:'literal',returnType:'string',scriptable:true,empty:true,fingerprint:'empty'}}}]});
  if(script) C.attachValues(flow,[{},{},{},{flowValues:[{name:'subject',type:'string',fingerprint:'hash',kind:'inline_script',code:script}]}]);
  return flow;
}
const simulate=(flow,op)=>C.simulate(flow,{revision:1,operations:[op]});
test('parse static members in a restricted AST, ignoring strings and comments and binding the second instance',()=>{
  const flow=fixture('/* fd_data._9__x.a */ var n=fd_data._2__look_up_record.record.number;\n'+
    ' // fd_data._1__look_up_record.record.number\nreturn "fd_data.trigger.current.number" + n;');
  const v=flow.steps.at(-1).flowValues.subject;
  assert.deepEqual(v.dependencies,[{kind:'action',source:'second',output:'Record.number',ordinal:2}]);
  assert.equal(v.resolved,true);
  assert.equal(C.diff(flow,C.rebuild(flow)).length,0);
  assert(!JSON.stringify(flow).includes('/*'));
  assert.equal(C.analyze(flow,'send','return fd_data.trigger.current.number;','string').refs[0].source,'t');
  for(const key of ['subflow_inputs','action_inputs','flow_var']) {
    const data=structuredClone(flow);
    data[key==='flow_var'?'variables':key]=[{name:'field',type:'string'}];
    data.steps.at(-1).reads=['field'];
    assert.equal(C.analyze(data,'send','return fd_data.'+key+'.field;','string').refs[0].kind,key);
  }
});
test('unknown access, hidden calls, dynamic keys, automatic semicolon insertion, invalid outputs and return types block writes',()=>{
  const step={type:'insert_branch',ref:'urgent',logic:'if',condition:{field:'priority',operator:'equals',value:'1'}};
  for(const body of ['return fd_data[s];','return fd_data._1__unknown.record.number;','return fd_data._1__look_up_record.record.missing;',
    'return\n"fallback";','return request();','return "x"; doSomething();','return true ? "abc" : 1;','return 1;',
    'return \x60fd_data.\x60;','return fd_data.trigger.current.number.toString();']) {
    const flow=fixture(body);
    assert.equal(flow.steps.at(-1).editable,false,body);
    assert.throws(()=>simulate(flow,step),/script_unresolved|return_type/);
  }
  const flow=fixture(code);
  flow.steps[2].parent='gate';flow.steps.at(-1).parent=null;
  assert.throws(()=>simulate(flow,step),/dependency/);
});
test('renumbering or wrapping a script producer is refused before writes, safe tail and consumer-only edits preserve identity',()=>{
  const flow=fixture(code);
  const op={type:'insert',kind:'action',name:'Log',ref:'audit'};
  assert.throws(()=>simulate(flow,{...op,after:'first'}),/script_renumber/);
  const condition={field:'priority',operator:'equals',value:'1'};
  assert.throws(()=>S.compile(flow,[{type:'wrap_steps',targets:['second'],ref:'urgent',condition}]),/script_renumber/);
  const wrapped=S.compile(flow,[{type:'wrap_steps',targets:['send'],ref:'urgent',condition}]).after;
  for(const next of [wrapped,simulate(flow,op).after]) {
    const subject=next.steps.find(s=>s.id==='send').flowValues.subject;
    assert.equal(subject.dependencies[0].source,'second');assert.equal(subject.fingerprint,'hash');
  }
});
test('typed expressions encode literals as data and use null or empty fallback only',()=>{
  const flow=fixture();
  const pill=output=>({kind:'pill',source:'second',output:'Record.'+output});
  const literal=value=>({kind:'literal',value});
  const expr=(operation,...args)=>({kind:'expression',operation,arguments:args,returnType:'string'});
  for(const fallback of ['요약 없음','"quoted"','"); dangerous(); //']) {
    const ast=expr('concat',pill('number'),literal(' · '),expr('ifEmpty',pill('short_description'),literal(fallback)));
    const result=C.expression(flow,'send',ast);
    assert(result.code.includes(JSON.stringify(fallback)));
    for(const summary of ['ok',null,'',' ','"x"']) {
      const values={second:{'Record.number':'INC001','Record.short_description':summary}};
      assert.equal(result.evaluate(values),'INC001 · '+(summary===null || summary===''?fallback:summary));
    }
    for(const patch of [{operation:'fetch'},{returnType:'reference'},{code:'return 1'},{arguments:[pill('assigned_to'),literal('x')]}])
      assert.throws(()=>C.expression(flow,'send',{...ast,...patch}));
  }
});
test('moving a script source is blocked, inserting a log before a plain pill preserves its instance',()=>{
  const flow=fixture(),ref='action-'+crypto.randomUUID();
  flow.catalog={[ref]:{key:'a'.repeat(32),name:'Log',spoke:'Global',fields:[],outputs:[],complete:true}};
  const log={type:'insert',kind:'action',ref:'audit',name:'Log',action_ref:ref,after:'first'};
  flow.steps.at(-1).pills=[{source:'second',output:'Record.number',input:'subject'}];
  const result=S.compile(flow,[log]);
  assert.equal(result.commands[0].next,'second');
  assert.equal(result.after.steps.at(-1).pills[0].source,'second');
  const scripted=fixture(code);
  scripted.catalog=flow.catalog;
  assert.throws(()=>S.compile(scripted,[log]),/script_renumber/);
  assert.throws(()=>S.compile(scripted,[{type:'move',target:'second',parent:'gate'}]),/script_renumber|dependency/);
});
test('strategy keeps one equivalent route, native-only still works, missing permission or code drift blocks the review',()=>{
  const request={trigger:'t',count:1,source:'second',empty:'null or empty',timing:'gate',effects:[],returnType:'string'};
  const candidates=['inline_script','subflow','custom_action','transform','pill'].map(kind=>({...request,kind,available:true,verified:true}));
  candidates.at(-1).empty='empty';
  assert.equal(C.strategy(request,candidates).kind,'transform');
  candidates.at(-2).effects=['write'];
  assert.equal(C.strategy(request,candidates).kind,'custom_action');
  assert.equal(C.strategy(request,candidates.slice(0,1),'native_only'),null);
  const flow=fixture(),plan=C.subjectPlan(flow,'session','send',goal,permission);
  assert(C.verifySubject(plan,permission));
  assert(!C.verifySubject(plan,{...permission,permission:false}));
  assert(!C.verifySubject(plan,{...permission,scope:'other'}));
  plan.commands[0].edit.value='return "changed";';
  assert(!C.verifySubject(plan,permission));
  assert.throws(()=>C.subjectPlan(flow,'session','send',{...goal,policy:'native_only'},permission),/script_permission/);
  for(const p of [{},{...permission,permission:false},{...permission,scope:''},{...permission,adapter:false}]) {
    assert.throws(()=>C.subjectPlan(flow,'session','send',goal,p),/script_permission/);
    const native=C.subjectPlan(flow,'session','send',{kind:goal.kind,policy:'native_only'},p);
    assert.equal(native.commands[0].edit.value,'{{second.Record.number}}');
  }
});
test('saved V2 script retains a fingerprint, original mode and dependencies without including source text in MCP',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('../extension/subflow-reader.js'),'utf8');
  const flow='a'.repeat(32);
  const row=(label,id,order,list)=>({ui_id:id,flow,order,parent_ui_id:'',sys_class_name:'sys_hub_action_instance_v2',
    action_type_parent:{value:'d'.repeat(32),display_value:label},values:JSON.stringify(list)});
  const lookup={name:'table',value:'incident',parameter:{type:'table_name'}};
  const script={name:'subject',scriptActive:true,script:code,parameter:{type:'string'}};
  const rows=[row('Look Up Record','first',1,[lookup]),row('Look Up Record','second',2,[lookup]),row('Notify','send',3,[script])];
  for(const r of rows.slice(0,2)) r['action_type_parent.internal_name']='look_up_record';
  const read=require('node:vm').runInNewContext(source+'\nreadSubflow',{
    window:{},location:{origin:'https://example.invalid'},URLSearchParams,AbortSignal,crypto,TextEncoder,
    fetch:async()=>({ok:true,json:async()=>({result:rows})})});
  const expected={index:2,values:[{field:'subject',type:'inline_script',value:code}]};
  const saved=await read(flow,'core',expected);
  assert.equal(saved.steps[2].matchesInputs,true);
  const nodes=['Incident Created','Look Up Record','Look Up Record','Notify'].map((name,i)=>({
    id:'fk-step-'+(i+1),name,kind:i?'action':'trigger',instance:rows[i-1]?.ui_id,number:i,parent:null,spoke:'Global',mounted:true}));
  const joined=S.join({steps:nodes,revision:1},nodes,saved);
  const subject=joined.steps.at(-1).flowValues.subject;
  assert.equal(subject.dependencies[0].source,'fk-step-3');
  assert.equal(subject.mode,'script');
  assert(!JSON.stringify(joined).includes('fd_data'));
  assert(!JSON.stringify(globalThis.flokyMcpView(joined,'outline')).includes('fd_data'));
  assert.deepEqual(C.diff(joined,C.rebuild(joined)),[]);
  for(const change of [{scriptActive:false},{script:code+' '},{script:code.replace('_2','_1')}]) {
    rows[2].values=JSON.stringify([{...script,...change}]);
    const next=await read(flow,'core',expected);
    assert(!next.steps[2].matchesInputs);
    assert.notEqual(next.steps[2].digest,saved.steps[2].digest);
  }
});
