const test=require('node:test'),assert=require('node:assert/strict');
require('../extension/core-model.js');
require('../extension/core-planner.js');
require('../extension/core-routes.js');
require('../extension/core-fields.js');
require('../extension/core-bindings.js');
require('../extension/core-execution.js');
require('../extension/core-registry.js');
require('../extension/core-script.js');
require('../extension/core-goals.js');
require('../extension/core-recovery.js');
require('../extension/studio-core.js');
require('../extension/action-catalog.js');
const core=globalThis.flokyCore;
const condition={field:'priority',operator:'equals',value:'2'};
const plan=[
  {type:'insert_branch',after:'gate',logic:'else_if',ref:'high',condition},
  {type:'move',target:'log2',parent:'high'},
  {type:'insert',kind:'end_flow',ref:'end',parent:'high',position:'last'}
];
const fixture=(extra=[])=>core.model({revision:12,editable:true,complete:true,steps:[
  {id:'t',kind:'trigger',name:'Incident Created'},
  {id:'gate',kind:'if',name:'If'},
  {id:'log1',name:'Log',kind:'action',parent:'gate',inputs:{text:'one'}},
  {id:'log2',name:'Log',kind:'action',parent:'gate',inputs:{text:'two'},pills:[{source:'t',output:'record'}]},
  ...extra
]});
const run=(ops,flow=fixture())=>core.simulate(flow,{revision:12,operations:ops});
const compare=(flow,operations,comparison,revision=flow.revision)=>
  core.comparePlans(flow,{revision,operations,comparison},globalThis.flokyStudioCore.compile);
const priority={mode:'priority',priority:1};
function catalogPlan() {
  const flow=fixture(),action_ref='action-'+crypto.randomUUID();
  flow.catalog={[action_ref]:{name:'Format',spoke:'QA',key:'e'.repeat(32),
    fields:[{name:'body',required:true,type:'string'}],complete:true,outputs:[]}};
  const add={type:'insert',kind:'action',ref:'route',name:'Format',action_ref,inputs:[{field:'body',value:'QA'}]};
  return {flow,add};
}
test('one intent produces two independent plans with explicit selection and limited scope recommended',()=>{
  const {flow,add}=catalogPlan(),copy=structuredClone(flow);
  const result=compare(flow,[add],priority);
  assert.deepEqual(flow,copy);
  assert.equal(result.routes.length,2);
  const summary=core.routeSummary(result);
  assert.equal(summary.recommended,2);assert.equal(summary.reason,'scope');
  assert(!JSON.stringify(summary).includes('QA'));
  assert.deepEqual(summary.routes.map(x=>x.writes),[1,2]);
  const review={before:flow,session:'session',...result};
  for(const bad of [-1,undefined,2,'0']) assert.throws(()=>core.selectRoute(review,bad),/missing_target/);
  const all=core.selectRoute(review,0),restricted=core.selectRoute(review,1);
  assert.equal(all.selected,1);assert.equal(restricted.selected,2);
  assert.deepEqual(all.operations,[add]);assert(!restricted.routes);
  assert.equal(restricted.operations[0].condition.value,'1');
  assert.equal(restricted.operations[1].parent,restricted.operations[0].ref);
  assert.notEqual(restricted.operations[0].ref,add.ref);
  assert.equal(restricted.preview[1].at(-1).depth,1);
  assert.deepEqual(core.previewRows(run(restricted.operations,flow).after).map(r=>r.text),
    restricted.preview[1].map(r=>r.text));
  assert.throws(()=>compare(flow,[add],priority,11),/stale/);
  assert.throws(()=>compare(flow,[{...add,parent:'gate'}],priority),/unsupported_plan/);
  assert.throws(()=>compare(flow,[add],{...priority,priority:6}),/condition/);
  assert.throws(()=>compare(flow,[add],{...priority,approved:true}));
  flow.steps[0].name='Other';assert.throws(()=>compare(flow,[add],priority),/condition/);
});
test('continue and stop differ at the common tail, never suggest a meaningless terminal',()=>{
  const flow=fixture([{id:'tail',kind:'action',name:'Follow up'}]);
  const choice={mode:'continuation',branch:'high'};
  const result=compare(flow,plan.slice(0,2),choice);
  assert.equal(result.reason,'ends');
  const [keep,stop]=result.routes.map(r=>run(r.operations,flow).after);
  assert.deepEqual(core.control(keep).edges.get('log2'),['tail']);
  assert.deepEqual(core.control(stop).edges.get('log2'),['route']);
  assert.deepEqual(core.control(stop).edges.get('route'),[]);
  assert.deepEqual(core.control(stop).edges.get('log1'),['tail']);
  assert.throws(()=>compare(fixture(),plan.slice(0,2),choice),/unsupported_plan/);
  assert.throws(()=>compare(flow,plan,choice),/unsupported_plan/);
});
test('custom outcomes share one baseline, reject invalid routes and equivalent renamed subtrees',()=>{
  const flow=fixture();
  const option=operations=>({mode:'custom',title:'First',impact:'A',
    alternatives:[{title:'Second',impact:'B',operations}]});
  const result=compare(flow,plan,option([{...plan[0],condition:{...condition,value:'3'}},...plan.slice(1)]));
  assert.equal(result.recommended,undefined);
  assert.equal(result.routes[1].preview[1].some(r=>r.text.includes('priority = 3')),true);
  assert.throws(()=>compare(flow,plan,option([{...plan[0],ref:'other'},{...plan[1],parent:'other'},
    {...plan[2],parent:'other',ref:'terminal'}])),/duplicate_route/);
  assert.throws(()=>compare(flow,plan,option([{type:'update',target:'log1',annotation:'hello'}])),/unsupported/);
  assert.throws(()=>compare(flow,plan,{...option(plan),title:'<img>'}));
  assert.throws(()=>compare(flow,plan,option([{...plan[1],target:'missing'}])),/missing_target/);
  const blocked=fixture();blocked.steps[3].pills.push({source:'log1',output:'message'});
  assert.throws(()=>compare(blocked,[plan[0]],option(plan)),/dependency/);
});
test('exact identity, sibling branches, dry run, input and pill preservation',()=>{
  const flow=fixture(),{after,diff}=run(plan,flow);
  assert.deepEqual(flow,fixture());
  assert.deepEqual(after.steps.map(s=>s.id),['t','gate','log1','high','log2','end']);
  assert.deepEqual(after.steps[3].children,['log2','end']);
  assert.deepEqual(after.steps[4].inputs,{text:'two'});
  assert.deepEqual(after.steps[4].pills,flow.steps[3].pills);
  assert.equal(after.revision,13);
  assert.equal(diff.find(d=>d.id==='log2').before.parent,'gate');
  assert.deepEqual(core.control(after).edges.get('gate'),['log1','high']);
  assert.deepEqual(core.control(after).edges.get('log1'),[null]);
});
test('wrap, duplicate, update, else, no hidden mutations',()=>{
  const {after}=run([{type:'wrap_steps',ref:'wrap',targets:['log1','log2'],condition},
    {type:'duplicate',target:'log2',ref:'copy'},{type:'update',target:'copy',annotation:'hello'},
    {type:'insert_branch',logic:'else',ref:'other',after:'wrap'}]);
  assert.deepEqual(after.steps[2].children,['log1','log2','copy']);
  assert.equal(after.steps[5].annotation,'hello');
  assert.deepEqual(after.steps[5].inputs,after.steps[4].inputs);
});
test('fail closed for incomplete reads, stale plans, unsupported and ambiguous targets',()=>{
  for(const [change,error] of [[{complete:false},/incomplete/],[{editable:false},/readonly/],[{revision:13},/stale/]])
    assert.throws(()=>run(plan,{...fixture(),...change}),error);
  for(const op of [{...plan[0],selector:'body'},{type:'remove'}, {...plan[1],target:'Log'}, {...plan[0],ref:'gate'},
    {...plan[0],condition:null},{...plan[2],parent:'log1'},{...plan[0],after:'log1'}]) assert.throws(()=>run([op]));
});
test('reject dangling or branch-local pills, dependency cycles, unreachable continuations',()=>{
  const f=fixture();f.steps[3].pills.push({source:'log1',output:'out'});
  assert.throws(()=>run(plan,f),/dependency/);
  f.steps[2].pills.push({source:'log2',output:'out'});
  assert.throws(()=>run(plan,f),/dependency_cycle/);
  assert.throws(()=>run([{...plan[2],parent:'gate',position:'first'}]),/unreachable/);
  assert.throws(()=>core.tree([{id:'x',kind:'if',parent:'x'}]),/cycle/);
});
test('loop backs and parallel forks are execution edges, not data cycles',()=>{
  const flow=fixture([{id:'each',kind:'for_each'},{id:'exit',kind:'exit_loop',parent:'each'},
    {id:'parallel',kind:'parallel'},{id:'a',kind:'action',parent:'parallel'},{id:'b',kind:'action',parent:'parallel'}]);
  const {edges,unreachable}=core.control(flow);
  assert.deepEqual(unreachable,[]);
  assert.deepEqual(edges.get('exit'),['parallel']);
  assert.deepEqual(edges.get('parallel'),['a','b']);
  assert(!core.dependencies(flow).cycle);
  flow.steps.at(-1).pills.push({source:'a',output:'x'});
  assert.deepEqual(core.dependencies(flow).problems,['b']);
});
test('dynamic fields, literal validation, typed pill binding and missing metadata',()=>{
  const flow=fixture();
  flow.steps[0].outputs=[{name:'priority',type:'choice'}];
  flow.steps[2].schema=[
    {name:'severity',type:'choice',choices:['1','2'],required:true},
    {name:'secret',type:'string'},{name:'code',type:'script'},
    {name:'when',type:'datetime'},{name:'active',type:'boolean'},
    {name:'customer',type:'reference',table:'account'},{name:'cost',type:'number'}
  ];
  const set=(name,v,op='set_value')=>core.field(flow,'log1',name,op,v);
  assert.equal(core.schema(flow.steps[2]).length,5);
  assert.equal(core.catalog(flow,'log').length,2);
  assert.equal(core.pills(flow,'log1')[0].source,'t');
  assert.equal(set('severity','2').steps[2].inputs.severity,'2');
  const batch=run([{type:'set_value',target:'log1',field:'severity',value:'1'},
    {type:'bind_data_pill',target:'log1',field:'severity',value:{source:'t',output:'priority'}}],flow);
  assert.equal(batch.after.steps[2].inputs.severity.source,'t');
  assert.equal(batch.after.revision,13);
  assert.equal(set('severity',{source:'t',output:'priority'},'bind_data_pill').steps[2].pills[0].source,'t');
  assert.equal(set('active',false).steps[2].inputs.active,false);
  assert.equal(set('customer',{table:'account',id:'a'.repeat(32)},'set_reference').steps[2].inputs.customer.table,'account');
  for(const pair of [['severity','3'],['when','2026-02-30T00:00:00Z'],['active','false'],['severity',undefined,'clear_value'],
    ['cost',NaN],['secret','foo'],['code','alert(1)'],['customer',{table:'user',id:'a'.repeat(32)},'set_reference']])
    assert.throws(()=>set(...pair));
});
test('bounded history refuses stale undo and clears redo on edit',()=>{
  const initial=fixture(),history=core.history(initial);
  const updated=history.commit(run(plan,initial));
  assert.throws(()=>history.undo(initial),/stale/);
  const original=history.undo(updated);
  assert.deepEqual(original.steps,initial.steps);
  const restored=history.redo(original);
  assert.deepEqual(restored.steps,updated.steps);
  const again=history.undo(restored);
  const next=history.commit(core.simulate(again,{revision:again.revision,operations:plan}));
  assert.throws(()=>history.redo(next),/empty/);
});
test('independent readback gates every write and detects manual changes',async()=>{
  const studio=globalThis.flokyStudioCore;
  const nodes=fixture().steps.map((s,i)=>({...s,instance:s.id,mounted:true,number:i}));
  const saved={flow:'test',steps:nodes.slice(1).map(s=>({id:s.id,parent:s.parent,type:s.kind==='if'?'logic':'action',
    label:s.name,pills:s.pills.map(p=>({...p,source:'trigger'})),digest:s.id}))};
  const join=()=>studio.join({steps:nodes,revision:12},nodes,saved);
  const before=join(),{commands}=studio.compile(before,plan);
  saved.steps[2].unavailable=true;assert.throws(join,/incomplete/);delete saved.steps[2].unavailable;
  const engine=core.executor(),writes=[];
  const adapter=studio.writer(before,async()=>saved,async op=>{
    writes.push(op.kind);
    if(op.move) {
      const row=saved.steps.splice(2,1)[0];row.parent='new';row.digest='wrong';saved.steps.push(row);
    } else saved.steps.push({id:'new',type:'logic',label:'Else If',digest:'new',priority:'2'});
    return 'created';
  });
  await assert.rejects(engine.execute('x',commands,adapter),/approval/);
  assert.deepEqual(writes,[]);
  const result=await engine.execute('x',commands,adapter,true);
  assert.equal(result.state,'PARTIAL');assert.equal(result.completed,1);
  assert.equal(engine.recover('x').requiresInspection,true);
  assert.deepEqual(await engine.execute('x',commands,adapter,true),result);
  assert.deepEqual(writes,['else_if','action']);
  assert.equal((await engine.execute('y',commands,adapter,true)).state,'CONFLICT');
  assert.deepEqual(writes,['else_if','action']);
  await assert.rejects(engine.execute('x',commands.slice(0,1),adapter,true),/conflict/);
});
test('natural language resolves installed names, ranks scopes, and distinguishes one record from many',()=>{
  const actions=['Look Up Record','Look Up Records','Update Record','Send Email','Create Record','Log'].map(name=>({name,spoke:'Global'}));
  actions.push({name:'Get Container Logs',spoke:'Docker Spoke'},{name:'Send Email',spoke:'Outlook'});
  const best=text=>core.rankActions(text,actions)[0].item;
  assert.equal(best('장애 티켓 한 건을 찾아 줘').name,'Look Up Record');
  assert.equal(best('인시던트 목록을 조회해 줘').name,'Look Up Records');
  assert.equal(best('인시던트를 생성해 줘').name,'Create Record');
  assert.equal(best('Update the incident').name,'Update Record');
  assert.equal(best('도커 컨테이너의 로그를 가져와').name,'Get Container Logs');
  assert.equal(best('Outlook으로 메일을 보내 줘').spoke,'Outlook');
  assert(!core.creationRequest('지금 Flow를 요약해 줘'));
  assert(core.creationRequest('신규 요청을 접수하면 확인 메일을 보내줘'));
});
test('record count is an outcome choice only if both routes exist and scope is unresolved',async()=>{
  const items=['Look Up Record','Look Up Records'].map((name,i)=>({name,key:String(i).repeat(32),spoke:'Global'}));
  const catalog=core.catalogClient(async request=>request.index?{items,next:null}:
    {...items.find(i=>i.key===request.definition),schema:[{name:'short_description',type:'string'}],outputs:[]});
  const choose=text=>catalog.suggest('a',text);
  const ambiguous=await choose('기존 장애 건을 찾아줘');
  assert.equal(ambiguous.decision,'record_count');
  assert(ambiguous.ambiguous);
  assert.equal(ambiguous.candidates[0].fields[0].name,'short_description');
  for(const text of ['기존 장애 한 건만 찾아줘','기존 장애를 모두 찾아줘','find one ticket','find all records'])
    assert.equal((await choose(text)).decision,undefined);
  catalog.reset();items.pop();
  assert.equal((await choose('기존 장애 건을 찾아줘')).decision,undefined);
});
test('resolver scopes candidates, handles ties and never transmits prompt text in metadata requests',async()=>{
  const requests=[],items=['A','B'].map((spoke,i)=>({name:'Send Email',key:String(i).repeat(32),spoke,version:'1'}));
  const catalog=core.catalogClient(async request=>{
    requests.push(request);
    if(request.index) return {items,next:null};
    return {...items.find(i=>i.key===request.definition),schema:[{name:'subject',required:true,type:'string'}],outputs:[]};
  });
  const discovery=await catalog.suggest('a','메일을 보내 줘. 제목은 "Private"');
  assert(discovery.ambiguous);
  assert.equal(discovery.candidates.length,2);
  assert.equal(discovery.candidates[0].fields[0].name,'subject');
  assert(!JSON.stringify(requests).includes('Private'));
  assert(!JSON.stringify(discovery).includes(items[0].key));
  await catalog.suggest('a','send email');
  assert.equal(requests.filter(r=>r.index).length,1);
  catalog.reset();
  await catalog.suggest('b','send email');
  assert.equal(requests.filter(r=>r.index).length,2);
});
test('catalog refs are scoped, stable within a session, and expire on changes or disconnect',async()=>{
  const items=['Team A','Team B'].map((spoke,i)=>({name:'Format',key:String(i).repeat(32),spoke,version:'1'}));
  const catalog=core.catalogClient(async({definition})=>definition ?
    {...items.find(i=>i.key===definition),schema:[],outputs:[]}:{items,next:40});
  const {actions,next}=await catalog.search('a','Format');
  assert.equal(next,40);
  assert.notEqual(actions[0].ref,actions[1].ref);
  assert(!JSON.stringify(actions).includes(items[0].key));
  assert.deepEqual((await catalog.search('a','Format')).actions,actions);
  assert.equal((await catalog.resolve('a',actions[1].ref)).spoke,'Team B');
  await assert.rejects(catalog.resolve('b',actions[1].ref),/stale/);
  items[1].version='2';
  await assert.rejects(catalog.resolve('a',actions[1].ref),/stale/);
  catalog.reset();
  await assert.rejects(catalog.resolve('a',actions[0].ref),/stale/);
});
test('catalog plans fail closed on unknown, sensitive, required, unsupported or repeated inputs',async()=>{
  const ref='action-'+crypto.randomUUID(),flow=fixture();
  const definition={name:'Format',key:'f'.repeat(32),spoke:'Team A',fields:[
    {name:'body',type:'string',required:true},{name:'table',type:'table_name'},
    {name:'number',type:'integer'},{name:'active',type:'boolean'},{name:'values',type:'template_value'}
  ],outputs:[{name:'result',type:'string'}],complete:true};
  flow.catalog={[ref]:definition};
  const op={type:'insert',kind:'action',ref:'new',action_ref:ref,name:'Format',
    inputs:[{field:'body',value:'QA'},{field:'table',value:'incident'}]};
  const invalid=[[],[...op.inputs,op.inputs[0]],...[['missing','x'],['active','false'],['number',2.4],['api_key','x'],
    ['values','x'],['table','incident^NQ'],['body','{{trigger.value}}'],['body','javascript:bad()']].map(([field,value])=>
      [op.inputs[0],{field,value}])];
  for(const inputs of invalid) assert.throws(()=>run([{...op,inputs}],flow));
  assert.throws(()=>run([{...op,name:'Other'}],flow),/identity/);
  assert.throws(()=>run([{...op,selector:'.x'}],flow));
  assert.throws(()=>run([{...op,action_ref:'action-'+crypto.randomUUID()}],flow),/missing_target/);
  const {after}=run([op],flow);
  assert.equal(after.steps.at(-1).outputs[0].name,'result');
  assert.match(core.outline(after),/Team A.*body = "QA"/s);
  const studio=globalThis.flokyStudioCore;
  const {commands}=studio.compile(flow,[op]);
  assert.equal(commands[0].action.values[0].field,'table');
  definition.complete=false;
  assert.throws(()=>run([op],flow),/identity/);
});
function bindingFixture() {
  const studio=globalThis.flokyStudioCore;
  const nodes=[{id:'fk-step-1',kind:'trigger',name:'Incident Created',mounted:true}];
  const flow=studio.join({steps:nodes,revision:12},nodes,{flow:'qa',steps:[]});
  const ref='action-'+crypto.randomUUID(),lookup='action-'+crypto.randomUUID();
  flow.catalog={
    [ref]:{name:'Format',spoke:'QA',key:'a'.repeat(32),complete:true,
      fields:[{name:'text',type:'string',required:true,label:'Message'}],
      outputs:[{name:'result',type:'string',label:'Result'}]},
    [lookup]:{name:'Look Up Record',spoke:'Global',key:'b'.repeat(32),complete:true,outputs:[],
      fields:[{name:'table',type:'table_name',required:true},{name:'conditions',type:'condition'}]}
  };
  const add=(id,value)=>({type:'insert',kind:'action',ref:id,name:'Format',action_ref:ref,inputs:[{field:'text',value}]});
  const find={type:'insert',kind:'action',ref:'lookup',name:'Look Up Record',action_ref:lookup,
    inputs:[{field:'table',value:'incident'}]};
  return {studio,flow,add,find,fields:flow.catalog[ref].fields};
}
test('rank eligible outputs, never guess ties or expose unknown or secret sources',()=>{
  const {flow,fields,add}=bindingFixture();
  flow.steps[0].outputs.push({name:'api_token',type:'string'},{name:'unknown',type:'unknown'});
  assert.deepEqual(core.forInput(flow,fields,{field:'text',query:'신고 번호'}),
    [{source:'fk-step-1',output:'current.number',type:'string'}]);
  assert.equal(core.forInput(flow,fields,{field:'text'}).length,2);
  assert.throws(()=>run([add('x',{auto:true})],flow),/ambiguous_pill/);
  for(const output of ['api_token','unknown','current.assigned_to','not_found'])
    assert.throws(()=>run([add('x',{source:'fk-step-1',output})],flow),/dependency/);
  for(const value of [{auto:false},{auto:true,query:' '},{auto:true,selector:'#x'},
    {source:'fk-step-1',output:'{{trigger.current.number}}'}]) assert.throws(()=>run([add('x',value)],flow));
  const user=[{name:'recipient',type:'reference',table:'sys_user'}];
  assert.equal(core.forInput(flow,user,{field:'recipient',query:'담당자'})[0].output,'current.assigned_to');
  user[0].table='incident';
  assert.deepEqual(core.forInput(flow,user,{field:'recipient'}),[]);
});
test('resolve composed conditions and dependent action inputs before allowing any writes',()=>{
  const {studio,flow,find,add}=bindingFixture();
  const predicate={field:'number',operator:'equals',value:{auto:true,query:'번호'}};
  find.inputs.unshift({field:'conditions',value:predicate});
  const ops=[find,add('consumer',{auto:true,query:'요약',source:'lookup'})];
  const {after}=run(ops,flow);
  assert.deepEqual(after.steps[1].pills,[{input:'conditions',source:'fk-step-1',output:'current.number'}]);
  assert.deepEqual(after.steps[2].inputs.text,{source:'lookup',output:'Record.short_description'});
  assert.match(core.outline(after),/Number = 1 · Incident Created.*Message ← 2 · Look Up Record → Incident Record → Short description/s);
  assert.throws(()=>studio.compile(flow,ops),/unsupported_plan/);
  assert.throws(()=>run([find,add('c',{auto:true,query:'요약'})],flow),/ambiguous_pill/);
  predicate.field='caller_id';
  assert.throws(()=>run(ops,flow),/dependency/);
  predicate.value.query='신고자';
  assert.equal(run(ops,flow).after.steps[1].pills[0].output,'current.caller_id');
  find.inputs[1].value='task';
  assert.throws(()=>run(ops,flow),/invalid_field/);
});
test('simulate a filtered lookup excluding the new incident and route its assignee to a compatible recipient',()=>{
  const {studio,flow,find,add}=bindingFixture();
  const all=[
    {field:'caller_id',operator:'equals',value:{auto:true,query:'신고자'}},
    {field:'active',operator:'equals',value:true},
    {field:'number',operator:'not_equals',value:{auto:true,query:'번호'}}
  ];
  find.inputs.push({field:'conditions',value:{all}});
  const notify=add('notify',{auto:true,source:'lookup',query:'담당자'});
  const definition=flow.catalog[notify.action_ref];
  definition.name=notify.name='Notify';
  definition.fields=[{name:'recipient',required:true,type:'reference',table:'sys_user'}];
  notify.inputs[0].field='recipient';
  const ops=[find,notify],{after}=run(ops,flow);
  assert.deepEqual(after.steps[1].pills.map(p=>p.output),['current.caller_id','current.number']);
  assert.deepEqual(after.steps[2].inputs.recipient,{source:'lookup',output:'Record.assigned_to'});
  assert.match(core.outline(after),/Active = true.*Number ≠ 1 · Incident Created.*Look Up Record → Incident Record → Assigned to/s);
  assert.throws(()=>studio.compile(flow,ops),/unsupported_plan/);
  all.push({...all[1],value:false});
  assert.throws(()=>run(ops,flow),/invalid_field/);
  all.pop();
  all[1].value='true^ORactive=false';
  assert.throws(()=>run(ops,flow));
});
test('resolve new sources by placement and detect equivalent routes even with different temporary refs',()=>{
  const {flow,add}=bindingFixture();
  const a=add('first',{auto:true,query:'number'}),b=add('second',{source:'first',output:'result'});
  const branch={type:'insert_branch',logic:'if',ref:'gate',condition};
  assert.throws(()=>run([branch,{...a,parent:'gate'},b],flow),/dependency/);
  assert.throws(()=>run([a,{...b,position:'first'}],flow),/dependency/);
  assert.throws(()=>run([a,b,branch,{type:'move',target:a.ref,parent:'gate'}],flow),/dependency/);
  assert.throws(()=>compare(flow,[a,b],{mode:'custom',title:'A',impact:'a',alternatives:[
    {title:'B',impact:'b',operations:[{...a,ref:'other'},add('different',{source:'other',output:'result'})]}]}),/duplicate_route/);
  const options=compare(flow,[a,b],priority);
  assert.match(options.routes[1].preview[1].at(-1).text,/Message ← 3 · Format → Result/);
});
test('writer uses independently saved IDs for dependent inserts and stops on a different saved path',async()=>{
  const {studio,flow,add}=bindingFixture();
  const {commands}=studio.compile(flow,[add('first',{auto:true,query:'number'}),add('second',{source:'first',output:'result'})]);
  for(const wrong of [true,false]) {
    const saved={flow:flow.flow,steps:[]},calls=[];
    const adapter=studio.writer(flow,async expected=>{
      if(expected) {
        const value=expected.index?'{{saved-1.result}}':'{{trigger.current.number}}';
        assert.equal(expected.values[0].value,value);
        saved.steps[expected.index].matchesInputs=!(wrong && expected.index);
      }
      return saved;
    },async cmd=>{
      calls.push(cmd.action.values[0]);
      saved.steps.push({id:'saved-'+calls.length,type:'action',definition:'a'.repeat(32),digest:'ok'});
      return 'created';
    });
    const result=await core.executor().execute('test',commands,adapter,true);
    assert.equal(result.state,wrong?'PARTIAL':'COMPLETED');
    assert.deepEqual(calls.map(c=>c.value),['{{trigger.current.number}}','{{saved-1.result}}']);
    assert.deepEqual(calls[0].picker.path,['Incident Record','Number']);
    assert.equal(calls[1].picker.origin,'1 - Format');
  }
});
test('V2 readback requires the exact selected output and recovers typed paths after reopening',async()=>{
  const flow='a'.repeat(32),type='sys_hub_action_instance_v2';
  const row=(id,label,field,value)=>({flow,order:id==='saved_lookup'?1:2,ui_id:id,parent_ui_id:'',
    sys_class_name:type,action_type_parent:{display_value:label,value:'f'.repeat(32)},
    values:JSON.stringify([{name:field,value,parameter:{type:field==='table'?'table_name':'string'}}])});
  const rows=[row('saved_lookup','Look Up Record','table','incident'),
    row('saved_log','Log','log_message','{{saved_lookup.Record.short_description}}')];
  const script=require('node:fs').readFileSync(require.resolve('../extension/subflow-reader.js'),'utf8');
  const read=require('node:vm').runInNewContext(script+'\nreadSubflow',{
    window:{},location:{origin:'https://example.invalid'},URLSearchParams,AbortSignal,crypto,TextEncoder,
    fetch:async()=>({ok:true,json:async()=>({result:rows})})
  });
  const check=value=>read(flow,'core',{index:1,values:[{field:'log_message',type:'string',value}]});
  const saved=await check('{{saved_lookup.Record.short_description}}');
  assert.equal(saved.steps[1].matchesInputs,true);
  for(const bad of ['{{other.Record.short_description}}','{{saved_lookup.Record.number}}'])
    assert.equal((await check(bad)).steps[1].matchesInputs,false);
  const nodes=['Incident Created','Look Up Incident Record where (Caller is Trigger - Record Created)','Log'].map((name,i)=>({
    id:'fk-step-'+(i+1),number:i,instance:rows[i-1]?.ui_id,mounted:true,name,spoke:'Global',
    parent:null,kind:i?'action':'trigger'}));
  const before=globalThis.flokyStudioCore.join({steps:nodes,revision:1},nodes,saved);
  assert.equal(before.steps[1].name,'Look Up Record');
  const result=core.forInput(before,[{name:'message',type:'string'}],{field:'message',query:'요약'});
  assert.equal(result.length,2);
  assert.equal(result[1].output,'Record.short_description');
  assert.equal(result[1].source,'fk-step-2');
});
test('PDI V2 snapshot parent, nested If and Slate email must match the approved lookup',async()=>{
  const flow='a'.repeat(32),snapshot='b'.repeat(32),parent='c'.repeat(32);
  const token='{{row-1.Record.assigned_to.email}}',condition=token+'ISNOTEMPTY';
  const pack=(name,value)=>require('node:zlib').gzipSync(JSON.stringify({inputs:[
    {name,value,scriptActive:false,parameter:{name,type:'string'}}]})).toString('base64');
  const action='sys_hub_action_instance_v2',logic='sys_hub_flow_logic_instance_v2';
  const rows=[{flow,ui_id:'row-1',parent_ui_id:'',order:1,sys_class_name:action,
    action_type:{value:snapshot,display_value:'Look Up Record'},values:pack('table','incident')},
    {flow,ui_id:'row-2',parent_ui_id:'',order:2,sys_class_name:logic,
      logic_definition:{display_value:'If'},values:pack('condition',condition)},
    {flow,ui_id:'row-3',parent_ui_id:'row-2',order:3,sys_class_name:action,
      action_type_parent:{value:'d'.repeat(32),display_value:'Send Email'},values:pack('ah_to',token+' ')}];
  let snapshots=[{sys_id:snapshot,parent_action:parent}];
  const script=require('node:fs').readFileSync(require.resolve('../extension/subflow-reader.js'),'utf8');
  const read=require('node:vm').runInNewContext(script+'\nreadSubflow',{
    window:{},location:{origin:'https://example.invalid'},URLSearchParams,AbortSignal,crypto,TextEncoder,
    TextDecoder,Blob,DecompressionStream,atob,fetch:async input=>{
      const url=new URL(input),table=url.pathname.split('/').at(-1);
      if(table==='sys_hub_action_type_snapshot')
        assert.equal(url.searchParams.get('sysparm_query'),'sys_idIN'+snapshot+'^ORDERBYsys_id');
      return Response.json({result:table==='sys_hub_action_type_snapshot'?snapshots:
        table==='sys_hub_flow_component'?rows:rows.filter(r=>r.sys_class_name===table)});
    }});
  const check=()=>read(flow,'core',{index:2,values:[{field:'ah_to',type:'string',value:token}]});
  const {steps}=await check();
  assert.equal(steps[0].definition,parent);
  assert.deepEqual({...steps[1].guard},{source:'row-1',output:'Record.assigned_to.email',operator:'not_empty'});
  assert.equal(steps[2].matchesInputs,true);
  for(const bad of [token+', other@example.invalid',token+token,'{{trigger.current.assigned_to.email}}']){
    rows[2].values=pack('ah_to',bad);
    assert.equal((await check()).steps[2].matchesInputs,false);
  }
  rows[1].condition=token+'ISEMPTY';
  assert.equal((await check()).steps[1].unavailable,true);
  snapshots.push(snapshots[0]);
  assert.equal((await check()).error,'subflowFailed');
});
test('a new saved action needs both the reviewed definition ID and matching input values',async()=>{
  const studio=globalThis.flokyStudioCore,ref='action-'+crypto.randomUUID(),key='f'.repeat(32);
  const before=core.model({flow:'f',complete:true,editable:true,steps:[{kind:'trigger',name:'Incident Created',id:'t'}],
    catalog:{[ref]:{name:'X',spoke:'Demo',key,fields:[],outputs:[],complete:true}}});
  const {commands}=studio.compile(before,[{type:'insert',kind:'action',name:'X',ref:'new',action_ref:ref}]);
  for(const [definition,matchesInputs,expected] of [[key,false,'UNKNOWN'],['other',true,'UNKNOWN'],[key,true,'COMPLETED']]) {
    let written=false;
    const adapter=studio.writer(before,async()=>({flow:'f',steps:written?[
      {id:'id',type:'action',definition,matchesInputs,digest:'ok'}]:[]}),async()=>{written=true;return 'created';});
    assert.equal((await core.executor().execute('insert',commands,adapter,true)).state,expected);
  }
});
test('failure and uncertain save stop a batch without automatic replay',async()=>{
  for(const [response,state] of [['partial','PARTIAL'],['unavailable','FAILED'],[undefined,'UNKNOWN'],['created','UNKNOWN']]) {
    let count=0;
    const engine=core.executor(),adapter={matches:()=>true,apply:()=>{count++;return response;},read:()=>null,verify:()=>false};
    for(let n=0;n<2;n++) assert.equal((await engine.execute('one',plan,adapter,true)).state,state);
    assert.equal(count,1);
  }
});

test('V2 trigger readback uses compressed trigger_inputs and refuses mismatched or missing inputs',async()=>{
  const flow='a'.repeat(32);
  const data=table=>JSON.stringify([{name:'table',value:table}]);
  const packed=table=>require('node:zlib').gzipSync(data(table)).toString('base64');
  const row={flow,trigger_definition:{value:'record_create',display_value:'Created'},
    trigger_inputs:{value:packed('incident')}};
  const script=require('node:fs').readFileSync(require.resolve('../extension/subflow-reader.js'),'utf8');
  let fields=[];
  const read=require('node:vm').runInNewContext(script+'\nreadSubflow',{
    window:{},location:{origin:'https://example.invalid'},URLSearchParams,AbortSignal,crypto,
    TextEncoder,TextDecoder,atob,Blob,DecompressionStream,
    fetch:async url=>{
      fields=new URL(url).searchParams.get('sysparm_fields').split(',');
      return Response.json({result:[Object.fromEntries(fields.filter(k=>k in row).map(k=>[k,row[k]]))]});
    }
  });
  const saved=await read(flow,'trigger');
  assert.ok(fields.includes('trigger_inputs'));
  assert.equal(saved.trigger.table,'incident');
  assert.ok(saved.trigger.digest);
  row.values=data('incident');
  for(const v of [packed('problem'),'','not gzip']) {
    row.trigger_inputs={value:v};
    assert.equal((await read(flow,'trigger')).error,'subflowFailed');
  }
  delete row.trigger_inputs;
  assert.equal((await read(flow,'trigger')).trigger.digest,saved.trigger.digest);
});
