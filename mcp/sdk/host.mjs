// Dedicated Chrome port. This is never registered as an MCP tool.
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
const win=process.platform==='win32';
const [extension]=readFileSync('bridge.txt','utf8').split(/\r?\n/);
if(!/^[a-p]{32}$/.test(extension) || process.argv[2]!=='chrome-extension://'+extension+'/')process.exit(1);
process.umask(0o077);
for(const k of Object.keys(process.env))if(/^(?:SN_SDK_|SDK_OAUTH_|NODE_OPTIONS|NODE_PATH)/i.test(k))delete process.env[k];
const root=join(win?process.env.LOCALAPPDATA:join(homedir(),'Library','Application Support'),'Floky','admin-sdk');
const write=process.stdout.write.bind(process.stdout);
// SDK diagnostics may include instance details and must never join the protocol stream.
process.stdout.write=()=>true;
process.env.NO_TELEMETRY='1';
process.env.SN_SDK_CREDENTIALS_DIR=join(root,'auth');
const {session}=await import('./session.mjs');
const allowed=new Set(['closed','busy','expired','unsupported','identity','admin','login','set','incomplete',
  'invalidText','target','conflict','version','package','ineligible','noLog','notEmpty','invalidDraft']);
let buffer=Buffer.alloc(0),active=true;
const client=session(root);
async function stop(){
  if(!active)return;
  active=false;
  await client.close().catch(()=>{});
  process.stdin.pause();
}
function send(frame){
  if(!active)return;
  const data=Buffer.from(JSON.stringify(frame));
  if(data.length>512000)return send({state:'error',reason:'incomplete'});
  const header=Buffer.alloc(4);header.writeUInt32LE(data.length);
  write(Buffer.concat([header,data]));
}
async function receive(m){
  if(m?.op==='ready')return send({state:'ready',version:1});
  try {
    mkdirSync(root,{recursive:true,mode:0o700});
    send(await client.receive(m));
  } catch(e) {
    const reason=allowed.has(e.message)?e.message:/refresh.*token|401|unauthorized/i.test(e.message)?'login':'unavailable';
    send({state:'error',reason});
  }
}
process.stdout.on('error',stop);
process.stdin.on('end',stop).on('error',stop).on('data',chunk=>{
  try {
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=4){
      const size=buffer.readUInt32LE();
      if(!size || size>16384)return stop();
      if(buffer.length<size+4)return;
      const m=JSON.parse(buffer.subarray(4,4+size));
      buffer=buffer.subarray(4+size);
      void receive(m);
    }
  } catch {void stop();}
});
