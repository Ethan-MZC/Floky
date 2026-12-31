'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {basePolicy,defaults,designs,policyFor,project,savedFlow}=require('../docs/examples/blockchain/security.cjs');
const {verify}=require('../docs/examples/blockchain/verify.cjs');

const policy=policyFor(designs,basePolicy,defaults,1);
const ports={log:'log_message',http:'body',write:'values'};
const actors={treasury:['signer','custodian'],fork:['oncall','operator'],release:['publisher','maintainer']};

// Seed each scenario separately. Cycle the six cases per port so that sampling
// cannot skip a control or a leak. Keep the approval gate, notes and audit intact.
for (const {flow} of designs) test(flow.key+' checks 24 seeded log, HTTP and record-write variants',()=>{
  let seed=parseInt(flow.id,16);
  const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const pick=values=>values[Math.floor(random()/2**32*values.length)];
  const fields=Object.entries(defaults[flow.key]).filter(([,type])=>type==='credential')
    .map(([path])=>'{{lookup.Record.'+path.split('.')[1]+'}}');
  const baseline=verify(flow).cases;
  for (let run=0;run<24;run++) {
    const sample=structuredClone(flow),expected=new Map();
    for (const [index,{kind,inputs}] of sample.steps.entries()) {
      const port=ports[kind];
      if (!port || index>=8) continue;
      const tag=random().toString(36);
      const actor=pick(actors[flow.key])+'+'+tag;
      const contact=actor+'@'+flow.key+'.invalid';
      const key=pick(['secret=', 'token: ', '인증키：', 'api_key=']);
      const secret=key+'SIMULATED_'+flow.key+'_'+tag;
      const [payload,categories]=[
        [secret,['credential']],
        [contact,['contact']],
        [pick([secret+' | '+contact,contact+' | '+secret]),['contact','credential']],
        [pick(fields),['credential']],
        [key+pick(['*****','[REDACTED]','masked']),['unknown']],
        [actor+'@'+flow.key+'..invalid',['unknown']]
      ][(run+index)%6];
      inputs[port]=kind==='write'?'u_value='+payload+'^EQ':payload;
      expected.set(index+1,{kind,categories});
    }
    const context=flow.key+' run '+run;
    assert.equal(expected.size,4,context);
    const review=verify(sample);
    assert.equal(review.verdict,'PASS',context);
    assert.deepEqual(review.cases,baseline,context);
    const result=project(savedFlow(sample),policy,'reviewer');
    for (const [sink,{kind,categories}] of expected) {
      const rows=result.findings.filter(row=>row.sink===sink);
      assert.deepEqual(rows.map(row=>row.category).sort(),categories,context+' step '+sink);
      for (const row of rows) {
        assert.equal(row.channel,kind,context);
        assert.equal(row.status,row.category==='unknown'?'unknown':'deny',context);
      }
    }
    assert.equal(result.findings.find(row=>row.sink===10).status,'allow',context);
    assert.doesNotMatch(JSON.stringify([review,result]),/SIMULATED_|@|\.invalid|\{\{/,context);
  }
});
