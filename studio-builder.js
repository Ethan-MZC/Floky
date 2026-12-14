// Materialize just the reviewed fields. Never forward a selector, script, URL
// or an arbitrary sequence of operations from a native message.
globalThis.flokyFlowPlan=({operation,message,priority,flow_name,application})=>{
  const literal=(s,max)=>typeof s==='string' && s.length && s.length<=max && s===s.trim() &&
    !/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069<>]/u.test(s) &&
    !s.includes('{{') && !s.includes('$'+'{');
  if(operation==='create_draft') return message===undefined && priority===undefined &&
    literal(flow_name,80) && literal(application,100)?{operation,flow_name,application}:null;
  if(!['append_log','append_if_log','build_incident','create_incident'].includes(operation) ||
      !literal(message,500)) return null;
  const plan={operation,message};
  if(operation!=='append_log') {
    if(!Number.isInteger(priority) || priority<1 || priority>5) return null;
    plan.priority=priority;
  } else if(priority!==undefined) return null;
  if(operation==='create_incident') {
    if(!literal(flow_name,80) || !literal(application,100)) return null;
    Object.assign(plan,{flow_name,application});
  } else if(flow_name!==undefined || application!==undefined) return null;
  return plan;
};

// Chrome serializes this function into its isolated world. Build through the
// Studio UI only. Never retry a write, even if its effects are uncertain.
globalThis.flokyStudioBuild=async function(plan,flowUrl,name,reportStage=false) {
  const create=['create_incident','create_draft'].includes(plan.operation),deadline=Math.min(Date.now()+150000,plan.deadline || Infinity);
  const controller=new AbortController(),watched=new Set();
  let changed=false,interrupted=false,doc,url,title,owner,stage='Draft';
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const clean=s=>(s || '').trim().replace(/\s+/g,' ');
  const text=el=>clean(el?.innerText || el?.textContent);
  const visible=el=>el?.isConnected && el.checkVisibility({visibilityProperty:true}) && el.getClientRects().length;
  const enabled=el=>visible(el) && !el.matches(':disabled,[aria-disabled="true"],[readonly]');
  const requireState=value=>{if(!value) throw Error('Unexpected Studio state');return value;};
  function unique(nodes,match=()=>true) {
    const found=Array.from(nodes).filter(el=>visible(el) && match(el));
    requireState(found.length<=1);
    return found[0];
  }
  const one=(root,selector,match)=>unique(root?.querySelectorAll(selector) || [],match);
  function deepAll(root,selector) {
    const hits=[];
    function visit(node) {
      hits.push(...node.querySelectorAll(selector));
      for(const el of node.querySelectorAll('*')) if(el.shadowRoot) visit(el.shadowRoot);
    }
    if(root) visit(root);
    return hits;
  }
  const deep=(root,selector,match)=>unique(deepAll(root,selector),match);
  function watch(d) {
    if(watched.has(d)) return;
    watched.add(d);
    for(const type of ['keydown','pointerdown','paste','wheel']) d.addEventListener(type,event=>{
      if(event.isTrusted) interrupted=true;
    },{capture:true,passive:true,signal:controller.signal});
  }
  // Step titles and messages may themselves contain the words Inactive and
  // Status: Draft. Read visible Studio chrome outside the editable controls.
  function draft(d,allowModified=false) {
    const walker=d.createTreeWalker(d.body,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,{
      acceptNode(node) {
        if(node.nodeType===Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return node.matches('.trigger-section,.actionContainer,.componentInstance,form.inputFields,textarea,[contenteditable=true],'+
          'dialog,[role=dialog],.select2-drop,.dot-walk-picker,script,style,[hidden]') ?
          NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    const labels=[];
    for(let node;node=walker.nextNode();) {
      if(/inactive|status|draft|modified|saving|autosave|force save|read-only/i.test(node.data) &&
         visible(node.parentElement)) labels.push(clean(node.data));
    }
    // Studio changes the footer to Modified as soon as a component opens.
    // Accept that only after our first reviewed write, never on entry.
    const summary=labels.join(' ');
    if(/\b(?:Autosave error|Force save\?|Read-only\b|Flow failed to autosave)/i.test(summary)) return false;
    if(!allowModified && /\bSaving(?:\.\.\.|…)/i.test(summary)) return false;
    const status=summary.match(/\bStatus\s*:\s*(Draft|Modified)\b/)?.[1];
    return labels.some(label=>/^Inactive(?:$|\s+(?:Status:|Saving(?:\.\.\.|…)))/.test(label)) &&
      (status==='Draft' || allowModified && status==='Modified');
  }
  const editor=(d,href,label)=>d?.defaultView?.location.href===href && !d.hidden &&
    (!d.defaultView.frameElement || visible(d.defaultView.frameElement)) &&
    d.querySelector('#header-title-input')?.value===label && !!d.querySelector('#app-floweditor');
  function guard() {
    requireState(!interrupted && !document.hidden && Date.now()<deadline);
    if(doc) requireState(editor(doc,url,title) && draft(doc,changed));
  }
  async function wait(get,ms=9000) {
    const until=Date.now()+ms;
    do {
      guard();
      const value=get();
      if(value) return value;
      await sleep(90);
    } while(Date.now()<until);
    throw Error('Studio timeout');
  }
  async function saved(quiet=650) {
    // Done can precede Studio's autosave. Never overlap writes or force save.
    let since;
    stage='Save · '+stage;
    await wait(()=>{
      if(!draft(doc)) {since=undefined;return false;}
      since??=Date.now();
      return Date.now()-since>=quiet;
    },35000);
  }
  function click(el,write=false) {
    guard();requireState(enabled(el));
    if(write) changed=true;
    el.click();
  }
  function type(el,value,change=true) {
    guard();requireState(enabled(el) && !el.value);
    const win=el.ownerDocument.defaultView;
    el.focus();
    const proto=el.tagName==='TEXTAREA'?win.HTMLTextAreaElement.prototype:win.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);
    el.dispatchEvent(new win.InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:value}));
    if(change) el.dispatchEvent(new win.Event('change',{bubbles:true,composed:true}));
    requireState(el.value===value);
  }
  function mouse(el,event) {
    guard();requireState(visible(el));
    el.dispatchEvent(new doc.defaultView.MouseEvent(event,{bubbles:true,cancelable:true,button:0,
      buttons:event==='mousedown'?1:0,view:doc.defaultView}));
  }
  async function select2(root,selector,match,query) {
    const field=query?'Incident table':selector==='#s2id_condition'?'Priority':'Choice';
    stage=field+' · picker';
    // Studio mounts a temporarily disabled Select2 while loading choices.
    // It can also replace the container after the first render.
    const opener=()=>one(root,selector+' .select2-choice',el=>{
      const box=el.closest(selector);
      return enabled(el) && !box.matches('.select2-container-disabled,[aria-disabled=true]') &&
        !box.querySelector('.select2-focusser:disabled') && !box.nextElementSibling?.matches('.select2-offscreen:disabled');
    });
    await wait(opener,12000);
    await sleep(300);
    stage=field+' · open';
    mouse(await wait(opener,12000),'mousedown');
    const drop=()=>one(doc,'.select2-drop-active');
    await wait(drop);
    if(query) {
      stage=field+' · search';
      const input=await wait(()=>one(doc,'.select2-drop-active input.select2-input'));
      type(input,query,false);
      input.dispatchEvent(new doc.defaultView.KeyboardEvent('keyup',{key:query.at(-1),bubbles:true}));
    }
    stage=field+' · option';
    const item=await wait(()=>one(doc,'.select2-drop-active .select2-result-selectable .select2-result-label',
      el=>match(text(el))),9000);
    stage=field+' · selection';
    mouse(item,'mousemove');mouse(item,'mouseup');
    const selected=()=>one(root,selector+' .select2-chosen',el=>match(text(el))) && !drop();
    await wait(selected);
    // Select2 renders before Studio has bound the new table and its fields.
    await sleep(query?1600:700);
    guard();requireState(selected());
  }
  // Only the top-level shell can reach Create and survive its iframe switch.
  async function newFlow() {
    const shell=location.href;
    requireState(window===top && /^\/now\/workflow[-_]studio\//i.test(location.pathname));
    const frame=()=>deep(document,'iframe#testFrame')?.contentDocument;
    const source=frame();
    requireState(editor(source,flowUrl,name) && plan.flow_name!==name);
    watch(source);
    click(deep(document,'button.asset-creation-btn[aria-label="Create"]'));
    const menu=await wait(()=>deep(document,'button.menu-item-container[role="menuitem"]',b=>text(b)==='Flow'));
    requireState(location.href===shell && editor(source,flowUrl,name));
    click(menu);
    const field=(d,label)=>deep(d,'input.now-input-native,input.now-typeahead-native-input',
      el=>Array.from(el.labels || []).some(l=>text(l)===label));
    const form=await wait(()=>{
      const d=frame();
      return d && d!==source && field(d,'Flow name') && d;
    },12000);
    watch(form);
    const application=()=>field(form,'Application')?.value;
    await wait(()=>application());
    requireState(application()===plan.application);
    type(field(form,'Flow name'),plan.flow_name);
    const build=await wait(()=>deep(form,'button.now-button.-primary',b=>text(b)==='Build flow' && enabled(b)));
    requireState(frame()===form && field(form,'Flow name')?.value===plan.flow_name && application()===plan.application);
    click(build,true);
    return wait(()=>{
      const d=frame(),href=d?.defaultView?.location.href;
      const id=href?.match(/#\/flow-designer\/([a-f\d]{32})\/?$/i)?.[1];
      return d && d!==source && id && !flowUrl.includes(id) &&
        location.href.match(/(?:sysId%3D|[?&]sysId=)([a-f\d]{32})/i)?.[1]===id &&
        editor(d,href,plan.flow_name) && draft(d) && d;
    },20000);
  }
  const canvas=()=>doc.querySelector('#app-floweditor');
  const headers=()=>Array.from(canvas().querySelectorAll('[id^="flow_action_"][id$="_expand_form"]'));
  const header=i=>one(canvas(),'#flow_action_'+i+'_expand_form');
  const trigger=()=>one(canvas(),'#flow_trigger_expand_form');
  async function addTrigger() {
    stage='Record Created';
    requireState(!headers().length && !trigger());
    click(one(canvas(),'.trigger-section #flow_trigger_add_toggle'));
    click(await wait(()=>one(doc,'button.button-left[aria-label="Category Record: Created"]')),true);
    await wait(()=>one(canvas(),'#s2id_flow_trigger_table_label'),10000);
    await saved(1500);
    await select2(canvas(),'#s2id_flow_trigger_table_label',label=>label==='Incident [incident]','incident');
    stage='Incident Created · Done';
    click(await wait(()=>one(canvas(),'#flow_trigger_btn_done',enabled)));
    await wait(()=>text(trigger())==='Incident Created' && !one(canvas(),'#flow_trigger_btn_done'));
    await saved(1800);
    requireState(text(trigger())==='Incident Created');
  }
  async function rootMenu(logic) {
    const selector=logic?'#flow_action_newFlowLogic':'#flow_action_newAction';
    const row=()=>one(canvas(),'.new-component-last.instance-type-new');
    requireState(row() || !headers().length);
    if(!one(row(),selector)) {
      const toggle='#flow_action_btnToggleAction';
      click(row()?one(row(),toggle):one(canvas(),toggle));
    }
    click(await wait(()=>one(row() || canvas(),selector)));
  }
  function card(index,child,logic=false) {
    const a=header(index),el=a?.closest('.componentInstance');
    const depth=el?.closest('.actionContainer')?.getAttribute('data-position-depth');
    if(!el || depth!=='componentInstance_'+index+'_'+(child?2:1) || headers().length!==index+1) return;
    if(logic) return el.matches('.instance-type-flowlogic') && el;
    const label=a.getAttribute('aria-label')?.replace(/^(Expand|Collapse) /,'');
    return el.matches('.instance-type-action') && label==='Action '+(index+1)+' - Global - Log' && el;
  }
  async function done(getCard) {
    click(await wait(()=>one(getCard(),'#flow_action_btnDone',enabled)));
    await wait(()=>getCard() && !one(getCard(),'#flow_action_btnDone'));
    await saved(1300);
  }
  async function addIf(index) {
    stage='If';
    requireState(text(trigger())==='Incident Created');
    await rootMenu(true);
    click(await wait(()=>one(doc,'.flowlogic-picker-list button[aria-label="If"]')),true);
    const current=()=>card(index,false,true);
    await configurePriority(current,index);
    stage='If · child action';
    const branch=()=>header(index)?.closest('.actionContainer.flowlogic-type.if-type');
    const action=()=>one(branch(),'.instance-type-new.active #flow_action_newAction');
    const toggle=()=>one(canvas(),'button[aria-label="Add Action, Flow Logic, or Subflow as the first and only child of '+(index+1)+' - If"]');
    await wait(()=>action() || toggle());
    if(!action()) click(toggle());
    click(await wait(action));
  }
  async function configurePriority(current,index) {
    await wait(()=>one(current(),'#condition_name'));
    await saved();
    const label='Priority is '+plan.priority;
    type(await wait(()=>one(current(),'#condition_name')),label);
    stage='If · Incident Record';
    click(one(current(),'#string_col1'));
    const pill=(column,label)=>wait(()=>one(doc,'#pill-results-col-'+column+' li',
      el=>text(el.querySelector('.var-name') || el)===label));
    click(await pill(0,'Trigger - Record Created'));
    click(one(await pill(1,'Incident Record'),'span.icon-chevron-right-circle'));
    click(await pill(2,'Priority'));
    const priority=()=>one(current(),':is(button,input[type="button"].delete_pill)[aria-label="Delete pill: Trigger - Record Created➛Incident Record➛Priority"]');
    const op=()=>current()?.querySelector('#conditions .colselect select');
    stage='If · Priority is';
    await wait(()=>priority() && op()?.value==='=' && text(op().selectedOptions[0])==='is');
    await select2(current(),'#s2id_condition',s=>s.startsWith(plan.priority+' - '));
    stage='If · Done';
    const values=Array.from(current().querySelectorAll('#conditions select'),s=>s.value);
    requireState(priority() && values.join(',')==='=,'+plan.priority &&
      current().querySelector('#condition_name')?.value===label);
    await done(current);
    await wait(()=>text(header(index)).includes(label));
  }

  // Resolve a destination from a reviewed instance, never from agent-supplied DOM.
  // Search the installed scope explicitly. "Most Recent" also contains matches
  // and names can be repeated between scopes, or within different categories.
  async function chooseInstalled(action) {
    stage='Installed action · search';
    // Opening a new If's child menu can briefly mount two picker trees.
    // Wait for one settled input, then follow that same menu throughout.
    const single=selector=>{
      const all=Array.from(doc.querySelectorAll(selector)).filter(visible);
      return all.length===1 && all[0];
    };
    const search=()=>single('#action-picker-search-input');
    let prior,since;
    const input=await wait(()=>{
      const box=search();
      if(box!==prior) {prior=box;since=Date.now();}
      return box && enabled(box) && !box.value && Date.now()-since>=650 && box;
    });
    type(input,action.name);
    stage='Installed action · filter';
    const results=()=>single('#action-picker-search-results');
    function installed() {
      let inside=false;
      const matches=[];
      for(const el of results()?.querySelectorAll('.picker-scope-list > li') || []) {
        if(el.matches('.action-picker-result-header')) {inside=/^installed spokes$/i.test(text(el));continue;}
        if(!inside) continue;
        for(const button of el.querySelectorAll('button[aria-label]')) {
          const label=button.getAttribute('aria-label');
          if(enabled(button) && (label===action.spoke || action.spoke==='Global' && label==='ServiceNow Core'))
            matches.push(button);
        }
      }
      return matches.length===1 && matches[0];
    }
    const selected=()=>installed()?.closest('li')?.classList.contains('selected');
    const result=()=>one(results(),'.picker-result-list button.button-left',el=>
      enabled(el) && text(el)===action.name && el.getAttribute('aria-label')?.endsWith(': '+action.name));
    // A late search response can reset the scope to Most Recent. Only the
    // read-only scope selector may be reopened. Never repeat an insertion.
    let chosen,at;
    const target=await wait(()=>{
      const box=search();
      if(!box || box.value!==action.name) return;
      stage='Installed action · spokes';
      const button=installed();
      if(!button) return;
      if(!selected()) {
        stage='Installed action · scope';
        if(chosen!==button) {chosen=button;at=Date.now();}
        else if(Date.now()-at>550) {at=Date.now();click(button);}
        return;
      }
      stage='Installed action · result';
      const item=result();
      if(!item) return;
      if(chosen!==item) {chosen=item;at=Date.now();}
      return Date.now()-at>=450 && item;
    },15000);
    requireState(search()?.value===action.name && selected() && result()===target);
    click(target,true);
  }
  async function choosePill(picker) {
    const base=stage;
    const option=(i,label)=>{
      stage=base+' · pill '+i;
      return wait(()=>one(doc,'#pill-results-col-'+i+' li',el=>
        text(el.querySelector('.var-name') || el)===label && enabled(el)));
    };
    click(await option(0,picker.origin));
    for(const [i,label] of picker.path.entries()) {
      const item=await option(i+1,label);
      if(i<picker.path.length-1) click(requireState(one(item,'span.icon-chevron-right-circle')));
      else {
        const type=text(item.querySelector('.var-type'));
        const expected=({reference:'Reference',string:'String',choice:'Choice',email:'Email'})[picker.type || 'string'];
        requireState(expected && (type===expected || expected==='Reference' &&
          (type==='Reference ['+picker.table+']' || picker.table==='sys_user' && type==='Reference.User')));
        click(item);
      }
    }
  }
  async function pickOutput(control,picker,expected) {
    const box=await wait(control,4500);
    requireState(enabled(box) && !box.querySelector('[data-pillvalue]') && !box.value);
    if(box.matches('[contenteditable=true]')) requireState(!text(box).replace(/[\u200b\ufeff]/g,''));
    const container=box.closest('.form-element') || box;
    click(one(container,'button[aria-label^="Data Pill Picker for "]',enabled));
    await choosePill(picker);
    await wait(()=>{
      const values=control()?.querySelectorAll('[data-pillvalue]');
      return values?.length && Array.from(values).every(n=>n.getAttribute('data-pillvalue').trim()===expected) &&
        one(control(),'[aria-label^="Delete pill:"]');
    });
  }
  async function chooseValue(select,value) {
    const el=await wait(select);
    requireState(enabled(el) && el.tagName==='SELECT' &&
      Array.from(el.options).filter(o=>o.value===value && !o.disabled).length===1);
    if(el.value!==value) {
      guard();
      el.value=value;
      el.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
      await wait(()=>select()?.value===value);
    }
  }
  async function conditions(control,clauses) {
    const rows=()=>Array.from(control()?.querySelectorAll('.condition-row,tr.filter_row') || []).filter(visible);
    for(const [i,c] of clauses.entries()) {
      stage='Condition '+(i+1);
      if(i) click(one(control(),'button',el=>enabled(el) && /^(?:AND|Add AND condition)$/i.test(el.getAttribute('aria-label') || text(el))));
      await wait(()=>rows().length===i+1);
      const row=()=>rows()[i];
      const field=()=>one(row(),'.fieldselect select,select[aria-label="Field"]');
      if(field()) await chooseValue(field,c.field);
      else await select2(row(),'.fieldselect .select2-container',s=>s===c.label,c.label);
      await chooseValue(()=>one(row(),'.colselect select,select[aria-label="Operator"]'),c.operator==='equals'?'=':'!=');
      if(c.picker) await pickOutput(()=>one(row(),'.form-element,[contenteditable=true]',el=>
        el.classList.contains('form-element') || !el.closest('.form-element')),c.picker,c.value);
      else await chooseValue(()=>one(row(),'.value select,select[aria-label="Value"]'),String(c.value));
    }
    requireState(rows().length===clauses.length);
  }
  // Studio's predicate builder mounts the editor in nested shadow roots and
  // portals the option list outside the row. Reacquire each row after changes.
  async function predicates(wrapper,clauses) {
    const rows=()=>deepAll(wrapper()?.shadowRoot,'now-condition-builder-row');
    const button=(i,label)=>deep(rows()[i]?.shadowRoot,'button',b=>enabled(b) && b.getAttribute('aria-label')===label);
    const expected=[];
    for(const [i,c] of clauses.entries()) {
      stage='Condition '+(i+1)+' · field';
      if(i) click(await wait(()=>button(i-1,'Add AND condition')));
      await wait(()=>rows().length===i+1);
      click(await wait(()=>button(i,'Enter a Field value')));
      click(await wait(()=>deep(doc,'li.sn-dot-walk-panel-item[role=option]',el=>text(el)===c.label)));
      await wait(()=>button(i,'Field has '+c.label+' value'));
      const pillButton=()=>deep(rows()[i]?.shadowRoot,'button',el=>
        el.getRootNode().host?.title==='Data Pill Picker for '+c.field && enabled(el));
      async function choose(label,value) {
        const get=()=>button(i,label);
        // The field label updates before the operator and editor remount.
        // Wait for the current field's editor and a stable select before a single click.
        let previous,since;
        const select=await wait(()=>{
          const el=get();
          if(!el || label==='Select operator' && !text(el) || !(c.picker?pillButton():button(i,'Select a value'))) {
            previous=null;return;
          }
          if(el!==previous) {previous=el;since=Date.now();}
          return Date.now()-since>=450 && el;
        });
        if(text(select)!==value) {
          click(select);
          stage+=' · options';
          click(await wait(()=>get()?.getAttribute('aria-expanded')==='true' &&
            deep(doc,'.now-dropdown-list-item[role=option]',el=>text(el)===value)));
          stage+=' · selected';
          await wait(()=>text(get())===value);
        }
      }
      stage='Condition '+(i+1)+' · operator';
      const op=c.operator==='equals'?'is':'is not';
      await choose('Select operator',op);
      stage='Condition '+(i+1)+' · value';
      if(c.picker) {
        click(await wait(pillButton));
        await choosePill(c.picker);
      } else await choose('Select a value',String(c.value));
      expected.push('Remove '+c.label+' '+op+' '+c.value);
      stage='Condition '+(i+1)+' · verify';
      await wait(()=>rows().length===i+1 && expected.every((label,n)=>button(n,label)));
    }
  }
  async function configureGuard(current,condition) {
    const name=()=>one(current(),'#condition_name');
    const operator=({empty:'ISEMPTY',not_empty:'ISNOTEMPTY',equals:'='})[condition.operator];
    const label=condition.picker.path.at(-1)+' '+operator+(condition.value || '');
    await wait(name);await saved();type(name(),label);
    click(one(current(),'#string_col1'));
    stage='If';
    await choosePill(condition.picker);
    stage='If · check';
    const selected=()=>{
      const values=current()?.querySelectorAll('[data-pillvalue]');
      return values?.length && Array.from(values).every(el=>el.getAttribute('data-pillvalue').trim()===condition.token);
    };
    await wait(selected);
    await chooseValue(()=>one(current(),'#conditions .colselect select'),operator);
    if(condition.value) await chooseValue(()=>one(current(),'#conditions .value select'),condition.value);
    requireState(selected() && name().value===label);
    await done(current);
  }
  async function setInput(current,{field,type:kind,value,picker,clauses}) {
    // Compare IDs as strings. No field name is interpolated into a CSS selector.
    const control=()=>one(current(),'[id]',el=>el.id===field);
    if(clauses) {
      const wrapper=()=>one(current(),'.form-element.conditions now-predicate-builder-wrapper');
      await wait(()=>wrapper() || control());
      return wrapper()?predicates(wrapper,clauses):conditions(control,clauses);
    }
    if(picker) {
      requireState(kind==='string' || kind==='reference');
      await pickOutput(control,picker,value);
      return;
    }
    const valueText=String(value);
    if(kind==='table_name') {
      requireState(/^[a-z][a-z0-9_]{0,79}$/.test(value));
      const box=await wait(control);
      await select2(box,'.select2-container',label=>label.endsWith('['+value+']'),value);
      return;
    }
    if(kind==='field_name') {
      requireState(field==='sort_column' && value==='sys_created_on');
      const box=await wait(control);
      const selects=box.querySelectorAll('select');
      requireState(selects.length===1 && !selects[0].disabled);
      const select=selects[0],options=Array.from(select.options).filter(o=>
        !o.disabled && (o.value===value || o.value==='string:'+value));
      requireState(options.length===1 && text(options[0])==='Created');
      if(select.value!==options[0].value) await select2(box,'.select2-container',s=>s==='Created');
      requireState(select.isConnected && select.value===options[0].value);
      return;
    }
    if(kind==='choice') {
      const select=unique(Array.from(current().querySelectorAll('select')).filter(s=>s.id===field && visible(s.parentElement))
        .map(s=>s.parentElement));
      requireState(select);
      const native=Array.from(select.querySelectorAll('select')).filter(s=>s.id===field);
      requireState(native.length===1 && !native[0].disabled);
      const options=Array.from(native[0].options).filter(o=>o.value===value && !o.disabled);
      requireState(options.length===1);
      const label=text(options[0]);
      if(native[0].value!==value) await select2(select,'.select2-container',v=>v===label);
      requireState(native[0].value===value);
      return;
    }
    const el=await wait(control,4500);
    requireState(enabled(el) && !el.closest('[aria-disabled="true"]'));
    if(kind==='boolean') {
      requireState(el.matches('input[type=checkbox]') && typeof value==='boolean');
      if(el.checked!==value) click(el);
      await wait(()=>control()?.checked===value);
      return;
    }
    requireState(['integer','number','string'].includes(kind));
    if(el.matches('[contenteditable=true][role=textbox]')) {
      await fillRichText(control,valueText);
      return;
    }
    requireState(el.matches('input[type=text],input:not([type]),input[type=number],textarea') &&
      !el.closest('.select2-container') && !el.value);
    const win=doc.defaultView;
    const proto=el.tagName==='TEXTAREA'?win.HTMLTextAreaElement.prototype:win.HTMLInputElement.prototype;
    el.focus();guard();
    requireState(doc.activeElement===el && control()===el);
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,valueText);
    el.dispatchEvent(new win.InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:valueText}));
    el.dispatchEvent(new win.Event('change',{bubbles:true,composed:true}));
    el.blur();
    await wait(()=>control()?.value===valueText);
  }
  async function applyCore() {
    if(plan.kind==='trigger') return addTrigger();
    const rows=()=>headers().map(h=>h.closest('.componentInstance'));
    const id=row=>row?.id?.match(/^([\w-]+)_actionUiUId$/)?.[1] ||
      row?.querySelector('[id$="ActionDragSource"]')?.id.match(/^flow_action_\d+_([\w-]+)ActionDragSource$/)?.[1];
    const ids=()=>rows().map(id);
    const get=key=>key && unique(rows(),r=>id(r)===key);
    const index=key=>ids().indexOf(key);
    requireState(text(trigger())===plan.trigger && JSON.stringify(ids())===JSON.stringify(plan.expected) &&
      new Set(ids()).size===ids().length && ids().every(Boolean));
    const destination=()=>{
      const next=plan.next && index(plan.next),prior=plan.prior && index(plan.prior),parent=plan.parent && index(plan.parent);
      return one(canvas(),'.drop-target-wrapper .addInstanceBtn [role="button"][aria-label]',el=>{
        const label=el.getAttribute('aria-label');
        if(plan.next && next===0) return /before first action/i.test(label);
        if(plan.prior) return label.startsWith('Add Action, Flow Logic, or Subflow after '+(prior+1)+' - ');
        if(plan.parent) return label.startsWith('Add Action, Flow Logic, or Subflow as the first and only child of '+(parent+1)+' - ') ||
          label.startsWith('Add Action, Flow Logic, or Subflow as first action inside '+(parent+1)+' - ');
        return false;
      });
    };
    if(plan.edit) {
      stage='Subject';
      const {field,type:mode,value}=plan.edit;
      requireState(field==='subject' && get(plan.target));
      const current=()=>get(plan.target);
      const toggle=header(index(plan.target));
      if(toggle.getAttribute('aria-label')?.startsWith('Expand ')) click(toggle);
      await wait(()=>one(current(),'#flow_action_btnDone',enabled));
      if(mode==='clear_subject') {
        const container=one(current(),'#subject')?.closest('.form-element');
        const label=plan.edit.mode==='inline_script'?/^(?:Delete|Remove) Script(?: for Subject)?$/i:/^Delete pill:/;
        click(one(container,'button',el=>enabled(el) && label.test(el.getAttribute('aria-label') || text(el))),true);
        await wait(()=>one(current(),'#subject',el=>!el.value && !el.querySelector('[data-pillvalue]')));
      } else if(mode==='string') {
        requireState(plan.edit.picker);
        changed=true;
        await setInput(current,plan.edit);
      } else {
        requireState(mode==='inline_script' && value.startsWith('return ') && value.length<=4000);
        const container=one(current(),'#subject')?.closest('.form-element');
        const button=one(container,'button',b=>enabled(b) && /^(?:Inline )?Script(?: for Subject)?$/i.test(b.getAttribute('aria-label') || text(b)));
        click(button,true);
        const editor=()=>one(container,'textarea',el=>enabled(el) && /script/i.test(el.getAttribute('aria-label')));
        const box=await wait(editor);
        requireState(!box.value);
        type(box,value);
        requireState(editor()?.value===value);
      }
      await done(current);
      return;
    }
    if(plan.remove) {
      stage='Undo';
      const card=get(plan.target);
      requireState(card && id(card)===plan.target);
      const button=one(card,'button',el=>enabled(el) && /^Delete (?:Action|Flow Logic)(?: \d+)?$/i.test(el.getAttribute('aria-label')));
      click(button,true);
      const dialog=await wait(()=>one(doc,'[role=dialog][aria-modal=true],dialog[open]') || !get(plan.target));
      if(dialog!==true) {
        requireState(/\bdelete (?:this )?(?:action|flow logic)\b/i.test(text(dialog)));
        click(one(dialog,'button',el=>text(el)==='Delete'));
      }
      await wait(()=>!get(plan.target) && ids().length===plan.expected.length-1);
      await saved(1300);
      return;
    }
    if(plan.action) {
      const action=plan.action;
      stage='Installed action';
      if(!plan.parent && !plan.next) await rootMenu(false);
      else {
        const active=()=>one(canvas(),'.instance-type-new.active #flow_action_newAction');
        const child=!plan.prior && get(plan.parent)?.closest('.actionContainer');
        if(!child || !one(child,'.instance-type-new.active #flow_action_newAction')) click(destination());
        click(await wait(active));
      }
      await chooseInstalled(action);
      const fresh=()=>unique(rows(),el=>!plan.expected.includes(id(el)));
      const added=id(await wait(fresh,10000));
      const current=()=>get(added);
      requireState(added && rows().length===plan.expected.length+1);
      const opener=()=>header(index(added));
      await saved(1000);
      const label=opener()?.getAttribute('aria-label');
      requireState(label?.endsWith(' - '+action.name));
      if(label.startsWith('Expand ')) click(opener());
      await wait(()=>one(current(),'#flow_action_btnDone',enabled));
      for(const [i,input] of action.values.entries()) {
        stage='Input '+(i+1);
        await setInput(current,input);
      }
      stage='Action · Done';
      await done(current);
      requireState(current() && rows().length===plan.expected.length+1);
      return;
    }
    if(plan.move) {
      stage='Move';
      // Closing a just-created branch's insertion palette reveals its empty drop target.
      if(!destination() && !plan.prior && plan.parent) {
        const branch=get(plan.parent)?.closest('.actionContainer');
        click(one(branch,'.instance-type-new.active #flow_action_btnToggleAction'));
        await wait(destination);
      }
      const source=one(get(plan.target),'.action-drag-source[draggable="true"]');
      const drop=destination()?.closest('.action-drop-target');
      requireState(source && drop && (!plan.parent || get(plan.parent)) && !get(plan.target).contains(drop));
      const dataTransfer=new DataTransfer();
      function drag(el,type) {
        guard();requireState(el.isConnected);
        const r=el.getBoundingClientRect();
        return el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true,
          clientX:r.x+r.width/2,clientY:r.y+r.height/2,view:doc.defaultView}));
      }
      requireState(drag(source,'dragstart'));
      try {
        await sleep(120);
        drag(drop,'dragenter');
        const accepted=!drag(drop,'dragover');
        await sleep(160);
        requireState(accepted && JSON.stringify(ids())===JSON.stringify(plan.expected));
        changed=true;
        drag(drop,'drop');
      } finally {
        if(source.isConnected) source.dispatchEvent(new DragEvent('dragend',{dataTransfer,bubbles:true}));
      }
      await saved(1500);
      requireState(get(plan.target) && ids().length===plan.expected.length);
      return;
    }
    const label=({if:'If',else_if:'Else If',else:'Else',end_flow:'End Flow'})[plan.kind];
    stage=label;requireState(label);
    if(!plan.parent && !plan.next) await rootMenu(true);
    else {
      const active=()=>one(canvas(),'.instance-type-new.active #flow_action_newFlowLogic');
      const child=plan.parent && !plan.prior && get(plan.parent)?.closest('.actionContainer');
      if(!child || !one(child,'.instance-type-new.active #flow_action_newFlowLogic')) click(destination());
      click(await wait(active));
    }
    click(await wait(()=>one(doc,'.flowlogic-picker-list button',el=>enabled(el) && el.getAttribute('aria-label')===label)),true);
    const current=()=>unique(rows(),r=>id(r) && !plan.expected.includes(id(r)));
    await wait(()=>headers().length===plan.expected.length+1 && current());
    const added=id(current()),i=index(added);
    if(plan.guard) await configureGuard(()=>get(added),plan.guard);
    else if(plan.priority) await configurePriority(()=>get(added),i);
    else {
      await saved(1300);
      if(one(get(added),'#flow_action_btnDone')) await done(()=>get(added));
    }
    requireState(get(added) && text(header(i)).includes(label));
  }
  async function fillRichText(message,literal) {
    const value=()=>message()?.textContent.replace(/^[\ufeff\u200b\n]+|[\ufeff\u200b\n]+$/g,'');
    const input=await wait(message,10000);
    requireState(value()==='' && !input.querySelector('[contenteditable=false]'));
    input.focus();
    guard();requireState(doc.activeElement===input && input===message());
    const range=doc.createRange(),selection=doc.getSelection();
    const slate=input.matches('[data-slate-editor=true]');
    if(slate) {
      const placeholder=requireState(input.querySelector('[data-slate-zero-width]')?.firstChild);
      requireState(placeholder.nodeType===Node.TEXT_NODE);
      range.setStart(placeholder,0);
      range.collapse(true);
    } else range.selectNodeContents(input);
    selection.removeAllRanges();selection.addRange(range);
    if(slate) {
      // Slate owns its document. Let it import only the reviewed literal,
      // without reading or modifying the user's system clipboard.
      await sleep(200);
      guard();requireState(input===message() && doc.activeElement===input && value()==='');
      const clipboardData=new doc.defaultView.DataTransfer();
      clipboardData.setData('text/plain',literal);
      input.dispatchEvent(new doc.defaultView.ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true,composed:true}));
      await wait(()=>value()===literal);
    } else if(!doc.execCommand('insertText',false,literal)) {
      requireState(value()==='');
      input.textContent=literal;
      input.dispatchEvent(new doc.defaultView.InputEvent('input',{inputType:'insertText',data:literal,bubbles:true,composed:true}));
    }
    input.blur();
    await sleep(700);
    requireState(value()===literal);
  }
  async function addLog(index,child) {
    stage='Global Log · search';
    if(!child) await rootMenu(false);
    type(await wait(()=>one(doc,'#action-picker-search-input')),'Log');
    const search=()=>one(doc,'#action-picker-search-results button.rm-btn-action[aria-label="Log"]');
    await wait(search,9000);
    await sleep(250);
    click(search(),true);
    stage='Global Log · action';
    const current=()=>card(index,child);
    const message=()=>one(current(),'#log_message[contenteditable="true"][role="textbox"]');
    const closed=()=>current() && header(index)?.getAttribute('aria-label')?.startsWith('Expand Action ');
    const value=()=>message()?.textContent.replace(/^[\ufeff\u200b\n]+|[\ufeff\u200b\n]+$/g,'');
    await wait(current,10000);
    await saved(1000);
    stage='Global Log · open';
    if(!message() && closed()) click(header(index));
    await fillRichText(message,plan.message);
    stage='Global Log · Done';
    await done(current);
    await wait(closed);
    // Confirm the value after Studio has remounted its own field.
    click(header(index));
    stage='Global Log · readback';
    await wait(()=>value()===plan.message);
    await done(current);
    await wait(closed);
  }
  try {
    requireState(location.protocol==='https:' && location.hostname.endsWith('.service-now.com') &&
      new URL(flowUrl).origin===location.origin && !document.hidden);
    watch(document);
    if(create) stage='Build flow';
    const next=create ? await newFlow() : document;
    url=create ? next.defaultView.location.href : flowUrl;
    title=create ? plan.flow_name : name;
    if(!editor(next,url,title)) return changed?'partial':'stale';
    doc=next;watch(doc);guard();
    requireState(!doc.defaultView.flokyBuilding &&
      !one(doc,'[role=dialog][aria-modal=true],dialog[open],.select2-drop-active,#action-picker-search-input,#flow_action_btnDone,#flow_trigger_btn_done'));
    if(plan.operation==='inspect_core') return 'ready';
    if(plan.operation==='refresh_saved'){
      // Stay in the exact, clean editor document checked by guard(). In a
      // Studio shell this reloads the Flow frame, leaving sibling tabs alone.
      doc.defaultView.location.reload();
      return 'refreshing';
    }
    if(plan.operation==='create_draft') return !trigger() && !headers().length?'created':'partial';
    owner=doc.defaultView;owner.flokyBuilding=true;
    if(plan.operation==='core') {
      await applyCore();guard();return 'created';
    }
    if(create || plan.operation==='build_incident') await addTrigger();
    const count=headers().length;
    requireState(headers().every((h,i)=>h===header(i)));
    if(plan.priority) await addIf(count);
    await addLog(count+(plan.priority?1:0),!!plan.priority);
    guard();
    return 'created';
  } catch {
    const result=changed?'partial':'unavailable';
    return reportStage ? {result,stage} : result;
  } finally {
    controller.abort();
    if(owner && doc.defaultView===owner) delete owner.flokyBuilding;
  }
};
