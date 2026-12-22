// Recompute the Codex batch against the exact typed snapshot exported by the sidebar.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
require('../extension/verification-contract.js');
require('../extension/workflow-model.js');
const C=globalThis.flokyContract,V=globalThis.flokyWorkflowModel;
const ref=require('../tests/requirements-dvt.cjs').slice(0,16);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const dir=path.join(__dirname,'../dist/benchmark-workflow-v2'),file=name=>path.join(dir,name);
const rows=read(file('responses.json')),run=read(file('run.json'));
const {source,format,ir,outcome}=read(process.argv[2]);
assert.equal(format,'floky-workflow-1');
assert.equal(run.inputs,hash(ref.map(({id,text})=>({id,text}))));
assert.equal(run.contract,hash([C.workflowInstructions,C.workflowSchema]));
assert.equal(rows.length,16);
const model=V.simulate(source),control=V.evaluate(model,ir);
const assumed=V.assumeCurrentItem(source),alternative=assumed&&V.simulate(assumed);
if(alternative)control.assumedItem=V.evaluate(alternative,ir).verdict;
assert.deepEqual(JSON.parse(JSON.stringify(control)),outcome,'Panel and local verdict differ');
const cases=rows.map((r,i)=>{
  const {id,text,domain}=ref[i];assert.equal(r.id,id);assert.equal(r.state,'done');
  const compiled=C.parseWorkflow(r.raw);
  const result=V.evaluate(model,compiled);
  console.log(id,result.verdict,result.rules.map(a=>a.verdict+' '+a.failures+'/'+a.checked+(a.reasons.length?' '+a.reasons.join(','):'')).join(' | '));
  return {id,text,domain,ms:r.ms,tokens:r.tokens,compiled,verdict:result.verdict,rules:result.rules,
    assumedItem:alternative&&V.evaluate(alternative,compiled).verdict};
});
const summary={sourceHash:hash(source),steps:source.steps.length,traces:model.traces.length,unknown:model.unknown,
  unresolved:model.unresolved,maxResults:model.maxResults,limits:model.limits,ready:cases.filter(x=>x.compiled.status==='ready').length,
  rules:cases.reduce((n,x)=>n+x.rules.length,0),...Object.fromEntries(['PASS','FAIL','INCONCLUSIVE'].map(v=>[v,cases.filter(x=>x.verdict===v).length])),
  tokens:rows.reduce((n,r)=>n+r.tokens,0),ms:Date.parse(run.ended)-Date.parse(run.started),panel:control.verdict};
console.log(summary);
fs.writeFileSync(file('verification.json'),JSON.stringify({run,summary,cases},null,2)+'\n');
const csv=[['문항','분류','요구사항','컴파일','판정','현재 항목 연결 가정 시 문항 판정','규칙','규칙별 판정','해당 건수','위반 후보','보류 사유','증거 단계','예시 경로','잠금 호출','규칙 원문'],
  ...cases.flatMap(x=>x.rules.map((r,i)=>[x.id,x.domain,x.text,x.compiled.status,x.verdict,x.assumedItem,i+1,r.verdict,r.checked,r.failures,
    r.reasons.join(', '),r.evidence?.steps.join(', '),r.evidence?.path.join(' → '),JSON.stringify(r.evidence?.locks),JSON.stringify(x.compiled.rules[i])]))];
fs.writeFileSync(file('rules.csv'),'\ufeff'+csv.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
