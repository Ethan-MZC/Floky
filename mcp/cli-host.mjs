import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {cliSession} from './cli.mjs';

const [id,node,script,version]=readFileSync('cli.txt','utf8').split(/\r?\n/);
if(!/^[a-p]{32}$/.test(id) || process.argv[2]!=='chrome-extension://'+id+'/' ||
   realpathSync(script)!==fileURLToPath(import.meta.url) || realpathSync(node)!==realpathSync(process.execPath) ||
   version!=='1') process.exit(1);
let buffer=Buffer.alloc(0),closed=false;
const session=cliSession(frame=>{
  const data=Buffer.from(JSON.stringify(frame));
  const header=Buffer.alloc(4);
  header.writeUInt32LE(data.length);
  process.stdout.write(Buffer.concat([header,data]));
});
function finish() {
  if(closed) return;
  closed=true;
  session.close();
  process.stdin.destroy();
  process.stdout.end();
}
process.stdout.on('error',finish);
process.stdin.on('end',finish).on('error',finish).on('data',chunk=>{
  try {
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=4) {
      const size=buffer.readUInt32LE();
      if(!size || size>256*1024) return finish();
      if(buffer.length<size+4) break;
      const frame=JSON.parse(buffer.subarray(4,4+size).toString());
      buffer=buffer.subarray(4+size);
      void session.handle(frame).catch(finish);
    }
  } catch {finish();}
});
