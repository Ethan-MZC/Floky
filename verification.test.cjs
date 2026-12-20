const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['review-paths','review-execution','review-schema','review-evidence','flow-review',
    'verification-contract','verification-docs','verification-engine']) require('./'+file+'.js');
const C=globalThis.flokyContract,V=globalThis.flokyVerification;
const {fixture,incident,document,condition,rule}=require('./tests/verification-fixtures.cjs');
const examples=require('./tests/verification-mutations.cjs');
const read=f=>V.flowIR(globalThis.flokyFlowReview.analyze(f.tree,f.saved));
const {empty,mutations,pdi}=require('./tests/advanced-fixtures.cjs');
for(const {label,index,expected,f,ir} of mutations()) test('Approval · '+label,()=>{
  const result=V.verify(read(f),ir).results[index];
  assert.equal(result.verdict,expected,JSON.stringify(result.limitations));
  if(label==='strict threshold') assert.equal(result.counterexample.u_amount_krw,1000000);
});
for(const {label,index,expected,f,ir} of examples()) test('Incident · '+label,()=>{
  const flow=JSON.parse(JSON.stringify(read(f)));
  const out=V.verify(flow,ir),r=out.results[index];
  assert.equal(r.verdict,expected);
  assert.equal(r.analysisType,'STATIC');
  assert.ok(r.evidence.observations.length);
  if(['MISSING','FAIL'].includes(expected)) assert.deepEqual(r.counterexample,out.cases[r.evidence.caseIndex]);
  if(expected==='INCONCLUSIVE') assert.ok(r.limitations.length);
});

test('provider rejects sensitive goals and ignores late output after cancellation',async()=>{
  const abort=new AbortController(),sent=[];
  const p=C.provider(async text=>{sent.push(text);abort.abort();return JSON.stringify(incident());});
  await assert.rejects(p.compileRequirement('Cookie: secret',abort.signal),/verifySensitive/);
  assert.equal(sent.length,0);
  await assert.rejects(p.compileRequirement('P1 알려줘',abort.signal),{name:'AbortError'});
  await assert.rejects(p.compileRequirement('P2 알려줘',abort.signal),{name:'AbortError'});
  assert.deepEqual(sent,['P1 알려줘']);
});

test('Korean compiler benchmark contains distinct prompts and gold rules independent of model responses',()=>{
  const rows=require('./tests/requirements-ko.cjs'),score=require('./scripts/compiler-benchmark.cjs');
  assert.equal(rows.length,120);
  assert.equal(new Set(rows.map(r=>r.text)).size,120);
  for(const row of rows) if(row.gold) C.validate(row.gold);
  const read=r=>({id:r.id,raw:JSON.stringify(r.gold)});
  const example=score([read(rows[0]),read(rows[1]),{id:rows[2].id,raw:'invalid'}]);
  assert.equal(example.exactRuleSet,0.6667);assert.equal(example.averageCost,null);
  assert.equal(example.consistentPairs,1);
  assert.throws(()=>score([read(rows[0]),read(rows[0])]));
});
test('DVT benchmark isolates unsupported cases and keeps paired reference rules fixed',()=>{
  const rows=require('./tests/requirements-dvt.cjs'),paired=require('./tests/requirements-wording.cjs');
  const score=require('./scripts/compiler-benchmark.cjs');
  assert.equal(rows.length,24);
  assert.equal(new Set(rows.map(x=>x.id)).size,24);
  assert.equal(rows.filter(x=>x.status==='unsupported').length,16);
  assert.equal(paired.length,8);
  for(const r of rows.concat(paired)){
    assert.equal(C.prompt(r.text),r.text);
    if(r.gold)C.validate(r.gold);
  }
  for(const [i,r] of paired.entries()){
    const original=rows[16+i];
    assert.notEqual(original.text,r.text);
    assert.deepEqual({...r,text:original.text},original);
  }
  const records=paired.filter(r=>r.gold).map(r=>({id:r.id,raw:JSON.stringify(r.gold)}));
  assert.equal(records.length,6);
  assert.throws(()=>score(records));
  assert.equal(score(records,paired).exactRuleSet,1);
});
test('DVT read-only trace model retains early exits, loop failures and unguarded final steps',()=>{
  const cases=require('./scripts/dvt-path-check.cjs').analyze();
  assert.equal(cases.length,40);
  assert.equal(new Set(cases.map(x=>JSON.stringify(x.input))).size,40);
  assert.equal(cases.filter(x=>x.path.includes(44)).length,16);
  for(const [post,branch] of [['failed',[48,49,50]],['manual',[48,51,52]],['closable',[48,51]]]){
    const matches=cases.filter(x=>x.input.post===post);
    assert.equal(matches.length,7);
    for(const {path,releaseCalls} of matches){
      assert.deepEqual(path.slice(path.indexOf(48)),[...branch,53,54,55]);
      assert.equal(releaseCalls,2);
    }
  }
});
test('snapshot projection preserves typed branch joins, dependencies, evidence and regression',()=>{
  const f=fixture(),flow=read(f),ir=incident();
  assert.deepEqual(flow.edges.find(e=>e.from==='assigned' && e.kind==='false'),{from:'assigned',to:'fallback',kind:'false'});
  assert.ok(flow.edges.some(e=>e.from==='mail1' && e.to==='log'));
  assert.ok(flow.dependencies.some(d=>d.to==='mail2' && d.output==='current.assignment_group.manager.email'));
  const pass=V.verify(flow,ir);
  assert.deepEqual(pass.results[1].evidence.path,[1,4,5,6]);
  assert.deepEqual(pass.results.map(r=>r.verdict),Array(4).fill('PASS'));
  assert.deepEqual(pass,V.verify(JSON.parse(JSON.stringify(flow)),C.parse(JSON.stringify(ir))));
  f.steps[4].inputs[0].refs[0].output='current.caller_id.email';
  const fail=V.verify(read(f),ir);
  assert.equal(fail.results[1].evidence.problemStep,5);
  assert.equal(fail.results[1].actual.recipient,'caller_id.email');
  assert.equal(fail.results[1].counterexample.assigned_to,false);
  assert.equal(V.compare(pass,fail)[1].change,'new');
  assert.equal(V.compare(fail,pass)[1].change,'resolved');
  assert.equal(V.compare(pass,pass)[0].change,'same');
  f.steps[4].partial=true;
  assert.equal(V.compare(pass,V.verify(read(f),ir))[0].change,'uncertain');
});
test('missing trigger, mismatched draft and unknown data never prove a rule',()=>{
  const f=fixture(),flow=read(f);
  flow.trigger=null;
  assert.ok(V.verify(flow,incident()).results.every(r=>r.verdict==='INCONCLUSIVE'));
  flow.table='change_request';
  assert.ok(V.verify(flow,incident()).results.every(r=>r.verdict==='NOT_APPLICABLE'));
  f.tree[1].number=7;
  assert.throws(()=>read(f),/reviewMismatch/);
});
test('reject malformed, contradictory, invented, excessive and executable output',()=>{
  for(const edit of [
    ir=>ir.schemaVersion='2',ir=>ir.requirements[0].id='REQ-002',ir=>ir.requirements=[],
    ir=>ir.requirements[0].expect.code='alert(1)',ir=>ir.requirements[0].when.all[0].field='invented',
    ir=>ir.requirements[0].when.all[0].value=1,ir=>ir.requirements[0].when.all[1].value='true',
    ir=>ir.requirements[0].when.all.push(condition('priority','eq','2')),
    ir=>ir.requirements[2].expect.recipient='assigned_to.email',
    ir=>ir.requirements[0].expect.action='eval',ir=>ir.requirements[0].when.all[0].operator='gt',
    ir=>ir.requirements[0].expect.recipient='caller_id.email',ir=>ir.requirements.push(rule(9,[],'log',null,'mustNotExecute')),
    ir=>ir.clarifications=['question'],ir=>ir.requirements=Array(13).fill(ir.requirements[0])
  ]) {
    const ir=structuredClone(incident());edit(ir);
    assert.throws(()=>C.parse(JSON.stringify(ir)),/invalidRequirement/);
  }
  assert.throws(()=>C.parse('return {}'));
  assert.throws(()=>C.parse('x'.repeat(12001)));
});
test('clarification and unsupported responses cannot run partial rules',()=>{
  for(const status of ['needs_clarification','unsupported']) {
    const ir={...document([]),status,[status==='unsupported'?status:'clarifications']:['금액 기준은 얼마인가요?']};
    const result=V.verify(read(fixture()),C.parse(JSON.stringify(ir)));
    assert.deepEqual(result.results,[]);
    assert.equal(result.verdict,status==='unsupported'?'UNSUPPORTED':'INCONCLUSIVE');
  }
});
test('a positive condition does not imply only, and an unrelated priority cannot satisfy it',()=>{
  const f=fixture(),ir=incident();
  f.add('unexpected','action','',[],'mail');
  const results=V.verify(read(f),ir).results;
  assert.equal(results[3].verdict,'FAIL');
  assert.equal(results[2].verdict,'PASS');
});
test('AI explanation is bounded, excludes instance and personal data and cannot overwrite verdicts',()=>{
  const out=V.verify(read(fixture()),incident()),copy=structuredClone(out);
  const payload=V.summary(out,'ko');
  assert.doesNotMatch(payload,/private-|card-|row-|trigger|Private|sys_id/);
  const lines=out.results.map(r=>({id:r.requirementId,text:'저장된 단계의 분기 조건을 확인하세요.'}));
  const answer=explanations=>C.parse(JSON.stringify({explanations}),out.results);
  assert.deepEqual(answer(lines),lines);
  for(const edit of [{id:'REQ-999'},{verdict:'PASS'},{text:'FAIL'}])
    assert.throws(()=>answer([{...lines[0],...edit},...lines.slice(1)]));
  assert.deepEqual(out,copy);
  for(const text of ['Cookie: id=123','api_key=foo','send to x@example.org','a'.repeat(32),'Bearer abc'])
    assert.throws(()=>C.prompt(text),/verifySensitive/);
});
test('Sketch2Flow structure stays partial and outside Studio runtime',()=>{
  const sketch=require('./scripts/sketch2flow.cjs');
  const data={type:'subflow',trigger:null,components:[{category:'action',definition:'look_up_records',annotation:'private'}]};
  const row={identifier:'synthetic-1',task:'Sketch2Flow',source:'synthetic',annotations:['```json\n'+JSON.stringify(data)+'\n```']};
  const result=sketch(row);
  assert.ok(result.partial);
  assert.equal(result.components[0].definition,'look_up_records');
  assert.doesNotMatch(JSON.stringify(result),/private/);
  assert.throws(()=>sketch({...row,annotations:['bad']}));
});

test('PDI redacted Incident Routing and Mail projections reproduce known choices',()=>{
  const route=V.verify(read(pdi(false)),document([rule(1,[],'log')]));
  const routes=route.cases.map((f,i)=>[f,route.paths[i]]);
  assert.deepEqual(routes.find(([f])=>f.priority!==1)[1],[6]);
  assert.deepEqual(routes.find(([f])=>f.priority===1 && f.assigned_to)[1],[1,2,3,6]);
  assert.deepEqual(routes.find(([f])=>f.priority===1 && !f.assigned_to && f['assignment_group.manager'])[1],[1,4,5,6]);
  assert.deepEqual(routes.find(([f])=>f.priority===1 && !f.assigned_to && !f.assignment_group)[1],[1,6]);
  const mail=V.verify(read(pdi(true)),incident());
  assert.deepEqual(mail.results.map(r=>r.verdict),['PASS','PASS','PASS','PASS']);
  assert.deepEqual(mail.results[1].evidence.path,[1,5,6,7,8]);
  assert.equal(V.verify(read(pdi(true)),incident(false)).results[1].verdict,'MISSING');
});

test('independent fork joins, uncertain sibling ordering, and bounded loops',()=>{
  const f=empty();
  f.add('parallel','parallel');
  f.add('one','action','parallel',[],'mail');
  f.add('two','action','parallel',[],'log');
  const ir=document([rule(1,[],'log')]),flow=read(f);
  assert.equal(flow.edges.filter(e=>e.kind==='fork').length,2);
  assert.equal(V.verify(flow,ir).results[0].verdict,'PASS');
  Object.assign(ir.requirements[0].expect,{type:'sequence',after:'send_email'});
  assert.equal(V.verify(flow,ir).results[0].verdict,'INCONCLUSIVE');
  f.tree[1].kind='loop';f.tree[1].studioType='DOUNTIL';
  const run=occ=>V.verify(read(f),document([rule(1,[],'log',null,occ)])).results[0].verdict;
  assert.equal(run('atLeastOnce'),'PASS');
  assert.equal(run('exactlyOnce'),'INCONCLUSIVE');
  f.tree[1].studioType='FOREACH';
  assert.equal(run('atLeastOnce'),'INCONCLUSIVE');
});

test('path cache invalidates on guard edits and isolates recipient-only edits',()=>{
  const f=fixture(),cache={},ir=incident(),progress=[];
  const start=V.verify(read(f),ir,cache,n=>progress.push(n));
  const initial=[...cache.runs.values()][0];
  assert.ok(progress[0]===10 && progress.at(-1)===100);
  const flow=read(f);flow.nodes[4].recipient='caller_id.email';
  const next=V.verify(flow,ir,cache);
  assert.equal([...cache.runs.values()][0],initial);
  assert.equal(next.results[1].verdict,'FAIL');
  assert.deepEqual(start.results[1].evidence.dependencies,[1,2,3,4,5]);
  flow.nodes[0].condition[0].value=2;
  assert.deepEqual(V.verify(flow,ir,cache),V.verify(flow,ir));
  assert.notEqual([...cache.runs.values()][0],initial);
});

test('one completed test run distinguishes missing data, SLA, skipped and routed recipients',()=>{
  const f=empty();
  f.add('mail','action','',[],'mail');
  const report=globalThis.flokyFlowReview.analyze(f.tree,f.saved);
  const step={key:'row-mail',type:'action',state:'complete',startMs:1,elapsedMs:1800000,route:'assigned'};
  const execution={flow:report.flow,account:report.account,state:'complete',created:'2026-12-18 09:00:01',
    steps:[step],facts:{priority:1,assigned_to:true}};
  const timed=rule(1,[],'send_email');
  Object.assign(timed.expect,{type:'within',minutes:30});
  const ir=document([timed,rule(2,[condition('priority','neq','2')],'send_email','assigned_to.email')]);
  const results=()=>V.observe(report,ir,execution).results.map(r=>r.verdict);
  assert.equal(V.verify(read(f),ir).results[0].verdict,'INCONCLUSIVE');
  assert.deepEqual(results(),['PASS','INCONCLUSIVE']);
  step.elapsedMs++;step.recipient='assigned';
  assert.deepEqual(results(),['FAIL','PASS']);
  delete execution.facts.priority;delete step.elapsedMs;
  assert.deepEqual(results(),['INCONCLUSIVE','INCONCLUSIVE']);
  step.state='skipped';
  assert.equal(results()[0],'MISSING');
  execution.steps=[];
  assert.equal(results()[0],'INCONCLUSIVE');
  execution.created='2026-12-18 09:00:00';
  assert.throws(results,/runStale/);
  execution.account='other';
  assert.throws(results,/runMismatch/);
});

test('reviewed documentation is version-scoped, bounded and separate from case data',()=>{
  const out=V.verify(read(fixture()),incident()),docs=globalThis.flokyVerificationDocs;
  assert.deepEqual(docs.retrieve(out,'unknown'),[]);
  const refs=docs.retrieve(out);
  assert.ok(refs.length>0 && refs.length<=3 && refs.every(e=>e.url.startsWith('https://www.servicenow.com/docs/r/zurich/')));
  assert.equal(JSON.parse(V.summary(out,'ko')).references[0].release,'Zurich');
  const {f,ir}=mutations()[3];
  assert.doesNotMatch(V.summary(V.verify(read(f),ir),'ko'),/u_amount_krw|1000000/);
});

test('bounded expansion, malformed durations and hidden cross-table assumptions fail closed',()=>{
  const action=rule(1,[],'log');
  Object.assign(action.expect,{type:'within',minutes:-3});
  assert.throws(()=>C.validate(document([action])),/invalidRequirement/);
  const before=read(fixture());
  before.nodes[1].condition=[{op:'=',field:'untrusted',value:true}];
  assert.ok(V.verify(before,incident()).results.every(r=>r.verdict==='INCONCLUSIVE'));
  assert.throws(()=>C.scenarios(incident().requirements,['u_amount_krw','approval_state','active'],
    Array.from({length:80},(_,i)=>100*i)),/verifyBudget/);
});

test('A later opaque action cannot erase an observed forbidden send in the static path',()=>{
  const f=empty();f.add('send','action','',[],'mail');f.add('unknown','action');
  const ir=document([rule(1,[],'send_email',null,'mustNotExecute')]);
  assert.equal(V.verify(read(f),ir).results[0].verdict,'FAIL');
});
test('Only a matching saved approval predicate can corroborate a run with a rejected update',()=>{
  const {f,ir}=require('./tests/advanced-fixtures.cjs').approvals();
  const report=globalThis.flokyFlowReview.analyze(f.tree,f.saved);
  const run={flow:report.flow,account:report.account,state:'complete',created:'2026-12-18 09:00:01',
    facts:{u_amount_krw:1500000},steps:f.steps.map((s,i)=>({key:s.record,type:s.type,state:'complete',
      conditions:read(f).nodes[i].condition,approval:s.effect==='approval'?'rejected':undefined}))};
  assert.equal(V.observe(report,ir,run).results[2].verdict,'FAIL');
  run.steps[2].conditions=null;
  assert.equal(V.observe(report,ir,run).results[2].verdict,'INCONCLUSIVE');
});
