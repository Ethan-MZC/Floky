const test=require('node:test'),assert=require('node:assert/strict');
const {analyze,stamp}=require('../extension/bottleneck-model');
const id=n=>n.toString(16).padStart(32,'0');
const at=s=>new Date(Date.UTC(2026,0,1,0,0,s)).toISOString().slice(0,19).replace('T',' ');
const row=(n,fields={})=>({sys_id:id(n),number:'RITM'+n,sys_created_on:at(0),state:'1',active:'true',closed_at:'',...fields});
const task=(n,parent,props={})=>row(n,{number:'SCTASK'+n,request_item:id(parent),assignment_group:id(50),assigned_to:'',...props});
const event=(n,fieldname,s,record_checkpoint,oldvalue,newvalue)=>({documentkey:id(n),fieldname,sys_created_on:at(s),record_checkpoint,oldvalue,newvalue});
const base=()=>({now:stamp(at(200)),requests:[],items:[row(1)],tasks:[task(3,1)],audit:[],slas:[],groupNames:{[id(50)]:'A',[id(51)]:'B'}});
const closed={active:'false',state:'3',closed_at:at(85)};
test('Separate catalog state codes control completion, elapsed time, on-hold and reopen evidence',()=>{
  const data=base(),profile={item:{done:'60',other:'61, 62',hold:'wait'},task:{done:'90',other:'91',hold:'-8'}};
  Object.assign(data.items[0],closed,{state:'60'});
  Object.assign(data.tasks[0],closed,{state:'90'});
  const current=()=>analyze(data,profile).cases[0];
  assert.equal(analyze(data).cases[0].item.state,'unknown');
  assert.equal(current().item.state,'done');
  assert.equal(current().children[0].elapsed,85000);
  data.items[0].state='62';
  assert.equal(current().item.state,'cancelled');
  Object.assign(data.tasks[0],{active:'true',state:'-8',closed_at:''});
  data.audit=[event(3,'state',150,1,'90','-8')];
  assert.equal(current().children[0].onHold,true);
  assert.ok(current().children[0].reopened);
  assert.equal(current().children[0].hold,50000);
  for(const done of ['91','','-8','3^ORactive=true']){
    profile.task.done=done;
    assert.throws(current,/states/);
  }
});
test('seven-day age, 24h deadline, paused clock and pending SLA boundaries remain separate',()=>{
  const b=base(),day=86400;
  b.now=stamp(at(day*7-1));
  b.tasks[0].due_date=at(day*8);
  b.slas=[{task:id(3),stage:'paused',has_breached:'false',planned_end_time:at(day*7+10)}];
  const flags=()=>analyze(b).cases[0].flags;
  assert.deepEqual(flags(),['free']);
  b.now+=1000;
  assert.deepEqual(flags(),['soon','free','aged']);
  b.slas[0].stage='in_progress';
  assert.deepEqual(flags(),['imminent','soon','free','aged']);
  b.now+=day*1000+1000;
  assert.deepEqual(flags(),['late','free','aged']);
  assert.equal(analyze(b).breaches,0);
});
test('unassigned interval is split by group without duplicating minutes across a handoff',()=>{
  const b=base();
  b.audit=[event(3,'assignment_group',20,1,'',id(51)),event(3,'assigned_to',35,2,'u1',''),
    event(3,'assignment_group',50,3,id(51),id(50))];
  const t=analyze(b).cases[0].children[0];
  assert.equal(t.unassignedAge,165000);
  assert.deepEqual(t.periods.map(p=>p.unassigned),[15000,150000]);
  assert.equal(t.handoffs.length,1);assert.equal(t.returns,0);
});
test('completed parent keeps open children, ages are not added, unknown intervals stay unknown',()=>{
  const b=base();
  b.items=[row(1,closed),row(2,{number:'RITM1'})];
  b.tasks=[task(3,1),task(4,1),task(5,1),task(6,2,closed)];
  const r=analyze(b);
  assert.equal(r.open,2);
  assert.equal(r.residual,1);
  assert.equal(r.free,3);
  assert.equal(r.cases[0].oldest,200000);
  assert.equal(r.cases[0].children[0].unassignedAge,null);
  assert.equal(r.cases[1].children[0].elapsed,85000);
  assert.throws(()=>analyze({...b,tasks:[task(3,9)]}),/scope/);
  assert.throws(()=>analyze({...b,tasks:[task(3,1),task(3,1)]}),/scope/);
});
test('PDI audit replay separates rejection, hold, group return and first assignment',()=>{
  const b=base();b.items[0].approval='approved'; b.tasks.push(task(4,1));
  b.audit=[
    event(1,'approval',20,1,'not requested','requested'),event(1,'approval',26,2,'requested','rejected'),
    event(1,'approval',31,3,'rejected','requested'),event(1,'approval',35,4,'requested','approved'),
    event(3,'assignment_group',17,1,id(50),id(51)),event(3,'assignment_group',25,2,id(51),id(50)),
    event(3,'state',22,3,'1','-5'),event(3,'state',29,4,'-5','1'),
    event(4,'assigned_to',18,1,'','u1'),event(4,'assigned_to',24,2,'u1',''),
    event(4,'assignment_group',24,2,'',id(50))
  ].reverse();
  const {item,children:[t,u]}=analyze(b).cases[0];
  assert.deepEqual(item.waits,[6000,4000]);assert.equal(item.rejected,1);
  assert.equal(t.handoffs.length,2);assert.equal(t.returns,1);
  assert.equal(t.periods[0].ms,8000);assert.equal(t.hold,7000);
  assert.equal(u.firstAssignment,18000);assert.equal(u.unassignedAge,176000);
  assert.equal(u.periods[0].unassigned,176000);
});
test('no timeline on broken chains, missing ACL values, unverified initial state or invalid dates',()=>{
  const b=base();b.tasks[0].assigned_to=undefined;
  b.audit=[event(3,'assignment_group',4,1,id(50),id(51)),event(3,'assignment_group',4,1,id(51),id(50))];
  const t=analyze(b).cases[0].children[0];
  assert.equal(t.gap,true);assert.equal(t.groupAge,null);assert.equal(t.assigned,null);
  assert.equal(stamp('2026-02-30 10:05:00'),null);
  b.tasks[0].assigned_to='u1';b.audit=[event(3,'assigned_to',9,8,'','u1')];
  assert.equal(analyze(b).cases[0].children[0].firstAssignment,null);
});
test('SLA stages, distinct impacted items, deadlines and ordering',()=>{
  const b=base();b.items.push(row(2,{due_date:at(50)}),row(4,{due_date:at(1000)}));
  b.slas=['in_progress','paused','cancelled','completed','unknown'].map((stage,i)=>({
    task:id(3),stage,has_breached:i===1?'false':'true',planned_end_time:at(400)
  }));
  const r=analyze(b);
  assert.deepEqual(r.cases.map(c=>c.reason),['breached','late','soon']);
  assert.equal(r.breaches,2);assert.equal(r.impacted,1);assert.equal(r.measured,3);
  assert.equal(r.cases[0].children[0].imminent,false);
  b.slas[0].has_breached='false';b.slas.splice(3);
  assert.equal(analyze(b).cases[1].reason,'imminent');
  b.slas=null;assert.equal(analyze(b).measured,0);
});
test('reopened task, cancelled task, pending approval and closed exclusion',()=>{
  const b=base();
  b.tasks[0].closed_at=at(12);
  b.items.push(row(2,closed),row(5,{approval:'requested'}));
  b.tasks.push(task(4,2,{...closed,state:'7'}));
  b.audit=[event(3,'state',12,1,'1','3'),event(3,'state',17,2,'3','1'),event(5,'approval',40,1,'not requested','requested')];
  const r=analyze(b);
  assert.equal(r.open,2); assert.equal(r.approvals,1);
  assert.equal(r.cases[0].item.waitAge,160000);
  assert.equal(r.cases[1].children[0].reopened,1);
  assert.equal(r.cases[1].children[0].reopenedAge,183000);
  assert.equal(r.cases[1].children[0].age,200000);
  assert.equal(r.cases[2].children[0].elapsed,null);
  b.tasks[0].closed_at=at(88);
  assert.equal(analyze(b).cases.find(c=>c.item.id===id(1)).children[0].state,'unknown');
  b.tasks[0].closed_at=at(12);b.audit=[];
  assert.equal(analyze(b).cases.find(c=>c.item.id===id(1)).children[0].state,'unknown');
});
