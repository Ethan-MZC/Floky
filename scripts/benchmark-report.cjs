// Offline only. Regenerate a scored JSON and an Excel-compatible case list per suite.
const {readFileSync,writeFileSync,existsSync}=require('node:fs');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const score=require('./compiler-benchmark.cjs');
const C=globalThis.flokyContract;
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const cell=value=>{
  let s=String(value??'');
  if(/^\s*[=+@-]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
const ratio=(n,d)=>d?Number((n/d).toFixed(4)):null;
function analyze(suite) {
  if(!['ko','dvt','wording'].includes(suite))throw Error('Unknown benchmark suite');
  const ref=require('../tests/requirements-'+suite+'.cjs');
  const file=s=>join(__dirname,'../dist/benchmark-'+suite,s);
  const read=f=>JSON.parse(readFileSync(file(f),'utf8'));
  const run=read('run.json'),data=read('responses.json');
  if(!run.ended || run.suite!==suite || data.length!==ref.length ||
     run.inputs!==sha(ref.map(({id,text})=>({id,text:C.prompt(text)}))) ||
     run.reference!==sha(ref) || run.contract!==sha([C.instructions,C.schema]) ||
     data.some((r,i)=>r.state!=='done'||r.id!==ref[i].id || sha(r)!==sha(read(r.id+'.json'))))
    throw Error('Incomplete or mismatched run');
  const metrics=score(data,ref);
  const latencies=data.map(r=>r.ms).sort((a,b)=>a-b);
  const n=data.length;
  const median=(latencies[Math.floor((n-1)/2)]+latencies[Math.floor(n/2)])/2;
  const p95=latencies[Math.ceil(n*.95)-1];
  const usage={};
  for(const key of ['inputTokens','cachedInputTokens','outputTokens','reasoningOutputTokens','totalTokens'])
    usage[key]=data.every(r=>Number.isSafeInteger(r.usage?.[key]))?data.reduce((sum,r)=>sum+r.usage[key],0):null;
  const cases=data.map((r,i)=>{
    const {id,domain,text,status,gold,group}=ref[i];
    const m=score([r],ref);
    let actual=null;
    try{actual=C.parse(r.raw);}catch{}
    return {id,domain,text,group,expected:status,actual:actual?.status??'invalid',
      valid:!!m.contract,statusMatch:!!m.status,ruleMatch:m.exactRuleSet===null?null:!!m.exactRuleSet,
      match:m.status===1&&m.exactRuleSet!==0,expectedRules:gold?.requirements.length??0,
      returnedRules:actual?.requirements.length??0,ms:r.ms,tokens:r.tokens,
      reasons:actual?[...actual.clarifications,...actual.unsupported]:[],gold:gold??null,response:actual};
  });
  const count=f=>cases.filter(f).length;
  const tally=key=>Object.fromEntries([...new Set(cases.map(x=>x[key]))].map(v=>{
    const rows=cases.filter(x=>x[key]===v);
    return [v,{n:rows.length,status:rows.filter(x=>x.statusMatch).length,match:rows.filter(x=>x.match).length}];
  }));
  const summary={metrics,medianMs:median,p95Ms:p95,minMs:latencies[0],maxMs:latencies.at(-1),
    elapsedMs:Date.parse(run.ended)-Date.parse(run.started),usage,
    transportFailures:existsSync(file('failures.jsonl'))?readFileSync(file('failures.jsonl'),'utf8').trim().split('\n').length:0,
    expectedRules:cases.reduce((s,x)=>s+x.expectedRules,0),returnedRules:cases.reduce((s,x)=>s+x.returnedRules,0),
    valid:count(x=>x.valid),match:count(x=>x.match),matchRate:ratio(count(x=>x.match),n),
    discrepancies:cases.filter(x=>!x.match).map(x=>x.id),byExpected:tally('expected'),byDomain:tally('domain')};
  writeFileSync(file('report.json'),JSON.stringify({run,summary,cases},null,2)+'\n');
  const csv=[['ID','범주','요구사항','기대 상태','실제 상태','계약 유효','상태 일치','전체 규칙 일치','기대 규칙 수','반환 규칙 수','확인 질문 또는 미지원 사유','지연(ms)','보고 토큰','기대 JSON','응답 JSON'],
    ...cases.map(x=>[x.id,x.domain,x.text,x.expected,x.actual,x.valid,x.statusMatch,x.ruleMatch,
      x.expectedRules,x.returnedRules,x.reasons.join(' / '),x.ms,x.tokens,x.gold?JSON.stringify(x.gold):'',x.response?JSON.stringify(x.response):''])];
  writeFileSync(file('cases.csv'),'\ufeff'+csv.map(line=>line.map(cell).join(',')).join('\r\n')+'\r\n');
  return summary;
}
if(require.main===module)for(const suite of process.argv.slice(2)) {
  const {byDomain,...result}=analyze(suite);
  console.log(suite,JSON.stringify(result));
}
module.exports=analyze;
