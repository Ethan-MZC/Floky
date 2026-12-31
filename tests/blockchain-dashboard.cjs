'use strict';
// Run via scripts/security_local.py in a new offline Chromium profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.FK_PLAYWRIGHT || 'playwright');
const {dashboard,check} = require('../docs/examples/blockchain/check.cjs');

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.FK_BROWSER,headless:true});
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'floky-blockchain-'));
  const file = path.join(folder,'index.html');
  try {
    fs.writeFileSync(file,dashboard());
    const page = await browser.newPage({offline:true});
    page.setDefaultTimeout(4000);
    const faults = [];
    page.on('pageerror',e=>faults.push(e.message));
    page.on('request',r=>{if (!r.url().startsWith('file:')) faults.push('unexpected request');});
    await page.goto(pathToFileURL(file).href);
    const text = id=>page.locator('#'+id).textContent();
    const context = page.getByLabel('u_chain_request.u_context',{exact:true});
    const settings = page.locator('#fields select');
    for (const {flow,cases} of check()) {
      await page.locator('#'+flow.key).click();
      assert.equal(await text('percent'),'54.5%');
      assert.equal(await settings.count(),9);
      for (const [i,run] of cases.entries()) {
        await page.selectOption('#case',String(i));
        assert.equal(await page.locator('#rows .deny').count(),run.guard?6:1);
        assert.equal(await page.locator('#rows .review').count(),run.guard?1:0);
        assert.equal(await page.locator('#rows .step.skip').count(),run.guard?0:6);
      }
    }
    await page.click('#treasury');
    const wallet=page.getByLabel('u_safe_proposal.u_beneficiary_address',{exact:true});
    const rpc=page.getByLabel('u_node_rollout.u_rpc_endpoint',{exact:true});
    const matched=page.locator('#rules>div').filter({hasText:/HTTP 요청.*#/});
    assert.equal(await wallet.inputValue(),'wallet_address');
    await page.getByText('적용 정책',{exact:true}).click();
    assert.match(await matched.innerText(),/지갑 주소.*#5.*금지/s);
    await wallet.selectOption('rpc_endpoint');
    assert.match(await matched.innerText(),/RPC 주소.*#5.*금지/s);
    await page.click('#reset');
    assert.equal(await wallet.inputValue(),'wallet_address');
    await page.click('#fork');
    assert.equal(await rpc.inputValue(),'rpc_endpoint');
    assert.match(await matched.innerText(),/RPC 주소.*#6.*금지/s);
    await page.click('#release');
    assert.equal(await matched.count(),0);
    await page.click('#treasury');
    await page.getByLabel('u_chain_request.u_case_id',{exact:true}).selectOption('internal');
    assert.equal(await page.locator('#rows .badges:has(.deny):has(.review)').count(),1);
    await page.click('#reset');
    await context.selectOption('free_text');
    assert.equal(await text('suspicious'),'의심 2');
    assert.equal(await text('percent'),'45.5%');
    await page.click('#fork');
    assert.equal(await context.inputValue(),'internal');
    await page.getByLabel('u_node_rollout.u_jwt_secret',{exact:true}).selectOption('');
    assert.equal(await text('unknown'),'미확인 1');
    assert.match(await text('warning'),/인증 정보의 분류가 낮아졌습니다/);
    const [download] = await Promise.all([page.waitForEvent('download'),page.click('#save')]);
    const saved = JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(check(saved)[1].security.unknown,1);
    assert.equal(saved.treasury['u_chain_request.u_context'],'free_text');
    assert.equal(saved.treasury['u_safe_proposal.u_beneficiary_address'],'wallet_address');
    assert.equal(saved.fork['u_node_rollout.u_rpc_endpoint'],'rpc_endpoint');
    await page.click('#reset');
    assert.equal(await text('unknown'),'미확인 0');
    await page.setInputFiles('#file',await download.path());
    await page.getByText('미확인 1',{exact:true}).waitFor();
    await page.setInputFiles('#file',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
    await page.locator('#notice').waitFor();
    assert.equal(await text('unknown'),'미확인 1');
    for (const width of [320,390,1024,1440]) {
      await page.setViewportSize({width,height:820});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
    }
    assert.deepEqual(faults,[]);
    console.log('PASS offline blockchain settings, 15 routes, JSON round trip, role-independent local UI');
  } finally {
    await browser.close();
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
