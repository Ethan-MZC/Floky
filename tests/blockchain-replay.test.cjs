'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {flows}=require('../docs/examples/blockchain/flows.cjs');
const {replay}=require('../docs/examples/blockchain/replay.cjs');

// Expected captures are independent of the templates and the security rules.
// Mail subjects and the last audit entry contain only the request identifier.
const request='u_chain_request.u_case_id';
const expected={
  treasury:{failed:4,subjects:[4,8,9],fields:[
    'u_chain_request.u_context','u_safe_proposal.u_private_key','u_safe_proposal.u_beneficiary_address',
    'u_safe_proposal.u_signer_email','u_safe_proposal.u_recovery_phrase','u_chain_request.u_amount',
    'u_chain_request.u_notes',request]},
  fork:{failed:3,subjects:[4,8],fields:[
    'u_node_rollout.u_management_ip','u_chain_request.u_context','u_node_rollout.u_jwt_secret',
    'u_node_rollout.u_rpc_endpoint','u_node_rollout.u_ops_token','u_node_rollout.u_standby_host',
    'u_chain_request.u_notes',request]},
  release:{failed:5,subjects:[5,7],fields:[
    'u_sdk_release.u_publisher_session','u_sdk_release.u_registry_token','u_sdk_release.u_recovery_code',
    'u_sdk_release.u_runner_auth','u_chain_request.u_context','u_sdk_release.u_embargoed_advisory',
    'u_chain_request.u_notes',request]}
};
const port={email:'ah_body',http:'body',write:'values',log:'log_message'};
for (const flow of flows) test(flow.key+' isolates captures and preserves both ungated actions',()=>{
  const {failed,subjects,fields}=expected[flow.key],cases=replay(flow);
  assert.equal(cases.filter(c=>c.guard).length,1);
  assert.equal(cases.filter(c=>!c.guard).length,failed);
  assert.equal(new Set(cases.map(c=>c.label)).size,cases.length);
  for (const entry of cases) {
    assert.deepEqual(Object.keys(entry).sort(),['guard','label','receipts','steps']);
    assert.deepEqual(entry.steps,entry.guard?[1,2,3,4,5,6,7,8,9,10]:[1,2,3,10]);
    const receipts=[];
    for (const sink of entry.guard?[2,4,5,6,7,8,9,10]:[2,10]) {
      if (subjects.includes(sink)) receipts.push({sink,port:'ah_subject',path:request});
      receipts.push({sink,port:port[flow.steps[sink-1].kind],path:fields[sink===2?0:sink-3]});
    }
    assert.deepEqual(entry.receipts,receipts);
  }
  assert.doesNotMatch(JSON.stringify(cases),/CANARY|\.invalid|\{\{|https:|@/);
});

test('receipts reflect repeated and changed pills and a misplaced branch without retaining text',()=>{
  const flow=structuredClone(flows.find(f=>f.key==='treasury'));
  const mail=flow.steps[3];
  delete mail.parent;
  mail.inputs.ah_body='private_note {{trigger.current.u_notes}} twice {{trigger.current.u_notes}} '+
    '{{lookup.Record.u_signer_email}}';
  const cases=replay(flow);
  for (const c of cases) {
    assert.deepEqual(c.receipts.filter(r=>r.sink===4),[
      {sink:4,port:'ah_subject',path:request},
      {sink:4,port:'ah_body',path:'u_chain_request.u_notes'},
      {sink:4,port:'ah_body',path:'u_safe_proposal.u_signer_email'}
    ]);
  }
  assert.doesNotMatch(JSON.stringify(cases),/private_note|twice|CANARY/);
});

test('out-of-scope ports, destinations, scripts, forged markers and unsupported guards are rejected',()=>{
  for (const [index,patch] of [
    [0,{conditions:'u_request=all'}],[2,{condition:'{{lookup.Record.u_quorum_met}}=false^EQ'}],
    [3,{ah_to:'qa@example.org'}],[3,{ah_cc:'qa@partner.invalid'}],[4,{url:'https://example.org/'}],
    [3,{ah_body:'{{other.Record.u_token}}'}],[3,{ah_body:'javascript:{{trigger.current.u_notes}}'}],
    [3,{ah_body:'__FLOKY_CANARY_0__{{trigger.current.u_notes}}'}],
    [5,{values:'u_value={{trigger.current.u_notes}}^other=secret^EQ'}]
  ]) {
    const flow=structuredClone(flows.find(f=>f.key==='treasury'));
    Object.assign(flow.steps[index].inputs,patch);
    assert.throws(()=>replay(flow),/^Error: Unsupported synthetic replay input$/);
  }
});
