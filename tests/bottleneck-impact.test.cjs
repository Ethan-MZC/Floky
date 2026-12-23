const test=require('node:test'),assert=require('node:assert/strict');
const model=require('../extension/bottleneck-model'),impact=require('../extension/bottleneck-impact');
const key=n=>n.toString(16).padStart(32,'0');
const when=s=>new Date(Date.UTC(2026,0,1,0,0,s)).toISOString().slice(0,19).replace('T',' ');
const row=(i,props={})=>({sys_id:key(i),number:'RITM'+i,sys_created_on:when(0),active:'true',state:'1',closed_at:'',...props});
const job=(i,g=11,props={})=>row(i,{number:'SCTASK'+i,request_item:key(1),assignment_group:key(g),...props});
const event=(i,fieldname,at,oldvalue,newvalue,seq=at)=>({documentkey:key(i),fieldname,sys_created_on:when(at),oldvalue,newvalue,record_checkpoint:String(seq)});
const move=(i,at,a,b,seq)=>event(i,'assignment_group',at,a?key(a):'',b?key(b):'',seq);
const wait=(at,a,b,i=1)=>event(i,'approval',at,a,b);
const decision=(a,b)=>({created:when(a),state:'approved',changes:[{from:'requested',to:'approved',at:when(b)}]});
const pending=t=>({created:when(t),state:'requested',changes:[]});
const base=()=>({now:model.stamp(when(100)),items:[row(1)],tasks:[job(2)],audit:[],groupNames:{[key(11)]:'A',[key(12)]:'B'}});
function calc(data,n=20){
  const a=impact.analyze(model.analyze(data).cases,n*1000);
  for(const [k,u,v,w] of [['elapsed','solo','shared','unseen'],['late','lateSolo','lateShared','lateUnseen']])
    assert.equal(a[k],a.candidates.reduce((acc,x)=>acc+x[u],0)+a[v]+a[w]);
  return a;
}
test('Parallel tasks within one group count once, approval and different-group overlaps are set aside',()=>{
  const b=base();b.items[0].approval='approved';b.tasks.push(job(3),job(4,12));
  b.approvalProof={[key(1)]:[decision(5,40)]};
  b.audit=[move(2,10,0,11),move(3,20,0,11),move(4,80,0,12),wait(5,'','requested'),wait(40,'requested','approved')];
  const a=calc(b);
  assert.equal(a.approval.total,35000);assert.equal(a.approval.late,20000);
  assert.equal(a.approval.solo,5000);assert.equal(a.approval.lateSolo,0);
  assert.equal(a.shared,50000);assert.equal(a.lateShared,40000);assert.equal(a.unseen,5000);
  const [top]=impact.rank(a,true);assert.equal(top.key,key(11));
  assert.equal(top.total,90000);assert.equal(top.score,40000);assert.equal(top.affected,1);
  assert.equal(impact.rank(a,false).length,2);
});
test('PDI-like return, confirmed unassigned interval and two separate approval waits',()=>{
  const b=base();b.items[0].approval='approved';b.tasks[0].assigned_to='';
  b.audit=[move(2,17,11,12),move(2,25,12,11),event(2,'assigned_to',24,'u2',''),
    wait(20,'','requested'),wait(26,'requested','rejected'),wait(31,'rejected','requested'),wait(35,'requested','approved')].reverse();
  const a=calc(b);assert.equal(a.transfers,2);assert.equal(a.returns,1);
  assert.deepEqual(a.routes[0].ids,[key(11),key(12),key(11)]);
  assert.equal(a.approval.total,10000);assert.equal(a.approval.solo,0);
  const mid=a.candidates.find(x=>x.key===key(12));
  assert.equal(mid.total,8000);assert.equal(mid.free,1000);
  assert.equal(impact.rank(a,true)[0].back,75000);
  assert.equal(a.unseen,17000);
});
test('Approval intervals on a parent and child form a union and stop at request close',()=>{
  const b=base();Object.assign(b.items[0],{active:'false',state:'3',closed_at:when(55),approval:'approved'});
  b.tasks[0].approval='requested';
  b.audit=[wait(10,'','requested'),wait(35,'requested','approved'),wait(30,'','requested',2),move(2,70,0,11)];
  const a=calc(b);
  assert.equal(a.approval.total,45000);assert.equal(a.approval.lateSolo,35000);
  assert.equal(a.candidates.length,1);assert.equal(a.elapsed,55000);
  assert.equal(a.approval.examples[0].spans.length,2);
});
test('No estimate on missing audit, snapshot-only assignments, incomplete chain, reopens or cancelled requests',()=>{
  const b=base();b.items[0].approval='requested';b.audit=null;
  const a=calc(b);assert.equal(a.unseen,100000);assert.equal(a.covered,0);
  assert.equal(a.untimed,1);assert.equal(a.untimedApprovals,1);
  b.audit=[move(2,1,0,12),move(2,5,0,11)];assert.equal(calc(b).candidates.length,0);
  b.audit=[move(2,1,0,11),event(2,'state',12,'3','1')];assert.equal(calc(b).candidates.length,0);
  Object.assign(b.items[0],{state:'7',active:'false',closed_at:when(66)});
  assert.equal(calc(b).valid,0);
});
test('No bridging across empty assignments, ties respect checkpoints and names are never join keys',()=>{
  const b=base();b.groupNames[key(12)]='A';
  b.audit=[move(2,10,11,12,1),move(2,10,12,0,2),move(2,13,0,12,3),move(2,30,12,11,4)];
  const a=calc(b);
  assert.equal(a.routes.length,2);assert.equal(a.returns,0);assert.equal(a.transfers,2);
  assert.notEqual(a.groupName(key(11)),a.groupName(key(12)));
  assert.equal(a.candidates.length,2);
});
test('Independent request windows retain their page clocks and count an affected source once',()=>{
  const b=base();b.items.push(row(5,{approval:'requested'}));
  b.items[0].approval='requested';b.items[0]._observed=model.stamp(when(50));
  b.approvalProof={[key(1)]:[pending(25)],[key(5)]:[pending(15)]};
  b.audit=[wait(25,'','requested'),wait(15,'','requested',5)];
  const a=calc(b);assert.equal(a.elapsed,150000);assert.equal(a.approval.total,110000);
  assert.equal(impact.rank(a,true)[0].affected,2);assert.equal(impact.rank(a,true)[0].score,105000);
  assert.equal(impact.rank(calc(b,101),true).length,0);
});
test('Status-only approval never wins priority. Correlated decisions are clipped and parallel votes count once',()=>{
  const b=base();Object.assign(b.items[0],{state:'3',active:'false',closed_at:when(85),approval:'approved'});
  b.audit=[wait(4,'','requested'),wait(85,'requested','approved')];
  const a=calc(b);
  assert.equal(a.approval.total,81000);assert.equal(a.approval.linked,0);
  assert.equal(impact.rank(a,false).length,0);
  b.approvalProof={[key(1)]:[
    decision(5,84),
    decision(20,63)
  ]};
  const r=calc(b);
  assert.equal(r.approval.linked,79000);assert.equal(r.approval.lateQualified,64000);
  assert.equal(impact.rank(r,false)[0].score,79000);
});
test('One ongoing approval cannot corroborate an earlier rejected cycle or time before it was created',()=>{
  const b=base();b.items[0].approval='requested';
  b.audit=[wait(4,'','requested'),wait(10,'requested','rejected'),wait(14,'rejected','requested')];
  b.approvalProof={[key(1)]:[pending(39)]};
  const a=calc(b);
  assert.equal(a.approval.total,92000);assert.equal(impact.rank(a,true)[0].score,61000);
});
test('Record triggers use active and closed timestamps independently of catalog state codes',()=>{
  const b=base();b.recordSource='incident';b.tasks=[];
  Object.assign(b.items[0],{active:'false',state:'closed',closed_at:when(53),assignment_group:key(12)});
  b.audit=[move(1,10,0,11),move(1,40,11,12)];
  const a=calc(b);assert.equal(a.elapsed,53000);assert.equal(a.transfers,1);
  assert.equal(impact.rank(a,false)[0].score,30000);
});
test('Delayed approval entry and re-request cycles exclude time outside requested state',()=>{
  const b=base();b.items[0].approval='requested';b.audit=[wait(1,'','requested')];
  const entry={created:when(2),state:'requested',changes:[
    {from:'not_requested',to:'requested',at:when(30)},
    {from:'requested',to:'rejected',at:when(45)},
    {from:'rejected',to:'requested',at:when(80)}
  ]};
  b.approvalProof={[key(1)]:[entry]};
  assert.equal(calc(b).approval.qualified,35000);
  entry.changes[1].from='cancelled';
  assert.equal(calc(b).approval.qualified,0);
});

function gaps(b,n=20,late=true){
  const a=calc(b,n),g=impact.explain(a,late);
  assert.equal(g.total,late?a.lateUnseen:a.unseen);
  assert.equal(g.buckets.reduce((s,x)=>s+x.ms,0),g.total);
  return {...g,amounts:Object.fromEntries(g.buckets.map(x=>[x.kind,x.ms/1000]))};
}
test('An unchanged initial group is a hint, post-update hints never cover pre-update time or enter rank',()=>{
  const b=base();b.audit=null;
  Object.assign(b.tasks[0],{sys_updated_on:when(0),sys_mod_count:'0',assigned_to:''});
  const g=gaps(b);
  assert.deepEqual(g.amounts,{task:80});assert.equal(g.estimated,80000);
  assert.equal(g.buckets[0].spans[0].team.vacant,true);
  Object.assign(b.tasks[0],{sys_updated_on:when(45),sys_mod_count:'1'});
  assert.equal(gaps(b).estimated,55000);
  assert.deepEqual(impact.rank(calc(b),true),[]);
  b.tasks[0].sys_mod_count='0';assert.equal(gaps(b).estimated,0);
  b.audit=[move(2,8,12,13)];assert.equal(gaps(b).estimated,0);
});
test('Before, between, parallel and after observed tasks conserve each request second',()=>{
  const b=base(),close=s=>({state:'3',active:'false',closed_at:when(s)});
  b.tasks=[job(2,11,{sys_created_on:when(5),...close(32)}),job(3,12,{sys_created_on:when(28),...close(39)}),
    job(4,11,{sys_created_on:when(61),...close(83)})];
  assert.deepEqual(gaps(b,20,false).amounts,{before:5,task:52,parallel:4,between:22,afterTasks:17});
  b.tasks[2].state='7';assert.deepEqual(gaps(b).amounts,{task:37,parallel:4,between:22,afterCancel:17});
  b.tasks.push(job(5,11,{active:'false',closed_at:''}));
  assert.equal(gaps(b).unknown,39000);
});
test('Only verified post-reopen time is counted, cancelled children never accrue to the last group',()=>{
  const b=base();b.tasks[0].closed_at=when(30);
  b.audit=[event(2,'state',30,'1','3'),event(2,'state',50,'3','1')];
  assert.deepEqual(gaps(b).amounts,{task:10,closedCycle:20,reopened:50});
  b.audit.shift();
  assert.deepEqual(gaps(b).amounts,{unknown:30,reopened:50});
  assert.deepEqual(gaps(b,70).amounts,{reopened:30});
  assert.deepEqual(gaps(b,120).amounts,{});
  b.tasks[0].state='7';b.tasks[0].active='false';b.audit=[];
  assert.deepEqual(gaps(b).amounts,{task:10,afterCancel:70});
  assert.equal(gaps(b).estimated,0);
});
test('Holds and unassignment split only previously uncovered intervals and stay outside approval status',()=>{
  const b=base();b.tasks[0].assigned_to='';b.items[0].approval='approved';
  b.audit=[wait(25,'','requested'),wait(38,'requested','approved'),event(2,'state',15,'1','-5'),
    event(2,'state',48,'-5','1'),event(2,'assigned_to',65,'u1','')];
  assert.deepEqual(gaps(b).amounts,{hold:15,free:35,task:17});
  assert.equal(gaps(b,20,false).total,87000);
});
test('Metric evidence is restricted to measured windows, rejects conflicting histories, never overrides rank',()=>{
  const b=base();b.recordSource='incident';b.tasks=[];b.items[0].assignment_group=key(11);
  const run={record:key(1),group:key(11),start:when(45),end:'',complete:'false'};
  b.groupMetrics=[run,{...run,start:when(10),end:when(32),group:key(12),complete:'true'}];
  assert.deepEqual(gaps(b).amounts,{metric:67,unknown:13});
  assert.equal(gaps(b).measured,67000);assert.equal(impact.rank(calc(b),true).length,0);
  b.groupMetrics[1].end=when(60);assert.equal(gaps(b).conflicts,1);assert.equal(gaps(b).unknown,80000);
  b.groupMetrics=[{...run,group:key(12)}];assert.equal(gaps(b).measured,0);
  b.groupMetrics=[{...run,complete:'true'}];assert.equal(gaps(b).measured,0);
  b.groupMetrics=[];Object.assign(b.items[0],{sys_updated_on:when(35),sys_mod_count:'3'});
  assert.deepEqual(gaps(b).amounts,{unknown:15,snapshot:65});
});
test('Every cutoff conserves time, including independent cutoffs, no tasks and post-close residual tasks',()=>{
  const b=base();b.items.push(row(8,{_observed:model.stamp(when(42))}));
  Object.assign(b.items[0],{active:'false',state:'3',closed_at:when(55)});
  b.tasks.push(job(3,11,{sys_created_on:when(60)}));
  b.audit=[move(2,30,0,11)];
  for(let n=0;n<110;n++)assert.equal(gaps(b,n).total,(Math.max(0,30-n)+Math.max(0,42-n))*1000);
});

test('Pre-approval gap differs from approval status and is never counted as approval work',()=>{
  const b=base();b.tasks=[];b.items[0].approval='requested';b.audit=[wait(35,'','requested')];
  assert.deepEqual(gaps(b).amounts,{beforeApproval:15});
  assert.equal(calc(b).approval.total,65000);assert.equal(calc(b).approval.linked,0);
});
test('Explicitly empty group remains separate from missing fields, named rollups and current assignee flags',()=>{
  const b=base();b.tasks=[];b.recordSource='incident';
  Object.assign(b.items[0],{sys_mod_count:'1',sys_updated_on:when(22)});
  assert.deepEqual(gaps(b).amounts,{unknown:80});
  b.items[0].assignment_group='';
  const missing=gaps(b);assert.deepEqual(missing.amounts,{unknown:2,ungrouped:78});
  assert.equal(missing.estimated,0);assert.equal(missing.groups.length,0);
  const c=base();
  Object.assign(c.tasks[0],{sys_mod_count:'1',sys_updated_on:when(22),assigned_to:''});
  const x=gaps(c);assert.equal(x.groups[0].ms,78000);assert.equal(x.groups[0].vacant.size,1);
  assert.equal(x.groups[0].name,'A');
});

test('Five open request windows replay the original 11 h 21 m display with second precision',()=>{
  const b=base(),start=Date.UTC(2026,0,1,0,0,0);
  b.now=start+seconds(15,53,35)*1000;
  function seconds(h,m,s){return h*3600+m*60+s;}
  const created=[seconds(13,31,29),seconds(13,31,31),seconds(13,31,36),seconds(13,33,14),seconds(13,33,15)];
  b.items=created.map((s,i)=>row(i+1,{sys_created_on:when(s)}));
  b.tasks=created.map((s,i)=>job(i+21,[11,12,13,12,12][i],{sys_created_on:when(s+1),request_item:key(i+1),
    sys_updated_on:when(s+(i<2?1:60)),sys_mod_count:i<2?'0':'2',assigned_to:''}));
  Object.assign(b.tasks[4],{active:'false',state:'7',closed_at:when(created[4]+60)});
  b.audit=[event(24,'state',created[3]+6,'1','3'),event(24,'state',created[3]+16,'3','1')];
  const g=gaps(b,300);
  assert.deepEqual(g.amounts,{task:seconds(6,51,9),reopened:seconds(2,15,21),afterCancel:seconds(2,15,20)});
  assert.equal(g.total,seconds(11,21,50)*1000);assert.equal(g.affected,5);
  assert.equal(g.estimated,seconds(9,6,30)*1000);assert.equal(g.unknown,0);
  assert.equal(g.groups[0].items.size,2);assert.equal(g.groups[0].ms,seconds(4,32,25)*1000);
  assert.equal(impact.rank(calc(b,300),true).length,0);
});

const assignments=require('../extension/bottleneck-assignment');
function scenario(){
  const b=base();
  Object.assign(b.tasks[0],{sys_updated_on:when(0),sys_mod_count:'0',assigned_to:''});
  b.assignmentEvidence={[key(2)]:{coverage:{assignment_group:true,assigned_to:true}}};
  return b;
}
function proof(b,{late=true,only=false,n=20}={}){
  const x=assignments.summarize(calc(b,n),late,only);
  for(const t of [x.residence,x.vacancy,x.joint])
    assert.equal(t.total,t.direct+t.history+t.estimate+t.unknown+t.assigned+t.ungrouped);
  assert.equal(x.groups.reduce((s,g)=>s+g.residence.total,0),x.union+x.parallel);
  return x;
}
test('Both fields can be reconstructed on an unchanged, twice-read task but never count as direct time',()=>{
  const b=scenario(),x=proof(b,{only:true});
  assert.equal(x.residence.history,80000);assert.equal(x.vacancy.history,80000);
  assert.equal(x.joint.history,80000);assert.equal(x.joint.direct,0);assert.equal(x.groups[0].parts[0].meta.count,'0');
  assert.equal(impact.rank(calc(b),true).length,0);assert.equal(gaps(b).reconstructed,80000);
  b.assignmentEvidence[key(2)].coverage.assigned_to=false;
  const y=proof(b);assert.equal(y.residence.history,80000);assert.equal(y.vacancy.estimate,80000);assert.equal(y.joint.estimate,80000);
  delete b.tasks[0].assigned_to;assert.equal(proof(b).vacancy.unknown,80000);
});
test('Continuous state updates reconstruct the prefix and stop assignment clocks while closed',()=>{
  const b=scenario();Object.assign(b.tasks[0],{sys_updated_on:when(60),sys_mod_count:'2',closed_at:when(32)});
  b.audit=[event(2,'state',60,'3','1',2),event(2,'state',32,'1','3',1)];
  const x=proof(b);assert.equal(x.joint.history,52000);assert.equal(x.vacancy.history,52000);
  assert.equal(x.groups[0].parts.length,2);
  b.tasks[0].sys_mod_count='3';assert.equal(proof(b).joint.history,0);
  b.tasks[0].sys_mod_count='2';b.tasks[0].sys_updated_on=when(61);
  assert.equal(proof(b).joint.estimate,39000);
  b.tasks[0].sys_updated_on=when(60);b.audit[1].record_checkpoint='0';
  assert.equal(proof(b).joint.history,0);
});
test('Same-task overlap takes weaker evidence and excludes assigned time and time after the parent closes',()=>{
  const b=scenario();
  Object.assign(b.items[0],{active:'false',closed_at:when(90),state:'3'});
  Object.assign(b.tasks[0],{sys_updated_on:when(75),sys_mod_count:'3'});
  b.audit=[move(2,40,12,11,1),event(2,'assigned_to',50,'','u1',2),event(2,'assigned_to',75,'u1','',3)];
  const x=proof(b);
  assert.equal(x.residence.history,20000);assert.equal(x.residence.direct,50000);
  assert.equal(x.vacancy.history,30000);assert.equal(x.vacancy.direct,15000);assert.equal(x.vacancy.assigned,25000);
  assert.equal(x.joint.history,30000);assert.equal(x.joint.direct,15000);
  assert.equal(proof(b,{only:true}).joint.history,20000);
  assert.equal(x.groups.find(r=>r.name==='A').joint.history,10000);
});
test('Empty duration measurements are clipped and do not create a group when they conflict with evidence',()=>{
  const b=scenario();b.audit=null;
  const m={start:when(45),end:'',complete:'false'};
  b.assignmentEvidence[key(2)]={vacancies:[m]};b.groupMetrics=[{record:key(2),group:key(11),...m,start:when(35)}];
  const x=proof(b);
  assert.equal(x.residence.direct,65000);assert.equal(x.vacancy.direct,55000);assert.equal(x.joint.direct,55000);
  assert.equal(x.joint.estimate,25000);
  b.tasks[0].assigned_to='u4';assert.equal(proof(b).vacancy.unknown,80000);
  b.tasks[0].assigned_to='';m.end=when(5);m.complete='true';assert.equal(proof(b).vacancy.unknown,80000);
});
test('Concurrent tasks report explicit overlap and cannot transfer a different task’s vacancy to another group',()=>{
  const b=scenario();
  b.tasks[0].assigned_to='u1';b.tasks.push(job(3,12,{assigned_to:'',sys_updated_on:when(0),sys_mod_count:'0'}));
  b.assignmentEvidence[key(3)]=b.assignmentEvidence[key(2)];
  const x=proof(b);assert.equal(x.parallel,80000);assert.equal(x.union,80000);
  assert.equal(x.groups.find(g=>g.name==='A').joint.history,0);
  assert.equal(x.groups.find(g=>g.name==='B').joint.history,80000);
  assert.equal(x.vacancy.history,80000);
});
test('Record source can prove vacancy even without a group, while incomplete personal trails never become empty',()=>{
  const b=scenario();b.recordSource='incident';b.items=b.tasks;b.tasks=[];b.items[0].assignment_group='';
  const x=proof(b);assert.equal(x.vacancy.history,80000);assert.equal(x.joint.history,0);
  assert.equal(x.residence.ungrouped,80000);assert.equal(x.residence.unknown,0);
  b.audit=[event(2,'assigned_to',30,'u1','u2',1)];
  assert.equal(proof(b).vacancy.unknown,80000);
});

test('An unrelated update can complete a missing checkpoint only with matching timestamps',()=>{
  const b=scenario();
  Object.assign(b.tasks[0],{sys_mod_count:'2',sys_updated_on:when(60),state:'2'});
  b.audit=[event(2,'state',60,'1','2',2)];
  assert.equal(proof(b).joint.history,0);
  const p={record_checkpoint:'1',sys_created_on:when(31)};
  b.assignmentEvidence[key(2)].checkpoints=[p];
  assert.equal(proof(b).joint.history,80000);
  p.sys_created_on=when(62);assert.equal(proof(b).joint.history,0);
});

test('PDI observation boundaries recover 09:06:30 as an intersection, never as direct or double time',()=>{
  const b=base(),t=(h,m,s)=>h*3600+m*60+s;
  const created=[t(13,31,29),t(13,31,31),t(13,31,36),t(13,33,14)];
  b.now=model.stamp(when(t(15,53,35)));
  b.items=created.map((s,i)=>row(i+1,{sys_created_on:when(s)}));
  b.tasks=created.map((s,i)=>job(i+21,[11,12,13,12][i],{sys_created_on:when(s+1),request_item:key(i+1),
    sys_updated_on:when(i<2?s+1:t(13,33,27+i)),sys_mod_count:i<2?'0':'2',assigned_to:'',
    state:i===2?'2':'1',closed_at:i===3?when(t(13,33,23)):''}));
  b.audit=[event(23,'state',t(13,33,22),'1','-5',1),event(23,'state',t(13,33,29),'-5','2',2),
    event(24,'state',t(13,33,23),'1','3',1),event(24,'state',t(13,33,30),'3','1',2)];
  b.assignmentEvidence=Object.fromEntries(b.tasks.map(r=>[r.sys_id,{coverage:{assignment_group:true,assigned_to:true}}]));
  const x=proof(b,{only:true,n:300});
  assert.equal(x.union,t(9,6,30)*1000);
  assert.equal(x.residence.history,x.union);assert.equal(x.vacancy.history,x.union);
  assert.equal(x.joint.history,x.union);assert.equal(x.joint.direct,0);
  assert.equal(x.groups[0].joint.history,t(4,32,25)*1000);
  assert.equal(gaps(b,300).reconstructed,x.union);
});

test('Two field changes in one update count once, but disagreeing timestamps disable reconstruction',()=>{
  const b=scenario();Object.assign(b.tasks[0],{state:'2',approval:'approved',sys_mod_count:'1',sys_updated_on:when(50)});
  b.audit=[event(2,'state',50,'1','2',1),event(2,'approval',50,'','approved',1)];
  assert.equal(proof(b).joint.history,80000);
  b.audit[1].sys_created_on=when(49);
  assert.equal(proof(b).joint.history,0);
});
