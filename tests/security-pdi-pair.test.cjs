const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const script = require.resolve('./security-pdi-replay.cjs');
function run(...args) {
  // Pair checking must work in CI without a browser, a local package or operator settings.
  const result=spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true,
    env:{...process.env,FK_PLAYWRIGHT:'intentionally-no-browser-module'}});
  assert.ifError(result.error);
  return result;
}

function fixture(t) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'floky-enums-'));
  const files=['user','reviewer'].map(role=>path.join(folder,role+'.json'));
  t.after(()=>{
    for (const file of files) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  });
  const rule={channel:'log',category:'contact',destination:'internal',masked:false};
  const rows=[['trigger',null],['subflow',null],['subflow',null],['lookup',2],['subflow',2],['log',4]];
  return (change=()=>{},...options)=>{
    const user={version:1,flow:'1'.repeat(32),role:'user',revision:12,rules:[],
      steps:rows.map(([kind,parent],id)=>({kind,parent,id})),
      findings:[{...rule,source:3,via:[4],sink:5,reason:'policy',status:'allow'}]};
    const reviewer={...structuredClone(user),role:'reviewer',rules:[{...rule,decision:'allow'}]};
    change(user,reviewer);
    [user,reviewer].forEach((result,i)=>fs.writeFileSync(files[i],JSON.stringify({result})));
    return run('--check-pair',...options,...files);
  };
}

test('synthetic pair counts policy decisions, missing sources and nested argument paths once',()=>{
  const check=run('--expect-trace','--synthetic');
  assert.equal(check.status,0,check.stderr);
  const summary=JSON.parse(check.stdout.split('\n')[0]);
  assert.deepEqual(summary.decisions,{allow:1,deny:1,review:0,unknown:1});
  assert.deepEqual(summary.rules,{user:0,reviewer:2});
  assert.equal(summary.findings,3);
  assert.equal(summary.missingSource,1);
  assert.equal(summary.classifiedArgumentPaths,2);
  assert.equal(summary.maxArgumentDepth,2);
});

test('recovered lookup output and subflow argument can filter the same query independently',()=>{
  const check=run('--synthetic-pill','--expect-trace');
  assert.equal(check.status,0,check.stderr);
  const summary=JSON.parse(check.stdout.split('\n')[0]);
  assert.equal(summary.steps,18);
  assert.deepEqual(summary.decisions,{allow:0,deny:2,review:4,unknown:1});
  assert.deepEqual(summary.rules,{user:0,reviewer:2});
  assert.deepEqual(summary.unknownReasons,{literal:1});
  assert.equal(summary.lookupInputs,4);
  assert.equal(summary.lookupArgumentPaths,3);
  assert.equal(summary.classifiedArgumentPaths,4);
});

test('a nested lookup is a source only for subsequent calls and allow is present in both API results',t=>{
  const check=fixture(t);
  const result=check(undefined,'--expect-trace');
  assert.equal(result.status,0,result.stderr);
  const summary=JSON.parse(result.stdout.split('\n')[0]);
  assert.equal(summary.revision,12);
  assert.equal(summary.steps,6);
  assert.equal(summary.subflowCalls,3);
  assert.equal(summary.nestedSteps,3);
  assert.equal(summary.decisions.allow,1);
  assert.equal(summary.maxArgumentDepth,1);
  const missing=check(user=>{user.findings=[];});
  assert.equal(missing.status,1);
  assert.match(missing.stderr,/findings mismatch/);
});

test('different revisions, step definitions, bindings, decision fields or permissions cannot pass',t=>{
  const check=fixture(t);
  for (const change of [
    (u,v)=>v.revision++, (u,v)=>v.steps[2].id++, (u,v)=>v.steps[4].parent=null,
    (u,v)=>v.steps[1].kind='action', (u,v)=>v.findings[0].source=0,
    (u,v)=>v.findings[0].via=[], (u,v)=>u.findings[0].status='deny',
    (u,v)=>u.findings[0].masked=true, (u,v)=>u.rules=v.rules,
    (u,v)=>v.role='user', u=>u.flow='2'.repeat(32), u=>u.extra='SYNTHETIC_PRIVATE'
  ]) {
    const result=check(change);
    assert.equal(result.status,1);
    assert.doesNotMatch(result.stderr+result.stdout,/SYNTHETIC_PRIVATE|1{32}|2{32}/);
  }
});

test('identical unverified results do not demonstrate argument tracing',t=>{
  const check=fixture(t);
  function gap(...models) {
    for (const model of models) Object.assign(model.findings[0],{
      source:null,via:[],category:'unknown',reason:'unsupported',status:'unknown'
    });
  }
  const base=check(gap);
  assert.equal(base.status,0,base.stderr);
  const summary=JSON.parse(base.stdout.split('\n')[0]);
  assert.equal(summary.argumentPaths,0);
  assert.equal(summary.missingSource,1);
  assert.deepEqual(summary.unknownReasons,{unsupported:1});
  const strict=check(gap,'--expect-trace');
  assert.equal(strict.status,1);
  assert.match(strict.stderr,/no classified Subflow argument path/);
});

test('unclassified paths and unrelated sibling calls do not count as classified transfers',t=>{
  const check=fixture(t);
  const unknown=check((...models)=>{
    for (const model of models) Object.assign(model.findings[0],{
      category:'unknown',reason:'unclassified',status:'unknown'
    });
  },'--expect-trace');
  assert.equal(unknown.status,1);
  const summary=JSON.parse(unknown.stdout.split('\n')[0]);
  assert.equal(summary.argumentPaths,1);
  assert.equal(summary.classifiedArgumentPaths,0);
  const sibling=check((...models)=>{
    for (const model of models) Object.assign(model.findings[0],{source:0,via:[1]});
  },'--expect-trace');
  assert.equal(sibling.status,1);
  assert.match(sibling.stderr,/ancestry/);
});
