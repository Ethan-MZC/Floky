// Render the actual review components offline. An optional recording can replay
// scripts/check-map-codex.mjs output. Never contact a provider from browser tests.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.FK_PLAYWRIGHT||'playwright');
const root=process.env.FK_EXTENSION||path.resolve(__dirname,'../extension');
const sample=require('./map-sample.cjs');
const {tree,saved}=sample();
const response=process.env.FK_MAP_RESPONSE?fs.readFileSync(process.env.FK_MAP_RESPONSE,'utf8'):
  JSON.stringify({summary:'승인 결과와 담당자 유무에 따라 처리합니다.',groups:[
    {through:2,evidence:2,title:'승인 처리',purpose:'관리자에게 승인을 요청합니다.'},
    {through:3,evidence:8,title:'요청 상태 변경',purpose:'공통 갱신 단계입니다.'},
    {through:4,evidence:10,title:'메일 발송',purpose:'담당자가 있으면 메일을 보냅니다.'}],
    branches:[3,5,9].map(step=>({step,description:'분기 설명'})),
    routes:[
      {id:1,situation:'미승인, 담당자 있음',action:'기록 후 담당자에게 메일 요청',evidence:10},
      {id:2,situation:'승인, 담당자 있음',action:'생성 후 담당자에게 메일 요청',evidence:10},
      {id:3,situation:'미승인, 담당자 없음',action:'갱신 후 로그 기록',evidence:7},
      {id:4,situation:'승인, 담당자 없음',action:'레코드 생성 후 갱신',evidence:8}
    ].reverse()});
const names=JSON.parse(response).routes.sort((a,b)=>a.id-b.id).map(r=>r.situation+' → '+r.action);
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FK_BROWSER});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:412,height:950},deviceScaleFactor:1.5});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(3500);
    await page.setContent('<style>body{margin:0}main{height:100vh}</style><main></main>');
    await page.evaluate(()=>{window.chrome??={};window.chrome.runtime={getURL:()=>"data:,"};});
    const html=fs.readFileSync(path.join(root,'sidepanel.html'),'utf8');
    for(const [,file] of html.matchAll(/<script src="([^"]+)"/g))
      if(/^(shortcuts|loading|review-|verification-|flow-review|lucide-icons|flow-map|diagram-review|panel-style)/.test(file))
        await page.addScriptTag({path:path.join(root,file)});
    // An editable or stale designer must never be opened by map analysis.
    // In read-only mode only structured comparison categories may leave it.
    const observed=await page.evaluate(async()=>{
      const studio=document.createElement('div');
      studio.innerHTML='<div class="componentInstance instance-type-flowlogic" id="if_actionUiUId">'+
        '<a class="textOpener" href="#" aria-label="Expand Action 35 - Else If: private">Open</a></div>';
      document.body.append(studio);
      const card=studio.firstElementChild,header=card.firstElementChild;
      let clicks=0;
      header.onclick=e=>{
        clicks++;e.preventDefault();
        const open=card.classList.toggle('active');
        header.ariaLabel=(open?'Collapse':'Expand')+' Action 35 - Else If: private';
        if(!open){card.lastElementChild.remove();return;}
        card.insertAdjacentHTML('beforeend','<div><input id="condition_name" readonly value="private">'+
          '<div class="condition_builder_row"><div class="colfield datapill">'+
          '<input class="delete_pill" aria-label="Delete pill: 28 - private➛User exists"></div>'+
          '<select disabled class="dropdown"><option>=</option></select>'+
          '<select disabled id="condition"><option value="false">False</option></select></div></div>');
      };
      const read=(url=location.href,number=35)=>flokyFlowMap.readStudioConditions(url,[{id:'if',number}]);
      await read();
      studio.insertAdjacentHTML('afterbegin','<span class="read-only-text">Read-only</span>');
      await read('stale');await read(location.href,36);
      const untouched=clicks===0;
      const conditions=await read();
      const restored=!card.classList.contains('active');
      studio.remove();
      return {untouched,conditions:conditions.map(({id,expression})=>({id,source:expression[0].source,field:expression[0].fieldLabel})),restored,clicks};
    });
    assert.deepEqual(observed,{untouched:true,conditions:[{id:'if',source:28,field:'User exists'}],
      restored:true,clicks:2});
    const checks=await page.evaluate(async()=>{
      const host=document.createElement('div');
      document.body.append(host);
      host.innerHTML='<span class="read-only-text">Published</span><div class="componentInstance instance-type-action active" id="op_actionUiUId">'+
        '<a class="textOpener" href="#" aria-label="Collapse Action 19 - Scope - Look Up Records">Open</a>'+
        '<div class="form-element table_name element-disabled"><div class="select2-container">Work [u_work]</div></div>'+
        '<now-predicate-builder></now-predicate-builder></div>';
      const wrapper=host.querySelector('now-predicate-builder').attachShadow({mode:'open'});
      for(const field of ['u_retired','u_current']){
        const row=document.createElement('now-condition-builder-row');wrapper.append(row);
        const inner=row.attachShadow({mode:'open'});
        inner.innerHTML='<input aria-label="Field" readonly value="'+field+'"><sn-widget></sn-widget>';
        const nested=inner.querySelector('sn-widget').attachShadow({mode:'open'});
        if(field==='u_retired')setTimeout(()=>nested.innerHTML='<div role="alert">Field does not exist on table.</div>',130);
      }
      const facts=await flokyFlowMap.readStudioConditions(location.href,[{id:'op',number:19,predicate:true}]);
      host.remove();
      return facts[0]?.columns;
    });
    assert.deepEqual(checks,[{table:'u_work',field:'u_retired',missing:true},{table:'u_work',field:'u_current',missing:false}]);
    console.log('PASS delayed nested Studio field warning stays on the correct predicate');
    const studioFacts=await page.evaluate(async()=>{
      const host=document.createElement('div');
      host.innerHTML='<span class="read-only-text">Read-only</span>';
      document.body.append(host);
      function card(id,number,label,body,extra=''){
        const el=document.createElement('div');
        el.id=id+'_actionUiUId';el.className='componentInstance instance-type-flowlogic '+extra;
        const header=document.createElement('a');
        const title=' Action '+number+' - '+label;
        header.href='#';header.className='textOpener';header.innerText=label;header.ariaLabel='Expand'+title;
        header.onclick=()=>{
          const active=el.classList.toggle('active');header.ariaLabel=(active?'Collapse':'Expand')+title;
          if(active)el.insertAdjacentHTML('beforeend','<form>'+body+'</form>');
          else el.lastElementChild.remove();
        };
        el.append(header);host.append(el);
      }
      const ref=text=>'<input class="delete_pill" aria-label="Delete pill: '+text+'">';
      const write=(name,input)=>'<div class="two-column-item-row"><div class="cell-name">'+name+'</div>'+
        '<div class="cell-data"><div class="form-element boolean element-disabled">'+input+'</div></div></div>';
      card('set',3,'Set Flow Variables',write('custom_stop','<input type="checkbox" disabled>')+
        write('ready',ref('2 - Private Action➛Private Output'))+
        write('feature','<input class="inline-script-disabled-input" readonly value="private script"><input type="checkbox" disabled>'));
      const term=text=>'<div class="condition_builder_row condition-row"><div class="colfield datapill">'+
        ref(text)+'</div><select disabled class="dropdown"><option>=</option></select>'+
        '<select disabled id="condition"><option></option><option selected>true</option><option>false</option></select></div>';
      card('loop',1,'Do the following until','','sandwich-top');
      card('loop',1,'Do the following until',term('Flow Variables➛Custom Stop')+
        '<div class="condition_builder_row condition-set-header">OR</div>'+term('Flow Variables➛Ready'),'sandwich-bottom');
      card('if',4,'If: Private check','<input readonly id="condition_name">'+term('2 - Private Action➛Private Output'));
      card('entry',5,'If: any','<input readonly id="condition_name">'+
        term('Trigger - Event➛Source Record➛Region').replace('<option selected>true</option><option>false</option>',
          '<option selected value="east">East</option><option value="west">West</option>'));
      const result=await flokyFlowMap.readStudioConditions(location.href,[
        {id:'set',number:3,assign:true},{id:'loop',number:1,loop:true},{id:'if',number:4},{id:'entry',number:5}]);
      host.remove();
      return result;
    });
    assert.equal(studioFacts.length,4);
    const [set,footer,guard]=studioFacts;
    assert.equal(set.writes[0].value,false);
    assert.equal(set.writes[2].runtime,true);
    assert.ok(!('value' in set.writes[2]));
    const entry=studioFacts[3].expression[0];
    assert.equal(entry.source,'trigger');
    assert.equal(entry.fieldLabel,'Region');
    assert.equal(entry.valueLabel,'East');
    assert.equal(entry.type,'choice');
    assert.equal(set.writes[0].name,footer.expression[0].output);
    assert.equal(set.writes[1].name,footer.expression[1].output);
    assert.equal(set.writes[1].ref.output,guard.expression[0].output);
    assert.equal(guard.expression[0].type,'boolean');
    assert.deepEqual(footer.expression.map(t=>t.join),['^NQ','^NQ']);
    assert.doesNotMatch(JSON.stringify(studioFacts,(k,v)=>k==='fieldLabel'?undefined:v),/custom_stop|private|ready/i);
    const locale=JSON.parse(fs.readFileSync(path.join(root,'_locales/ko/messages.json')));
    await page.evaluate(({tree,saved,response,locale,css})=>{
      window.chrome.i18n={getUILanguage:()=>'ko'};
      const ui=document.querySelector('main').attachShadow({mode:'open'});
      ui.innerHTML='<style>'+flokyPanelStyle+css+':host{display:flex;position:static;height:100dvh;--fk-ui-font:system-ui}</style>'+
        '<div id="panel-content" style="flex:1;display:flex;min-width:0;flex-direction:column"><button id="fk-flow-review" hidden></button>'+
        '<div id="fk-diagram"><div class="fk-explorer-tools"></div></div></div>';
      const element=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
      const button=(text,click)=>{const b=element('button',text);b.onclick=click;return b;};
      const msg=(k,v)=>locale[k].message.replace(/\$(\d)/g,(_,i)=>[v].flat()[i-1]??'');
      const data=window.sample={reads:0,sends:0,saved,response};
      data.jumps=[];
      for(const node of tree.slice(1)){
        for(const suffix of ['','-open']){
          const card=element('button');
          card.id=node.id+suffix;card.hidden=true;
          ui.querySelector('#fk-diagram').append(card);
        }
      }
      const review=flokyDiagramReview(ui,{element,button,msg,readSaved:async()=>{
          if(++data.reads===1)await new Promise(resolve=>data.finishRead=resolve);
          return structuredClone(saved);
        },
        readConditions:async(targets,signal,context,fields)=>{
          data.automatic=(data.automatic||0)+1;
          data.context=context.length;
          return {facts:[],checks:[]};
        },
        interpretGoal:async(text,signal,kind)=>{
          if(kind!=='map'||text.includes('private'))throw Error('unexpected payload');
          data.sends++;
          return data.wait?new Promise(resolve=>{data.resolve=resolve;data.signal=signal;}):data.response;
        },trace(){},switchView(){},navigate(node,options){data.jumps.push([node.id,options]);}});
      data.review=review;
      review.update('sample',ui.querySelector('.fk-explorer-tools'),tree);
      ui.getElementById('fk-flow-review').click();
    },{tree,saved,response,locale,css:['diagram.css','flow-map.css'].map(file=>fs.readFileSync(path.join(root,file),'utf8')).join('\n')});
    const find=s=>page.locator('.fk-review '+s);
    const capture=async name=>{
      if(process.env.FK_MAP_CAPTURE)await page.screenshot({path:path.join(process.env.FK_MAP_CAPTURE,name+'.png')});
    };
    const mark=find('.fk-review-bar [role=status] svg.fl-ribbon');
    await mark.waitFor();
    assert.equal(await mark.getAttribute('aria-hidden'),'true');
    assert.equal(await mark.evaluate(n=>getComputedStyle(n).pointerEvents),'none');
    assert(await mark.evaluate(n=>n.getAnimations({subtree:true}).length>0));
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await mark.evaluate(n=>n.getAnimations({subtree:true}).length),0);
    for(const width of [320,412]){
      await page.setViewportSize({width,height:width===320?450:950});
      assert(await mark.evaluate(n=>{
        const r=n.getBoundingClientRect(),parent=n.closest('.fk-review').getBoundingClientRect();
        return Math.abs(r.left+r.right-parent.left-parent.right)<2 && r.width<=parent.width && r.bottom<=parent.bottom;
      }));
    }
    await capture('reading');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>sample.finishRead());
    await find('.fm-codex').waitFor();
    assert.equal(await find('.fk-pulse').count(),0);
    await find('.fm-codex').evaluate(el=>el.blur());
    await capture('local');
    assert.equal(await find('.fm-privacy').isVisible(),false);
    await find('.fm-codex').click();
    assert.ok(await find('.fm-privacy').isVisible());
    assert.equal(await page.evaluate(()=>sample.sends),0);
    assert.deepEqual(await page.evaluate(()=>[sample.automatic,sample.context]),[1,10]);
    assert.equal(await find('.fm-step').count(),10);
    assert.equal(await find('.fm-path option').count(),4);
    assert.equal(new Set(await find('.fm-path option').allTextContents()).size,4);
    assert.match(await find('.fm-choice').innerText(),/승인되지 않음.*담당자 메일/);
    await find('.fm-path').selectOption('2');
    await find('.fm-ai').click();
    await find('.fm-summary').filter({hasText:'Codex'}).waitFor({state:'attached'});
    assert.equal(await find('.fm-summary').isVisible(),false);
    assert.deepEqual(await find('.fm-path option').allTextContents(),names);
    assert.equal(await find('.fm-choice').innerText(),names[2]);
    assert.match(await find('.fm-path').getAttribute('title'),/Codex.*근거 #[0-9]+/);
    assert.equal(await page.evaluate(()=>sample.sends),1);
    await find('.fm-path').selectOption('0');
    assert.equal(await find('.fm-step').count(),10);
    assert.equal(await find('.fm-meaning').count(),3);
    await find('.fm-codex').evaluate(el=>el.blur());
    assert.equal(await find('.fm-group[open],.fm-tools[open]').count(),0);
    assert.equal(await find('.fm-step:visible').count(),0);
    assert.equal(await find('.fm-preview:visible').count(),2);
    assert.equal(await find('.fm-head .fm-count:visible').count(),2);
    await page.setViewportSize({width:390,height:768});
    const bounds=await find('.fm-terminal').last().boundingBox();
    assert.ok(bounds.y+bounds.height<768);
    await capture('overview');
    const approvalGroup=find('.fm-group').filter({has:page.locator('.fm-step-row>.fm-num').filter({hasText:/^#3$/})});
    const approvalHead=approvalGroup.locator('.fm-head');
    await approvalHead.locator('.fm-range .fm-num').last().click();
    const selectedStep=find('.fm-step-row>.fm-num[aria-current=step]');
    assert.equal(await selectedStep.count(),1);
    assert.equal(await selectedStep.innerText(),await approvalHead.locator('.fm-range .fm-num').last().innerText());
    assert(await selectedStep.evaluate(n=>n.matches(':focus')&&n.closest('details').open));
    await approvalHead.click();
    await find('.fm-preview [data-arm=false]').first().locator('..').locator('.fm-num').click();
    assert(await selectedStep.evaluate(n=>n.matches(':focus')&&n.closest('details').open));
    await selectedStep.evaluate(n=>n.closest('details').open=false);
    await find('.fm-path').selectOption('0');
    assert.ok(await find('.fm-codex').isVisible());
    await page.locator('main').evaluate(host=>{host.dataset.diagramScheme=host.dataset.scheme='dark';});
    assert.ok(await find('.fm-preview button:visible').first().evaluate(node=>{
      const style=getComputedStyle(node);
      const ctx=document.createElement('canvas').getContext('2d');
      const red=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[0];};
      return red(style.backgroundColor)<100&&red(style.color)>200;
    }));
    assert.ok(await find('.fm-play').evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el).backgroundColor));
    await capture('dark');
    await page.locator('main').evaluate(host=>{delete host.dataset.diagramScheme;delete host.dataset.scheme;});
    await page.setViewportSize({width:300,height:680});
    await capture('compact');
    assert.ok(await page.locator('.fk-review').evaluate(n=>n.scrollWidth<=n.clientWidth));
    await page.setViewportSize({width:390,height:826});
    await approvalHead.press('Enter');
    assert.equal(await find('.fm-step:visible').count(),await approvalGroup.locator('.fm-step').count());
    assert.equal(await find('.fm-meaning:visible').count(),0);
    await find('.fm-step-row>.fm-num').nth(2).press('Enter');
    assert.equal(await find('.fm-meaning:visible').count(),0);
    await find('.fm-step').nth(2).click();
    assert.equal(await find('.fm-meaning:visible').count(),1);
    assert.match(await find('.fm-structure:visible').allInnerTexts().then(lines=>lines.join(' ')),/분기 후 합류\s*#8/);
    assert.match(await find('.fm-structure:visible').allInnerTexts().then(lines=>lines.join(' ')),/참조 단계\s*#2/);
    await find('.fm-step').nth(2).press('Escape');
    assert.equal(await find('.fm-meaning:visible').count(),0);
    await approvalHead.click();
    await find('.fm-tools>summary').click();
    assert.equal(await find('[data-task]:visible').count(),5);
    await find('.fm-tools>summary').click();
    await find('.fm-codex').click();
    assert.ok(await find('.fm-summary').isVisible());
    await find('.fm-codex').click();
    await find('.fm-preview [data-arm=false]:visible').first().click();
    assert.match(await find('[data-play=now]').innerText(),/#3/);
    await find('.fm-caption .fm-num').click();
    assert.deepEqual(await page.evaluate(()=>sample.jumps),['card-log','card-other','card-accepted','card-accepted','card-accepted']
      .map(id=>[id,{open:true,keepList:true}]));
    assert.ok(await find('.fm-codex').isVisible());
    await find('.fm-step').nth(4).click();
    await page.mouse.move(0,0);
    await page.waitForTimeout(450);
    await capture('branch');
    await find('.fm-step').nth(4).click();
    await approvalHead.click();
    await find('.fm-alert').click();
    await find('.fk-review-pair button:last-child').filter({hasText:'경로 보기'}).first().click();
    assert.match(await find('[data-play=now]').innerText(),/#8/);
    await page.mouse.move(0,0);
    await page.waitForTimeout(500);
    await capture('path');
    await find('.fm-prev').click();
    assert.match(await find('[data-play=now]').innerText(),/#7/);
    assert.equal(await page.evaluate(()=>sample.jumps.at(-1)[0]),'card-log');
    await find('.fm-replay').click();
    assert.match(await find('[data-play=now]').innerText(),/#1/);
    await find('.fm-play').click();
    await find('.fm-speed').selectOption('4');
    await find('.fm-play').click();
    await find('.fm-play').click();
    await find('.fm-path').selectOption('1');
    assert.equal(await find('[data-play=now]').count(),0);
    await page.evaluate(()=>sample.jumps.length=0);
    await find('.fm-play').click();
    await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.fm-entry[data-play=now]')?.innerText.includes('#2'));
    await find('.fm-play').click();
    assert.deepEqual(await page.evaluate(()=>sample.jumps),['card-lookup','card-ask']
      .map(id=>[id,{open:true,keepList:true}]));
    await find('[data-arm=true]:visible').first().click();
    assert.match(await find('[data-play=now]').innerText(),/#3/);
    await find('[data-arm=false]:visible').first().click();
    assert.equal(await find('.fm-path option:checked').innerText(),names[0]);
    await find('.fm-head').last().click();
    await find('[data-arm=false]:visible').last().click();
    assert.equal(await find('.fm-path option:checked').innerText(),names[2]);
    await find('[data-arm=false]:visible').first().click();
    await find('[data-arm=false]:visible').first().evaluate(el=>el.blur());

    await page.setViewportSize({width:300,height:680});
    assert.ok(await page.locator('.fk-review').evaluate(n=>n.scrollWidth<=n.clientWidth));
    // Sample real animation positions rather than depending on screenshot timing.
    const sampleWire=async locator=>locator.evaluate(button=>{
      button.click();
      const root=button.getRootNode(),dot=root.querySelector('.fm-dot');
      const animation=dot.getAnimations()[0];
      animation.pause();
      const host=dot.parentElement,box=host.getBoundingClientRect();
      const target=host.querySelector('[aria-pressed=true]')?.getBoundingClientRect();
      const points=[0,.32,.5,.65,.999].map(fraction=>{
        animation.currentTime=animation.effect.getTiming().duration*fraction;
        const r=dot.getBoundingClientRect();
        return {x:r.left+r.width/2-box.left,y:r.top+r.height/2-box.top,opacity:+getComputedStyle(dot).opacity};
      });
      return {points,cx:box.width/2,height:box.height,tx:target&&target.left+target.width/2-box.left};
    });
    const land=async()=>{
      await find('.fm-dot').evaluate(dot=>dot.getAnimations()[0].finish());
      await find('.fm-dot').waitFor({state:'detached'});
      assert.equal(await find('[data-arriving]').count(),0);
    };
    await find('.fm-speed').selectOption('1');
    for(const side of ['true','false']){
      const {points,cx,tx}=await sampleWire(find('[data-arm='+side+']:visible').first());
      assert.ok(Math.abs(points[0].x-cx)<1&&points[0].y===0);
      assert.ok(points.slice(1,3).every(p=>Math.abs(p.y-6.5)<1&&p.opacity>.95),JSON.stringify(points));
      assert.ok(side==='true'?tx<points[2].x&&points[2].x<cx:tx>points[2].x&&points[2].x>cx);
      assert.ok(Math.abs(points.at(-1).x-tx)<1&&Math.abs(points.at(-1).y-16)<1,JSON.stringify({points,cx,tx}));
      if(side==='false'){
        await page.setViewportSize({width:390,height:820});
        assert.ok(await find('.fm-dot').evaluate(dot=>{
          const box=dot.parentElement.querySelector('[aria-pressed=true]').getBoundingClientRect();
          const r=dot.getBoundingClientRect();
          return Math.abs(r.left+r.width/2-box.left-box.width/2)<1;
        }));
      }
      await land();
      await find('.fm-next').click();
      assert.match(await find('[data-play=now]').innerText(),side==='true'?/#4/:/#5/);
      assert.equal(await find('.fm-dot,.fm-trace').count(),0);
      assert.ok(await find('[data-play=now]').evaluate(row=>getComputedStyle(row).boxShadow!=='none'));
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await find('.fm-prev').click();
    assert.equal(await find('.fm-dot').count(),0);
    assert.equal(await find('[data-play=now] [aria-pressed=true]').count(),1);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await find('.fm-path').selectOption('0');
    for(const step of [1,2,3,5,6,7,8]){
      if(await find('.fm-step-row>.fm-num').nth(step-1).evaluate(btn=>btn.closest('.fm-group').querySelector('.fm-step-row>.fm-num')===btn)){
        const {points,cx,height}=await sampleWire(find('.fm-next'));
        assert.ok(points.every(p=>Math.abs(p.x-cx)<1&&p.y>height&&p.y<=height+22),JSON.stringify(points));
        assert.equal(await find('.fm-block[data-arriving]').count(),1);
        await land();
      }else await find('.fm-next').click();
      assert.match(await find('[data-play=now]').innerText(),new RegExp('#'+step));
      if(step!==3)assert.equal(await find('.fm-dot').count(),0);
    }
    await find('.fm-speed').selectOption('4');
    await find('.fm-play').click();
    await find('.fm-terminal[data-finished]:not([data-arriving])').waitFor();
    assert.equal(await find('.fm-dot,.fm-trace,[data-current],[data-play=now]').count(),0);
    console.log('PASS connector-only dots, arrival highlights, resize, cancellation and reduced motion');
    await find('.fm-codex').click();
    await page.evaluate(()=>sample.response='{}');
    await find('.fm-ai').click();
    await find('.fm-notice').filter({hasText:'응답'}).waitFor();
    assert.equal(await find('.fm-notice .fk-pulse').count(),0);
    assert.deepEqual(await find('.fm-path option').allTextContents(),names);
    await page.evaluate(()=>sample.wait=true);
    await find('.fm-ai').click();
    await find('.fm-notice .fk-pulse').waitFor();
    await page.evaluate(()=>sample.saved.steps[7].inputs[1].state='state=rejected');
    await find('.fm-refresh').click();
    assert.ok(await page.evaluate(()=>{sample.resolve('{}');return sample.signal.aborted&&sample.reads===2;}));
    assert.equal(await find('.fm-meaning').count(),0);
    assert.match(await find('.fm-choice').innerText(),/승인되지 않음.*담당자 메일/);
    assert.match(await find('.fm-delta').innerText(),/추가 0개 · 사라짐 1개/);
    const loop=sample.approvalLoop();
    loop.saved.trigger=null;
    loop.tree[0].name='Service Catalog';
    await page.evaluate(({tree,saved})=>{
      const ui=document.querySelector('main').shadowRoot;
      Object.assign(sample.saved,saved);
      sample.review.update('loop',ui.querySelector('.fk-explorer-tools'),tree);
      ui.getElementById('fk-flow-review').click();
    },{tree:loop.tree,saved:loop.saved});
    await find('.fm-codex').waitFor();
    assert.equal(await find('.fm-step').count(),40);
    assert.ok(await find('.fm-group').count()>1);
    assert.deepEqual(await find('.fm-step-row>.fm-num').allTextContents(),Array.from({length:40},(_,i)=>'#'+(i+1)));
    assert.ok(await find('.fm-structure').filter({hasText:'공개 구조'}).count()>0);
    assert.ok(await find('.fm-group').evaluateAll(groups=>groups.every(g=>g.querySelectorAll('.fm-step').length<=8)));
    assert.match(await find('.fm-terminal').first().innerText(),/Service Catalog · 저장된 트리거 미확인/);
    assert.equal(await find('.fm-player').isVisible(),false);
    assert.equal(await find('.fm-path option').count(),0);
    await find('.fm-pending').click();
    assert.match(await find('.fm-choice').innerText(),/가정 포함/);
    assert.match(await find('.fm-choice').innerText(),/#3 · 거짓/);
    const captions=await find('.fm-path option').allTextContents();
    assert.ok(captions.some(s=>s.includes('#5 흐름 종료')));
    const deep=captions.findIndex(s=>s.includes('#40 흐름 종료'));
    assert.ok(deep>=0);
    await page.setViewportSize({width:320,height:450});
    await find('.fm-path').selectOption(String(deep));
    await find('.fm-play').click();
    await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.fm-entry[data-play=now]')?.innerText.includes('#2'));
    await find('.fm-play').click();
    assert.ok(await find('.fm-next').isEnabled());
    await page.emulateMedia({reducedMotion:'reduce'});
    const checkRow=async(playing=false)=>{
      const [focused,top,bottom,number]=await selectedStep.evaluate((n,playing)=>{
        const pane=n.closest('.fk-review'),row=n.parentNode.getBoundingClientRect();
        return [(playing?pane.querySelector('.fm-play'):n).matches(':focus'),row.top-pane.querySelector('.fm-player').getBoundingClientRect().bottom,
          pane.getBoundingClientRect().bottom-row.bottom,n.textContent];
      },playing);
      assert.ok(focused&&top>=-1&&bottom>=-1,JSON.stringify({focused,top,bottom,number}));
    };
    await checkRow();
    const mod=await page.evaluate(()=>/mac/i.test(navigator.platform)?'Meta':'Control');
    await selectedStep.press(mod+'+ArrowDown');
    assert.equal(await selectedStep.innerText(),'#3');
    await selectedStep.press(mod+'+ArrowUp');
    assert.equal(await selectedStep.innerText(),'#2');
    await selectedStep.press('Space');
    await checkRow(true);
    await page.keyboard.press('Space');
    await checkRow();
    for(let i=0;i<40&&await find('.fm-next').isEnabled();i++){
      await selectedStep.press('ArrowDown');
      await checkRow();
    }
    assert.match(await find('[data-play=now]').innerText(),/#40/);
    assert.equal(await find('[data-play=done]>.fm-step-row>.fm-num').filter({hasText:/^#20$/}).count(),1);
    console.log('PASS 40-step flow, variable assignment, early exit and approval branch');
    assert.deepEqual(errors,[]);
    console.log('PASS overview, confirmed projection, route controls, issue replay, narrow panel, stale response');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
