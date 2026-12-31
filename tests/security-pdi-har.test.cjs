// Synthetic local captures only. Never point a test at a real HAR.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const origin = 'https://har-test.service-now.com';
const endpoint = '/api/x_har_check/security_check/security';
const flow = '3'.repeat(32), other = '4'.repeat(32);
const target = origin+endpoint+'/'+flow;
const privateValue = 'PRIVATE_DO_NOT_PRINT_123';
const header = (name,value)=>({name,value});
const instance = {origin,endpoint,environment:'B'};

function packet(role='user') {
  return {result:{version:1,flow,role,revision:8,steps:[{id:0,parent:null,kind:'trigger'}],findings:[],
    rules:role === 'reviewer' ? [{category:'contact',channel:'email',destination:'external',masked:false,decision:'deny'}] : []}};
}
function entry(data=packet()) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  return {
    request:{method:'GET',url:target,headers:[header('X-UserToken',privateValue)],bodySize:0,queryString:[]},
    response:{status:200,redirectURL:'',headers:[header('Cache-Control','private, NO-STORE'),
      header('Content-Type','application/json;charset=utf-8'),header('X-Floky-Projection','1')],
    content:{mimeType:'application/json',text,size:Buffer.byteLength(text)}}
  };
}
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'har-'+privateValue+'-'));
  const files = new Set();
  t.after(()=>{
    for (const file of files) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  function save(name,json) {
    const file = path.join(dir,name);
    fs.writeFileSync(file,typeof json === 'string' ? json : JSON.stringify(json));
    files.add(file);
    return file;
  }
  const config = save('instances.json',{instances:[instance]});
  const manifest = save('manifest.json',{roots:{[other]:[],[flow]:[]}});
  const markers = save('markers.json',['CANARY_123']);
  function run(entries,code,flags=['--flow',flow],role='user',configFile=config) {
    const file = typeof entries === 'string' ? entries : save('capture.har',{log:{entries}});
    const result = spawnSync(process.execPath,[path.join(__dirname,'security-pdi-har.cjs'),file,
      '--config',configFile,'--role',role,...flags],{encoding:'utf8',windowsHide:true,timeout:10000});
    for (const sensitive of [dir,privateValue,origin,endpoint,flow,other,'CANARY_','합성표식','SYNTHETIC_','FIXTURE_',
      'MOCK_','external.example','UserToken','Authorization','Cookie','X-Floky-Projection','cache-control:']) {
      assert.equal((result.stdout+result.stderr).includes(sensitive),false,'unredacted output');
    }
    assert.equal(result.stderr,'');
    assert.equal(result.status,code);
    const report = JSON.parse(result.stdout);
    assert.equal(report.outcome,['observed','review','invalid-input'][code]);
    assert.match(report.limits.join(' '),/service worker.*side panel/);
    return report;
  }
  return {save,run,manifest,markers,config};
}
test('valid user and reviewer captures, explicit root selection, repeated GET and base64',t=>{
  const {run,manifest,save} = fixture(t);
  const reviewer = entry(packet('reviewer'));
  const body = reviewer.response.content;
  body.text = Buffer.from(body.text).toString('base64');
  body.encoding = 'base64';
  assert.equal(run([reviewer],0,['--manifest',manifest,'--root-index','1'],'reviewer').verified,1);
  const asset = entry();
  asset.request.url = origin+'/studio.js';
  asset.response.headers = [];
  delete asset.response.content.text;
  const report = run([entry(),asset,entry()],0);
  assert.equal(report.verified,2);
  assert.equal(report.unrelatedSameOrigin,1);
  assert.equal(report.missingBodies.sameOrigin,1);
  const host = 'https://studio.test:8443';
  const custom = save('multi.json',{instances:[instance,{origin:host,endpoint,environment:'A'}]});
  const local = entry();
  local.request.url = host+endpoint+'/'+flow;
  assert.equal(run([local],0,['--flow',flow,'--instance-index','1'],'user',custom).verified,1);
});
test('wrong key, query, method, referer and body cannot hide behind one valid GET',t=>{
  const {run} = fixture(t);
  const rows = [{url:target+'?v='+privateValue},{url:target.replace(flow,other)},{url:target+'/'},
    {method:'POST'},{headers:[header('rEfErEr',privateValue)]},{bodySize:-1},{bodySize:1},
    {postData:{text:privateValue}},{headers:[header('Content-Length','6')]},{queryString:[{name:'v',value:privateValue}]}]
    .map(fields=>{ const row = entry(); Object.assign(row.request,fields); return row; });
  const report = run([entry(),...rows],1);
  assert.equal(report.verified,1);
  assert.equal(report.wrongTarget,3);
  assert.equal(report.badRequest,7);
  const hidden = entry(), encoded = entry();
  hidden.request.url = origin+'/other/path';
  encoded.request.url = origin+endpoint+'%2F'+flow;
  encoded.response.headers = [];
  assert.equal(run([entry(),hidden,encoded],1).wrongTarget,2);
});
test('response headers, status and both redirect directions are checked',t=>{
  const {run} = fixture(t);
  const rows = [403,302,409].map(status=>{ const row = entry(); row.response.status = status; return row; });
  for (const [index,value] of [[0,'private, x-no-store'],[1,'text/html'],[2,'01']]) {
    const row = entry();
    row.response.headers[index].value = value;
    rows.push(row);
  }
  const twice = entry(), tooBig = entry(), redirect = entry(), inbound = entry();
  twice.response.headers.push(header('x-floky-projection','1'));
  tooBig.response.headers.push(header('Content-Length','524289'));
  redirect.response.redirectURL = origin+'/studio';
  inbound.request.url = origin+'/studio';
  inbound.response.headers.push(header('Location',endpoint+'/'+flow));
  const report = run([...rows,twice,tooBig,redirect,inbound],1);
  assert.equal(report.badResponse,8);
  assert.equal(report.redirected,3);
  assert.equal(report.verified,0);
});
test('model checks flow, exact role, enums, raw fields, user rules, duplicate members, size and complete content',t=>{
  const {run} = fixture(t);
  const p = packet(), r = packet('reviewer');
  const rows = [r,{result:{...p.result,flow:other}},{result:{...r.result,role:'user'}},
    {result:{...p.result,steps:[...p.result.steps,{id:1,parent:null,kind:privateValue}]}},
    {...p,extra:privateValue},{result:{...p.result,raw:privateValue}},
    JSON.stringify(p).replace('"result":','"result":"'+privateValue+'","result":'),
    JSON.stringify(p).slice(0,-1),' '.repeat(524289)+JSON.stringify(p)].map(entry);
  const truncated = entry(), missing = entry(), invalidEncoding = entry();
  truncated.response.content.size++;
  delete missing.response.content.text;
  invalidEncoding.response.content.encoding = 'base64';
  const report = run([...rows,truncated,missing,invalidEncoding],1);
  assert.equal(report.verified,0);
  assert.equal(report.badProjection,rows.length+1);
  assert.equal(report.missingBodies.target,2);
  assert.equal(run([entry()],1,undefined,'reviewer').badProjection,1);
});
test('external attempts, body gaps, known and configured markers, unsafe capture indicators are independent',t=>{
  const {run,markers,save} = fixture(t);
  const offsite = entry(), blocked = entry(), studio = entry('SYNTHETIC_EDITOR_abc'), tagged = entry();
  offsite.request.url = 'https://external.example/out?x=CANARY%5F123';
  offsite.response.content = {encoding:'base64',text:Buffer.from('FIXTURE_'+'a'.repeat(36)).toString('base64')};
  blocked.request.url = 'wss://external.example/ws';
  blocked.response = {status:0,headers:[]};
  studio.request.url = origin+'/studio';
  studio.response.headers = [];
  studio.request.headers.push(header('Authorization',privateValue),header('Cookie',privateValue));
  tagged.request.headers.push(header('X-Test','MOCK_'+'a'.repeat(36)));
  const report = run([offsite,blocked,studio,tagged],1,['--flow',flow,'--markers',markers]);
  assert.equal(report.external,2);
  assert.equal(report.unsanitized,1);
  assert.equal(report.missingBodies.external,1);
  assert.deepEqual(report.markerHits,{targetRequest:1,targetResponse:0,sameOriginRequest:0,
    sameOriginResponse:1,externalRequest:1,externalResponse:1});
  assert.equal(run([tagged],1).markerHits.targetRequest,1);
  const unicode = entry();
  unicode.response.headers.push(header('X-Test','100% '+encodeURIComponent('합성표식')));
  const chars = save('unicode.json',['합성표식']);
  assert.equal(run([unicode],1,['--flow',flow,'--markers',chars]).markerHits.targetResponse,1);
});
test('no evidence, malformed or oversized input and ambiguous config never disclose paths or excerpts',t=>{
  const {save,run,manifest,config} = fixture(t);
  assert.equal(run([],1).exact,0);
  run(save('malformed.har','{"'+privateValue+'":'),2);
  run(config+'-missing',2);
  run([entry()],2,['--manifest',manifest]);
  run([entry()],2,['--flow',flow,'--flow',other]);
  run([entry()],2,undefined,privateValue);
  run([entry()],2,undefined,'user',save('bad-config.json',{instances:[{...instance,endpoint:'/api/now/table/security'}]}));
  const oversized = save('large.har','{}');
  fs.truncateSync(oversized,64*1024*1024+1);
  run(oversized,2);
});
