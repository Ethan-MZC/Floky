// Only this panel can grant access to its current editor. Neither the code
// nor the port is persisted or shared with content scripts.
globalThis.flokyMcpPanel=({ui,make,msg,sheet,title,openDiagram,requestRead,
    selectionVersion,reviewEdit,cancelEdit,agentEvent,canConnect})=>{
  const start=make('button','mcp-start',msg('mcpStart'));
  start.type='button';start.disabled=true;
  const agent=make('button','agent-start',msg('agentConnect'));
  agent.type='button';agent.title=msg('agentStart');
  const account=make('div','agent-account');
  const remote=globalThis.flokyProvider.create({make,msg,agentEvent});
  const other=make('button','ai-other ai-shortcut',msg('aiOther'));
  other.type='button';
  const signIn=make('button','agent-signin',msg('agentSignIn')),setup=make('button','agent-setup',msg('agentSetup'));
  signIn.type=setup.type='button';
  const offline=make('button','offline',msg('aiOffline'));
  offline.type='button';offline.onclick=()=>{expand(false);preferences.focus();};
  const options=make('div','agent-options');
  function icon(d) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
        'stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))
      svg.setAttribute(key,value);
    path.setAttribute('d',d);svg.append(path);return svg;
  }
  // Packaged, offline Lobe Icons. The IDs also select a provider profile.
  function logo(id) {
    const color=['codex','gemini','claude'].includes(id);
    const img=make('img',color?'ai-logo':'ai-logo mono');
    img.src='vendor/lobe-icons/'+id+(color?'-color':'')+'.svg';img.alt='';
    return img;
  }
  function option(button,help,d) {
    const tile=make('span','provider-icon'),copy=make('span','provider-copy');
    tile.append(typeof d==='string'?icon(d):d);
    copy.append(make('b','',button.textContent),make('small','',msg(help)));
    button.classList.add('provider-choice');
    button.replaceChildren(tile,copy,icon('m9 6 6 6-6 6'));
    account.append(button);
  }
  option(agent,'agentDisclosure',logo('codex'));
  const cliButtons=[];
  for(const [id,name,help,confirm] of [
    ['claude','Claude Code','cliClaudeHelp','cliClaudeConfirm'],
    ['gemini','Gemini CLI','cliGeminiHelp','cliGeminiConfirm']
  ]) {
    const button=make('button','cli-start',name);
    button.type='button';button.dataset.cli=id;
    button.onclick=()=>{
      if(!canConnect() || account.hidden || button.disabled) return;
      cli={id,name,confirm,ready:false};
      show(confirm);ok.focus();
    };
    option(button,help,logo(id));
    cliButtons.push(button);
  }
  option(start,'aiMcpHelp',logo('mcp'));
  option(offline,'aiOfflineHelp','M4 16V6q0-1 1-1h14q1 0 1 1v10ZM2 19h20m-13-9 2 2 4-4');
  signIn.prepend(icon('M12 4h6q2 0 2 2v12q0 2-2 2h-6M3 12h12m-5-5 5 5-5 5'));
  setup.prepend(icon('M4 4h5q3 0 3 3 0-3 3-3h5v15h-5q-3 0-3 2 0-2-3-2H4Zm8 3v14'));
  options.append(signIn,setup);account.append(options);
  title.before(icon('M3 3h6v6H3zM15 15h6v6h-6zM6 9v6q0 3 3 3h6'));
  const preferences=make('button','agent-preferences',msg('agentPreferences'));
  preferences.type='button';
  preferences.setAttribute('aria-controls','fk-connection');
  const quick=make('button','agent-quick',msg('agentConnect'));
  quick.type='button';quick.title=msg('agentDisclosure');
  quick.prepend(logo('codex'));
  quick.onclick=()=>agent.click();
  const controls=make('div','agent-controls');
  controls.append(quick,preferences);title.after(controls);
  const codex=new EventTarget();
  codex.connect=()=>account.hidden?openConnections():agent.click();
  function openProfile(id) {
    if(!canConnect() || account.hidden) return;
    remote.select.value=id;
    remote.select.onchange();
    show('aiSelect');remote.select.focus();
  }
  function shortcut(id,name) {
    const button=make('button','ai-shortcut');
    button.type='button';button.dataset.provider=id;
    button.title=name;button.setAttribute('aria-label',name);
    button.append(logo(id));
    button.onclick=()=>{
      if(!canConnect() || account.hidden) return;
      if(id==='codex') return agent.click();
      openProfile(id);
    };
    return button;
  }
  const names=Object.fromEntries([...remote.select.options].map(o=>[o.value,o.textContent]));
  const providers=make('div','ai-profiles');
  for(const [id,name] of Object.entries(names)) if(id!=='other') {
    const label=['claude','gemini'].includes(id)?name+' API':name;
    const b=shortcut(id,label);
    b.append(make('span','',label));providers.append(b);
  }
  other.prepend(icon('M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1'));
  providers.append(other);cliButtons.at(-1).after(providers);
  const box=make('form','mcp-box'),status=make('small',''),code=make('input','mcp-code');
  box.id='fk-connection';
  const disclosure=make('small','ai-update-notice',msg('aiUpdateNotice'));
  function expand(open) {
    preferences.setAttribute('aria-expanded',String(open));
    box.hidden=!open;
  }
  function openConnections() {
    expand(true);
    (account.hidden?!remote.form.hidden?remote.select:challenge?code:!settings.hidden&&!model.disabled?model:ok.hidden?stop:ok:agent).focus();
  }
  function toggleConnections(){box.hidden?openConnections():expand(false);}
  preferences.onclick=toggleConnections;
  box.addEventListener('keydown',event=>{
    if(event.key==='Escape' && !event.isComposing && !preferences.hidden) {
      event.preventDefault();expand(false);preferences.focus();
    }
  });
  status.setAttribute('role','status');
  code.placeholder=msg('mcpCode');code.setAttribute('aria-label',code.placeholder);
  code.inputMode='numeric';code.maxLength=8;code.autocomplete='off';code.pattern='[0-9]{8}';
  const actions=make('div','chat-actions'),stop=make('button','mcp-stop'),ok=make('button','chat-fill');
  const changeAI=make('button','ai-switch',msg('aiSwitch'));
  changeAI.type='button';changeAI.title=msg('aiSwitchHint');
  changeAI.onclick=()=>{if(canConnect() && (!chat || goalTurn?.map)) {close();openConnections();}};
  stop.type='button';ok.type='submit';
  const settings=make('div','agent-settings'),model=make('select','agent-model'),effort=make('select','agent-effort');
  for(const [key,select] of [['agentModel',model],['agentEffort',effort]]) {
    const label=make('label','',msg(key));
    label.append(select);settings.append(label);
  }
  const install=make('div','agent-install'),id=make('code','',chrome.runtime.id);
  const copy=make('button','',msg('agentCopyId'));
  copy.type='button';
  copy.onclick=async()=>{
    try {await navigator.clipboard.writeText(chrome.runtime.id);copy.textContent=msg('chatCopied');}
    catch {copy.textContent=msg('chatCopyFailed');}
  };
  install.append(id,copy);
  actions.append(changeAI,stop,ok);box.append(disclosure,status,code,install,remote.form,actions,settings,account);sheet.prepend(box);
  const permission=make('label','catalog-permission'),allow=make('input','catalog-allow');
  allow.type='checkbox';permission.append(allow,msg('catalogAllow'));box.append(permission);
  const scriptPermission=make('label','catalog-permission'),nativeOnly=make('input','native-only');
  nativeOnly.type='checkbox';scriptPermission.append(nativeOnly,msg('nativeOnly'));box.append(scriptPermission);
  const advanced=make('details','agent-advanced');
  advanced.append(make('summary','',msg('agentPreferences')));
  box.append(advanced);
  globalThis.flokyNativeOnly=()=>nativeOnly.checked;
  nativeOnly.onchange=()=>{cancelEdit();};
  let channel,reader,challenge,attempts,timer,pending,turn=0,session,pairedToken;
  let direct=false,chat=null,reviewRequest=null,models=[],login=null,explicitLogin=false,paused=false;
  let supportsGoal=false,supportsWorkflow=false,supportsMap=false,goalTurn=null;
  let cli=null;
  // Chrome caches the unpacked extension's locale catalog until a reload.
  // Use the bundled strings for newly added controls during a development update.
  if(!msg('agentSetup') || !msg('catalogAllow')) {
    const native=msg,lang=document.documentElement.lang.startsWith('ko')?'ko':'en';
    setup.hidden=true;
    fetch(chrome.runtime.getURL('_locales/'+lang+'/messages.json')).then(response=>response.json()).then(messages=>{
      msg=(key,args)=>native(key,args) || messages[key]?.message || '';
      setup.textContent=msg('agentSetup');setup.hidden=false;
      permission.lastChild.textContent=msg('catalogAllow');
      if(status.dataset.key) status.textContent=msg(status.dataset.key);
      copy.textContent=msg('agentCopyId');
    }).catch(()=>{});
  }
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
    const connected=!!reader || remote.active || !!cli?.ready;
    changeAI.hidden=!connected;
    const selecting=key==='aiSelect';
    disclosure.hidden=!!key && !connected;
    remote.form.hidden=!selecting;
    remote.form.inert=false;
    ok.disabled=false;
    start.hidden=agent.hidden=account.hidden=!!key;
    const id=cli?cli.id:remote.active?remote.select.value:direct?'codex':'mcp';
    const name=cli?cli.name:remote.active?remote.name:direct?'Codex':'MCP';
    preferences.title=msg(connected?'agentPreferences':'aiConnect');
    preferences.setAttribute('aria-label',connected?name+' · '+msg('aiConnected')+' · '+preferences.title:preferences.title);
    quick.hidden=!!key || agent.disabled;
    preferences.replaceChildren(icon('m6 9 6 6 6-6'));
    if(quick.hidden)preferences.prepend(make('span','',connected?name:preferences.title));
    if(connected && id!=='other') preferences.prepend(logo(id));
    preferences.classList.toggle('connected',connected);
    status.hidden=actions.hidden=!key;
    const ready=direct && !!reader;
    expand(!!key && (!connected || ready || remote.active || !!cli));
    status.dataset.key=key || '';
    if(key==='mcpStarting')globalThis.flokyLoading.show(status,msg(cli?'aiTesting':key));
    else status.textContent=key ? msg(key) || msg(key==='agentChatGPT'?'agentActive':'agentDisclosure') : '';
    install.hidden=!['agentSetupInfo','agentFailed','mcpFailed','agentUpdate','cliHelper'].includes(key);
    const download=install.querySelector('.helper-download');
    if(install.hidden)download?.remove();
    else if(!download)install.prepend(globalThis.flokyHelperDownload(msg));
    copy.textContent=msg('agentCopyId');
    permission.hidden=!!cli || remote.active || !msg('catalogAllow') || !connected && !['agentDisclosure','mcpDisclosure','agentLoginDisclosure'].includes(key);
    scriptPermission.hidden=permission.hidden || !msg('nativeOnly');
    stop.textContent=msg(connected?'mcpStop':'cancel');
    box.classList.toggle('is-connected',connected);
    settings.hidden=!ready;
    advanced.hidden=!ready;
    advanced.open=false;
    (ready?advanced:box).append(permission,scriptPermission);
    if(ready) {
      box.scrollTop=sheet.scrollTop=0;
      (model.disabled?preferences:model).focus({preventScroll:true});
    }
    codex.ready=ready || remote.active || !!cli?.ready;
    codex.provider=codex.ready?name:'';
    codex.session=codex.ready?turn:null;
    codex.available=!key && !agent.disabled;
    codex.dispatchEvent(new Event('change'));
    code.hidden=!challenge;code.required=!!challenge;code.value='';
    ok.hidden=!['mcpDisclosure','agentDisclosure','agentLoginRequired','agentLoginDisclosure'].includes(key) && !challenge;
    ok.textContent=msg(challenge?'mcpApprove':key==='agentLoginRequired' || explicitLogin?'agentSignIn':direct?'agentConnect':'mcpConnect');
    if(selecting || (cli && key===cli.confirm)) {ok.hidden=false;ok.textContent=msg('aiTest');}
    if(remote.active || cli?.ready) {
      status.textContent=cli?cli.name+' · '+msg('cliConnected'):remote.summary;
      changeAI.focus({preventScroll:true});
    }
    status.scrollTop=0;
    if(challenge) code.focus();
  }
  function close(key) {
    turn++;clearTimeout(timer);
    if(remote.active || cli?.ready) agentEvent({type:'disconnect'});
    cli=null;
    remote.reset();
    supportsGoal=false;goalTurn?.reject(Error('goalAiFailed'));goalTurn=null;
    paused=false;allow.checked=false;intent='';supportsDiscovery=false;
    globalThis.flokyResetCatalog?.();
    const old=channel;
    channel=reader=challenge=pending=session=pairedToken=chat=reviewRequest=null;
    login=null;explicitLogin=false;models=[];model.replaceChildren();effort.replaceChildren();
    if(proposals.size) cancelEdit();
    if(direct) agentEvent({type:'disconnect'});
    direct=false;
    proposals.clear();
    old?.disconnect();show(key);
  }
  function bind(enabled) {
    for(const button of [other,start,agent,signIn,...cliButtons]) button.disabled=!enabled;
    close();
  }
  function pause() {
    if(!direct || !reader) return false;
    paused=true;session=null;intent='';
    globalThis.flokyResetCatalog?.();
    if(pending) {
      const {request}=pending;pending=null;
      channel.postMessage({request,error:'not_ready'});
    }
    return true;
  }
  function resume() {
    paused=false;
    if(reader) reader.invalidate();
  }
  function beginLogin() {
    clearTimeout(timer);timer=setTimeout(()=>close('agentLogin'),300000);
    login='opening';show('agentLoginWaiting');
    try {channel.postMessage({type:'agentLogin'});} catch {close('agentLogin');}
  }
  const batchKey=message=>JSON.stringify([message.operations,message.comparison,message.goal]);
  function propose(message,context,graph) {
    const {request,request_id,step_ref,revision,value,operation}=message;
    const plan=['plan','changes'].includes(message.type) ? message.plan : null;
    if(session!==context.session || (!plan && context.selected!==step_ref) || context.revision!==revision)
      return channel.postMessage({request,error:'stale'});
    if(proposals.size>=128) return channel.postMessage({request,error:'limit'});
    const edit={session,proposal_id:crypto.randomUUID(),step_ref:step_ref || null,state:'pending_review',user_modified:false};
    const origin=channel;
    let reviewed=plan;
    if(direct && globalThis.flokyEmptyDraft?.(context)){
      if(operation==='build_incident' && plan)
        reviewed={...plan,draft:{kind:operation,priority:plan.priority,message:plan.message}};
      if(!reviewed?.draft)return channel.postMessage({request,error:'unsupported_plan'});
    }
    const error=reviewEdit(graph,operation,value?.trim() || '',(state,modified,execution,selected)=>{
      if(selected && state==='applying') edit.selected_option=selected;
      if(execution) edit.execution=execution;
      edit.state=state;edit.user_modified=modified;
      // A sidebar-initiated turn stays open until Studio or the user answers.
      // External clients keep the original asynchronous proposal/status API.
      if(origin===channel && reviewRequest===request && state!=='applying') {
        reviewRequest=null;origin.postMessage({request,edit});
      }
    },reviewed);
    if(error) return channel.postMessage({request,error});
    proposals.set(request_id,{edit,revision,value,operation,plan:message.type==='changes'?batchKey(message):JSON.stringify(plan)});
    if(direct) reviewRequest=request;
    else channel.postMessage({request,edit});
  }
  let intent='',supportsDiscovery=false;
  allow.onchange=()=>{
    if(!allow.checked) {intent='';globalThis.flokyResetCatalog?.();cancelEdit();agentEvent({type:'clearChoice'});}
  };
  async function result(request,ready) {
    if(!pending || pending.request!==request) return;
    const message=pending;pending=null;
    const graph=ui.querySelector('#fk-diagram:not([hidden]):not([aria-busy])');
    if(!ready || !graph?.querySelector('.fk-graph')) {
      channel.postMessage({request,error:'not_ready'});return;
    }
    const context=reader.read(graph,title.textContent,selectionVersion());
    if(!['read','propose','plan'].includes(message.type)) {
      if(context.session!==message.session || context.revision!==message.revision)
        return channel.postMessage({request,error:'stale'});
      const origin=channel;
      pending=message;
      try {
        const needsCatalog=message.type==='actions' && ['instance','intent'].includes(message.scope) || !!message.action_ref || !!message.path ||
          message.type==='capabilities' && !!message.step_ref ||
          ['notify_existing','notification_subject'].includes(message.goal?.kind) ||
          message.operations && globalThis.flokyCore.batches(message).flat().some(op=>op.action_ref);
        if(needsCatalog && !allow.checked) throw Error('catalog_disabled');
        const data=await globalThis.flokyCoreRequest(message,context,graph.flokyStructure,direct);
        if(needsCatalog && !allow.checked) throw Error('catalog_disabled');
        if(channel!==origin || pending!==message) return;
        if(!graph.isConnected || reader.read(graph,title.textContent,selectionVersion()).revision!==context.revision)
          return channel.postMessage({request,error:'stale'});
        if(message.type==='changes') return propose({...message,operation:'core',plan:data,value:undefined,step_ref:undefined},context,graph);
        const reply={request,data};
        channel.postMessage(new TextEncoder().encode(JSON.stringify(reply)).length>256*1024 ? {request,error:'too_large'} : reply);
      } catch(e) {
        if(channel===origin && pending===message) {
          const allowed=['identity','dependency','dependency_cycle','incomplete','stale','unreachable','branch','condition','readonly','missing_target','invalid','invalid_field','unchanged','catalog_disabled','catalog_unavailable','limit',
            'catalog_denied','catalog_timeout','reference_cycle','depth','field_missing','trigger_required','recipient','clarify','sort_required','no_match_policy','duplicate_policy','list_scope',
            'script_permission','script_renumber','script_unresolved','return_type'];
          channel.postMessage({request,error:allowed.includes(e.message) || ['duplicate_route','ambiguous_pill'].includes(e.message)?e.message:'unsupported_plan'});
        }
      } finally {if(pending===message) pending=null;}
      return;
    }
    if(message.type!=='read') return propose(message,context,graph);
    session=context.session;
    const flow=globalThis.flokyMcpView(context,message.scope);
    // Enrich the first fresh read of this user turn, never a cached graph or a local draft.
    // Ordinary reads still work if metadata is unavailable or slow.
    if(direct && allow.checked && intent && chat) {
      const current=chat,origin=channel,text=intent;
      intent='';pending=message;
      let timeout;
      try {
        const discovery=await Promise.race([globalThis.flokySuggestActions(context.session,text),
          new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),6500);})]);
        if(discovery && allow.checked && chat===current) flow.discovery=discovery;
      } catch { /* Explicit instance search remains available to the agent. */ }
      finally {clearTimeout(timeout);if(pending===message) pending=null;}
      if(channel!==origin || chat!==current || paused || !session) return;
      if(!graph.isConnected || reader.read(graph,title.textContent,selectionVersion()).revision!==context.revision)
        return channel.postMessage({request,error:'stale'});
    }
    if(flow.discovery?.decision==='record_count')
      agentEvent({type:'recordCount'});
    const reply={request,flow};
    channel.postMessage(new TextEncoder().encode(JSON.stringify(reply)).length>256*1024 ?
      {request,error:'too_large'} : reply);
  }
  // CLI hosts have no Studio reader, MCP tools, edit requests or login URLs.
  function cliIncoming(message) {
    const {type,provider,reason,request,text}=message || {};
    const error=globalThis.flokyProvider.errorCode(Error(reason));
    if(!cli.ready) {
      if(type==='error') return close(error);
      if(type!=='connected' || provider!==cli.id) return close('cliFailed');
      clearTimeout(timer);cli.ready=true;
      show('cliConnected');agentEvent({type:'agentReady',provider:cli.name});
      return;
    }
    if(!['result','error'].includes(type)) return close('cliFailed');
    if(!goalTurn || request!==goalTurn.request) return;
    const current=goalTurn;goalTurn=null;
    if(type==='error') current.reject(Error(error));
    else if(typeof text!=='string' || text.length>65536) current.reject(Error('cliFailed'));
    else current.resolve(text);
  }
  function incoming(message) {
    if(cli) return cliIncoming(message);
    if(direct) {
      if(message?.type==='agentLoginRequired' && !reader && !login) {
        if(explicitLogin) return beginLogin();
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
        // A tab-specific side panel may unload on a tab change. Keep Studio
        // and the native callback listener alive in the original window.
        chrome.windows.create({url:url.href,type:'popup',width:560,height:740})
          .catch(()=>{if(current===turn) close('agentLogin');});
        return;
      }
      if(message?.type==='agentError') {
        const reason=['agentLogin','agentScope'].includes(message.reason)?message.reason:'agentFailed';
        if(reason==='agentFailed')return connectionFailed('agentError');
        return close(reason);
      }
      if(message?.type==='agentReady' && !reader) {
        if(explicitLogin && !login) return message.canSignIn ? beginLogin() : close('agentUpdate');
        if(login && (login!=='waiting' || message.chatgpt===false)) return close('agentLogin');
        clearTimeout(timer);login=null;reader=globalThis.flokyFlowReader();configure(message);
        // Previous Helpers strictly reject any extra fields in get_flow.
        supportsDiscovery=message.discovery===true;
        supportsGoal=message.goalReview===true && message.requirementIR==='1.0';
        supportsWorkflow=message.workflowIR==='1.0';
        supportsMap=message.mapIR==='1.1';
        show(message.chatgpt?'agentChatGPT':'agentActive');agentEvent(message);
        if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
        return;
      }
      if(!chat || !reader) return close('agentFailed');
      if(goalTurn && !['agentDelta','agentEnd'].includes(message?.type)) return close('agentScope');
      if(message?.type==='agentDelta' || message?.type==='agentEnd') {
        if(message.request!==chat || message.type==='agentDelta' &&
            (typeof message.text!=='string' || typeof message.item!=='string')) return close('agentFailed');
        if(goalTurn && message.type==='agentDelta') {
          if(goalTurn.item!==message.item) {goalTurn.item=message.item;goalTurn.text='';}
          goalTurn.text+=message.text;
          if(goalTurn.text.length>(goalTurn.map?32000:12000)) close('agentFailed');
          return;
        }
        if(message.type==='agentEnd') {
          // A canceled turn can end before a Studio read or review returns.
          // Drop the obsolete request without ending the underlying conversation.
          pending=null;
          if(reviewRequest) {reviewRequest=null;cancelEdit();}
          chat=null;intent='';model.disabled=!models.length;listEfforts(effort.value);
          if(goalTurn) {
            const item=goalTurn;goalTurn=null;
            if(message.state==='done') item.resolve(item.text);
            else item.reject(Error('goalAiFailed'));
            return;
          }
        }
        agentEvent(message);return;
      }
    }
    if(message?.type==='ready' && !reader && !challenge) {show('mcpWaiting');return;}
    const {type,request,scope,code:token}=message || {};
    if(!['read','propose','result','plan','changes','validate','capabilities','schema','pills','step','actions'].includes(type) ||
        typeof request!=='string' || !/^[a-f0-9-]{36}$/.test(request) ||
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
    if(paused) return channel.postMessage({request,error:'not_ready'});
    if(type!=='read' && (!session || session!==message.session))
      return channel.postMessage({request,error:'stale'});
    if(type==='result') {
      const hit=[...proposals.values()].find(p=>p.edit.proposal_id===message.proposal_id);
      return channel.postMessage(hit ? {request,edit:hit.edit} : {request,error:'missing'});
    }
    if(type==='changes' || type==='validate') {
      try {
        if(message.goal) {
          if(message.operations || message.comparison) throw Error('invalid');
          globalThis.flokyCore.goalRefs(message.goal);
        } else globalThis.flokyCore.batches(message);
      }
      catch(e) {return channel.postMessage({request,error:['clarify','limit','list_scope','duplicate_policy'].includes(e.message)?e.message:'invalid'});}
      if(type==='changes') {
        const id=message.request_id;
        if(typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return channel.postMessage({request,error:'invalid'});
        const prior=proposals.get(id);
        if(prior) return channel.postMessage(prior.operation==='core' && prior.revision===message.revision &&
          prior.plan===batchKey(message)?{request,edit:prior.edit}:{request,error:'conflict'});
      }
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
  function select(useCodex,authenticate=false) {
    if(!canConnect() || reader || account.hidden) return;
    direct=useCodex;explicitLogin=authenticate;
    allow.checked=false;
    if(direct && !authenticate)return connectNative();
    show(authenticate?'agentLoginDisclosure':direct?'agentDisclosure':'mcpDisclosure');ok.focus();
  }
  start.onclick=()=>select(false);
  other.onclick=()=>openProfile('other');
  agent.onclick=()=>select(true);
  signIn.onclick=()=>select(true,true);
  setup.onclick=()=>{if(!reader && !account.hidden) {show('agentSetupInfo');copy.focus();}};
  stop.onclick=()=>{close();preferences.focus();};
  async function connectProvider(listing) {
      if(box.hidden || ok.disabled || !canConnect()) return;
      const current=++turn;
      ok.disabled=true;globalThis.flokyLoading.show(status,msg(listing?'aiLoadingModels':'aiTesting'));remote.form.inert=true;
      try {
        await remote.connect(()=>turn===current,listing);
        if(turn!==current) return;
        if(listing) {status.textContent=msg('aiSelect');return;}
        show('aiConnected');
        agentEvent({type:'agentReady',provider:remote.name});
      } catch(e) {
        if(turn===current) status.textContent=msg(globalThis.flokyProvider.errorCode(e));
      } finally {
        if(turn===current) {
          remote.form.inert=false;ok.disabled=false;
          if(!remote.form.hidden) {
            if(listing) remote.picker.focus({preventScroll:true});
            box.scrollTop=0;
          }
        }
      }
  }
  remote.load.onclick=()=>connectProvider(true);
  function connectionFailed(stage,reason){
    if(cli) return close(cli.ready?'cliFailed':'cliHelper');
    close(direct?'agentFailed':'mcpFailed');
    // Chrome reports registration, permission and process failures separately.
    // Never include native payloads, account details or stack traces here.
    const detail=String(reason||'').split('\n')[0].slice(0,160);
    status.textContent+=' ['+stage+']'+(detail?' '+detail:'');
  }
  box.onsubmit=async event=>{
    event.preventDefault();
    if(!remote.form.hidden) return connectProvider(false);
    if(login==='required' && direct && channel) return beginLogin();
    if(challenge) {
      if(code.value!==challenge) return ++attempts>=3 ? close('mcpExpired') : show('mcpWrong');
      clearTimeout(timer);pairedToken=challenge;challenge=null;reader=globalThis.flokyFlowReader();
      show('mcpActive');
      if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
      return;
    }
    if(ok.hidden || box.hidden || start.disabled || channel || !canConnect()) return;
    return connectNative();
  };
  async function connectNative(){
    const current=++turn;
    show('mcpStarting');
    let stage='permissions.request';
    try {
      const allowed=await chrome.permissions.request({permissions:['nativeMessaging']});
      if(current!==turn) return;
      if(!allowed) return close('mcpDenied');
      stage='connectNative';
      channel=chrome.runtime.connectNative(cli?'com.floky.cli':direct?'com.floky.codex':'com.floky.bridge');
      if(direct) timer=setTimeout(()=>connectionFailed('timeout'),45000);
      channel.onMessage.addListener(message=>{if(current===turn) incoming(message);});
      channel.onDisconnect.addListener(()=>{
        const error=chrome.runtime.lastError?.message;
        if(current!==turn)return;
        if(error||direct||cli)connectionFailed('onDisconnect',error);
        else close();
      });
      if(cli) {
        timer=setTimeout(()=>close('aiTimeout'),110000);
        channel.postMessage({type:'connect',provider:cli.id});
      }
    } catch(e) {if(current===turn) connectionFailed(stage,e.message);}
  }
  window.addEventListener('pagehide',()=>close());
  bind(false);
  function ask(text,goal=false,explain=false,workflow=false,map=false) {
    if(remote.active) return !goal && remote.ask(text);
    if(paused || !direct || !reader || !channel || chat) return false;
    chat=crypto.randomUUID();
    intent=!goal && supportsDiscovery && allow.checked && globalThis.flokyCore.creationRequest(text) ? text : '';
    const request={type:goal?'agentGoal':'agentAsk',request:chat,text};
    if(explain) request.explain=true;
    if(workflow) request.workflow=true;
    if(map) request.map=true;
    if(model.value) request.model=model.value;
    if(effort.value) request.effort=effort.value;
    model.disabled=effort.disabled=true;
    try {channel.postMessage(request);return true;}
    catch {close('agentFailed');return false;}
  }
  async function interpretGoal(text,signal,sample=false) {
    if(cli?.ready) {
      if(goalTurn || signal.aborted) throw Error('goalAiBusy');
      const request=crypto.randomUUID();
      const kind=sample===true?'sample':sample || 'check';
      const abort=()=>{if(goalTurn?.request===request) interrupt();};
      signal.addEventListener('abort',abort,{once:true});
      try {
        return await new Promise((resolve,reject)=>{
          goalTurn={request,resolve,reject};
          try {channel.postMessage({type:'goal',request,kind,text});}
          catch {close('cliFailed');}
        });
      } finally {signal.removeEventListener('abort',abort);}
    }
    if(sample==='map' && !remote.active){
      if(!direct||!reader||!channel)throw Error('mapConnect');
      if(!supportsMap)throw Error('goalAiUpdate');
    }
    if(sample==='workflow' && (remote.active || !supportsWorkflow))throw Error('workflowCodex');
    if(remote.active) return remote.goal(text,signal,sample);
    if(!direct || !reader || !channel) throw Error('goalAiConnect');
    if(!supportsGoal) throw Error('goalAiUpdate');
    if(paused || chat || pending || reviewRequest || signal.aborted) throw Error('goalAiBusy');
    const cancel=()=>{if(goalTurn) interrupt();};
    signal.addEventListener('abort',cancel,{once:true});
    try {
      return await new Promise((resolve,reject)=>{
        goalTurn={resolve,reject,text:'',map:sample==='map'};
        if(!ask(text,sample!==true,sample==='explain',sample==='workflow',sample==='map')) {goalTurn=null;reject(Error('goalAiFailed'));}
      });
    } finally {signal.removeEventListener('abort',cancel);}
  }
  function interrupt() {
    if(cli && goalTurn) {
      const {reject,request}=goalTurn;goalTurn=null;
      reject(Error('agentStopped'));
      try {channel.postMessage({type:'stop',request});}
      catch {close('cliFailed');}
      return;
    }
    if(remote.active) return remote.interrupt();
    if(!direct || !chat || reviewRequest) return;
    try {channel.postMessage({type:'agentStop',request:chat});}
    catch {close('agentFailed');}
  }
  return {bind,result,ask,interrupt,pause,resume,interpretGoal,toggleConnections,codex};
};
