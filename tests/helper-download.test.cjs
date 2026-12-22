const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {createHash}=require('node:crypto');

(async()=>{
  const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,executablePath:process.env.FK_BROWSER,
    args:['--enable-unsafe-extension-debugging'],ignoreDefaultArgs:['--disable-extensions']});
  try{
    const cdp=await ctx.browser().newBrowserCDPSession();
    const root=process.env.FK_EXTENSION || path.resolve(__dirname,'../extension');
    const {id}=await cdp.send('Extensions.loadUnpacked',{path:root});
    const page=await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto('chrome-extension://'+id+'/sidepanel.html');
    const open=async info=>page.evaluate(info=>{
      document.querySelector('#test')?.remove();
      if(info){
        chrome.runtime.getPlatformInfo=async()=>info;
        chrome.runtime.getManifest=()=>({version:'1.2.3',update_url:'store'});
      }
      const el=flokyHelperDownload((key,args)=>chrome.i18n.getMessage(key,args));
      el.id='test';document.body.prepend(el);
    },info);
    const link=page.locator('#test a'),choice=page.locator('#test select');
    if(process.env.FK_LOCAL_DOWNLOAD){
      await open();
      await link.waitFor();
      const file=await link.getAttribute('download');
      assert(file);
      const pending=page.waitForEvent('download');
      await link.click();
      const result=await pending;
      assert.equal(result.suggestedFilename(),file);
      const hash=createHash('sha256');
      for await(const chunk of await result.createReadStream())hash.update(chunk);
      assert.equal(hash.digest('hex'),fs.readFileSync(path.join(root,'dist',file+'.sha256'),'utf8').split(' ')[0]);
      console.log('PASS local download',file);
    }
    for(const [os,arch,name] of [['win','x86-64','Windows-x64'],['mac','arm64','Mac-Apple-Silicon'],['mac','x86-64','Mac-Intel']]){
      await open({os,arch});
      await link.waitFor();
      assert.equal(await choice.inputValue(),os+'/'+arch);
      assert.equal(await link.getAttribute('href'),'https://github.com/Ethan-MZC/Floky/releases/download/v1.2.3/Floky-Helper-'+name+'.zip');
      assert((await page.locator('#test span').textContent()).includes(os==='win'?'Install.cmd':'Install.command'));
    }
    for(const info of [{os:'linux',arch:'x86-64'},{os:'win',arch:'arm64'},{os:'mac'}]){
      await open(info);
      assert(await link.isHidden());
      await choice.selectOption('mac/arm64');
      assert.match(await link.getAttribute('href'),/Mac-Apple-Silicon\.zip$/);
    }
    console.log('PASS platform selection, installer names and manual override');
  }finally{await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
