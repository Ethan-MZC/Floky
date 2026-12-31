'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {verify} = require('./verify.cjs');
const {replay} = require('./replay.cjs');
const {designs,basePolicy,defaults,policyFor,counts,project} = require('./security.cjs');
const server = require('../../../enterprise/servicenow/server-source.cjs');

function check(settings=defaults) {
  const policy = policyFor(designs,basePolicy,settings,settings===defaults ? 1 : 2);
  return designs.map(({flow,saved,fields}) => {
    const verification = verify(flow);
    assert.ok(verification.ok && !verification.unknown && verification.cases.length===2);
    const cases = replay(flow);
    const result = project(saved,policy,'reviewer');
    const user = project(saved,policy,'user');
    assert.deepEqual(user.rules,[]);
    assert.deepEqual(result.findings,user.findings);
    assert.deepEqual(result.steps,user.steps);
    for (const run of cases) {
      const trace = verification.cases.find(row=>row.guard===run.guard);
      assert.deepEqual(run.steps,trace.steps);
      // Only compare actual writes/transfers, not a filter or a control.
      // A missing classification on a custom run must remain unknown.
      for (const {sink,path} of run.receipts) {
        const source = path.startsWith(flow.table+'.') ? 0 : 1;
        const category = policy.flowFields[flow.id][path] || 'unknown';
        assert.ok(fields.includes(path) && result.findings.some(f=>
          f.sink===sink && f.source===source && f.category===category));
      }
      for (const f of result.findings) {
        if (result.steps[f.sink].kind==='lookup' || !run.steps.includes(f.sink)) continue;
        assert.ok(run.receipts.some(r=>r.sink===f.sink &&
          (policy.flowFields[flow.id][r.path] || 'unknown')===f.category));
      }
    }
    const security = counts(result);
    if (settings===defaults) {
      assert.ok(2*security.deny>=security.total && security.suspicious>0 && !security.unknown);
      assert.deepEqual(Object.keys(settings[flow.key]).sort(),fields);
    }
    return {flow,saved,fields,verification,cases,security};
  });
}

// Build a single offline file from the three bundled synthetic scenarios only.
// Never embed a real instance, policy, uploaded Flow or captured request.
function dashboard(settings=defaults) {
  const data = {designs:check(settings),basePolicy,settings,defaults};
  const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
  const script = [
    "'use strict';",server('analyzer.js'),policyFor.toString(),counts.toString(),
    'const demo = '+JSON.stringify(data).replaceAll('<','\\u003c')+';',read('dashboard.js')
  ].join('\n').replace(/\r\n/g,'\n');
  if (/<\/script/i.test(script)) throw Error('Unexpected script boundary');
  const hash = createHash('sha256').update(script).digest('base64');
  return read('dashboard.html').replace('SCRIPT_HASH',hash).replace('/* BUNDLE */',()=>script);
}

if (require.main===module) {
  try {
    const args = process.argv.slice(2);
    let settings = defaults;
    const i = args.indexOf('--settings');
    if (i!==-1) {
      const file = args.splice(i,2)[1];
      if (!file || fs.statSync(file).size>64000) throw Error('Invalid settings file');
      settings = JSON.parse(fs.readFileSync(file,'utf8'));
    }
    if (!args.every(a=>['--html','--json'].includes(a))) throw Error('Unknown option');
    const report = check(settings).map(({flow,verification,cases,security})=>({
      flow:flow.name,verify:verification.verdict,routes:verification.cases.length,
      matchedCases:cases.length,security
    }));
    if (args.includes('--html')) {
      const folder = path.resolve(__dirname,'../../../dist/blockchain');
      fs.mkdirSync(folder,{recursive:true});
      const file = path.join(folder,'index.html');
      fs.writeFileSync(file,dashboard(settings));
      if (!args.includes('--json')) console.log(file);
    }
    if (args.includes('--json')) console.log(JSON.stringify(report,null,2));
    else {
      console.log('로컬 합성 Flow · 모의 수신함 사용 · 외부 전송 없음');
      for (const {flow,verify,routes,matchedCases,security:s} of report) {
        console.log(flow+' | Verify '+verify+' ('+routes+'경로, 모의 대조 '+matchedCases+'건)'+
          ' | Security Check 위반 '+s.deny+'/'+s.total+'단계 ('+s.percent+'%)'+
          ' · 의심 '+s.suspicious+' · 조회 조건 '+s.lookup+' · 미확인 '+s.unknown);
      }
    }
  } catch {
    console.error('검사 실패. 설정 파일과 실행 옵션을 확인하고 node --test "tests/blockchain-*.test.cjs"로 재검사하세요.');
    process.exitCode = 1;
  }
}
module.exports = {check,dashboard};
