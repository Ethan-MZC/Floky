import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';

const path=file=>fileURLToPath(new URL('../'+file,import.meta.url));
export const origin='chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/';
export const exe=path('build/qa/FlokyBridge.exe');
export async function agent(config='build/qa/bridge.txt') {
  const client=new Client({name:'qa',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path('server.mjs'),isAbsolute(config)?config:path(config)]}));
  return client;
}

// Use the isolated package self-check. This never registers a native host.
export function macLauncher(setup=process.env.FK_MAC_SETUP) {
  assert(setup,'Set FK_MAC_SETUP to extracted setup.mjs');
  const info=execFileSync(process.execPath,[setup,'--check'],{encoding:'utf8',timeout:180000});
  const dir=info.match(/without registration: (.+)/)[1];
  const {path}=JSON.parse(readFileSync(join(dir,'com.floky.bridge.json'),'utf8'));
  return [path,join(dir,'bridge.txt')];
}

// Replace only Chrome's native host launcher and its binary framing.
// The MCP client, server, packaged launcher and pipe or socket run as shipped.
export async function bridge(program=exe,config='build/qa/bridge.txt') {
  const host=spawn(program,[origin],{windowsHide:true});
  const stream=host.stdout[Symbol.asyncIterator]();
  let buffer=Buffer.alloc(0);
  async function next() {
    while(buffer.length<4 || buffer.length<4+buffer.readUInt32LE()) {
      const {value,done}=await stream.next();
      assert(!done,'Bridge closed before returning a frame');
      buffer=Buffer.concat([buffer,value]);
    }
    const size=4+buffer.readUInt32LE();
    const frame=JSON.parse(buffer.subarray(4,size).toString());
    buffer=buffer.subarray(size);
    return frame;
  }
  assert.deepEqual(await next(),{type:'ready'});
  const client=await agent(config);
  async function read(args,respond,name='get_flow') {
    const pending=client.callTool({name,arguments:args});
    const frame=await Promise.race([next(),pending.then(result=>{
      throw new Error('No native request. Check local pipe permissions. '+result.content[0].text);
    })]);
    const reply=Buffer.from(JSON.stringify(await respond(frame)));
    const length=Buffer.alloc(4);length.writeUInt32LE(reply.length);
    host.stdin.write(length);host.stdin.write(reply);
    return pending;
  }
  async function close() {
    host.stdin.end();await client.close();
  }
  return {client,read,close,host};
}
