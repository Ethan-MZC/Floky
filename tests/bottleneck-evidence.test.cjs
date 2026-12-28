const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dependencies,diagnose}=require('../extension/bottleneck-evidence');
const step=(key,more={})=>({key,ui:'ui-'+key,order:key,kind:'action',...more});
const task=step(5,{creator:true,wait:true});
const fact={source:'report',key:5,rid:'r',context:'c',task:'t',done:true,start:100,ms:60};
const cases=[{item:{id:'r'},children:[{id:'t',number:'T',active:false,start:120,elapsed:90,trace:{valid:true}}]}];
const result=(wait,f=[])=>dependencies([{...task,wait}],f,cases)[0];
const index=data=>Object.fromEntries(diagnose(data).rows.map(r=>[r.key,r]));

test('Task lifetime never establishes a wait. A typed output needs both clocks and a true wait',()=>{
  for(const [wait,status] of [[true,'candidate'],[false,'independent'],[null,'unknown']]){
    const d=result(wait,[{...fact,source:'hint',waiting:true}]);
    assert.equal(d.status,status);assert.deepEqual(d.overlaps,[]);
  }
  assert.deepEqual(result(true,[fact]).overlaps,[{task:'T',ms:40}]);
  assert.equal(result(null,[{...fact,wait:true}]).overlaps[0].ms,40);
  for(const f of [{ms:null},{rid:'wrong'},{start:null},{task:null},{start:240},{wait:false},{done:false}]){
    assert.deepEqual(result(true,[{...fact,...f}]).overlaps,[]);
  }
  assert.equal(result(false,[{...fact,wait:true}]).status,'conflict');
  assert.equal(result(false,[fact]).overlaps.length,0);
  const reopened=structuredClone(cases);reopened[0].children[0].reopened=true;
  assert.deepEqual(dependencies([task],[fact],reopened)[0].overlaps,[]);
});
test('Waiting is an explicit observation, deduplicated by execution, never promoted from an open task',()=>{
  const running={...fact,done:false,waiting:true,ms:null};
  assert.equal(result(false,[running]).status,'conflict');
  const d=result(true,[running,running,{...fact,context:'c2'}]);
  assert.equal(d.status,'observed');assert.equal(d.observed,2);assert.equal(d.waiting,1);
  const live=structuredClone(cases);live[0].children[0].active=true;
  const hint={...fact,source:'hint'};
  const out=dependencies([task],[hint,{...fact,ms:null}],live)[0];
  assert.deepEqual([out.linkedOpen,out.hintOpen,out.waiting],[1,0,0]);
  assert.equal(dependencies([task],[hint],live)[0].hintOpen,1);
});
test('Branches, parallel groups and loops describe ancestry, not extra blocking durations',()=>{
  const rows=[step(1,{logic:'DO_IN_PARALLEL'}),step(2,{logic:'IF',parent:'ui-1'}),
    step(3,{logic:'FOR_EACH',parent:'ui-2'}),step(4,{kind:'subflow',parent:'ui-3'}),
    {...task,parent:'ui-3'},step(6,{logic:'WAIT_FOR_A_DURATION'}),step(7,{operation:'wait_for_condition'}),
    step(8,{approval:true}),step(9,{operation:'rest_request'}),step(10,{operation:'unknown',title:'Wait for Condition'})];
  const parsed=dependencies(rows,[{...fact,waiting:true,done:false}]);
  assert.deepEqual(parsed[4].ancestors.map(a=>a.type),['parallel','branch','loop']);
  assert.deepEqual(parsed.map(d=>d.type),['parallel','branch','loop','subflow','completion','timer','condition','approval','integration','other']);
  assert.deepEqual(parsed.map(d=>d.status),['unknown','unknown','unknown','unknown','observed','candidate','candidate','candidate','unknown','unknown']);
  assert.equal(parsed[0].waiting,0);
});
test('Missing, ambiguous or cyclic parent chains stop structural inference',()=>{
  for(const extra of [[],[step(1),step(1)],[step(1,{parent:task.ui})]]){
    const d=dependencies([{...task,parent:'ui-1'},...extra])[0];
    assert.equal(d.broken,true);assert.equal(d.status,'unknown');
  }
});
test('Only consecutive siblings have a potential release target. Parallel lanes do not wait for each other',()=>{
  assert.equal(dependencies([task,step(6)])[0].successor,6);
  const parallel=step(1,{logic:'DO_IN_PARALLEL'});
  for(const list of [[step(7)],[step(6),step(6)],[step(6,{logic:'ELSE'})],[step(6,{parent:'ui-1'})]]){
    assert.equal(dependencies([task,...list])[0].successor,null);
  }
  const lane=[{...task,parent:'ui-1'},step(6,{parent:'ui-1'}),parallel];
  assert.equal(dependencies(lane)[0].successor,null);
  assert.equal(dependencies([{...task,wait:false},step(6)])[0].successor,null);
  assert.equal(dependencies([task,step(6)],[{...fact,wait:false}])[0].successor,null);
});
test('Diagnostics separate hidden fields, empty fields, denied audit, absent rows and a partial sample',()=>{
  const sample={items:[{sys_id:'r'}],tasks:[{sys_id:'t',assigned_to:'',assignment_group:''},{sys_id:'u'}],
    links:{confirmed:['r'],runs:[],facts:[]},audit:null,slas:[],cursor:{target:25}};
  const data={sample,notices:['audit-denied','audit-denied']},r=index(data);
  assert.equal(r.audit.state,'unavailable');assert.equal(r.sla.n,0);assert.equal(r.sla.total,3);
  assert.equal(r.assigned_to.n,1);assert.equal(r.assignment_group.state,'partial');
  assert.equal(r.approvals.state,'unavailable');assert.equal(diagnose(data).limited,true);
  assert.deepEqual(diagnose(data).notices,['audit-denied']);
});
test('Off, unchecked, failed check and measured outcomes have independent denominators',()=>{
  const run={record:'r',context:'c',reporting:'BASIC',readable:true,snapshot:'v'};
  const history={runs:[run],latest:'v',size:1};
  assert.equal(index({history}).reports.state,'unread');
  assert.equal(index({history:{...history,runs:[{...run,reporting:'OFF'}]}}).reports.state,'off');
  history.checked=['c'];
  assert.equal(index({history}).reports.state,'partial');
  history.runs.push({...run,context:'c2',snapshot:'old',reporting:'OFF'});
  history.facts=[fact,{...fact,key:9,ms:null},{...fact,key:10,done:false,ms:null}];
  const r=index({history});
  assert.deepEqual([r.current.n,r.current.total,r.BASIC.n,r.OFF.n],[1,2,1,1]);
  assert.deepEqual([r.timed.n,r.timed.total,r.reports.n,r.reports.total],[1,2,1,1]);
});
test('Record totals and catalog links never become confirmed Flow executions',()=>{
  const r=index({summary:{cohort:'source',runs:[],states:[{count:12},{count:1}]}});
  assert.equal(r.table.n,13);assert.equal(r.runs.n,0);assert.equal(r.linkedRecords,undefined);
  const c=index({summary:{cohort:'catalog',items:26,runs:null,tasks:5}});
  assert.equal(c.catalog.n,26);assert.equal(c.runs.state,'unavailable');
});
