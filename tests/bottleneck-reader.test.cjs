const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const read=require('../extension/bottleneck-reader');
const {catalogStates}=require('../extension/bottleneck-model');
test('Runtime analysis does not embed the demo schema, Flow names, instance URLs or literal record IDs',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const files=['bottleneck-reader.js','bottleneck-panel.js','bottleneck-model.js','bottleneck-steps.js','bottleneck-explorer.js','bottleneck-impact.js','bottleneck-assignment.js',
    'bottleneck-recurrence.js','bottleneck-patterns.js','verification-contract.js','workflow-model.js','subflow-reader.js','_locales/ko/messages.json','_locales/en/messages.json'];
  for(const file of files){
    const source=fs.readFileSync(path.join(__dirname,'../extension',file),'utf8');
    assert.doesNotMatch(source,/Ethereum|\bDVT\b|fork_req|node_work_sys_id|FLK-FORK-|forEach\.nodeItem|post-fork|dev\d+\.service-now\.com|\b[a-f\d]{32}\b/i,file);
  }
});
const id=n=>n.toString(16).padStart(32,'0');
function fixture(origin='https://dev123.service-now.com'){
  const url=origin+'/now/workflow-studio/builder/flow/'+id(99);
  const calls=[],window={addEventListener(){},removeEventListener(){},g_user:{userID:id(45)}};
  const rows={
    sc_cat_item:[{sys_id:id(40),flow_designer_flow:id(99)}],
    sys_flow_context:[{sys_id:id(41),flow:id(99),source_record:id(3),source_table:'sc_req_item',
      snapshot:id(49),state:'COMPLETE',reporting:'BASIC',is_test_run:'false'}],
    sys_hub_flow:[{sys_id:id(99),master_snapshot:id(48),latest_snapshot:id(49)}],
    sys_hub_action_instance_v2:[],sys_hub_flow_logic_instance_v2:[],sys_hub_sub_flow_instance_v2:[],
    sc_request:[{sys_id:id(1),number:'REQ0000001'}],
    sc_req_item:[2,3].map(i=>({sys_id:id(i),number:'RITM000000'+i,request:id(1),cat_item:id(40),
      flow_context:i===3?id(41):'',correlation_id:'FLKBN0000000000-I0'+i})),
    sc_task:[2,3].map(i=>({sys_id:id(i+10),number:'SCTASK000000'+i,request_item:id(i),assignment_group:id(60),
      active:'true',assigned_to:id(45),comments:'private text'})),
    sys_audit:[{sys_id:id(20),fieldname:'assigned_to',tablename:'sc_task',documentkey:id(12),oldvalue:'',newvalue:id(45)}],
    sys_dictionary:[],sys_dictionary_override:[],metric_instance:[],task_sla:[],sys_user_group:[{sys_id:id(60),name:'Support'}]
  };
  const setup={rows,calls,window,auth:[],session:{user_sys_id:id(45)},roles:[{user:id(45),'role.name':'admin',state:'active'}]};
  const fetch=async(raw,opts)=>{
    const u=new URL(raw),table=u.pathname.split('/').at(-1),query=u.searchParams.get('sysparm_query');
    assert.equal(opts.method,'GET'); assert.equal(u.origin,origin);
    assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
    if(table==='current_user'||table==='sys_user_has_role'){
      setup.auth.push(u);
      return setup.accessResponse?.(table)||Response.json({result:table==='current_user'?setup.session:setup.roles});
    }
    calls.push({table,query,offset:u.searchParams.get('sysparm_offset'),limit:u.searchParams.get('sysparm_limit')});
    if(u.pathname.includes('/processflow/'))return Response.json({result:setup.report});
    const match=query.match(/^(number=|request_itemIN|sys_idIN)([^ ^]+)/);
    let list=rows[table].filter(r=>!match||match[2].split(',').includes(r[match[1].replace(/IN|=$/,'')]));
    if(query.startsWith('cat_itemIN'))list=list.slice(0,1);
    if(query.startsWith('request_item.cat_itemIN'))list=list.slice(1);
    let response=setup.respond?.(table,list,query,u.searchParams);
    return response||Response.json({result:list},{headers:{Date:'Wed, 23 Dec 2026 04:00:00 GMT'}});
  };
  const run=vm.runInNewContext('('+read.toString()+')',{fetch,window,location:{href:url,origin},
    AbortController,TextEncoder,TextDecoder,URLSearchParams,setTimeout,clearTimeout});
  setup.run=(input='',options={})=>run(url,input,'00000000-0000-0000-0000-000000000000',
    {taskDone:catalogStates().task.done,...options});
  return setup;
}
test('Admin access uses the current session and an exact role row, even without g_user',async()=>{
  const f=fixture('https://example.service-now.com');
  delete f.window.g_user;
  assert.deepEqual({...await f.run('',{accessOnly:true})},{admin:true,calls:2});
  assert.equal(f.calls.length,0);
  assert.deepEqual(f.auth.map(u=>u.pathname),['/api/now/ui/user/current_user','/api/now/table/sys_user_has_role']);
  assert.equal(f.auth[1].searchParams.get('sysparm_query'),'user='+id(45)+'^role.name=admin^state=active');
  assert.equal(f.auth[1].searchParams.get('sysparm_fields'),'user,role.name,state');
  assert.equal(f.auth[1].searchParams.get('sysparm_limit'),'1');
});
test('Non-admin reads stop before any business query, including direct, drill-down and report paths',async()=>{
  const f=fixture();
  f.window.g_user.hasRole=()=>true;
  f.roles=[{user:id(45),'role.name':'flow_admin',state:'active'}];
  for(const input of ['REQ0001000','RITM0001000','SCTASK0001000',id(3),'FLKBN0000000001',''])
    assert.equal((await f.run(input,{admin:true})).error,'admin');
  for(const key of ['overview','target','history','measure','inspect','source','accessOnly']){
    const denied=await f.run('',{[key]:true});
    assert.deepEqual({...denied},{error:'admin',stage:'admin',calls:2});
  }
  assert.equal(f.calls.length,0);
});
test('Missing, mismatched or unverifiable admin access fails closed',async()=>{
  const f=fixture();
  const admin=f.roles[0];
  for(const roles of [[],null,{},[{user:id(45)}],[{...admin,user:id(44)}],[{...admin,state:'inactive'}],[{...admin,state:null}]]){
    f.roles=roles;
    assert.equal((await f.run()).error,'admin');
  }
  f.roles=[admin];
  f.window.g_user.hasRole=()=>false;
  assert.equal((await f.run()).error,'admin');
  f.accessResponse=t=>t==='sys_user_has_role'?new Response(null,{status:403}):null;
  assert.deepEqual({...await f.run()},{error:'http403',stage:'admin',calls:2});
  f.session={};
  assert.equal((await f.run()).error,'session');
  f.session.user_sys_id=id(44);
  assert.equal((await f.run()).error,'stale');
  assert.equal(f.calls.length,0);
});
test('Recheck before release discards business data on role loss or session switch',async()=>{
  for(const change of ['role','user']){
    const f=fixture();delete f.window.g_user;
    f.respond=()=>{if(change==='role')f.roles=[];else f.session.user_sys_id=id(44);};
    const result=await f.run();
    assert.ok(f.calls.length);
    assert.equal(result.error,change==='role'?'admin':'stale');
    assert.deepEqual(Object.keys(result).sort(),['calls','error','stage']);
    assert.equal(f.auth.length,change==='role'?4:3);
  }
});
test('Flow combines current catalog and past contexts without per-request execution queries',async()=>{
  const f=fixture(),r=await f.run();
  assert.equal(r.error,undefined);assert.equal(r.items.length,2);assert.equal(r.tasks.length,2);
  assert.equal(r.tasks[0].assigned_to,r.audit[0].newvalue);
  assert.equal(r.groupNames[id(60)],'Support');assert.equal(r.server,true);
  assert.ok(!JSON.stringify(r).includes(id(45)));
  assert.doesNotMatch(JSON.stringify(r),/comments|private text|correlation_id/);
  assert.equal(r.links.confirmed.length,1);
  assert.equal(r.links.catalogOnly.length,1);
  assert.ok(f.calls.every(c=>!/^\w{32}$/.test(c.table)));
});
test('exact REQ, RITM, SCTASK, ID and tagged sandbox scopes',async()=>{
  for(const [input,n] of [['REQ0000001',2],['SCTASK0000002',1],['RITM0000003',1],[id(3),1],['FLKBN0000000000',2]]){
    const f=fixture(),r=await f.run(input);
    assert.equal(r.error,undefined);assert.equal(r.items.length,n);
    assert.equal(r.tasks.length,n);
  }
  const f=fixture();
  assert.equal((await f.run('RITM0000002^ORactive=true')).error,'scope');
  assert.equal(f.calls.length,0);
  f.rows.sc_req_item[1].number='RITM0000002';
  assert.equal((await f.run('RITM0000002')).error,'ambiguous');
});
test('separates audit denial, pagination, hidden SLA rows, wrong parents and stale identities',async()=>{
  const f=fixture();
  f.respond=(table)=>table==='sys_audit'?new Response('secret',{status:403}):
    table==='task_sla'?Response.json({result:[]},{headers:{'X-Total-Count':'55'}}):null;
  const r=await f.run();
  assert.equal(r.audit,null);assert.equal(r.slas,null);assert.equal(r.tasks.length,2);
  assert.deepEqual([...r.notices],['audit-denied','sla-partial']);
  f.respond=(table)=>table==='sc_task'?Response.json({result:[{...f.rows.sc_task[0],request_item:id(88)}]}):null;
  assert.equal((await f.run('REQ0000001')).error,'rows');
  f.respond=table=>{if(table==='sys_audit')f.window.g_user.userID=id(33);};
  assert.equal((await f.run()).error,'stale');
});
test('throttle, changed records and absent flow link stop without fabricated results',async()=>{
  const f=fixture();
  f.respond=()=>new Response('private',{status:429});
  assert.equal((await f.run()).error,'http429');
  f.respond=table=>{if(table==='sys_audit')f.rows.sc_task[0].state='2';};
  assert.equal((await f.run()).error,'stale');
  f.rows.sc_cat_item=[];f.rows.sys_flow_context=[];
  assert.equal((await f.run()).error,'noCatalog');
});

function flowFixture(level='BASIC',origin){
  const f=fixture(origin),s=f.rows;
  const values=JSON.stringify([{name:'ah_short_description',value:'Access request'},
    {name:'ah_table_name',value:'sc_task'},{name:'ah_fields',value:''}]);
  s.sys_hub_action_instance_v2=[99,48].map((owner,i)=>({sys_id:id(72+i),flow:id(owner),ui_id:'ui-one',order:'1',
    parent_ui_id:'',action_type:id(56),'action_type_parent.internal_name':'create_catalog_task',values}));
  s.sys_flow_context[0].reporting=level;
  for(const task of s.sc_task)task.short_description='Access request';
  const typed=(table,n)=>({displayValue:id(n),value:{table,sys_id:{value:id(n)}}});
  f.entry={operationsCore:{state:'COMPLETE',startTime:'2026-01-02T00:00:00Z',endTime:'2026-01-02T00:06:00Z'}};
  if(level==='FULL'){
    f.entry.operationsInput={data:{ah_table_name:{value:'sc_task'},ah_requested_item:typed('sc_req_item',3)}};
    f.entry.operationsOutput={data:{'Catalog Task':typed('sc_task',13)}};
  }
  f.report={flowContext:{state:'COMPLETE',isTestRun:false,flowId:id(99)},flowReport:{
    operationsCore:{context:id(41)},actionOperationsReports:{[id(73)]:f.entry}}};
  return f;
}

test('5000 overlapping requests and contexts deliver 25 distinct recent items, then 25 more on opt-in only',async()=>{
  const f=flowFixture(),s=f.rows;
  const base=s.sc_req_item[1],ctx=s.sys_flow_context[0],child=s.sc_task[0];
  const many=fn=>Array.from({length:5000},(_,i)=>fn(i));
  s.sc_req_item=many(i=>({...base,number:'RITM'+(100000+i),sys_id:id(1000+i),flow_context:id(9000+i)}));
  s.sys_flow_context=many(i=>({...ctx,sys_id:id(9000+i),source_record:id(1000+i)}));
  s.sc_task=many(i=>({...child,request_item:id(1000+i),sys_id:id(15000+i),number:'SCTASK'+(20000+i)}));
  s.sys_audit=[];
  f.respond=(table,list,query,p)=>{
    if(!query.includes('ORDERBYDESCsys_created_on'))return;
    const offset=Number(p.get('sysparm_offset'));
    return Response.json({result:s[table].slice(offset,offset+25)},{headers:{'X-Total-Count':'5000'}});
  };
  const a=await f.run();
  assert.equal(a.error,undefined);assert.equal(a.items.length,25);assert.equal(a.tasks.length,25);
  assert.equal(a.links.queue.length,25);assert.equal(a.cursor.run,25);assert.equal(a.cursor.catalog,25);
  assert.equal(a.totals.run,5000);assert.equal(a.totals.catalog,5000);
  assert.ok(a.calls<25);
  const first=f.calls.filter(x=>x.query.includes('ORDERBYDESCsys_created_on'));
  assert.equal(first.length,2);
  assert.ok(first.every(c=>c.offset==='0'&&c.limit==='25'&&c.query.includes('sys_created_on>=')));
  const b=await f.run('',{cursor:a.cursor,seen:a.items.map(r=>r.sys_id)});
  assert.equal(b.error,undefined);assert.equal(b.items.length,25);
  assert.equal(b.cursor.until,a.cursor.until);
  assert.equal(new Set([...a.items,...b.items].map(r=>r.sys_id)).size,50);
  assert.ok(f.calls.every(c=>c.query!==null));
  const all=await f.run('',{days:0});
  assert.equal(all.items.length,25);
  assert.equal(f.calls.filter(c=>c.query.includes('ORDERBYDESCsys_created_on')).at(-1).query.includes('sys_created_on>='),false);
  const invalid=await f.run('',{inspect:all.links});
  assert.equal(invalid.error,'scope');
  assert.ok(f.calls.every(c=>c.query!==null));
});
test('a new context page already seen through catalog does not repeat any task or audit reads',async()=>{
  const f=fixture(),r=await f.run('',{cursor:{until:Date.now(),catalog:null,run:25},seen:[id(3)]});
  assert.equal(r.error,undefined);assert.equal(r.items.length,0);
  assert.ok(!f.calls.some(c=>['sc_task','sys_audit','task_sla'].includes(c.table)));
});
test('Full output vs Basic timing vs Off fallback, crossed parents and unzoned dates',async()=>{
  for(const level of ['BASIC','FULL','OFF']){
    const f=flowFixture(level),r=await f.run();
    assert.equal(r.links.facts.length,2);
    assert.equal(r.links.facts[0].source,'hint');
    assert.doesNotMatch(JSON.stringify(r),/Access request|short_description|ah_requested_item/);
    if(level==='OFF'){assert.equal(r.links.queue.length,0);continue;}
    const d=await f.run('',{inspect:r.links});
    assert.equal(d.facts[0].task,level==='FULL'?id(13):null);
    assert.equal(d.facts[0].ms,360000);
    assert.equal(d.calls,8); // Four access checks, three re-reads, one report.
    assert.doesNotMatch(JSON.stringify(d),/operationsInput|operationsOutput/);
    f.entry.operationsCore.startTime='2026-01-02 00:00:00';
    if(level==='FULL')f.entry.operationsOutput.data['Catalog Task'].value.sys_id.value=id(12);
    const invalid=await f.run('',{inspect:r.links});
    assert.equal(invalid.facts[0].ms,null);
    assert.equal(invalid.facts[0].task,null);
    f.report.flowContext.isTestRun=true;
    assert.equal((await f.run('',{inspect:r.links})).skipped.length,1);
    f.rows.sys_hub_flow[0].latest_snapshot=id(92);
    assert.equal((await f.run('',{inspect:r.links})).error,'stale');
  }
});
test('conflicting, dynamic, duplicate, or unavailable evidence does not invent Task IDs',async()=>{
  const f=flowFixture('OFF');
  f.rows.sys_flow_context[0].snapshot=id(77);
  f.rows.sc_task.push({...f.rows.sc_task[0],sys_id:id(21),number:'SCTASK0000021'});
  const r=await f.run();
  assert.equal(r.links.different,1);assert.equal(r.links.facts.length,0);
  f.rows.sc_task.pop();
  f.rows.sys_hub_action_instance_v2[0].values='invalid';
  assert.equal((await f.run()).links.facts.length,0);
  f.rows.sys_hub_flow=[];
  const blank=await f.run();
  assert.equal(blank.items.length,2);assert.ok(blank.notices.includes('definition-invalid'));
  const g=flowFixture();
  g.respond=table=>table==='sys_flow_context'?new Response('',{status:403}):null;
  const catalog=await g.run(id(12));
  assert.equal(catalog.items.length,1);assert.equal(catalog.links.facts[0].source,'hint');
  assert.equal(catalog.links.queue.length,0);
});
test('expensive audit is capped and omitted as a unit, preserving verified case records',async()=>{
  const f=fixture();
  f.respond=(table,list,query,p)=>{
    if(table!=='sys_audit')return;
    const start=Number(p.get('sysparm_offset'));
    const result=Array.from({length:100},(_,i)=>({...list[0],sys_id:id(500+start+i)}));
    return Response.json({result},{headers:{'X-Total-Count':'100000'}});
  };
  const r=await f.run();
  assert.equal(r.error,undefined);assert.equal(r.audit,null);assert.equal(r.items.length,2);
  assert.ok(r.notices.includes('audit-partial'));assert.ok(r.calls<=40);
  assert.equal(f.calls.filter(c=>c.table==='sys_audit').length,1);
});

function aggregateFixture(origin){
  const f=flowFixture('BASIC',origin),flow=id(99);
  f.rows.sys_hub_trigger_instance_v2=[];
  f.stats=(table,q,group)=>{
    if(table==='sys_flow_context')return [{flow,source_table:'sc_req_item',state:'COMPLETE',n:2}];
    if(table==='sc_req_item')return [{'flow_context.flow':flow,active:'true',approval:'requested',n:2}];
    const row={'request_item.flow_context.flow':flow,assignment_group:'',short_description:'Access request',active:'false',request_item:id(2)};
    if(group.includes('closed_at'))return [464,438,174,35].map(seconds=>({...row,sys_created_on:'2026-01-01 00:00:00',
      closed_at:new Date(Date.UTC(2026,0,1,0,0,seconds)).toISOString().slice(0,19).replace('T',' '),n:1}));
    return [{...row,n:4}];
  };
  f.respond=(table,list,q,p)=>{
    if(!p.has('sysparm_group_by'))return;
    const group=p.get('sysparm_group_by').split(',');
    const result=f.stats(table,q,group).map(row=>({stats:{count:String(row.n)},
      groupby_fields:group.map(field=>({field,value:row[field]})).reverse()}));
    return Response.json({result});
  };
  return f;
}
test('Recurring delays count distinct affected items, including an item with both aged and completed tasks',async()=>{
  const f=aggregateFixture(),stats=f.stats;
  f.stats=(table,q,keys)=>{
    if(table!=='sc_task')return stats(table,q,keys);
    const base=stats(table,q,keys)[0];
    const rows=[{...base,active:'true',request_item:id(2),n:2},{...base,request_item:id(2),n:1},
      {...base,request_item:id(3),n:1}].filter(r=>q.includes('^active=')?q.includes('^active='+r.active):true);
    if(keys.includes('request_item'))return rows;
    return rows.filter((r,i)=>i===rows.findIndex(x=>r.active===x.active)).map(r=>({...r,n:2}));
  };
  const {summary:s}=await f.run('',{overview:'run',minutes:60});
  for(const row of [s.groups[0],s.steps[0]]){
    assert.equal(row.delayedItems,2);
    assert.equal(row.agedTasks+row.slowTasks,4);
  }
  assert.doesNotMatch(JSON.stringify(s),new RegExp(id(2)+'|'+id(3)));
  assert.ok(f.calls.every(c=>!['sys_audit','task_sla'].includes(c.table)));
});
test('Inconsistent aggregate evidence never claims repetition or removes the baseline totals',async()=>{
  const f=aggregateFixture(),stats=f.stats;
  f.stats=(table,q,keys)=>keys.includes('request_item')?[]:stats(table,q,keys);
  const r=await f.run('',{overview:'run',minutes:5});
  assert.ok(r.notices.includes('repeat-partial'));
  assert.equal(r.summary.groups[0].slowTasks,2);
  assert.equal(r.summary.groups[0].delayedItems,undefined);
});
test('Large cohorts stay on low-cardinality server totals without fetching individual IDs',async()=>{
  const f=aggregateFixture(),stats=f.stats;
  f.stats=(table,q,keys)=>{
    assert.equal(keys.includes('request_item'),false);
    return stats(table,q,keys).map(r=>({...r,n:5000}));
  };
  const {summary:s}=await f.run('',{overview:'run',minutes:60});
  assert.equal(s.groups[0].slowTasks,5000);
  assert.equal(s.groups[0].delayedItems,undefined);
});
test('Saved wait settings survive Off and dynamic titles, but conflicting and dynamic inputs are not literals',async()=>{
  for(const [first,second,want] of [[true,'true',true],['false',false,false],['0','1',null],
      ['${script}','${script}',null],[{value:true,scriptActive:true},true,null],[true,{value:true,variable:'pill'},null]]){
    const f=flowFixture('OFF');
    for(const [i,row] of f.rows.sys_hub_action_instance_v2.entries()){
      const value=[first,second][i];
      row.values=JSON.stringify([{name:'ah_short_description',value:'${private}'},
        {name:'ah_wait',...typeof value==='object'?value:{value}}]);
    }
    const r=await f.run();
    assert.equal(r.links.steps[0].wait,want);assert.equal(r.links.runs[0].reporting,'OFF');
    assert.equal(r.links.queue.length,0);assert.equal(r.links.facts.length,0);
    assert.doesNotMatch(JSON.stringify(r),/private|scriptActive|ah_wait/);
  }
});
test('Zero-count design overview uses saved-only definitions without creating links, hints or reports',async()=>{
  const f=aggregateFixture();f.stats=()=>[];
  const flow=f.rows.sys_hub_flow[0];
  flow.master_snapshot='';flow.latest_snapshot='';
  f.rows.sys_hub_action_instance_v2=f.rows.sys_hub_action_instance_v2.slice(0,1);
  f.rows.sys_hub_flow_logic_instance_v2=[{flow:id(99),sys_id:id(51),logic_definition:id(98),parent_ui_id:'',ui_id:'loop',order:'2'}];
  const r=await f.run('',{overview:'run',design:true,logic:{FOR_EACH:id(98)}});
  assert.equal(r.summary.design.savedOnly,true);assert.equal(r.summary.design.version,null);
  assert.equal(r.summary.design.steps[1].logic,'FOR_EACH');
  assert.equal(r.summary.steps.length,0);assert.doesNotMatch(JSON.stringify(r),/Access request/);
  assert.equal(f.calls.filter(c=>c.table==='sys_hub_flow').length,1);
  const sample=await f.run();
  assert.equal(sample.links.facts.length,0);assert.equal(sample.links.queue.length,0);
});
test('HTTP 404 is not labelled as a permission failure and partial definitions stay visible',async()=>{
  const f=flowFixture();
  f.respond=table=>table==='sys_audit'?new Response('',{status:404}):null;
  f.rows.sys_hub_action_instance_v2[0].order='3';
  const r=await f.run();
  assert.ok(r.notices.includes('audit-missing'));assert.ok(!r.notices.includes('audit-denied'));
  assert.ok(r.notices.includes('definition-partial'));assert.equal(r.links.steps.length,0);
});
test('Wait types come from shared operation metadata, not an action name or a fixed Flow ID',async()=>{
  const {operations,dependencies}=require('../extension/bottleneck-evidence');
  const f=flowFixture('OFF');
  for(const action of f.rows.sys_hub_action_instance_v2)action['action_type_parent.internal_name']='wait_for_condition';
  const r=await f.run('',{operations});
  assert.equal(dependencies(r.links.steps)[0].type,'condition');
  f.rows.sys_hub_action_instance_v2[0]['action_type_parent.internal_name']='different';
  const bad=await f.run('',{operations});
  assert.equal(dependencies(bad.links.steps)[0].type,'other');
});
test('Inspecting five contexts reuses the access and record checks',async()=>{
  const f=flowFixture(),{links}=await f.run();
  const [ctx]=f.rows.sys_flow_context,ritm=f.rows.sc_req_item[1];
  for(let i=1;i<5;i++){
    const context=id(100+i),rid=id(200+i);
    f.rows.sys_flow_context.push({...ctx,sys_id:context,source_record:rid});
    f.rows.sc_req_item.push({...ritm,sys_id:rid,flow_context:context});
    links.queue.push({...links.queue[0],context,rid,children:[]});
  }
  const before=f.calls.length+f.auth.length;
  const details=await f.run('',{inspect:links});
  assert.equal(details.calls,12);
  assert.equal(f.calls.length+f.auth.length-before,12);
  assert.equal(f.calls.filter(c=>links.queue.some(q=>q.context===c.table)).length,5);
});
test('Studio parallel pairs must match the saved order, branch and container',async()=>{
  const {dependencies}=require('../extension/bottleneck-evidence');
  const logic={DO_IN_PARALLEL:id(98),WAIT_FOR_A_DURATION:id(97),IF:id(95)};
  const parallel=(mutate=()=>{})=>{
    const f=flowFixture('OFF');
    for(const a of f.rows.sys_hub_action_instance_v2)a.order='6';
    f.rows.sys_hub_flow_logic_instance_v2=[99,48].flatMap(owner=>{
      const rows=[
        ['1',98,'root',''],['2',96,'left','root'],['2➛3',97,'timerA','left'],
        ['4',96,'right','root'],['4➛5',97,'timerB','right']
      ].map(([order,type,ui_id,parent_ui_id],i)=>({sys_id:id(owner*10+i),flow:id(owner),
        order,logic_definition:id(type),ui_id,parent_ui_id}));
      mutate(rows,owner);
      return rows;
    });
    return f.run('',{logic});
  };
  const good=await parallel();
  assert.ok(!good.notices.includes('definition-partial'));
  assert.deepEqual(Array.from(good.links.steps,s=>s.order),[1,2,3,4,5,6]);
  const timers=dependencies(good.links.steps).filter(s=>s.type==='timer');
  assert.deepEqual(timers[0].ancestors.map(a=>a.type),['parallel','lane']);
  assert.deepEqual(Array.from(timers,s=>[s.laneOrder,s.order,s.status,s.parallel,s.successor]),
    [[2,3,'candidate',true,null],[4,5,'candidate',true,null]]);
  for(const change of [
    rows=>rows[2].order='1➛3',rows=>rows[2].order='2➛7',rows=>rows[2].order='2➛3➛4',
    rows=>rows[2].parent_ui_id='right',rows=>rows[1].parent_ui_id='absent',
    rows=>rows[1].logic_definition=logic.IF,rows=>rows[0].logic_definition=logic.IF,
    rows=>rows[3].order='3',rows=>rows[3].order='1',(rows,owner)=>{if(owner===99)rows[2].order='3'}
  ]){
    const bad=await parallel(change);
    assert.ok(bad.notices.includes('definition-partial'));
    assert.ok(!bad.links.steps.some(s=>s.ui==='timerA'));
  }
});
test('Basic waiting requires both context and action. Bare NOT_READY and iterations are not observations',async()=>{
  const f=flowFixture();
  f.rows.sys_flow_context[0].state=f.report.flowContext.state='WAITING';
  const r=await f.run();
  const run=()=>f.run('',{inspect:r.links});
  f.entry.operationsCore.state='NOT_READY';assert.equal((await run()).facts.length,0);
  f.entry.operationsCore.state='WAITING';
  const result=await run();
  assert.equal(result.facts[0].waiting,true);assert.equal(result.facts[0].ms,null);
  f.report.flowReport.iterationOperationsReports={iteration:{}};
  const skip=await run();assert.ok(skip.notices.includes('report-iteration'));assert.equal(skip.facts.length,0);
});
test('Basic observes a started Catalog Task wait without inventing a duration or a task link',async()=>{
  const {dependencies}=require('../extension/bottleneck-evidence');
  const f=flowFixture();
  for(const a of f.rows.sys_hub_action_instance_v2)a.values=JSON.stringify([{name:'ah_wait',value:'true'}]);
  f.rows.sys_flow_context[0].state=f.report.flowContext.state='WAITING';
  const report=f.report.flowReport.operationsCore;
  report.state='NOT_READY';
  const core=f.entry.operationsCore={state:'NOT_READY',startTime:'2026-01-02 00:00:00',runTime:'66'};
  const {links}=await f.run('RITM0000003');
  const inspect=async()=> (await f.run('RITM0000003',{inspect:links})).facts;
  const facts=await inspect(),[row]=dependencies(links.steps,facts);
  assert.deepEqual([row.status,row.waiting,row.startedWait,row.overlaps.length],['observed',1,1,0]);
  assert.deepEqual([facts[0].task,facts[0].start,facts[0].ms,facts[0].done],[null,null,null,false]);
  for(const [obj,field,values] of [
    [core,'startTime',[undefined,'','2026-02-30 00:00:00','2099-01-01T00:00:00Z']],
    [core,'endTime',['2026-01-02 00:00:01']],[core,'state',['NOT_RUN','COMPLETE']],[core,'error',[true]],
    [report,'error',[true]],[report,'endTime',['2026-01-02 00:00:01']],[report,'state',['COMPLETE']],
    [f.report.flowContext,'state',['COMPLETE']],[links.steps[0],'creator',[false]],[links.steps[0],'wait',[null,false]],
    [f.entry,'operationsInput',[{data:{ah_wait:null}},{data:{ah_wait:{value:'false'}}},{data:{ah_wait:{value:'invalid'}}}]]
  ]){
    const original=obj[field];
    for(const value of values){
      obj[field]=value;
      assert.equal((await inspect()).some(f=>f.waiting),false,field+' '+value);
    }
    obj[field]=original;
  }
  links.steps[0].wait=null;
  f.entry.operationsInput={data:{ah_wait:{value:'true'}}};
  core.startTime='2026-01-02T00:00:00Z';
  assert.equal((await inspect())[0].waiting,true);
  links.steps[0].wait=false;
  assert.equal((await inspect()).some(f=>f.waiting),false);
  // A completed run cannot keep a waiting observation from a previous sample.
  f.rows.sys_flow_context[0].state=f.report.flowContext.state=report.state=core.state='COMPLETE';
  const stale=await f.run('RITM0000003',{inspect:links});
  assert.equal(stale.skipped.length,1);
  assert.equal(stale.facts.length,0);
  const fresh=await f.run('RITM0000003');
  const closed=await f.run('RITM0000003',{inspect:fresh.links});
  const [released]=dependencies(fresh.links.steps,closed.facts);
  assert.equal(closed.facts[0].done,true);
  assert.deepEqual([released.waiting,released.startedWait,released.status],[0,0,'candidate']);
});
test('Aggregate counts from real PDI intervals match both long tasks without a minute date operator',async()=>{
  const f=aggregateFixture(),r=await f.run('',{overview:'run',minutes:5});
  const s=r.summary;
  assert.deepEqual([s.runs,s.items,s.open,s.approval,s.old,s.tasks,s.openTasks,s.slowTasks],[2,2,2,2,2,4,0,2]);
  assert.equal(s.steps[0].slowTasks,2);
  assert.ok(f.calls.filter(c=>c.query.includes('short_descriptionIN')).every(c=>c.query.includes('flow_context.snapshot='+id(49))));
  assert.equal(s.groups[0].slowTasks,2);
  assert.equal(s.groups[0].delayedItems,1);
  assert.equal(s.steps[0].delayedItems,1);
  assert.ok(f.calls.every(c=>!c.query.includes('@minute')&&!['sys_audit','task_sla'].includes(c.table)));
  assert.doesNotMatch(JSON.stringify(r),/Access request|2026-01-01|short_description/);
});
test('Two catalog steps keep the same three delayed parents as the blocking tasks close, without execution details',async()=>{
  // Measured durations in seconds. The two tasks of each request start together.
  const pairs=[[77,96],[44,85],[68,6669],[63,6663],[41,6625]];
  const names=['Initial check','Provision access'];
  const f=aggregateFixture(),base=f.stats;
  f.report=undefined;
  f.rows.sys_hub_action_instance_v2=f.rows.sys_hub_action_instance_v2.flatMap((action,i)=>
    names.map((name,j)=>({...action,sys_id:id(72+i+2*j),ui_id:'step-'+j,order:String(j+1),
      values:JSON.stringify([{name:'ah_short_description',value:name},{name:'ah_table_name',value:'sc_task'},
        {name:'ah_fields',value:''},{name:'ah_wait',value:j===1}])})));
  const stamp=seconds=>new Date(Date.UTC(2026,0,1,0,0,seconds)).toISOString().slice(0,19).replace('T',' ');
  for(const [open,minutes,delayed] of [[3,5,3],[2,5,3],[0,5,3],[0,60,3],[0,1440,0]]){
    f.stats=(table,q,keys)=>{
      if(table==='sys_flow_context')return [{state:'COMPLETE',n:pairs.length-open},{state:'WAITING',n:open}]
        .filter(r=>r.n).map(r=>({...r,flow:id(99),source_table:'sc_req_item'}));
      if(table==='sc_req_item')return [{...base(table,q,keys)[0],n:pairs.length}];
      const hours=q.match(/@hour@before@(\d+)/);
      const buckets=new Map();
      pairs.forEach((pair,i)=>pair.forEach((duration,j)=>{
        const active=String(j===1&&i>=pairs.length-open);
        if(q.includes('^active=')&&!q.includes('^active='+active)||hours&&duration<=3600*Number(hours[1]))return;
        const row={'request_item.flow_context.flow':id(99),active,assignment_group:'',short_description:names[j],
          request_item:id(100+i),sys_created_on:stamp(i*60),closed_at:active==='true'?'':stamp(i*60+duration)};
        const key=JSON.stringify(keys.map(k=>row[k]));
        buckets.set(key,{...row,n:(buckets.get(key)?.n||0)+1});
      }));
      return [...buckets.values()];
    };
    const {summary:s}=await f.run('',{overview:'run',minutes});
    assert.deepEqual([s.runs,s.waiting,s.items,s.tasks,s.openTasks],[5,open,5,10,open]);
    const metrics=row=>[row.order,row.wait,row.tasks,row.agedTasks,row.slowTasks,row.delayedItems??0];
    assert.deepEqual(metrics(s.steps.find(r=>r.order===1)),[1,false,5,0,0,0]);
    assert.deepEqual(metrics(s.steps.find(r=>r.order===2)),[2,true,5,open,delayed-open,delayed]);
    if(delayed)assert.equal(s.steps[0].order,2);
    assert.equal(s.groups[0].delayedItems??0,delayed);
  }
  assert.ok(f.calls.every(c=>!['sys_audit','task_sla'].includes(c.table)&&!/^\w{32}$/.test(c.table)));
});
test('Catalog aggregate and detail use the same validated task completion state',async()=>{
  const f=aggregateFixture(),taskDone='90';
  const r=await f.run('',{overview:'run',taskDone,minutes:5});
  assert.equal(r.summary.slowTasks,2);
  const filtered=()=>f.calls.filter(c=>c.table==='sc_task'&&c.query.includes('closed_atISNOTEMPTY'));
  assert.ok(filtered().length>=2);
  const n=filtered().length;
  f.rows.sc_task=[];
  await f.run('',{target:{kind:'slowTasks',cohort:'run'},taskDone,minutes:5,cursor:{until:r.summary.until}});
  assert.equal(filtered().length,n+1);
  assert.ok(filtered().every(c=>c.query.includes('^state=90^')));
  const bad=aggregateFixture();
  assert.equal((await bad.run('',{overview:'run',taskDone:'3^ORactive=true'})).error,'scope');
  assert.equal(bad.calls.length,0);
});
test('Five-minute aggregate never downloads unbounded date buckets and never treats unknown as zero',async()=>{
  const f=aggregateFixture(),stats=f.stats;
  f.stats=(table,q,group)=>{
    const rows=stats(table,q,group);
    if(table==='sc_task')rows[0].n=5000;
    return rows;
  };
  const r=await f.run('',{overview:'run',minutes:5});
  assert.equal(r.summary.tasks,5000);
  assert.equal(r.summary.slowTasks,null);
  assert.ok(r.notices.includes('minutes-partial'));
  assert.ok(f.calls.every(c=>!c.query.includes('closed_at')));
});
test('Mismatched scope, duplicate aggregate groups and unparseable timestamps are not accepted as evidence',async()=>{
  const f=aggregateFixture(),stats=f.stats;
  f.stats=(table,q,group)=>{
    const rows=stats(table,q,group);
    if(table==='sys_flow_context')rows[0].flow=id(88);
    if(table==='sc_task'&&group.includes('closed_at'))rows[0].closed_at='invalid';
    return rows;
  };
  const r=await f.run('',{overview:'run',minutes:5});
  assert.equal(r.summary.runs,null);assert.equal(r.summary.slowTasks,null);
  f.stats=(table,q,group)=>stats(table,q,group).flatMap(r=>[r,r]);
  assert.equal((await f.run('',{overview:'run'})).summary.items,null);
});
test('Custom trigger separates five executions from three source records, including one without a number',async()=>{
  const f=aggregateFixture(),table='x_acme_app_repair',flow=id(99);
  f.rows.sys_hub_trigger_instance_v2=[{sys_id:id(87),flow,trigger_inputs:JSON.stringify([{name:'table',value:table}])}];
  f.rows[table]=[0,1,2].map(i=>({sys_id:id(i+101),state:i?'closed':'cancelled',number:i?'FIX000'+i:''}));
  f.stats=(name,q,group)=>name===table?[{state:'closed',n:2},{state:'cancelled',n:1}]:
    group.includes('source_record')?f.rows[table].map((r,i)=>({flow,source_record:r.sys_id,state:'COMPLETE',n:i===2?1:2})):
      [{flow,state:'COMPLETE',source_table:table,n:5}];
  const r=await f.run('',{overview:'run'});
  assert.equal(r.summary.runs[0].count,5);assert.equal(r.summary.states[0].count,2);
  assert.equal(r.summary.cohort,'source');
  assert.ok(!f.calls.some(c=>c.table==='sc_req_item'||c.table===table&&!c.query.includes('sys_created_on')));
  const source={table,run:false,state:null};
  const p=await f.run('',{source,cursor:{until:r.summary.until}});
  assert.equal(p.source.records.length,3);
  assert.equal(p.source.records[0].number,'');
  assert.equal(p.source.records[0].hits[0].count,2);
  assert.equal((await f.run('',{source:{...source,table:'sys_user'}})).error,'scope');
  assert.equal((await f.run('',{source:{...source,state:'closed^ORx=1'}})).error,'scope');
});

test('Task action requires verified type metadata, including a missing snapshot parent and conflicting names',async()=>{
  for(const mode of ['snapshot','other','conflict','missing']){
    const f=flowFixture(),s=f.rows;
    const name='action_type_parent.internal_name';
    for(const row of s.sys_hub_action_instance_v2){
      row.action_type=id(1001);
      delete row[name];
    }
    if(mode==='conflict')s.sys_hub_action_instance_v2[0][name]='delete_record';
    s.sys_hub_action_type_snapshot=mode==='missing'?[]:[{sys_id:id(1001),parent_action:id(1002),
      'parent_action.internal_name':mode==='other'?'unrelated_action':'create_catalog_task'}];
    const r=await f.run();
    assert.equal(r.error,undefined);
    assert.equal(r.links.facts.filter(f=>f.source==='hint').length,mode==='snapshot'?2:0);
    assert.equal(f.calls.filter(c=>c.table==='sys_hub_action_type_snapshot').length,1);
  }
});

test('Current trigger wins over mixed historical runs. Only paired PDI fixtures are shown, never counted',async()=>{
  for(const [origin,table,tag] of [['https://dev123.service-now.com','u_asset_intake','ASSET'],
    ['https://dev123.service-now.com','x_acme_ops_order','REPAIR'],['https://acme.service-now.com','u_orders','ORDER']]){
    const f=aggregateFixture(origin),flow=id(99),source={table,run:false,state:null};
    f.rows.sys_hub_trigger_instance_v2=[{sys_id:id(87),flow,trigger_inputs:JSON.stringify([{name:'table_name',value:table}])}];
    f.rows[table]=[{sys_id:id(40),state:'open',number:'JOB0001'}];
    f.stats=(name,q,group)=>name===table?[{state:'open',n:1}]:group.includes('source_record')?
      [{flow,source_record:id(40),state:'WAITING',n:2}]:
      [{flow,state:'WAITING',source_table:table,n:2},{flow,state:'COMPLETE',source_table:'sc_req_item',n:8}];
    const correlation_id='FLK-'+tag+'-'+id(40);
    f.rows.sc_req_item=[{sys_id:id(45),number:'RITM0000011',request:id(46),flow_context:'',cat_item:'',correlation_id}];
    f.rows.sc_request=[{sys_id:id(46),number:'REQ0000012',correlation_id}];
    const {summary}=await f.run('',{overview:'run'});
    assert.equal(summary.table,table);
    assert.equal(summary.runs.length,1);
    assert.equal(summary.runs[0].count,2);
    const page=async()=>(await f.run('',{source,cursor:{until:summary.until}})).source;
    const result=await page();
    assert.equal(result.records[0].hits[0].count,2);
    if(origin.includes('acme.')){
      assert.equal(result.examples.length,0);
      assert.ok(!f.calls.some(c=>['sc_req_item','sc_request'].includes(c.table)));
      continue;
    }
    assert.equal(result.examples[0].source,id(40));
    assert.ok(f.calls.some(c=>c.table==='sc_req_item'&&c.query.includes('ENDSWITH-'+id(40))));
    f.rows.sc_request[0].correlation_id='FLK-OTHER-'+id(40);
    assert.equal((await page()).examples.length,0);
    f.rows.sc_request[0].correlation_id=correlation_id;
    delete f.rows.sc_req_item[0].flow_context;
    assert.equal((await page()).examples.length,0);
  }
});
function recordFixture(table){
  const f=aggregateFixture(),flow=id(99);
  f.rows.sys_hub_trigger_instance_v2=[{sys_id:id(87),flow,trigger_inputs:JSON.stringify([{name:'table',value:table}])}];
  f.rows[table]=[{sys_id:id(3),number:'CASE0001',assigned_to:id(45),assignment_group:id(60),active:'true',state:'1'}];
  Object.assign(f.rows.sys_flow_context[0],{source_table:table,started:'2026-01-01 10:00:00',ended:'2026-01-01 10:02:01'});
  f.stats=(name,q,g)=>name===table?[{state:'1',n:1}]:[{flow,source_table:table,snapshot:id(49),state:'COMPLETE',n:1}];
  return f;
}
test('Unsupported sources use a design-only overview and never substitute catalog totals',async()=>{
  const f=recordFixture('unlisted_table');
  const r=await f.run('',{overview:'run',design:true});
  assert.equal(r.summary.cohort,'design');assert.equal(r.summary.runs,1);
  assert.equal(r.summary.items,undefined);assert.ok(r.notices.includes('source-unsupported'));
  assert.equal(r.summary.design.steps.length,1);
  assert.ok(!f.calls.some(c=>['sc_task','sc_req_item','unlisted_table'].includes(c.table)));
  const p=await f.run('',{source:{table:'unlisted_table',run:false}});
  assert.equal(p.error,'scope');
});
test('Saved standard and custom triggers share scope checks, Basic clocks and verified record links',async()=>{
  for(const table of ['incident','change_request','change_task','problem','problem_task','u_service','x_demo_order']){
    const f=recordFixture(table);
    const {summary}=await f.run('',{overview:'run'});
    assert.equal(summary.cohort,'source');assert.equal(summary.table,table);
    const r=await f.run('',{history:{table,expected:1}});
    assert.equal(r.history.runs[0].ms,121000);assert.equal(r.history.records[0].team,'Support');
    assert.ok(!JSON.stringify(r.history).includes(id(45)));
    assert.equal(r.history.latest,id(49));
    assert.equal(f.calls.some(c=>c.table===id(41)),false);
    const d=await f.run('',{measure:{table,ids:[id(41)],version:id(49)}});
    assert.equal(d.facts[0].ms,360000);assert.equal(d.facts[0].task,null);
    assert.equal(d.facts[0].context,id(41));
    assert.equal((await f.run('',{history:{table:'sys_user',expected:1}})).error,'scope');
    assert.equal((await f.run('',{history:{table,expected:3}})).error,'stale');
    assert.equal((await f.run('',{measure:{table,ids:[id(41)],version:id(1)}})).error,'stale');
  }
});
test('Record impact is opt-in, scope checked, anonymized and stable before and after the history read',async()=>{
  for(const table of ['incident','change_request','problem','u_service','x_demo_order']){
    const f=recordFixture(table),source={table,run:false,state:null};
    Object.assign(f.rows[table][0],{closed_at:'',approval:'requested',sys_created_on:'2026-12-23 03:00:00'});
    f.rows.sys_audit=[{sys_id:id(90),documentkey:id(3),tablename:table,fieldname:'assigned_to',
      oldvalue:'',newvalue:id(45),sys_created_on:'2026-12-23 03:10:00',record_checkpoint:'1'},
      {sys_id:id(91),documentkey:id(3),tablename:table,fieldname:'assignment_group',
      oldvalue:'',newvalue:id(60),sys_created_on:'2026-12-23 03:05:00',record_checkpoint:'2'}];
    assert.equal((await f.run('',{source})).source.trace,null);
    assert.ok(!f.calls.some(c=>c.table==='sys_audit'));
    source.impact=true;
    const r=await f.run('',{source});
    assert.equal(r.error,undefined);assert.equal(r.source.trace.groupNames[id(60)],'Support');
    assert.equal(r.source.trace.items[0].assigned_to,r.source.trace.audit[0].newvalue);
    assert.ok(!JSON.stringify(r).includes(id(45)));
    assert.equal(f.calls.filter(c=>c.table==='sys_audit').length,1);
    assert.equal((await f.run('',{source:{...source,table:'sys_user'}})).error,'scope');
    f.respond=(name)=>{if(name==='sys_audit')f.rows[table][0].state='changed';};
    assert.equal((await f.run('',{source})).error,'stale');
  }
});
test('Only an observed approval interval triggers a bounded reference and decision check without identities',async()=>{
  const f=fixture();
  f.rows.sys_audit=[{sys_id:id(90),documentkey:id(2),tablename:'sc_req_item',fieldname:'approval',
    oldvalue:'',newvalue:'requested',sys_created_on:'2026-12-23 03:10:00',record_checkpoint:'1'}];
  f.rows.sysapproval_approver=[{sys_id:id(84),sysapproval:id(2),state:'approved',approver:id(79),sys_created_on:'2026-12-23 03:10:01'}];
  f.respond=(table,list,q)=>q.includes('^fieldname=state')?Response.json({result:[
    {sys_id:id(85),documentkey:id(84),tablename:'sysapproval_approver',fieldname:'state',
      oldvalue:'requested',newvalue:'approved',sys_created_on:'2026-12-23 03:12:00'}]}):null;
  const r=await f.run('REQ0000001');
  assert.equal(r.approvalProof[id(2)][0].changes[0].at,'2026-12-23 03:12:00');
  assert.ok(!JSON.stringify(r).includes(id(79))&&!JSON.stringify(r).includes(id(84)));
  f.respond=table=>table==='sysapproval_approver'?new Response('',{status:403}):null;
  const limited=await f.run('REQ0000001');
  assert.ok(limited.notices.includes('approvals-denied'));assert.equal(limited.items.length,2);
  assert.equal(limited.approvalProof,null);
});
test('Audit denial preserves the original record with no invented residence',async()=>{
  const f=recordFixture('incident');
  f.respond=table=>table==='sys_audit'?new Response('',{status:403}):null;
  const r=await f.run('',{source:{table:'incident',run:false,impact:true}});
  assert.equal(r.source.trace.audit,null);
  assert.ok(r.notices.includes('audit-denied'));
});
test('Missing source, unavailable clocks, disabled reporting and a large execution cohort',async()=>{
  const table='incident',f=recordFixture(table),history={table,expected:1};
  f.rows[table]=[];
  Object.assign(f.rows.sys_flow_context[0],{ended:'',reporting:'OFF'});
  const p=await f.run('',{history});
  assert.equal(p.history.runs[0].ms,null);assert.equal(p.history.runs[0].readable,false);
  assert.ok(p.notices.includes('source-partial'));
  const d=await f.run('',{measure:{table,ids:[id(41)],version:id(49)}});
  assert.equal(d.facts.length,0);assert.ok(!f.calls.some(c=>c.table===id(41)));
  const g=recordFixture('problem');
  g.stats=()=>[{flow:id(99),source_table:'problem',snapshot:id(49),state:'COMPLETE',n:5000}];
  const orig=g.respond;
  g.respond=(name,list,q,params)=>orig(name,list,q,params)||
    (name==='sys_flow_context'?Response.json({result:Array.from({length:25},(_,i)=>({...list[0],sys_id:id(400+i)}))},
      {headers:{'X-Total-Count':'5000'}}):null);
  const h=await g.run('',{history:{table:'problem',expected:5000}});
  assert.equal(h.history.groups[0].n,5000);assert.equal(h.history.runs.length,25);
  assert.equal(h.history.cursor.history,25);assert.ok(g.calls.length<=6);
});
test('Version aggregation may be unavailable without losing record evidence',async()=>{
  const f=recordFixture('incident');
  f.respond=(name,list,q,p)=>p.has('sysparm_group_by')?new Response(null,{status:403}):null;
  const h=await f.run('',{history:{table:'incident',expected:1}});
  assert.equal(h.history.groups,null);assert.equal(h.history.records.length,1);
  assert.ok(h.notices.includes('versions-denied'));
});
test('A changing version distribution cannot be joined to stale Context rows',async()=>{
  const f=recordFixture('incident'),history={table:'incident',expected:1};
  f.rows.sys_flow_context[0].snapshot=id(350);
  assert.equal((await f.run('',{history})).error,'stale');
  Object.assign(f.rows.sys_flow_context[0],{snapshot:id(49),run_time:'866',ended:''});
  const {runs}= (await f.run('',{history})).history;
  assert.equal(runs[0].runtime,866);assert.equal(runs[0].ms,null);
});

test('Detailed group metrics use scoped IDs and duration definitions only and survive audit denial',async()=>{
  const f=fixture();
  const m={sys_id:id(85),id:id(12),'definition.field':'assignment_group','definition.table':'sc_task',
    'definition.type':'field_value_duration',field_value:id(60),start:'2026-12-23 03:00:00',end:'',calculation_complete:'false',value:'hidden'};
  f.rows.metric_instance=[m];
  f.respond=(table,list,query,params)=>{
    if(table==='sys_audit')return new Response('',{status:403});
    if(table==='metric_instance'){
      assert.equal(query,'idIN'+id(12)+','+id(13)+'^definition.field=assignment_group^definition.type=field_value_duration');
      assert.ok(!params.get('sysparm_fields').split(',').includes('value'));
    }
  };
  const r=await f.run('REQ0000001');
  assert.equal(r.groupMetrics[0].group,id(60));assert.equal(r.audit,null);
  assert.equal(f.calls.filter(x=>x.table==='metric_instance').length,1);
  assert.ok(!JSON.stringify(r).includes('hidden'));
  for(const change of [{id:id(98)},{'definition.field':'assigned_to'},{'definition.type':'script'},{'definition.table':'incident'}]){
    f.rows.metric_instance=[{...m,...change}];
    const bad=await f.run('REQ0000001');assert.equal(bad.groupMetrics,null);assert.ok(bad.notices.includes('metrics-invalid'));
  }
});
test('No group metric lookup with an existing assignment event and optional denial does not lose records',async()=>{
  const f=fixture();
  f.respond=table=>table==='metric_instance'?new Response('',{status:403}):null;
  const r=await f.run('REQ0000001');assert.equal(r.items.length,2);assert.ok(r.notices.includes('metrics-denied'));
  f.rows.sys_audit=[12,13].map(i=>({documentkey:id(i),fieldname:'assignment_group',newvalue:id(60),oldvalue:'',
    sys_id:id(i+50),tablename:'sc_task'}));
  const x=await f.run('REQ0000001');assert.equal(x.groupMetrics.length,0);
  assert.equal(f.calls.filter(c=>c.table==='metric_instance').length,1);
});

function configurePolicy(f){
  const updated='2025-01-01 00:00:00';
  Object.assign(f.rows.sc_task[0],{sys_updated_on:'2026-01-05 00:00:00',sys_created_on:'2026-01-05 00:00:00',
    sys_mod_count:'0',assigned_to:''});
  f.rows.sys_audit=[];
  f.rows.sys_dictionary=['','assignment_group','assigned_to'].map((element,n)=>({
    sys_id:id(200+n),name:n?'task':'sc_task',element,attributes:'',audit:n?'false':'true',sys_updated_on:updated}));
  return f.rows.sys_dictionary;
}
test('Assignment collection restricts blank metrics and emits only dated field policy booleans',async()=>{
  const f=fixture(),config=configurePolicy(f);
  config[1].attributes='unused=private-text';
  f.respond=(table,list,query)=>{if(table==='metric_instance'){
    if(!query.includes('definition.field=assigned_to'))return Response.json({result:[]});
    assert.ok(query.endsWith('^field_valueISEMPTY'));
    return Response.json({result:[{sys_id:id(400),id:id(12),'definition.field':'assigned_to',
      'definition.type':'field_value_duration','definition.table':'task',field_value:'',
      start:'2026-01-05 00:00:00',end:'',calculation_complete:'false'}]});
  }};
  const x=await f.run('REQ0000001'),e=x.assignmentEvidence[id(12)];
  assert.equal(e.coverage.assignment_group,true);assert.equal(e.coverage.assigned_to,true);
  assert.equal(e.vacancies.length,1);assert.equal(e.vacancies[0].complete,'false');
  assert.ok(!JSON.stringify(x).includes('private-text'));
  for(const name of ['sys_dictionary','sys_dictionary_override'])assert.equal(f.calls.filter(c=>c.table===name).length,1);
});
test('Field exclusions, attribute overrides, policy dates and permission failures cannot upgrade snapshots',async()=>{
  const f=fixture(),config=configurePolicy(f);
  const get=async()=>(await f.run('REQ0000001')).assignmentEvidence[id(12)].coverage;
  config[1].attributes='no_audit=true';assert.equal((await get()).assignment_group,undefined);
  config[0].attributes='audit_type=whitelist';assert.equal((await get()).assigned_to,undefined);
  config[2].attributes='audit=true';assert.equal((await get()).assigned_to,true);
  f.rows.sys_dictionary_override=[{sys_id:id(265),element:'assigned_to',name:'sc_task',attributes_override:'true'}];
  assert.equal((await get()).assigned_to,undefined);
  f.rows.sys_dictionary_override=[];config[2].sys_updated_on='2026-01-08 00:00:00';assert.equal((await get()).assigned_to,undefined);
  f.respond=table=>table==='sys_dictionary'?new Response('',{status:403}):null;
  const x=await f.run('REQ0000001');assert.equal(x.items.length,2);assert.ok(x.notices.includes('policy-denied'));
  f.respond=table=>table==='sys_audit'?new Response('',{status:403}):null;
  const y=await f.run('REQ0000001');assert.equal(y.audit,null);assert.equal(y.assignmentEvidence[id(12)].coverage.assigned_to,undefined);
});
test('A nonempty assignee metric is rejected, and no assignee identifier leaves the collector',async()=>{
  const f=fixture();configurePolicy(f);
  f.respond=(table,list,query)=>table==='metric_instance'&&query.includes('definition.field=assigned_to')?
    Response.json({result:[{sys_id:id(400),id:id(12),'definition.field':'assigned_to',
      'definition.type':'field_value_duration','definition.table':'task',field_value:id(899)}]}):null;
  const r=await f.run('REQ0000001');
  assert.ok(r.notices.includes('vacancy-invalid'));assert.equal(r.assignmentEvidence[id(12)].vacancies.length,0);
  assert.ok(!JSON.stringify(r).includes(id(899)));
});

test('Unrelated update numbers arrive without field values, journal content or source identifiers',async()=>{
  const f=fixture();configurePolicy(f);f.rows.sc_task[0].sys_mod_count='1';
  f.respond=(table,list,query,params)=>{
    if(table!=='sys_audit'||!query.includes('fieldname!='))return;
    assert.ok(!/oldvalue|newvalue/.test(params.get('sysparm_fields')));
    return Response.json({result:[{sys_id:id(555),tablename:'sc_task',documentkey:id(12),fieldname:'private_column',
      oldvalue:'sensitive',sys_created_on:'2026-01-05 00:00:00',record_checkpoint:'1'}]});
  };
  const x=await f.run('REQ0000001');assert.equal(x.assignmentEvidence[id(12)].checkpoints.length,1);
  assert.doesNotMatch(JSON.stringify(x),/sensitive|private_column/);
  assert.equal(f.calls.filter(c=>c.table==='sys_audit').length,2);
});
