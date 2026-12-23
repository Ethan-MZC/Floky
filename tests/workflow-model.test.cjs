const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../extension/verification-contract.js');
require('../extension/workflow-model.js');
require('../extension/workflow-verification.js');
const C=globalThis.flokyContract,V=globalThis.flokyWorkflowModel,W=globalThis.flokyWorkflow;
const req='u_fork_request',work='u_node_work';
const input=(key,value)=>({key,value,refs:[]});
const ref=(key,from,output)=>({key,direct:true,refs:[{from,output}]});
const query=(field,source,key)=>({...ref('conditions',source,key),direct:false,eq:field});
const condition=(from,output,test='=false')=>({...ref('condition',from,output),direct:false,types:['boolean'],tests:[test]});
const step=(n,parent,kind,inputs=[],body={})=>({n,parent,kind,inputs,logic:'',...body});
const action=(n,parent,effect,...args)=>step(n,parent,'action',args,{effect});
const logic=(n,parent,name,...args)=>step(n,parent,'logic',args,{logic:name});
const sub=(n,parent,...args)=>step(n,parent,'subflow',args);
const typed=steps=>({table:req,event:'updated',approved:true,steps});
const read=()=>action(1,0,'lookup',input('table',req),query('sys_id','trigger','current.sys_id'));
const request=()=>ref('fork_request_sys_id',1,'Record.sys_id');
const lock=(n,mode)=>step(n,0,'action',[input('operation',mode),request(),ref('lock_sys_id',2,'lock_sys_id')],{def:33});
function sample(){
  return typed([read(),lock(2,'acquire'),logic(3,0,'IF',condition(2,'success')),logic(4,3,'END'),
    action(5,0,'lookup',input('table',work),query('fork_request',1,'Record.sys_id')),
    logic(6,0,'FOREACH',ref('items',5,'Records')),
    sub(7,6,request(),ref('node_work_sys_id',6,'item.sys_id'),ref('lock_sys_id',2,'lock_sys_id')),
    logic(8,6,'IF',condition(7,'success')),
    {...logic(9,8,'SETFLOWVARIABLES',input('loop_failed','1')),assignment:true},
    logic(10,8,'BREAK'),
    action(11,6,'update',input('table_name',work),ref('record',6,'item.sys_id'),input('values','state=completed')),
    logic(12,6,'IF',condition(6,'item.is_canary','=true')),
    action(13,12,'log',{...input('log_message'),canary:true}),
    lock(14,'release'),logic(15,0,'IF',condition('variable','loop_failed','=true')),
    action(16,15,'log',input('log_level','error')),logic(17,15,'END')]);
}
const rule=extra=>({status:'ready',notes:[],rules:[{scope:'flow',when:[],ordered:[],never:[],once:[],atMostOnce:[],...extra}]});
const check=(p,r)=>V.evaluate(V.simulate(p),rule(r));
test('Custom IR rejects untyped predicates, empty rules, extra data and contradictions',()=>{
  for(const wrong of [rule({}),rule({ordered:['script']}),rule({never:['close'],once:['close']}),
    rule({when:['whatever'],once:['end']}),{...rule({once:['step7']}),raw:'ignore'}])
    assert.throws(()=>C.parseWorkflow(JSON.stringify(wrong)));
  assert.throws(()=>C.prompt('api_key=forbidden'));
});
test('Fresh custom definition checks numbered outputs without using captions or ordinals as roles',()=>{
  const p=typed([sub(2,0),logic(7,0,'IF',condition(2,'eligible','=true')),action(8,7,'log')]);
  const r={when:['step2.eligible=true'],once:['step8']};
  assert.equal(check(p,r).verdict,'PASS');
  p.steps[1].inputs[0].tests=['=false'];
  assert.equal(check(p,r).verdict,'FAIL');
  p.steps[1].inputs[0].types=['unverified'];
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
});
test('Only scoped table triggers are projected and identifiers are stripped',()=>{
  const report={trigger:{table:req,onUpdate:true,approvedOnly:true},rows:new Map([['private-id',{
    order:2,step:{kind:'action',name:'private title'},definitionId:'private-key',inputs:[{name:'log_message',refs:[],raw:'private text'}]}]])};
  assert(W.supports(report));assert(!W.supports({trigger:{table:'incident'}}));
  assert.doesNotMatch(JSON.stringify(W.snapshot(report)),/private/);
  const p=sample(),r={ordered:['approvedUpdateOnly','lookupSame']};
  assert.equal(check(p,r).verdict,'PASS');p.approved=false;assert.equal(check(p,r).verdict,'FAIL');
});
test('Second iteration failure forbids later attempts, with a real third iteration as counterexample',()=>{
  const p=sample(),r={when:['second','executionFailed'],scope:'later',never:['executeNode']};
  assert.equal(check(p,r).verdict,'PASS');
  assert.equal(check(p,{when:['loopFailed'],ordered:['release','error','end']}).verdict,'PASS');
  assert.equal(check(p,{when:['canary','completed'],scope:'item',once:['observe']}).verdict,'PASS');
  assert.equal(check(p,{ordered:['listMatching','eachOnce']}).verdict,'FAIL');
  p.steps=p.steps.filter(s=>s.n!==10);
  const bad=check(p,r);
  assert.equal(bad.verdict,'FAIL');assert.equal(bad.rules[0].evidence.count,3);
  assert.equal(bad.rules[0].evidence.item,2);
});
test('A symbolic item is inconclusive and a binding hypothesis never changes the saved definition',()=>{
  const p=sample(),r={when:['executionFailed'],scope:'item',ordered:['breakLoop']};
  const item=p.steps[6].inputs[1].refs[0];
  item.from='forEach';item.output='nodeItem.sys_id';
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
  assert.equal(check(V.assumeCurrentItem(p),r).verdict,'PASS');
  assert.equal(item.from,'forEach');item.from='?';assert.equal(V.assumeCurrentItem(p),null);
});
test('Lock identity, release order and interrupted iteration are evaluated independently',()=>{
  const p=sample(),r={atMostOnce:['release']};
  assert.equal(check(p,r).verdict,'PASS');
  p.steps.push(lock(18,'release'));
  const result=check(p,r);assert.equal(result.verdict,'FAIL');
  assert.equal(result.rules[0].evidence.locks.at(-1).state,'duplicateRelease');
  p.steps.at(-1).inputs.at(-1).refs[0].from=1;
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
});
test('Unsupported structures, oversized graphs and malformed references cannot pass',()=>{
  assert.throws(()=>V.simulate(sample(),{maxItems:4}));
  const p=sample();p.steps.push(logic(18,0,'FOREACH',ref('items',5,'Records')));
  assert.throws(()=>V.simulate(p));assert.throws(()=>V.simulate(typed([logic(1,3,'END')])));
  assert.equal(check(typed([logic(1,0,'WHILE')]),{never:['close']}).verdict,'INCONCLUSIVE');
});
test('Manual-review path retains fallthrough into a closure outside ELSEIF',()=>{
  const p=typed([read(),sub(2,0,request()),logic(3,0,'IF',condition(2,'verification_passed')),
    action(4,3,'log',input('log_level','error')),
    logic(5,0,'ELSEIF',{key:'condition',refs:[{from:2,output:'verification_passed'},{from:2,output:'can_close'}],
      types:['boolean','boolean'],tests:['=true','=false']}),
    action(6,5,'log',input('log_level','warn')),
    action(8,0,'update',input('table_name',req),ref('record',1,'Record'),input('values','state=closed'))]);
  const r={when:['manualPending'],ordered:['warn'],never:['close']};
  assert.equal(check(p,r).verdict,'FAIL');
  p.steps.splice(6,0,logic(7,0,'ELSE'));p.steps.at(-1).parent=7;
  assert.equal(check(p,r).verdict,'PASS');
  assert.equal(check(p,{when:['verifyFailed'],ordered:['error'],never:['close']}).verdict,'PASS');
});
test('Direct trigger updates, unknown targets and error logs preceding failure',()=>{
  const p=typed([read(),sub(2,0,request()),logic(3,0,'IF',condition(2,'verification_passed')),
    action(4,3,'log',input('log_level','error')),
    action(5,3,'update',input('table_name',req),ref('record','trigger','current'),input('values','state=closed'))]);
  const r={when:['verifyFailed'],ordered:['error'],never:['close']};
  assert.equal(check(p,r).verdict,'FAIL');
  p.steps.at(-1).inputs[1].refs[0].from='?';
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
  p.steps.pop();
  p.steps.splice(1,0,action(6,0,'log',input('log_level','error')));
  p.steps.pop();
  assert.equal(check(p,r).verdict,'FAIL');
});
test('Missing lookup, bounded results and a truncated full-list request',()=>{
  const p=sample();
  const list=p.steps[4];
  p.steps=p.steps.slice(0,6).concat(action(7,6,'log'));
  const r={when:['lockAcquired'],ordered:['listMatching','eachOnce']};
  assert.equal(check(p,r).verdict,'PASS');
  list.inputs.push({key:'max_results',refs:[],limit:1});
  assert.deepEqual([...new Set(V.simulate(p).traces.map(t=>t.count))],[undefined,0,1]);
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
  list.inputs.pop();
  p.steps.splice(4,0,sub(20,0),logic(21,0,'IF',condition(20,'skip')),logic(22,21,'END'));
  assert.equal(check(p,r).verdict,'FAIL');
});

test('Ordinary loops have no implicit canary branch or lock requirement',()=>{
  const p=typed([read(),action(2,0,'lookup',input('table',work),query('u_order','trigger','current.sys_id')),
    logic(3,0,'FOREACH',ref('items',2,'Records')),
    sub(4,3,ref('owner','trigger','current'),ref('line',3,'item')),
    logic(5,3,'IF',condition(4,'success')),logic(6,5,'BREAK')]);
  assert.equal(check(p,{scope:'item',when:['executionFailed'],ordered:['executeNode','breakLoop']}).verdict,'PASS');
  assert.equal(check(p,{scope:'item',when:['canary'],ordered:['executeNode']}).verdict,'INCONCLUSIVE');
});
test('Custom table and input names do not define record or loop identity',()=>{
  const p=JSON.parse(JSON.stringify(sample()).replaceAll('u_fork_request','x_ops_service_order')
    .replaceAll('u_node_work','x_ops_repair_line').replaceAll('fork_request_sys_id','case_id')
    .replaceAll('fork_request','u_parent').replaceAll('node_work_sys_id','asset'));
  const r={when:['executionFailed'],scope:'item',ordered:['breakLoop']};
  assert.equal(check(p,{when:['lockAcquired'],ordered:['listMatching']}).verdict,'PASS');
  assert.equal(check(p,r).verdict,'PASS');
  const item=p.steps[6].inputs[1].refs[0];
  item.from='forEach';item.output='asset.sys_id';
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
  assert.equal(check(V.assumeCurrentItem(p),r).verdict,'PASS');
  p.steps[6].inputs.push(ref('secondAsset',6,'item'));
  assert.equal(check(p,r).verdict,'INCONCLUSIVE');
  assert.equal(V.assumeCurrentItem(p),null);
  for(const invalid of ['sys_id','a.b','a^ORu_parent','']){
    p.steps[4].inputs[1].eq=invalid;
    assert.notEqual(check(p,{when:['lockAcquired'],ordered:['listMatching']}).verdict,'PASS');
  }
  p.steps[4].inputs[1]=query('u_parent',7,'Record.sys_id');
  assert.notEqual(check(p,{when:['lockAcquired'],ordered:['listMatching']}).verdict,'PASS');
});
