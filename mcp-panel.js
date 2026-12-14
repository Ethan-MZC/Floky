// Only this panel can grant access to its current editor. Neither the code
// nor the port is persisted or shared with content scripts.
globalThis.flokyMcpPanel=({ui,make,msg,footer,content,title,openDiagram,requestRead,
    selectionVersion,reviewEdit,cancelEdit,agentEvent,canConnect})=>{
  const start=make('button','mcp-start',msg('mcpStart'));
  start.type='button';start.disabled=true;footer.lastElementChild.before(start);
  const agent=make('button','agent-start',msg('agentConnect'));
  agent.type='button';agent.title=msg('agentStart');start.before(agent);
  const box=make('form','mcp-box'),status=make('small',''),code=make('input','mcp-code');
  status.setAttribute('role','status');
  code.placeholder=msg('mcpCode');code.setAttribute('aria-label',code.placeholder);
  code.inputMode='numeric';code.maxLength=8;code.autocomplete='off';code.pattern='[0-9]{8}';
  const actions=make('div','chat-actions'),stop=make('button','mcp-stop'),ok=make('button','chat-fill');
  stop.type='button';ok.type='submit';
  const settings=make('div','agent-settings'),model=make('select','agent-model'),effort=make('select','agent-effort');
  for(const [key,select] of [['agentModel',model],['agentEffort',effort]]) {
    const label=make('label','',msg(key));
    label.append(select);settings.append(label);
  }
  actions.append(stop,ok);box.append(status,code,actions,settings);content.before(box);
  let channel,reader,challenge,attempts,timer,pending,turn=0,session,pairedToken;
  let direct=false,chat=null,reviewRequest=null,models=[],login=null;
  const proposals=new Map();
  function listEfforts(preferred) {
    const selected=models.find(m=>m.model===model.value);
    const levels=selected?.efforts || [];
    const known={low:'effortLow',medium:'effortMedium',high:'effortHigh',xhigh:'effortXHigh',minimal:'effortMinimal',
      none:'effortNone',max:'effortMax',ultra:'effortUltra',persistent:'effortPersistent'};
    effort.replaceChildren(...levels.map(level=>new Option(Object.hasOwn(known,level)?msg(known[level]):level,level)));
    if(!levels.length) effort.add(new Option(msg('agentDefault'),''));
    effort.value=levels.includes(preferred)?preferred:selected?.defaultEffort || levels[0] || '';
    effort.disabled=!!chat || !levels.length;
    model.title=model.selectedOptions[0]?.textContent || '';
  }
  model.onchange=()=>listEfforts();
  function configure(message) {
    models=Array.isArray(message.models)?message.models.filter(m=>typeof m?.model==='string' &&
      typeof m.label==='string' && Array.isArray(m.efforts) && m.efforts.every(v=>typeof v==='string')):[];
    model.replaceChildren(...models.map(m=>new Option(m.label,m.model)));
    if(!models.some(m=>m.model===message.model)) model.add(new Option(msg('agentDefault'),''),0);
    model.value=models.some(m=>m.model===message.model)?message.model:'';
    model.disabled=!models.length;
    listEfforts(message.effort);
  }
  function show(key) {
    start.hidden=agent.hidden=!!key;box.hidden=!key;
    status.textContent=key ? msg(key) : '';
    if(key==='agentFailed' || key==='mcpFailed') status.textContent+=' · ID '+chrome.runtime.id;
    const connected=!!reader;
    stop.textContent=msg(connected?'mcpStop':'cancel');
    box.classList.toggle('is-connected',connected);
    settings.hidden=key!=='agentActive';
    code.hidden=!challenge;code.required=!!challenge;code.value='';
    ok.hidden=!['mcpDisclosure','agentDisclosure','agentLoginRequired'].includes(key) && !challenge;
    ok.textContent=msg(challenge?'mcpApprove':key==='agentLoginRequired'?'agentSignIn':direct?'agentConnect':'mcpConnect');
    status.scrollTop=0;
    if(challenge) code.focus();
  }
  function close(key) {
    turn++;clearTimeout(timer);
    const old=channel;
    channel=reader=challenge=pending=session=pairedToken=chat=reviewRequest=null;
    login=null;models=[];model.replaceChildren();effort.replaceChildren();
    if(proposals.size) cancelEdit();
    if(direct) agentEvent({type:'disconnect'});
    direct=false;
    proposals.clear();
    old?.disconnect();show(key);
  }
  function bind(enabled) {close();start.disabled=agent.disabled=!enabled;}
  function propose(message,context,graph) {
    const {request,request_id,step_ref,revision,value,operation}=message;
    const plan=message.type==='plan' ? message.plan : null;
    if(session!==context.session || (!plan && context.selected!==step_ref) || context.revision!==revision)
      return channel.postMessage({request,error:'stale'});
    if(proposals.size>=128) return channel.postMessage({request,error:'limit'});
    const edit={session,proposal_id:crypto.randomUUID(),step_ref:step_ref || null,state:'pending_review',user_modified:false};
    const origin=channel;
    const error=reviewEdit(graph,operation,value?.trim() || '',(state,modified)=>{
      edit.state=state;edit.user_modified=modified;
      // A sidebar-initiated turn stays open until Studio or the user answers.
      // External clients keep the original asynchronous proposal/status API.
      if(origin===channel && reviewRequest===request && state!=='applying') {
        reviewRequest=null;origin.postMessage({request,edit});
      }
    },plan);
    if(error) return channel.postMessage({request,error});
    proposals.set(request_id,{edit,revision,value,operation,plan:JSON.stringify(plan)});
    if(direct) reviewRequest=request;
    else channel.postMessage({request,edit});
  }
  function result(request,ready) {
    if(!pending || pending.request!==request) return;
    const message=pending;pending=null;
    const graph=ui.querySelector('#fk-diagram:not([hidden]):not([aria-busy])');
    if(!ready || !graph?.querySelector('.fk-graph')) {
      channel.postMessage({request,error:'not_ready'});return;
    }
    const context=reader.read(graph,title.textContent,selectionVersion());
    if(message.type!=='read') return propose(message,context,graph);
    session=context.session;
    const flow=globalThis.flokyMcpView(context,message.scope);
    const reply={request,flow};
    channel.postMessage(new TextEncoder().encode(JSON.stringify(reply)).length>256*1024 ?
      {request,error:'too_large'} : reply);
  }
  function incoming(message) {
    if(direct) {
      if(message?.type==='agentLoginRequired' && !reader && !login) {
        clearTimeout(timer);timer=setTimeout(()=>close('agentLogin'),300000);
        login='required';show('agentLoginRequired');ok.focus();return;
      }
      if(message?.type==='agentLoginUrl' && !reader && login==='opening') {
        let url;
        try {url=new URL(message.url);} catch {return close('agentLogin');}
        if(!['https://auth.openai.com','https://chatgpt.com'].includes(url.origin) || url.username || url.password)
          return close('agentLogin');
        login='waiting';
        const current=turn;
        chrome.tabs.create({url:url.href}).catch(()=>{if(current===turn) close('agentLogin');});
        return;
      }
      if(message?.type==='agentError') {
        const reason=['agentLogin','agentScope'].includes(message.reason)?message.reason:'agentFailed';
        return close(reason);
      }
      if(message?.type==='agentReady' && !reader) {
        clearTimeout(timer);login=null;reader=globalThis.flokyFlowReader();configure(message);
        show('agentActive');agentEvent(message);
        if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
        return;
      }
      if(!chat || !reader) return close('agentFailed');
      if(message?.type==='agentDelta' || message?.type==='agentEnd') {
        if(message.request!==chat || message.type==='agentDelta' &&
            (typeof message.text!=='string' || typeof message.item!=='string')) return close('agentFailed');
        if(message.type==='agentEnd') {
          if(reviewRequest || pending) return close('agentFailed');
          chat=null;model.disabled=!models.length;listEfforts(effort.value);
        }
        agentEvent(message);return;
      }
    }
    if(message?.type==='ready' && !reader && !challenge) {show('mcpWaiting');return;}
    const {type,request,scope,code:token}=message || {};
    if(!['read','propose','result','plan'].includes(type) || typeof request!=='string' || !/^[a-f0-9-]{36}$/.test(request) ||
        type==='read' && !['selection','outline'].includes(scope) ||
        (!direct && (typeof token!=='string' || !/^\d{8}$/.test(token))) || pending || reviewRequest)
      return close('mcpFailed');
    if(!reader) {
      if(type!=='read') return close('mcpFailed');
      if(!challenge) {
        challenge=token;attempts=0;show('mcpPair');
        timer=setTimeout(()=>close('mcpExpired'),120000);
      }
      if(challenge!==token) return close('mcpFailed');
      channel.postMessage({request,error:'pairing_required'});return;
    }
    if(!direct && token!==pairedToken) return close('mcpFailed');
    if(type!=='read' && (!session || session!==message.session))
      return channel.postMessage({request,error:'stale'});
    if(type==='result') {
      const hit=[...proposals.values()].find(p=>p.edit.proposal_id===message.proposal_id);
      return channel.postMessage(hit ? {request,edit:hit.edit} : {request,error:'missing'});
    }
    if(type==='propose' || type==='plan') {
      const {value,operation,request_id,revision,step_ref}=message;
      const plan=type==='plan' ? globalThis.flokyFlowPlan(message) : null;
      const valid=type==='plan' ? plan && value===undefined && step_ref===undefined :
        operation==='duplicate_action' ? value===undefined :
        operation==='set_annotation' && typeof value==='string' && value.trim() && value.length<=2000 &&
          !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value);
      if(!valid || !Number.isSafeInteger(revision) || (!plan && typeof step_ref!=='string') ||
          typeof request_id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(request_id))
        return close('mcpFailed');
      const prior=proposals.get(request_id);
      if(prior) {
        const same=prior.revision===revision && prior.edit.step_ref===(step_ref || null) && prior.value===value &&
          prior.operation===operation && prior.plan===JSON.stringify(plan);
        return channel.postMessage(same ? {request,edit:prior.edit} : {request,error:'conflict'});
      }
      message={...message,plan};
    }
    // Never answer from a cached diagram. Wait for this editor's acknowledgement.
    pending=message;
    try {requestRead(request);} catch {close('mcpFailed');}
  }
  function select(useCodex) {
    if(!canConnect() || !box.hidden) return;
    direct=useCodex;show(direct?'agentDisclosure':'mcpDisclosure');ok.focus();
  }
  start.onclick=()=>select(false);
  agent.onclick=()=>select(true);
  stop.onclick=()=>{close();start.focus();};
  box.onsubmit=async event=>{
    event.preventDefault();
    if(login==='required' && direct && channel) {
      login='opening';show('agentLoginWaiting');
      try {channel.postMessage({type:'agentLogin'});} catch {close('agentLogin');}
      return;
    }
    if(challenge) {
      if(code.value!==challenge) return ++attempts>=3 ? close('mcpExpired') : show('mcpWrong');
      clearTimeout(timer);pairedToken=challenge;challenge=null;reader=globalThis.flokyFlowReader();
      show('mcpActive');
      if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
      return;
    }
    if(ok.hidden || box.hidden || start.disabled || channel || !canConnect()) return;
    const current=++turn;
    show('mcpStarting');
    try {
      const allowed=await chrome.permissions.request({permissions:['nativeMessaging']});
      if(current!==turn) return;
      if(!allowed) return close('mcpDenied');
      channel=chrome.runtime.connectNative(direct?'com.floky.codex':'com.floky.bridge');
      if(direct) timer=setTimeout(()=>close('agentFailed'),45000);
      channel.onMessage.addListener(message=>{if(current===turn) incoming(message);});
      channel.onDisconnect.addListener(()=>{
        const failed=!!chrome.runtime.lastError;
        if(current===turn) close(direct?'agentFailed':failed?'mcpFailed':null);
      });
    } catch {if(current===turn) close(direct?'agentFailed':'mcpFailed');}
  };
  window.addEventListener('pagehide',()=>close());
  bind(false);
  function ask(text) {
    if(!direct || !reader || !channel || chat) return false;
    chat=crypto.randomUUID();
    const request={type:'agentAsk',request:chat,text};
    if(model.value) request.model=model.value;
    if(effort.value) request.effort=effort.value;
    model.disabled=effort.disabled=true;
    try {channel.postMessage(request);return true;}
    catch {close('agentFailed');return false;}
  }
  function interrupt() {
    if(!direct || !chat || reviewRequest) return;
    try {channel.postMessage({type:'agentStop',request:chat});}
    catch {close('agentFailed');}
  }
  return {bind,result,ask,interrupt};
};
