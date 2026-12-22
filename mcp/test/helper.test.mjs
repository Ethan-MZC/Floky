import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,copyFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join,resolve,dirname,delimiter} from 'node:path';
import {tmpdir} from 'node:os';

// Never register a host or contact a real account. Use the runtime from the ZIP.
test('one installation prepares MCP, Codex, CLI and SDK for the same extension',
  {skip:!process.env.FK_HELPER_SETUP,timeout:300000},t=>{
    const setup=resolve(process.env.FK_HELPER_SETUP);
    const win=process.platform==='win32';
    const node=join(dirname(setup),'runtime',win?'node.exe':'node');
    const temp=mkdtempSync(join(tmpdir(),'fk-'));
    t.after(()=>rmSync(temp,{recursive:true,force:true}));
    // --check discovers but never launches Codex. CI needs no AI login or CLI download.
    copyFileSync(node,join(temp,win?'codex.exe':'codex'));
    const env={...process.env,TMP:temp,TEMP:temp,TMPDIR:temp};
    const path=Object.keys(env).find(k=>k.toLowerCase()==='path');
    env[path]=temp+delimiter+env[path];
    const info=execFileSync(node,[setup,'--check'],{env,encoding:'utf8',windowsHide:true,timeout:240000});
    const dir=info.match(/without registration: (.+)/)[1];
    const read=file=>readFileSync(join(dir,file),'utf8');
    const id='a'.repeat(32),origin='chrome-extension://'+id+'/';
    assert.equal(read('bridge.txt').split('\n')[0],id);
    assert.equal(read('agent.txt').split('\n')[0],id);
    assert.deepEqual(JSON.parse(read('mcp-config.json')).mcpServers.floky.args,
      [join(dir,'server.mjs'),join(dir,'bridge.txt')]);
    for(const role of ['bridge','codex','sdk','cli']){
      const name='com.floky.'+role;
      const manifest=JSON.parse(read(name+'.json'));
      assert.equal(manifest.name,name);
      assert.equal(dirname(manifest.path),dir);
      assert.deepEqual(manifest.allowed_origins,[origin]);
      const run=(url,input)=>spawnSync(manifest.path,[url],{cwd:dir,input,windowsHide:true,timeout:30000});
      assert.equal(run(origin.replace(id,'b'.repeat(32))).status,1);
      if(role==='sdk' || role==='cli'){
        const payload=Buffer.from(role==='cli'?'{"type":"ping"}':'{"op":"ready"}'),size=Buffer.alloc(4);
        size.writeUInt32LE(payload.length);
        const result=run(origin,Buffer.concat([size,payload]));
        assert.equal(result.status,0,result.stderr.toString());
        assert.equal(result.stdout.readUInt32LE(),result.stdout.length-4);
        assert.deepEqual(JSON.parse(result.stdout.subarray(4)),role==='cli'?{type:'pong',version:1}:{state:'ready',version:1});
      }
    }
  });
