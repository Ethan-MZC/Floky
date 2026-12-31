'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {flows}=require('../docs/examples/blockchain/flows.cjs');
const {verify}=require('../docs/examples/blockchain/verify.cjs');

test('Verify checks both saved routes, including the common preflight and audit',()=>{
  assert.deepEqual(flows.map(f=>f.key).sort(),['fork','release','treasury']);
  for (const flow of flows) {
    const before=structuredClone(flow),result=verify(flow);
    assert.equal(result.verdict,'PASS',flow.key);
    assert.equal(result.ok,true);
    assert.equal(result.unknown,0);
    assert.deepEqual(result.issues,[]);
    assert.ok(result.links>=flow.steps.length);
    assert.deepEqual(result.cases,[
      {guard:false,steps:[1,2,3,10],violations:[]},
      {guard:true,steps:[1,2,3,4,5,6,7,8,9,10],violations:[]}
    ]);
    assert.deepEqual(flow,before);
  }
});

test('Moving a protected action outside its gate produces a counterexample on rejection',()=>{
  for (const flow of structuredClone(flows)) {
    delete flow.steps[8].parent;
    const result=verify(flow);
    assert.equal(result.verdict,'FAIL',flow.key);
    assert.equal(result.ok,false);
    assert.deepEqual(result.cases.find(c=>!c.guard).violations,['forbidden step9']);
    assert.deepEqual(result.cases.find(c=>c.guard).violations,[]);
  }
});

test('The saved condition controls execution even when the declared business goal differs',()=>{
  const flow=structuredClone(flows[0]);
  const gate=flow.steps[2];
  gate.inputs.condition=gate.inputs.condition.replace('=true','=false');
  const result=verify(flow);
  assert.equal(result.verdict,'FAIL');
  assert.ok(result.cases.every(c=>c.violations.length));
  gate.inputs.condition='{{lookup.Record.u_untyped}}=true^EQ';
  assert.deepEqual(verify(flow).issues,[{code:'reviewGuardUnknown',step:3}]);
});

test('Missing, malformed and untyped guards never prove either route',()=>{
  for (const flow of structuredClone(flows)) {
    const gate=flow.steps[2],condition=gate.inputs.condition;
    for (const inputs of [null,{},...['',false,condition.replace('lookup.','trigger.'),
      condition.replace('=true','=1'),condition.replace('^EQ','^ORactive=true^EQ'),
      'javascript:doNotExecute()'].map(condition=>({condition}))]) {
      gate.inputs=inputs;
      const result=verify(flow);
      assert.equal(result.verdict,'INCONCLUSIVE',flow.key);
      assert.equal(result.ok,false);
      assert.ok(result.unknown>0);
      assert.deepEqual(result.cases,[]);
      assert.ok(result.issues.some(issue=>issue.step===3));
    }
  }
});

test('A skipped common audit and malformed references cannot pass Verify',()=>{
  const flow=structuredClone(flows[0]);
  const audit=flow.steps.at(-1);
  audit.parent=flow.steps[2].id;
  const result=verify(flow);
  assert.equal(result.verdict,'FAIL');
  assert.deepEqual(result.cases.find(c=>!c.guard).violations,['count step10']);
  delete audit.parent;
  for (const [source,code] of [['missing','reviewUnresolved'],[flow.steps[3].id,'reviewBranch'],
                              [audit.id,'reviewOrder']]) {
    audit.inputs.log_message='{{'+source+'.out}}';
    const check=verify(flow);
    assert.equal(check.verdict,'INCONCLUSIVE');
    assert.ok(check.issues.some(issue=>issue.code===code && issue.step===10));
  }
});

test('Verify returns only structural evidence, never the synthetic input or metadata',()=>{
  const flow=structuredClone(flows[0]);
  const canary='raw_canary_never_in_verification';
  flow.steps.at(-1).inputs.log_message=canary+' {{trigger.current.'+canary+'}}';
  const result=verify(flow);
  assert.equal(result.verdict,'PASS');
  const wire=JSON.stringify(result);
  for (const text of [canary,flow.id,flow.table,flow.goal.guardOutput]) assert.ok(!wire.includes(text));
});
