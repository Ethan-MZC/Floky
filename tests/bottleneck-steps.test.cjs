const test=require('node:test'),assert=require('node:assert/strict');
const {aggregate,match,merge}=require('../extension/bottleneck-steps');
const steps=[{ui:'ui-1',key:'one',order:1,kind:'action'},{ui:'ui-2',key:'two',order:2,kind:'logic'}];
const report={cases:['A','B','C'].map((rid,i)=>({item:{id:rid,waits:[]},
  children:[{id:rid+'-1',elapsed:[800,50,400][i]}]}))};
const hint=rid=>({source:'hint',rid,key:'one',task:rid+'-1'});
const clock=(rid,ms,task=null)=>({source:'report',rid,key:'one',ms,task});
test('execution, direct and inferred counts are distinct and each denominator contains unique RITMs',()=>{
  const facts=[hint('A'),hint('B'),hint('C'),hint('A'),clock('A',40,'A-1'),clock('B',null),clock('C',70)];
  const [first,unknown]=aggregate(report,{steps,facts},400);
  assert.equal(first.observed,3);assert.equal(first.affected,2);
  assert.deepEqual(first.buckets.map(b=>[b.kind,b.hits,b.n,b.median]),
    [['step',0,2,55],['task',1,1,800],['hint',1,2,225]]);
  assert.equal(first.primary.kind,'mixed');
  assert.equal(first.primary.rate,2/3);
  assert.deepEqual(first.primary.issues,['A','C']);
  assert.equal(unknown.primary,undefined);
  assert.equal(aggregate(report,{steps,facts},900)[0].affected,0);
});
test('verified Task outputs displace conflicting hints, missing times stay unknown',()=>{
  const facts=[hint('A'),{...clock('A',null,'A-1'),key:'two'},clock('B',null)];
  const [second,first]=aggregate(report,{steps,facts},600);
  assert.equal(first.observed,0);assert.equal(second.observed,1);
  assert.equal(second.primary.kind,'task');assert.equal(second.primary.examples[0].reasons[0],'slowTask');
});
test('error and open wait states count once without inventing a clock',()=>{
  const facts=[{...clock('A',null),failed:true},{...clock('B',null),waiting:true},clock('C',500)];
  const [first]=aggregate(report,{steps,facts},600);
  assert.equal(first.primary.hits,2);assert.equal(first.primary.median,500);
  assert.deepEqual(first.primary.issues,['A','B']);
});
test('diagram requires a unique instance of the right kind, never order or label',()=>{
  const action={id:'fk-step-3',instance:'ui1_actionUiUId',kind:'action',number:7};
  assert.equal(match(steps,[action])[0].step.key,'one');
  assert.equal(match(steps,[action,action]).length,0);
  assert.equal(match(steps,[{...action,instance:'other',number:1}]).length,0);
  assert.equal(match(steps,[{...action,kind:'subflow'}]).length,0);
  assert.equal(match(steps,null).length,0);
});
test('pages preserve previous work and reject session, snapshot or identity changes',()=>{
  const page=n=>({scope:'flow',binding:'binding',now:n,calls:15,notices:[],requests:[{sys_id:'parent'}],
    items:[{sys_id:'r'+n,_observed:n}],tasks:[{sys_id:'task'+n}],links:{steps,version:'current',
      facts:[hint('A')],queue:[],confirmed:['r'+n]}});
  const data=merge(page(1),page(2));
  assert.equal(data.calls,30);assert.equal(data.requests.length,1);
  assert.equal(data.items[0]._observed,1);assert.equal(data.links.facts.length,2);
  assert.throws(()=>merge(page(1),page(1)),/stale/);
  assert.throws(()=>merge(page(1),{...page(2),binding:'another'}),/stale/);
  assert.throws(()=>merge(page(1),{...page(2),links:{version:'older'}}),/stale/);
});
const stats=require('../extension/bottleneck-steps');
test('P90, excess and delay rate count only known completed observations',()=>{
  assert.deepEqual(stats.distribution([200,0,null,NaN,100,500,-1],100),
    {n:4,median:150,p90:500,slow:2,rate:.5,excess:500});
  assert.equal(stats.distribution([],10).median,null);
  assert.equal(stats.distribution(Array.from({length:10},(_,i)=>i+1),5).p90,9);
  const c={item:{id:'A'},children:[{id:'A-1',active:true,age:900}]};
  const b=aggregate({cases:[c]},{steps,facts:[hint('A')]},300)[0].primary;
  assert.equal(b.hits,1);assert.equal(b.timing.n,0);
});
function period(){
  const runs=['a','b','a','c','b'].map((record,i)=>({context:'c'+i,created:i*10,record,snapshot:i<2?'v1':'v2',
    state:i===1?'ERROR':'COMPLETE',ms:([100,null,30,40,50])[i],reporting:i===4?'OFF':'BASIC'}));
  return {size:5,until:1000,runs,latest:'v2',records:[{id:'a',active:true,unassigned:true,created:100},
    {id:'b',active:true,approval:true,created:200},{id:'c',active:false}]};
}
test('Multiple runs, version deltas, and unknown denominators stay distinct',()=>{
  const p=period(),s=stats.summarize(p,35);
  assert.deepEqual([s.distinct,s.repeats,s.repeated,s.current,s.other,s.unknown,s.linked],[3,2,2,3,2,0,5]);
  assert.deepEqual(s.pending,['c2','c3']);
  assert.equal(s.active[0].id,'a');assert.ok(s.active[0].flags.includes('free'));
  const [after,before]=s.byVersion;
  assert.deepEqual(stats.compare(before,after),{median:-60,p90:-50,failure:-.5,delay:2/3-1});
  assert.equal(stats.compare(before,before),null);
  p.size=1000;p.runs[1].snapshot=null;p.runs[0].record=null;
  const partial=stats.summarize(p,35);
  assert.equal(partial.full,false);assert.equal(partial.missing,1);assert.equal(partial.unknown,1);
  assert.equal(partial.repeats,1);assert.equal(partial.linked,4);
  assert.equal(stats.compare(partial.byVersion[0],partial.byVersion[1]).p90,null);
  p.runs.push(p.runs[0]);assert.throws(()=>stats.summarize(p,35),/stale/);
});
test('Repeated executions count each source only once per Step and reject old versions',()=>{
  const p=period();p.steps=steps;p.runs[4].record='a';p.runs[4].reporting='BASIC';
  p.facts=[2,3,4].map(i=>({...clock(p.runs[i].record,i*100),context:'c'+i}));
  const b=stats.measuredSteps(p,350)[0].primary;
  assert.deepEqual([b.hits,b.n,b.timing.p90,b.timing.median],[1,2,400,350]);
  p.facts.push({...clock('a',1000),context:'c0'});
  assert.throws(()=>stats.measuredSteps(p,350),/stale/);
});
test('Work queues rank open records and never invent an assignment wait',()=>{
  const rows=stats.worklist([{item:{active:true,id:'r',age:140,pending:true,waitAge:35},
    children:[{active:true,id:'t',age:180,assigned:false,onHold:true,holdAge:30,returns:1},
      {active:false,assigned:false,age:900}]}],100);
  assert.equal(rows.length,2);assert.equal(rows[0].row.id,'t');
  assert.equal(rows[0].flags.find(x=>x.key==='free').ms,null);
  assert.equal(rows[0].flags.find(x=>x.key==='hold').ms,30);
  assert.equal(rows[1].flags[0].ms,35);
});
test('Current-source cohort comparisons use the selected item or priority, never incomplete populations',()=>{
  const h=period();
  h.records[0].priority='1';h.records[1].priority='3';h.records[2].priority='1';
  h.runs[0].runtime=866;h.runs[0].ms=null;
  const report=stats.comparable(h,100,'priority','1');
  assert.equal(report.byVersion.find(v=>!v.latest).raw.median,866);
  assert.equal(report.byVersion.find(v=>!v.latest).timing.n,0);
  assert.equal(report.byVersion.find(v=>v.latest).timing.n,2);
  assert.equal(report.distinct,2);
  assert.throws(()=>stats.comparable({...h,size:200},100,'priority','3'),/scope/);
  assert.throws(()=>stats.comparable(h,100,'id','a'),/scope/);
});
