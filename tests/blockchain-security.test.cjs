'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {check,dashboard} = require('../docs/examples/blockchain/check.cjs');
const {designs,basePolicy,defaults,policyFor,project,counts} = require('../docs/examples/blockchain/security.cjs');
const results = (d,settings=defaults,role='user') =>
  project(d.saved,policyFor(designs,basePolicy,settings,1),role);

test('all three saved designs match independent mock receipts and meet the per-flow denial floor',()=>{
  const report = check();
  assert.deepEqual(report.map(d=>d.cases.length),[5,4,6]);
  for (const d of report) {
    const {security:s,flow,fields} = d;
    assert.deepEqual(fields,Object.keys(defaults[flow.key]).sort());
    assert.equal(fields.length,9);
    assert.deepEqual([s.total,s.deny,s.percent,s.suspicious,s.lookup,s.unknown],[11,6,54.5,1,1,0]);
    for (const role of ['user','reviewer']) {
      const projection = results(d,defaults,role);
      assert.doesNotMatch(JSON.stringify(projection),/u_|invalid|\{\{|CANARY|flowFields|https:|@/);
      assert.deepEqual(projection.rules,role==='reviewer'?basePolicy.rules:[]);
      const denied = projection.findings.filter(row=>row.status==='deny');
      assert.deepEqual(denied.map(row=>row.sink),[2,4,5,6,7,8]);
      assert.deepEqual([...new Set(denied.map(row=>row.channel))].sort(),['email','http','log','write']);
      assert.ok(denied.some(f=>f.category==='credential' && f.reason==='credential'));
      assert.deepEqual(projection.findings.filter(f=>f.status==='review').map(f=>[f.sink,f.reason]),
        [[1,'input'],[9,'unapproved']]);
      assert.equal(projection.findings.find(row=>row.sink===10).status,'allow');
      for (const run of d.cases) {
        assert.deepEqual(denied.filter(f=>run.receipts.some(r=>f.sink===r.sink)).map(f=>f.sink),
          run.guard?[2,4,5,6,7,8]:[2]);
      }
    }
  }
});

test('wallet and RPC fields match distinct address rules without exposing the source path',()=>{
  for (const [d,step,key] of [[designs[0],5,'wallet_address'],[designs[1],6,'rpc_endpoint']]) {
    const projection = results(d,defaults,'reviewer');
    const row = projection.findings.find(f=>f.sink===step);
    assert.deepEqual([row.category,row.status,row.reason,row.destination],[key,'deny','policy','external']);
    assert.ok(projection.rules.some(rule=>rule.category===key && rule.decision==='deny' &&
      rule.channel===row.channel && rule.destination===row.destination && rule.masked===row.masked));
    assert.doesNotMatch(JSON.stringify(projection),/u_beneficiary_address|u_rpc_endpoint|\.invalid/);
  }
});

test('one decision per step even for multiple disallowed ports, without treating filters as leaks',()=>{
  const settings = structuredClone(defaults);
  settings.treasury['u_chain_request.u_case_id']='internal';
  const response = results(designs[0],settings);
  assert.equal(response.findings.filter(r=>r.status==='deny').length,10);
  assert.equal(counts(response).deny,8);
  assert.equal(counts(response).suspicious,1);
  assert.equal(counts(response).lookup,1);
});

test('the same request field has three local classifications and edits cannot cross roots',()=>{
  const field = 'u_chain_request.u_context';
  const settings = structuredClone(defaults);
  assert.deepEqual(designs.map(d=>settings[d.flow.key][field]),['financial','internal','personal']);
  settings.treasury[field]='free_text';
  const report = check(settings);
  assert.equal(report[0].security.deny,5);
  assert.equal(report[0].security.suspicious,2);
  for (const d of designs.slice(1)) assert.deepEqual(results(d,settings),results(d));
  settings.treasury['u_chain_request.u_notes']='credential';
  assert.ok(results(designs[0],settings).findings.some(r=>r.sink===9 && r.reason==='credential'));
  delete settings.treasury['u_safe_proposal.u_private_key'];
  assert.equal(check(settings)[0].security.unknown,1);
  settings.treasury={};
  assert.equal(check(settings)[0].security.unknown,9);
});

test('reject invented and cross-flow fields, stale classifications and arbitrary imported values',()=>{
  for (const patch of [{'u_sdk_release.u_recovery_code':'credential'},{'u_chain_request.*':'contact'},
    {'u_chain_request.u_notes':'allow'},{'u_chain_request.u_notes':'</script>'},
    JSON.parse('{"__proto__":"contact"}')]) {
    assert.throws(()=>dashboard({...defaults,treasury:patch}));
  }
  assert.throws(()=>check({...defaults,extra:{}}));
  assert.throws(()=>check({...defaults,release:null}));
});
