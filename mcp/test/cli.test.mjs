import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {cliSession,execute,findCli,loginEnv,runCli} from '../cli.mjs';

function temp(t) {
  const dir=mkdtempSync(join(tmpdir(),'floky-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const ok=value=>({code:0,stdout:JSON.stringify(value),stderr:''});
const signal=()=>new AbortController().signal;
const goal=()=>({type:'goal',request:randomUUID(),kind:'map',text:'{"blocks":[]}'});

test('login environment excludes API secrets and lookup never starts a shell',t=>{
  const home=temp(t);
  const env=loginEnv('gemini',{GEMINI_API_KEY:'secret',ANTHROPIC_API_KEY:'secret',GOOGLE_API_KEY:'secret',
    GOOGLE_APPLICATION_CREDENTIALS:'secret',NODE_OPTIONS:'secret',CLAUDE_CODE_OAUTH_TOKEN:'secret',
    PATH:home,GOOGLE_CLOUD_PROJECT:'project'});
  assert(!Object.values(env).includes('secret'));
  assert.equal(env.GEMINI_CLI_AUTH_OVERRIDE,'oauth-personal');
  assert.equal(env.GOOGLE_CLOUD_PROJECT,'project');
  assert.throws(()=>findCli('cmd',env,home));
  writeFileSync(join(home,'gemini.cmd'),'');
  assert.throws(()=>findCli('gemini',env,home),/cliGeminiMissing/);
  if(process.platform==='win32') {
    const pkg=join(home,'node_modules','@google','gemini-cli');
    mkdirSync(join(pkg,'bundle'),{recursive:true});
    const set=bin=>writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'@google/gemini-cli',bin:{gemini:bin}}));
    set('../../../gemini.cmd');
    assert.throws(()=>findCli('gemini',env,home));
    const file=join(pkg,'bundle','gemini.js');
    writeFileSync(file,'');set('bundle/gemini.js');
    assert.deepEqual(findCli('gemini',env,home),{file:process.execPath,args:[file]});
  }
  const cli=join(home,process.platform==='win32'?'claude.exe':'claude');
  writeFileSync(cli,'',{mode:0o700});
  assert.deepEqual(findCli('claude',env,home),{file:cli,args:[]});
});

test('Claude Code checks login for each turn, rejects API accounts and uses stdin only',async()=>{
  const raw='Private test value & calc | echo';
  let count=0,dir;
  const run=async(program,args,input,{cwd})=>{
    dir=cwd;count++;
    if(args.includes('auth')) return ok({loggedIn:true,authMethod:count===1?'claude.ai':'api_key'});
    assert.equal(args[args.indexOf('--tools')+1],'');
    assert(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'));
    assert(!args.join(' ').includes(raw));
    assert(input.includes(raw) && input.includes('distinguishingSteps'));
    return ok({result:'{"summary":"test"}'});
  };
  assert.equal(await runCli('claude',{},'map',raw,signal(),run),'{"summary":"test"}');
  assert(!existsSync(dir));
  await assert.rejects(runCli('claude',{},'map',raw,signal(),run),/cliClaudeLogin/);
  assert.equal(count,3);assert(!existsSync(dir));
});

test('Gemini CLI requires an existing Google login and denies tools without changing user settings',async t=>{
  const home=temp(t),env={GEMINI_CLI_HOME:home};
  mkdirSync(join(home,'.gemini'));
  const file=join(home,'.gemini','settings.json');
  const set=selectedType=>writeFileSync(file,JSON.stringify({security:{auth:{selectedType}}}));
  let calls=0,dir;
  const run=async(program,args,input,{cwd})=>{
    calls++;dir=cwd;
    assert.match(readFileSync(args[args.indexOf('--admin-policy')+1],'utf8'),/decision = "deny"/);
    assert.equal(args[args.indexOf('--extensions')+1],'none');
    assert(input.includes('distinguishingSteps'));
    return ok({response:'```json\n{}\n```'});
  };
  set('gemini-api-key');
  await assert.rejects(runCli('gemini',{},'map','{}',signal(),run,env),/cliGeminiLogin/);
  assert.equal(calls,0);
  set('oauth-personal');
  const before=readFileSync(file,'utf8');
  assert.equal(await runCli('gemini',{},'map','{}',signal(),run,env),'{}');
  assert(!existsSync(dir));assert.equal(readFileSync(file,'utf8'),before);
  for(const [stderr,reason] of [['Manual authorization is required',/cliGeminiLogin/],
    ['missing GOOGLE_CLOUD_PROJECT',/cliGeminiAccess/],['429',/aiQuota/],['credential sample',/cliFailed/]]) {
    await assert.rejects(runCli('gemini',{},'test','',signal(),async()=>({code:1,stderr,stdout:''}),env),reason);
  }
});

test('session requires a successful probe, pins provider, rejects invalid requests and discards canceled results',async()=>{
  const sent=[],calls=[];
  const client=cliSession(f=>sent.push(f),id=>id,async (id,program,kind,text,signal)=>{
    assert.equal(id,'claude');assert.equal(program,id);
    if(kind==='test') {assert.equal(text,'');return 'OK';}
    return new Promise(resolve=>calls.push({resolve,signal}));
  });
  await assert.rejects(client.handle(goal()));
  await assert.rejects(client.handle({type:'connect',provider:'cmd'}));
  await client.handle({type:'connect',provider:'claude',text:'never sent'});
  assert.deepEqual(sent.shift(),{type:'connected',provider:'claude'});
  await assert.rejects(client.handle({type:'connect',provider:'gemini'}));
  for(const field of [{text:'a'.repeat(32001)},{kind:'toString'},{request:'bad'},{type:'read'}])
    await assert.rejects(client.handle({...goal(),...field}));
  const first=goal(),second=goal();
  const one=client.handle(first);
  await assert.rejects(client.handle(second));
  await client.handle({type:'stop',request:second.request});assert(!calls[0].signal.aborted);
  await client.handle({type:'stop',request:first.request});assert(calls[0].signal.aborted);
  const two=client.handle(second);
  calls[0].resolve('stale');await one;assert.deepEqual(sent,[]);
  calls[1].resolve('fresh');await two;
  assert.deepEqual(sent.shift(),{type:'result',request:second.request,text:'fresh'});
  const three=client.handle(goal());
  client.close();assert(calls[2].signal.aborted);
  calls[2].resolve('late');await three;assert.deepEqual(sent,[]);
});

test('process errors are redacted and real subprocesses stop on timeout or disconnect',async()=>{
  const sent=[];
  const client=cliSession(f=>sent.push(f),()=>{throw Error('private path or token');});
  await client.handle({type:'connect',provider:'gemini'});
  assert.deepEqual(sent,[{type:'error',request:null,reason:'cliFailed'}]);
  const child={file:process.execPath,args:['-e']};
  const cmd=['setInterval(()=>{},1000)'];
  const controller=new AbortController();
  const options={env:loginEnv('claude'),signal:controller.signal};
  const response=await execute(child,['process.stdin.pipe(process.stdout)'],'한글 & |',options);
  assert.equal(response.stdout,'한글 & |');
  await assert.rejects(execute(child,cmd,'',{...options,timeout:80}),/aiTimeout/);
  const task=execute(child,cmd,'',options);
  controller.abort();
  await assert.rejects(task,/cliFailed/);
});
