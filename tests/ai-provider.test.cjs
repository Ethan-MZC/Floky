const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../extension/verification-contract.js');require('../extension/ai-provider.js');
const {send,configure,listModels}=globalThis.flokyProvider;
const goal=require('./verification-fixtures.cjs').incident(false);
const prompt=[{role:'user',content:'P1 장애만 담당자에게 메일을 보내고, 담당자가 없으면 그룹 관리자에게 보내줘. 로그는 항상 남겨줘.'}];
const output=JSON.stringify(goal);
test('local model benchmark permits only a listed loopback model and no answer keys',async t=>{
  const benchmark=require('../scripts/benchmark-local-model.cjs');
  const row=require('./requirements-ko.cjs')[0];
  const fetch=t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(url==='http://localhost:11434/v1/models') return Response.json({data:[{id:'test'}]});
    assert.equal(url,'http://localhost:11434/v1/chat/completions');
    assert.deepEqual(JSON.parse(opts.body).messages.slice(1),[{role:'user',content:row.text}]);
    return Response.json({usage:{total_tokens:120},choices:[{message:{content:JSON.stringify(row.gold)}}]});
  });
  await assert.rejects(benchmark('openai','test',1));
  assert.equal(fetch.mock.callCount(),0);
  await assert.rejects(benchmark('ollama','missing',1));
  const result=await benchmark('ollama','test',1);
  assert.equal(result.averageTokens,120);
  assert.equal(result.ruleRecall,1);
  assert.equal(result.averageCost,null);
  assert.equal(result.unmatchedRuleRate,0);
});
for(const [id,url] of Object.entries({
  gemini:'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent',
  claude:'https://api.anthropic.com/v1/messages',
  openai:'https://api.openai.com/v1/chat/completions',
  ollama:'http://localhost:11434/v1/chat/completions',
  lmstudio:'http://localhost:1234/v1/chat/completions',
  other:'https://ai.example.org/model/v1/chat/completions'
})) test(id+' verifies the same rule through the selected API',async t=>{
  const key=url.startsWith('https')?'mock-test-key':'';
  const config=configure(id,'https://ai.example.org/model/v1/','test-model',key);
  assert.equal(config.url,url);
  t.mock.method(globalThis,'fetch',async (path,opts)=>{
    assert.equal(path,url);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
    const data=JSON.parse(opts.body);
    if(id==='gemini') {
      assert.equal(opts.headers['x-goog-api-key'],key);
      assert.equal(opts.headers.Authorization,undefined);
      assert.match(data.systemInstruction.parts[0].text,/Incident/);
      assert.deepEqual(data.contents,[{role:'user',parts:[{text:prompt[0].content}]}]);
      return Response.json({candidates:[{content:{parts:[{thought:true,text:'internal'},{text:output}]}}]});
    }
    if(id==='openai') assert.deepEqual(data.response_format.json_schema.schema,globalThis.flokyContract.schema);
    assert.equal(data.model,'test-model');
    assert.deepEqual(data.messages.filter(m=>m.role!=='system'),prompt);
    assert(!opts.body.includes('mock-test-key'));
    if(id==='claude') {
      assert.ok(data.system);assert.equal(opts.headers['x-api-key'],key);
      return Response.json({content:[{type:'text',text:output}]});
    }
    assert.equal(opts.headers.Authorization,key?'Bearer '+key:undefined);
    return Response.json({choices:[{message:{content:output}}]});
  });
  const answer=await send(config,'check',prompt);
  assert.deepEqual(globalThis.flokyContract.parse(answer),goal);
});
for(const id of Object.keys(globalThis.flokyProvider.capabilities)) test(id+' uses the map contract, never a chat turn',async t=>{
  const config=configure(id,'https://maps.example.org/v1','test','test-key');
  const node={stepNumber:1},map={blocks:[{nodes:[node]}],branches:[],routes:[{frames:[{n:node}]}]};
  const input=JSON.stringify({blocks:[[{step:1}]],routes:[{id:1,steps:[1]}]});
  const contract=globalThis.flokyContract;
  const reply=JSON.stringify({summary:'QA',groups:[{through:1,title:'Group',purpose:'Review',evidence:1}],branches:[],
    routes:[{id:1,situation:'New',action:'Review',evidence:1}]});
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url,config.url);
    const b=JSON.parse(opts.body);
    const system=b.system || b.systemInstruction?.parts[0].text || b.messages[0].content;
    assert.ok(system.startsWith(contract.mapInstructions));
    assert.ok(system.endsWith(JSON.stringify(contract.mapSchema)));
    assert.equal(b.contents?.[0].parts[0].text || b.messages.at(-1).content,input);
    if(id==='openai') assert.deepEqual(b.response_format.json_schema.schema,contract.mapSchema);
    if(id==='gemini'){
      assert.equal(b.generationConfig.responseMimeType,'application/json');
      return Response.json({candidates:[{content:{parts:[{text:reply}]}}]});
    }
    if(id==='claude')return Response.json({content:[{type:'text',text:'```json\n'+reply+'\n```'}]});
    return Response.json({choices:[{message:{content:reply}}]});
  });
  const raw=await send(config,'map',[{role:'user',content:input}]);
  assert.equal(contract.parseMap(raw,map).routes.get(map.routes[0]).action,'Review');
  assert.throws(()=>contract.parseMap(raw.replace('"evidence":1','"evidence":9'),map));
});
test('direct endpoints refuse insecure connections, embedded keys and unsupported protocols',()=>{
  for(const base of ['http://host.test','http://localhost.example.org','https://user:pass@host.test','https://host.test?key=123','file:///localhost','javascript:void(0)'])
    assert.throws(()=>configure('other',base,'test','example'));
  assert.throws(()=>configure('other','https://host.test','test',''));
  assert.equal(configure('other','http://127.0.0.1:8888/v1','test','').origin,'http://127.0.0.1/*');
});
test('unauthorized, throttled and malformed replies do not disclose server output',async t=>{
  const config=configure('gemini','','test','mock');
  const mock=t.mock.method(globalThis,'fetch');
  for(const [status,code] of [[403,'aiAuth'],[429,'aiQuota'],[404,'aiModelMissing'],[503,'aiServer'],[400,'aiBadRequest'],[200,'aiUnavailable']]) {
    mock.mock.mockImplementation(async()=>Response.json({error:'server-error-with-data'},{status}));
    await assert.rejects(send(config,'check',prompt),{message:code});
  }
});
for(const id of ['gemini','claude','openai','ollama','lmstudio','other']) test(id+' lists models without sending a prompt',async t=>{
  const key='unit-test-secret',config=configure(id,'https://example.org/custom/v1','','unit-test-secret',true);
  let seen=0;
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);assert.equal(opts.redirect,'error');
    assert(!url.includes(key));assert(new URL(url).pathname.endsWith('/models'));
    if(id==='gemini') {
      assert.equal(opts.headers['x-goog-api-key'],key);
      if(!seen++) return Response.json({models:[{name:'models/photo',supportedGenerationMethods:['embedContent']}],nextPageToken:'page 2'});
      assert.equal(new URL(url).searchParams.get('pageToken'),'page 2');
      return Response.json({models:[{name:'models/test-chat',supportedGenerationMethods:['generateContent']}]});
    }
    if(id==='claude') {
      assert.equal(opts.headers['x-api-key'],key);assert.ok(opts.headers['anthropic-version']);
      if(!seen++) return Response.json({data:[{id:'retired',lifecycle:'retired'}],has_more:true,last_id:'old'});
      assert.equal(new URL(url).searchParams.get('after_id'),'old');
    } else assert.equal(opts.headers.Authorization,'Bearer '+key);
    return Response.json({data:[{id:'gpt-example'},{id:'gpt-example'},{id:key}]});
  });
  assert.deepEqual(await listModels(config),[id==='gemini'?'test-chat':'gpt-example']);
});
test('native generation distinguishes API key errors, billing, empty results and network failure',async t=>{
  const config=configure('gemini','','models/abc','unit-test-secret');
  assert.match(config.url,/\/models\/abc:generateContent$/);
  assert.throws(()=>configure('gemini','','../other','mock'));
  const f=t.mock.method(globalThis,'fetch');
  for(const [reply,code] of [[{error:{details:[{reason:'API_KEY_INVALID'}]}},'aiAuth'],
    [{error:{message:'Your credit balance is too low'}},'aiBilling'],[{candidates:[]},'aiEmpty']]) {
    f.mock.mockImplementation(async()=>Response.json(reply,{status:reply.error?400:200}));
    await assert.rejects(send(config,'test',prompt),{message:code});
  }
  f.mock.mockImplementation(async()=>{throw Error('private data');});
  await assert.rejects(send(config,'test',prompt),{message:'aiNetwork'});
});
