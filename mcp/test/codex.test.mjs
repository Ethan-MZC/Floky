import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {EventEmitter,once} from 'node:events';
import {connectCodex,panelTools} from '../codex.mjs';

test('Sidebar MCP uses the same strict request and response contracts as stdio',async t=>{
  const frames=new EventEmitter();
  const tools=await panelTools(msg=>frames.emit('frame',msg));
  t.after(()=>tools.close());
  assert.deepEqual(tools.definitions.map(d=>d.name).sort(),
    ['floky_get_edit_result','floky_get_flow','floky_propose_edit','floky_propose_flow']);
  const first=once(frames,'frame');
  const result=tools.call('floky_get_flow',{});
  const [read]=await first;
  assert.equal(read.type,'read');assert.equal(read.scope,'selection');
  assert.throws(()=>tools.reply({request:'another'}));
  const flow={session:randomUUID(),name:'Demo',revision:1,ancestors:[],step:null};
  assert.throws(()=>tools.reply({request:read.request,flow:{...flow,secret:'hidden'}}));
  tools.reply({request:read.request,flow});
  assert.deepEqual((await result).structuredContent,flow);
  assert((await tools.call('run_command',{})).isError);
  assert((await tools.call('floky_propose_flow',{operation:'activate',approved:true})).isError);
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
test('Login never opens another origin',async()=>{
  const {app,replies}=fakeApp([],false),seen=[];
  replies['account/login/start'].authUrl='https://chatgpt.com.invalid/authorize';
  const client=await connectCodex({app,cwd:process.cwd(),post:f=>seen.push(f.type),fail:reason=>seen.push(reason)});
  await client.handle({type:'agentLogin'});
  assert.deepEqual(seen,['agentLoginRequired','agentLogin']);
  assert.equal(app.exitCode,0);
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
