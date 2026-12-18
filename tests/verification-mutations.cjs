const {fixture,incident,email,guard,rule}=require('./verification-fixtures.cjs');
// Each entry names one rule and its independently specified outcome.
const cases=[
  ['assigned',0,'PASS'],['fallback',1,'PASS'],['common',2,'PASS'],['other priority',3,'PASS'],
  ['P1 → P2',0,'MISSING',f=>{f.steps[0].inputs=guard('priority',2);}],
  ['unwanted P2 mail',3,'FAIL',f=>{f.steps[0].inputs=guard('priority',2);}],
  ['inverted check',0,'FAIL',f=>{f.steps[1].inputs=guard('assigned_to',false);}],
  ['caller instead of group manager',1,'FAIL',f=>{f.steps[4].inputs=email('caller_id.email');}],
  ['manager instead of assignee',0,'FAIL',f=>{f.steps[2].inputs=email('assignment_group.manager.email');}],
  ['fallback removed',1,'MISSING',f=>{f.steps.splice(4,1);f.tree.splice(5,1);}],
  ['log removed',2,'MISSING',f=>{f.steps.pop();f.tree.pop();}],
  ['log in one branch',2,'MISSING',f=>{f.steps[5].parent='fallback';f.tree[6].parent='card-fallback';}],
  ['early return',2,'MISSING',f=>{f.steps[4].type='logic';f.tree[5].kind='end';}],
  ['duplicate',2,'FAIL',(f,ir)=>{ir.requirements[2].expect.occurrence='exactlyOnce';f.add('more','action','',[],'log');}],
  ['duplicate allowed',2,'PASS',f=>f.add('more','action','',[],'log')],
  ['trigger filter',2,'MISSING',f=>{f.saved.trigger.filter=guard('priority',1)[0].clauses;}],
  ['unknown condition',2,'INCONCLUSIVE',f=>{f.steps[0].inputs=[];}],
  ['unreadable subflow',0,'INCONCLUSIVE',f=>f.add('hidden','subflow')],
  ['custom with same caption',0,'INCONCLUSIVE',f=>{f.steps[2].verifiedAction=false;}],
  ['unknown recipient',0,'INCONCLUSIVE',f=>{f.steps[2].inputs=[];}],
  ['empty fallback reference',1,'INCONCLUSIVE',(_,ir)=>{ir.requirements[1]=incident(false).requirements[1];}],
  ['at most one',2,'PASS',(_,ir)=>{ir.requirements[2]=rule(3,[],'log',null,'atMostOnce');}]
];
function examples() {
  return cases.map(([label,index,expected,change])=>{
    const f=fixture(),ir=structuredClone(incident());
    change?.(f,ir);
    return {label,index,expected,f,ir,mutated:!!change};
  });
}
module.exports=examples;
