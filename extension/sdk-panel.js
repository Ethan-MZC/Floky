// A separate native connection for the local admin QA host. No AI or Studio write tools.
globalThis.flokyStudioSession=async (target,picker=false)=>{
  const [session]=await chrome.scripting.executeScript({target,world:'MAIN',args:[picker],func:async pickerNeeded=>{
    const headers={Accept:'application/json'};
    if(window.g_ck)headers['X-UserToken']=window.g_ck;
    const read=async path=>{
      const r=await fetch(location.origin+'/api/now/ui/'+path,
        {credentials:'same-origin',cache:'no-store',redirect:'error',headers,signal:AbortSignal.timeout(8000)});
      return r.ok?(await r.json()).result:null;
    };
    const [result,picker]=await Promise.all([read('user/current_user'),pickerNeeded?read('concoursepicker/updateset').catch(()=>null):null]);
    const user=result?.user_sys_id,selected=picker?.current;
    if(window.g_user?.userID && user!==window.g_user.userID)return null;
    const set=/^[a-f0-9]{32}$/.test(selected?.sysId)?{id:selected.sysId,
      name:typeof selected.name==='string'?selected.name.slice(0,160):''}:null;
    return {user,set};
  }});
  return session?.result;
};

globalThis.flokyAdminPanel=(ui,context,refreshSaved)=>{
  const ko=document.documentElement.lang.startsWith('ko'), tr=(k,e)=>ko?k:e;
  const make=(tag,text,cls='')=>{
    const el=document.createElement(tag);el.className=cls;
    if(text!==undefined)el.textContent=text;
    return el;
  };
  const box=make('dialog',undefined,'fk-sdk'),heading=make('h2','Global Log · Admin'),
    targetLabel=make('small'),body=make('div'),status=make('output'),close=make('button',tr('닫기','Close'));
  box.setAttribute('aria-label',heading.textContent);
  box.append(heading,targetLabel,body,status,close);ui.append(box);
  let channel,anchor,target,draft,inline,approved,epoch=0,writing=false,timeout;
  let currentSet,automaticSet,chooseOther=false;
  function reset(){
    epoch++;clearTimeout(timeout);channel?.disconnect();channel=null;
    anchor=target=draft=inline=approved=null;writing=false;body.replaceChildren();status.textContent='';
    currentSet=automaticSet=null;chooseOther=false;
    targetLabel.textContent='';box.classList.remove('fk-inline');box.append(close);ui.append(box);
  }
  function finish(state,notify=true){
    const owner=inline;
    if(box.open)box.close();
    reset();
    if(notify)owner?.done(state);
  }
  close.onclick=()=>finish(approved?'planUnknown':'chatCanceled');
  box.addEventListener('close',()=>{if(!box.open && anchor)finish(approved?'planUnknown':'chatCanceled');});
  box.oncancel=e=>{if(writing)e.preventDefault();};
  function buttons(...entries){
    const row=make('div',undefined,'sdk-actions');
    for(const [text,fn] of entries){
      const b=make('button',text);b.type='button';b.onclick=e=>{if(e.isTrusted)fn();};row.append(b);
    }
    body.append(row);
    return row;
  }
  function field(text,el){const label=make('label',text);label.append(el);body.append(label);return el;}
  const errors={
    target:tr('개발 PDI의 저장된 Flow 탭에서 열어 주세요.','Open a saved Flow on a development PDI.'),
    dirty:tr('초안을 저장하고 편집 창을 닫은 뒤 다시 시도하세요. Inactive / Draft 상태가 필요합니다.','Save your work and close open step editors. Inactive / Draft required.'),
    helper:tr('Floky Helper를 설치하고 이 확장 ID로 연결하세요.','Install Floky Helper for this extension ID.'),
    admin:tr('연결한 계정에서 활성 admin 역할을 확인하지 못했습니다.','Active admin role not verified.'),
    identity:tr('Studio와 SDK의 인스턴스 또는 계정이 다릅니다.','Studio and SDK accounts or instances differ.'),
    ineligible:tr('기본 Global 비활성 초안만 지원합니다.','Only inactive, unclaimed Global drafts are supported.'),
    set:tr('진행 중인 Global Update Set을 확인하세요.','Check your in-progress Global Update Set.'),
    pickerChanged:tr('ServiceNow의 현재 Update Set이 바뀌었거나 확인되지 않습니다. 저장하지 않았습니다. 다시 조회하세요.',
      'The current ServiceNow Update Set changed or could not be verified. Nothing saved. Read again.'),
    noLog:tr('이 메뉴는 기존 Log 문구만 수정합니다. 새 단계는 채팅에서 요청하세요.','This command edits existing Log messages. Request new steps in chat.'),
    notEmpty:tr('이미 단계가 있어 덮어쓰지 않았습니다. Studio를 새로고침하세요.','This draft already has steps. Reload Studio before continuing.'),
    invalidDraft:tr('지원되는 장애 알림, 우선순위별 로그 또는 트리거를 요청하세요.','Request an incident alert, priority log or trigger.'),
    package:tr('생성된 단계가 요청과 일치하지 않아 저장을 중단했습니다.','Generated steps did not match the request. Save blocked.'),
    unsupported:tr('지원하지 않는 초안 또는 Log 형식입니다.','Unsupported Flow or Log format.'),
    invalidText:tr('다른 일반 문구를 입력하세요.','Enter different, plain text.'),
    expired:tr('변경안이 만료됐습니다. 다시 검토하세요.','Review expired. Refresh to review again.'),
    conflict:tr('원본 또는 세트가 바뀌었거나 미확정 요청이 있습니다. 다시 조회하세요.','Draft or set changed, or a request is pending. Read again.'),
    unavailable:tr('계정, 네트워크 및 Helper 버전을 확인하세요.','Check your account, connection and Helper version.')
  };
  const reload=()=>send('inspect');
  function error(reason){
    if(!box.open)return;
    if(inline)box.append(close);
    clearTimeout(timeout);body.replaceChildren();
    status.textContent=writing?tr('저장 결과가 미확인 상태입니다. 다시 열어 결과를 확인하세요.','Save unconfirmed. Reopen to verify.'):
      errors[reason]||errors.unavailable;
    writing=false;close.disabled=false;
    if(inline && approved){
      close.textContent=tr('닫기','Close');if(channel)buttons([tr('저장 결과 확인','Check result'),()=>send('verify')]);return;}
    if(reason==='helper')body.append(globalThis.flokyHelperDownload((key,args)=>chrome.i18n.getMessage(key,args)),make('code',chrome.runtime.id));
    else if(channel && ['identity','admin','login'].includes(reason))buttons([tr('본인 계정 연결','Connect my account'),()=>send('authorize')]);
    else if(channel)buttons([tr('다시 조회','Read again'),reload]);
  }
  function valid(){
    const c=context();
    return box.open && anchor && c.doc===anchor.doc && c.url===anchor.url && c.name===anchor.name && !c.busy;
  }
  async function inspectPage(){
    if(!valid())throw Error('target');
    const {tabId,doc,url,name}=anchor,origin=new URL(url).origin;
    const flow=url.match(/(?:#\/flow-designer\/|sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f0-9]{32})\b/i)?.[1]?.toLowerCase();
    if(!flow || !/^https:\/\/dev\d+\.service-now\.com$/.test(origin))throw Error('target');
    const at={tabId,documentIds:[doc]};
    const [ready]=await chrome.scripting.executeScript({target:at,func:globalThis.flokyStudioBuild,args:[{operation:'inspect_core'},url,name]});
    if(ready?.result!=='ready')throw Error('dirty');
    // Read the picker in the editor's browser session. OAuth can have a different current set.
    const session=await globalThis.flokyStudioSession(at,true);
    const {user,set}=session||{};
    if(!valid() || !/^[a-f0-9]{32}$/.test(user) || target && user!==target.user)throw Error('identity');
    target={origin,user,flow,name};
    targetLabel.textContent=origin.slice(8)+' · '+name+' · '+flow.slice(-8)+' · '+tr('계정 ','Account ')+target.user.slice(-8);
    return set;
  }
  async function send(op,fields={}){
    const turn=epoch;
    if(inline)box.append(close);
    if(inline && ['inspect','verify','login'].includes(op))fields.draft=inline.draft;
    body.replaceChildren();
    if(inline && op==='prepare')summary(inline.draft);
    globalThis.flokyLoading.show(status,op==='approve'?tr('저장 및 서버 대조 중…','Saving and verifying…'):
      op==='prepare'?tr('단계와 입력값 검증 중…','Validating steps and inputs…'):tr('확인 중…','Checking…'));
    try {
      const selected=await inspectPage();
      if(turn!==epoch || !valid())return;
      if(['inspect','verify','login'].includes(op)){
        currentSet=selected;automaticSet=null;
      }
      if(automaticSet && ['prepare','approve'].includes(op) && selected?.id!==automaticSet)
        throw Error('pickerChanged');
      writing=op==='approve';close.disabled=writing;
      if(writing){approved=fields.request;inline?.saving();}
      channel.postMessage({op,target,...fields});
      timeout=setTimeout(()=>{if(turn===epoch){channel?.disconnect();channel=null;error('unavailable');}},150000);
    }catch(e){if(turn===epoch)error(e.message);}
  }
  // Only the Helper's list of in-progress Global sets is eligible. Never match
  // on display name or pick the first entry when the picker is unavailable.
  function eligible(sets){
    const matches=sets.filter(s=>s.id===currentSet?.id);
    return matches.length===1?matches[0]:null;
  }
  function setPicker(sets){
    const select=field('Global Update Set',make('select'));
    select.add(new Option(tr('저장할 세트 선택','Select a set'),''));
    for(const s of sets)select.add(new Option(s.name+' · '+s.id.slice(-8),s.id));
    const match=eligible(sets);
    if(match)select.value=match.id;
    else {
      const name=currentSet?.name || currentSet?.id?.slice(-8);
      body.append(make('small',name?
        tr('현재 세트 “'+name+'”은 진행 중인 Global 세트가 아닙니다. 이 초안에 사용할 세트를 선택하세요.',
          '“'+name+'” is not an in-progress Global set. Choose a set for this draft.'):
        tr('ServiceNow의 현재 세트를 확인할 수 없습니다. 저장할 세트를 선택하세요.',
          'Could not read the current ServiceNow set. Choose a set for this draft.')));
    }
    return select;
  }
  function summary(d){
    const items=make('ol');
    const add=(ko,en)=>items.append(make('li',tr(ko,en)));
    if(d.kind==='notify_existing'){
      add('신고자가 있는 새 장애가 등록되면','When a new incident has a caller');
      add('같은 신고자의 다른 활성 장애 중 생성 시각이 가장 최근인 한 건 조회','Find the newest other active incident for that caller');
      add('조회 결과와 해당 장애의 담당자 이메일이 모두 있을 때만 진행','Continue only with a match and an assignee email');
      add('기존 담당자에게 메일 발송','Email the matched assignee');
    }else{
      add('새 장애가 등록되면','When an incident is created');
      if(d.kind==='build_incident'){
        add('우선순위가 '+d.priority+'인 경우','If priority is '+d.priority);
        add('정보 로그 기록','Write an info log');
      }
    }
    body.append(items);
    if(d.kind!=='incident_created'){
      body.append(make('small',d.subject?tr('메일 제목','Subject'):tr('로그 문구','Log message')),
        make('pre',d.subject??d.message,'sdk-after'));
    }
    if(d.kind==='notify_existing')body.append(make('small',tr('조회 오류 시에도 다음 조건을 확인하며, 결과가 없으면 발송을 건너뜁니다.',
      'Lookup errors also continue to the check. No match skips delivery.')));
  }
  function reviewDraft(m){
    const d=inline.draft;
    const received=m.state==='editor'?m.draft:m.after;
    if(!received || Object.keys(received).length!==Object.keys(d).length ||
        !Object.entries(d).every(([k,v])=>received[k]===v))return error('helper');
    if(approved)return finish('planUnknown');
    if(m.state==='editor'){
      const match=eligible(m.sets);
      if(match && !chooseOther){
        automaticSet=match.id;
        return send('prepare',{set:match.id});
      }
      chooseOther=false;
      summary(d);
      const set=setPicker(m.sets);
      set.value='';
      set.onchange=()=>{if(set.value)send('prepare',{set:set.value});};
      buttons([tr('ServiceNow 선택 다시 확인','Recheck ServiceNow selection'),reload]);
    }else{
      if(automaticSet && m.set!==automaticSet)return error('conflict');
      summary(d);
      body.append(make('small',automaticSet?tr('ServiceNow에서 선택한 Update Set','Current ServiceNow Update Set'):'Global Update Set'));
      body.append(make('strong',m.setName+' · '+m.set.slice(-8)),
        make('small',tr('검증 완료 · Global 소유권을 유지합니다. 활성화, 실행, 발송 없이 저장합니다.',
          'Validated. Keeps Global ownership. No activation, execution or delivery.')));
      const row=buttons([tr('세트 변경','Change set'),()=>{chooseOther=true;reload();}],[tr('비활성 초안 저장','Save inactive draft'),()=>send('approve',{request:m.request})]);
      row.prepend(close);row.classList.add('sdk-confirm');
    }
    box.scrollTop=0;
  }
  function edit(m){
    const log=field(tr('변경할 Global Log','Global Log'),make('select'));
    for(const r of m.logs)log.add(new Option('#'+r.order+' · '+r.text.slice(0,44),r.id));
    const text=field(tr('새 문구','New message'),make('input'));text.maxLength=500;
    const suffix=make('small');body.append(suffix);
    const set=setPicker(m.sets);
    const change=()=>{
      const row=m.logs[log.selectedIndex];
      text.value=draft?.log===row.id?draft.text:row.text;
      suffix.textContent=row.suffix?tr('유지되는 참조 ','Preserved reference ')+row.suffix:'';
    };
    if(m.logs.some(x=>x.id===draft?.log))log.value=draft.log;
    else if(m.logs.length===1 && draft?.text)draft.log=log.value;
    change();log.onchange=change;
    const manual=draft?.manual && m.sets.some(x=>x.id===draft.set);
    if(manual)set.value=draft.set;
    automaticSet=set.value && !manual?set.value:null;
    set.onchange=()=>{automaticSet=null;};
    buttons([tr('SDK 연결 해제','Disconnect SDK'),()=>send('logout')],
      [tr('변경 검토','Review change'),()=>{
        if(!set.value){status.textContent=errors.set;return;}
        if(!text.value.trim() || text.value.trim()===m.logs[log.selectedIndex].text){status.textContent=errors.invalidText;return;}
        draft={log:log.value,set:set.value,text:text.value.trim(),manual:!automaticSet};
        send('prepare',{log:draft.log,set:draft.set,text:draft.text});
      }]);
    status.textContent=tr('admin 확인 · 아직 저장하지 않았습니다.','Admin verified · no changes saved.');
  }
  function receive(m){
    clearTimeout(timeout);
    if(!valid()){error('target');return;}
    if(m.state==='error' && m.reason!=='login')return error(m.reason);
    writing=false;close.disabled=false;body.replaceChildren();status.textContent='';
    if(m.state==='error' || m.state==='disconnected'){
      body.append(make('p',tr('개발 PDI의 본인 admin 계정을 연결하세요. 승인 전에는 저장하지 않습니다.',
        'Connect your admin account on the development PDI. No writes before approval.')));
      buttons([tr('ServiceNow 연결','Connect ServiceNow'),()=>send('authorize')]);
    } else if(m.state==='authorize'){
      if(!m.url.startsWith(target.origin+'/oauth_auth.do?'))return error('identity');
      const code=field(tr('ServiceNow에서 받은 일회용 코드','One-time ServiceNow code'),make('input'));
      code.type='password';code.autocomplete='off';code.maxLength=4096;
      body.append(make('small',tr('코드는 이 입력란에만 붙여 넣으세요. 채팅에 입력하지 마세요.','Paste only here, never in chat.')));
      buttons([tr('다시 열기','Reopen'),()=>openLogin()],[tr('연결 확인','Connect'),()=>{
        const value=code.value.trim();code.value='';if(value)send('login',{code:value});
      }]);
      function openLogin(){chrome.windows.create({type:'popup',url:m.url,width:780,height:720}).catch(()=>error('login'));}
      openLogin();
    } else if(inline && ['editor','review'].includes(m.state))reviewDraft(m);
    else if(m.state==='editor')edit(m);
    else if(m.state==='review'){
      body.append(make('strong','Global Log #'+m.before.order+' · '+m.setName+' · '+m.set.slice(-8)),
        make('small',tr('변경 전','Before')),make('pre',m.before.text+m.before.suffix),
        make('small',tr('변경 후','After')),make('pre',m.after+m.before.suffix,'sdk-after'),
        make('p',tr('문구 한 곳만 변경합니다. Global 소유권 유지 · 활성화, 실행, 발송 없음.',
          'One message only. Global ownership retained. No activation, execution or delivery.')));
      buttons([tr('수정','Edit'),reload],[tr('비활성 초안 저장','Save inactive draft'),()=>send('approve',{request:m.request})]);
    } else if(m.state==='completed'){
      const confirmed=approved && approved===m.request;
      const from=anchor,user=target.user;
      globalThis.flokyResetCatalog?.();
      if(inline){
        // Resolve the chat tool before navigation can disconnect the editor.
        finish(confirmed?'draftSaved':'draftRecovered');
        if(confirmed)refreshSaved?.(from,user);
        return;
      }
      body.append(make('strong',tr('서버 및 Update Set 저장 확인','Server and Update Set verified')),make('p',m.setName),
        make('p',confirmed?tr('비활성 상태로 저장했습니다.','Saved as an inactive draft.'):
          tr('이전 저장 결과입니다. Studio를 새로고침한 뒤 계속 편집하세요.','Earlier save verified. Reload Studio before editing again.')));
      buttons([tr('세트 열기','Open set'),()=>chrome.tabs.create({url:target.origin+'/sys_update_set.do?sys_id='+m.set})]);
      if(confirmed)refreshSaved?.(from,user);
    } else if(['partial','unknown'].includes(m.state)){
      status.textContent=m.state==='partial'?tr('일부 결과가 예상과 다릅니다. 추가 저장을 중단했습니다.','Result mismatch. Further saves blocked.'):
        tr('결과가 미확인 상태입니다. 자동으로 재시도하지 않습니다.','Result unconfirmed. No automatic retry.');
      buttons([tr('저장 결과 확인','Check result'),()=>send('verify')]);
    } else error('unavailable');
  }
  return {get busy(){return box.open;},dismiss(){if(inline)finish(null,false);},
    invalidate(){if(box.open && !valid())finish(approved?'planUnknown':'chatExpired');},async open(text,options){
    if(box.open)return;
    anchor=context();draft={text};const turn=epoch;
    inline=options;
    heading.textContent=inline?tr('변경안 검토','Review changes'):'Global Log · Admin';
    box.setAttribute('aria-label',heading.textContent);
    close.textContent=inline?tr('취소','Cancel'):tr('닫기','Close');
    close.disabled=false;
    if(inline){box.classList.add('fk-inline');inline.before.before(box);box.show();}
    else box.showModal();
    globalThis.flokyLoading.show(status,tr('현재 초안 확인 중…','Checking the current draft…'));
    try{
      const allowed=await chrome.permissions[inline?'contains':'request']({permissions:['nativeMessaging']});
      if(turn!==epoch)return;
      if(!allowed || !valid())return error('helper');
      channel=chrome.runtime.connectNative('com.floky.sdk');
      channel.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(turn===epoch){channel=null;error('helper');}});
      channel.onMessage.addListener(m=>{if(turn===epoch)receive(m);});
      await reload();
    }catch{if(turn===epoch)error('helper');}
  }};
};
