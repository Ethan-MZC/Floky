const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.FK_PLAYWRIGHT || 'playwright');
const file=path.join(process.env.FK_EXTENSION || __dirname,'studio-builder.js');
require(file);
const origin='https://dev-test.service-now.com';
const first='a'.repeat(32),second='b'.repeat(32);
const editor=id=>origin+'/$flow-designer.do?sysparm_nostack=true#/flow-designer/'+id;
const shell=id=>origin+'/now/workflow-studio/builder%3Ftable%3Dsys_hub_flow%26sysId%3D'+id+'%26';
const log={operation:'append_log',message:'P1 incident · 한글 🟢 & "test"'};
const condition={...log,operation:'append_if_log',priority:1};
const build={...condition,operation:'build_incident',priority:2};
const create={...build,operation:'create_incident',flow_name:'Test incident',application:'OVH HOODI'};

// Small, stateful Studio fixture. Fields are unmounted on Done so the message
// can only be verified by reopening the editor and reading the committed value.
function mount({name='Source',active=false,incident=false,ambiguous=false,wrongPill=false,lose=false}={}) {
  document.body.innerHTML='<input id="header-title-input"><div id="status"></div><main id="app-floweditor">'+
    '<section class="trigger-section"><button id="flow_trigger_add_toggle">+</button><a href="#" id="flow_trigger_text_toggle">Add a trigger</a></section>'+
    '<div class="instance-type-new new-component-last"><button id="flow_action_btnToggleAction">Add</button></div></main>';
  document.querySelector('#header-title-input').value=name;
  document.querySelector('#status').textContent=active?'Active Status: Published':'Inactive Status: Draft';
  if(active) document.querySelector('.trigger-section').append('Inactive Status: Draft');
  const canvas=document.querySelector('main'),tail=canvas.lastElementChild,trigger=canvas.firstElementChild;
  const events=window.events=[];
  const add=(parent,html)=>{
    const div=document.createElement('div');parent.append(div);div.innerHTML=html;return div;
  };
  function select2(root,id,labels,done) {
    const box=add(root,'<a class="select2-choice"><span class="select2-chosen">Choose</span></a>');
    box.id=id;
    box.firstChild.onmousedown=()=>{
      const popup=add(document.body,'<input class="select2-input">');
      popup.className='select2-drop-active';
      const show=()=>{
        for(const label of labels) {
          const row=add(popup,'<span class="select2-result-label"></span>');
          row.className='select2-result-selectable';row.firstChild.textContent=label;
          row.firstChild.onmouseup=()=>{
            box.querySelector('span').textContent=label;popup.remove();done(label);
          };
        }
      };
      if(id==='s2id_condition') show();
      else popup.firstChild.oninput=()=>{if(popup.firstChild.value==='incident') show();};
    };
  }
  function created() {
    trigger.innerHTML='<div class="componentInstance"><a id="flow_trigger_expand_form">Incident Created</a></div>';
  }
  if(incident) created();
  else trigger.firstChild.onclick=()=>{
    trigger.innerHTML='<button class="button-left" aria-label="Category Record: Created">Created</button>';
    trigger.firstChild.onclick=()=>{
      trigger.innerHTML='<button id="flow_trigger_btn_done" disabled>Done</button>';
      select2(trigger,'s2id_flow_trigger_table_label',['Other [incident_task]','Incident [incident]'],label=>{
        trigger.firstChild.disabled=false;trigger.firstChild.onclick=()=>{events.push(label);created();};
      });
    };
  };
  const action=(logic,child)=>{
    const index=canvas.querySelectorAll('.actionContainer').length;
    const container=document.createElement('div');tail.before(container);
    container.className='actionContainer'+(logic?' flowlogic-type if-type':'');
    container.setAttribute('data-position-depth','componentInstance_'+index+'_'+(child?2:1));
    const card=add(container,'<a href="#"></a>');card.className='componentInstance instance-type-'+(logic?'flowlogic':'action');
    const header=card.firstChild;header.id='flow_action_'+index+'_expand_form';
    if(!logic) {
      const label=' Action '+(index+1)+' - Global - Log';
      let saved='',first=true;
      header.textContent='Log info';
      const open=()=>{
        header.setAttribute('aria-label','Collapse'+label);
        const form=add(card,'<div id="log_message" contenteditable="true" role="textbox" style="min-height:24px"></div>'+
          '<button id="flow_action_btnDone">Done</button>');
        form.firstChild.textContent=saved;
        form.firstChild.oninput=()=>{if(!lose) saved=form.firstChild.textContent;};
        form.lastChild.onclick=()=>{
          if(first) events.push([child?'child':'root',saved]);
          first=false;form.remove();header.setAttribute('aria-label','Expand'+label);
        };
      };
      header.onclick=e=>{e.preventDefault();open();};open();
      return;
    }
    header.textContent='If';
    const form=add(card,'<input id="condition_name"><button id="string_col1">Pill</button>'+
      '<div id="conditions"><div class="colselect"><select><option value="=">is</option></select></div>'+
      '<select hidden><option value="1">1</option><option value="2">2</option></select></div>'+
      '<button id="flow_action_btnDone">Done</button>');
    form.querySelector('#string_col1').onclick=()=>{
      const picker=add(document.body,'');
      function item(column,label) {
        const list=add(picker,'<li><span class="var-name"></span></li>');list.id='pill-results-col-'+column;
        list.querySelector('span').textContent=label;return list.firstChild;
      }
      item(0,'Trigger - Record Created').onclick=()=>{
        const arrow=document.createElement('span');arrow.textContent='>';arrow.className='icon-chevron-right-circle';
        item(1,'Incident Record').append(arrow);
        arrow.onclick=()=>{item(2,'Priority').onclick=()=>{
          picker.remove();
          const pill=add(form,'<button>Delete</button>').firstChild;
          pill.setAttribute('aria-label','Delete pill: Trigger - Record Created➛Incident Record➛'+(wrongPill?'Impact':'Priority'));
          select2(form,'s2id_condition',['1 - Critical','2 - High'],label=>form.querySelector('select[hidden]').value=label[0]);
        };};
      };
    };
    form.querySelector('#flow_action_btnDone').onclick=()=>{
      header.textContent='If '+form.firstChild.value;
      events.push(['If',...Array.from(form.querySelectorAll('select'),s=>s.value)]);form.remove();
      const row=add(container,'');row.className='instance-type-new active';menu(row,true);
    };
  };
  function menu(row,child) {
    row.innerHTML='<button id="flow_action_newAction">Action</button><button id="flow_action_newFlowLogic">Logic</button>';
    row.lastChild.onclick=()=>{
      const list=add(document.body,'<button aria-label="If">If</button>');list.className='flowlogic-picker-list';
      list.firstChild.onclick=()=>{list.remove();row.replaceChildren();action(true,false);};
    };
    row.firstChild.onclick=()=>{
      const results=add(document.body,'<input id="action-picker-search-input"><div id="action-picker-search-results"></div>');
      results.firstChild.oninput=()=>{
        if(results.firstChild.value!=='Log') return;
        const button=add(results.lastChild,'<button aria-label="Log" class="rm-btn-action">Log</button>').firstChild;
        button.onclick=()=>{results.remove();row.replaceChildren();action(false,child);};
        if(ambiguous) button.after(button.cloneNode(true));
      };
    };
  }
  tail.firstChild.onclick=()=>menu(tail,false);
}

async function main() {
  for(const plan of [log,condition,build,create]) assert.deepEqual(globalThis.flokyFlowPlan({...plan,command:'x'}),plan);
  for(const bad of [{...log,priority:2},{...log,message:'{{number}}'},{...log,message:'abc\u202e'},
    {...condition,priority:0},{...create,application:''},{...log,operation:'activate'}]) assert.equal(globalThis.flokyFlowPlan(bad),null);
  const browser=await chromium.launch({channel:'chromium',executablePath:process.env.FK_BROWSER,headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
    async function load(url) {await page.goto(url);await page.addScriptTag({path:file});}
    const run=plan=>page.evaluate(([p,url])=>globalThis.flokyStudioBuild(p,url,'Source'),[plan,editor(first)]);
    await load(editor(first));
    async function check(plan,params,result,expected) {
      await page.evaluate(mount,params);
      const status=await run(plan);
      assert.equal(status,result,JSON.stringify([plan.operation,params,status,errors,await page.locator('body').innerText()]));
      assert.deepEqual(await page.evaluate(()=>events),expected);
      assert.equal(await page.evaluate(()=>!!window.flokyBuilding),false);
      console.log('PASS',plan.operation,params,status);
    }
    await check(log,{},'created',[['root',log.message]]);
    await check(condition,{incident:true},'created',[['If','=','1'],['child',log.message]]);
    const complete=['Incident [incident]',['If','=','2'],['child',log.message]];
    await check(build,{},'created',complete);
    await check(build,{incident:true},'unavailable',[]);
    await check(log,{name:'Changed'},'stale',[]);
    await check(log,{active:true},'unavailable',[]);
    await check(log,{ambiguous:true},'unavailable',[]);
    await check(condition,{incident:true,wrongPill:true},'partial',[]);
    await check(log,{lose:true},'partial',[['root','']]);
    await page.evaluate(mount,{});
    const stopping=run(log);
    await page.locator('.rm-btn-action').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await stopping,'unavailable');
    assert.deepEqual(await page.evaluate(()=>events),[]);
    console.log('PASS trusted interruption before insertion');
    for(const app of ['Different',create.application]) {
      await load(shell(first));
      await page.exposeFunction('mount'+app.split(' ')[0],async name=>{
        const child=page.frames().find(f=>f.url()===editor(second));
        await child.evaluate(mount,{name});
      });
      await page.evaluate(({src,dest,route,app})=>{
        const root=document.body.attachShadow({mode:'open'});
        root.innerHTML='<button class="asset-creation-btn" aria-label="Create">Create</button><iframe id="testFrame"></iframe>';
        const frame=root.lastChild;frame.src=src;
        root.firstChild.onclick=()=>{
          const flow=document.createElement('button');flow.className='menu-item-container';flow.role='menuitem';flow.textContent='Flow';
          root.append(flow);flow.onclick=()=>{
            frame.onload=()=>{
              const form=frame.contentDocument.body.attachShadow({mode:'open'});
              form.innerHTML='<label>Flow name<input class="now-input-native"></label>'+
                '<label>Application<input class="now-typeahead-native-input"></label><button disabled class="now-button -primary">Build flow</button>';
              form.querySelector('.now-typeahead-native-input').value=app;
              const input=form.querySelector('input'),button=form.querySelector('button');
              input.oninput=()=>button.disabled=false;
              button.onclick=()=>{
                window.created=(window.created || 0)+1;
                history.replaceState({},'',route);
                frame.onload=()=>window['mount'+app.split(' ')[0]](input.value);
                frame.src=dest;
              };
            };
            frame.src='/new';
          };
        };
      },{src:editor(first),dest:editor(second),route:shell(second),app});
      const frame=await page.waitForFunction(()=>document.body.shadowRoot.querySelector('iframe').contentDocument?.location.href.includes('flow-designer'));
      await frame.dispose();
      await page.frames().find(f=>f.url()===editor(first)).evaluate(mount,{});
      const status=await run(create);
      assert.equal(status,app===create.application?'created':'unavailable',JSON.stringify([status,app,errors]));
      assert.equal(await page.evaluate(()=>window.created || 0),app===create.application?1:0);
      if(status==='created') assert.deepEqual(await page.frames().find(f=>f.url()===editor(second)).evaluate(()=>events),complete);
      console.log('PASS create_incident',app,status);
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
module.exports={mount};
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
