// Opt-in live run. Only the synthetic text is passed to the Floky goal transport.
// Usage: node scripts/benchmark-codex.mjs --run ko|dvt|wording|workflow <codex executable> [1..4]
import {launch,connectCodex} from '../mcp/codex.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';

const [, ,flag,suite,program,n='3']=process.argv;
if(flag!=='--run' || !['ko','dvt','wording','workflow'].includes(suite) || !program || !/^[1-4]$/.test(n))
  throw Error('Usage: --run ko|dvt|wording|workflow <codex executable> [1..4]');
const C=globalThis.flokyContract;
const workflow=suite==='workflow';
const {default:source}=await import('../tests/requirements-'+(workflow?'dvt':suite)+'.cjs');
const rows=workflow?source.slice(0,16).map(({id,text,domain})=>({id,text,domain})):source;
const items=rows.map(({id,text})=>({id,text:C.prompt(text)}));
if(items.some(x=>!/^(KO|DVT)-\d{3}$/.test(x.id)) || new Set(items.map(x=>x.id)).size!==items.length)
  throw Error('Invalid suite');
const root=fileURLToPath(new URL('../dist/benchmark-'+(workflow?'workflow-v2':suite)+'/',import.meta.url));
const cwd=join(root,'empty'),file=name=>join(root,name);
mkdirSync(cwd,{recursive:true});
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const read=name=>JSON.parse(readFileSync(file(name),'utf8'));
const save=(name,data,flag='w')=>writeFileSync(file(name),JSON.stringify(data,null,2)+'\n',{flag});
const now=()=>new Date().toISOString();
const concurrency=Number(n);
const resultPath=id=>id+'.json';
let done=items.filter(x=>existsSync(file(resultPath(x.id)))).length;
const pending=items.filter(x=>!existsSync(file(resultPath(x.id))));
const base={suite,concurrency,count:items.length,inputs:sha(items),reference:sha(rows),
  contract:sha(workflow?[C.workflowInstructions,C.workflowSchema]:[C.instructions,C.schema]),transport:sha(readFileSync(new URL('../mcp/codex.mjs',import.meta.url),'utf8'))};
let run=existsSync(file('run.json'))?read('run.json'):null;
if((done && !run) || (run && Object.entries(base).some(([k,v])=>run[k]!==v))) throw Error('Run mismatch. Archive this suite output directory first.');
let stop=false;
async function open() {
  const app=launch(program,cwd);
  let active,ready,client,dead=false;
  const close=()=>{dead=true;client?.close();app.kill();};
  // Observe usage of this child only. Do not store thread IDs, account data or RPC traces.
  createInterface({input:app.stdout,crlfDelay:Infinity}).on('line',line=>{
    if(!active)return;
    let msg;
    try {msg=JSON.parse(line);} catch {return;}
    const p=msg.params;
    if(msg.method==='turn/started')active.thread=p.threadId;
    if(!active.thread || p?.threadId!==active.thread)return;
    if(msg.method==='thread/tokenUsage/updated'){
      const u=p.tokenUsage?.total;
      if(Number.isSafeInteger(u?.totalTokens) && u.totalTokens>0)active.usage=Object.fromEntries(
        ['totalTokens','inputTokens','cachedInputTokens','outputTokens','reasoningOutputTokens'].map(k=>[k,Number.isSafeInteger(u[k])?u[k]:null]));
    }
    if(msg.method==='turn/completed' && p.turn?.error){
      const info=p.turn.error.codexErrorInfo;
      active.limited=/usageLimit|rateLimit|quota|too many requests/i.test(JSON.stringify(info)+' '+p.turn.error.message);
    }
  });
  function post(e) {
    if(e.type==='agentReady')ready=e;
    if(!active || e.request!==active.request)return;
    if(e.type==='agentDelta')active.raw+=e.text;
    if(e.type==='agentEnd')active.end(e.state);
  }
  try {
    client=await connectCodex({app,cwd,post,fail:()=>{dead=true;active?.end('disconnected');}});
    if(!ready?.chatgpt || ready.requirementIR!=='1.0' || !ready.model || !ready.effort)throw Error('ChatGPT Codex with Requirement IR 1.0 required');
    if(workflow && ready.workflowIR!=='1.0')throw Error('Workflow compiler unavailable');
    const config={...base,model:ready.model,effort:ready.effort,ir:workflow?'workflow-1.0':ready.requirementIR,auth:'chatgpt'};
    if(!run){
      run={...config,started:now()};
      save('run.json',run,'wx');
      console.log(suite,run.model,run.effort,'ChatGPT',items.length);
    }
    if(Object.entries(config).some(([k,v])=>run[k]!==v))throw Error('Model or settings changed');
    return {close,async send({id,text}){
      if(dead)return {id,state:'disconnected'};
      const request=randomUUID(),started=now(),start=performance.now();
      const finished=new Promise(end=>{active={request,end,raw:'',usage:null};});
      client.handle({type:'agentGoal',request,text,workflow,model:ready.model,effort:ready.effort}).catch(()=>active?.end('rpcError'));
      const state=await finished;
      const ms=Math.round(performance.now()-start);
      const {usage,raw,limited}=active;
      active=null;
      return {id,started,ended:now(),state:limited?'limited':state,ms,usage,tokens:usage?.totalTokens??null,cost:null,raw};
    }};
  } catch(e) {close();throw e;}
}
async function worker() {
  let connection;
  try {
    while(!stop && pending.length){
      const row=pending.shift();
      for(let i=1;i<=2;i++){
        connection??=await open();
        if(stop)return;
        const answer=await connection.send(row);
        if(answer.state==='done'){
          save(resultPath(row.id),answer,'wx');
          console.log(++done+'/'+items.length,row.id,answer.ms+'ms',answer.tokens??'usage unavailable');
          break;
        }
        const {raw,...info}=answer;
        appendFileSync(file('failures.jsonl'),JSON.stringify(info)+'\n');
        connection.close();connection=null;
        if(answer.state==='limited' || answer.state==='invalidModel' || i===2)throw Error(row.id+' '+answer.state);
        await delay(3000);
      }
    }
  } catch(e){stop=true;throw e;}
  finally {connection?.close();}
}
const settled=await Promise.allSettled(Array.from({length:concurrency},worker));
const failure=settled.find(x=>x.status==='rejected');
if(failure)throw failure.reason;
const records=items.map(({id})=>read(resultPath(id)));
if(records.some((r,i)=>r.id!==items[i].id || r.state!=='done'))throw Error('Incomplete run');
save('responses.json',records);
if(!run.ended)save('run.json',{...run,ended:now()});
console.log('Complete',suite,records.length);
