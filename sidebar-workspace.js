// The native sidebar owns its navigation and per-flow conversations.
globalThis.flokySidebarWorkspace=(ui,content,openDiagram,applyEdit,requestRead)=>{
  const msg=(key,args)=>chrome.i18n.getMessage(key,args);
  const make=(tag,cls,text)=>{
    const el=document.createElement(tag);el.className=cls;
    if(text) el.textContent=text;
    return el;
  };
  const title=make('div','flow-name');content.before(title);
  const label=msg('workspaceChat');
  const chatControl={tag:'button',attrs:{id:'fk-chat',type:'button','aria-label':label,title:label,
    'aria-controls':'fk-chat-view','aria-pressed':'false'},children:[{tag:'svg',
    attrs:{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.5','aria-hidden':'true'},
    children:[{tag:'path',attrs:{d:'M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9L4 21v-3.8a2 2 0 0 1-1-1.7v-9a2 2 0 0 1 2-2Z'},children:[]}]}]};
  const thread=make('div','chat-view'),log=make('div','chat-log');
  thread.id='fk-chat-view';
  log.setAttribute('role','log');log.setAttribute('aria-label',msg('workspaceChat'));log.setAttribute('aria-live','polite');
  const status=make('div','chat-status');
  status.setAttribute('role','status');
  const compose=make('form','chat-compose'),input=make('textarea',''),submit=make('button','chat-send');
  submit.type='submit';submit.title=msg('chatSend');submit.setAttribute('aria-label',submit.title);
  submit.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
  input.rows=2;input.maxLength=2000;input.placeholder=msg('chatPlaceholder');input.setAttribute('aria-label',input.placeholder);
  const tools=make('div','chat-prompts');
  for(const key of ['chatSummary','chatSelection']) {
    const button=make('button','',msg(key));button.type='button';
    button.onclick=()=>{ask(button.textContent,true);input.focus();};tools.append(button);
  }
  const note=make('button','',msg('chatAnnotate'));note.type='button';tools.append(note);
  note.onclick=()=>{
    if(globalThis.flokyAnnotationText(input.value.trim())===null) input.value=msg('chatNotePrefix')+' '+input.value;
    input.focus();save();updateInput();
  };
  const review=make('form','chat-review'),target=make('strong',''),before=make('div','chat-before');
  const labelAfter=make('label','',msg('chatAfter')),after=make('input','');
  after.type='text';after.maxLength=2000;labelAfter.append(after);
  const actions=make('div','chat-actions'),cancel=make('button','',msg('cancel')),apply=make('button','chat-fill',msg('chatFill'));
  cancel.type='button';apply.type='submit';actions.append(cancel,apply);
  review.hidden=true;
  const beforeLabel=make('small','',msg('chatBefore')),hint=make('small','',msg('chatCommitHint'));
  review.append(target,beforeLabel,before,labelAfter,hint,actions);
  const empty=make('div','chat-empty');
  const mark=make('img','chat-brand');mark.src='icons/floky-128.png';mark.alt='';
  empty.append(mark,make('h2','',msg('chatIntro')),make('p','',msg('chatIntroDetail')));
  const footer=make('div','chat-footer'),mode=make('small','chat-local',msg('chatLocal'));
  const halt=make('button','agent-halt',msg('agentStop'));
  halt.type='button';halt.hidden=true;
  footer.append(mode,halt,submit);
  compose.append(input,footer);thread.append(log,status,review,tools,compose);content.after(thread);
  let flow='',entries=[],pending=null,reader,proposal=null,selectionVersion,timeout;
  let local=null,answering=false,streamItem=null,renderTimer;
  const mcp=globalThis.flokyMcpPanel({ui,make,msg,footer,content,title,openDiagram,requestRead,
    selectionVersion:()=>selectionVersion,reviewEdit,cancelEdit,agentEvent,canConnect:()=>!!flow && !proposal && !pending});
  halt.onclick=()=>{halt.disabled=true;mcp.interrupt();};
  const key=()=> 'floky.chat.'+new URLSearchParams(location.search).get('tab')+'.'+flow;
  function save() {
    if(!flow || local) return;
    try {sessionStorage.setItem(key(),JSON.stringify({entries,draft:input.value}));} catch {}
  }
  function bubble(entry) {
    const el=make('div','chat-message '+entry.role),body=make('div','');
    if(entry.role==='user') body.textContent=entry.text;
    else globalThis.flokyRenderMarkdown(body,entry.text);
    el.append(make('small','',entry.role==='agent'?'Codex':msg(entry.role==='user'?'chatYou':'chatLocal')),body);
    return el;
  }
  function redraw() {
    clearTimeout(renderTimer);renderTimer=undefined;
    if(entries.length) compose.before(tools);
    else empty.append(tools);
    log.replaceChildren(...(entries.length ? entries.map(bubble) : [empty]));
    log.scrollTop=log.scrollHeight;
  }
  const followsChat=()=>log.scrollHeight-log.scrollTop-log.clientHeight<45;
  function flushStream() {
    if(renderTimer===undefined) return;
    clearTimeout(renderTimer);renderTimer=undefined;
    const follow=followsChat();
    globalThis.flokyRenderMarkdown(log.lastElementChild.lastElementChild,entries.at(-1).text);
    if(follow) log.scrollTop=log.scrollHeight;
  }
  function agentEvent(event) {
    if(event.type==='agentDelta') {
      if(!answering) return;
      if(event.item!==streamItem || entries.at(-1)?.role!=='agent') {
        streamItem=event.item;append('agent',event.text);
      } else {
        entries.at(-1).text+=event.text;
        // Parse complete source, even when a delimiter spans several deltas.
        renderTimer??=setTimeout(flushStream,60);
      }
      return;
    }
    if(event.type==='agentReady') {
      // A local note or unfinished prompt must never silently become an AI prompt.
      local={entries,draft:input.value};entries=[];input.value='';
    } else if(event.type==='disconnect') {
      if(!local) return;
      entries=local.entries;input.value=local.draft;local=null;
    } else if(event.type==='agentEnd') {
      flushStream();
      if(event.state!=='done' || !streamItem)
        append('reply',msg(event.state==='stopped'?'agentStopped':event.state==='invalidModel'?'agentModelError':'agentNoReply'));
    } else return;
    answering=false;streamItem=null;halt.disabled=false;
    mode.textContent=local?'Codex':msg('chatLocal');
    empty.querySelector('h2').textContent=msg(local?'agentIntro':'chatIntro');
    empty.querySelector('p').textContent=msg(local?'agentDetail':'chatIntroDetail');
    input.placeholder=msg(local?'agentPlaceholder':'chatPlaceholder');
    input.setAttribute('aria-label',input.placeholder);
    if(event.type!=='agentEnd') redraw();
    updateInput();
    if(local && content.hidden && !proposal) input.focus();
  }
  function updateView() {
    const inChat=content.hidden,hasDiagram=!!ui.querySelector('#fk-diagram:not([hidden])');
    const pressed=String(inChat);
    chatControl.attrs['aria-pressed']=pressed;
    ui.getElementById('fk-chat')?.setAttribute('aria-pressed',pressed);
    ui.getElementById('diagram')?.setAttribute('aria-pressed',String(!inChat && hasDiagram));
    title.hidden=!flow || !inChat && hasDiagram;
  }
  function choose(inChat) {
    content.hidden=inChat;thread.hidden=!inChat;updateView();
    ui.getElementById('resume-hint').hidden=true;
    if(inChat && flow) (proposal?.report ? cancel : proposal ? after : input).focus();
    if(inChat) log.scrollTop=log.scrollHeight;
  }
  ui.addEventListener('click',event=>{
    const id=event.target.closest('button')?.id;
    if(id==='fk-chat') choose(!content.hidden);
    if(id==='guide' && content.hidden) choose(false);
    if(id==='diagram' && content.hidden) {
      const alreadyOpen=!!ui.querySelector('#fk-diagram:not([hidden])');
      choose(false);
      if(alreadyOpen) event.stopImmediatePropagation();
    }
  });
  function bind(url,name) {
    const label=name || msg('workspaceWaiting');
    if(title.textContent!==label) title.textContent=label;
    title.title=label;
    if(url!==flow) {
      mcp.bind(!!url);
      if(pending) append('reply',msg('chatInterrupted'));
      if(proposal?.plan && proposal.sending) endReview('planSwitched');
      else if(proposal) endReview(proposal.sending?'chatUnknown':'chatExpired');
      save();reader=url ? globalThis.flokyFlowReader() : null;flow=url;entries=[];input.value='';pending=null;log.removeAttribute('aria-busy');
      selectionVersion=undefined;
      if(flow) {
        try {
          const saved=JSON.parse(sessionStorage.getItem(key()));
          if(Array.isArray(saved?.entries)) entries=saved.entries.filter(e=>['user','reply'].includes(e?.role) && typeof e.text==='string').slice(-60);
          input.value=typeof saved?.draft==='string'?saved.draft:'';
        } catch {}
      }
      redraw();
    }
    input.disabled=!flow;updateInput();
    updateView();
  }
  function append(role,text) {
    flushStream();
    const follow=role==='user' || followsChat();
    if(!entries.length) {compose.before(tools);empty.remove();}
    const entry={role,text};
    entries.push(entry);log.append(bubble(entry));
    if(entries.length>60) {entries.shift();log.firstElementChild.remove();}
    if(follow) log.scrollTop=log.scrollHeight;
    save();
  }
  function endReview(key) {
    clearTimeout(timeout);
    if(proposal.report) {
      const state={chatFilled:'filled',mcpCreated:'created',planCreated:'created',planPartial:'partial',
        planUnavailable:'unavailable',chatCanceled:'canceled',chatExpired:'expired',chatUnavailable:'unavailable',mcpUnavailable:'unavailable'};
      proposal.report(state[key] || 'unknown',after.value.trim()!==proposal.original);
    } else if(!input.value && key!=='chatFilled') input.value=msg('chatNotePrefix')+' '+after.value;
    proposal=null;review.hidden=true;tools.hidden=compose.hidden=false;
    target.textContent=before.textContent=after.value='';
    append('reply',msg(key));updateInput();
  }
  function finish(request,result) {
    if(!proposal?.sending || request!==proposal.request) return;
    if(proposal.plan) {
      endReview(({created:'planCreated',partial:'planPartial',unavailable:'planUnavailable',stale:'chatExpired'})[result] || 'planUnknown');
      return;
    }
    const copy=proposal.operation==='duplicate_action';
    const key={filled:'chatFilled',created:'mcpCreated',stale:'chatExpired',unavailable:copy?'mcpUnavailable':'chatUnavailable'}[result];
    endReview(key || (copy?'mcpUnknown':'chatUnknown'));
  }
  function validate() {
    apply.disabled=!proposal || proposal.sending || (!proposal.plan && proposal.operation!=='duplicate_action' &&
      (!after.value.trim() || after.value.trim()===proposal.before));
  }
  after.oninput=validate;
  cancel.onclick=()=>{
    if(!proposal || proposal.sending) return;
    endReview('chatCanceled');input.focus();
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
    proposal.report?.('applying',after.value.trim()!==proposal.original);
    proposal.sending=true;apply.disabled=cancel.disabled=after.disabled=true;
    const {request,control,before,operation,plan,name}=proposal;
    timeout=setTimeout(()=>finish(request,'unknown'),plan?95000:4000);
    try {applyEdit({request,control,before,operation,value:after.value.trim(),selectionVersion,plan,name});}
    catch {finish(request,'unknown');}
  };
  function cancelEdit() {
    if(proposal?.report && !proposal.sending) endReview('chatExpired');
  }
  function reviewEdit(graph,operation,value,report,plan) {
    if(pending || proposal || !flow) return 'busy';
    const context=reader.read(graph,title.textContent);
    if(plan) {
      if(operation==='build_incident' && context.steps.length ||
          operation==='append_if_log' && context.trigger!=='Incident Created' ||
          operation==='create_incident' && context.name===plan.flow_name) return 'unsupported';
      proposal={request:crypto.randomUUID(),session:context.session,revision:context.revision,name:context.name,
        operation,plan,selectionVersion,control:context.selected};
      const create=operation==='create_incident';
      target.textContent=create ? msg('planNew')+' · '+plan.flow_name : context.name;
      beforeLabel.textContent=msg('planChanges');
      beforeLabel.hidden=before.hidden=false;
      before.textContent=[create && msg('planApp')+' · '+plan.application,
        (create || operation==='build_incident') && 'Trigger · Incident Created',
        plan.priority && 'If · Incident Record → Priority is '+plan.priority,
        (plan.priority?'↳ ':'')+'Global Log · '+plan.message].filter(Boolean).join('\n');
      labelAfter.hidden=true;after.value='';
      hint.textContent=msg(create?'planNewHint':'planHint');
      apply.textContent=msg(create?'planNew':'planApply');
      cancel.disabled=false;validate();
      compose.hidden=tools.hidden=true;review.hidden=false;
    } else {
      const step=context.steps.find(s=>s.ref===context.selected);
      if(!step || operation==='duplicate_action' && step.kind!=='Action') return 'stale';
      if(operation==='set_annotation' && step.annotation===value) return 'unchanged';
      if(preview(value,context,operation)) return 'stale';
    }
    Object.assign(proposal,{report,original:value,expires:Date.now()+300000});
    target.textContent='MCP · '+target.textContent;
    timeout=setTimeout(cancelEdit,300000);
    choose(true);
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
    compose.hidden=tools.hidden=true;review.hidden=false;
    if(!thread.hidden) after.focus();
  }
  function refresh(version=selectionVersion,changed=true) {
    if(proposal && !changed && version===selectionVersion && title.textContent===proposal.name) return;
    selectionVersion=version;
    if(!pending && (!proposal || proposal.sending)) return;
    const graph=ui.getElementById('fk-diagram');
    const ready=graph && !graph.hidden && !graph.hasAttribute('aria-busy');
    const context=ready && graph.querySelector('.fk-graph') ? reader.read(graph,title.textContent) : null;
    if(proposal) {
      if(context?.session!==proposal.session || context.revision!==proposal.revision ||
          selectionVersion!==proposal.selectionVersion) endReview('chatExpired');
      return;
    }
    if(!ready) return;
    if(!context && !graph.querySelector('.fk-empty')) return;
    const value=globalThis.flokyAnnotationText(pending);
    const reply=!context ? msg('diagramReadFailed') : value===null ?
      globalThis.flokyFlowAnswer(pending,context,msg) : preview(value,context);
    pending=null;log.removeAttribute('aria-busy');
    if(reply) append('reply',reply);
    bind(flow,title.textContent);
  }
  function ask(text,shortcut=false) {
    text=text.trim();
    if(!flow || !text || pending || proposal || answering) return;
    if(local) {
      if(!mcp.ask(text)) return;
      if(!shortcut) input.value='';
      answering=true;streamItem=null;
      append('user',text);updateInput();
      if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
      return;
    }
    if(!shortcut) input.value='';
    append('user',text);pending=text;
    log.setAttribute('aria-busy','true');bind(flow,title.textContent);
    if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
    else refresh();
  }
  function updateInput() {
    const busy=!!pending || answering;
    submit.disabled=!flow || busy || !input.value.trim();
    submit.hidden=answering;halt.hidden=!answering;
    const progress=pending?msg('diagramLoading'):answering && !proposal?msg('agentThinking'):'';
    if(status.textContent!==progress) status.textContent=progress;
    for(const b of tools.children) b.disabled=!flow || busy;
  }
  input.oninput=()=>{save();updateInput();};
  input.onkeydown=e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229) {
      e.preventDefault();if(!e.repeat) ask(input.value);
    }
  };
  compose.onsubmit=e=>{e.preventDefault();ask(input.value);};
  choose(false);bind('','');redraw();
  return {bind,refresh,finish,chatControl,readResult:mcp.result};
};
