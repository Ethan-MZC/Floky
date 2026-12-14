import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {bridge} from './transport.mjs';

test('macOS packaged launcher rejects other origins and serves a paired Flow over a private socket',
  {skip:process.platform!=='darwin' || !process.env.FK_MAC_SETUP,timeout:45000},async t=>{
    const setup=process.env.FK_MAC_SETUP;
    assert(setup,'Set FK_MAC_SETUP to extracted setup.mjs');
    const check=spawnSync(process.execPath,[setup,'--check'],{encoding:'utf8'});
    assert.equal(check.status,0,check.stderr);
    const dir=check.stdout.match(/without registration: (.+)/)[1];
    const {path}=JSON.parse(readFileSync(join(dir,'com.floky.bridge.json'),'utf8'));
    const other=spawnSync(path,['chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/'],{timeout:5000});
    assert.equal(other.status,1);
    const host=await bridge(path,join(dir,'bridge.txt'));
    t.after(host.close);
    const first=await host.read({},({request})=>({request,error:'pairing_required'}));
    assert.match(first.content[0].text,/\d{8}/);
    const flow={session:randomUUID(),name:'Mac QA',revision:1,step:null,ancestors:[]};
    const res=await host.read({},({request})=>({request,flow}));
    assert.deepEqual(res.structuredContent,flow);
  });
