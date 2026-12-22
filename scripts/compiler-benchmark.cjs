// Offline scoring only. No SDK, model or credentials required.
require('../extension/verification-contract.js');
const C=globalThis.flokyContract;
const rows=require('../tests/requirements-ko.cjs');
const ratio=(n,total)=>total?Number((n/total).toFixed(4)):null;
const sorted=items=>JSON.stringify(items.map(x=>JSON.stringify(x)).sort());
function keys(ir,mode) {
  if(ir.status!=='ready') return ir.status;
  return sorted(ir.requirements.map(({when,expect:e})=>[
    ir.context.table,e.type,e.action,e.after,mode?null:e.minutes,mode==='fields'?null:e.occurrence,mode==='operators'?null:e.recipient,
    sorted(when.all.map(t=>mode==='fields'?t.field:mode==='operators'?t.operator:[t.field,t.operator,t.value]))
  ]));
}
function score(records,reference=rows) {
  const byId=new Map(records.map(r=>[r.id,r]));
  if(!records.length || byId.size!==records.length || records.some(r=>!reference.some(row=>row.id===r.id)))
    throw Error('Expected unique known identifiers for this suite');
  const groups=new Map();
  let valid=0,semantic=0,status=0,operators=0,fields=0,ready=0,clarify=0,questions=0,unsafe=0;
  let expected=0,extracted=0,extra=0,returned=0;
  const units=ir=>ir?.requirements.map(r=>keys({...ir,requirements:[r]})) || [];
  for(const row of reference) {
    if(!byId.has(row.id)) continue;
    const remaining=units(row.gold);
    expected+=remaining.length;
    if(row.status==='ready') ready++;
    if(row.status==='needs_clarification') questions++;
    let actual;
    try {actual=C.parse(byId.get(row.id).raw);}
    catch {continue;}
    valid++;
    for(const unit of units(actual)) {
      returned++;
      const index=remaining.indexOf(unit);
      if(index<0) extra++;
      else {extracted++;remaining.splice(index,1);}
    }
    if(row.group) {
      if(!groups.has(row.group)) groups.set(row.group,[]);
      groups.get(row.group).push(keys(actual));
    }
    if(row.status!=='ready' && actual.status==='ready') unsafe++;
    if(actual.status!==row.status) continue;
    status++;
    if(row.status==='needs_clarification') clarify++;
    if(row.status!=='ready') continue;
    if(keys(row.gold)===keys(actual)) semantic++;
    if(keys(row.gold,'operators')===keys(actual,'operators')) operators++;
    if(keys(row.gold,'fields')===keys(actual,'fields')) fields++;
  }
  const pairs=[...groups.values()].filter(g=>g.length===2);
  const n=records.length;
  const metric=field=>records.every(r=>Number.isFinite(r[field]) && r[field]>=0)?
    records.reduce((sum,r)=>sum+r[field],0)/n:null;
  return {n,contract:ratio(valid,n),status:ratio(status,n),exactRuleSet:ratio(semantic,ready),
    ruleRecall:ratio(extracted,expected),unmatchedRuleRate:ratio(extra,returned),
    operators:ratio(operators,ready),fieldMapping:ratio(fields,ready),clarification:ratio(clarify,questions),
    falseReady:ratio(unsafe,n-ready),consistentPairs:ratio(pairs.filter(([a,b])=>a===b).length,pairs.length),
    averageMs:metric('ms'),averageTokens:metric('tokens'),averageCost:metric('cost')};
}
if(require.main===module) {
  const file=process.argv[2];
  console.log(JSON.stringify(file?score(JSON.parse(require('node:fs').readFileSync(file,'utf8'))):
    rows.map(({id,text})=>({id,text})),null,2));
}
module.exports=score;
