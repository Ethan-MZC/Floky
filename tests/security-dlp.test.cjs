'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Isolate the same ES5 function that is embedded on the customer instance.
const source=fs.readFileSync(require.resolve('../enterprise/analysis/literal-dlp.js'),'utf8');
const context=vm.createContext({},{codeGeneration:{strings:false,wasm:false}});
vm.runInContext('Object.hasOwn=String.prototype.includes=String.prototype.normalize=Array.prototype.includes=undefined;\n'+
  source,context);
const classify=text=>structuredClone(context.classifyFlokyLiteral(text));

test('DLP returns closed categories only and never relies on policy, account or network services',()=>{
  const parts=['카드 4111-1111-1111-1111','합성 식별번호 000229-3000000',
    '메일 qa+case@example.invalid', '인증키=QA_SYNTHETIC_ONLY','연락 010-0000-0000'];
  const categories=['credential','contact','personal','financial'];
  for(const input of [parts.join(', '),parts.reverse().join(', '),parts.concat(parts).join('\n')]){
    assert.deepEqual(classify(input),categories);
  }
  assert.deepEqual(classify('synthetic subject'),[]);
  assert.equal(typeof context.gs,'undefined');
  assert.equal(typeof context.fetch,'undefined');
  assert.doesNotMatch(source,/\b(?:console|gs|fetch|require|eval|Function|GlideRecord|XMLHttpRequest|localStorage)\b/);
});

test('explicit credentials and key-shaped fragments take precedence over contact information',()=>{
  for(const value of [
    'Authorization: Bearer QA_EXAMPLE_ONLY','Authorization: Basic QATEST00','Basic QATEST==','?access_token=QA_TEST&v=1',
    JSON.stringify({data:{client_secret:'QA_TEST'}}),'X-API-Key: QA_TEST','password="for test only"',
    '비밀번호： 합성문자열','API 키 = QA_TEST','액세스 토큰: QA_TEST','인증키=QA_TEST',
    '-----BEGIN PRIVATE KEY-----','ghp_'+'Q'.repeat(20),'eyJ'+ 'a'.repeat(8)+'.'+'b'.repeat(8)+'.'+'c'.repeat(8)
  ]) assert.deepEqual(classify(value),['credential']);
  for(const value of [
    'API key rotation', 'token_count=33','token','토큰 재발급 요청','비밀번호 재설정 안내',
    'password=','password: *****','password=[REDACTED]','"token":null','{"token":""}', 'Basic workflow'
  ]) assert.deepEqual(classify(value),[]);
});

test('Korean, international and email contacts use explicit boundaries',()=>{
  for(const text of [
    'qa+case@example.invalid','문의 <a.b@qa.example.invalid>.','문의메일：ｑａ＠ｅｘａｍｐｌｅ．ｉｎｖａｌｉｄ',
    '연락처 010-0000-0000','전화 ０１０－００００－００００','02 000 0000','+82 10 0000 0000',
    '휴대전화 01000000000','연락처 +1 (202) 555-0100','+44 20 0000 0000'
  ]) assert.deepEqual(classify(text),['contact']);
  for(const text of [
    'user@localhost','user@-invalid.example', 'user@a..example','a..b@a.invalid',
    'a@b.invalid-','010-000-0000','010000000000','2026-12-30','INC0000001','CASE-0100000000000'
  ]) assert.deepEqual(classify(text),[]);
});

test('synthetic registration-number shapes require plausible calendar dates',()=>{
  for(const text of ['000229-3000000','9912311000000','010101-7000000','900101 2000000'])
    assert.deepEqual(classify(text),['personal']);
  for(const text of ['000229-1000000','9913321000000','991231-******','990431-1000000','99123110000000'])
    assert.deepEqual(classify(text),[]);
});

test('common test payment card shapes require a valid check digit and reject longer IDs',()=>{
  for(const text of ['4111111111111111','4111 1111 1111 1111','3782-822463-10005','5555-5555-5555-4444'])
    assert.deepEqual(classify(text),['financial']);
  for(const text of ['4111111111111112','4111 1111 1111 ****','0'.repeat(16),'4'.repeat(32),'20261230145509'])
    assert.deepEqual(classify(text),[]);
});

test('unreadable and dynamic inputs stay distinct from an empty scan',()=>{
  const value={toString(){throw Error('unexpected coercion');}};
  for(const text of [value,null,42,undefined,[],false,'x'.repeat(65537),'a\u0000b',
    '{{trigger.current.email}}','＄｛expression｝','\x24{expression}']) assert.equal(classify(text),null);
  assert.deepEqual(classify(''),[]);
  assert.deepEqual(classify('static only'),[]);
});

test('bounded scans reject long near misses and still inspect the last permitted character',()=>{
  const script=new vm.Script('classifyFlokyLiteral(fragment)');
  const suffix=' qa@example.invalid';
  const scan=fragment=>structuredClone(script.runInNewContext({fragment,classifyFlokyLiteral:context.classifyFlokyLiteral},
    {timeout:1500,contextCodeGeneration:{strings:false,wasm:false}}));
  for(const unit of ['x','9',' .','a@a..','password:****,','password          ','2026/12/30 '])
    assert.deepEqual(scan(unit.repeat(Math.floor(65536/unit.length))),[]);
  assert.deepEqual(scan('x'.repeat(65536-suffix.length)+suffix),['contact']);
});
