// The native sidebar owns its navigation and per-flow conversations.
globalThis.flokySidebarWorkspace=(ui,content,openDiagram)=>{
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
    button.onclick=()=>{ask(button.textContent);input.focus();};tools.append(button);
  }
  const empty=make('div','chat-empty');
  const mark=make('img','chat-brand');mark.src='icons/floky-128.png';mark.alt='';
  empty.append(mark,make('h2','',msg('chatIntro')),make('p','',msg('chatIntroDetail')));
  const footer=make('div','chat-footer');footer.append(make('small','chat-local',msg('chatLocal')),submit);
  compose.append(input,footer);thread.append(log,status,tools,compose);content.after(thread);
  let flow='',entries=[],pending=null;
  const key=()=> 'floky.chat.'+new URLSearchParams(location.search).get('tab')+'.'+flow;
  function save() {
    if(!flow) return;
    try {sessionStorage.setItem(key(),JSON.stringify({entries,draft:input.value}));} catch {}
  }
  function bubble(entry) {
    const el=make('div','chat-message '+entry.role);
    el.append(make('small','',msg(entry.role==='user'?'chatYou':'chatLocal')),make('div','',entry.text));
    return el;
  }
  function redraw() {
    if(entries.length) compose.before(tools);
    else empty.append(tools);
    log.replaceChildren(...(entries.length ? entries.map(bubble) : [empty]));
    log.scrollTop=log.scrollHeight;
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
    if(inChat && flow) input.focus();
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
      if(pending) append('reply',msg('chatInterrupted'));
      save();flow=url;entries=[];input.value='';pending=null;log.removeAttribute('aria-busy');
      if(flow) {
        try {
          const saved=JSON.parse(sessionStorage.getItem(key()));
          if(Array.isArray(saved?.entries)) entries=saved.entries.filter(e=>['user','reply'].includes(e?.role) && typeof e.text==='string').slice(-60);
          input.value=typeof saved?.draft==='string'?saved.draft:'';
        } catch {}
      }
      redraw();
    }
    input.disabled=!flow;submit.disabled=!flow || !!pending || !input.value.trim();
    const progress=pending ? msg('diagramLoading') : '';
    if(status.textContent!==progress) status.textContent=progress;
    for(const b of tools.children) b.disabled=!flow || !!pending;
    updateView();
  }
  function append(role,text) {
    entries.push({role,text});entries=entries.slice(-60);redraw();save();
  }
  function answer(question,graph) {
    const cards=Array.from(graph.querySelectorAll('button.fk-node:not(.fk-substep)'));
    const number=question.match(/(?:#\s*|\bstep\s+|^\s*)(\d+)\b|(\d+)\s*번/i);
    if(number || question===msg('chatSelection') || /selected|current step|선택|현재 단계/i.test(question)) {
      const card=number ? cards.find(n=>n.querySelector('.fk-step-number')?.textContent===(number[1] || number[2])) : graph.querySelector('.fk-node[aria-current=step]');
      if(!card) return msg(number?'chatMissingStep':'chatNoSelection');
      const line=[card.querySelector('.fk-step-number')?.textContent,card.querySelector('.fk-node-title')?.textContent].filter(Boolean).join(' · ');
      const lane=card.closest('.fk-lane')?.getAttribute('aria-label');
      const notes=Array.from(card.querySelectorAll('.fk-node-annotation,.fk-node-note'),n=>n.textContent);
      return [line,[card.querySelector('.fk-node-kind')?.textContent,lane].filter(Boolean).join(' · '),...notes].join('\n');
    }
    if(question===msg('chatSummary') || /요약|summary|summari[sz]e|overview/i.test(question)) {
      if(!cards.length) return msg('diagramEmpty');
      const counts=new Map();
      for(const card of cards) {
        const type=card.querySelector('.fk-node-kind')?.textContent;
        if(type) counts.set(type,(counts.get(type)||0)+1);
      }
      const parts=[title.textContent,[...counts].map(([type,n])=>type+' '+n).join(' · ')];
      const trigger=graph.querySelector('.fk-trigger .fk-node-title');
      if(trigger) parts.push('Trigger · '+trigger.textContent);
      const notice=graph.querySelector('.fk-diagram-notice')?.textContent;
      if(notice) parts.push(notice);
      return parts.join('\n');
    }
    return msg('chatSupported');
  }
  function refresh() {
    if(!pending) return;
    const graph=ui.getElementById('fk-diagram');
    if(!graph || graph.hidden || graph.hasAttribute('aria-busy')) return;
    if(!graph.querySelector('.fk-graph,.fk-empty')) return;
    const reply=graph.querySelector('.fk-graph') ? answer(pending,graph) : msg('diagramReadFailed');
    pending=null;log.removeAttribute('aria-busy');append('reply',reply);
    bind(flow,title.textContent);
  }
  function ask(text) {
    text=text.trim();
    if(!flow || !text || pending) return;
    input.value='';append('user',text);pending=text;
    log.setAttribute('aria-busy','true');bind(flow,title.textContent);
    if(ui.getElementById('fk-diagram')?.hidden) openDiagram();
    else refresh();
  }
  input.oninput=()=>{save();submit.disabled=!flow || !!pending || !input.value.trim();};
  input.onkeydown=e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229) {
      e.preventDefault();if(!e.repeat) ask(input.value);
    }
  };
  compose.onsubmit=e=>{e.preventDefault();ask(input.value);};
  choose(false);bind('','');redraw();
  return {bind,refresh,chatControl};
};
