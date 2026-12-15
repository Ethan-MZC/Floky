import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {bridge,macLauncher} from './transport.mjs';

test('macOS packaged launcher rejects other origins and serves a paired Flow over a private socket',
  {skip:process.platform!=='darwin' || !process.env.FK_MAC_SETUP,timeout:210000},async t=>{
    const [path,config]=macLauncher();
    const other=spawnSync(path,['chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/'],{timeout:5000});
    assert.equal(other.status,1);
    const host=await bridge(path,config);
    t.after(host.close);
    const first=await host.read({},({request})=>({request,error:'pairing_required'}));
    assert.match(first.content[0].text,/\d{8}/);
    const flow={session:randomUUID(),name:'Mac QA',revision:1,step:null,ancestors:[]};
    const res=await host.read({},({request})=>({request,flow}));
    assert.deepEqual(res.structuredContent,flow);
  });
