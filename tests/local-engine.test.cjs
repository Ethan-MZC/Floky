const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['core-model','core-planner','core-routes','core-fields','core-bindings','core-execution',
  'core-registry','core-script','core-goals','core-recovery','action-catalog','studio-core']) require('../extension/'+file+'.js');
const C=globalThis.flokyCore,studio=globalThis.flokyStudioCore;
const field=(name,type,table='',choices=[])=>({name,label:name.replaceAll('_',' '),type,table,choices,required:true});
const fields={caller_id:field('caller_id','reference','sys_user'),number:field('number','string'),
  active:field('active','boolean'),assigned_to:field('assigned_to','reference','sys_user'),
  sys_created_on:field('sys_created_on','glide_date_time'),manager:field('manager','reference','sys_user'),email:field('email','string')};
const dictionary=({dictionary:{table,field}})=>fields[field]?{owner:table,field:fields[field],version:'1'}:{error:'field_missing'};
const session='one',ref=()=>'action-'+crypto.randomUUID();
const goal={kind:'notify_existing',lookup:ref(),notify:ref(),customer:'caller',recipient:'existing_assignee',status:'active',count:'latest'};
async function fixture() {
  const catalog={
    [goal.lookup]:{name:'Look Up Record',spoke:'Global',key:'1'.repeat(32),complete:true,outputs:[field('Record','reference','incident')],
      fields:[field('table','table_name'),field('conditions','condition'),field('order_by','string'),
        field('direction','choice','',['asc','desc']),field('fail_if_not_found','boolean')]},
    [goal.notify]:{name:'Notify user',spoke:'QA',key:'2'.repeat(32),complete:true,outputs:[],fields:[field('recipient','reference','sys_user')]}
  };
  const flow=C.model({flow:'qa',complete:true,editable:true,steps:[{id:'t',kind:'trigger',name:'Incident Created',digest:'trigger-1'}],catalog});
  const operations=C.design(flow,goal);
  C.enrich(flow,await C.registry(dictionary).dictionary(session,[...C.pathsFor([operations]),'sys_created_on']));
  return {flow,operations};
}
test('empty draft is distinct, unchanged rebuild preserves opaque metadata, branches and equal names',()=>{
  const empty=studio.join({steps:[]},[],{flow:'test',steps:[]});
  assert.equal(C.rebuild(empty).steps.length,0);
  assert.throws(()=>studio.join({steps:[]},[],{flow:'test',trigger:{},steps:[]}),/incomplete/);
  const flow=C.model({editable:true,complete:true,steps:[{kind:'trigger',id:'t',name:'Incident Created'},
    {id:'if',kind:'if',instance:'A',condition:{field:'priority',operator:'equals',value:'1'}},
    {id:'one',kind:'action',instance:'B',name:'Log',parent:'if',inputs:{message:'abc'}},
    {id:'two',kind:'action',instance:'C',name:'Log',inputs:{message:'abc'}},
    {id:'extra',kind:'logic',instance:'D',opaque:{nested:[42]}}]});
  const copy=C.rebuild(flow);
  assert.deepEqual(C.diff(flow,copy),[]);
  copy.steps.at(-1).opaque.nested.push(4);
  assert.equal(flow.steps.at(-1).opaque.nested.length,1);
  assert.throws(()=>studio.compile(flow,[{type:'move',target:'two',parent:'if'}]),/unsupported/);
});
test('scoped, bounded dictionary follows only requested references and rejects revoked responses',async()=>{
  const seen=[],r=C.registry(async req=>{seen.push(req.dictionary.table);return dictionary(req);});
  const path='assigned_to.manager.email';
  assert.equal((await r.resolve('instance/A/user','incident',path)).type,'string');
  await r.resolve('instance/A/user','incident',path);
  assert.deepEqual(seen,['incident','sys_user','sys_user']);
  await r.resolve('instance/A/other','incident',path);
  await r.resolve('instance/B/other','incident',path);
  assert.equal(seen.length,9);
  for(const [p,e] of [['assigned_to.manager.manager',/reference_cycle/],['missing',/field_missing/],['a.b.c.d.e',/depth/],
    ['number.email',/invalid_field/]]) await assert.rejects(r.resolve('x','incident',p),e);
  const late=r.resolve('a','incident','assigned_to');
  r.reset();await assert.rejects(late,/stale/);
  const {flow}=await fixture();
  C.enrich(flow,await r.dictionary('x',[path]));
  assert.equal(C.forInput(flow,[field('to','string')],{field:'to',query:'email'})[0].output,'current.'+path);
});
test('schema revision, missing permissions and empty search are different results',async()=>{
  const meta={key:'f'.repeat(32),name:'Unseen',spoke:'A',version:'1'};
  let type='string';
  const client=C.catalogClient(async q=>q.definition?{...meta,schema:[field('body',type)],outputs:[field('answer','integer')]}:
    q.query==='denied'?{error:'catalog_denied'}:{items:q.query==='empty'?[]:[meta],next:null});
  await assert.rejects(client.search(session,'denied'),/catalog_denied/);
  assert.equal((await client.search(session,'empty')).actions.length,0);
  const {ref}= (await client.search(session,'Unseen')).actions[0];
  const definition=await client.resolve(session,ref);
  assert.equal(definition.outputs[0].name,'answer');
  assert.equal(C.capabilities(definition).fields[0].required,true);
  type='boolean';
  await assert.rejects(client.resolve(session,ref),/stale/);
  await assert.rejects(client.resolve(session,ref),/stale/);
});
test('business decisions, recipient and sort cannot be silently substituted',async()=>{
  const {flow}=await fixture();
  for(const [patch,error] of [[{customer:'company'},/clarify/],[{status:'pending'},/clarify/],
    [{count:'all'},/duplicate_policy/],[{count:'all',duplicates:'once'},/list_scope/]])
    assert.throws(()=>C.design(flow,{...goal,...patch}),error);
  const defs=flow.catalog;
  defs[goal.notify].fields[0].table='incident';
  assert.throws(()=>C.design(flow,goal),/recipient/);
  defs[goal.notify].fields[0].table='sys_user';
  const input=defs[goal.lookup].fields.pop();
  assert.throws(()=>C.design(flow,goal),/no_match_policy/);
  defs[goal.lookup].fields.push(input);
  defs[goal.lookup].fields.find(f=>f.name==='direction').choices=['asc'];
  assert.throws(()=>C.design(flow,goal),/sort_required/);
});
test('versioned pill candidates distinguish the current assignee from an existing match without changing legacy responses',async()=>{
  const {flow,operations}=await fixture();
  const {after}=studio.compile(flow,operations.slice(0,1));
  const fields=flow.catalog[goal.notify].fields,request={field:'recipient',query:'담당자'};
  assert.deepEqual(C.forInput(after,fields,{...request,engine:2}).map(v=>[v.origin,v.tied]),
    [['trigger',true],['lookup',true]]);
  assert.deepEqual(Object.keys(C.forInput(after,fields,request)[0]),['source','output','type']);
});
function fake(flow) {
  let saved={flow:flow.flow,trigger:{digest:'trigger-1'},steps:[]},seq=0;
  const writes=[];
  async function apply(cmd) {
    writes.push(cmd);
    if(cmd.remove) saved.steps=saved.steps.filter(s=>s.id!==cmd.target);
    else if(cmd.move) saved.steps.find(s=>s.id===cmd.target).parent=cmd.parent;
    else {
      const row={id:'row'+(++seq),parent:cmd.parent,type:cmd.action?'action':'logic',label:cmd.action?.name || 'If',
        digest:'digest'+seq,definition:cmd.action && Object.values(flow.catalog).find(d=>d.name===cmd.action.name).key,
        pills:[],schema:[],values:cmd.action?.values};
      if(cmd.guard) {
        const source=cmd.guard.token.split('.')[0].slice(2);
        row.guard={source,output:cmd.guard.output,operator:cmd.guard.operator};
        row.pills=[{source,output:cmd.guard.output}];
      }
      if(cmd.priority) row.priority=cmd.priority;
      saved.steps.splice(cmd.next?saved.steps.findIndex(s=>s.id===cmd.next):saved.steps.length,0,row);
    }
    return 'created';
  }
  function read(expected) {
    if(expected) {
      const row=saved.steps[expected.index];
      row.matchesInputs=expected.values.every(i=>row.values.find(v=>v.field===i.field)?.value===i.value);
    }
    return structuredClone(saved);
  }
  function reload() {
    const ids=new Map(saved.steps.map((s,i)=>[s.id,'fk-step-'+(i+2)]));
    const nodes=[{id:'fk-step-1',name:'Incident Created',kind:'trigger',mounted:true},
      ...saved.steps.map((s,i)=>({id:ids.get(s.id),instance:s.id,number:i+1,mounted:true,name:s.label,
        kind:s.type==='logic'?'if':'action',parent:ids.get(s.parent) || null,spoke:'Global'}))];
    return studio.join({steps:nodes,revision:2},nodes,read());
  }
  return {apply,read,reload,writes,saved};
}
test('Global lookup uses the native sort controls and only the matched user email for guard and recipient',async()=>{
  const {flow}=await fixture(),lookup=flow.catalog[goal.lookup],mail=flow.catalog[goal.notify];
  lookup.fields=[field('table','table_name'),field('conditions','conditions'),field('sort_column','field_name'),
    field('sort_type','choice'),field('if_multiple_records_are_found_action','choice'),field('__snc_dont_fail_on_error','boolean')];
  mail.name='Send Email';mail.spoke='Global';mail.fields=[field('ah_subject','string'),field('ah_to','string')];
  const request={...goal,inputs:[{field:'ah_subject',value:'QA 1214'}]};
  for(const inputs of [[],[{field:'ah_subject',value:' '}],[...request.inputs,{field:'ah_to',value:'override'}]])
    assert.throws(()=>C.design(flow,{...request,inputs}),/invalid_field/);
  const ops=C.design(flow,request);
  C.enrich(flow,await C.registry(dictionary).dictionary(session,[...C.pathsFor([ops]),'sys_created_on']));
  const mock=fake(flow),adapter=studio.writer(flow,mock.read,mock.apply);
  const {commands}=studio.compile(flow,ops);
  const result=await C.executor().execute('native',commands,adapter,true);
  assert.equal(result.state,'COMPLETED');
  const [first,second,third]=mock.writes;
  assert.deepEqual(Object.fromEntries(first.action.values.map(i=>[i.field,i.value])),{
    table:'incident',conditions:'caller_id={{trigger.current.caller_id}}^active=true^number!={{trigger.current.number}}',
    sort_column:'sys_created_on',sort_type:'sort_desc',if_multiple_records_are_found_action:'use_first_record',
    __snc_dont_fail_on_error:true});
  assert.equal(second.guard.token,'{{row1.Record.assigned_to.email}}');
  assert.equal(second.guard.operator,'not_empty');
  assert.equal(third.parent,'row2');
  assert.equal(third.action.values[0].value,second.guard.token);
  assert.equal(third.action.values[0].picker.type,'email');
  assert.equal(third.action.values[1].value,'QA 1214');
  assert.equal(C.lookupLiteral({...lookup,spoke:'Custom'},lookup.fields[3],'sort_desc'),false);
  assert.equal(C.lookupLiteral(lookup,lookup.fields[3],'sort_asc'),false);
  lookup.fields[3].choices=['sort_asc'];
  assert.throws(()=>C.design(flow,request),/sort_required/);
});
test('review → verified lookup and notification → reopen → approved inverse → redo → wrap only the persisted recipient',async()=>{
  const {flow,operations}=await fixture(),history=C.recovery(),engine=C.executor(),mock=fake(flow);
  const run=async plan=>{
    const commands=plan.commands || studio.compile(plan.before,plan.operations).commands;
    const adapter=studio.writer(plan.before,mock.read,mock.apply),key=crypto.randomUUID();
    await assert.rejects(engine.execute(key,commands,adapter),/approval/);
    const result=await engine.execute(key,commands,adapter,true);
    assert.equal(result.state,'COMPLETED',JSON.stringify(result));
    history.record(plan,commands,adapter.identities());
    return mock.reload();
  };
  const plan={session,before:flow,operations,notifyRef:operations.at(-1).ref};
  const fresh=await run(plan);
  assert.equal(mock.writes[0].action.values[1].value,'caller_id={{trigger.current.caller_id}}^active=true^number!={{trigger.current.number}}');
  assert.equal(mock.writes[1].guard.token,'{{row1.Record.assigned_to}}');
  assert.equal(mock.writes[2].action.values[0].value,'{{row1.Record.assigned_to}}');
  assert.equal(history.last(fresh,session),'fk-step-4');
  assert.throws(()=>history.propose(fresh,'other','undo'),/stale/);
  const changed=structuredClone(fresh);changed.steps[1].digest='manual';
  assert.throws(()=>history.propose(changed,session,'undo'),/stale/);
  const inverse=history.propose(fresh,session,'undo');
  assert.equal(mock.writes.length,3);
  const empty=await run(inverse);
  assert.equal(empty.steps.length,1);
  assert.equal(history.valid(inverse),false);
  const restored=await run(history.propose(empty,session,'redo'));
  assert.equal(mock.writes.at(-1).action.values[0].value,'{{row4.Record.assigned_to}}');
  const ops=C.design(restored,{kind:'urgent_last',priority:1},history.last(restored,session));
  const wrapped=await run({session,before:restored,operations:ops});
  assert.equal(wrapped.steps.at(-1).instance,'row6');
  assert.equal(wrapped.steps.at(-1).parent,wrapped.steps.at(-2).id);
  assert.equal(wrapped.steps[1].parent,null);
  assert.equal(wrapped.steps.at(-2).condition.value,'1');
  const unwrapped=await run(history.propose(wrapped,session,'undo'));
  assert.deepEqual(C.snapshot(unwrapped),C.snapshot(restored));
});
test('mismatched saved condition source halts before the notification',async()=>{
  const {flow,operations}=await fixture(),mock=fake(flow);
  const adapter=studio.writer(flow,mock.read,async cmd=>{
    const result=await mock.apply(cmd);
    if(cmd.guard) mock.saved.steps.at(-1).guard.source='same_name_other_id';
    return result;
  });
  const result=await C.executor().execute('qa',studio.compile(flow,operations).commands,adapter,true);
  assert.equal(result.state,'PARTIAL');assert.equal(result.completed,1);assert.equal(mock.writes.length,2);
});
test('variables, recursive calls and business outcomes preserve branch boundaries',()=>{
  const steps=[{id:'gate',kind:'if',parent:null},{id:'inside',kind:'action',parent:'gate',assign:{n:1}},
    {id:'tail',kind:'action',parent:null,reads:['n']}];
  assert.throws(()=>C.validateVariables([field('n','integer')],steps),/unassigned/);
  steps[2].parent='gate';C.validateVariables([field('n','integer')],steps);
  assert.throws(()=>C.calls('a',new Map([['a',{calls:['b']}],['b',{calls:['a']}]])),/dependency_cycle/);
  const inputs=[{matches:0},{matches:1},{matches:1,assignee:true},{matches:4,assignee:true},{duplicate:true},
    {approval:'rejected'},{error:'permission'},{error:'save'},{error:'lookup'}];
  assert.deepEqual(inputs.map(C.outcome),['no_match','unassigned','one','multiple','duplicate','rejected','permission_denied','save_unknown','execution_error']);
});
test('approval, error and duplicate handling alternatives use typed results and keep common logging outside',async()=>{
  const {flow}=await fixture();
  const ref1=ref(),ref2=ref(),approval={type:'insert',kind:'action',ref:'approval',action_ref:ref1,name:'Approval'};
  const log={type:'insert',kind:'action',ref:'log',action_ref:ref2,name:'Log'};
  const definition={name:'Approval',spoke:'Global',key:'3'.repeat(32),complete:true,fields:[],outputs:[
    field('result','choice','',['approved','rejected','error','success']),field('record','reference','incident')]};
  flow.catalog[ref1]=definition;flow.catalog[ref2]={...definition,key:'4'.repeat(32),name:'Log',outputs:[]};
  for(const when of ['approved','rejected','error','success','missing']) {
    const comparison={mode:'outcome',source:'approval',output:when==='missing'?'record':'result',when};
    const result=C.comparePlans(flow,{revision:1,operations:[approval,log],comparison},studio.compile);
    assert.equal(result.routes[1].operations.at(-1).parent,'route');
    assert.equal(result.routes[0].operations.at(-1).parent,undefined);
  }
  const guard={type:'insert_branch',logic:'if',ref:'urgent',condition:{field:'priority',operator:'equals',value:'1'}};
  const {after}=studio.compile(flow,[guard,{...approval,parent:'urgent'},log]);
  assert.equal(after.steps.at(-1).parent,null);
  assert.deepEqual(C.control(after).edges.get('urgent'),['approval','log']);
});
test('separate operation, expanded command and cross-route definition limits reject excess before execution',async()=>{
  const condition={field:'priority',operator:'equals',value:'1'};
  const {flow}=await fixture();
  const steps=Array.from({length:16},(_,i)=>({kind:'action',name:'Log',id:'l'+i,instance:'saved'+i}));
  const draft=C.model({...flow,steps:[...flow.steps,...steps]});
  const wrap=n=>[{type:'wrap_steps',targets:steps.slice(0,n).map(s=>s.id),condition,ref:'gate'}];
  assert.equal(studio.compile(draft,wrap(15)).commands.length,16);
  assert.throws(()=>studio.compile(draft,wrap(16)),/limit/);
  const operations=Array.from({length:17},(_,i)=>({type:'insert',kind:'action',ref:'n'+i,name:'Log',action_ref:ref()}));
  assert.throws(()=>C.validate(operations.map(({action_ref,...op})=>op)),/limit/);
  assert.throws(()=>C.batches({operations:operations.slice(0,3),comparison:{mode:'custom',title:'A',impact:'a',
    alternatives:[{title:'B',impact:'b',operations:operations.slice(3,5)}]}}),/limit/);
  let writes=0;
  await assert.rejects(C.executor().execute('limit',operations,{apply:()=>writes++},true),/limit/);
  assert.equal(writes,0);
});
