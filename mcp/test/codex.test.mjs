import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {EventEmitter,once} from 'node:events';
import {connectCodex,panelTools,storeCodex} from '../codex.mjs';

test('A stale Store path follows only the registered Codex package and architecture',()=>{
  const root='C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1209.2770.0_x64__2p2nqsd0c76g0';
  const updated=root.replace('1209','1212'),tail='\\app\\resources\\codex.exe';
  const query=stdout=>()=>({status:0,stdout});
  assert.equal(storeCodex(root+tail,p=>p===updated+tail,query(updated+'\r\n')),updated+tail);
  assert.equal(storeCodex(root+tail,()=>true,()=>assert.fail()),root+tail);
  for(const other of ['C:\\Temp',updated.replace('x64','arm64'),updated+'\\..',updated.replace('2p2','abc')])
    assert.throws(()=>storeCodex(root+tail,p=>p!==root+tail,query(other)),/unavailable/);
  assert.throws(()=>storeCodex('C:\\Temp\\codex.exe',()=>false,()=>assert.fail()),/unavailable/);
});

test('Sidebar MCP uses the same strict request and response contracts as stdio',async t=>{
  const frames=new EventEmitter();
  const tools=await panelTools(msg=>frames.emit('frame',msg));
  t.after(()=>tools.close());
  assert.deepEqual(tools.definitions.map(d=>d.name).sort(),
    ['floky_get_action_schema','floky_get_capabilities','floky_get_edit_result','floky_get_flow','floky_get_step','floky_propose_changes','floky_propose_edit','floky_propose_flow','floky_search_actions','floky_search_data_pills','floky_validate_plan']);
  const capabilities=tools.definitions.find(t=>t.name==='floky_get_capabilities');
  assert.match(capabilities.description,/await get_flow.*session and revision/);
  assert.deepEqual(capabilities.inputSchema.required,['session','revision']);
  assert((await tools.call(capabilities.name,{})).isError);
  const first=once(frames,'frame');
  const result=tools.call('floky_get_flow',{});
  const [read]=await first;
  assert.equal(read.type,'read');assert.equal(read.scope,'selection');
  assert.throws(()=>tools.reply({request:'another'}));
  const flow={session:randomUUID(),name:'Demo',revision:1,ancestors:[],step:null};
  assert.throws(()=>tools.reply({request:read.request,flow:{...flow,secret:'hidden'}}));
  tools.reply({request:read.request,flow});
  assert.deepEqual((await result).structuredContent,flow);
  const next=once(frames,'frame');
  const capabilitiesResult=tools.call(capabilities.name,{session:flow.session,revision:flow.revision});
  const [check]=await next;
  assert.equal(check.type,'capabilities');
  assert.equal(check.session,flow.session);
  assert.equal(check.revision,flow.revision);
  tools.reply({request:check.request,data:{version:1,simulate:['move'],execute:['move'],limits:[]}});
  assert.deepEqual((await capabilitiesResult).structuredContent.execute,['move']);
  const batch={session:flow.session,revision:1,request_id:'q',operations:[
    {type:'insert_branch',ref:'b',after:'fk-step-1',logic:'else_if',condition:{field:'priority',operator:'equals',value:'2'}},
    {type:'move',target:'fk-step-2',parent:'b'},{type:'insert',kind:'end_flow',parent:'b',ref:'end'}]};
  for(const patch of [{approved:true},{operations:[{type:'execute'}]},
    {operations:[{...batch.operations[1],selector:'body'}]},{operations:[{...batch.operations[2],url:'https://invalid'}]}])
    assert((await tools.call('floky_propose_changes',{...batch,...patch})).isError);
  const pending=once(frames,'frame');
  const change=tools.call('floky_propose_changes',batch);
  const [frame]=await pending;
  assert.equal(frame.type,'changes');
  const edit={session:flow.session,proposal_id:randomUUID(),step_ref:null,state:'completed',user_modified:false,
    execution:{state:'COMPLETED',completed:3}};
  tools.reply({request:frame.request,edit});
  assert.deepEqual((await change).structuredContent,edit);
  assert((await tools.call('run_command',{})).isError);
  assert((await tools.call('floky_propose_flow',{operation:'activate',approved:true})).isError);
});

test('Compare structured routes, reject model selection and return the user choice only',async t=>{
  const bus=new EventEmitter(),tools=await panelTools(msg=>bus.emit('frame',msg));
  t.after(()=>tools.close());
  const session=randomUUID();
  const operations=[{type:'insert',kind:'action',name:'QA',ref:'qa',action_ref:'action-'+randomUUID()}];
  const batch={session,revision:3,operations,comparison:{mode:'priority',priority:1}};
  for(const patch of [{selected_option:1},{comparison:{...batch.comparison,approved:true}},
    {comparison:{mode:'priority',priority:7}},{comparison:{mode:'custom',title:'Any',impact:'All',
      alternatives:[{title:'Bad',impact:'Untrusted',operations:[{type:'execute'}]}]}}]) {
    assert((await tools.call('floky_validate_plan',{...batch,...patch})).isError);
  }
  const check=once(bus,'frame'),valid=tools.call('floky_validate_plan',batch);
  const [frame]=await check;
  assert.deepEqual(frame.comparison,batch.comparison);
  const data={valid:true,executable:true,steps:2,changed:['qa'],recommended:2,reason:'scope',
    routes:[{steps:2,writes:1,moves:0,ends:0},{steps:3,writes:2,moves:0,ends:0}]};
  tools.reply({request:frame.request,data});
  assert.deepEqual((await valid).structuredContent,data);
  const next=once(bus,'frame'),proposed=tools.call('floky_propose_changes',{...batch,request_id:'routes'});
  const [request]=await next;
  const edit={session,step_ref:null,proposal_id:randomUUID(),state:'completed',user_modified:false,selected_option:2};
  assert.throws(()=>tools.reply({request:request.request,edit:{...edit,selected_option:0}}));
  tools.reply({request:request.request,edit});
  assert.deepEqual((await proposed).structuredContent,edit);
});

test('new action pill discovery and insert accept structured links only',async t=>{
  const bus=new EventEmitter(),tools=await panelTools(msg=>bus.emit('frame',msg));
  t.after(()=>tools.close());
  const base={session:randomUUID(),revision:3},action_ref='action-'+randomUUID(),field='message';
  const source='fk-step-1',output='current.number';
  for(const args of [{action_ref},{field},{step_ref:source,action_ref,field},{step_ref:source,parent:source}])
    assert((await tools.call('floky_search_data_pills',{...base,...args})).isError);
  const waiting=once(bus,'frame');
  const list=tools.call('floky_search_data_pills',{...base,action_ref,field,query:'신고 번호'});
  const [req]=await waiting;
  assert.equal(req.type,'pills');
  assert.equal(req.action_ref,action_ref);
  tools.reply({request:req.request,data:{pills:[{source,output,type:'string'}]}});
  assert.equal((await list).structuredContent.pills[0].output,output);
  const validate=value=>tools.call('floky_validate_plan',{...base,operations:[
    {type:'insert',kind:'action',ref:'a',name:'Log',action_ref,inputs:[{field,value}]}]});
  for(const value of [{source,output:'{{trigger.current.number}}'},{source,output,selector:'x'},
    {auto:true,query:'javascript:x'},{auto:false},{auto:true,output},{field,operator:'equals',value:'script'}])
    assert((await validate(value)).isError);
  const exclude={field:'number',operator:'not_equals',value:{source,output}};
  for(const value of [{source,output},{auto:true,query:'번호'},exclude,
    {all:[exclude,{field:'active',operator:'equals',value:true}]}]) {
    const waiting=once(bus,'frame'),pending=validate(value);
    const [sent]=await waiting;
    assert.deepEqual(sent.operations[0].inputs[0].value,value);
    tools.reply({request:sent.request,error:'ambiguous_pill'});
    assert.match((await pending).content[0].text,/Several outputs/);
  }
});

test('engine 2 accepts a structured goal but never approval flags, literal scripts or mixed batches',async t=>{
  const bus=new EventEmitter(),tools=await panelTools(msg=>bus.emit('frame',msg));
  t.after(()=>tools.close());
  const base={session:randomUUID(),revision:3},goal={kind:'notification_subject',policy:'auto',fallback:'요약 없음'};
  for(const bad of [{goal:{...goal,code:'return 1'}},{goal,approved:true},{goal,operations:[{type:'move',target:'one'}]},
    {goal:{kind:'undo',target:'one'}},{goal:{...goal,policy:'force'}},{}])
    assert((await tools.call('floky_validate_plan',{...base,...bad})).isError);
  const req=once(bus,'frame'),pending=tools.call('floky_validate_plan',{...base,goal});
  const [sent]=await req;assert.deepEqual(sent.goal,goal);
  tools.reply({request:sent.request,error:'script_permission'});
  assert.match((await pending).content[0].text,/permission/);
});

function fakeApp(inventory=[],account=true) {
  const app=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,
    kill(){this.exitCode=0;this.stdout.end();}});
  const frames=[];
  const event=msg=>app.stdout.write(JSON.stringify(msg)+'\n');
  const replies={
    initialize:{},'account/read':{account:account?{}:null,requiresOpenaiAuth:true},
    'config/read':{config:{mcp_servers:{unrelated:{}}}},
    'thread/start':{thread:{id:'thread'},model:'one',reasoningEffort:'medium'},'mcpServerStatus/list':{data:inventory},
    'account/login/start':{type:'chatgpt',loginId:'id',authUrl:'https://auth.openai.com/authorize?state=test'},
    'model/list':{data:[{model:'one',displayName:'First',supportedReasoningEfforts:[{reasoningEffort:'medium'}]},
      {model:'hidden',hidden:true},{model:'two',displayName:'Second',defaultReasoningEffort:'high',
        supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}]},
    'turn/start':{turn:{id:'turn'}},'turn/interrupt':{}
  };
  app.stdin.on('data',data=>{
    const msg=JSON.parse(data);
    frames.push(msg);
    if(msg.method && msg.id) event({id:msg.id,result:replies[msg.method]});
    if(!msg.method) app.emit('reply',msg);
  });
  return {app,event,frames,replies};
}
test('Conversation fails closed with other MCP tools',async()=>{
  const {app}=fakeApp([{tools:{other:{}}}]);
  await assert.rejects(connectCodex({app,post:assert.fail,fail:assert.fail,cwd:process.cwd()}),/agentScope/);
  assert.equal(app.exitCode,0);
});
test('Explicit ChatGPT login precedes the thread, ignores unrelated completion, and filters model options',async t=>{
  const {app,event,frames,replies}=fakeApp([],false),seen=[],bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:msg=>{seen.push(msg);bus.emit(msg.type,msg);},fail:assert.fail});
  t.after(()=>client.close());
  assert.deepEqual(seen,[{type:'agentLoginRequired'}]);
  assert(!frames.some(f=>f.method==='account/login/start' || f.method==='thread/start'));
  await client.handle({type:'agentLogin'});
  assert.equal(seen.at(-1).type,'agentLoginUrl');
  event({method:'account/login/completed',params:{loginId:'other',success:true}});
  assert(!frames.some(f=>f.method==='thread/start'));
  replies['account/read'].account={type:'chatgpt',email:'private@example.invalid'};
  const ready=once(bus,'agentReady');
  event({method:'account/login/completed',params:{loginId:'id',success:true}});
  const [options]=await ready;
  assert.deepEqual(options.models.map(m=>m.model),['one','two']);
  assert.equal(options.effort,'medium');assert.equal(options.model,'one');
  assert.doesNotMatch(JSON.stringify(options),/private@example|authUrl|loginId/);
  const ask={type:'agentAsk',request:randomUUID(),text:'hello'};
  for(const bad of [{model:'two',effort:'medium'},{model:'hidden'},{model:'arbitrary'}]) {
    await client.handle({...ask,...bad});
    assert.equal(seen.at(-1).state,'invalidModel');
  }
  assert(!frames.some(f=>f.method==='turn/start'));
  await client.handle({...ask,model:'two',effort:'low'});
  assert.equal(frames.at(-1).params.model,'two');assert.equal(frames.at(-1).params.effort,'low');
});
test('Explicit sign-in from an existing session verifies ChatGPT and starts a fresh thread',async t=>{
  const {app,event,frames,replies}=fakeApp(),seen=[],bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>{seen.push(f);bus.emit(f.type,f);},fail:assert.fail});
  t.after(()=>client.close());
  assert.equal(seen[0].canSignIn,true);
  assert(!frames.some(f=>f.method==='account/login/start'));
  await client.handle({type:'agentLogin'});
  assert.equal(seen.at(-1).type,'agentLoginUrl');
  assert.deepEqual(frames.at(-1).params,{type:'chatgpt'});
  replies['account/read'].account={type:'chatgpt',email:'hidden@example.invalid'};
  replies['thread/start'].thread={id:'fresh'};
  const ready=once(bus,'agentReady');
  event({method:'account/login/completed',params:{loginId:'id',success:true}});
  const [result]=await ready;
  assert.equal(result.chatgpt,true);
  assert(!JSON.stringify(result).includes('hidden@example'));
  await client.handle({type:'agentAsk',request:randomUUID(),text:'hello'});
  assert.equal(frames.at(-1).params.threadId,'fresh');
});
test('A callback without a verified ChatGPT account cannot start a conversation',async()=>{
  const {app,event,replies}=fakeApp([],false),bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:()=>{},fail:reason=>bus.emit('failed',reason)});
  await client.handle({type:'agentLogin'});
  replies['account/read'].account={type:'apiKey'};
  const failed=once(bus,'failed');
  event({method:'account/login/completed',params:{loginId:'id',success:true}});
  assert.deepEqual(await failed,['agentLogin']);
  assert.equal(app.exitCode,0);
});
test('Login never opens another origin',async()=>{
  const {app,replies}=fakeApp([],false),seen=[];
  replies['account/login/start'].authUrl='https://chatgpt.com.invalid/authorize';
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>seen.push(f.type),fail:reason=>seen.push(reason)});
  await client.handle({type:'agentLogin'});
  assert.deepEqual(seen,['agentLoginRequired','agentLogin']);
  assert.equal(app.exitCode,0);
});
test('Batch tools use only the current turn read and reject context overrides',async t=>{
  const {app,event,frames}=fakeApp(),bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>bus.emit(f.type,f),fail:assert.fail});
  t.after(()=>client.close());
  const definitions=frames.find(f=>f.method==='thread/start').params.dynamicTools;
  const capabilities=definitions.find(d=>d.name==='floky_get_capabilities');
  assert.deepEqual(Object.keys(capabilities.inputSchema.properties).sort(),['action_ref','engine','field','placement','step_ref']);
  const ask=()=>client.handle({type:'agentAsk',request:randomUUID(),text:'Check capabilities'});
  let id=0;
  app.on('reply',msg=>bus.emit('reply-'+msg.id,msg));
  const call=(tool,args={})=>{
    const reply=once(bus,'reply-'+(++id));
    event({method:'item/tool/call',id,params:{threadId:'thread',turnId:'turn',tool,arguments:args}});
    return reply.then(([msg])=>msg.result.success);
  };
  await ask();
  assert.equal(await call(capabilities.name),false);
  const read=once(bus,'read');
  const reading=call('floky_get_flow',{scope:'outline'});
  const [request]=await read;
  assert.equal(await call(capabilities.name),false);
  const flow={session:randomUUID(),revision:8,name:'QA',step:null,steps:[],ancestors:[]};
  await client.handle({request:request.request,flow});
  assert.equal(await reading,true);
  assert.equal(await call(capabilities.name,{revision:1}),false);
  assert.equal(await call(capabilities.name,{session:randomUUID()}),false);
  const next=once(bus,'capabilities');
  const checking=call(capabilities.name);
  const [check]=await next;
  assert.equal(check.session,flow.session);
  assert.equal(check.revision,8);
  await client.handle({request:check.request,data:{version:1,simulate:[],execute:[],limits:[]}});
  assert.equal(await checking,true);
  event({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn',status:'completed'}}});
  await ask();
  assert.equal(await call(capabilities.name),false);
});

test('Two approved edits and a follow-up use one Codex thread and three fresh outlines',async t=>{
  const {app,event,frames,replies}=fakeApp(),bus=new EventEmitter(),seen=[];
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>{seen.push(f);bus.emit(f.type,f);},fail:assert.fail});
  t.after(()=>client.close());
  assert.equal(seen[0].discovery,true);
  const session=randomUUID();
  let id=100;
  for(const [i,text] of ['기록을 하나 남겨줘','그 뒤에 하나 더 추가해줘','지금 어떻게 돼 있어?'].entries()) {
    const turnId='turn-'+i,request=randomUUID();
    replies['turn/start'].turn.id=turnId;
    await client.handle({type:'agentAsk',request,text});
    const call=async(type,tool,args,reply)=>{
      const next=once(bus,type),rpc=++id;
      event({method:'item/tool/call',id:rpc,params:{threadId:'thread',turnId,tool:'floky_'+tool,arguments:args}});
      const [frame]=await next;
      const done=once(app,'reply');
      await client.handle({request:frame.request,...reply});
      const [response]=await done;
      assert.equal(response.id,rpc);assert(response.result.success);
      return frame;
    };
    const steps=Array.from({length:i},(_,n)=>({ref:'fk-step-'+(n+1),order:n+1,number:String(n+1),
      title:'Log',parent:null,branch:'',kind:'Action'}));
    const flow={session,revision:i+1,name:'QA',step:null,ancestors:[],steps};
    await call('read','get_flow',{scope:'outline'},{flow});
    if(i<2) {
      const proposal=await call('changes','propose_changes',{request_id:'edit'+i,operations:[
        {type:'insert',kind:'action',name:'Log',action_ref:'action-'+randomUUID(),ref:'new'+i}
      ]},{edit:{session,proposal_id:randomUUID(),step_ref:null,state:'completed',user_modified:false,
        execution:{state:'COMPLETED',completed:1,records:[{ref:'new'+i,state:'COMPLETED'}]}}});
      assert.equal(proposal.session,session);assert.equal(proposal.revision,i+1);
    }
    event({method:'turn/completed',params:{threadId:'thread',turn:{id:turnId,status:'completed'}}});
    assert.deepEqual(seen.at(-1),{type:'agentEnd',request,state:'done'});
  }
  assert.equal(frames.filter(f=>f.method==='thread/start').length,1);
  assert.equal(seen.filter(f=>f.type==='agentReady').length,1);
  assert.equal(seen.filter(f=>f.type==='changes').length,2);
});
test('A delayed tool reply after interrupt and a malformed result cannot end the next turn',async t=>{
  const {app,event,frames,replies}=fakeApp(),bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>bus.emit(f.type,f),fail:assert.fail});
  t.after(()=>client.close());
  const session=randomUUID();
  const read=async n=>{
    const turnId='turn'+n;
    replies['turn/start'].turn.id=turnId;
    await client.handle({type:'agentAsk',request:randomUUID(),text:'read'});
    const posted=once(bus,'read');
    event({method:'item/tool/call',id:100+n,params:{threadId:'thread',turnId,tool:'floky_get_flow',arguments:{scope:'outline'}}});
    return (await posted)[0].request;
  };
  const end=(n,status)=>event({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn'+n,status}}});
  const delayed=await read(1);end(1,'interrupted');
  const current=await read(2);
  await client.handle({request:delayed,flow:{}});
  const errorReply=once(app,'reply');
  await client.handle({request:current,flow:{unknown:'private'}});
  const [failed]=await errorReply;
  assert.equal(failed.id,102);assert(!failed.result.success);
  assert(!JSON.stringify(failed).includes('private'));
  end(2,'failed');
  const request=await read(3),ok=once(app,'reply');
  const flow={session,revision:3,name:'QA',step:null,ancestors:[],steps:[],
    discovery:{decision:'record_count',ambiguous:true,truncated:false,candidates:[]}};
  await client.handle({request,flow});
  assert.equal((await ok)[0].result.success,true);
  end(3,'completed');
  assert.equal(frames.filter(f=>f.method==='thread/start').length,1);
  assert.deepEqual(frames.filter(f=>f.method==='turn/start').map(x=>x.params.threadId),['thread','thread','thread']);
});
test('One turn receives the review decision and only its own streamed answer',async t=>{
  const {app,event,frames}=fakeApp(),seen=[],bus=new EventEmitter();
  const client=await connectCodex({app,cwd:process.cwd(),post:msg=>{seen.push(msg);bus.emit(msg.type,msg);},fail:assert.fail});
  t.after(()=>client.close());
  const config=frames.find(f=>f.method==='thread/start').params;
  assert.deepEqual(config.environments,[]);assert(config.ephemeral);
  assert.equal(config.sandbox,'read-only');assert.equal(config.config.mcp_servers.unrelated.enabled,false);
  const request=randomUUID();
  await client.handle({type:'agentAsk',request,text:'Add Log'});
  const scope={threadId:'thread',turnId:'turn'};
  const invoke=(id,tool,args,overrides={})=>event({method:'item/tool/call',id,
    params:{...scope,tool,arguments:args,...overrides}});
  invoke(90,'floky_get_flow',{},{threadId:'wrong'});
  assert(frames.at(-1).error);
  const session=randomUUID(),ready=once(bus,'plan');
  const args={session,request_id:'one',revision:1,operation:'append_log',message:'Test'};
  invoke(91,'floky_propose_flow',args);
  const [plan]=await ready;
  assert(!frames.some(f=>f.id===91));
  const result=once(app,'reply');
  await client.handle({request:plan.request,edit:{session,proposal_id:randomUUID(),step_ref:null,state:'canceled',user_modified:false}});
  const [answer]=await result;
  assert.equal(answer.id,91);assert.equal(JSON.parse(answer.result.contentItems[0].text).state,'canceled');
  invoke(92,'floky_propose_flow',{...args,request_id:'retry'});
  assert.equal(frames.at(-1).result.success,false);
  const delta=(turnId,text)=>event({method:'item/agentMessage/delta',params:{...scope,turnId,itemId:'a',delta:text}});
  delta('other','private');delta('turn','취소');
  event({method:'item/completed',params:{...scope,item:{type:'agentMessage',id:'a',text:'취소'}}});
  event({method:'item/reasoning/textDelta',params:{...scope,delta:'hidden'}});
  await client.handle({type:'agentStop',request});
  assert.equal(frames.at(-1).method,'turn/interrupt');
  delta('turn','late');
  event({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn',status:'interrupted'}}});
  assert.deepEqual(seen.map(f=>f.type),['agentReady','plan','agentDelta','agentEnd']);
  assert.equal(seen[2].text,'취소');assert.equal(seen[3].state,'stopped');
});

test('Review wording uses an isolated structured turn and cannot read or change Studio',async t=>{
  const {app,event,frames,replies}=fakeApp(),seen=[];
  const client=await connectCodex({app,cwd:process.cwd(),post:m=>seen.push(m),fail:assert.fail});
  t.after(()=>client.close());
  assert.equal(seen[0].goalReview,true);
  assert.equal(seen[0].requirementIR,'1.0');
  assert.equal(seen[0].workflowIR,'1.0');
  replies['thread/start'].thread={id:'review'};
  const text='P1 장애만 담당자에게 메일을 보내고, 담당자가 없으면 그룹 관리자에게 보내줘. 로그는 항상 남겨줘.';
  const request=randomUUID();
  await client.handle({type:'agentGoal',request,text,model:'one',effort:'medium',data:{number:'INC0000001'}});
  const config=frames.filter(f=>f.method==='thread/start').at(-1).params;
  assert.deepEqual(config.dynamicTools,[]);assert.equal(config.sandbox,'read-only');assert(config.ephemeral);
  const start=frames.at(-1).params;
  assert.equal(start.threadId,'review');assert.deepEqual(start.input,[{type:'text',text}]);
  assert.equal(start.outputSchema.additionalProperties,false);
  assert.deepEqual(start.outputSchema,globalThis.flokyContract.schema);
  assert.doesNotMatch(JSON.stringify(frames),/INC0000001/);
  const scope={threadId:'review',turnId:'turn'};
  for(const tool of ['floky_get_flow','floky_propose_changes']) {
    event({id:71,method:'item/tool/call',params:{...scope,tool,arguments:{}}});
    assert.equal(frames.at(-1).error.code,-32601);
  }
  event({method:'item/agentMessage/delta',params:{...scope,threadId:'thread',delta:'unrelated'}});
  event({method:'item/completed',params:{...scope,item:{type:'agentMessage',id:'a',text:'{}'}}});
  event({method:'turn/completed',params:{threadId:'review',turn:{id:'turn',status:'completed'}}});
  assert.deepEqual(seen.map(s=>s.type),['agentReady','agentDelta','agentEnd']);
  assert.equal(seen[1].text,'{}');
  replies['thread/start'].thread={id:'explanation'};
  const explain=randomUUID();
  await client.handle({type:'agentGoal',request:explain,explain:true,text:'{"results":[]}'});
  assert.deepEqual(frames.at(-1).params.outputSchema,globalThis.flokyContract.explanation);
  assert.deepEqual(frames.filter(f=>f.method==='thread/start').at(-1).params.dynamicTools,[]);
  event({method:'turn/completed',params:{threadId:'explanation',turn:{id:'turn',status:'completed'}}});
  replies['thread/start'].thread={id:'custom'};
  await client.handle({type:'agentGoal',workflow:true,request:randomUUID(),text:'Check step 3',source:'never forward'});
  const custom=frames.filter(f=>f.method==='thread/start').at(-1).params;
  assert.deepEqual(custom.dynamicTools,[]);
  assert.equal(custom.developerInstructions,globalThis.flokyContract.workflowInstructions);
  assert.deepEqual(frames.at(-1).params.outputSchema,globalThis.flokyContract.workflowSchema);
  assert.deepEqual(frames.at(-1).params.input,[{type:'text',text:'Check step 3'}]);
  event({method:'turn/completed',params:{threadId:'custom',turn:{id:'turn',status:'completed'}}});
  assert.equal(seen[0].mapIR,'1.1');
  replies['thread/start'].thread={id:'map'};
  const outline=JSON.stringify({blocks:Array(32).fill([{kind:'action',step:2}])});
  await client.handle({type:'agentGoal',map:true,request:randomUUID(),text:outline});
  const mapConfig=frames.filter(f=>f.method==='thread/start').at(-1).params;
  assert.deepEqual(mapConfig.dynamicTools,[]);
  assert.equal(mapConfig.developerInstructions,globalThis.flokyContract.mapInstructions);
  assert.deepEqual(frames.at(-1).params.outputSchema,globalThis.flokyContract.mapSchema);
  assert.deepEqual(frames.at(-1).params.input,[{type:'text',text:outline}]);
  event({method:'turn/completed',params:{threadId:'map',turn:{id:'turn',status:'completed'}}});
  await client.handle({type:'agentAsk',request:randomUUID(),text:'continue'});
  assert.equal(frames.at(-1).params.threadId,'thread');
  assert.equal(frames.at(-1).params.outputSchema,undefined);
});
