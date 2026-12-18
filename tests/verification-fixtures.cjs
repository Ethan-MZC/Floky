// Synthetic saved inputs. Golden expectations are authored separately from the verifier.
const condition=(field,operator,value=null)=>({field,operator,value});
const rule=(n,all,action,recipient=null,occurrence='atLeastOnce')=>({
  id:'REQ-'+String(n).padStart(3,'0'),when:{all},expect:{type:'action',action,recipient,occurrence}
});
const document=requirements=>({schemaVersion:'1.0',context:{table:'incident'},status:'ready',
  requirements,clarifications:[],unsupported:[]});
const p1=condition('priority','eq','1');
const present=condition('assigned_to','isNotEmpty'),absent=condition('assigned_to','isEmpty');
function incident(guarded=true) {
  return document([
    rule(1,[p1,present],'send_email','assigned_to.email'),
    rule(2,[p1,absent,...guarded?[condition('assignment_group.manager','isNotEmpty')]:[]],
      'send_email','assignment_group.manager.email'),
    rule(3,[],'log'),
    rule(4,[condition('priority','neq','1')],'send_email',null,'mustNotExecute')
  ]);
}
const test=(field,value)=>({source:'trigger',field,op:'=',value});
const guard=(field,value)=>[{name:'condition',refs:[],clauses:[test(field,value)]}];
const email=path=>[{name:'ah_to',direct:true,refs:[{source:'trigger',output:'current.'+path}]}];
function fixture() {
  const tree=[{id:'trigger-card',kind:'trigger'}],steps=[];
  function add(id,kind,parent='',inputs=[],effect) {
    const number=steps.length+1,type=kind==='action'?'action':kind==='subflow'?'subflow':'logic';
    tree.push({id:'card-'+id,kind,number,parent:parent?'card-'+parent:null,instance:id,name:'Private'});
    steps.push({id,order:number,record:'row-'+id,updated:'2026-12-18 09:00:00',
      type,parent,inputs,effect,verifiedAction:!!effect});
  }
  add('p1','if','',guard('priority',1));
  add('assigned','if','p1',guard('assigned_to',true));
  add('mail1','action','assigned',email('assigned_to.email'),'mail');
  add('fallback','else','p1');
  add('mail2','action','fallback',email('assignment_group.manager.email'),'mail');
  add('log','action','',[],'log');
  return {tree,saved:{flow:'private-flow',account:'private-account',steps,trigger:{incident:true,created:true}},steps,add};
}
module.exports={fixture,incident,condition,rule,document,email,guard};
