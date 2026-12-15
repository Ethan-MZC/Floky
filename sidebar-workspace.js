// The native sidebar owns its navigation and per-flow conversations.
globalThis.flokySidebarWorkspace=(ui,content,openDiagram,applyEdit,requestRead,adminPanel,reviewChat)=>{
  const msg=(key,args)=>chrome.i18n.getMessage(key,args);
  const make=(tag,cls,text)=>{
    const el=document.createElement(tag);el.className=cls;
    if(text) el.textContent=text;
    return el;
  };
  const heading=make('div','flow-heading'),title=make('div','flow-name');
  heading.append(title);content.before(heading);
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
  const choice=make('div','chat-choice');
  const resumeGoal=make('button','',msg('resumeGoal')),discardGoal=make('button','',msg('discardGoal'));
  resumeGoal.type=discardGoal.type='button';
  const handoff=make('div','chat-choice');handoff.hidden=true;
  handoff.append(resumeGoal,discardGoal);
  choice.hidden=true;
  choice.append(make('strong','',msg('chooseCount')));
  for(const key of ['chooseOne','chooseAll']) {
    const route=make('button','',msg(key));route.type='button';
    route.onclick=()=>{ask(route.textContent,true);input.focus();};
    choice.append(route);
  }
  const quick=make('div','chat-quick'),tools=make('div','chat-prompts');
  const more=make('button','chat-more');
  more.type='button';more.title=msg('chatTools');more.setAttribute('aria-label',more.title);
  more.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  quick.id='fk-quick-actions';more.setAttribute('aria-controls',quick.id);
  function showTools(open) {
    quick.hidden=!open;more.setAttribute('aria-expanded',String(open));
    if(open) tools.firstElementChild.focus();
  }
  showTools(false);
  more.onclick=()=>showTools(quick.hidden);
  ui.addEventListener('pointerdown',e=>{
    if(!quick.hidden && !quick.contains(e.target) && !more.contains(e.target)) showTools(false);
  });
  ui.addEventListener('focusin',e=>{
    if(!quick.hidden && !quick.contains(e.target) && e.target!==more) showTools(false);
  });
  quick.onkeydown=e=>{
    if(e.key==='Escape') {e.preventDefault();e.stopPropagation();showTools(false);more.focus();}
  };
  quick.onclick=e=>{if(e.target.closest('button')) showTools(false);};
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
  const routes=make('div','chat-routes');routes.hidden=true;
  routes.setAttribute('role','group');routes.setAttribute('aria-label',msg('routeChoose'));
  review.append(target,routes,beforeLabel,before,labelAfter,hint,actions);
  const empty=make('div','chat-empty');
  const mark=make('img','chat-brand');mark.src='icons/floky-128.png';mark.alt='';
  empty.append(mark,make('h2','',msg('chatFocus')));
  const example=make('button','chat-example',msg('chatCheckDraft'));
  example.type='button';example.title=msg('chatCheckExample');quick.append(tools,example);
  example.onclick=()=>{if(!input.value.trim()) input.value=example.title;input.focus();save();updateInput();};
  const context=make('div','chat-context'),chip=make('div','chat-flow'),flowLabel=make('span','');
  chip.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><path d="M6.5 10v4a3.5 3.5 0 0 0 3.5 3.5h4"/></svg>';
  chip.append(flowLabel);
  const reviewControl={tag:'button',attrs:{id:'fk-flow-review',type:'button','aria-label':msg('reviewStart'),
    title:msg('reviewStart'),'aria-pressed':'false'},children:[{tag:'svg',
    attrs:{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','aria-hidden':'true'},
    children:[{tag:'path',attrs:{d:'M8 3H5q-2 0-2 2v3m13-5h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M7.5 12l3 3 6-6'},children:[]}]}]};
  function scanInChat() {
    if(!flow || pending || answering || proposal || reconnecting) return;
    if(thread.hidden) choose(true);
    const draft=input.value;
    ask(msg('chatCheckNow'));
    input.value=draft;save();updateInput();input.focus();
  }
  context.append(chip);
  const footer=make('div','chat-footer'),mode=make('small','chat-local',msg('chatLocal'));
  const halt=make('button','agent-halt',msg('agentStop'));
  halt.type='button';halt.hidden=true;
  footer.append(more,mode,halt,submit);
  compose.append(context,input,footer,quick);thread.append(log,status,choice,handoff,review,compose);content.after(thread);
  let flow='',entries=[],pending=null,reader,proposal=null,selectionVersion,timeout;
  let local=null,answering=false,streamItem=null,renderTimer,reconnecting=false;
  let goal,forget;
  function discard() {clearTimeout(forget);goal=null;handoff.hidden=true;}
  discardGoal.onclick=discard;
  resumeGoal.onclick=()=>{
    if(!local || !goal || answering || proposal || input.value || goal.origin!==new URL(flow).origin) return;
    input.value=goal.text;discard();updateInput();input.focus();
  };
  const mcp=globalThis.flokyMcpPanel({ui,make,msg,footer,content,title,openDiagram,requestRead,showChat:()=>choose(true),
    selectionVersion:()=>selectionVersion,reviewEdit,cancelEdit,agentEvent,canConnect:()=>!!flow && !proposal && !pending && !answering});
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
    el.append(make('small','',entry.role==='agent'?(local?.provider || 'Codex'):msg(entry.role==='user'?'chatYou':'chatLocal')),body);
    return el;
  }
  function redraw() {
    clearTimeout(renderTimer);renderTimer=undefined;
    showTools(false);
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
    if(event.type==='clearChoice') {choice.hidden=true;return;}
    if(event.type==='recordCount') {
      if(local && answering && !proposal && msg('chooseCount')) {choice.hidden=false;updateInput();}
      return;
    }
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
      local={entries,draft:input.value,provider:event.provider};entries=[];input.value='';
      if(goal && goal.origin!==new URL(flow).origin) discard();
      handoff.hidden=!goal || !!event.provider;
    } else if(event.type==='disconnect') {
      handoff.hidden=true;
      if(!local) return;
      if(pending?.check) {
        clearTimeout(pending.timer);pending=null;log.removeAttribute('aria-busy');
      }
      choice.hidden=true;entries=local.entries;input.value=local.draft;local=null;
    } else if(event.type==='agentEnd') {
      flushStream();
      if(event.state!=='done') choice.hidden=true;
      if(event.state!=='done' || !streamItem)
        append('reply',msg(event.state==='stopped'?'agentStopped':event.error || (event.state==='invalidModel'?'agentModelError':'agentNoReply')));
    } else return;
    answering=false;streamItem=null;halt.disabled=false;
    mode.textContent=local?local.provider || 'Codex':msg('chatLocal');
    empty.querySelector('h2').textContent=local?.provider || msg(local?'agentIntro':'chatFocus');
    input.placeholder=msg(local && !local.provider?'agentPlaceholder':'chatPlaceholder');
    input.setAttribute('aria-label',input.placeholder);
    if(event.type!=='agentEnd') redraw();
    updateInput();
    if(local && content.hidden && !proposal) input.focus();
  }
  function updateReviewButton() {
    const button=ui.getElementById('fk-flow-review');
    if(!button) return;
    const map=!content.hidden && ui.querySelector('#fk-diagram:not([hidden])');
    const checking=!!map && !!map.querySelector('.fk-review:not([hidden])');
    button.disabled=!flow || (map ? map.hasAttribute('aria-busy') : !!(pending || proposal || answering || reconnecting));
    button.title=msg('reviewStart')+(map?' (V)':'');
    button.setAttribute('aria-pressed',String(checking));
    button.setAttribute('aria-controls',map?'fk-review':thread.id);
    if(map) button.setAttribute('aria-keyshortcuts','V');
    else button.removeAttribute('aria-keyshortcuts');
    ui.getElementById('diagram')?.setAttribute('aria-pressed',String(!!map && !checking));
  }
  function updateView() {
    const inChat=content.hidden,hasDiagram=!!ui.querySelector('#fk-diagram:not([hidden])');
    const pressed=String(inChat);
    chatControl.attrs['aria-pressed']=pressed;
    ui.getElementById('fk-chat')?.setAttribute('aria-pressed',pressed);
    updateReviewButton();
    heading.hidden=!flow || inChat || hasDiagram;
    mcp.placeControls(inChat);
  }
  function choose(inChat) {
    showTools(false);
    content.hidden=inChat;thread.hidden=!inChat;updateView();
    ui.getElementById('resume-hint').hidden=true;
    if(inChat && flow) (proposal?.report ? cancel : proposal ? after : input).focus();
    if(inChat) log.scrollTop=log.scrollHeight;
  }
  ui.addEventListener('click',event=>{
    const id=event.target.closest('button')?.id;
    if(id==='fk-chat') choose(!content.hidden);
    if(id==='fk-flow-review' && (content.hidden || !ui.querySelector('#fk-diagram:not([hidden])'))) {
      event.stopImmediatePropagation();scanInChat();
    }
    if(id==='guide' && content.hidden) choose(false);
    if(id==='diagram' && content.hidden) {
      const alreadyOpen=!!ui.querySelector('#fk-diagram:not([hidden])');
      choose(false);
      if(alreadyOpen && !ui.querySelector('#fk-diagram .fk-review:not([hidden])')) event.stopImmediatePropagation();
    }
  });
  function endCheck(request,result) {
    if(request!==pending) return;
    clearTimeout(request.timer);
    pending=null;log.removeAttribute('aria-busy');halt.disabled=false;
    append('reply',result.text);updateInput();
    if(!result.open) return;
    const button=make('button','chat-result',msg('chatOpenCheck'));
    button.type='button';
    button.onclick=()=>{choose(false);result.open();};
    const reply=log.lastElementChild;
    reply.append(button);
    if(result.sample && local) {
      const rank=make('button','chat-result',msg('reviewRank'));
      rank.type='button';rank.title=msg('reviewRankHelp');
      rank.onclick=async()=>{
        if(pending || !result.valid()) return;
        const abort=new AbortController(),session=local;
        const timer=setTimeout(()=>abort.abort(),60000);
        rank.disabled=true;rank.textContent=msg('reviewReading');
        const valid=()=>session===local && reply.isConnected && result.valid();
        try {
          const text=await mcp.interpretGoal(result.sample.prompt,abort.signal,true);
          const outcomes={repeat:'reviewRepeat',end:'reviewEnd',finish:'reviewFinish'};
          const lines=result.sample.parse(text).map(c=>msg(outcomes[c.outcome])+' · #'+c.route.join(' → #'));
          if(valid()) rank.replaceWith(make('div','chat-sample',[msg('reviewSampleTitle'),...lines].join('\n')));
        } catch {
          if(valid()) {rank.disabled=false;rank.textContent=msg('reviewRankFailed');}
        } finally {clearTimeout(timer);log.scrollTop=log.scrollHeight;}
      };
      reply.append(rank);
    }
    log.scrollTop=log.scrollHeight;
  }
  async function check(request) {
    clearTimeout(request.timer);
    request.started=true;updateInput();
    try {
      const result=await reviewChat(request.question,request.ai);
      endCheck(request,result);
    } catch(e) {
      endCheck(request,{text:e.message===msg('reviewMismatch')?e.message:msg('reviewFailed')});
    }
  }
  function pause() {
    if(!flow || !local || !mcp.pause()) return false;
    if(pending?.check) endCheck(pending,{text:msg('chatInterrupted')});
    reconnecting=true;choice.hidden=true;
    if(proposal) endReview(proposal.sending?(proposal.plan?'planSwitched':'chatUnknown'):'chatExpired');
    input.disabled=true;updateInput();
    return true;
  }
  function bind(url,name,allowHandoff=true) {
    if(reconnecting) {
      reconnecting=false;
      if(url && url===flow) {
        mcp.resume();reader.invalidate();selectionVersion=undefined;
        if(local && content.hidden) requestAnimationFrame(()=>{if(local && !proposal && !thread.hidden) input.focus();});
      }
    }
    const label=name || msg('workspaceWaiting');
    if(title.textContent!==label) title.textContent=label;
    title.title=label;
    flowLabel.textContent=label;
    chip.title=msg('chatFlowHint')+' · '+label;
    if(url!==flow) {
      if(!allowHandoff)discard();
      if(allowHandoff && local && !local.provider && flow) {
        // Never carry tool results, history, approvals or references to another document.
        const request=entries.find(e=>e.role==='user')?.text;
        if(request && !/fk-step-\d+|action-[\da-f-]{36}|[a-f\d]{32}|https?:|\{\{/i.test(request)) {
          discard();goal={origin:new URL(flow).origin,text:request};
          forget=setTimeout(discard,300000);
        }
      }
      mcp.bind(!!url);
      if(pending) {clearTimeout(pending.timer);append('reply',msg('chatInterrupted'));}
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
    if(!entries.length) empty.remove();
    showTools(false);
    const entry={role,text};
    entries.push(entry);log.append(bubble(entry));
    if(entries.length>60) {entries.shift();log.firstElementChild.remove();}
    if(follow) log.scrollTop=log.scrollHeight;
    save();
  }
  function endReview(key,execution) {
    clearTimeout(timeout);
    if(proposal.plan?.draft)adminPanel.dismiss();
    if(proposal.report) {
      const state={draftSaved:'completed',draftRecovered:'expired',chatFilled:'filled',mcpCreated:'created',planCreated:'created',planPartial:'partial',
        planUnavailable:'unavailable',chatCanceled:'canceled',chatExpired:'expired',chatUnavailable:'unavailable',mcpUnavailable:'unavailable'};
      proposal.report(execution?.state==='CONFLICT'?'conflict':key==='coreSaved'?'completed':state[key] || 'unknown',
        !proposal.plan?.draft && after.value.trim()!==proposal.original,execution);
    } else if(!input.value && key!=='chatFilled') input.value=msg('chatNotePrefix')+' '+after.value;
    if(proposal.plan && key==='chatCanceled') key='planCanceled';
    if(proposal.plan && key==='chatExpired') key='planExpired';
    proposal=null;review.hidden=true;tools.hidden=compose.hidden=false;
    routes.hidden=true;routes.replaceChildren();
    target.textContent=before.textContent=after.value='';
    const progress=execution?.requiresInspection ? ' '+msg('confirmedWrites')+' '+execution.completed : '';
    append('reply',msg(key)+progress);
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
    if(pending || proposal || !flow) return 'busy';
    const context=reader.read(graph,title.textContent);
    if(plan?.draft){
      if(!adminPanel || adminPanel.busy || context.steps.length || context.notice)return 'unsupported';
      const active=proposal={plan,report,session:context.session,revision:context.revision,name:context.name,selectionVersion};
      compose.hidden=tools.hidden=choice.hidden=true;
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
      compose.hidden=tools.hidden=true;review.hidden=false;
    } else {
      const step=context.steps.find(s=>s.ref===context.selected);
      if(!step || operation==='duplicate_action' && step.kind!=='Action') return 'stale';
      if(operation==='set_annotation' && step.annotation===value) return 'unchanged';
      if(preview(value,context,operation)) return 'stale';
    }
    choice.hidden=true;
    Object.assign(proposal,{report,original:value,expires:Date.now()+300000});
    if(!plan) target.textContent='MCP · '+target.textContent;
    updateInput();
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
    if(pending?.check) {
      if(ready && !pending.started && graph.querySelector('.fk-graph,.fk-empty')) check(pending);
      return;
    }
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
    if(adminPanel && /^\/sdk(?:\s|$)/i.test(text)){
      adminPanel.open(text.slice(4).trim());
      input.value='';save();updateInput();return;
    }
    if(!shortcut && /^(?:(?:(?:지금|현재|열려\s*있는|열린|이)\s*)*(?:flow|플로우|흐름)(?:의)?\s*(?:이름)?(?:이|가|은|는)?\s*(?:뭐야|뭐지|뭔가요|알려줘|뭐예요)|what(?:'s| is) (?:the )?(?:name of (?:the )?)?(?:current|open|active) flow|what flow is open)[?!. ]*$/i.test(text)) {
      input.value='';append('user',text);append('reply',title.textContent);updateInput();return;
    }
    const question=shortcut?null:globalThis.flokyReviewPaths.reviewIntent(text);
    if(question!==null) {
      if(question.length>400) {status.textContent=msg('chatCheckLimit');return;}
      discard();choice.hidden=true;input.value='';
      log.querySelectorAll('.chat-result').forEach(button=>button.remove());
      append('user',text);
      const request=pending={check:true,question,ai:question && local?(local.provider || 'Codex'):''};
      request.timer=setTimeout(()=>endCheck(request,{text:msg('diagramReadFailed')}),15000);
      log.setAttribute('aria-busy','true');updateInput();
      if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
      else refresh();
      return;
    }
    if(local && !(local.provider && shortcut)) {
      if(!mcp.ask(text)) return;
      discard();
      choice.hidden=true;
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
    const busy=!!pending || answering || reconnecting;
    submit.disabled=!flow || busy || !input.value.trim();
    example.hidden=!!input.value.trim();
    submit.hidden=answering || !!(pending?.ai && pending.started);halt.hidden=!submit.hidden;
    const progress=reconnecting?msg('panelWaiting'):pending?.check?msg(pending.started && pending.ai?'goalAiWorking':'reviewReading'):pending?msg('diagramLoading'):answering && !proposal?msg('agentThinking'):'';
    if(status.textContent!==progress) status.textContent=progress;
    for(const b of tools.children) b.disabled=!flow || busy;
    more.disabled=!flow || busy;
    updateReviewButton();
    for(const b of choice.querySelectorAll('button')) b.disabled=!flow || busy || !!proposal;
    resumeGoal.disabled=busy || !!proposal || !!input.value;
  }
  input.oninput=()=>{save();updateInput();};
  input.onkeydown=e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229) {
      e.preventDefault();if(!e.repeat) ask(input.value);
    }
  };
  compose.onsubmit=e=>{e.preventDefault();ask(input.value);};
  choose(false);bind('','');redraw();
  function openConnections() {choose(true);mcp.openConnections();}
  return {bind,pause,refresh,finish,chatControl,reviewControl,updateReviewButton,openConnections,readResult:mcp.result,interpretGoal:mcp.interpretGoal};
};
