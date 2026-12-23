// Navigation, selection tools and connection settings belong to the native sidebar.
// Studio still owns the commands and their enabled state.
globalThis.flokySidebarWorkspace=(ui,content,openDiagram,applyEdit,requestRead,adminPanel)=>{
  const msg=(key,args)=>chrome.i18n.getMessage(key,args);
  const make=(tag,cls,text)=>{
    const el=document.createElement(tag);el.className=cls;
    if(text) el.textContent=text;
    return el;
  };
  const icon=globalThis.flokyLucide;
  const heading=make('div','flow-heading'),title=make('div','flow-name');
  const tools=make('div','fk-field-tools'),sheet=make('div','fk-connections');
  const status=make('div','fk-operation-status');
  status.setAttribute('role','status');
  heading.append(title);
  content.before(heading,tools,sheet,status);
  const bar=ui.querySelector('header');
  const brand=make('strong','','Floky');
  bar.replaceChildren(brand);
  const commands={};
  for(const [id,key,glyph] of [
    ['appearance','settings','settings'],['layout','sidebarModal','app-window'],
    ['diagram','flowDiagram','workflow'],['fk-flow-review','sidebarVerify','list-checks'],
    ['off','sidebarClose','x']
  ]){
    const b=commands[id]=make('button','');
    b.id=id;b.type='button';b.title=msg(key);b.setAttribute('aria-label',b.title);
    b.append(icon(glyph));bar.append(b);
  }
  commands.appearance.setAttribute('aria-haspopup','dialog');
  commands.diagram.setAttribute('aria-controls','fk-diagram');
  commands.diagram.setAttribute('aria-keyshortcuts','Alt+Shift+G');
  const verify=commands['fk-flow-review'];
  verify.setAttribute('aria-controls','fk-review');verify.setAttribute('aria-keyshortcuts','V');
  const tabId=Number(new URLSearchParams(location.search).get('tab'));
  commands.off.onclick=()=>{
    if(!commands.off.flokyControl)chrome.runtime.sendMessage({type:'floky-close-empty',tabId}).catch(()=>{});
  };
  function toolbar(header){
    for(const b of Object.values(commands)){
      const src=header?.children.find(node=>node.attrs?.id===b.id);
      b.flokyControl=src?.control;
      if(b!==verify||!header)b.disabled=b!==commands.off&&(!src?.control||Object.hasOwn(src.attrs,'disabled'));
      if(!header)b.removeAttribute('aria-pressed');
    }
    if(!header)tools.hidden=heading.hidden=true;
  }
  function empty(supported){
    if(content.querySelector('.fk-empty-state')?.dataset.kind===String(supported))return;
    const state=make('div','fk-empty-state');
    state.dataset.kind=String(supported);
    state.setAttribute('role','status');
    state.append(icon(supported?'workflow':'unplug'),
      make('h2','',msg(supported?'openStudio':'pdiRequired')),
      make('p','',msg(supported?'studioHelp':'pdiHelp')));
    content.replaceChildren(state);
  }
  const actions=[];
  for(const [key,label,glyph] of [['field','findFields','text-search'],['add','addStep','plus']]){
    const button=make('button',''),shortcut=make('kbd','');
    button.type='button';button.dataset.tool=key;
    button.append(icon(glyph),make('span','',msg(label)),shortcut);
    tools.append(button);
    const target=()=>content.querySelector('#commands:not([hidden]) [data-command='+key+']:not([hidden]),#card-actions:not([hidden]) [data-card-action='+key+']:not([hidden])');
    button.onclick=()=>{
      const action=target();
      if(!action||action.disabled)return;
      action.click();
      expectFinder();
    };
    actions.push(()=>{
      const action=target();
      button.disabled=!action||action.disabled||!!proposal;
      const keyText=action?.querySelector('kbd')?.textContent||'';
      shortcut.hidden=!keyText;
      if(shortcut.textContent!==keyText)shortcut.textContent=keyText;
      if(keyText)button.setAttribute('aria-keyshortcuts',keyText);
      else button.removeAttribute('aria-keyshortcuts');
    });
  }
  let flow='',reader,proposal=null,selectionVersion,timeout,queuedReview=false,focusFinder=false;
  function expectFinder(){focusFinder=performance.now()+2500;}
  const graph=()=>content.querySelector('#fk-diagram:not([hidden])');
  function updateReviewButton(){
    const map=graph(),checking=!!map?.querySelector('.fk-review:not([hidden])');
    const analyzing=ui.host.hasAttribute('data-bottleneck');
    heading.hidden=!flow||!!map&&!checking;
    verify.disabled=!flow||!!proposal||!!map?.hasAttribute('aria-busy');
    verify.setAttribute('aria-pressed',String(!analyzing&&checking));
    commands.diagram.setAttribute('aria-pressed',String(!analyzing&&!!map&&!checking));
  }
  verify.onclick=event=>{
    if(!graph()){
      event.stopPropagation();
      queuedReview=true;openDiagram();
    }
  };
  commands.diagram.onclick=()=>{queuedReview=false;};
  const admin=make('button','fk-open-sdk','SDK');
  admin.type='button';admin.onclick=()=>adminPanel.open('');
  const review=make('form','chat-review'),target=make('strong',''),before=make('div','chat-before');
  const labelAfter=make('label','',msg('chatAfter')),after=make('input','');
  after.type='text';after.maxLength=2000;labelAfter.append(after);
  const approvalActions=make('div','chat-actions'),cancel=make('button','',msg('cancel')),apply=make('button','chat-fill',msg('chatFill'));
  cancel.type='button';apply.type='submit';approvalActions.append(cancel,apply);
  review.hidden=true;
  const beforeLabel=make('small','',msg('chatBefore')),hint=make('small','',msg('chatCommitHint'));
  const routes=make('div','chat-routes');routes.hidden=true;
  routes.setAttribute('role','group');routes.setAttribute('aria-label',msg('routeChoose'));
  review.append(target,routes,beforeLabel,before,labelAfter,hint,approvalActions);
  sheet.append(review);
  const mcp=globalThis.flokyMcpPanel({ui,make,msg,sheet,title,openDiagram,requestRead,
    selectionVersion:()=>selectionVersion,reviewEdit,cancelEdit,agentEvent:()=>{},canConnect:()=>!!flow&&!proposal});
  if(adminPanel)sheet.querySelector('.agent-options').append(admin);
  function updateInput(){
    tools.hidden=!flow;
    actions.forEach(update=>update());
    updateReviewButton();
  }
  function bind(url,name){
    const label=name||msg('workspaceWaiting');
    if(title.textContent!==label)title.textContent=label;
    title.title=label;
    if(url!==flow){
      queuedReview=focusFinder=false;
      if(proposal)endReview(proposal.sending?'chatUnknown':'chatExpired');
      status.textContent='';
      flow=url;reader=url?globalThis.flokyFlowReader():null;selectionVersion=undefined;
      mcp.bind(!!flow);
    }
    updateInput();
  }
  function endReview(key,execution) {
    clearTimeout(timeout);
    if(proposal.plan?.draft)adminPanel.dismiss();
    if(proposal.report) {
      const state={draftSaved:'completed',draftRecovered:'expired',chatFilled:'filled',mcpCreated:'created',planCreated:'created',planPartial:'partial',
        planUnavailable:'unavailable',chatCanceled:'canceled',chatExpired:'expired',chatUnavailable:'unavailable',mcpUnavailable:'unavailable'};
      proposal.report(execution?.state==='CONFLICT'?'conflict':key==='coreSaved'?'completed':state[key] || 'unknown',
        !proposal.plan?.draft && after.value.trim()!==proposal.original,execution);
    }
    if(proposal.plan && key==='chatCanceled') key='planCanceled';
    if(proposal.plan && key==='chatExpired') key='planExpired';
    proposal=null;review.hidden=true;
    routes.hidden=true;routes.replaceChildren();
    target.textContent=before.textContent=after.value='';
    const progress=execution?.requiresInspection ? ' '+msg('confirmedWrites')+' '+execution.completed : '';
    status.textContent=msg(key)+progress;
    updateInput();
  }
  function finish(request,result,execution) {
    if(!proposal?.sending || request!==proposal.request) return;
    if(proposal.plan) {
      endReview(({completed:'coreSaved',conflict:'chatExpired',created:'planCreated',partial:'planPartial',unavailable:'planUnavailable',stale:'chatExpired'})[result] || 'planUnknown',execution);
      return;
    }
    const copy=proposal.operation==='duplicate_action';
    const key={filled:'chatFilled',created:'mcpCreated',stale:'chatExpired',unavailable:copy?'mcpUnavailable':'chatUnavailable'}[result];
    endReview(key || (copy?'mcpUnknown':'chatUnknown'));
  }
  function validate() {
    apply.disabled=!proposal || proposal.sending || !!proposal.plan?.routes || (!proposal.plan && proposal.operation!=='duplicate_action' &&
      (!after.value.trim() || after.value.trim()===proposal.before));
  }
  after.oninput=validate;
  cancel.onclick=()=>{
    if(!proposal || proposal.sending) return;
    endReview('chatCanceled');verify.focus();
  };
  review.onkeydown=event=>{
    if(event.isComposing || event.keyCode===229) return;
    if(event.key==='Escape') {event.preventDefault();cancel.click();}
    if(event.key==='Enter' && (event.target===after || event.repeat)) {event.preventDefault();apply.focus();}
  };
  review.onsubmit=event=>{
    event.preventDefault();
    if(!proposal || proposal.sending || apply.disabled) return;
    refresh();
    if(!proposal) return;
    if(proposal.report && Date.now()>=proposal.expires) {endReview('chatExpired');return;}
    clearTimeout(timeout);
    if(proposal.plan?.routes) return;
    for(const b of routes.querySelectorAll('button')) b.disabled=true;
    proposal.report?.('applying',after.value.trim()!==proposal.original,undefined,proposal.plan?.selected);
    proposal.sending=true;apply.disabled=cancel.disabled=after.disabled=true;
    const {request,control,before,operation,plan,name}=proposal;
    timeout=setTimeout(()=>finish(request,'unknown'),plan?170000:4000);
    try {applyEdit({request,control,before,operation,value:after.value.trim(),selectionVersion,plan,name});}
    catch {finish(request,'unknown');}
  };
  function cancelEdit() {
    if(proposal?.report && !proposal.sending) endReview('chatExpired');
  }
  function renderPreview(preview) {
    beforeLabel.textContent=msg('corePreview');
    before.replaceChildren();
    for(const [i,rows] of preview.entries()) {
      if(!rows.length) continue;
      const section=make('div','chat-tree');
      section.append(make('strong','',msg(i?'flowAfter':'flowBefore')));
      for(const row of rows) {
        const node=make('div',row.changed?'changed':'',row.text);
        node.style.marginInlineStart=Math.min(row.depth,8)*10+'px';
        section.append(node);
      }
      before.append(section);
    }
    before.scrollTop=0;
  }
  function renderOptions(plan) {
    const current=proposal;
    routes.hidden=false;routes.replaceChildren();
    beforeLabel.textContent=msg('routeChoose');before.replaceChildren();
    for(const [index,option] of plan.routes.entries()) {
      const button=make('button','chat-route');
      button.type='button';button.setAttribute('aria-pressed','false');
      const label=option.title || msg('route'+option.key);
      const detail=option.impact || msg('route'+option.key+'Detail');
      const suffix=option.priority?' · P'+option.priority:option.next?' · '+option.next:'';
      button.append(make('strong','',label+suffix),make('span','',detail));
      if(plan.recommended===index+1) button.append(make('small','route-reason',msg('routeReason_'+plan.reason)));
      button.onclick=()=>{
        if(current!==proposal || current.sending) return;
        refresh();
        if(current!==proposal) return;
        if(Date.now()>=current.expires) {endReview('chatExpired');return;}
        current.plan=globalThis.flokyCore.selectRoute(plan,index);
        for(const b of routes.children) b.setAttribute('aria-pressed',String(b===button));
        renderPreview(current.plan.preview);
        validate();
      };
      routes.append(button);
    }
  }
  function reviewEdit(graph,operation,value,report,plan) {
    if(proposal || !flow) return 'busy';
    const context=reader.read(graph,title.textContent);
    if(plan?.draft){
      if(!adminPanel || adminPanel.busy || context.steps.length || context.notice)return 'unsupported';
      const active=proposal={plan,report,session:context.session,revision:context.revision,name:context.name,selectionVersion};

      updateInput();
      timeout=setTimeout(cancelEdit,300000);
      adminPanel.open('',{draft:plan.draft,before:review,
        saving(){if(proposal===active){active.sending=true;clearTimeout(timeout);report('applying',false);}},
        done(key){if(proposal===active)endReview(key);}});
      return;
    }
    if(plan) {
      if(operation==='build_incident' && context.steps.length ||
          operation==='append_if_log' && context.trigger!=='Incident Created' ||
          ['create_incident','create_draft'].includes(operation) && context.name===plan.flow_name) return 'unsupported';
      proposal={request:crypto.randomUUID(),session:context.session,revision:context.revision,name:context.name,
        operation,plan,selectionVersion,control:context.selected};
      const create=['create_incident','create_draft'].includes(operation);
      target.textContent=create ? msg('planNew')+' · '+plan.flow_name : context.name;
      beforeLabel.textContent=msg('planChanges');
      beforeLabel.hidden=before.hidden=false;
      before.textContent=[create && msg('planApp')+' · '+plan.application,
        operation!=='create_draft' && (create || operation==='build_incident') && 'Trigger · Incident Created',
        plan.priority && 'If · Incident Record → Priority is '+plan.priority,
        plan.message && (plan.priority?'↳ ':'')+'Global Log · '+plan.message].filter(Boolean).join('\n');
      if(operation==='core') {
        if(plan.routes) renderOptions(plan);
        else renderPreview(plan.preview);
      }
      labelAfter.hidden=true;after.value='';
      hint.textContent=msg(operation==='core'?'coreHint':create?'planNewHint':'planHint');
      if(plan.notifyRef) hint.textContent+=' '+msg(plan.subject?'subjectScope':'notifyScope');
      if(plan.continueOnError) hint.textContent+=' '+msg('lookupErrorScope');
      if(plan.recovery) {
        target.textContent=msg(plan.recovery==='undo'?'undoBatch':'redoBatch')+' · '+context.name;
        hint.textContent+=' '+msg('recoveryHint');
      }
      apply.textContent=msg(plan.routes?'routeApprove':create?'planNew':'planApply');
      cancel.disabled=false;validate();
      review.hidden=false;
    } else {
      const step=context.steps.find(s=>s.ref===context.selected);
      if(!step || operation==='duplicate_action' && step.kind!=='Action') return 'stale';
      if(operation==='set_annotation' && step.annotation===value) return 'unchanged';
      if(preview(value,context,operation)) return 'stale';
    }
    Object.assign(proposal,{report,original:value,expires:Date.now()+300000});
    if(!plan) target.textContent='MCP · '+target.textContent;
    updateInput();
    timeout=setTimeout(cancelEdit,300000);
    status.textContent='';
    cancel.focus();
  }
  function preview(value,context,operation='set_annotation') {
    const copy=operation==='duplicate_action';
    const {step,ancestors}=globalThis.flokyFlowSelection(context,{annotation:true});
    if(!step) return msg('chatNoSelection');
    if(!copy && (!value || /[\r\n]/.test(value) || value.length>after.maxLength)) return msg('chatNoteUsage');
    proposal={operation,request:crypto.randomUUID(),session:context.session,revision:context.revision,name:context.name,
      control:step.ref,before:step.annotation,selectionVersion};
    target.textContent=[...ancestors.map(globalThis.flokyStepLabel),globalThis.flokyStepLabel(step),step.branch].filter(Boolean).join(' · ');
    beforeLabel.hidden=before.hidden=labelAfter.hidden=copy;
    beforeLabel.textContent=msg('chatBefore');
    hint.textContent=msg(copy?'mcpCopyHint':'chatCommitHint');
    apply.textContent=msg(copy?'mcpCopy':'chatFill');
    before.textContent=copy ? '' : step.annotation || msg('chatNoAnnotation');
    after.value=value;after.disabled=cancel.disabled=false;validate();
    review.hidden=false;
    if(!copy)after.focus();
  }
  function refresh(version=selectionVersion,changed=true){
    const map=graph();
    if(focusFinder>performance.now()){
      const input=content.querySelector('#finder:not([hidden]) input[role=combobox]');
      if(input){focusFinder=false;input.focus({preventScroll:true});input.select();}
    }
    if(queuedReview&&map?.querySelector('.fk-review')&&!verify.disabled){
      queuedReview=false;
      verify.click();
    }
    if(proposal&&!changed&&version===selectionVersion&&title.textContent===proposal.name)return;
    selectionVersion=version;
    if(!proposal||proposal.sending)return;
    const context=map?.querySelector('.fk-graph')&&!map.hasAttribute('aria-busy')?reader.read(map,title.textContent):null;
    if(context?.session!==proposal.session||context.revision!==proposal.revision||
       selectionVersion!==proposal.selectionVersion)endReview('chatExpired');
  }
  toolbar();updateInput();
  return {toolbar,empty,bind,refresh,finish,expectFinder,updateReviewButton,codex:mcp.codex,openConnections:mcp.toggleConnections,
    readResult:mcp.result,interpretGoal:mcp.interpretGoal};
};
