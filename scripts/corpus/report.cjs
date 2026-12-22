// Run after fetch.py and bpmn.py. No network, model calls, or workflow execution.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const sketch=require('../sketch2flow.cjs'),{describe,learn}=require('./patterns.cjs');
const dir=process.argv[2];
function rows(file){
  return fs.readFileSync(path.join(dir,file),'utf8').trim().split('\n').map(l=>JSON.parse(l));
}
const versions=JSON.parse(fs.readFileSync(path.join(dir,'versions.json')));
assert.equal(versions.sketch,require('../../tests/sketch-structure.json').sha);
assert.equal(versions.miwg,'4d7d9ffd33387613bf865d791c84c0c67ced03a3');
function split(name,count){
  const samples=[],origins={},stats={rows:0,empty:0,steps:0,maxSteps:0,contained:0,dataLinks:0,unresolvedTokens:0,unknownRoles:0,opaqueDefinitions:0};
  for(const file of fs.readdirSync(dir).filter(f=>f.startsWith(name+'-')&&f.endsWith('.jsonl')).sort()){
    for(const row of rows(file)){
      const flow=sketch(row),s=describe(flow);
      stats.rows++;stats.steps+=s.size;stats.maxSteps=Math.max(stats.maxSteps,s.size);
      stats.contained+=s.contained;stats.dataLinks+=s.links;stats.unresolvedTokens+=flow.unresolved;
      stats.unknownRoles+=s.unknown;stats.opaqueDefinitions+=flow.components.filter(c=>!c.definition).length;
      origins[flow.origin]=(origins[flow.origin]||0)+1;
      if(s.size)samples.push(s);else stats.empty++;
    }
  }
  assert.equal(stats.rows,count,'incomplete split');
  const unique=new Map(samples.map(s=>[s.shape,s]));
  return {stats:{...stats,origins,uniqueNonempty:unique.size},unique:[...unique.values()]};
}
const train=split('train',19674),val=split('val',1596);
const {support,shapes}=learn(train.unique);
const unseen=val.unique.filter(s=>!shapes.has(s.shape));
// Each training shape contributes at most one vote per pattern. Removing its
// own vote is equivalent to holding out every duplicate of that shape at once.
function measure(samples,minShapes,leaveOut=false){
  const hits=samples.map(s=>s.motifs.filter(m=>(support.get(m.pattern)||0)-Number(leaveOut)>=minShapes).length);
  return {minShapes,any:hits.filter(Boolean).length,
    all:hits.filter((n,i)=>n>0 && n===samples[i].motifs.length).length,
    matchedRelations:hits.reduce((a,b)=>a+b,0)};
}
function coverage(samples,leaveOut=false){
  return {shapes:samples.length,withRelations:samples.filter(s=>s.motifs.length).length,
    relations:samples.reduce((n,s)=>n+s.motifs.length,0),
    coverage:[1,5,10].map(k=>measure(samples,k,leaveOut))};
}
function internalChecks(){
  for(const name of ['review-paths','review-execution','review-evidence','flow-review',
    'verification-contract','verification-engine','flow-map-paths','flow-map-patterns','flow-map-structure','flow-map'])require('../../extension/'+name+'.js');
  const sample=require('../../tests/map-sample.cjs');
  return [sample(),sample.approvalLoop()].map(({tree,saved})=>{
    const report=globalThis.flokyFlowReview.analyzeMap(tree,saved);
    const {flow}=globalThis.flokyFlowMap.build(report),s=describe(flow);
    return {steps:s.size,relations:s.motifs.length,matched:measure([s],5).matchedRelations};
  });
}
const bpmn=rows('bpmn.jsonl');
assert.equal(bpmn.length,22);
const refs=bpmn.map(describe);
const sum=field=>refs.reduce((n,s)=>n+s[field],0);
const ranked=[...support].sort(([a,n],[b,m])=>m-n||(a<b?-1:a>b?1:0));
const result={versions,train:train.stats,val:val.stats,validation:coverage(unseen),
  leaveOneShapeOut:coverage(train.unique,true),syntheticStudio:internalChecks(),
  bpmn:{files:refs.length,nodes:sum('size'),sequencePairs:sum('controlLinks'),forks:sum('forks'),merges:sum('merges'),
    unresolved:bpmn.reduce((n,r)=>n+r.unresolved,0)},
  patterns:Object.fromEntries(ranked.filter(([,n])=>n>=5))};
console.log(JSON.stringify(result,null,2));
