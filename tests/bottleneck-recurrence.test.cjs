const test=require('node:test'),assert=require('node:assert/strict');
const repeat=require('../extension/bottleneck-recurrence');
const model=require('../extension/bottleneck-model');

const span=(start,end,key='g',extra={})=>({start,end,key,group:'Support',ownership:'event',vacant:false,staffing:'event',...extra});
const row=(id,spans=[],extra={})=>({id,number:'X'+id,active:true,
  trace:{timed:true,end:100,cycles:[{start:0,end:100}],waits:[],hold:[],assignment:{spans},...extra}});
const item=(id,...children)=>({item:row(id),children});
test('Two late tasks in the same item do not establish recurrence, missing aggregate evidence stays a candidate',()=>{
  const summary={items:3,steps:[{tasks:2,agedTasks:1,slowTasks:1,delayedItems:1}],
    groups:[{tasks:5,agedTasks:2,slowTasks:0,delayedItems:2},{tasks:6,agedTasks:3,slowTasks:2}]};
  assert.deepEqual(repeat.overview(summary).map(r=>[r.kind,r.items]),[['group',2],['group',null]]);
  assert.deepEqual(repeat.overview({...summary,items:1}),[]);
  const jobs=[item('a',row('1',[span(0,90)]),row('2',[span(0,95)]))];
  assert.deepEqual(repeat.details(jobs,[],40),[]);
});
test('Within-item union handles overlap, history, parallel branches, snapshots and different IDs with the same name',()=>{
  const cases=[item('a',row('1',[span(0,50)]),row('2',[span(30,70)])),
    item('b',row('3',[span(0,80,'g',{ownership:'history'})])),item('c',row('4',[span(0,100,'another')])),
    item('d',row('5',[span(0,100,'g',{ownership:'estimate'})])),item('e',row('6',[span(0,30)]))];
  const result=repeat.details(cases,[],60);
  assert.equal(result.length,1);
  const [g]=result;
  assert.equal(g.kind,'team');assert.equal(g.hits.length,2);assert.equal(g.observed,3);
  assert.equal(g.median,75);assert.equal(g.excess,30);assert.equal(g.history,1);
});
test('Approval time excludes closed cycles, non-measurable clocks, and overlaps between parents and children',()=>{
  const jobs=[1,2].map(n=>{
    const waits=[span(0,100)],cycles=[span(0,40),{...span(40,80),mode:'closedCycle'},span(80,100)];
    return {item:row(n,[],{waits,cycles}),children:[row(n+2,[],{waits,cycles})]};
  });
  assert.equal(repeat.details(jobs,[],60)[0].median,60);
  assert.deepEqual(repeat.details(jobs,[],61),[]);
});
test('Unassigned and dwell coalesce only when the same delayed items share the entire time',()=>{
  const jobs=['a','b'].map(k=>item(k,row(k+1,[span(0,100,'g',{vacant:true,staffing:'metric'})])));
  const [team,...rest]=repeat.details(jobs,[],30);
  assert.ok(team.unassigned);assert.deepEqual(rest,[]);
  jobs[0].children[0].trace.assignment.spans=[span(0,40),span(40,100,'g',{vacant:true})];
  assert.equal(repeat.details(jobs,[],30).length,2);
  jobs[0].children[0].trace.assignment.spans[1].staffing='estimate';
  assert.equal(repeat.details(jobs,[],30).length,1);
});
test('Step hints, measured times, errors and retries do not inflate one another',()=>{
  const cases=[item('a'),item('b'),item('c')];
  const example=(rid,ms)=>({rid,ms,reasons:['error']});
  const step={key:'s',order:3,buckets:[{kind:'step',examples:[example('a',80),example('a',90),example('b',null)]},
    {kind:'hint',examples:[example('b',80)]}]};
  assert.deepEqual(repeat.details(cases,[step],40),[]);
  step.buckets[0].examples.push(example('c',70));
  const [r]=repeat.details(cases,[step],40);
  assert.equal(r.observed,2);assert.equal(r.kind,'step');assert.equal(r.median,80);
});
test('A stored breach is definition-specific, counts a source once, and does not need a timing trace',()=>{
  const id=n=>n.toString(16).padStart(32,'0');
  const items=[1,2,3].map(n=>({sys_id:id(n),number:'R'+n}));
  const clock=(n,key,breached='true')=>({task:id(n),sla:id(key),'sla.name':'Time to resolve',stage:'completed',
    has_breached:breached,business_duration:'1970-01-02 00:30:00',business_pause_duration:'1970-01-01 01:00:00'});
  const sample={items,recordSource:'incident',tasks:[],now:Date.now(),audit:null,
    slas:[clock(1,8),clock(1,8),clock(2,9),clock(3,8,'false')]};
  assert.deepEqual(repeat.details(model.analyze(sample).cases,[],300000),[]);
  sample.slas.push(clock(2,8));
  const {cases}=model.analyze(sample);
  assert.equal(cases[0].item.clocks[0].elapsed,24.5*3600000);
  assert.equal(cases[0].item.clocks[0].pause,3600000);
  const [r]=repeat.details(cases,[],300000);
  assert.equal(r.kind,'sla');assert.equal(r.observed,3);assert.equal(r.hits.length,2);assert.equal(r.excess,null);
});
