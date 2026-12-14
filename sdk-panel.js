// A separate native connection for the local admin QA host. No AI or Studio write tools.
globalThis.flokyAdminPanel=(ui,context)=>{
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
  let channel,anchor,target,draft,epoch=0,writing=false,timeout;
  function reset(){
    epoch++;clearTimeout(timeout);channel?.disconnect();channel=null;
    anchor=target=draft=null;writing=false;body.replaceChildren();status.textContent='';
  }
  close.onclick=()=>box.close();
  box.addEventListener('close',reset);
  box.oncancel=e=>{if(writing)e.preventDefault();};
  function buttons(...entries){
    const row=make('div',undefined,'sdk-actions');
    for(const [text,fn] of entries){
      const b=make('button',text);b.type='button';b.onclick=e=>{if(e.isTrusted)fn();};row.append(b);
    }
    body.append(row);
  }
  function field(text,el){const label=make('label',text);label.append(el);body.append(label);return el;}
  const errors={
    target:tr('개발 PDI의 저장된 Flow 탭에서 열어 주세요.','Open a saved Flow on a development PDI.'),
    dirty:tr('초안을 저장하고 편집 창을 닫은 뒤 다시 시도하세요. Inactive / Draft 상태가 필요합니다.','Save your work and close open step editors. Inactive / Draft required.'),
    helper:tr('관리자용 Floky Helper를 설치하고 이 확장 ID로 연결하세요.','Install the Admin Helper for this extension ID.'),
    admin:tr('연결한 계정에서 활성 admin 역할을 확인하지 못했습니다.','Active admin role not verified.'),
    identity:tr('Studio와 SDK의 인스턴스 또는 계정이 다릅니다.','Studio and SDK accounts or instances differ.'),
    ineligible:tr('기본 Global 비활성 초안만 지원합니다.','Only inactive, unclaimed Global drafts are supported.'),
    set:tr('진행 중인 Global Update Set을 확인하세요.','Check your in-progress Global Update Set.'),
    noLog:tr('지원되는 Global Log가 없습니다.','No supported Global Log found.'),
    unsupported:tr('지원하지 않는 초안 또는 Log 형식입니다.','Unsupported Flow or Log format.'),
    invalidText:tr('다른 일반 문구를 입력하세요.','Enter different, plain text.'),
    expired:tr('변경안이 만료됐습니다. 다시 검토하세요.','Review expired. Refresh to review again.'),
    conflict:tr('원본 또는 세트가 바뀌었거나 미확정 요청이 있습니다. 다시 조회하세요.','Draft or set changed, or a request is pending. Read again.'),
    unavailable:tr('계정, 네트워크 및 Helper 버전을 확인하세요.','Check your account, connection and Helper version.')
  };
  const reload=()=>send('inspect');
  function error(reason){
    if(!box.open)return;
    clearTimeout(timeout);body.replaceChildren();
    status.textContent=writing?tr('저장 결과가 미확인 상태입니다. 다시 열어 결과를 확인하세요.','Save unconfirmed. Reopen to verify.'):
      errors[reason]||errors.unavailable;
    writing=false;close.disabled=false;
    if(reason==='helper')body.append(make('code',chrome.runtime.id));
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
    const [user]=await chrome.scripting.executeScript({target:at,world:'MAIN',func:async()=>{
      const headers={Accept:'application/json'};
      if(window.g_ck)headers['X-UserToken']=window.g_ck;
      const r=await fetch(location.origin+'/api/now/ui/user/current_user',
        {credentials:'same-origin',cache:'no-store',redirect:'error',headers,signal:AbortSignal.timeout(8000)});
      if(!r.ok)return null;
      const result=(await r.json()).result;
      if(window.g_user?.userID && result?.user_sys_id!==window.g_user.userID)return null;
      return result?.user_sys_id;
    }});
    if(!valid() || !/^[a-f0-9]{32}$/.test(user?.result) || target && user.result!==target.user)throw Error('identity');
    target={origin,user:user.result,flow,name};
    targetLabel.textContent=origin.slice(8)+' · '+name+' · '+flow.slice(-8)+' · '+tr('계정 ','Account ')+target.user.slice(-8);
  }
  async function send(op,fields={}){
    const turn=epoch;
    body.replaceChildren();status.textContent=op==='approve'?tr('저장 및 서버 대조 중…','Saving and verifying…'):tr('확인 중…','Checking…');
    try {
      await inspectPage();
      if(turn!==epoch || !valid())return;
      writing=op==='approve';close.disabled=writing;
      channel.postMessage({op,target,...fields});
      timeout=setTimeout(()=>{if(turn===epoch){channel?.disconnect();channel=null;error('unavailable');}},150000);
    }catch(e){if(turn===epoch)error(e.message);}
  }
  function edit(m){
    const log=field(tr('변경할 Global Log','Global Log'),make('select'));
    for(const r of m.logs)log.add(new Option('#'+r.order+' · '+r.text.slice(0,44),r.id));
    const text=field(tr('새 문구','New message'),make('input'));text.maxLength=500;
    const suffix=make('small');body.append(suffix);
    const set=field('Global Update Set',make('select'));set.add(new Option(tr('저장할 세트 선택','Select a set'),''));
    for(const s of m.sets)set.add(new Option(s.name+' · '+s.id.slice(-8),s.id));
    const change=()=>{
      const row=m.logs[log.selectedIndex];
      text.value=draft?.log===row.id?draft.text:row.text;
      suffix.textContent=row.suffix?tr('유지되는 참조 ','Preserved reference ')+row.suffix:'';
    };
    if(m.logs.some(x=>x.id===draft?.log))log.value=draft.log;
    else if(m.logs.length===1 && draft?.text)draft.log=log.value;
    change();log.onchange=change;
    if(m.sets.some(x=>x.id===draft?.set))set.value=draft.set;
    buttons([tr('SDK 연결 해제','Disconnect SDK'),()=>send('logout')],
      [tr('변경 검토','Review change'),()=>{
        if(!set.value){status.textContent=errors.set;return;}
        if(!text.value.trim() || text.value.trim()===m.logs[log.selectedIndex].text){status.textContent=errors.invalidText;return;}
        draft={log:log.value,set:set.value,text:text.value.trim()};send('prepare',draft);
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
    } else if(m.state==='editor')edit(m);
    else if(m.state==='review'){
      body.append(make('strong','Global Log #'+m.before.order+' · '+m.setName+' · '+m.set.slice(-8)),
        make('small',tr('변경 전','Before')),make('pre',m.before.text+m.before.suffix),
        make('small',tr('변경 후','After')),make('pre',m.after+m.before.suffix,'sdk-after'),
        make('p',tr('문구 한 곳만 변경합니다. Global 소유권 유지 · 활성화, 실행, 발송 없음.',
          'One message only. Global ownership retained. No activation, execution or delivery.')));
      buttons([tr('수정','Edit'),reload],[tr('비활성 초안 저장','Save inactive draft'),()=>send('approve',{request:m.request})]);
    } else if(m.state==='completed'){
      body.append(make('strong',tr('서버 및 Update Set 저장 확인','Server and Update Set verified')),make('p',m.setName),
        make('p',tr('비활성 상태입니다. Studio를 새로고침한 뒤 계속 편집하세요.','Still inactive. Reload Studio before editing again.')));
      buttons([tr('세트 열기','Open set'),()=>chrome.tabs.create({url:target.origin+'/sys_update_set.do?sys_id='+m.set})]);
      globalThis.flokyResetCatalog?.();
    } else if(['partial','unknown'].includes(m.state)){
      status.textContent=m.state==='partial'?tr('일부 결과가 예상과 다릅니다. 추가 저장을 중단했습니다.','Result mismatch. Further saves blocked.'):
        tr('결과가 미확인 상태입니다. 자동으로 재시도하지 않습니다.','Result unconfirmed. No automatic retry.');
      buttons([tr('저장 결과 확인','Check result'),()=>send('verify')]);
    } else error('unavailable');
  }
  return {invalidate(){if(box.open && !valid())box.close();},async open(text){
    if(box.open)return;
    anchor=context();draft={text};const turn=epoch;
    box.showModal();close.disabled=false;
    status.textContent=tr('관리자용 Helper 확인 중…','Checking Admin Helper…');
    try{
      const allowed=await chrome.permissions.request({permissions:['nativeMessaging']});
      if(turn!==epoch)return;
      if(!allowed || !valid())return error('helper');
      channel=chrome.runtime.connectNative('com.floky.sdk');
      channel.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(turn===epoch){channel=null;error('helper');}});
      channel.onMessage.addListener(m=>{if(turn===epoch)receive(m);});
      await reload();
    }catch{if(turn===epoch)error('helper');}
  }};
};
