// Materialize just the reviewed fields. Never forward a selector, script, URL
// or an arbitrary sequence of operations from a native message.
globalThis.flokyFlowPlan=({operation,message,priority,flow_name,application})=>{
  const literal=(s,max)=>typeof s==='string' && s.length && s.length<=max && s===s.trim() &&
    !/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069<>]/u.test(s) &&
    !s.includes('{{') && !s.includes('$'+'{');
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
globalThis.flokyStudioBuild=async function(plan,flowUrl,name) {
  const create=plan.operation==='create_incident',deadline=Date.now()+75000;
  const controller=new AbortController(),watched=new Set();
  let changed=false,interrupted=false,doc,url,title,owner;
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
  function deep(root,selector,match) {
    const hits=[];
    function visit(node) {
      hits.push(...node.querySelectorAll(selector));
      for(const el of node.querySelectorAll('*')) if(el.shadowRoot) visit(el.shadowRoot);
    }
    visit(root);
    return unique(hits,match);
  }
  function watch(d) {
    if(watched.has(d)) return;
    watched.add(d);
    for(const type of ['keydown','pointerdown','paste','wheel']) d.addEventListener(type,event=>{
      if(event.isTrusted) interrupted=true;
    },{capture:true,passive:true,signal:controller.signal});
  }
  // Step titles and messages may themselves contain the words Inactive and
  // Status: Draft. Read visible Studio chrome outside the editable controls.
  function draft(d) {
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
      if(node.data.trim() && visible(node.parentElement)) labels.push(clean(node.data));
    }
    return labels.some(label=>/^Inactive(?:$|\s+Status:)/.test(label)) &&
      /\bStatus\s*:\s*Draft\b/.test(labels.join(' '));
  }
  const editor=(d,href,label)=>d?.defaultView?.location.href===href && !d.hidden &&
    (!d.defaultView.frameElement || visible(d.defaultView.frameElement)) &&
    d.querySelector('#header-title-input')?.value===label && !!d.querySelector('#app-floweditor');
  function guard() {
    requireState(!interrupted && !document.hidden && Date.now()<deadline);
    if(doc) requireState(editor(doc,url,title) && draft(doc));
  }
  async function wait(get,ms=5500) {
    const until=Date.now()+ms;
    do {
      guard();
      const value=get();
      if(value) return value;
      await sleep(90);
    } while(Date.now()<until);
    throw Error('Studio timeout');
  }
  function click(el,write=false) {
    guard();requireState(enabled(el));
    if(write) changed=true;
    el.click();
  }
  function type(el,value) {
    guard();requireState(enabled(el) && !el.value);
    const win=el.ownerDocument.defaultView;
    el.focus();
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(el,value);
    el.dispatchEvent(new win.InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:value}));
    el.dispatchEvent(new win.Event('change',{bubbles:true,composed:true}));
    requireState(el.value===value);
  }
  function mouse(el,event) {
    guard();requireState(visible(el));
    el.dispatchEvent(new doc.defaultView.MouseEvent(event,{bubbles:true,cancelable:true,button:0,
      buttons:event==='mousedown'?1:0,view:doc.defaultView}));
  }
  async function select2(root,selector,match,query) {
    mouse(await wait(()=>one(root,selector+' .select2-choice')),'mousedown');
    if(query) {
      const input=await wait(()=>one(doc,'.select2-drop-active input.select2-input'));
      type(input,query);
      input.dispatchEvent(new doc.defaultView.KeyboardEvent('keyup',{key:query.at(-1),bubbles:true}));
    }
    const item=await wait(()=>one(doc,'.select2-drop-active .select2-result-selectable .select2-result-label',
      el=>match(text(el))),9000);
    mouse(item,'mousemove');mouse(item,'mouseup');
    await wait(()=>one(root,selector+' .select2-chosen',el=>match(text(el))) &&
      !one(doc,'.select2-drop-active'));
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
    requireState(!headers().length && !trigger());
    click(one(canvas(),'.trigger-section #flow_trigger_add_toggle'));
    click(await wait(()=>one(doc,'button.button-left[aria-label="Category Record: Created"]')),true);
    await select2(canvas(),'#s2id_flow_trigger_table_label',label=>label==='Incident [incident]','incident');
    click(await wait(()=>one(canvas(),'#flow_trigger_btn_done',enabled)));
    await wait(()=>text(trigger())==='Incident Created' && !one(canvas(),'#flow_trigger_btn_done'));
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
  }
  async function addIf(index) {
    requireState(text(trigger())==='Incident Created');
    await rootMenu(true);
    click(await wait(()=>one(doc,'.flowlogic-picker-list button[aria-label="If"]')),true);
    const current=()=>card(index,false,true);
    const label='Priority is '+plan.priority;
    type(await wait(()=>one(current(),'#condition_name')),label);
    click(one(current(),'#string_col1'));
    const pill=(column,label)=>wait(()=>one(doc,'#pill-results-col-'+column+' li',
      el=>text(el.querySelector('.var-name') || el)===label));
    click(await pill(0,'Trigger - Record Created'));
    click(one(await pill(1,'Incident Record'),'span.icon-chevron-right-circle'));
    click(await pill(2,'Priority'));
    const priority=()=>one(current(),'button[aria-label="Delete pill: Trigger - Record Created➛Incident Record➛Priority"]');
    const op=()=>current()?.querySelector('#conditions .colselect select');
    await wait(()=>priority() && op()?.value==='=' && text(op().selectedOptions[0])==='is');
    await select2(current(),'#s2id_condition',s=>s.startsWith(plan.priority+' - '));
    const values=Array.from(current().querySelectorAll('#conditions select'),s=>s.value);
    requireState(priority() && values.join(',')==='=,'+plan.priority &&
      current().querySelector('#condition_name')?.value===label);
    await done(current);
    await wait(()=>text(header(index)).includes(label));
    const branch=()=>header(index)?.closest('.actionContainer.flowlogic-type.if-type');
    const action=()=>one(branch(),'.instance-type-new.active #flow_action_newAction');
    const toggle=()=>one(canvas(),'button[aria-label="Add Action, Flow Logic, or Subflow as the first and only child of '+(index+1)+' - If"]');
    await wait(()=>action() || toggle());
    if(!action()) click(toggle());
    click(await wait(action));
  }
  async function addLog(index,child) {
    if(!child) await rootMenu(false);
    type(await wait(()=>one(doc,'#action-picker-search-input')),'Log');
    const search=()=>one(doc,'#action-picker-search-results button.rm-btn-action[aria-label="Log"]');
    await wait(search,9000);
    await sleep(250);
    click(search(),true);
    const current=()=>card(index,child);
    const message=()=>one(current(),'#log_message[contenteditable="true"][role="textbox"]');
    const input=await wait(message,9000);
    requireState(!text(input) && !input.querySelector('[contenteditable=false]'));
    input.focus();
    input.textContent=plan.message;
    input.dispatchEvent(new doc.defaultView.InputEvent('input',{inputType:'insertText',data:plan.message,bubbles:true,composed:true}));
    input.blur();
    await sleep(150);
    requireState(message()?.textContent===plan.message);
    await done(current);
    const closed=()=>header(index)?.getAttribute('aria-label')?.startsWith('Expand Action ');
    await wait(closed);
    // Confirm the value after Studio has remounted its own field.
    click(header(index));
    await wait(()=>message()?.textContent===plan.message);
    await done(current);
    await wait(closed);
  }
  try {
    requireState(location.protocol==='https:' && location.hostname.endsWith('.service-now.com') &&
      new URL(flowUrl).origin===location.origin && !document.hidden);
    watch(document);
    const next=create ? await newFlow() : document;
    url=create ? next.defaultView.location.href : flowUrl;
    title=create ? plan.flow_name : name;
    if(!editor(next,url,title)) return changed?'partial':'stale';
    doc=next;watch(doc);guard();
    requireState(!doc.defaultView.flokyBuilding &&
      !one(doc,'[role=dialog][aria-modal=true],dialog[open],.select2-drop-active,#action-picker-search-input,#flow_action_btnDone,#flow_trigger_btn_done'));
    owner=doc.defaultView;owner.flokyBuilding=true;
    if(create || plan.operation==='build_incident') await addTrigger();
    const count=headers().length;
    requireState(headers().every((h,i)=>h===header(i)));
    if(plan.priority) await addIf(count);
    await addLog(count+(plan.priority?1:0),!!plan.priority);
    guard();
    return 'created';
  } catch {
    return changed?'partial':'unavailable';
  } finally {
    controller.abort();
    if(owner && doc.defaultView===owner) delete owner.flokyBuilding;
  }
};
