import {randomInt,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createConnection} from 'node:net';
import {serveStdio} from '@modelcontextprotocol/server/stdio';
import {makeServer,toolReply,error} from './tools.mjs';

const offline=()=>error('Open Floky in Chrome, choose Connect MCP for this Flow and check the local native host installation.');
function openPipe() {
  const config=process.argv[2] || new URL('./build/bridge.txt',import.meta.url);
  const [id,suffix]=readFileSync(config,'utf8').trim().split(/\r?\n/);
  if(!/^[a-p]{32}$/.test(id) || !/^[a-f0-9]{32}$/.test(suffix)) throw Error();
  if(process.platform==='darwin') return createConnection('/tmp/floky-'+suffix+'/bridge.sock');
  if(process.platform!=='win32') throw Error();
  return createConnection('\\\\.\\pipe\\floky-'+suffix);
}

// One stdio client, one panel, at most one outstanding request. Each new
// connection needs a new code, even if the same Flow is opened again.
let active,pending;
function connect() {
  const socket=openPipe();
  const session={socket,code:String(randomInt(10000000,100000000))};
  active=session;
  function close() {
    socket.destroy();
    if(active!==session) return;
    active=null;
    pending?.finish(offline());
  }
  socket.on('close',close).on('error',close);
  socket.on('data',chunk=>{
    if(active!==session || !pending) return close();
    const {request,type,scope,finish}=pending;
    pending.data=Buffer.concat([pending.data,chunk]);
    if(pending.data.length>256*1024+1) return close();
    if(!pending.data.includes(10)) return;
    try {
      const reply=JSON.parse(pending.data.toString('utf8'));
      if(reply.request!==request) return close();
      if(reply.error==='pairing_required')
        return finish(error('Show the user this one-time code: '+session.code+'. Ask them to enter it in the Floky sidebar within 2 minutes, then retry get_flow. Do not enter the code for them.'));
      finish(toolReply(type,scope,reply));
    } catch {close();}
  });
  return session;
}
async function exchange(type,args) {
  if(pending) return error('A request is in progress. Wait until it completes.');
  if(type!=='read' && !active) return error('Pair and read the selected step with get_flow first.');
  if(Buffer.byteLength(JSON.stringify(args))>15*1024) return error('Request too large. Use a smaller plan.');
  let session;
  try {session=active || connect();} catch {return offline();}
  return new Promise(resolve=>{
    const request=randomUUID();
    const timer=setTimeout(()=>session.socket.destroy(),20000);
    pending={request,type,scope:args.scope,data:Buffer.alloc(0),finish(result) {
      clearTimeout(timer);pending=null;resolve(result);
    }};
    session.socket.write(JSON.stringify({type,request,...args,code:session.code})+'\n');
  });
}
process.stdin.once('end',()=>active?.socket.destroy());
await serveStdio(()=>makeServer(exchange));
