// Explicit, single live integration check. Only the synthetic map projection is sent.
import {launch,connectCodex} from '../mcp/codex.mjs';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sample from '../tests/map-sample.cjs';
for(const file of ['review-paths','review-evidence','flow-review','verification-engine','flow-map-paths','flow-map-patterns','flow-map-structure','flow-map'])
  await import('../extension/'+file+'.js');
const [, ,flag,program]=process.argv;
if(flag!=='--run'||!program)throw Error('Usage: node scripts/check-map-codex.mjs --run <codex path>');
const {tree,saved}=process.argv[4]==='--loop'?sample.approvalLoop():sample(),M=globalThis.flokyFlowMap;
const map=M.build(globalThis.flokyFlowReview.analyze(tree,saved));
const cwd=mkdtempSync(join(tmpdir(),'floky-map-')),app=launch(program,cwd);
let client,ready,raw='',item;
const request=randomUUID(),{promise,resolve}=Promise.withResolvers();
const post=e=>{
  if(e.type==='agentReady')ready=e;
  if(e.request!==request)return;
  if(e.type==='agentDelta'){if(item!==e.item){item=e.item;raw='';}raw+=e.text;}
  if(e.type==='agentEnd')resolve(e.state);
};
try{
  client=await connectCodex({app,cwd,post,fail:()=>resolve('disconnected')});
  if(ready?.mapIR!=='1.1')throw Error('Codex authentication or helper update required');
  await client.handle({type:'agentGoal',request,text:M.project(map,'ko'),map:true});
  const state=await promise;
  if(state!=='done')throw Error(state);
  globalThis.flokyContract.parseMap(raw,map);
  console.log(JSON.stringify(JSON.parse(raw)));
}finally{client?.close();app.kill();}
