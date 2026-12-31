'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Run the panel's own event handlers with controlled API and document lookups.
// Keep role checks independent of Chromium, the extension build and real sessions.
function element(className='',textContent=''){
  return {className,textContent,children:[],dataset:{},classList:{toggle(){},add(){}},
    setAttribute(){},removeAttribute(){},querySelector(){return null;},querySelectorAll(){return [];},
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
    prepend(...items){this.children.unshift(...items);},focus(){},scrollIntoView(){},
    click(){if(!this.disabled)return this.onclick();}};
}
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {resolve,promise};
}
const flow='1'.repeat(32);
const rule={category:'contact',channel:'email',destination:'internal',masked:false};
const result=role=>({model:{version:1,role,flow,revision:2,
  steps:[{id:0,kind:'trigger',parent:null},{id:1,kind:'email',parent:null}],
  findings:[{...rule,source:0,via:[],sink:1,status:'allow',reason:'policy'}],
  rules:role==='reviewer'?[{...rule,decision:'allow'}]:[]}});

async function panel(response,locale='en',frameElement=null){
  const nodes=new Map();
  function node(selector){
    if(!nodes.has(selector)){
      const el=element(selector);
      if(selector.startsWith('#step-')) el.parentElement={...element(),parentElement:element()};
      nodes.set(selector,el);
    }
    return nodes.get(selector);
  }
  const document={hidden:false,documentElement:element(),createElement:tagName=>({...element(tagName),tagName}),
    querySelector:node,addEventListener(){}};
  const editor={key:'tab/doc/flow/0',documentKey:'tab/doc/flow',instance:{environment:'A'}};
  const signal={addListener(){}};
  let run,now=0;
  const f={reads:0,editor,response,node,writes:[]};
  const reader={
    locate:()=>f.locate ? f.locate() : editor,
    apply(active,model,changes) {
      f.writes.push({active,model,changes:structuredClone(changes)});
      return f.applied;
    },
    read(){f.reads++;return f.response;}
  };
  const env=vm.createContext({
    chrome:{i18n:{getUILanguage:()=>locale},tabs:{onActivated:signal,onUpdated:signal}},
    document,window:{frameElement,addEventListener(){}},matchMedia:()=>({matches:false}),
    Date:class extends Date {static now(){return now;}},
    clearTimeout(){run=null;},setTimeout(fn,ms){run=()=>{now+=ms;return fn();};},
    flokyDiagramViewport:()=>({update(){},highlight(){},trace(){},prepareJump(){}}),
    flokyDiagramIcons:()=>({render(){}}),flokyDiagramTree:()=>({block:element,
      sequence(roots){f.tree=roots;return element();}}),
    flokySecurityReader:reader
  });
  for(const file of ['security-model','security-panel']){
    vm.runInContext(fs.readFileSync(require.resolve('../extension/'+file+'.js'),'utf8'),env);
  }
  for(const role of ['user','reviewer']) assert.ok(env.flokySecurityModel.valid(result(role).model,flow));
  assert.ok(env.flokySecurityModel.valid(response.model,flow));
  Object.assign(f,{
    refresh:node('#refresh'),check:node('#check'),card:node('#step-1'),aside:node('aside'),
    role:node('#role'),empty:node('#empty'),scan:()=>run(),poll:()=>{now+=15000;return run();}
  });
  await f.scan();
  return f;
}
async function reviewer(){
  const f=await panel(result('reviewer'));
  f.aside.children[1].children[1].click();
  await f.scan();
  assert.equal(f.reads,2);
  assert.equal(f.aside.children.at(-1).children.at(-1).className,'rule');
  return f;
}
function hidden(f){
  assert.ok(f.aside.hidden);
  assert.equal(f.aside.children.length,0);
  assert.doesNotMatch(f.role.textContent,/Security admin/);
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('Losing the editor while opening Security clears the integrated reviewer badge before another read',async()=>{
  let viewChange,badge;
  const frame={hidden:true,addEventListener(name,fn){if(name==='floky-view-change')viewChange=fn;},
    flokyBinding:{notify(info){badge=info;},select(){}}};
  const response=result('reviewer');
  response.model.rules[0].decision=response.model.findings[0].status='deny';
  const f=await panel(response,'en',frame);
  assert.equal(badge.role,'reviewer');
  assert.equal(badge.denied,1);
  f.locate=()=>null;
  frame.hidden=false;
  viewChange();
  await f.scan();
  assert.equal(badge,null);
  assert.equal(f.reads,1);
  hidden(f);
  f.locate=()=>f.editor;
  f.response=result('user');
  await f.scan();
  assert.equal(badge.role,'user');
  assert.equal(badge.denied,0);
});

function matching(el,name){
  return [el,...el.children.flatMap(child=>matching(child,name))]
    .filter(node=>node.className.split(' ').includes(name));
}
const bindingText=node=>node.children.map(child=>child.textContent).join('');
function detail(f,sink){
  const area=f.aside.hidden?f.node('#step-'+sink).parentElement.children.at(-1):f.aside;
  return name=>matching(area,name)[0]?.textContent;
}
function evidence(f,sink,ko){
  const area=f.aside.hidden?f.node('#step-'+sink).parentElement.children.at(-1):f.aside;
  const items=matching(area,'transfer-evidence');
  assert.equal(items.length,1);
  assert.equal(items[0].tagName,'details');
  assert.ok(!items[0].open);
  const [summary,list,scope]=items[0].children;
  assert.equal(summary.tagName,'summary');
  assert.equal(summary.textContent,ko?'판정 근거 보기':'View evidence');
  assert.equal(list.tagName,'dl');
  assert.match(scope.textContent,ko?/필드명, 원문, 주소.*실제 실행이나 전송 여부는 확인하지/:/field names, raw values and addresses.*Execution and delivery were not checked/);
  const rows={};
  for(let i=0;i<list.children.length;i+=2){
    const [label,value]=list.children.slice(i,i+2);
    assert.equal(label.tagName,'dt');
    assert.equal(value.tagName,'dd');
    rows[label.textContent]=value.textContent;
  }
  return rows;
}
for(const role of ['user','reviewer']) for(const locale of ['en','ko']){
  const ko=locale==='ko', admin=role==='reviewer';
  test('wallet and RPC labels distinguish detected inputs from configured rules · '+role+' '+locale,async()=>{
    const labels={wallet_address:ko?'지갑 주소':'Wallet address',rpc_endpoint:ko?'RPC 주소':'RPC endpoint'};
    for (const category of Object.keys(labels)) {
      const {model}=result(role);
      Object.assign(model.findings[0],{category,source:null,reason:'dlp',status:'deny'});
      if (admin) model.rules=Object.keys(labels).map(key=>({...rule,category:key,decision:'deny'}));
      const f=await panel({model},locale);
      const rows=evidence(f,1,ko);
      assert.equal(rows[ko?'정보 분류':'Data'],labels[category]);
      assert.equal(rows[ko?'출처':'Source'],ko?'직접 입력값':'Fixed input');
      assert.doesNotMatch(JSON.stringify(rows),/u_wallet|rpc\.invalid|0x[\da-f]{40}/i);
      if (!admin) { hidden(f); continue; }
      f.aside.children[1].children[1].click();
      await f.scan();
      assert.equal(matching(f.aside,'detected-categories')[0].textContent,labels[category]);
      assert.deepEqual(matching(f.aside,'rule').map(el=>matching(el,'headline')[0].textContent),
        Object.values(labels));
      f.response=result('user');
      await f.poll();
      hidden(f);
    }
  });
  test('saved pill bindings are visible on expanded and collapsed violation rows without opening Studio · '+role+' '+locale,async()=>{
    const {model}=result(role);
    const first={...model.findings[0],destination:'partner',status:'deny',bindings:[[1,1]]};
    model.steps.push({id:2,kind:'email',parent:null});
    model.findings=[first,{...first,sink:2,bindings:[[2,2],[3,3],[4,4],[9,5]]}];
    if(admin) Object.assign(model.rules[0],{destination:'partner',decision:'deny'});
    let marks,selected;
    const frame={hidden:false,addEventListener(){},flokyBinding:{
      notify(data){marks=data;},select(path){selected=path;return 'matched';},
      inspect(){assert.fail('Opening Studio should require an explicit click');}
    }};
    const f=await panel({model},locale,frame);
    assert.equal(f.reads,1);
    assert.equal(selected.sink,1);
    assert.doesNotMatch(JSON.stringify([marks,selected]),/bindings|Caller|Email|recipient|contact/);
    const [open,closed]=matching(f.aside,admin?'review-row':'finding-row');
    assert.deepEqual(matching(open,'mail-binding').map(bindingText),[
      ko?'Caller → Email → Send Email의 Body → 협력사':'Caller → Email → Send Email · Body → Partner']);
    assert.equal(matching(open,'sub')[0].textContent,ko?'저장된 설계':'Saved design');
    assert.equal(matching(open,'mail-use').length,0);
    assert.deepEqual(matching(closed,'mail-binding').map(bindingText),ko?[
      'Assigned to → Email → Send Email의 Subject → 협력사',
      'Requested for → Email → Send Email의 To · 받는 주소',
      'Email → Send Email의 CC · 참조 주소',
      'Opened by → Email → Send Email의 BCC · 숨은 참조 주소'
    ]:[
      'Assigned to → Email → Send Email · Subject → Partner',
      'Requested for → Email → Send Email · To · Recipient address',
      'Email → Send Email · CC · CC address',
      'Opened by → Email → Send Email · BCC · BCC address'
    ]);
    assert.equal(matching(closed,'sub')[0].textContent,ko?'정책상 목적지 · 협력사':'Policy destination · Partner');
    assert.equal(matching(closed,'mail-destination').length,1);
    assert.equal(matching(f.aside,'mail-binding').length,5);
    assert.equal(matching(f.aside,'transfer-evidence').length,1);
    assert.equal(matching(f.aside,'transfer-evidence')[0].children[1].children.find(el=>el.textContent==='Body')?.tagName,'dt');
    assert.equal(matching(f.aside,'lineage')[0].textContent,'Trigger → #1');
    f.response={error:'denied'};
    await f.poll();
    assert.equal(matching(f.aside,'mail-binding').length,0);
    assert.equal(marks,null);
  });
  test('standalone summary uses the same saved pill labels for a lookup through a subflow · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps=['trigger','lookup','subflow','email'].map((kind,id)=>({kind,id,parent:id===3?2:null}));
    Object.assign(model.findings[0],{destination:'external',source:1,via:[2],sink:3,status:'deny',reason:'unapproved',
      bindings:[[5,1],[6,2],[7,1],[8,2],[10,1]]});
    model.rules=[];
    const f=await panel({model},locale);
    const area=admin?f.aside:f.node('#step-3').parentElement.children.at(-1);
    assert.deepEqual(matching(area,'mail-pill').map(n=>n.textContent),
      ['Caller → Phone','Caller → Mobile phone','Phone','Mobile phone','Manager → Email']);
    assert.equal(matching(area,'lineage')[0].textContent,'#1 → #2 → #3');
    assert.equal(matching(area,'mail-destination')[0].textContent,ko?' → 외부':' → External');
    assert.match(matching(area,'design-scope')[0].textContent,ko?/실행과 전송 여부는 검사하지 않습니다/:/Execution and transfer were not checked/);
  });
  test('evidence identifies partner email policy without inventing field names or unmasked values · '+role+' '+locale,async()=>{
    const {model}=result(role);
    const finding=model.findings[0];
    Object.assign(finding,{destination:'partner',status:'deny'});
    if(admin) Object.assign(model.rules[0],{destination:'partner',decision:'deny'});
    const f=await panel({model},locale);
    assert.equal(matching(admin?f.aside:f.card.parentElement,'mail-binding').length,0);
    const rows=evidence(f,1,ko);
    assert.equal(rows[ko?'정보 분류':'Data'],ko?'연락처':'Contact details');
    assert.equal(rows[ko?'출처':'Source'],'Trigger');
    assert.equal(rows[ko?'경유':'Via'],undefined);
    assert.equal(rows[ko?'채널':'Channel'],ko?'#1 이메일':'#1 Email');
    assert.equal(rows[ko?'목적지':'Destination'],ko?'협력사':'Partner');
    assert.match(rows[ko?'마스킹':'Masking'],ko?/여부를 확인할 수 없습니다/:/could not be confirmed/);
    assert.match(rows[ko?'근거':'Reason'],ko?/금지 규칙과 일치/:/match a deny rule/);
    assert.doesNotMatch(JSON.stringify(rows),/caller|@|sys_id|unmasked|발송됨|전송됨/i);
    finding.reason='unapproved';
    model.rules=[];
    const unapproved=evidence(await panel({model},locale),1,ko);
    assert.match(unapproved[ko?'근거':'Reason'],ko?/허용 규칙이 없어 기본 정책/:/No matching approval.*default policy/);
  });
  test('lookup evidence identifies the Subflow input and distinguishes masking settings from runtime results · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps=['trigger','transform','subflow','lookup'].map((kind,id)=>({kind,id,parent:id===3?2:null}));
    model.findings=[{...rule,channel:'lookup',source:0,via:[1,2],sink:3,masked:true,
      status:'review',reason:'input',category:'identifier'}];
    const rows=evidence(await panel({model},locale),3,ko);
    assert.equal(rows[ko?'경유':'Via'],ko?'#1 데이터 가공 → #2 하위 Flow 인자':'#1 Transform → #2 Subflow input');
    assert.equal(rows[ko?'채널':'Channel'],ko?'#3 조회 조건':'#3 Lookup filter');
    assert.equal(rows[ko?'목적지':'Destination'],ko?'사내':'Internal');
    assert.match(rows[ko?'마스킹':'Masking'],ko?/마스킹 설정.*결과는 검증하지/:/configured.*not verified/);
    assert.match(rows[ko?'근거':'Reason'],ko?/외부 전송 여부를 알 수 없습니다/:/does not show an external transfer/);
  });
  test('fixed credential hits and unverified call boundaries have distinct messages · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.rules=[];
    model.findings=[{...rule,source:null,via:[],sink:1,category:'credential',reason:'dlp',status:'deny'}];
    const literal=await panel({model},locale);
    assert.match(evidence(literal,1,ko)[ko?'근거':'Reason'],ko?/인증 정보 패턴/:/credential pattern/);
    assert.match(detail(literal,1)('lineage'),ko?/직접 입력값/:/Fixed input/);
    assert.match(detail(literal,1)('explanation'),ko?/인증 정보 패턴/:/credential pattern/);
    for(const reason of ['rest','scoped']){
      model.steps[1].kind='custom';
      Object.assign(model.findings[0],{category:'unknown',destination:'unknown',channel:'unknown',status:'unknown',reason});
      const finding=detail(await panel({model},locale),1);
      assert.match(finding('unknown-reason'),reason==='rest'?/REST/:(ko?/클래스/:/scoped object/));
      assert.match(finding('guide'),reason==='rest'?(ko?/요청 주소/:/request URL/):/Script Include/);
    }
  });
  test('a known lookup source and a missing classification stay distinct · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='lookup';
    model.steps.push({id:2,parent:null,kind:'lookup'});
    model.findings=[{...rule,channel:'unknown',category:'unknown',destination:'unknown',
      source:1,via:[],sink:2,status:'unknown',reason:'unclassified'}];
    const f=await panel({model},locale), text=detail(f,2);
    assert.equal(text('lineage'),'#1 → #2');
    assert.match(text('unknown-reason'),ko?/출처 단계는 확인/:/source step is known/);
    assert.match(text('guide'),admin?(ko?/회사 정책/:/company policy/):(ko?/보안 관리자/:/security team/));
  });
  test('a loop item is displayed on the path from its lookup to a log · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps=['trigger','lookup','loop','custom'].map((kind,id)=>({kind,id,parent:id===3?2:null}));
    model.findings=[{...rule,source:1,via:[2],sink:3,channel:'log',reason:'unapproved',status:'deny'}];
    const f=await panel({model},locale);
    assert.equal(detail(f,3)('lineage'),ko?'#1 → #2 반복 항목 → #3':'#1 → #2 Item → #3');
    assert.equal(matching(f.node('#step-2'),'mark')[0].textContent,ko?'반복 항목':'Item');
  });
  test('Custom Action log evidence describes static inspection only · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='custom';
    model.rules=admin?[{...rule,channel:'log',decision:'deny'}]:[];
    Object.assign(model.findings[0],{channel:'log',status:'deny'});
    const f=await panel({model},locale);
    assert.equal(f.tree[1].label,ko?'사용자 지정 액션':'Custom Action');
    assert.equal(f.tree[1].notes[0],ko?'정적 분석':'Static analysis');
    assert.equal(f.card.dataset.reviewMark,'target');
    const text=detail(f,1);
    assert.match(text('explanation'),ko?/로그에 기록하는 것을 금지/:/prohibits logging/);
    assert.match(text('design-scope'),ko?/Script와 Log 설정을 정적으로/:/Static analysis.*Script and Log/);
    assert.match(text('design-scope'),ko?/실제 실행 여부나 로그 기록은 확인하지 않았습니다/:/Execution and log entries were not checked/);
    for(const reason of ['literal','reference']){
      const copy=structuredClone(model);
      Object.assign(copy.findings[0],{source:null,status:'unknown',category:'unknown',reason});
      const unknown=await panel({model:copy},locale);
      assert.match(detail(unknown,1)('design-scope'),ko?/Script와 Log/:/Script and Log/);
      assert.equal(unknown.node('#step-0').dataset.reviewMark,undefined);
    }
  });

  test('a Custom Action on a longer path has a distinct via label · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='custom';
    model.steps.push({id:2,parent:null,kind:'email'});
    model.rules=admin?[{...rule,decision:'deny'}]:[];
    Object.assign(model.findings[0],{via:[1],sink:2,status:'deny'});
    const f=await panel({model},locale), text=detail(f,2);
    assert.equal(f.card.dataset.reviewMark,'via');
    assert.equal(matching(f.card,'mark')[0].textContent,ko?'액션':'Action');
    assert.equal(text('lineage'),ko?'Trigger → #1 사용자 지정 액션 → #2':'Trigger → #1 Custom Action → #2');
    assert.doesNotMatch(text('design-scope'),/Script|Log/);
  });

  test('grouped fixed inputs and unresolved pills have separate guidance · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='log';
    model.findings=['literal','reference'].map(reason=>({...rule,channel:'log',category:'unknown',
      source:null,via:[],sink:1,status:'unknown',reason}));
    const f=await panel({model},locale);
    const area=admin?f.aside:f.card.parentElement.children.at(-1);
    const notes=matching(area,'unknown-reason');
    assert.equal(notes.length,2);
    assert.match(notes[0].textContent,ko?/직접 입력/:/fixed input/);
    assert.doesNotMatch(notes[0].textContent,/email|메일/i);
    assert.match(notes[1].textContent,ko?/데이터 필의 출처/:/verified source/);
    assert.match(detail(f,1)('guide'),admin?(ko?/정보 처리 정책/:/data policy/):(ko?/민감 정보/:/sensitive details/));
    const select=matching(area,'unknown-paths')[0];
    assert.equal(evidence(f,1,ko)[ko?'출처':'Source'],ko?'직접 입력값':'Fixed input');
    select.selectedIndex=1;
    select.onchange();
    assert.equal(evidence(f,1,ko)[ko?'출처':'Source'],ko?'출처 미확인':'Unknown source');
    assert.match(evidence(f,1,ko)[ko?'근거':'Reason'],ko?/데이터 필의 출처/:/verified source/);
    assert.match(detail(f,1)('lineage'),ko?/출처 미확인/:/Unknown source/);
    assert.match(detail(f,1)('guide'),admin?(ko?/조회 권한/:/access/):(ko?/단계와 필드/:/step and field/));
    assert.equal(f.node('#step-0').dataset.reviewMark,undefined);
    assert.equal(detail(f,1)('design-scope'),undefined);
  });
  test('a conditional assignment explains the missing return · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='subflow';
    model.steps.push({id:2,parent:1,kind:'assign_outputs'});
    model.findings=[{category:'unknown',channel:'unknown',destination:'unknown',masked:false,
      source:null,via:[],sink:2,status:'unknown',reason:'conditional'}];
    const f=await panel({model},locale);
    assert.match(detail(f,2)('unknown-reason'),ko?/조기 종료/:/early exit/);
    assert.match(detail(f,2)('guide'),admin?(ko?/반환되는 값/:/returned/):(ko?/모든 분기/:/every branch/));
  });
  test('unmapped action calls for verification · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps[1].kind='action';
    model.findings=[{...rule,channel:'unknown',category:'unknown',destination:'unknown',
      source:null,via:[],sink:1,status:'unknown',reason:'unmapped'}];
    const f=await panel({model},locale), text=detail(f,1);
    assert.match(text('unknown-reason'),ko?/액션이 입력값/:/action handles its inputs/);
    assert.match(text('guide'),admin?(ko?/액션 버전/:/action version/):(ko?/액션 담당자/:/action owner/));
  });
  test('saved path marks variables and outputs without claiming delivery · '+role+' '+locale,async()=>{
    const {model}=result(role);
    model.steps=['trigger','subflow','set_variables','assign_outputs','log']
      .map((kind,id)=>({kind,id,parent:id===2||id===3?1:null}));
    model.findings=[{...rule,channel:'log',source:0,via:[1,2,3],sink:4,status:'deny',reason:'policy'}];
    const f=await panel({model},locale), text=detail(f,4);
    assert.deepEqual(model.steps.map(s=>f.node('#step-'+s.id).dataset.reviewMark),
      ['source','via','via','via','target']);
    assert.deepEqual([1,2,3].map(id=>matching(f.node('#step-'+id),'mark')[0].textContent),
      ko?['인자','변수','출력']:['Input','Variable','Output']);
    assert.equal(text('lineage'),ko?'Trigger → #1 → #2 변수 → #3 출력 → #4':'Trigger → #1 → #2 Variable → #3 Output → #4');
    assert.match(text('design-scope'),ko?/실행과 전송 여부는 검사하지 않습니다/:/Execution and transfer were not checked/);
  });
}

for(const [name,response] of [['403',{error:'denied'}],['regular user',result('user')]]){
  test('manual refresh clears reviewer data immediately and duplicate clicks preserve '+name,async()=>{
    const f=await reviewer(),reply=deferred();
    f.response=reply.promise;
    f.refresh.click();
    hidden(f);
    assert.ok(f.refresh.disabled);
    const checking=f.scan();
    await tick();
    assert.equal(f.reads,3);
    f.refresh.click();
    reply.resolve(response);
    await checking;
    await f.scan();
    assert.equal(f.reads,3);
    assert.ok(!f.refresh.disabled);
    hidden(f);
    if(response.error) assert.match(f.empty.textContent,/Access denied/);
    else assert.match(f.role.textContent,/User/);
  });

  test('an automatic '+name+' clears reviewer details before a slow editor recheck',async()=>{
    const f=await reviewer(),after=deferred();
    let calls=0;
    f.response=response;
    f.locate=()=>++calls===1?f.editor:after.promise;
    const polling=f.poll();
    await tick();
    assert.equal(calls,2);
    hidden(f);
    after.resolve(f.editor);
    await polling;
    hidden(f);
  });
}

for(const control of ['check','card']){
  test('reopening a collapsed reviewer view via '+control+' rechecks before showing details',async()=>{
    const f=await reviewer();
    f.check.click();
    assert.ok(f.aside.hidden);
    f.response=result('user');
    f[control].click();
    hidden(f);
    await f.scan();
    assert.equal(f.reads,3);
    hidden(f);
    assert.match(f.role.textContent,/User/);
  });
}

test('a reviewer reply sent before reopening cannot reveal the policy',async()=>{
  const f=await reviewer(),early=deferred();
  f.check.click();
  f.response=early.promise;
  const polling=f.poll();
  await tick();
  assert.equal(f.reads,3);
  f.check.click();
  early.resolve(result('reviewer'));
  await polling;
  hidden(f);
  f.response={error:'denied'};
  await f.scan();
  assert.equal(f.reads,4);
  hidden(f);
  assert.match(f.empty.textContent,/Access denied/);
});

test('an authorized reviewer gets the policy tab back after a fresh response',async()=>{
  const f=await reviewer();
  f.check.click();
  f.check.click();
  hidden(f);
  await f.scan();
  assert.equal(f.reads,3);
  assert.ok(!f.aside.hidden);
  assert.equal(f.aside.children.at(-1).children.at(-1).className,'rule');
});

test('persistent missing results hide the policy and back off until the next save',async()=>{
  const f=await reviewer();
  f.response={error:'stale'};
  await f.poll();
  hidden(f);
  assert.match(f.empty.textContent,/Waiting/);
  for(const ticks of [2,3,6]){
    const reads=f.reads;
    for(let i=1;i<ticks;i++) await f.scan();
    assert.equal(f.reads,reads);
    await f.scan();
    assert.equal(f.reads,reads+1);
  }
  assert.match(f.empty.textContent,/No result/);
  hidden(f);
  const before=f.reads;
  for(let i=0;i<9;i++) await f.scan();
  assert.equal(f.reads,before);
  f.locate=()=>({...f.editor,key:'tab/doc/flow/1'});
  await f.scan();
  assert.equal(f.reads,before+1);
  assert.match(f.empty.textContent,/Waiting/);
  f.response=result('user');
  f.refresh.click();
  await f.scan();
  assert.match(f.role.textContent,/User/);
  hidden(f);
});

function fieldResponse() {
  const data=result('reviewer');
  data.model.discovery={partial:true,fields:[
    {path:'u_account.wallet',category:'unknown',locked:false,origins:[
      {kind:'include',step:1,use:'read',method:'TestResolver.readWallet'},
      {kind:'script',step:1,use:'write',method:''}]},
    {path:'u_account.owner',category:'identifier',locked:true,origins:[
      {kind:'pill',step:0,use:'read',method:''}]},
    {path:'u_node.endpoint',category:'rpc_endpoint',locked:false,origins:[
      {kind:'script',step:1,use:'query',method:''}]}
  ]};
  return data;
}
async function openFieldSettings(locale='en',direct=false) {
  const f=await panel(result('reviewer'),locale);
  f.all=name=>matching(f.aside,name);
  f.one=name=>f.all(name)[0];
  assert.equal(f.one('fields-tab'),undefined);
  f.response=fieldResponse();
  if (direct) {
    f.response.model.editToken='a'.repeat(32);
    f.response.model.discovery.fields.sort((a,b)=>a.path.localeCompare(b.path));
  }
  await f.poll();
  f.one('fields-tab').click();
  hidden(f);
  await f.scan();
  return f;
}

async function directPreview(locale='en') {
  const f=await openFieldSettings(locale,true);
  const wallet=f.all('field-class')[1];
  wallet.value='wallet_address'; wallet.onchange();
  assert.equal(f.one('draft-apply'),undefined);
  f.one('draft-preview').click();
  assert.equal(f.one('draft-json'),undefined);
  assert.equal(f.one('draft-copy'),undefined);
  assert.ok(f.one('draft-apply'));
  assert.equal(f.writes.length,0);
  return f;
}

for (const locale of ['ko','en']) {
  test('direct field policy waits for publication, posts once and reveals rechecked counts · '+locale,async()=>{
    const f=await directPreview(locale);
    const done=deferred(), save=f.one('draft-apply');
    assert.equal(save.textContent,locale==='ko'?'정책 적용':'Apply policy');
    f.applied=done.promise;
    const posting=save.click();
    save.click(); f.refresh.click();
    hidden(f);
    assert.match(f.empty.textContent,/적용하고|Applying/);
    await tick();
    assert.equal(f.writes.length,1);
    assert.equal(f.writes[0].active,f.editor);
    assert.equal(f.writes[0].model,f.response.model);
    assert.deepEqual(f.writes[0].changes,{'u_account.wallet':'wallet_address'});
    done.resolve({revision:3});
    await posting;
    assert.match(f.empty.textContent,/v3/);
    await f.scan();
    hidden(f);
    assert.match(f.empty.textContent,/v3/);
    const fresh=structuredClone(f.response);
    f.response={error:'stale'};
    await f.poll();
    hidden(f);
    assert.match(f.empty.textContent,/v3/);
    fresh.model.revision=3;
    fresh.model.editToken='b'.repeat(32);
    fresh.model.discovery.fields[1].category='wallet_address';
    fresh.model.findings[0].category='wallet_address';
    fresh.model.findings[0].status='deny';
    fresh.model.findings[0].reason='unapproved';
    f.response=fresh;
    await f.poll();
    assert.match(f.one('apply-heading').textContent,/v3/);
    assert.match(f.one('apply-counts').textContent,/0.*→.*1/);
    assert.equal(f.all('field-class')[1].value,'wallet_address');
    assert.ok(f.one('draft-actions').hidden);
    assert.equal(f.writes.length,1);
    assert.equal(f.one('draft-apply'),undefined);
  });
}

for(const [error,pattern] of [['stale',/policy changed/],['invalid',/policy rejected/],
  ['unavailable',/Could not confirm/],['denied',/Access denied/]]) {
  test('failed direct apply never retries a POST or retains the old draft · '+error,async()=>{
    const f=await directPreview();
    f.applied={error};
    await f.one('draft-apply').click();
    hidden(f);
    assert.match(f.empty.textContent,pattern);
    await f.scan();
    if (error==='denied') hidden(f);
    else {
      assert.match(f.one('apply-result').textContent,pattern);
      assert.equal(f.all('field-class')[1].value,'unknown');
    }
    assert.equal(f.one('apply-success'),undefined);
    assert.equal(f.writes.length,1);
  });
}
test('a superseding policy with different fields never confirms the submitted classification',async()=>{
  for (const version of [3,4]) {
    const f=await directPreview();
    f.applied={revision:3};
    await f.one('draft-apply').click();
    f.response=structuredClone(f.response);
    f.response.model.revision=version;
    f.response.model.editToken='f'.repeat(32);
    f.response.model.discovery.fields[1].category='internal';
    await f.poll();
    assert.equal(f.one('apply-success'),undefined);
    assert.match(f.one('apply-result').textContent,/policy changed/);
    assert.equal(f.writes.length,1);
    assert.equal(f.all('field-class')[1].value,'internal');
  }
});
test('new editor or edit token retires the previous apply control',async()=>{
  for (const changed of ['editor','token']) {
    const f=await directPreview(), save=f.one('draft-apply');
    if(changed==='editor') f.locate=()=>({...f.editor,key:'other'});
    else {
      f.response=structuredClone(f.response);
      f.response.model.editToken='c'.repeat(32);
      await f.poll();
    }
    await save.click();
    assert.equal(f.writes.length,0);
    assert.equal(f.one('draft-apply'),undefined);
  }
});
test('a late save result cannot reveal policy details in another document or session',async()=>{
  const f=await directPreview(), done=deferred();
  f.applied=done.promise;
  const posting=f.one('draft-apply').click();
  await tick();
  f.locate=()=>({...f.editor,key:'other',documentKey:'other'});
  done.resolve({revision:3});
  await posting;
  hidden(f);
  assert.doesNotMatch(f.empty.textContent,/v3/);
  f.response=result('user');
  await f.scan();
  assert.equal(f.one('apply-success'),undefined);
  assert.equal(f.one('fields-tab'),undefined);
});
test('old automatic GET received after Apply cannot re-open previous findings',async()=>{
  const f=await directPreview(), save=f.one('draft-apply'), early=deferred();
  const previous=f.response;
  f.response=early.promise;
  const polling=f.poll();
  await tick();
  f.applied={revision:3};
  await save.click();
  early.resolve(previous);
  await polling;
  hidden(f);
  assert.match(f.empty.textContent,/v3/);
  assert.equal(f.writes.length,1);
});

for(const locale of ['ko','en']){
  test('review shows only matching script reads as context, never a filter or another step · '+locale,async()=>{
    const {model}=fieldResponse();
    model.steps[1].kind='log';
    Object.assign(model.findings[0],{source:null,category:'identifier',channel:'log',
      reason:'unapproved',status:'deny'});
    const wallet=model.discovery.fields[0];
    for(const item of model.discovery.fields) item.category='identifier';
    model.discovery.fields.sort((a,b)=>a.path.localeCompare(b.path));
    const f=await panel({model},locale);
    const text=detail(f,1);
    assert.equal(text('field-key'),'u_account.wallet');
    assert.equal(text('origin-method'),'TestResolver.readWallet');
    assert.equal(matching(f.aside,'read-evidence').length,1);
    assert.equal(matching(f.aside,'origin-kind').length,1);
    assert.match(text('design-scope'),/반환값|return value/);
    assert.doesNotMatch(text('lineage'),/미확인|Unknown source|→/);
    assert.equal(f.node('#step-0').dataset.reviewMark,undefined);
    wallet.origins.shift();
    const other=await panel({model},locale);
    assert.match(detail(other,1)('lineage'),/미확인|Unknown source/);
    assert.equal(detail(other,1)('field-key'),undefined);
  });
  test('sensitive fields group script and pill origins and filter methods · '+locale,async()=>{
    const f=await openFieldSettings(locale);
    assert.equal(f.one('fields-tab').textContent,locale==='ko'?'민감 정보 설정':'Sensitive fields');
    assert.deepEqual(f.all('field-table').map(node=>node.textContent),['u_account','u_node']);
    assert.equal(f.all('field-key').length,3);
    assert.match(f.one('field-partial').textContent,/참조|references/);
    assert.equal(f.one('origin-method').textContent,'TestResolver.readWallet');
    assert.equal(f.one('origin-kind').textContent,'Script Include');
    assert.equal(f.one('more-origins').children.length,2);
    const search=f.one('field-search'), filter=f.one('field-filter');
    search.value='READwal'; search.oninput();
    assert.deepEqual(f.all('field-key').map(node=>node.textContent),['wallet']);
    filter.value='write'; filter.onchange();
    assert.equal(f.all('field-key').length,0);
    filter.value='query'; filter.onchange();
    assert.equal(f.all('field-key').length,0);
    f.one('field-reset').click();
    assert.equal(search.value,'');
    for(const [mode,visible] of [['include',['wallet']],['write',['wallet']],['query',['endpoint']],
      ['unknown',['wallet']],['script',['wallet','endpoint']],['all',['wallet','owner','endpoint']]]){
      filter.value=mode; filter.onchange();
      assert.deepEqual(f.all('field-key').map(node=>node.textContent),visible);
      if(mode==='write') assert.equal(f.one('origin-kind').textContent,'Script');
      if(mode==='all') assert.equal(f.one('origin-kind').textContent,'Script Include');
    }
  });
  test('sensitive field draft respects shared policy and previews only changed paths · '+locale,async()=>{
    const f=await openFieldSettings(locale);
    const [wallet,owner]=f.all('field-class');
    assert.deepEqual(owner.children.map(node=>node.value),['identifier','credential']);
    owner.value='free_text'; owner.onchange();
    assert.equal(owner.value,'identifier');
    assert.ok(f.one('draft-actions').hidden);
    wallet.value='wallet_address'; wallet.onchange();
    assert.equal(f.response.model.discovery.fields[0].category,'unknown');
    assert.equal(f.one('draft-json'),undefined);
    f.one('draft-preview').click();
    assert.deepEqual(JSON.parse(f.one('draft-json').value),
      {revision:3,flowFields:{[flow]:{'u_account.wallet':'wallet_address'}}});
    assert.equal(f.one('draft-json').readOnly,true);
    f.one('draft-back').click();
    f.one('field-undo').click();
    assert.equal(wallet.value,'unknown');
    owner.value='credential'; owner.onchange();
    f.one('draft-clear').click();
    assert.equal(f.one('draft-keep').hidden,false);
    f.one('draft-keep').click();
    assert.equal(owner.value,'credential');
    f.one('draft-clear').click();
    f.one('draft-clear').click();
    assert.equal(f.all('field-class')[1].value,'identifier');
    assert.equal(f.one('draft-actions').hidden,true);
  });
}

test('a draft follows the same checked Flow only and is cleared on policy or metadata changes',async()=>{
  const f=await openFieldSettings();
  const edit=()=>{const wallet=f.one('field-class'); wallet.value='wallet_address'; wallet.onchange();};
  edit();
  f.aside.children[1].children[1].click();
  await f.scan();
  f.one('fields-tab').click();
  await f.scan();
  assert.equal(f.one('field-class').value,'wallet_address');
  for (const change of [
    ()=>{f.response.model.revision++;},
    ()=>{f.response.model.discovery.partial=false;},
    ()=>{f.locate=()=>({...f.editor,key:'tab/doc/flow/1'});},
    ()=>{f.response.model.flow='2'.repeat(32);}
  ]) {
    edit();
    f.response=structuredClone(f.response);
    change();
    await f.poll();
    f.one('fields-tab').click();
    await f.scan();
    assert.equal(f.one('field-class').value,'unknown');
  }
});
for(const [mode,next] of [['403',{error:'denied'}],['stale',{error:'stale'}],['role',result('user')]]){
  test('field settings drop the JSON preview and previous edits after '+mode,async()=>{
    const f=await openFieldSettings();
    const wallet=f.one('field-class'); wallet.value='wallet_address'; wallet.onchange();
    f.one('draft-preview').click();
    assert.ok(f.one('draft-json'));
    f.response=next;
    await f.poll();
    hidden(f);
    f.response=fieldResponse();
    await f.poll();
    f.one('fields-tab').click();
    await f.scan();
    assert.equal(f.one('field-class').value,'unknown');
    assert.equal(f.one('draft-json'),undefined);
  });
}
