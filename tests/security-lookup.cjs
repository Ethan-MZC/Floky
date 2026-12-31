// Standalone source panel with synthetic projections. No extension install or live instance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const asset = name => path.join(__dirname,'../extension',name);
const html = fs.readFileSync(asset('security-panel.html'),'utf8')
  .replace(/<script[^>]*><\/script>|<(?:link|img)\b[^>]*>/g,'');
const flow = '1'.repeat(32);
const lookup = {source:0,via:[1],sink:2,category:'contact',channel:'lookup',destination:'internal',
  status:'review',reason:'input',masked:false};
const denied = {...lookup,category:'credential',status:'deny',reason:'credential'};
const unknown = {source:null,via:[],sink:3,category:'unknown',channel:'unknown',destination:'unknown',
  status:'unknown',reason:'opaque',masked:false};
const allowed = {...lookup,channel:'log',sink:4,status:'allow',reason:'policy'};
const policy = {category:'contact',channel:'log',destination:'internal',decision:'allow',masked:false};
const unresolved = Array.from({length:24},(_,i)=>({...unknown,
  sink:i<12?2:3,reason:i%3?'opaque':'unsupported',
  ...(i%2 ? {source:0,via:[1],category:'contact'} : {})}));
// Node-only regression for grouping and lossless path retention. Uses source
// panel logic without creating a browser, extension package or live session.
function checkGroups() {
  const source = fs.readFileSync(asset('security-panel.js'),'utf8');
  const logic = source.slice(source.indexOf('  const tone ='),source.indexOf('  const stepName ='));
  const group = vm.runInNewContext(logic+'\ngroupFindings');
  const review = {...unknown,status:'review',reason:'unapproved'};
  const rows = [lookup,allowed,...unresolved,review,denied];
  const snapshot = structuredClone(rows);
  const result = group(rows);
  assert.deepEqual(Array.from(result,f=>f.status),['deny','unknown','unknown','review','review','allow']);
  assert.equal(result[0],denied);
  assert.equal(result[3],review);
  assert.equal(result[4],lookup);
  assert.equal(result[5],allowed);
  for (const [i,f] of result.slice(1,3).entries()) {
    assert.equal(f.sink,i+2);
    assert.deepEqual(Array.from(f.reasons),['unsupported','opaque']);
    assert.deepEqual(Array.from(f.paths),unresolved.slice(i*12,i*12+12));
  }
  assert.deepEqual(rows,snapshot);
}
async function check(browser, locale) {
  const ko = locale==='ko';
  const page = await browser.newPage({locale,offline:true,viewport:{width:360,height:820}});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.abort());
  await page.setContent(html);
  for (const name of ['diagram.css','security.css']) await page.addStyleTag({path:asset(name)});
  for (const name of ['security-model.js','diagram-tree.js','diagram-icons.js','diagram-viewport.js'])
    await page.addScriptTag({path:asset(name)});
  await page.evaluate(locale=>{
    const event = {addListener() {}};
    Object.assign(globalThis.chrome ??= {},{i18n:{getUILanguage:()=>locale,getMessage:key=>key},tabs:{onActivated:event,onUpdated:event}});
    globalThis.flokySecurityReader={
      locate:async()=>({key:'fixture',documentKey:'fixture',instance:{environment:'A'}}),
      read:async()=>({model:globalThis.responseModel})
    };
  },locale);
  let revision = 0;
  async function show(role,findings,direct=false) {
    const model = {version:1,flow,role,revision:++revision,
      steps:['trigger','subflow','lookup','script','log'].map((kind,id)=>({kind,id,parent:id>1&&!direct?1:null})),
      findings,rules:role==='reviewer'?[policy]:[]};
    await page.evaluate(model=>{
      const parsed=globalThis.flokySecurityModel.parse({result:model},model.flow);
      if (!parsed) throw Error('Invalid synthetic projection');
      globalThis.responseModel=parsed;
    },model);
    if (revision===1) await page.addScriptTag({path:asset('security-panel.js')});
    else await page.click('#refresh');
  }
  page.setDefaultTimeout(4000);
  const text = selector=>page.locator(selector).innerText();
  const absent = async selector=>assert.equal(await page.locator(selector).count(),0,selector);
  const evidence = ko?'조회 조건':'Lookup input';
  await show('user',[lookup]);
  assert.equal(await text('#counts .evidence'),evidence+' 1');
  assert.equal(await text('#step-2 .flag'),evidence);
  assert.match(await text('.issue.evidence'),ko?/내부 조회/:/Internal lookup/);
  assert.equal(await text('.issue .lineage'),'Trigger → #1 → #2');
  await absent('.review,.deny,.guide,.proposal,.issue-actions summary');
  await show('user',[lookup,unknown]);
  await page.waitForSelector('#step-3[data-review-mark=target]');
  assert.equal(await text('#counts .unknown'),ko?'미확인 1단계 · 사유 1종':'Unverified steps 1 · Reasons 1');
  await absent('.cycle');
  await show('user',[lookup,unknown,denied]);
  await page.waitForSelector('#step-2[data-review-mark=target] .deny');
  assert.match(await text('#counts .deny'),/ 1$/);
  assert.equal(await text('#counts .unknown'),ko?'미확인 1단계 · 사유 1종':'Unverified steps 1 · Reasons 1');
  assert.match(await text('.issue .explanation'),ko?/인증 정보/:/credentials/);
  assert.match(await text('.cycle'),/1 \/ 2$/);
  await page.getByRole('button',{name:evidence,exact:true}).click();
  await page.waitForSelector('.issue.evidence');
  await absent('.issue .cycle');
  await page.click('.issue .fold');
  await page.click('#step-2');
  await page.waitForSelector('.issue:not(.evidence)');
  await page.click('.cycle');
  await page.waitForSelector('#step-3[data-review-mark=target]');
  for (const role of ['user','reviewer']) {
    await show(role,[lookup,...unresolved,denied]);
    await page.waitForSelector('#step-2[data-review-mark=target] .deny');
    if (role==='reviewer') {
      assert.equal(await page.locator('.review-item.unknown').count(),2);
      await page.locator('.review-item.unknown button').first().click();
    } else {
      assert.match(await text('.cycle'),/1 \/ 3$/);
      await page.click('.cycle');
    }
    assert.equal(await text('#counts .unknown'),ko?'미확인 2단계 · 사유 2종':'Unverified steps 2 · Reasons 2');
    assert.equal(await page.locator('.unknown-reason').count(),2);
    assert.equal(await page.locator('.unknown-paths option').count(),12);
    assert.match(await text('.unknown-reason[aria-current=true]'),ko?/동작/:/behavior/);
    await page.selectOption('.unknown-paths',{index:11});
    assert.match(await text('.unknown-reason[aria-current=true]'),ko?/스크립트/:/script/);
    assert.equal(await text('.lineage'),'Trigger → #1 → #2');
    await page.waitForSelector('#step-0[data-review-mark=source]');
    if (role==='user') {
      assert.match(await text('.cycle'),/2 \/ 3$/);
      await page.getByRole('button',{name:evidence,exact:true}).click();
      await page.waitForSelector('.issue.evidence');
      await absent('.issue .unknown-reason');
    }
  }
  await show('user',[{...lookup,via:[]}],true);
  await page.waitForSelector('.issue.evidence');
  assert.doesNotMatch(await text('.issue .explanation'),ko?/하위 Flow/:/subflow/);
  assert.equal(await text('.issue .lineage'),'Trigger → #2');
  await page.setViewportSize({width:1024,height:800});
  await show('reviewer',[lookup,unknown,{...unknown,reason:'unsupported'},allowed,denied]);
  await page.click('.review-item.evidence button');
  assert.equal(await text('.review-item.unknown .sub'),ko?'사유 2종 · 세부 항목 2건':'Reasons 2 · Findings 2');
  assert.equal(await text('.review-item.evidence .flag'),evidence);
  assert.match(await text('.review-detail .explanation'),ko?/하위 Flow/:/subflow/);
  await absent('.review-detail .guide');
  await page.click('.tabs button:last-child');
  await page.click('.rule summary');
  const preview = await text('.rule details');
  assert.match(preview,/1 · #4/);
  assert.doesNotMatch(preview,/#2/);
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  checkGroups();
  if (process.argv.includes('--fixtures-only')) {
    console.log('PASS 24 unknowns grouped by step with every path, review, lookup and denial preserved');
    return;
  }
  const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
  const browser=await chromium.launch({headless:true,executablePath:process.env.FK_BROWSER,
    args:['--disable-background-networking','--disable-quic','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for (const locale of ['ko','en']) await check(browser,locale);
    console.log('PASS Internal lookup evidence · user, reviewer, warning priority and rule simulation · ko/en');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
