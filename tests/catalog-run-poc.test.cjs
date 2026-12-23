const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {gzipSync}=require('node:zlib');
const code=fs.readFileSync(require.resolve('../scripts/catalog-run-poc.js'),'utf8');
const key=n=>n.toString(16).padStart(32,'0');

function fixture() {
  const origin='https://dev123456.service-now.com';
  const url=origin+'/now/workflow-studio/builder/flow/'+key(1);
  const location={origin,href:url},calls=[];
  const window={g_user:{userID:key(20)},g_ck:'mock-header'};
  const tables={
    sys_hub_flow:[{sys_id:key(1),name:'Floky PDI Mapping 0000',latest_snapshot:key(2),master_snapshot:key(3)}],
    sys_flow_context:[{sys_id:key(4),source_record:key(5),source_table:'sc_req_item',flow:key(1),
      snapshot:key(2),is_test_run:'false',calling_source:'SERVICE_CATALOG',reporting:'BASIC',state:'COMPLETE'}],
    sc_req_item:[{sys_id:key(5),flow_context:key(4)}],
    sc_task:[{sys_id:key(7),request_item:key(5)},{sys_id:key(6),request_item:key(5)}],
    sys_hub_action_instance_v2:[1,3].flatMap(f=>[1,2].map(i=>({sys_id:key(f*10+i),flow:key(f),
      ui_id:'u'+i,order:String(i),parent_ui_id:'',action_type:'af51fd0e73141300612c273ffff6a785'})))
  };
  const startTime='2026-01-01T00:00:00Z',endTime='2026-01-01T00:07:45.125Z';
  const ops=Object.fromEntries([2,1].map(i=>[key(30+i),{
    operationsCore:{startTime,endTime:i===1?'2026-01-01T00:00:00.181Z':endTime,state:'COMPLETE'},
    operationsInput:{data:{ah_table_name:{value:'sc_task'},description:{value:'private-text'}}}
  }]));
  const report={flowContext:{flowId:key(1),isTestRun:false,state:'COMPLETE'},
    flowReport:{operationsCore:{context:key(4),state:'COMPLETE',startTime,endTime},actionOperationsReports:ops}};
  const responses={},queries=[];
  const fetch=async(raw,options)=>{
    const u=new URL(raw);
    assert.equal(u.origin,origin);
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    const name=u.pathname.split('/').at(-1);
    calls.push(name);
    queries.push(u.searchParams.get('sysparm_query'));
    if(responses[name])return responses[name](u);
    if(u.pathname==='/api/now/processflow/operations/flow/context/'+key(4))
      return Response.json({result:report});
    assert.ok(u.pathname.startsWith('/api/now/table/') && Object.hasOwn(tables,name));
    for(const field of ['sysparm_query','sysparm_fields','sysparm_limit']) assert.ok(u.searchParams.get(field));
    return Response.json({result:tables[name]});
  };
  const ctx=vm.createContext({location,window,URLSearchParams,AbortSignal,TextDecoder,fetch,Blob,DecompressionStream,atob});
  // No access to the extension's lexical environment after MAIN-world serialization.
  const func=vm.runInNewContext(code+'\nreadCatalogRunPoc');
  const run=async (level,input)=>JSON.parse(JSON.stringify(await vm.runInContext('('+func.toString()+')',ctx)(url,level,input)));
  return {run,location,window,calls,tables,ops,report,responses,queries};
}

function experimentA(){
  const f=fixture();
  f.tables.sys_hub_flow[0].name='Floky PDI Mapping A 0000';
  for(const row of [...f.tables.sys_hub_action_instance_v2]) {
    const n=Number(row.order)+2;
    f.tables.sys_hub_action_instance_v2.unshift({...row,sys_id:key(Number.parseInt(row.sys_id,16)+2),
      action_type:'082e70db0f4273003788001ea8767e02',order:String(n),ui_id:'u'+n});
  }
  for(const n of [4,3])f.ops[key(30+n)]=structuredClone(f.ops[key(31)]);
  for(const entry of Object.values(f.ops)) {
    entry.operationsInput={data:{}};
    entry.operationsOutput={data:{}};
    entry.operationsCore.startTime='2000-01-01 00:00:03';
    delete entry.operationsCore.endTime;
  }
  return f;
}

// D gets no context, report, run level or operation keys. The only surface
// shared with the old fixture is the current definition of each lab Flow.
function experimentD(withRefs=false) {
  const f=withRefs?experimentA():fixture(),tables=f.tables;
  delete tables.sys_flow_context;
  delete f.window.g_user;
  f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20)}});
  const flow=tables.sys_hub_flow[0];
  tables.sc_cat_item=[{sys_id:key(100),name:flow.name,flow_designer_flow:flow.sys_id}];
  const t=s=>new Date(Date.UTC(2000,0,1,0,0,s)).toISOString().slice(0,19).replace('T',' ');
  tables.sc_req_item=[1,0].map(i=>({sys_id:key(101+i),cat_item:key(100),sys_created_on:t(i*1000)}));
  const lifetimes=withRefs?[[77,96],[44,85]]:[[438,464],[35,174]];
  tables.sc_task=lifetimes.flatMap((times,i)=>times.map((seconds,j)=>({
    sys_id:key(200+2*i+(withRefs && i===0?j:1-j)),request_item:key(101+i),parent:key(101+i),
    short_description:'private-title-'+j,sys_created_on:t(1000*i),closed_at:t(1000*i+seconds),
    assignment_group:'',correlation_id:'',wf_activity:'',state:'3',active:'false'
  }))).reverse();
  f.settings=(order,desc,scriptActive=false,fields='')=>{
    for(const row of tables.sys_hub_action_instance_v2.filter(r=>r.order===String(order))) {
      const raw=JSON.stringify({values:[{name:'ah_table_name',value:'sc_task'},
        {parameter:{name:'ah_short_description'},value:desc,scriptActive},{name:'ah_fields',value:fields}]});
      row.values=row.flow===flow.sys_id?raw:gzipSync(raw).toString('base64');
    }
  };
  f.settings(1,'private-title-0');
  f.settings(2,'private-title-1');
  for(const [name,records] of Object.entries(tables)) f.responses[name]=u=>{
    assert.equal(u.pathname,'/api/now/table/'+name);
    assert.doesNotMatch(u.search,/sys_flow_context|reporting|operations|flow_context|source_record|number|assigned_to/);
    return Response.json({result:records});
  };
  f.business=()=>f.run('BUSINESS');
  return f;
}

test('D replays four RITMs, excludes execution APIs and keeps all matches as local hints',async()=>{
  for(const withRefs of [false,true]){
    const f=experimentD(withRefs),r=await f.business();
    assert.deepEqual(f.calls,['current_user','sys_hub_flow','sc_cat_item','sc_req_item','sc_task',
      'sys_hub_action_instance_v2','current_user']);
    assert.equal(r.calls,7);
    assert.equal(r.chronological,true);
    assert.equal(r.cardCount,withRefs?4:2);
    assert.equal(r.literals,2);
    assert.ok(r.cases.every(c=>c.sameSecond && c.groups===0 && c.workflow===0 && c.correlation===0 &&
      c.parentRequest===2 && c.hints.every(h=>h.status==='hint')));
    assert.deepEqual(r.cases.map(c=>c.hints.map(h=>[h.alias,h.seconds])),withRefs?
      [[[1,77],[2,96]],[[2,44],[1,85]]]:[[[2,438],[1,464]],[[2,35],[1,174]]]);
    assert.doesNotMatch(JSON.stringify(r),/private-title|[a-f0-9]{32}|mock-header|matched|sys_id|2000-01/);
    for(const rows of Object.values(f.tables)) rows.reverse();
    assert.deepEqual(await f.business(),r);
  }
});

test('D withholds missing, shared, scripted, conflicting or changed titles without elimination',async()=>{
  for(const modify of [
    f=>f.settings(1,'{{trigger.title}}'),
    f=>f.settings(1,'private-title-0',true),
    f=>f.settings(1,'private-title-0',false,'short_description=override'),
    f=>{delete f.tables.sys_hub_action_instance_v2[0].values;},
    f=>{f.tables.sys_hub_action_instance_v2[0].values='malformed';},
    f=>{f.tables.sys_hub_action_instance_v2[0].values=f.tables.sys_hub_action_instance_v2[1].values;},
    f=>{for(const t of f.tables.sc_task) delete t.short_description;},
    f=>{for(const t of f.tables.sc_task) t.short_description='same title';
        f.settings(1,'same title');f.settings(2,'same title');},
    f=>{f.settings(1,'private-title-1');}
  ]) {
    const f=experimentD(); modify(f);
    const r=await f.business();
    assert.ok(r.cases.every(c=>c.hints.every(h=>!h.alias && h.seconds===undefined)));
  }
  const f=experimentD();
  f.tables.sc_task[0].short_description='edited after creation';
  assert.deepEqual((await f.business()).cases[1].hints.map(h=>h.status),['hint','none']);
});

test('D demonstrates the false-positive risk when editable titles are swapped',async()=>{
  for(const withRefs of [true,false]) {
    const f=experimentD(withRefs);
    for(const t of f.tables.sc_task)
      t.short_description=t.short_description.endsWith('1')?'private-title-0':'private-title-1';
    const r=await f.business();
    assert.deepEqual(r.cases[1].hints.map(h=>h.alias),[1,2]);
    assert.ok(r.cases.flatMap(c=>c.hints).every(h=>h.status==='hint'));
  }
});

test('D stops on wrong scope, parent, ambiguity, access and session changes',async()=>{
  for(const modify of [
    f=>{f.tables.sc_cat_item[0].flow_designer_flow=key(62);},
    f=>{f.tables.sc_req_item[0].cat_item=key(64);},
    f=>{f.tables.sc_task[0].request_item=key(101);},
    f=>{f.tables.sc_task.push({...f.tables.sc_task[0],sys_id:key(222)});},
    f=>{f.tables.sys_hub_action_instance_v2[0].ui_id='other';},
    f=>{f.responses.sc_task=()=>new Response('private-text',{status:403});},
    f=>{let n=0;f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20+n++)}});}
  ]) {
    const f=experimentD(); modify(f); const r=await f.business();
    assert.ok(r.error && !r.cases);
    assert.doesNotMatch(JSON.stringify(r),/private-text|private-title|[a-f0-9]{32}/);
  }
});

// Preserve the observed fields and relative clocks only. Stand in for opaque
// reference objects and leave all unrelated values out of the replay.
function experimentB() {
  const f=experimentA();
  const ref=(n,table='sc_task')=>({value:{table,sys_id:[]},displayValue:key(n)});
  f.tables.sys_flow_context[0].reporting='FULL';
  delete f.window.g_user;
  f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20)}});
  const start='2000-01-01 00:00:00',resume='2000-01-01 00:01:25';
  delete f.report.flowReport.operationsCore.endTime;
  f.report.flowReport.operationsCore.startTime=start;
  for(const [n,runTime] of [83,82,3,3].entries()) {
    const op=f.ops[key(31+n)];
    op.operationsCore={state:'COMPLETE',startTime:n<2?start:resume,runTime};
    if(n<2){
      op.operationsInput.data={ah_table_name:{value:'sc_task'},ah_requested_item:ref(5,'sc_req_item'),
        a:{},b:{},c:{},d:{},e:{}};
      op.operationsOutput.data={'Catalog Task':ref(6+n),a:{},b:{}};
    }else{
      op.operationsInput.data={source_record:ref(4+n),a:{}};
      op.operationsOutput.data={a:{},b:{},c:{},d:{}};
    }
  }
  for(const task of f.tables.sc_task) Object.assign(task,{active:'false',state:'3',sys_created_on:start,
    closed_at:task.sys_id===key(6)?'2000-01-01 00:00:44':resume});
  return f;
}

// C used the two original cards. Reproduce both observations of the same run.
function experimentC(waiting=false) {
  const f=experimentB(),original=fixture();
  f.tables.sys_hub_flow=original.tables.sys_hub_flow;
  f.tables.sys_hub_action_instance_v2=original.tables.sys_hub_action_instance_v2;
  delete f.ops[key(33)];
  delete f.ops[key(34)];
  f.ops[key(31)].operationsCore.runTime=79;
  f.ops[key(32)].operationsCore.runTime=waiting?85:97;
  f.tables.sc_task[1].closed_at='2000-01-01 00:00:35';
  f.tables.sc_task[0].closed_at='2000-01-01 00:02:54';
  if(waiting) {
    f.tables.sys_flow_context[0].state=f.report.flowContext.state=f.report.flowReport.operationsCore.state='WAITING';
    f.ops[key(32)].operationsCore.state='NOT_READY';
    const data=f.ops[key(32)].operationsOutput.data;
    delete data.a;
    delete data.b;
    Object.assign(f.tables.sc_task[0],{active:'true',state:'1',closed_at:''});
  }
  return f;
}

test('C uses only typed outputs and child rows, never task ordering or consumer evidence',async()=>{
  const f=experimentC(),r=await f.run('FULL');
  assert.equal(r.withRefs,false);
  assert.equal(r.mapping,'matched');
  assert.equal(r.steps.length,2);
  assert.ok(r.steps.every(s=>s.output==='matched' && s.outputChildId && s.source===null &&
    s.confirmedByInput===undefined && s.elapsedMs===null));
  assert.doesNotMatch(JSON.stringify(r),/displayValue|private-text|mock-header|[a-f0-9]{32}/);
  const before=r.steps.map(s=>s.taskSeconds);
  assert.deepEqual(before,[35,174]);
  assert.deepEqual(r.steps.map(s=>[s.runTime,s.inputs,s.outputs,s.clock]),[
    ['79',7,3,'missing'],['97',7,3,'missing']]);
  const a=f.ops[key(31)].operationsOutput,b=f.ops[key(32)].operationsOutput;
  [a.data,b.data]=[b.data,a.data];
  assert.deepEqual((await f.run('FULL')).steps.map(s=>s.taskSeconds),before.reverse());
  delete a.data['Catalog Task'];
  const partial=await f.run('FULL');
  assert.equal(partial.steps[0].output,'other');
  assert.equal(partial.steps[0].taskSeconds,undefined);
  assert.equal(partial.steps[1].output,'matched');
});

test('C checks an open Task while waiting, without treating the pending Action as completed',async()=>{
  const f=experimentC(true);
  const r=await f.run('FULL');
  assert.equal(r.waiting,true);
  assert.equal(r.calls,8);
  assert.deepEqual(r.steps.map(s=>[s.runTime,s.outputs,s.taskSeconds]),[['79',3,35],['85',1,null]]);
  assert.deepEqual(r.steps.map(s=>[s.completed,s.pending,s.output]),[[true,false,'matched'],[false,true,'matched']]);
  assert.equal(r.steps[1].taskSeconds,null);
  assert.equal(r.steps[1].elapsedMs,null);
  f.tables.sc_task[0].active='false';
  assert.equal((await f.run('FULL')).steps[1].output,'unverified');
  f.report.flowContext.state='COMPLETE';
  assert.equal((await f.run('FULL')).error,'report / identity');
  const b=experimentB();
  b.tables.sys_flow_context[0].state='WAITING';
  assert.equal((await b.run('FULL')).error,'sys_flow_context / context');
});

test('C rejects incorrect or duplicate references and cannot impersonate the four-action fixture',async()=>{
  for(const change of [
    op=>{op.operationsInput.data.ah_requested_item.displayValue=key(98);},
    op=>{delete op.operationsInput.data.ah_requested_item;},
    op=>{op.operationsInput.data.ah_table_name.value='task';},
    op=>{op.operationsOutput.data['Catalog Task'].value.table='incident';},
    op=>{op.operationsOutput.data['Catalog Task'].displayValue=key(99);},
    op=>{op.operationsOutput.data['Catalog Task'].displayValue=key(7);},
    op=>{op.operationsCore.state='WAITING';},
    op=>{op.operationsOutput.data={};}
  ]) {
    const f=experimentC();
    change(f.ops[key(31)]);
    const r=await f.run('FULL');
    assert.notEqual(r.steps[0].output,'matched');
    assert.equal(r.steps[0].taskSeconds,undefined);
    if(r.steps[0].output==='duplicate') assert.equal(r.steps[1].output,'duplicate');
  }
  const f=experimentB();
  f.tables.sys_hub_flow[0].name='Floky PDI Mapping 0000';
  assert.equal((await f.run('FULL')).error,'report / operations');
});

test('PDI B links two distinct typed references despite reversed task order and absent endTime',async()=>{
  const f=experimentB(),r=await f.run('FULL');
  assert.equal(r.level,'FULL');
  assert.equal(r.mapping,'matched');
  assert.equal(r.calls,8);
  assert.equal(r.flowEndPresent,false);
  assert.ok(r.steps.every(s=>s.completed && s.arrayId && s.clock==='missing' && s.elapsedMs===null && s.endUtc===null));
  assert.deepEqual(r.steps.map(s=>[s.order,s.inputs,s.outputs,s.runTime]),[
    [1,7,3,'83'],[2,7,3,'82'],[3,2,4,'3'],[4,2,4,'3']]);
  assert.deepEqual(r.steps.filter(s=>s.output==='matched' && s.confirmedByInput).map(s=>s.taskSeconds),[44,85]);
  assert.deepEqual(r.steps.map(s=>s.source),[null,null,'matched','matched']);
  assert.doesNotMatch(JSON.stringify(r),/displayValue|private-text|mock-header|[a-f0-9]{32}/);
});

test('Full requires typed, consistent child and parent IDs and independent corroboration',async()=>{
  for(const mutate of [
    (o)=>{o.displayValue='SCTASK0123456';},
    (o)=>{o.value.table='task';},
    (o)=>{o.value.sys_id=key(7);},
    (o)=>{o.value.sys_id=[key(7)];},
    (o)=>{o.value.sys_id={value:key(7)};},
    (o,i)=>{i.value.table='incident';},
    (o,i)=>{i.displayValue=key(7);},
    (o,i)=>{delete i.displayValue;},
    (o,i,p)=>{p.value.table='sc_task';},
    (o,i,p)=>{p.displayValue=key(8);},
    (o,i,p)=>{delete p.value;},
    (o,i)=>{o.displayValue=i.displayValue=key(99);},
    (o,i)=>{o.displayValue=i.displayValue=key(7);}
  ]) {
    const f=experimentB();
    mutate(f.ops[key(31)].operationsOutput.data['Catalog Task'],f.ops[key(33)].operationsInput.data.source_record,
      f.ops[key(31)].operationsInput.data.ah_requested_item);
    const r=await f.run('FULL');
    assert.notEqual(r.steps[0].output,'matched');
    assert.equal(r.steps[0].taskSeconds,undefined);
  }
});

test('Basic and Full select by execution level and reject a wrong, ambiguous or unsupported sample',async()=>{
  const f=experimentB();
  assert.equal((await f.run()).error,'sys_flow_context / context');
  assert.match(f.queries.find(q=>q?.includes('is_test_run')),/\^reporting=BASIC$/);
  assert.equal((await f.run('FULL')).level,'FULL');
  assert.ok(f.queries.some(q=>q?.endsWith('^reporting=FULL')));
  f.tables.sys_flow_context.push({...f.tables.sys_flow_context[0],sys_id:key(70)});
  assert.equal((await f.run('FULL')).error,'sys_flow_context / count');
  assert.equal((await experimentA().run('FULL')).error,'sys_flow_context / context');
  assert.equal((await fixture().run('FULL')).error,'sys_flow_context / context');
  const g=experimentA();
  assert.equal((await g.run('FULL^ORreporting=BASIC')).error,'scope');
  assert.equal(g.calls.length,0);
});

test('PDI A replay keeps the 97-second gap separate from Task lifetimes and Step end times',async()=>{
  const f=experimentA();
  delete f.window.g_user;
  f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20)}});
  const created='2000-01-01 00:00:00',resumed='2000-01-01 00:01:37';
  const core=f.report.flowReport.operationsCore;
  core.startTime=created;
  delete core.endTime;
  for(const [i,runTime] of [102,131,4,1].entries())
    Object.assign(f.ops[key(31+i)].operationsCore,{startTime:i<2?created:resumed,runTime});
  for(const [i,closed_at] of ['2000-01-01 00:01:36','2000-01-01 00:01:17'].entries())
    Object.assign(f.tables.sc_task[i],{sys_created_on:created,closed_at,state:'3',active:'false'});
  const r=await f.run();
  assert.equal(r.calls,8);
  assert.equal(r.flowEndPresent,false);
  assert.deepEqual(r.closedSeconds,[77,96]);
  assert.deepEqual(r.steps.map(s=>s.runTime),['102','131','4','1']);
  assert.deepEqual(r.steps.map(s=>s.startLabel),[created,created,resumed,resumed]);
  assert.ok(r.steps.every(s=>s.completed && s.endUtc===null && s.elapsedMs===null &&
    s.inputs===0 && s.outputs===0 && !s.outputChildId && s.source!=='matched'));
  assert.doesNotMatch(JSON.stringify(r),/[a-f0-9]{32}/);
});

test('Basic A separates four completed actions, two task rows and missing references',async()=>{
  const f=experimentA(),r=await f.run();
  assert.equal(r.withRefs,true);
  assert.equal(r.mapping,'matched');
  assert.equal(r.taskCount,2);
  assert.deepEqual(r.steps.map(s=>[s.order,s.output,s.source]),[
    [1,'empty',null],[2,'empty',null],[3,null,'empty'],[4,null,'empty']]);
  assert.ok(r.steps.every(s=>s.completed && !s.outputChildId && s.elapsedMs===null));
  f.tables.sys_hub_action_instance_v2[0].action_type=key(20);
  const bad=await f.run();
  assert.equal(bad.mapping,'mapping');
  assert.ok(bad.steps.every(s=>s.order===null && s.source===null && s.output===null));
});

test('reference used by a later action is independent of explicit output and rejects conflicts',async()=>{
  const f=experimentA(),source=f.ops[key(33)].operationsInput.data;
  source.source_record={value:{sys_id:key(6)}};
  f.ops[key(34)].operationsInput.data.source_record={value:key(7)};
  const indirect=await f.run();
  assert.deepEqual(indirect.steps.map(s=>s.source),[null,null,'matched','matched']);
  assert.ok(!indirect.steps.some(s=>s.outputChildId));
  for(const n of [1,2]) {
    f.ops[key(30+n)].operationsInput.data.ah_table_name={value:'sc_task'};
    f.ops[key(30+n)].operationsOutput.data['Catalog Task']={value:key(n+5)};
  }
  const direct=await f.run();
  assert.deepEqual(direct.steps.map(s=>s.output),['matched','matched',null,null]);
  assert.doesNotMatch(JSON.stringify(direct),/[a-f0-9]{32}/);
  source.source_record.value=key(7);
  const conflict=await f.run();
  assert.equal(conflict.steps[0].output,'conflict');
  assert.equal(conflict.steps[2].source,'conflict');
  assert.equal(conflict.steps[3].source,'duplicate');
  source.source_record.value=key(77);
  assert.equal((await f.run()).steps[2].source,'conflict');
});

test('observed PDI Basic shape has runTime but no endTime or output IDs',async()=>{
  const f=fixture(),records=require('./bottleneck-pdi.json');
  delete f.window.g_user;
  f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20)}});
  const startTime=records.tasks[0].sys_created_on;
  const core=f.report.flowReport.operationsCore;
  delete core.endTime;
  core.startTime=startTime;
  for(const [index,task] of f.tables.sc_task.entries()) {
    const {sys_created_on,closed_at,state,active}=records.tasks[index];
    Object.assign(task,{sys_created_on,closed_at,state,active});
    const entry=f.ops[key(31+index)];
    entry.operationsCore={state:'COMPLETE',startTime,runTime:records.execution.cards[index].studioRunMs};
    entry.operationsInput={data:{}};
    entry.operationsOutput={data:{}};
  }
  const r=await f.run();
  assert.equal(r.calls,8);
  assert.equal(r.mapping,'matched');
  assert.deepEqual(r.closedSeconds,[438,464]);
  assert.equal(r.flowEndPresent,false);
  assert.deepEqual(r.steps.map(s=>[s.order,s.runTime]),[[1,'181'],[2,'139']]);
  for(const s of r.steps) {
    assert.equal(s.startLabel,startTime);
    assert.equal(s.startUtc,null);
    assert.equal(s.endUtc,null);
    assert.equal(s.elapsedMs,null);
    assert.equal(s.clock,'missing');
    assert.equal(s.output,'empty');
    assert.equal(s.outputs,0);
    assert.equal(s.inputs,0);
  }
  assert.doesNotMatch(JSON.stringify(r),/[0-9a-f]{32}/);
});

test('synthetic explicit UTC timestamps yield the correct duration without exporting IDs',async()=>{
  const f=fixture();
  assert.equal(f.calls.length,0);
  const r=await f.run();
  assert.equal(r.calls,6);
  assert.equal(r.mapping,'matched');
  assert.deepEqual(r.steps.map(s=>s.elapsedMs),[181,465125]);
  assert.deepEqual(r.steps.map(s=>s.output),['absent','absent']);
  assert.doesNotMatch(JSON.stringify(r),/private-text|mock-header|[0-9a-f]{32}/);
});

test('synthetic explicit output must be a unique child from the same RITM',async()=>{
  const f=fixture();
  for(const i of [1,2])f.ops[key(30+i)].operationsOutput={data:{'Catalog Task':{value:key(5+i)}}};
  assert.deepEqual((await f.run()).steps.map(s=>s.output),['matched','matched']);
  f.ops[key(32)].operationsOutput=f.ops[key(31)].operationsOutput;
  assert.deepEqual((await f.run()).steps.map(s=>s.output),['duplicate','duplicate']);
  f.ops[key(32)].operationsOutput={data:{'Catalog Task':{value:key(90)}}};
  assert.equal((await f.run()).steps[1].output,'unverified');
  f.ops[key(31)].operationsInput.data.ah_table_name.value='task';
  assert.equal((await f.run()).steps[0].output,'unverified');
});

test('no time inferred from a missing, local, invalid or inconsistent end',async()=>{
  const f=fixture();
  for(const t of [null,'2026-01-01 00:07:44','2026-02-31T00:00:00Z','2025-12-31T23:59:59Z','2026-01-01T00:07:46Z']) {
    f.ops[key(32)].operationsCore.endTime=t;
    const step=(await f.run()).steps[1];
    assert.equal(step.endUtc,null);
    assert.equal(step.elapsedMs,null);
  }
});

test('no cross-case, test, stale account, ambiguous sample or incorrect operation joins',async()=>{
  for(const mutate of [
    f=>{f.tables.sys_hub_flow[0].name='unknown';},
    f=>{f.tables.sys_flow_context.push(f.tables.sys_flow_context[0]);},
    f=>{f.tables.sys_flow_context[0].is_test_run='true';},
    f=>{f.tables.sc_req_item[0].flow_context=key(12);},
    f=>{f.tables.sc_task[1].request_item=key(12);},
    f=>{f.report.flowContext.isTestRun=true;},
    f=>{f.report.flowContext.executionSource={callingSource:'TEST_BUTTON'};},
    f=>{f.report.flowReport.flowId=key(15);f.report.flow={id:key(14)};},
    f=>{f.report.flowReport.operationsCore.context=key(13);},
    f=>{f.ops[key(32)].instanceReference=key(31);},
    f=>{f.location.href+='other';},
    f=>{f.responses.sc_task=()=>{f.window.g_user.userID=key(30);return Response.json({result:f.tables.sc_task});};}
  ]){
    const f=fixture();mutate(f);
    assert.ok((await f.run()).error);
  }
});

test('access denial and size limits are reported without returning an error body',async()=>{
  const f=fixture();
  f.responses.sys_hub_action_instance_v2=()=>new Response('private-text',{status:403});
  const partial=await f.run();
  assert.equal(partial.mapping,'HTTP-403');
  assert.ok(partial.steps.every(s=>s.order===null && s.endUtc));
  f.responses[key(4)]=()=>new Response('private-text',{status:401});
  assert.equal((await f.run()).error,'report / HTTP-401');
  f.responses[key(4)]=()=>new Response('a'.repeat(4*1024*1024+1));
  assert.equal((await f.run()).error,'report / size');
});


// E mirrors relative times only. The PDI identifiers and display values
// are not needed to check calendar durations or join integrity.
const stamp=s=>new Date(Date.UTC(2026,0,1,0,0,s)).toISOString().slice(0,19).replace('T',' ');
function experimentE() {
  const f=fixture(),t=f.tables;
  const target=key(51),number='RITM1234567',approver=key(61);
  t.sc_req_item=[{sys_id:target,number,sys_created_on:stamp(0),closed_at:stamp(85),
    state:'3',active:'false',approval:'approved',sys_mod_count:'9',sys_updated_on:stamp(85)}];
  t.sc_task=[1,2,3].map(i=>({
    sys_id:key(70+i),number:'SCTASK765432'+i,request_item:target,sys_created_on:stamp(85),
    sys_updated_on:stamp(85),sys_mod_count:'0',state:'1',active:'true',closed_at:'',
    assignment_group:key(80+i),assigned_to:'',reassignment_count:'0',due_date:''
  })).reverse();
  t.sysapproval_approver=[{sys_id:approver,sysapproval:target,state:'approved',
    sys_created_on:stamp(5),sys_updated_on:stamp(188),sys_mod_count:'6'}];
  t.task_sla=[];
  t.metric_instance=[];
  t.sys_audit=[];
  const change=(doc,field,s,seq,from,to)=>t.sys_audit.push({
    sys_id:key(1000+t.sys_audit.length),documentkey:doc,fieldname:field,sys_created_on:stamp(s),
    tablename:doc===target?'sc_req_item':doc===approver?'sysapproval_approver':'sc_task',
    record_checkpoint:String(seq),oldvalue:from,newvalue:to
  });
  change(target,'approval',4,1,'not requested','requested');
  change(target,'approval',85,6,'requested','approved');
  change(target,'stage',4,1,'pending','initial');
  change(target,'stage',5,3,'initial','waiting');
  change(target,'stage',85,7,'waiting','work');
  change(target,'stage',85,8,'work','done');
  change(target,'active',85,9,'1','0');
  change(target,'state',85,9,'1','3');
  change(target,'closed_at',85,9,'',stamp(85));
  change(approver,'state',84,1,'requested','approved');
  change(approver,'state',178,2,'approved','requested');
  change(approver,'state',178,3,'requested','not_required');
  change(approver,'state',183,4,'not_required','requested');
  change(approver,'state',183,5,'requested','not_required');
  change(approver,'state',188,6,'not_required','approved');
  t.sys_audit.reverse();
  const now=85+28*86400+22*3600+23*60+6;
  const response=(data,extra={})=>Response.json({result:data},{headers:{
    Date:new Date(stamp(now).replace(' ','T')+'Z').toUTCString(),'X-Total-Count':String(data.length),...extra}});
  for(const name of ['sc_req_item','sc_task','sysapproval_approver','sys_audit','task_sla','metric_instance']) {
    f.responses[name]=u=>{
      assert.doesNotMatch(u.search,/flow|context|reporting|operations|short_description|comments|work_notes|approver|sys_created_by/);
      return response(t[name]);
    };
  }
  delete f.window.g_user;
  f.responses.current_user=()=>Response.json({result:{user_sys_id:key(20)}});
  return {...f,change,target,number,approver,now,response,work:(input=target)=>f.run('WORK',input)};
}

test('E reads only related business records, isolates post-closure approval activity and never adds three ages',async()=>{
  const f=experimentE(),r=await f.work();
  assert.deepEqual(f.calls,['current_user','sc_req_item','sc_task','sysapproval_approver','sys_audit','task_sla',
    'metric_instance','sysapproval_approver','sc_task','sc_req_item','current_user']);
  assert.equal(r.calls,11);
  const ids=[f.target,key(71),key(72),key(73)].join(',');
  assert.equal(f.queries[1],'sys_id='+f.target);
  assert.equal(f.queries[2],'request_item='+f.target+'^ORDERBYnumber');
  assert.equal(f.queries[3],'sysapprovalIN'+ids);
  assert.ok(f.queries[4].startsWith('documentkeyIN'+ids+','+f.approver+'^fieldnameIN'));
  assert.equal(f.queries[5],'taskIN'+ids);
  assert.equal(f.queries[6],'idIN'+ids);
  assert.equal(r.server,true);
  assert.equal(r.duration,85);
  assert.deepEqual(r.waits,[81]);
  assert.equal(r.approvalShare,95.3);
  assert.equal(r.requestChanges,9);
  assert.deepEqual(r.decisions,[{changes:6,firstAt:84,afterClose:5,lastAfter:103,withdrawn:2}]);
  assert.equal(r.groupCount,3);
  assert.equal(r.work.length,3);
  for(const [i,t] of r.work.entries())assert.deepEqual(t,{
    status:'open',group:i+1,assigned:false,createdAt:85,age:f.now-85,elapsed:null,fromClose:0,due:null,
    updates:0,sameUpdate:true,reassignments:0,changes:0,groupAge:null,unassignedAge:null,handoffs:null
  });
  assert.equal(r.breached,null);
  assert.equal(r.slaRows,0);
  assert.equal(r.metricRows,0);
  const format=vm.runInNewContext(code+'\nworkPocSummary');
  const summary=format(r);
  assert.match(summary,/81초 .*95\.3%/);
  assert.match(summary,/Open 3\/3 · 개인 미배정 3 · 확인 그룹 3/);
  assert.equal(summary.match(/28일 22시간 23분 6초/g).length,3);
  assert.doesNotMatch(summary+JSON.stringify(r),/RITM\d|SCTASK\d|[a-f0-9]{32}|mock-header|requested|not_required|86일/);
});

test('E rejects duplicate numbers, invalid input and any evidence outside the selected request',async()=>{
  const f=experimentE();
  for(const input of ['',null,'RITM1234567^ORactive=true','not a number',key(51)+'^NQ'])
    assert.equal((await f.work(input)).error,'scope');
  assert.equal(f.calls.length,0);
  f.tables.sc_req_item.push({...f.tables.sc_req_item[0],sys_id:key(90)});
  assert.equal((await f.work(f.number)).error,'sc_req_item / count');
  assert.deepEqual(f.calls,['current_user','sc_req_item']);
  f.tables.sc_req_item.pop();
  assert.equal((await f.work(f.number)).duration,85);
  assert.equal((await f.work(key(91))).error,'sc_req_item / source');
  f.tables.sc_task[2].request_item=key(92);
  assert.equal((await f.work()).error,'sc_task / parent');
  f.tables.sc_task.pop();
  assert.equal((await f.work()).error,'sc_task / count');
});

test('E measures the current assignment interval only from matching, continuous changes',async()=>{
  const f=experimentE(),task=f.tables.sc_task[2];
  f.change(task.sys_id,'assignment_group',130,1,key(81),key(82));
  f.change(task.sys_id,'assignment_group',230,2,key(82),key(81));
  f.change(task.sys_id,'assigned_to',240,3,key(88),'');
  Object.assign(task,{reassignment_count:'2',sys_mod_count:'3',sys_updated_on:stamp(240)});
  const t=(await f.work()).work[0];
  assert.equal(t.handoffs,2);
  assert.equal(t.groupAge,f.now-230);
  assert.equal(t.unassignedAge,f.now-240);
  assert.equal(t.age,f.now-85);
  assert.equal(t.sameUpdate,false);
  f.tables.sys_audit.at(-2).oldvalue=key(89);
  task.assigned_to=key(90);
  const broken=(await f.work()).work[0];
  assert.equal(broken.groupAge,null);
  assert.equal(broken.handoffs,null);
  assert.equal(broken.assigned,true);
  assert.equal(broken.unassignedAge,null);
});

test('E with missing ACL fields, conflicting closure and a closed task does not infer open time or ownership',async()=>{
  const f=experimentE(),[third,second,first]=f.tables.sc_task;
  delete first.assigned_to;
  delete first.assignment_group;
  delete first.sys_mod_count;
  Object.assign(second,{state:'3',active:'false',closed_at:stamp(200)});
  third.closed_at=stamp(100);
  const r=await f.work();
  assert.equal(r.work[0].assigned,null);
  assert.equal(r.work[0].group,null);
  assert.equal(r.work[0].updates,null);
  assert.equal(r.groupCount,2);
  assert.equal(r.work[1].elapsed,115);
  assert.equal(r.work[1].age,null);
  assert.equal(r.work[2].status,'unknown');
  assert.equal(r.work[2].age,null);
  first.sys_created_on=stamp(f.now+1);
  second.closed_at=stamp(80);
  f.tables.sc_req_item[0].active='true';
  const bad=await f.work();
  assert.equal(bad.duration,null);
  assert.equal(bad.work[0].age,null);
  assert.equal(bad.work[1].elapsed,null);
  assert.equal(bad.decisions[0].afterClose,null);
});

test('E separates no rows, denied tables, incomplete results and foreign records',async()=>{
  const f=experimentE();
  f.responses.sys_audit=()=>new Response('secret text',{status:403});
  f.responses.sysapproval_approver=()=>new Response('no table',{status:404});
  f.responses.task_sla=()=>f.response([],{ 'X-Total-Count':'4' });
  f.tables.metric_instance=[{sys_id:key(900),id:key(999)}];
  const unavailable=await f.work();
  assert.deepEqual(unavailable.waits,[]);
  assert.equal(unavailable.approvalShare,null);
  assert.equal(unavailable.decisions,null);
  assert.equal(unavailable.work[0].changes,null);
  assert.equal(unavailable.work[0].age,f.now-85);
  assert.equal(unavailable.slaRows,null);
  assert.equal(unavailable.breached,null);
  assert.equal(unavailable.metricRows,null);
  assert.doesNotMatch(JSON.stringify(unavailable),/secret/);
  f.responses.sys_audit=()=>f.response([],{Link:'<next>;rel="next"'});
  assert.equal((await f.work()).requestChanges,null);
  f.responses.sys_audit=()=>f.response([]);
  assert.equal((await f.work()).requestChanges,0);
  f.responses.sc_task=()=>f.response(f.tables.sc_task,{'X-Total-Count':'4'});
  assert.equal((await f.work()).error,'sc_task / count');
});

test('E keeps due dates separate from SLA breach flags and filters cancelled or unassessable SLA records',async()=>{
  const f=experimentE();
  f.tables.sc_task[2].due_date=stamp(f.now-1);
  f.tables.sc_task[1].due_date=stamp(f.now+1);
  f.tables.task_sla=['completed','in_progress','cancelled','paused','other'].map((stage,i)=>({
    sys_id:key(200+i),task:key(71),stage,has_breached:['true','false','true',undefined,'true'][i]
  }));
  f.tables.metric_instance=[{sys_id:key(702),id:key(72)}];
  const r=await f.work();
  assert.deepEqual(r.work.map(t=>t.due),[true,false,null]);
  assert.equal(r.slaRows,5);
  assert.equal(r.assessed,2);
  assert.equal(r.breached,1);
  assert.equal(r.metricRows,1);
  f.tables.task_sla=f.tables.task_sla.slice(2);
  assert.equal((await f.work()).breached,null);
  f.tables.task_sla[0].task=key(90);
  assert.equal((await f.work()).slaRows,null);
});

test('E rejects incomplete, out-of-order and ambiguous approval clocks, separating two real wait periods',async()=>{
  const f=experimentE();
  f.tables.sys_audit.find(a=>a.documentkey===f.approver && a.record_checkpoint==='2').record_checkpoint='';
  f.tables.sys_audit.find(a=>a.fieldname==='approval' && a.newvalue==='requested').sys_created_on=stamp(92);
  const bad=await f.work();
  assert.equal(bad.decisions[0].afterClose,null);
  assert.equal(bad.decisions[0].firstAt,null);
  assert.deepEqual(bad.waits,[]);
  f.tables.sys_audit=[];
  f.change(f.target,'approval',8,2,'not requested','requested');
  f.change(f.target,'approval',20,3,'requested','rejected');
  f.change(f.target,'approval',32,4,'rejected','requested');
  f.change(f.target,'approval',45,5,'requested','not_required');
  f.change(f.target,'approval',66,6,'not_required','requested');
  f.change(f.target,'approval',85,7,'requested','approved');
  assert.deepEqual((await f.work()).waits,[12,19]);
  f.tables.sys_audit.at(-1).sys_created_on=stamp(95);
  assert.deepEqual((await f.work()).waits,[12]);
  f.tables.sys_audit.at(-1).newvalue='rejected';
  assert.deepEqual((await f.work()).waits,[]);
});

test('E discards concurrent changes to the parent, any task, approval or signed-in account',async()=>{
  for(const name of ['sc_req_item','sc_task','sysapproval_approver','current_user']) {
    const f=experimentE(),original=f.responses[name];
    let n=0;
    f.responses[name]=u=>{
      if(++n===2) {
        if(name==='current_user')return Response.json({result:{user_sys_id:key(900)}});
        f.tables[name][0].sys_mod_count='99';
      }
      return original(u);
    };
    const r=await f.work();
    assert.match(r.error,/stale/);
    assert.equal(r.work,undefined);
  }
});

test('panel requires an explicit click and discards results after a Flow tab change',async()=>{
  const nodes=[],calls=[];
  let resolve;
  const document={createElement(tag) {
    const el={tag,style:{},remove(){this.mounted=false;},append(){}};
    nodes.push(el);
    return el;
  }};
  const chrome={scripting:{executeScript(request) {
    calls.push(request);
    return new Promise(done=>{resolve=done;});
  }}};
  const make=vm.runInNewContext(code+'\ncatalogPocPanel',{document,chrome});
  const bind=make({before(el){el.mounted=true;}},8);
  const [box,button,output,full,business,request,work]=nodes;
  const url='https://dev123456.service-now.com/now/workflow-studio/builder/flow/'+key(1);
  bind('doc',url,'Unrelated');
  assert.equal(box.mounted,false);
  bind('doc',url.replace('dev123456','prod'),'Floky PDI Mapping 0000');
  assert.equal(box.mounted,false);
  await full.onclick();
  bind('doc',url,'Floky PDI Mapping 0000');
  assert.equal(box.mounted,true);
  assert.match(full.textContent,/실험 C/);
  bind('doc',url,'Floky PDI Mapping A 0000');
  assert.equal(box.mounted,true);
  assert.match(full.textContent,/실험 B/);
  assert.equal(calls.length,0);
  const pending=full.onclick();
  await button.onclick();
  assert.equal(calls.length,1);
  assert.equal(calls[0].args[1],'FULL');
  assert.equal(calls[0].world,'MAIN');
  assert.equal(calls[0].target.documentIds[0],'doc');
  bind('other',url,'Floky PDI Mapping 0000');
  resolve([{result:{error:'stale'}}]);
  await pending;
  assert.equal(output.textContent,'');
  assert.equal(output.hidden,true);
  assert.equal(button.disabled,false);
  assert.equal(full.disabled,false);
  assert.match(full.textContent,/실험 C/);
  const originalRead=full.onclick();
  resolve([{result:await experimentC().run('FULL')}]);
  await originalRead;
  assert.match(output.textContent,/실험 C · FULL/);
  assert.match(output.textContent,/후속 참조 없음/);
  assert.match(output.textContent,/직접 연결 2\/2/);
  assert.doesNotMatch(output.textContent,/양쪽 일치|[a-f0-9]{32}/);
  const waitingRead=full.onclick();
  resolve([{result:await experimentC(true).run('FULL')}]);
  await waitingRead;
  assert.match(output.textContent,/Flow 대기 · Step 종료 시각 0\/2 · 완료 1\/2/);
  assert.match(output.textContent,/대기 중 · Task 열림/);
  assert.doesNotMatch(output.textContent,/174초/);
  bind('doc',url,'Floky PDI Mapping A 0000');
  const fullRead=full.onclick();
  resolve([{result:await experimentB().run('FULL')}]);
  await fullRead;
  assert.match(output.textContent,/실험 B · FULL/);
  assert.match(output.textContent,/직접 연결 2\/2/);
  assert.match(output.textContent,/양쪽 일치 2\/2/);
  assert.match(output.textContent,/Step 종료 시각 0\/4/);
  assert.match(output.textContent,/연결된 Task 경과 85초/);
  assert.doesNotMatch(output.textContent,/[a-f0-9]{32}/);
  const basicRead=button.onclick();
  assert.equal(calls.at(-1).args[1],'BASIC');
  resolve([{result:await experimentA().run()}]);
  await basicRead;
  assert.match(output.textContent,/실험 A · BASIC/);
  assert.match(output.textContent,/직접 연결 0\/2/);
  assert.doesNotMatch(output.textContent,/연결된 Task 경과/);
  const n=calls.length;
  const businessRead=business.onclick();
  await full.onclick();
  assert.equal(calls.length,n+1);
  assert.equal(calls.at(-1).args[1],'BUSINESS');
  resolve([{result:await experimentD(true).business()}]);
  await businessRead;
  assert.match(output.textContent,/실험 D · 실행 상세 미조회/);
  assert.match(output.textContent,/직접 연결 근거 없음/);
  assert.match(output.textContent,/#1 후보 T2 \(Task 44초\)/);
  assert.doesNotMatch(output.textContent,/실험 A|private-title|[a-f0-9]{32}/);
  assert.equal(business.disabled,false);
  request.value='RITM1234567^ORactive=true';
  await work.onclick();
  assert.equal(calls.length,n+1);
  const f=experimentE();
  request.value=f.number;
  const ambiguous=work.onclick();
  resolve([{result:{error:'sc_req_item / count'}}]);
  await ambiguous;
  assert.match(output.textContent,/부모 RITM의 sys_id/);
  request.value=f.target;
  const experiment=work.onclick();
  await business.onclick();
  assert.equal(calls.length,n+3);
  assert.equal(calls.at(-1).args[1],'WORK');
  assert.equal(calls.at(-1).args[2],f.target);
  assert.equal(request.value,'');
  assert.equal(request.disabled,true);
  resolve([{result:await f.work()}]);
  await experiment;
  assert.match(output.textContent,/실험 E · 실행 상세 미조회/);
  assert.match(output.textContent,/미배정 3/);
  assert.match(output.textContent,/위반 미확인/);
  assert.equal(work.disabled,false);
  request.value=f.target;
  bind(null,'','');
  assert.equal(request.value,'');
  assert.equal(output.textContent,'');
});
