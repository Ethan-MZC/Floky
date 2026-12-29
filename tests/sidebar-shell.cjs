// Real toolbar activation against offline, unrelated and simulated Studio pages.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.FK_PLAYWRIGHT||'playwright');
const extension=process.env.FK_EXTENSION||path.resolve(__dirname,'../extension');
const capture=process.env.FK_MAP_CAPTURE;
(async()=>{
  const ctx=await chromium.launchPersistentContext('',{channel:'chromium',executablePath:process.env.FK_BROWSER,
    headless:true,args:['--enable-unsafe-extension-debugging'],ignoreDefaultArgs:['--disable-extensions']});
  try{
    const dev=await ctx.browser().newBrowserCDPSession();
    const {id}=await dev.send('Extensions.loadUnpacked',{path:extension});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    await worker.evaluate(()=>chrome.storage.local.get(null));
    const page=await ctx.newPage();
    await ctx.route('https://**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Floky test</title><main></main>'}));
    const wait=async check=>{
      for(let i=0;i<80;i++){const ok=await check();if(ok)return ok;await page.waitForTimeout(100);}
      throw Error('Timeout '+check);
    };
    const targets=async()=> (await dev.send('Target.getTargets')).targetInfos;
    const current=async()=> (await targets()).find(t=>t.url.startsWith('chrome-extension://'+id+'/sidepanel.html?'));
    const launch=async()=>{
      const {targetInfos}=await dev.send('Target.getTargets',{filter:[{type:'tab'}]});
      await dev.send('Extensions.triggerAction',{id,targetId:targetInfos.find(t=>t.url===page.url()).targetId});
      try {await wait(current);}catch(e){
        console.log(await ctx.serviceWorkers()[0]?.evaluate(async()=>{
          const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
          const tabId=tab.id;
          return [tab.url,await chrome.sidePanel.getOptions({tabId}),await chrome.action.getTitle({tabId}),await chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']})];
        }));throw e;
      }
    };
    const panel=expression=>inSidePanel('(()=>{const root=document.querySelector("main")?.shadowRoot;return root&&('+expression+')})()');
    const screenshot=async (name,width=400)=>{
      if(!capture)return;
      await inSidePanel(async send=>{
        await send('Emulation.setDeviceMetricsOverride',{width,height:700,deviceScaleFactor:1,mobile:false});
        await page.waitForTimeout(300);
        const result=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
        fs.writeFileSync(path.join(capture,name+'.png'),Buffer.from(result.data,'base64'));
      });
    };
    await page.goto('https://example.test/');
    await launch();
    await wait(()=>panel("root.querySelector('.fk-empty-state h2')?.textContent.includes('PDI')"));
    assert.equal(await page.locator('[data-flowkeys-panel]').count(),0);
    assert.equal(await panel("root.querySelectorAll('header button:disabled').length"),5);
    await screenshot('pdi');
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    await page.goto('https://dev-test.service-now.com/now/workflow-studio/home');
    await launch();
    await wait(()=>panel("root.querySelector('.fk-empty-state h2')?.textContent.includes('Flow')"));
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    await worker.evaluate(()=>chrome.storage.local.set({'floky.panelLayout':'sidebar'}));
    await page.goto('https://dev-test.service-now.com/now/workflow-studio/builder/flow/00000000000000000000000000000099');
    await page.evaluate(()=>{
      document.title='Access request';
      document.body.innerHTML='<main id="app-floweditor"><section class="trigger-section"><article data-step-id="1" aria-label="1. Service Catalog" tabindex="0">Service Catalog<button role="combobox" aria-label="Priority">Priority</button><button role="combobox" aria-label="Assigned to">Assignee</button></article></section><section class="actionContainer"><button aria-label="Add an action after Service Catalog">+</button><article data-step-id="2" tabindex="0">Create Catalog Task<input aria-label="Short description"></article></section></main>';
    });
    await launch();
    await wait(()=>panel("!!root.querySelector('.fk-field-tools:not([hidden]) [data-tool=field]:enabled')"));
    assert.deepEqual(await panel("Array.from(root.querySelectorAll('header button'),b=>b.querySelector('svg').dataset.lucide)"),
      ['settings','app-window','workflow','list-checks','chart-no-axes-column','x']);
    assert.equal(await panel("root.querySelectorAll('#fk-chat,.chat-view,.chat-compose,.chat-log').length"),0);
    await screenshot('sidebar');
    // The same extension target, with a deterministic Table API and no live browser account.
    const key=n=>n.toString(16).padStart(32,'0'),calls=[];
    const base={sys_created_on:'2026-01-01 00:00:00',active:'true',closed_at:'',state:'1'};
    const admin=[{user:key(90),'role.name':'admin',state:'active'}],access=[];
    const data={
      sys_user_has_role:[],
      sc_cat_item:[],sys_flow_context:[],sysapproval_approver:[],metric_instance:[],sys_dictionary:[],sys_dictionary_override:[],
      sc_request:[{sys_id:key(10),number:'REQ0001000'}],
      sc_req_item:[1,2,3].map(i=>({...base,sys_id:key(i),request:key(10),number:'RITM000100'+i,
        ...(i===2?{active:'false',state:'3',closed_at:'2026-01-01 00:04:00'}:{}),approval:i===3?'requested':'approved'})),
      sc_task:[1,2].map(i=>({...base,sys_id:key(i+3),number:'SCTASK000100'+i,request_item:key(i),
        assigned_to:'',assignment_group:key(30+i),...(i===2?{sys_mod_count:'0',sys_updated_on:base.sys_created_on}:{})})),
      sys_audit:[
        {sys_id:key(70),documentkey:key(4),tablename:'sc_task',fieldname:'assignment_group',record_checkpoint:'1',
          oldvalue:key(31),newvalue:key(32),sys_created_on:'2026-01-01 00:02:00'},
        {sys_id:key(71),documentkey:key(4),tablename:'sc_task',fieldname:'assignment_group',record_checkpoint:'2',
          oldvalue:key(32),newvalue:key(31),sys_created_on:'2026-01-01 00:05:00'},
        {sys_id:key(72),documentkey:key(3),tablename:'sc_req_item',fieldname:'approval',record_checkpoint:'1',
          oldvalue:'not requested',newvalue:'requested',sys_created_on:'2026-01-03 00:05:00'}
      ],task_sla:[{sys_id:key(24),task:key(4),stage:'in_progress',has_breached:'true','sla.name':'Priority response',
        business_duration:'1970-01-02 01:05:04',business_pause_duration:'1970-01-01 02:00:00'}],
      sys_user_group:[{sys_id:key(31),name:'Incident Management'},{sys_id:key(32),name:'Access Operations'}]
    };
    await ctx.route('https://dev-test.service-now.com/api/now/**',async r=>{
      const table=new URL(r.request().url()).pathname.split('/').at(-1);
      if(!data[table]&&table!=='current_user')return r.fallback();
      assert.equal(r.request().method(),'GET');
      (['current_user','sys_user_has_role'].includes(table)?access:calls).push(table);
      await r.fulfill({json:{result:data[table]||{user_sys_id:key(90)}},headers:{Date:'Wed, 14 Jan 2026 10:00:00 GMT'}});
    });
    const ready=()=>wait(()=>panel("!root.getElementById('fk-bottleneck-panel').hasAttribute('aria-busy')"));
    const toggleBottleneck=async()=>{
      await panel("root.getElementById('fk-bottleneck').click()");
      await ready();
    };
    await toggleBottleneck();
    assert.deepEqual(access,['current_user','sys_user_has_role']);
    assert.equal(await panel("root.querySelector('.bn-search').hidden && !root.querySelector('.bn-samples')"),true);
    assert.match(await panel("root.querySelector('.bn-warn').textContent"),/admin/);
    await panel("root.querySelector('.bn-primary').click()");
    assert.equal(calls.length,0);
    data.sys_user_has_role=admin;
    await panel("root.querySelector('.bn-retry').click()");
    await ready();
    assert.equal(await panel("root.querySelector('.bn-search').hidden"),false);
    assert.equal(await panel("root.getElementById('panel-content').hidden"),true);
    assert.equal(calls.length,0);
    await panel("(()=>{const f=root.querySelectorAll('.bn-code-row input')[3];f.value='4';f.dispatchEvent(new Event('input'));root.querySelector('.bn-primary').click()})()");
    assert.equal(await panel("root.querySelector('.bn-codes').open && !!root.querySelector('.bn-status .bn-warn')"),true);
    assert.equal(calls.length,0);
    await panel("root.querySelector('.bn-code-reset').click()");
    assert.equal(await panel("root.querySelectorAll('.bn-code-row input')[3].value"),'3');
    await panel("(root.querySelector('#bn-reference').value='REQ0001000',root.querySelector('.bn-primary').click())");
    await wait(()=>panel("!!root.querySelector('.bn-case')"));
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),3);
    assert.equal(await panel("root.querySelector('.bn-number').textContent"),'RITM0001001');
    assert.equal(await panel("root.querySelector('.bn-sla').textContent.includes('1 / 1')"),true);
    await screenshot('bottleneck');
    const initial=calls.length;
    const impactTab=k=>panel("root.querySelector('[data-impact="+k+"]').click()");
    await panel("root.querySelector('.bn-impact summary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-iv-lead')"));
    assert.equal(await panel("root.querySelector('.bn-iv-lead strong').textContent"),'Incident Management');
    const estimate=await panel("root.querySelector('.bn-iv-forecast').textContent");
    await panel("(()=>{const f=root.querySelector('.bn-iv-lead select');f.value='50';f.dispatchEvent(new Event('change'))})()");
    assert.notEqual(await panel("root.querySelector('.bn-iv-forecast').textContent"),estimate);
    await panel("root.querySelector('.bn-impact').scrollIntoView({block:'start'})");
    await screenshot('bottleneck-priority');
    assert.ok(await panel("root.querySelectorAll('.bn-contribution time[datetime]').length>=2"));
    assert.equal(await panel("Array.from(root.querySelectorAll('.bn-contribution time')).every(e=>e.title&&e.hasAttribute('aria-label'))"),true);
    await panel("root.querySelector('.bn-gap-jump').click()");
    assert.ok(await panel("root.querySelector('[data-impact=gaps]').getAttribute('aria-pressed')==='true'"));
    await panel("(()=>{const f=root.querySelector('.bn-iv-basis');f.value='all';f.dispatchEvent(new Event('change'))})()");
    assert.ok(await panel("!!root.querySelector('[data-gap=beforeApproval]')"));
    await panel("root.querySelector('.bn-gap-groups summary').click()");
    assert.match(await panel("root.querySelector('.bn-gap-groups').textContent"),/Access Operations/);
    await panel("root.querySelector('[data-gap=task] summary').click()");
    await wait(()=>panel("!!root.querySelector('[data-gap=task] .bn-link')"));
    assert.match(await panel("root.querySelector('[data-gap=task]').textContent"),/SCTASK0001001/);
    assert.doesNotMatch(await panel("root.querySelector('.bn-iv-body').textContent"),/undefined|NaN/);
    await panel("root.querySelector('.bn-impact').scrollIntoView({block:'start'})");
    await screenshot('bottleneck-gaps');
    await panel("root.querySelector('.bn-assignment-jump').click()");
    await wait(()=>panel("!!root.querySelector('.bn-proof')"));
    assert.equal(await panel("root.querySelector('.bn-assign-mode').value"),'gaps');
    await panel("(()=>{const f=root.querySelector('.bn-assign-mode');f.value='all';f.dispatchEvent(new Event('change'))})()");
    await panel("root.querySelector('.bn-assignment summary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-assignment .bn-iv-example')"));
    assert.match(await panel("root.querySelector('.bn-assignment .bn-iv-example').textContent"),/SCTASK0001001/);
    assert.doesNotMatch(await panel("root.querySelector('.bn-iv-body').textContent"),/undefined|NaN/);
    await panel("root.querySelector('.bn-impact').scrollIntoView({block:'start'})");
    await screenshot('bottleneck-assignment');
    assert.ok(await panel("root.querySelectorAll('.bn-proof tbody th[scope=row]').length>=2"));
    assert.ok(await panel("root.querySelector('.bn-interval').textContent.includes('→')"));
    await panel("root.querySelector('.bn-explain summary').click()");
    assert.ok(await panel("root.querySelector('.bn-explain').open"));
    if(capture){
      await screenshot('bottleneck-narrow',320);
      assert.equal(await panel("[root.querySelector('.bn'),root.querySelector('.bn-proof'),root.querySelector('.bn-impact')].every(x=>x.scrollWidth<=x.clientWidth+1)"),true);
      await screenshot('bottleneck-wide',520);
    }
    await impactTab('groups');
    assert.equal(await panel("root.querySelectorAll('.bn-iv-row').length"),2);
    await panel("root.querySelector('.bn-iv-cases summary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-iv-example .bn-link')"));
    assert.match(await panel("root.querySelector('.bn-iv-example').textContent"),/SCTASK0001001/);
    await impactTab('approval');
    assert.match(await panel("root.querySelector('.bn-iv-body').textContent"),/%/);
    await impactTab('routes');
    await panel("root.querySelector('.bn-iv-route summary').click()");
    assert.match(await panel("root.querySelector('.bn-iv-route summary').textContent"),/Incident Management → Access Operations → Incident Management/);
    assert.match(await panel("root.querySelector('.bn-iv-route .bn-path').textContent"),/Access Operations/);
    assert.doesNotMatch(await panel("root.querySelector('.bn-impact').textContent"),/undefined|NaN/);
    await screenshot('bottleneck-routes');
    await panel("(()=>{const f=root.querySelector('.bn-impact select');f.value='closed';f.dispatchEvent(new Event('change'))})()");
    assert.equal(await panel("root.querySelectorAll('.bn-iv-route').length"),0);
    await panel("root.querySelector('.bn-impact summary').click()");
    assert.equal(calls.length,initial);
    console.log('PASS local time attribution, scenario, group evidence, approval, return path and filtering without additional reads');
    await panel("root.querySelector('.bn-work summary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-work-row')"));
    await panel("(()=>{const f=root.querySelector('.bn-work select');f.value='free';f.dispatchEvent(new Event('change'))})()");
    assert.match(await panel("root.querySelector('.bn-work-row').textContent"),/SCTASK/);
    await panel("root.querySelector('.bn-work-row').click()");
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),1);
    await panel("root.querySelector('.bn-clear').click()");
    await panel("root.querySelector('.bn-work summary').click()");
    await panel("root.querySelectorAll('.bn-stat')[1].click()");
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),1);
    await panel("root.querySelector('.bn-case summary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-timeline .bn-link')"));
    assert.equal(await panel("root.querySelector('.bn-timeline .bn-link').href"),
      'https://dev-test.service-now.com/sc_task.do?sys_id='+key(5));
    await screenshot('bottleneck-detail');
    await inSidePanel(async send=>{
      await send('Emulation.setDeviceMetricsOverride',{width:304,height:610,deviceScaleFactor:1,mobile:false});
    });
    assert.equal(await panel("root.querySelector('.bn').scrollWidth<=root.querySelector('.bn').clientWidth"),true);
    assert.equal(await panel("root.querySelector('header').scrollWidth<=root.querySelector('header').clientWidth"),true);
    await inSidePanel(async send=>{await send('Emulation.clearDeviceMetricsOverride');});
    await panel("root.querySelector('.bn-group').click()");
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),1);
    data.sys_audit.push({...data.sys_audit[2],documentkey:key(1),sys_id:key(73)});
    data.sc_req_item[0].approval='requested';
    await panel("root.querySelector('.bn-primary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-repeat-open')"));
    const beforeRepeat=calls.length;
    assert.match(await panel("root.querySelector('.bn-repeat-head').textContent"),/2 \/ 2/);
    await panel("root.querySelector('.bn-repeat').scrollIntoView({block:'start'})");
    await screenshot('bottleneck-repeats',360);
    await panel("root.querySelector('.bn-repeat-open').click()");
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),2);
    await panel("root.querySelectorAll('.bn-case summary').forEach(s=>s.click())");
    await wait(()=>panel("!!root.querySelector('.bn-native-sla')"));
    assert.match(await panel("root.querySelector('.bn-native-sla').textContent"),/25:05:04.*02:00:00/);
    assert.equal(calls.length,beforeRepeat);
    assert.ok(!calls.some(t=>t.startsWith('cmn_schedule')));
    data.sys_audit.pop();data.sc_req_item[0].approval='approved';
    console.log('PASS repeated delays, affected items and stored SLA counters without extra reads');
    data.sys_user_has_role=[];
    await panel("root.querySelector('.bn-primary').click()");
    await ready();
    assert.equal(await panel("root.querySelector('.bn-search').hidden && !!root.querySelector('.bn-retry')"),true);
    assert.equal(await panel("root.querySelectorAll('.bn-case,.bn-badge,.bn-samples').length"),0);
    assert.equal(calls.length,beforeRepeat);
    data.sys_user_has_role=admin;
    console.log('PASS admin-only preflight, retry, role loss and no business reads on denial');
    await toggleBottleneck();
    assert.equal(await panel("root.querySelector('.bn-results').childElementCount"),0);
    assert.equal(await panel("root.getElementById('panel-content').hidden"),false);
    await toggleBottleneck();
    await panel("(root.querySelector('#bn-reference').value='REQ0001000',root.querySelector('.bn-primary').click(),root.querySelector('.bn-status button').click())");
    await wait(()=>panel("!!root.querySelector('.bn-start')"));
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),0);
    await toggleBottleneck();
    console.log('PASS Bottleneck opt-in, native Table API fixture, ranking, original links, filters and reset');
    const flow=key(0x99);
    data.sc_cat_item.push({sys_id:key(50),flow_designer_flow:flow});
    data.sc_req_item.forEach(r=>r.cat_item=key(50));
    data.sc_task[0].short_description='Create access';
    data.sys_hub_flow=[{sys_id:flow,master_snapshot:key(53),latest_snapshot:key(54)}];
    data.sys_hub_action_instance_v2=[flow,key(53)].map((owner,i)=>({
      sys_id:key(60+i),flow:owner,ui_id:'2',order:'1',parent_ui_id:'',action_type:key(70),
      'action_type_parent.internal_name':'create_catalog_task',
      values:JSON.stringify([{name:'ah_short_description',value:'Create access'},{name:'ah_wait',value:'false'},
        {name:'ah_table_name',value:'sc_task'},{name:'ah_fields',value:''}])
    }));
    data.sys_hub_flow_logic_instance_v2=[];data.sys_hub_sub_flow_instance_v2=[];
    await toggleBottleneck();
    await panel("root.querySelector('.bn-samples').click()");
    await wait(()=>panel("!!root.querySelector('.bn-map')"));
    const scanned=calls.length;
    assert.equal(await panel("root.querySelector('.bn-bucket').dataset.tone"),'hint');
    await screenshot('bottleneck-step');
    await panel("root.querySelector('.bn-waits summary').click()");
    assert.equal(await panel("root.querySelector('.bn-wait-row').dataset.status"),'independent');
    assert.match(await panel("root.querySelector('.bn-wait-row').textContent"),/Wait = false/);
    await panel("root.querySelector('.bn-coverage summary').click()");
    assert.match(await panel("root.querySelector('.bn-coverage').textContent"),/1 \/ 1 Step/);
    await screenshot('bottleneck-coverage',320);
    await panel("root.querySelector('.bn-coverage summary').click()");
    await screenshot('bottleneck-waits',400);
    assert.equal(calls.length,scanned);
    await panel("root.querySelector('.bn-map').click()");
    await wait(()=>panel("!!root.querySelector('.bn-badge')"));
    assert.equal(await panel("root.querySelector('.bn-badge').dataset.tone"),'hint');
    assert.equal(await panel("root.querySelector('.bn-badge').dataset.wait"),'independent');
    await screenshot('bottleneck-diagram');
    await panel("root.querySelector('.bn-badge').click()");
    await ready();
    assert.equal(await panel("root.querySelectorAll('.bn-case').length"),1);
    assert.match(await panel("root.querySelector('.bn-reason').textContent"),/SCTASK0001001/);
    assert.equal(calls.length,scanned);
    await toggleBottleneck();
    assert.equal(await panel("root.querySelectorAll('.bn-badge').length"),0);
    data.sc_req_item=data.sc_req_item.slice(0,1);
    data.sc_req_item[0].flow_context=key(98);
    data.sc_task=data.sc_task.slice(0,1);
    data.sys_flow_context=[{sys_id:key(98),flow,source_record:key(1),source_table:'sc_req_item',
      snapshot:key(54),state:'COMPLETE',reporting:'FULL',is_test_run:'false'}];
    const typed=(table,id)=>({displayValue:id,value:{sys_id:id,table}});
    data[key(98)]={flowContext:{state:'COMPLETE',isTestRun:false,flowId:flow},flowReport:{
      operationsCore:{context:key(98)},actionOperationsReports:{[key(61)]:{
        operationsCore:{state:'COMPLETE',startTime:'2026-01-01T00:00:00Z',endTime:'2026-01-01T00:06:00Z'},
        operationsInput:{data:{ah_table_name:{value:'sc_task'},ah_requested_item:typed('sc_req_item',key(1))}},
        operationsOutput:{data:{'Catalog Task':typed('sc_task',key(4))}}
      }}}};
    await toggleBottleneck();
    await panel("root.querySelector('.bn-samples').click()");
    await wait(()=>panel("!!root.querySelector('.bn-inspect')"));
    assert.equal(calls.includes(key(98)),false);
    assert.match(await panel("root.querySelector('.bn-inspect').textContent"),/8 GET/);
    const beforeInspect=calls.length+access.length;
    await panel("root.querySelector('.bn-inspect').click()");
    await wait(()=>panel("!!root.querySelector('.bn-bucket[data-tone=task]')"));
    assert.equal(calls.length+access.length-beforeInspect,8);
    assert.equal(calls.filter(t=>t===key(98)).length,1);
    const afterDetail=calls.length;
    await panel("(()=>{const field=root.querySelectorAll('.bn-option select')[1];field.value='5';field.dispatchEvent(new Event('change'))})()");
    assert.equal(await panel("root.querySelectorAll('.bn-bucket[data-tone=hot]').length"),1);
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!!root.querySelector('.bn-badge[data-tone=hot]')"));
    await panel("root.querySelector('.bn-hide').click()");
    assert.equal(calls.length,afterDetail);
    assert.equal(await panel("root.querySelectorAll('.bn-badge').length"),0);
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!root.querySelector('#fk-diagram:not([hidden])')"));
    // Basic has no output ID. Only the started wait can be marked as observed.
    const savedActions=data.sys_hub_action_instance_v2,savedRun=data.sys_flow_context,savedReport=data[key(98)];
    data.sys_hub_action_instance_v2=savedActions.map(a=>({...a,order:'6',values:JSON.stringify([{name:'ah_wait',value:'true'}])}));
    const {DO_IN_PARALLEL,WAIT_FOR_A_DURATION}=await panel('globalThis.flokyReviewSchema.logic');
    data.sys_hub_flow_logic_instance_v2=[flow,key(53)].flatMap((owner,i)=>[
      ['1',DO_IN_PARALLEL,'parallel',''],['2',key(77),'left','parallel'],['2➛3',WAIT_FOR_A_DURATION,'a','left'],
      ['4',key(77),'right','parallel'],['4➛5',WAIT_FOR_A_DURATION,'b','right']
    ].map(([order,logic_definition,ui_id,parent_ui_id],j)=>({
      sys_id:key(200+10*i+j),flow:owner,order,logic_definition,ui_id,parent_ui_id
    })));
    data.sys_flow_context=[{...savedRun[0],reporting:'BASIC',state:'WAITING'}];
    data[key(98)]={flowContext:{state:'WAITING',isTestRun:false,flowId:flow},flowReport:{
      operationsCore:{context:key(98),state:'NOT_READY'},actionOperationsReports:{[key(61)]:{
        operationsCore:{state:'NOT_READY',startTime:'2026-01-01 00:00:00',runTime:'66'}
      }}}};
    await toggleBottleneck();
    await panel("root.querySelector('.bn-samples').click()");
    await wait(()=>panel("!!root.querySelector('.bn-inspect')"));
    const waits=await panel("Array.from(root.querySelectorAll('.bn-wait-row'),r=>[r.dataset.status,r.textContent])");
    assert.deepEqual(waits.map(r=>r[0]),['unknown','candidate','candidate','candidate']);
    assert.match(waits[1][1],/#1 .*#2 .*#3 /);
    assert.match(waits[2][1],/#1 .*#4 .*#5 /);
    assert.ok(waits.slice(1,3).every(r=>!r[1].includes('→')));
    await panel("root.querySelector('.bn-inspect').click()");
    await wait(()=>panel("!!root.querySelector('.bn-wait-row[data-status=observed]')"));
    assert.match(await panel("root.querySelector('.bn-wait-row[data-status=observed]').textContent"),/#6 .*NOT_READY/);
    await toggleBottleneck();
    data.sys_hub_action_instance_v2=savedActions;data.sys_flow_context=savedRun;data[key(98)]=savedReport;
    data.sys_hub_flow_logic_instance_v2=[];
    console.log('PASS Basic started wait, parallel paths and exact report GET budget');
    // Two independent RITMs with four long-running tasks. Only aggregate
    // buckets and design reads should be needed to find this location.
    data.sys_hub_trigger_instance_v2=[];
    const statsRoute='https://dev-test.service-now.com/api/now/stats/**';
    const period=async r=>{
      const u=new URL(r.request().url()),fields=u.searchParams.get('sysparm_group_by').split(',');
      const task=u.pathname.endsWith('/sc_task');
      const common={flow,state:'WAITING',source_table:'sc_req_item','flow_context.flow':flow,active:'true',
        approval:'approved','request_item.flow_context.flow':flow,short_description:'Create access',assignment_group:''};
      const parts=fields.includes('request_item')?[key(1),key(2)]:[null];
      await r.fulfill({json:{result:parts.map(request_item=>({stats:{count:String((task?4:2)/parts.length)},
        groupby_fields:fields.map(field=>({field,value:field==='request_item'?request_item:common[field]}))}))}});
    };
    await ctx.route(statsRoute,period);
    const firstRead=calls.length;
    await toggleBottleneck();
    await panel("root.querySelector('.bn-primary').click()");
    await wait(()=>panel("root.querySelectorAll('.bn-repeat-row').length===2"));
    assert.ok(await panel("Array.from(root.querySelectorAll('.bn-repeat-row')).every(e=>e.textContent.includes('2 RITM')&&e.textContent.includes('4 / 4'))"));
    assert.ok(!calls.slice(firstRead).some(t=>['sc_req_item','sc_task','sys_audit','task_sla'].includes(t)));
    await screenshot('bottleneck-period-repeats',360);
    await toggleBottleneck();
    await ctx.unroute(statsRoute,period);
    console.log('PASS distinct delayed items across the period before any task detail reads');
    const table='u_repair_order';
    data.sys_audit=[];
    data[table]=[{sys_id:key(110),number:'REPAIR0010007',state:'closed'}];
    data.sys_hub_trigger_instance_v2=[{sys_id:key(111),flow,
      trigger_inputs:JSON.stringify([{name:'table',value:table}])}];
    await ctx.route('https://dev-test.service-now.com/api/now/stats/**',async r=>{
      const u=new URL(r.request().url()),groups=u.searchParams.get('sysparm_group_by').split(',');
      assert.equal(r.request().method(),'GET');
      const record=u.pathname.endsWith('/'+table);
      const values={flow,state:record?'closed':'COMPLETE',source_table:table,source_record:key(110)};
      await r.fulfill({json:{result:[{stats:{count:record?'1':'2'},
        groupby_fields:groups.map(field=>({field,value:values[field]}))}]}});
    });
    await toggleBottleneck();
    await panel("root.querySelector('.bn-primary').click()");
    await wait(()=>panel("root.querySelectorAll('.bn-flagged').length===2"));
    await panel("root.querySelector('.bn-waits summary').click()");
    await panel("root.querySelector('.bn-wait-map').click()");
    await wait(()=>panel("!!root.querySelector('.bn-badge[data-wait=independent]:enabled')"));
    await panel("root.querySelector('.bn-badge[data-wait=independent]').click()");
    await ready();
    assert.equal(await panel("root.querySelector('.bn-waits').open"),true);
    assert.match(await panel("root.querySelector('.bn-flagged').textContent"),/2$/);
    await panel("root.querySelectorAll('.bn-flagged')[1].click()");
    await wait(()=>panel("!!root.querySelector('.bn-case .bn-link')"));
    assert.match(await panel("root.querySelector('.bn-case .bn-link').href"),/u_repair_order\.do/);
    assert.match(await panel("root.querySelector('.bn-case').textContent"),/COMPLETE × 2/);
    await panel("root.querySelector('.bn-return').click()");
    await toggleBottleneck();
    console.log('PASS custom trigger aggregate and linked source record');
    const oldVersion='a'.repeat(32);
    data.incident=[{...base,sys_id:key(110),number:'INC0002040',assigned_to:'',assignment_group:'',approval:'requested'}];
    data.sys_audit=[{sys_id:key(72),documentkey:key(110),tablename:'incident',fieldname:'approval',record_checkpoint:'1',
      oldvalue:'not requested',newvalue:'requested',sys_created_on:'2026-01-03 00:05:00'}];
    data.sys_hub_trigger_instance_v2[0].trigger_inputs=JSON.stringify([{name:'table',value:'incident'}]);
    const run={...base,flow,source_record:key(110),source_table:'incident',is_test_run:'false',reporting:'BASIC',
      state:'COMPLETE',started:'2026-01-01 00:00:00',ended:'2026-01-01 00:06:00'};
    data.sys_flow_context=[{...run,sys_id:key(98),snapshot:key(54)},
      {...run,sys_id:key(99),snapshot:oldVersion,ended:'2026-01-01 00:09:00',reporting:'OFF'}];
    await ctx.route('https://dev-test.service-now.com/api/now/table/sys_flow_context?*',async r=>{
      const q=new URL(r.request().url()).searchParams.get('sysparm_query');
      const rows=data.sys_flow_context.filter(x=>!q.includes('sys_idIN')||q.includes(x.sys_id));
      await r.fulfill({json:{result:rows}});
    });
    await ctx.route('https://dev-test.service-now.com/api/now/stats/**',async r=>{
      const u=new URL(r.request().url()),keys=u.searchParams.get('sysparm_group_by').split(',');
      const items=u.pathname.endsWith('/incident')?data.incident:
        keys.includes('snapshot')?data.sys_flow_context:[{...run,count:2}];
      await r.fulfill({json:{result:items.map(v=>({stats:{count:String(v.count||1)},
        groupby_fields:keys.map(field=>({field,value:v[field]}))}))}});
    });
    await toggleBottleneck();
    await panel("root.querySelector('.bn-primary').click()");
    await wait(()=>panel("!!root.querySelector('.bn-history')"));
    await panel("root.querySelector('.bn-impact-open').click()");
    await wait(()=>panel("!!root.querySelector('.bn-impact .bn-iv-basis')"));
    assert.equal(await panel("!!root.querySelector('.bn-impact .bn-iv-lead')"),false);
    await impactTab('approval');
    assert.match(await panel("root.querySelector('.bn-iv-body').textContent"),/%/);
    await panel("root.querySelector('.bn-return').click()");
    await panel("root.querySelector('.bn-history').click()");
    await wait(()=>panel("!!root.querySelector('.bn-origin')"));
    assert.equal(await panel("root.querySelectorAll('.bn-origin').length"),1);
    assert.equal(await panel("root.querySelectorAll('.bn-run').length"),2);
    await screenshot('bottleneck-links');
    const showTab=key=>panel("root.querySelector('[data-view="+key+"]').click()");
    await showTab('versions');
    assert.equal(await panel("root.querySelectorAll('.bn-version').length"),2);
    assert.match(await panel("root.querySelector('.bn-delta').textContent"),/−3/);
    await screenshot('bottleneck-versions');
    await showTab('steps');
    assert.match(await panel("root.querySelector('.bn-measure').textContent"),/1 \/ 1/);
    await panel("root.querySelector('.bn-measure').click()");
    await wait(()=>panel("!!root.querySelector('.bn-insights .bn-map')"));
    assert.match(await panel("root.querySelector('.bn-insights .bn-time-note').textContent"),/P90/);
    await showTab('active');
    assert.match(await panel("root.querySelector('.bn-open-source a').href"),/incident\.do/);
    await panel("root.querySelector('.bn-insights .bn-verify').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review:not([hidden])')"));
    assert.equal(await panel("root.querySelector('.bn-handoff').hidden"),false);
    await panel("root.querySelector('.bn-handoff .bn-back').click()");
    await ready();
    assert.equal(await panel("root.querySelector('#fk-bottleneck-panel').hidden"),false);
    await toggleBottleneck();
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review[hidden]')"));
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!root.querySelector('#fk-diagram:not([hidden])')"));
    console.log('PASS incident history, repeats, version timing delta, Step evidence, queue and Verify handoff');
    console.log('PASS Flow-only hints, map overlay and case drill-down without extra API reads');
    await panel("root.querySelector('[data-tool=add]:enabled').click()");
    await page.waitForSelector('[data-flowkeys-preview-origin]',{timeout:3500});
    await page.keyboard.press('Escape');
    await wait(()=>panel("!!root.querySelector('[data-tool=field]:enabled')"));

    await panel("root.querySelector('[data-tool=field]').click()");
    await wait(()=>panel("!!root.querySelector('#finder:not([hidden]) input[role=combobox]')"));
    await screenshot('fields');
    await panel("root.querySelector('#finder input[role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await wait(()=>panel("!!root.querySelector('#finder[hidden]')"));
    await panel("root.getElementById('fk-flow-review').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review:not([hidden])')"));
    await toggleBottleneck();
    assert.equal(await panel("root.getElementById('fk-flow-review').getAttribute('aria-pressed')"),'false');
    await panel("root.getElementById('fk-flow-review').click()");
    assert.equal(await panel("root.getElementById('fk-bottleneck-panel').hidden"),true);
    assert.equal(await panel("root.getElementById('fk-flow-review').getAttribute('aria-pressed')"),'true');
    assert.ok(await panel("root.querySelector('.fk-field-tools').clientHeight>0"));
    await panel("root.querySelector('[data-tool=field]:enabled').click()");
    await wait(()=>panel("root.querySelector('#finder:not([hidden]) input')?.clientHeight>0"));
    await panel("root.getElementById('diagram').click()");
    await wait(()=>panel("!!root.querySelector('.fk-review[hidden]')"));
    await panel("root.getElementById('off').click()");
    await wait(async()=>!await current());
    console.log('PASS no-PDI state, Studio home, Lucide navigation, field search, add step, direct review, diagram and close');
    async function inSidePanel(expression,platform) {
      // Chrome exposes the browser-owned panel as a CDP target outside ctx.pages().
      const {targetInfos}=await dev.send('Target.getTargets');
      const target=targetInfos.find(t=>t.url.startsWith('chrome-extension://'+id+'/sidepanel.html?'));
      assert(target,'native side panel target');
      const {sessionId}=await dev.send('Target.attachToTarget',{targetId:target.targetId});
      let sequence=0;
      async function send(method,params) {
        const id=++sequence;
        let receive,timer;
        const reply=new Promise((resolve,reject)=>{
          timer=setTimeout(()=>reject(new Error('No response from native panel for '+(params?.expression || method).slice(-500))),6000);
          receive=event=>{
            if(event.sessionId!==sessionId) return;
            const data=JSON.parse(event.message);
            if(data.id===id) resolve(data);
          };
          dev.on('Target.receivedMessageFromTarget',receive);
        });
        try {
          await dev.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
          const response=await reply;
          if(response.error || response.result.exceptionDetails) assert.fail(JSON.stringify(response));
          return response.result;
        } finally {clearTimeout(timer);dev.off('Target.receivedMessageFromTarget',receive);}
      }
      try {
        if(platform) await send('Emulation.setUserAgentOverride',{platform,userAgent:await page.evaluate(()=>navigator.userAgent)});
        if(typeof expression==='function') return await expression(send);
        return (await send('Runtime.evaluate',{expression,returnByValue:true,userGesture:true,awaitPromise:true})).result.value;
      } finally {await dev.send('Target.detachFromTarget',{sessionId});}
    }
  }finally{await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
