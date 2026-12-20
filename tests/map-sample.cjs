// A synthetic approval and notification flow used by both UI and transport tests.
const {empty}=require('./advanced-fixtures.cjs');
const {email,guard}=require('./verification-fixtures.cjs');
module.exports=function sample(){
  const f=empty();
  f.add('lookup','action','',[],'lookup');
  f.add('ask','action','',[{name:'approval_conditions',singleApprover:true,
    refs:[{source:'trigger',output:'current.assignment_group.manager'}]}],'approval');
  f.add('accepted','if','',[{name:'condition',refs:[{source:'ask',output:'approval_state'}],
    tests:[{source:'ask',output:'approval_state',join:'^NQ',op:'=',type:'choice',
      labels:['approved','rejected'],choices:['@1','@2'],value:'@1'}]}]);
  const update=state=>[{name:'record',direct:true,refs:[{source:'trigger',output:'current'}]},
    {name:'values',state,refs:[]}];
  f.add('create','action','accepted',[],'create');
  f.add('other','else');
  f.add('reject','action','other',update('state=rejected'),'update');
  f.add('log','action','other',[],'log');
  f.add('finish','action','',update('state=closed'),'update');
  f.add('assigned','if','',guard('assigned_to',true));
  f.add('mail','action','assigned',email('assigned_to.email'),'mail');
  f.tree.forEach((s,i)=>s.name=['Incident','Look Up Record','Ask for Approval','If','Create Record','Else',
    'Update Record','Log','Update Record','If','Send Email'][i]);
  return f;
};

// Synthetic control structure from the 40-step playback regression. No PDI inputs.
module.exports.approvalLoop=function approvalLoop(){
  const f=empty();
  const add=(number,kind,parent=0,effect)=>{
    if(number!==f.steps.length+1)throw Error('Incorrect fixture order');
    f.add(String(number),kind,parent?String(parent):'',[],effect);
    if(kind==='logic')f.steps.at(-1).assignment=true;
    if(kind==='loop')f.tree.at(-1).studioType='DOUNTIL';
  };
  add(1,'logic');
  f.steps[0].inputs=[{name:'flag',type:'boolean',property:true,reason:'unavailable',refs:[]}];
  add(2,'action',0,'lookup');add(3,'if');add(4,'action',3,'log');add(5,'end',3);
  add(6,'action',0,'lookup');add(7,'if');add(8,'loop',7);
  add(9,'action',8,'lookup');add(10,'subflow',8);add(11,'action',8,'update');
  for(const i of [12,14,16,18]){
    add(i,i===12?'if':i===18?'else':'elseif',8);
    add(i+1,'action',i);
  }
  add(20,'action',8,'approval');add(21,'if',8);add(22,'subflow',21);
  add(23,'if',21);add(24,'logic',23);
  add(25,'elseif',21);add(26,'action',25);add(27,'end',25);
  add(28,'else',21);add(29,'logic',28);add(30,'action',28);
  add(31,'if',28);add(32,'action',31);add(33,'action',31);
  add(34,'action',31,'update');add(35,'end',31);
  add(36,'else',28);add(37,'action',36);add(38,'end',36);
  add(39,'elseif',8);add(40,'end',39);
  f.tree[3].name='If Support Group has no members';
  f.tree[13].name='Send Notification [private example]';
  f.tree[21].name='If approval task is Approved';
  f.tree[39].name='Else If approval task is Rejected';
  return f;
};
