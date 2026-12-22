// A known Incident fixture through the shipped review UI. All providers and reads are local doubles.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const {fixture,incident}=require('./verification-fixtures.cjs');
const root=process.env.FK_EXTENSION || path.resolve(__dirname,'../extension');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FK_BROWSER});
  try {
    const page=await browser.newPage({offline:true,viewport:{width:360,height:720}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(4000);
    await page.setContent('<main></main>');
    const files=fs.readFileSync(path.join(root,'sidepanel.html'),'utf8');
    for(const [,file] of files.matchAll(/<script src="([^"]+)"/g))
      if(/^(loading|review-|verification-|flow-review)/.test(file)) await page.addScriptTag({path:path.join(root,file)});
    const {tree,saved}=fixture();
    await page.evaluate(({tree,saved,ir,locale})=>{
      const host=document.querySelector('main');
      const element=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
      const button=(text,click)=>{const el=element('button',text);el.onclick=click;return el;};
      const msg=(key,sub)=>locale[key].message.replace('$1',sub || '');
      const requests=[];
      const checks=flokyReviewChecks({host,element,button,msg,label:id=>id,refresh:()=>{},selectCase:()=>{},
        readSaved:async()=>structuredClone(saved),interpretGoal:async text=>{
          requests.push(text);return JSON.stringify(ir);
        }});
      const ui=window.fixtureUI={saved,requests,checks,scan:()=>{
        checks.clear();
        ui.report=flokyFlowReview.analyze(tree,structuredClone(saved));
        checks.bind(ui.report,tree);checks.show('goal');
      }};
      ui.scan();
    },{tree,saved,ir:incident(),locale:JSON.parse(fs.readFileSync(path.join(root,'_locales/ko/messages.json'),'utf8'))});
    assert.equal(await page.locator('textarea').count(),0);
    await page.evaluate(()=>fixtureUI.checks.fromChat('P1 장애만 담당자에게 메일을 보내고 항상 로그도 남겨.',true));
    await page.locator('.fk-verify-confirm').waitFor();
    assert.equal(await page.evaluate(()=>fixtureUI.report.goal.length),0);
    await page.locator('.fk-verify-confirm').click();
    await page.waitForFunction(()=>fixtureUI.report.goal.length===4);
    assert.deepEqual(await page.evaluate(()=>fixtureUI.report.goal.map(r=>r.status)),Array(4).fill('match'));
    await page.evaluate(()=>{
      const ui=fixtureUI;ui.saved.steps[4].inputs[0].refs[0].output='current.caller_id.email';ui.scan();
    });
    const failed=await page.evaluate(()=>fixtureUI.report.goal[1]);
    assert.equal(failed.step,'card-mail2');assert.equal(failed.status,'mismatch');
    assert.match(failed.detail,/새 문제/);assert.match(failed.detail,/caller_id.email/);
    assert.equal(failed.facts.assigned_to,false);
    await page.evaluate(()=>{
      const ui=fixtureUI;ui.saved.steps[4].inputs[0].refs[0].output='current.assignment_group.manager.email';ui.scan();
    });
    assert.match(await page.evaluate(()=>fixtureUI.report.goal[1].detail),/해결됨/);
    await page.locator('.fk-verification summary').click();
    await page.waitForFunction(()=>document.querySelector('.fk-verification pre').textContent.includes('dependencies'));
    await page.evaluate(()=>{fixtureUI.saved.account='other';fixtureUI.scan();});
    assert.equal(await page.evaluate(()=>fixtureUI.report.goal.length),0);
    assert.equal(await page.evaluate(()=>fixtureUI.requests.length),1);
    assert.deepEqual(errors,[]);
    console.log('PASS Incident preview → 4 rules → wrong recipient at #5 → restored → account reset, one model turn');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
