import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {connectCodex,launch} from './codex.mjs';

const [id,node,script,codex]=readFileSync('agent.txt','utf8').split(/\r?\n/);
// Windows checks the origin in CodexHost.cs. The macOS launcher passes it here.
if(process.platform==='darwin' && (!/^[a-p]{32}$/.test(id) || process.argv[2]!=='chrome-extension://'+id+'/')) process.exit(1);
if(realpathSync(script)!==fileURLToPath(import.meta.url) || !node || !codex) process.exit(1);
let client,ending=false,buffer=Buffer.alloc(0);
const post=frame=>{
  if(ending) return;
  const data=Buffer.from(JSON.stringify(frame));
  if(data.length>512*1024) throw Error('Oversized frame');
  const header=Buffer.alloc(4);header.writeUInt32LE(data.length);
  process.stdout.write(Buffer.concat([header,data]));
};
const app=launch(codex,process.cwd());
function finish(reason) {
  if(ending) return;
  if(reason) post({type:'agentError',reason});
  ending=true;
  if(client) client.close();else app.kill();
  process.stdin.pause();
  process.stdout.end(()=>process.exit(0));
}
process.stdout.on('error',()=>finish());
process.stdin.on('end',()=>finish()).on('error',()=>finish());
process.stdin.on('data',chunk=>{
  try {
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=4) {
      const size=buffer.readUInt32LE();
      if(!size || size>256*1024 || !client) return finish('agentFailed');
      if(buffer.length<size+4) break;
      const msg=JSON.parse(buffer.subarray(4,4+size).toString('utf8'));
      buffer=buffer.subarray(4+size);
      void client.handle(msg).catch(()=>finish('agentFailed'));
    }
  } catch {finish('agentFailed');}
});
try {client=await connectCodex({app,post,fail:finish,cwd:process.cwd()});}
catch(e) {finish(['agentLogin','agentScope'].includes(e.message)?e.message:'agentFailed');}
