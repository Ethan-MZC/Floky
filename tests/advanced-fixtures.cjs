const {fixture,condition,document,rule,guard,email}=require('./verification-fixtures.cjs');
function empty() {
  const f=fixture();
  f.tree.length=1;f.steps.length=0;
  f.saved.trigger.updated='2026-12-18 09:00:00';
  return f;
}
// A synthetic custom integer field with explicit units. A record update is
// the policy target, not a claim that any particular payment was made.
function approvals({op='>=',limit=1000000,to='assignment_group.manager',remove=false,early=false,reject=false}={}) {
  const f=empty();
  const minimum=condition('u_amount_krw','gte','1000000');
  const manager=condition('assignment_group.manager','isNotEmpty');
  const ir=document([
    rule(1,[minimum,manager],'ask_for_approval','assignment_group.manager'),
    rule(2,[minimum,condition('approval_state','eq','approved')],'update_record'),
    rule(3,[minimum,condition('approval_state','neq','approved')],'update_record',null,'mustNotExecute')
  ]);
  Object.assign(ir.requirements[1].expect,{type:'sequence',after:'ask_for_approval'});
  const threshold=guard('u_amount_krw',limit);
  threshold[0].clauses[0].op=op;
  f.add('amount','if','',threshold);
  if(early) f.add('premature','action','amount',[],'update');
  if(!remove) f.add('approval','action','amount',[{name:'approval_conditions',singleApprover:true,
    refs:[{source:'trigger',output:'current.'+to}]}],'approval');
  if(!remove) {
    const test={source:'approval',output:'approval_state',join:'^NQ',op:'=',type:'choice',
      labels:['approved','rejected'],choices:['@1','@2'],value:reject?'@2':'@1'};
    f.add('granted','if','amount',[{name:'condition',tests:[test],refs:[{source:test.source,output:test.output}]}]);
    f.add('write','action','granted',[],'update');
  }
  return {f,ir};
}
function mutations() {
  return [
    ['approval at threshold',{},0,'PASS'],['granted before update',{},1,'PASS'],
    ['nonapproval blocks update',{},2,'PASS'],['strict threshold',{op:'>'},0,'MISSING'],
    ['raised threshold',{limit:2000000},0,'MISSING'],['wrong approver',{to:'assigned_to'},0,'FAIL'],
    ['removed approval',{remove:true},0,'MISSING'],['early update',{early:true},1,'FAIL'],
    ['update after rejection',{reject:true},2,'FAIL']
  ].map(([label,options,index,expected])=>({label,index,expected,...approvals(options)}));
}
// Redacted transcription of the visible branch structure. No instance or
// account identifiers, message contents, or customer records.
function pdi(mail) {
  const f=empty();
  f.add('p1','if','',guard('priority',1));
  f.add('assigned','if','p1',guard('assigned_to',true));
  f.add('first','action','assigned',[],'log');
  if(mail) f.add('direct','action','assigned',email('assigned_to.email'),'mail');
  f.add('fallback','elseif','p1',guard('assignment_group.manager',true));
  f.add('second','action','fallback',[],'log');
  if(mail) f.add('manager','action','fallback',email('assignment_group.manager.email'),'mail');
  f.add('always','action','',[],'log');
  return f;
}
module.exports={empty,approvals,mutations,pdi};
