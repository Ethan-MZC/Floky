import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import assert from 'node:assert/strict';

// Exercise the compiled native program without registering a Chrome host.
export function nativeCodex() {
  const exe=fileURLToPath(new URL('../build/qa/FlokyCodex.exe',import.meta.url));
  const host=spawn(exe,['chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/'],{windowsHide:true});
  const stream=host.stdout[Symbol.asyncIterator]();
  let buffer=Buffer.alloc(0);
  async function next() {
    const timeout=setTimeout(()=>host.stdin.end(),90000);
    try {
      while(buffer.length<4 || buffer.length<4+buffer.readUInt32LE()) {
        const {value,done}=await stream.next();
        assert(!done,'Codex native host closed');
        buffer=Buffer.concat([buffer,value]);
      }
      const size=buffer.readUInt32LE();
      const msg=JSON.parse(buffer.subarray(4,size+4).toString());
      buffer=buffer.subarray(size+4);
      return msg;
    } finally {clearTimeout(timeout);}
  }
  function send(msg) {
    const data=Buffer.from(JSON.stringify(msg)),header=Buffer.alloc(4);
    header.writeUInt32LE(data.length);
    host.stdin.write(Buffer.concat([header,data]));
  }
  async function close() {
    if(host.exitCode!==null) return;
    const exited=once(host,'exit');host.stdin.end();
    const timer=setTimeout(()=>host.kill(),5000);
    try {assert.equal((await exited)[0],0);} finally {clearTimeout(timer);}
  }
  return {next,send,close};
}
