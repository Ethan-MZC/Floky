import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {agent,bridge,exe} from './transport.mjs';

test('Only selection, reviewed edits, draft plans and status tools are available. Reject untrusted args',async t=>{
  const client=await agent('build/missing.txt');
  t.after(()=>client.close());
  const {tools}=await client.listTools();
  assert.deepEqual(tools.map(t=>t.name).sort(),['get_action_schema','get_capabilities','get_edit_result','get_flow','get_step','propose_changes','propose_edit','propose_flow','search_actions','search_data_pills','validate_plan']);
  assert.equal(tools.find(t=>t.name==='get_flow').annotations.readOnlyHint,true);
  assert.equal(tools.find(t=>t.name==='propose_edit').annotations.readOnlyHint,false);
  assert.equal(tools.find(t=>t.name==='propose_flow').annotations.readOnlyHint,false);
  const plan={session:randomUUID(),revision:1,request_id:'log',operation:'append_log',message:'안녕하세요'};
  for(const change of [{operation:'activate'},{priority:1},{operation:'build_incident'},{message:'<script>'},
      {operation:'append_if_log',priority:6},{operation:'create_incident',priority:1,flow_name:'Test'},
      {message:'{{trigger.number}}'},{message:'a'.repeat(501)},{flow_name:'test'},{selector:'body'},{approved:true}]) {
    const result=await client.callTool({name:'propose_flow',arguments:{...plan,...change}});
    assert(result.isError);assert.doesNotMatch(result.content[0].text,/Pair and read/);
  }
  const edit={session:randomUUID(),revision:1,step_ref:'fk-step-1',operation:'set_annotation',value:'메모',request_id:'first'};
  for(const change of [{approved:true},{value:'a\nb'},{operation:'activate'},{operation:'duplicate_action'},
      {value:undefined},{value:' '},{value:'a'.repeat(2001)}]) {
    const result=await client.callTool({name:'propose_edit',arguments:{...edit,...change}});
    assert(result.isError);assert.doesNotMatch(result.content[0].text,/Pair and read/);
  }
  for(const args of [{},{scope:'write'},{annotation:true}]) {
    const reply=await client.callTool({name:'get_flow',arguments:args});
    assert(reply.isError);assert.equal(reply.structuredContent,undefined);
    if(Object.keys(args).length) assert.doesNotMatch(reply.content[0].text,/Connect MCP/);
  }
});
const windows={skip:process.platform!=='win32',timeout:15000};
test('Native host refuses a different extension',windows,()=>{
  const reply=spawnSync(exe,['chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/'],{windowsHide:true});
  assert.equal(reply.status,1);
  assert.equal(reply.stdout.length,0);
});
test('Pairing, strict response fields, and shutdown across real Windows pipes',windows,async t=>{
  const host=await bridge();
  t.after(host.close);
  let token;
  const pending=await host.read({},({code,request,scope})=>{
    assert.equal(scope,'selection');token=code;
    return {request,error:'pairing_required'};
  });
  assert.match(token,/^\d{8}$/);
  assert(pending.isError && pending.content[0].text.includes(token));
  const flow={session:randomUUID(),revision:1,name:'야간 작업',ancestors:[],step:null};
  const response=await host.read({},({request,code})=>{
    assert.equal(code,token);return {request,flow};
  });
  assert.deepEqual(response.structuredContent,flow);
  const args={session:flow.session,revision:1,step_ref:'fk-step-5',operation:'set_annotation',
    value:'확인🟢'.repeat(400),request_id:'qa_01'};
  const edit={session:flow.session,proposal_id:randomUUID(),step_ref:args.step_ref,state:'pending_review',user_modified:false};
  const review=await host.read(args,frame=>{
    assert.equal(frame.type,'propose');assert.equal(frame.value,args.value);
    return {request:frame.request,edit};
  },'propose_edit');
  assert.deepEqual(review.structuredContent,edit);
  const checked=await host.read({session:flow.session,proposal_id:edit.proposal_id},frame=>{
    assert.equal(frame.type,'result');return {request:frame.request,edit:{...edit,state:'filled',user_modified:true}};
  },'get_edit_result');
  assert.equal(checked.structuredContent.state,'filled');
  assert(!JSON.stringify(checked).includes(args.value));
  const plan={session:flow.session,request_id:'new_draft',operation:'create_incident',
    revision:1,flow_name:'Incident log',application:'OVH HOODI',priority:1,message:'Incident created'};
  const draft=await host.read(plan,frame=>{
    assert.equal(frame.type,'plan');assert.equal(frame.application,plan.application);
    assert.equal(frame.priority,1);assert.equal(frame.message,plan.message);
    return {request:frame.request,edit:{...edit,step_ref:null,state:'partial'}};
  },'propose_flow');
  assert.equal(draft.structuredContent.state,'partial');
  assert.equal(draft.structuredContent.step_ref,null);
  const end=once(host.host,'exit');
  const leak=await host.read({},({request})=>({request,flow:{...flow,annotation:'private'}}));
  assert(leak.isError);assert.doesNotMatch(JSON.stringify(leak),/private/);
  assert.equal((await end)[0],0);
});
