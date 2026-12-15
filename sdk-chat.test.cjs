// Exercise the production sidebar with an offline editor, model and native port.
const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=process.env.FK_EXTENSION || __dirname;
const source=name=>fs.readFileSync(path.join(root,name),'utf8');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:375,height:740},offline:true});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(3500);
    await page.route('**/*',route=>route.request().isNavigationRequest()?
      route.fulfill({contentType:'text/html',body:'<main></main>'}):route.abort());
    await page.goto('https://fixture.invalid/?tab=17');
    await page.evaluate(messages=>{
      window.ops=[];window.results=[];window.writes=[];window.opened=[];window.reloads=[];
      window.fetch=async(url,opts)=>{
        if(opts.credentials!=='same-origin' || opts.cache!=='no-store' || (opts.method||'GET')!=='GET')writes.push('bad read');
        if(url===location.origin+'/api/now/ui/user/current_user')
          return Response.json({result:{user_sys_id:window.account||'a'.repeat(32)}});
        if(url!==location.origin+'/api/now/ui/concoursepicker/updateset')throw Error('Unexpected request');
        if(!window.picker)throw Error('unavailable');
        return Response.json({result:{current:window.picker,updateSet:[{sysId:'d'.repeat(32)}]}});
      };
      Object.assign(window.chrome??={},{
        i18n:{getMessage:key=>messages[key]?.message||''},
        tabs:{create:m=>opened.push(m.url),connect:(tab,options)=>({
          onMessage:{addListener(fn){window.editorMessage=fn;}},
          onDisconnect:{addListener(fn){window.editorGone=fn;}},
          postMessage(m){if(m.type==='read-flow')setTimeout(()=>workspace.readResult(m.request,true),5);},
          disconnect(){}
        })},
        storage:{session:{get:async key=>({[key]:window.newDoc})},onChanged:{addListener(){}}},
        permissions:{request:async()=>true,contains:async()=>true},
        runtime:{sendMessage:async()=>false,getURL:file=>'https://fixture.invalid/'+file,id:'a'.repeat(32),connectNative(name){
          let listen,draft;
          const reply=m=>setTimeout(()=>listen(m),10);
          return {onMessage:{addListener(fn){
            listen=fn;
            if(name==='com.floky.codex'){window.agent=reply;reply({type:'agentReady'});}
          }},onDisconnect:{addListener(){}},disconnect(){},postMessage(m){
            if(name==='com.floky.codex'){results.push(m);return;}
            if(name!=='com.floky.sdk')throw Error('unexpected host');
            ops.push(m);
            const set={id:'d'.repeat(32),name:'QA set'};
            if(m.op==='inspect'){draft=m.draft;reply({state:'editor',draft,sets:[{id:'e'.repeat(32),name:'Default'},set]});}
            if(m.op==='prepare')reply({state:'review',request:'approved-id',after:draft,set:set.id,setName:set.name});
            if(m.op==='approve')reply({state:'completed',request:m.request,set:set.id,setName:set.name});
          }};
        }},
        scripting:{executeScript:async q=>{
          if(q.world==='MAIN')return [{result:await q.func(...q.args)}];
          if(q.args[0].operation==='refresh_saved'){
            reloads.push(q.target);
            return [{result:window.dirty?'unavailable':'refreshing'}];
          }
          if(q.args[0].operation!=='inspect_core')writes.push(q.args[0].operation);
          return [{result:'ready'}];
        }}
      });
    },JSON.parse(source('_locales/ko/messages.json')));
    for(const [,file] of source('sidepanel.html').matchAll(/<script src="([^"]+)"/g))
      await page.addScriptTag({path:path.join(root,file)});
    await page.evaluate(css=>{
      clearTimeout(retry);
      const style=document.createElement('style');style.textContent=css;ui.append(style);
      flowUrl='https://dev123456.service-now.com/now/workflow-studio/builder/flow/'+'b'.repeat(32);
      boundDocument='doc';sdkTitle='QA 1214';
      port={postMessage(m){if(m.type==='read-flow')setTimeout(()=>workspace.readResult(m.request,true),5);else writes.push(m.type);}};
      content.innerHTML='<div id="fk-diagram"><div class="fk-graph"><div class="fk-empty"></div></div></div>';
      ui.getElementById('fk-diagram').flokyStructure=[];
      toolbar.innerHTML='<button id="fk-chat">Chat</button>';
      workspace.bind(flowUrl,sdkTitle);
      access=async()=>({permission:false});
      definition=async(doc,url,x,part)=>({flow:'b'.repeat(32),steps:[],trigger:part==='trigger' && window.changed?{}:null});
      const field=(name,type,table='')=>({name,type,table,choices:[],required:true,label:name});
      const fields={caller_id:field('caller_id','reference','sys_user'),number:field('number','string'),
        active:field('active','boolean'),assigned_to:field('assigned_to','reference','sys_user'),
        sys_created_on:field('sys_created_on','glide_date_time'),email:field('email','string')};
      registry.dictionary=core.registry(({dictionary:{table,field}})=>({owner:table,field:fields[field],version:'1'})).dictionary;
      const lookup='action-'+crypto.randomUUID(),notify='action-'+crypto.randomUUID();
      window.goal={kind:'notify_existing',customer:'caller',recipient:'existing_assignee',status:'active',count:'latest',
        lookup,notify,inputs:[{field:'ah_subject',value:'QA 1214'}]};
      catalog.resolve=async(s,id)=>id===lookup?{name:'Look Up Record',spoke:'Global',key:'1'.repeat(32),complete:true,
        outputs:[field('Record','reference','incident')],fields:[field('table','table_name'),field('conditions','conditions'),
          field('sort_column','field_name'),field('sort_type','choice'),field('if_multiple_records_are_found_action','choice'),
          field('__snc_dont_fail_on_error','boolean')]}:{name:'Send Email',spoke:'Global',key:'2'.repeat(32),complete:true,
        outputs:[],fields:[field('ah_subject','string'),field('ah_to','string')]};
    },source('sidebar-workspace.css'));
    await page.locator('#fk-chat').click();
    await page.locator('.agent-preferences').click();
    await page.locator('.agent-start').click();
    await page.locator('.mcp-box .chat-fill').click();
    const settings=page.locator('.agent-preferences'),connection=page.locator('.mcp-box.is-connected');
    await settings.waitFor();
    assert.equal(await connection.isVisible(),false);
    await settings.click();
    await connection.waitFor();
    await connection.locator('.mcp-stop').press('Escape');
    assert.equal(await connection.isVisible(),false);
    assert(await settings.evaluate(el=>el.getRootNode().activeElement===el));
    const submit=async()=>{
      const input=page.locator('.chat-compose textarea');
      await input.fill('새 장애가 들어오면 같은 신고자의 가장 최근 다른 활성 장애의 담당자에게 이메일이 있을 때만 제목 QA 1214로 메일 보내는 Flow 만들어 줘.');
      await input.press('Enter');
    };
    const invoke=async(type,extra={},wait=true)=>{
      const id=crypto.randomUUID();
      await page.evaluate(({type,id,extra})=>{
        const {session,revision}=results.find(x=>x.flow)?.flow||{};
        agent({request:id,type,session,revision,...(['changes','validate'].includes(type)?{goal}:{}),...extra});
      },{type,id,extra});
      if(!wait)return id;
      await page.waitForFunction(id=>results.some(r=>r.request===id),id);
      return page.evaluate(id=>results.find(r=>r.request===id),id);
    };
    await submit();
    const read=await invoke('read',{scope:'outline'});assert.deepEqual(read.flow.steps,[]);
    const caps=await invoke('capabilities',{engine:2});assert.match(caps.data.limits[0],/combined review/);
    await page.evaluate(()=>window.changed=true);
    assert.equal((await invoke('validate')).error,'incomplete');
    await page.evaluate(()=>window.changed=false);
    const valid=await invoke('validate');assert.equal(valid.data?.steps,4,JSON.stringify(valid));
    const box=page.locator('.chat-view .fk-inline[open]');
    for(const action of ['cancel','mismatch','override','stale','approve']){
      const current={sysId:'d'.repeat(32),name:'QA set [Global]'};
      await page.evaluate(value=>window.picker=value,action==='cancel'?null:
        action==='mismatch'?{sysId:'f'.repeat(32),name:'QA set'}:current);
      const id=await invoke('changes',{request_id:action},false);
      const save=box.getByText('비활성 초안 저장',{exact:true});
      if(action==='override'){
        await save.waitFor();
        await box.getByText('세트 변경',{exact:true}).click();
      }
      if(['cancel','mismatch','override'].includes(action)){
        await box.locator('select').waitFor();
        assert.equal(await box.locator('select').inputValue(),'');
        assert.equal(await page.evaluate(()=>ops.at(-1).op),'inspect');
        if(action==='mismatch'){
          assert.match(await box.innerText(),/진행 중인 Global 세트가 아닙니다/);
          await page.evaluate(value=>window.picker=value,current);
          await box.getByText('ServiceNow 선택 다시 확인',{exact:true}).click();
        }else await box.locator('select').selectOption('d'.repeat(32));
      }
      await save.waitFor();
      assert.equal(await box.evaluate(el=>el.matches(':modal')),false);
      assert.equal(await box.locator('li').count(),4);
      assert.doesNotMatch(await box.innerText(),/SDK|Global Log/);
      assert.equal(await page.evaluate(()=>ops.at(-1).set),'d'.repeat(32));
      if(['approve','stale','mismatch'].includes(action))assert.match(await box.innerText(),/ServiceNow에서 선택한 Update Set/);
      assert.equal(await box.locator('pre').textContent(),'QA 1214');
      assert(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert(!await page.evaluate(()=>ops.some(m=>m.op==='approve')));
      if(action==='stale'){
        await page.evaluate(()=>window.picker.sysId='e'.repeat(32));
        await save.click();
        await box.getByText(/현재 Update Set이 바뀌었거나/).waitFor();
        assert(!await page.evaluate(()=>ops.some(m=>m.op==='approve')));
      }
      if(action!=='approve'){
        if(action==='mismatch' && process.env.FK_DRAFT_SCREEN)await page.screenshot({path:process.env.FK_DRAFT_SCREEN});
        await box.getByText('취소',{exact:true}).click();
      }else await save.click();
      await page.waitForFunction(id=>results.some(m=>m.request===id),id);
      const result=await page.evaluate(id=>results.find(m=>m.request===id),id);
      assert.equal(result.edit.state,action==='approve'?'completed':'canceled');
    }
    const ops=await page.evaluate(()=>ops);
    assert.equal(ops.filter(m=>m.op==='approve').length,1);
    assert.deepEqual(ops.slice(-3).map(m=>m.op),['inspect','prepare','approve']);
    await page.waitForFunction(()=>reloads.length===1);
    assert.deepEqual(await page.evaluate(()=>reloads),[{tabId:17,documentIds:['doc']}]);
    assert.deepEqual(await page.evaluate(()=>opened),[]);
    const messages=await page.locator('.chat-log').innerText();
    assert.match(messages,/비활성 초안과 Update Set에 저장했습니다/);
    await page.evaluate(async()=>{
      const url=flowUrl;
      window.rebind=async(doc,href=url)=>{
        port=null;waiting();window.newDoc=doc;await connect();
        editorMessage({flowUrl:href,title:'QA 1214',scheme:'light',cards:[],selectionVersion:1,
          section:{tag:'section',attrs:{},children:[{tag:'div',attrs:{id:'fk-diagram'},children:[
            {tag:'div',attrs:{class:'fk-graph'},children:[{tag:'button',attrs:{id:'fk-step-1',class:'fk-node'},children:[
              {tag:'span',attrs:{class:'fk-node-title'},children:['Incident Created']}]}]}]}]}});
      };
      await rebind('fresh-doc');
    });
    assert.equal(await page.locator('.chat-log').innerText(),messages);
    assert.equal(await page.locator('.mcp-box.is-connected').count(),1);
    await page.evaluate(()=>agent({type:'agentEnd',request:results.find(x=>x.type==='agentAsk').request,state:'done'}));
    await page.locator('.chat-send').waitFor();
    await submit();
    const after=await invoke('read',{scope:'outline'});
    assert.equal(after.flow.steps[0].title,'Incident Created');
    assert(after.flow.revision>read.flow.revision);
    await page.evaluate(async()=>{
      window.dirty=true;
      await refreshSaved({doc:boundDocument,tabId,url:flowUrl,name:sdkTitle},'a'.repeat(32));
    });
    await page.getByText(/편집 상태를 확인할 수 없어/).waitFor();
    assert(await page.evaluate(()=>!refreshPending));
    await page.evaluate(async()=>{
      window.dirty=false;
      await refreshSaved({doc:boundDocument,tabId,url:flowUrl,name:sdkTitle},'a'.repeat(32));
      window.account='c'.repeat(32);
      await rebind('other-user');
    });
    assert.equal(await page.locator('.mcp-box.is-connected').count(),0);
    assert.doesNotMatch(await page.locator('.chat-log').innerText(),/비활성 초안과 Update Set에 저장했습니다/);
    assert.deepEqual(ops[0].draft,{kind:'notify_existing',subject:'QA 1214'});
    assert.equal(ops.at(-1).request,'approved-id');
    assert.deepEqual(await page.evaluate(()=>writes),[]);
    assert.deepEqual(errors,[]);console.log('PASS verified save → same-tab refresh → live chat and fresh outline, blocked dirty editor and account switch');
  }catch(e){console.error(await browser.contexts()[0].pages()[0]?.locator('main').innerText({timeout:1500}).catch(()=>''));throw e;}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
