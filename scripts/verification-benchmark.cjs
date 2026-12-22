// Local only. Run with node scripts/verification-benchmark.cjs
for(const file of ['review-paths','review-schema','review-evidence','flow-review','verification-contract','verification-docs','verification-engine'])
  require('../extension/'+file+'.js');
const {fixture,incident}=require('../tests/verification-fixtures.cjs');
const examples=require('../tests/verification-mutations.cjs');
const V=globalThis.flokyVerification,P=globalThis.flokyReviewPaths;
const read=f=>globalThis.flokyFlowReview.analyze(f.tree,f.saved);
const ratio=(n,d)=>d?Number((n/d).toFixed(4)):null;
const issue=v=>v==='MISSING' || v==='FAIL';
function accuracy() {
  let tp=0,fp=0,tn=0,fn=0,unknown=0,exact=0,covered=0,total=0,branches=0,taken=0;
  const samples=[...examples(),...require('../tests/advanced-fixtures.cjs').mutations()];
  for(const {label,index,expected,f,ir} of samples) {
    const report=read(f),out=V.verify(V.flowIR(report),ir),actual=out.results[index].verdict;
    if(actual===expected) exact++;else console.error(label,expected,actual);
    if(actual==='INCONCLUSIVE') unknown++;
    if(issue(expected)) {if(issue(actual)) tp++;else fn++;}
    if(expected==='PASS') {if(issue(actual)) fp++;else if(actual==='PASS') tn++;}
    total+=ir.requirements.length;
    covered+=out.results.filter(r=>r.evidence.observations.length).length;
    for(const row of report.paths.items.filter(r=>r.step.kind==='if')) {
      const states=out.cases.map((c,i)=>report.paths.items.map(s=>out.paths[i].includes(s.order)?P.YES:
        out.uncertain[i].includes(s.order)?P.MAY:P.NO));
      const parent=report.paths.byId.get(row.parent);
      const seen=new Set(states.filter(s=>!parent || s[parent.index]===P.YES).map(s=>s[row.index]));
      branches+=2;taken+=Number(seen.has(P.YES))+Number(seen.has(P.NO));
    }
  }
  if(exact!==samples.length) process.exitCode=1;
  return {samples:samples.length,exact,tp,fp,tn,fn,precision:ratio(tp,tp+fp),recall:ratio(tp,tp+fn),
    f1:ratio(2*tp,2*tp+fp+fn),falsePositiveRate:ratio(fp,fp+tn),falseNegativeRate:ratio(fn,tp+fn),
    mutationDetection:ratio(tp,tp+fn),requirementCoverage:ratio(covered,total),
    inconclusive:ratio(unknown,samples.length),branchCoverage:ratio(taken,branches)};
}
function performanceRun(n) {
  const f=fixture(),ir=incident(),legacy={target:'mail',priority:1,audience:'fallback',common:true};
  while(f.steps.length<n) f.add('extra'+f.steps.length,'action','',[],'log');
  const samples=[];
  for(let i=0;i<13;i++) {
    const wire=JSON.stringify(f),t=performance.now(),decoded=JSON.parse(wire);
    const start=performance.now(),report=read(decoded),a=performance.now();
    P.assess(report.paths,legacy);
    const b=performance.now(),flow=V.flowIR(report),c=performance.now();
    const cache={},result=V.verify(flow,ir,cache),d=performance.now();
    const again=V.verify(flow,ir,cache);
    V.compare(result,again);
    const e=performance.now();
    flow.nodes[4].recipient='caller_id.email';
    const incremental=V.verify(flow,ir,cache),end=performance.now();
    if(incremental.results[1].verdict!=='FAIL') throw Error('incremental missed recipient change');
    if(i>=3) samples.push({parse:start-t,savedAnalysis:a-start,legacyAssessment:b-a,projection:c-b,verify:d-c,incremental:end-e,
      recheckWithDiff:e-d,heapMiB:process.memoryUsage().heapUsed/1048576,
      explanationBytes:Buffer.byteLength(V.summary(result,'ko')),completed:Number(again.results.length===ir.requirements.length)});
  }
  const med=key=>samples.map(s=>s[key]).sort((a,b)=>a-b)[Math.floor(samples.length/2)];
  return {steps:n,...Object.fromEntries(Object.keys(samples[0]).map(k=>
    [k,k==='completed'?ratio(samples.reduce((sum,s)=>sum+s.completed,0),samples.length):Number(med(k).toFixed(3))]))};
}
console.log(JSON.stringify({runtime:process.version,accuracy:accuracy(),timings:[10,50,100,500,1000].map(performanceRun)},null,2));
