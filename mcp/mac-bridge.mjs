// Chrome's binary Native Messaging frames ↔ one local MCP client's JSON lines.
import {lstatSync,mkdirSync,readFileSync,unlinkSync} from 'node:fs';
import {createServer} from 'node:net';

const [id,key]=readFileSync('bridge.txt','utf8').trim().split(/\r?\n/);
if(process.platform!=='darwin' || !/^[a-p]{32}$/.test(id) || !/^[a-f0-9]{32}$/.test(key) ||
    process.argv[2]!=='chrome-extension://'+id+'/') process.exit(1);
process.umask(0o077);
const dir='/tmp/floky-'+key;
try {mkdirSync(dir,{mode:0o700});} catch(e) {if(e.code!=='EEXIST') throw e;}
const st=lstatSync(dir);
if(!st.isDirectory() || st.uid!==process.getuid() || st.mode & 0o077) process.exit(1);
const path=dir+'/bridge.sock';
let peer,chromeBuffer=Buffer.alloc(0),line=Buffer.alloc(0);
function send(data) {
  const header=Buffer.alloc(4);header.writeUInt32LE(data.length);
  process.stdout.write(Buffer.concat([header,data]));
}
const end=()=>process.exit(0);
const server=createServer(socket=>{
  if(peer) {socket.destroy();return;}
  peer=socket;
  socket.on('error',end).on('close',end).on('data',chunk=>{
    line=Buffer.concat([line,chunk]);
    if(line.length>16385) return end();
    const newline=line.indexOf(10);
    if(newline===-1) return;
    if(!newline || newline!==line.length-1 || line.includes(13)) return end();
    send(line.subarray(0,newline));line=Buffer.alloc(0);
  });
});
process.stdin.on('end',end).on('error',end).on('data',chunk=>{
  chromeBuffer=Buffer.concat([chromeBuffer,chunk]);
  while(chromeBuffer.length>=4) {
    const size=chromeBuffer.readUInt32LE();
    if(!peer || !size || size>256*1024) return end();
    if(chromeBuffer.length<size+4) break;
    const frame=chromeBuffer.subarray(4,4+size);
    if(frame.includes(10) || frame.includes(13)) return end();
    peer.write(frame);peer.write('\n');
    chromeBuffer=chromeBuffer.subarray(4+size);
  }
});
process.stdout.on('error',end);
server.on('error',()=>process.exit(1));
server.listen(path,()=>{
  process.on('exit',()=>{try {unlinkSync(path);} catch {}});
  process.on('SIGTERM',end);
  send(Buffer.from('{"type":"ready"}'));
});
