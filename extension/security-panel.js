(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const ko = /^ko\b/i.test(chrome.i18n.getUILanguage());
  const t = (en,kr) => ko ? kr : en;
  document.documentElement.lang = t('en','ko');
  // A bundled frame belongs to one trusted extension sidebar. The standalone
  // security-only package has no parent and still follows the active tab.
  const frame = window.frameElement;
  const binding = frame?.flokyBinding;
  if (window.parent && window.parent !== window && !binding) return;
  if (binding) document.documentElement.classList.add('integrated');
  const host = $('#fk-diagram'), pane = $('.fk-diagram-scroll'), aside = $('aside');
  const viewport = globalThis.flokyDiagramViewport(host,document);
  const icons = globalThis.flokyDiagramIcons();
  const {block,sequence} = globalThis.flokyDiagramTree({icons,kindNames:{action:'Action',trigger:'Trigger'}});
  const state = {
    waiting:t('Open a saved flow in an approved Workflow Studio tab and click Floky there.',
      '등록된 Workflow Studio에서 저장한 Flow를 열고 해당 탭에서 Floky를 눌러 주세요.'),
    checking:t('Checking the saved design…','저장된 설계를 검사하고 있습니다…'),
    applying:t('Applying field classifications to this Flow…','이 Flow의 필드 분류를 적용하고 있습니다…'),
    conflict:t('The Flow or policy changed. Reloading the latest result…',
      'Flow 또는 정책이 변경되어 최신 결과를 불러옵니다.'),
    invalid:t('The policy rejected these changes. Check the fields and try again.',
      '정책에서 변경을 거부했습니다. 필드와 분류를 다시 확인하세요.'),
    uncertain:t('Could not confirm the update. Check the current classifications before trying again.',
      '저장 여부를 확인하지 못했습니다. 다시 적용하기 전에 현재 분류를 확인하세요.'),
    stale:t('Waiting for a stable saved version…','저장된 버전을 다시 확인하고 있습니다…'),
    delayed:t('No result for this saved version yet. We’ll keep checking. If this persists, ask your ServiceNow team to check publication.',
      '현재 저장본의 검사 결과가 아직 없습니다. 자동으로 다시 확인합니다. 계속 지연되면 ServiceNow 담당자에게 결과 게시 상태를 확인해 달라고 요청하세요.'),
    denied:t('Access denied. Check your ServiceNow session and permissions.',
      '검사 권한을 확인할 수 없습니다. ServiceNow 로그인 상태와 접근 권한을 확인해 주세요.'),
    unavailable:t('Check unavailable. Verify the instance endpoint, policy and supported flow version.',
      '검사할 수 없습니다. 고객사 검사 API와 적용 정책, 지원하는 Flow 버전인지 확인해 주세요.')
  };
  const kind = {trigger:'Trigger',lookup:'Look Up Record',script:'Run Script',email:'Send Email',
    http:'REST Step',log:'Log',write:t('Record write','레코드 쓰기'),transform:t('Transform','데이터 가공'),
    if:'If',elseif:'Else If',else:'Else',loop:'Loop',parallel:'Parallel',end:'End Flow',subflow:'Subflow',
    set_variables:t('Set Flow Variables','Flow 변수 설정'),assign_outputs:t('Assign Subflow Outputs','하위 Flow 출력 할당'),
    custom:t('Custom Action','사용자 지정 액션'),action:'Action',unknown:t('Unclassified step','미분류 단계')};
  const category = {contact:t('Contact details','연락처'),identifier:t('Identifier','식별자'),
    personal:t('Personal information','개인정보'),internal:t('Internal information','내부 정보'),
    credential:t('Credentials','인증 정보'),financial:t('Financial information','금융 정보'),
    wallet_address:t('Wallet address','지갑 주소'),rpc_endpoint:t('RPC endpoint','RPC 주소'),
    free_text:t('Free text','자유 입력문'),unknown:t('Unclassified data','분류 미확인')};
  const destination = {internal:t('Internal','사내'),partner:t('Partner','협력사'),
    external:t('External','외부'),unknown:t('Unverified destination','목적지 미확인')};
  const reason = {
    scoped:t('The script calls a method on a scoped object. Its implementation is unverified.',
      '스크립트가 다른 클래스의 메서드를 호출합니다. 호출한 메서드의 내부 동작은 미확인입니다.'),
    rest:t('The script contains a REST call. The destination and data sent are unverified.',
      '스크립트에 REST 호출이 있습니다. 목적지와 전송 내용은 미확인입니다.'),
    credential:t('This step may expose credentials.','이 단계에서 인증 정보가 노출될 수 있습니다.'),
    opaque:t('The script or condition could not be inspected.','스크립트 또는 조건에서 사용한 정보를 확인할 수 없습니다.'),
    partial:t('Some required design information is missing.','검사에 필요한 설계 정보가 일부 누락됐습니다.'),
    unsupported:t('This step’s behavior could not be verified.','이 단계의 동작을 확인할 수 없습니다.'),
    dynamic:t('The destination or source is determined dynamically.','출처나 목적지가 실행 시점에 결정될 수 있습니다.'),
    unclassified:t('The data type could not be verified.','어떤 정보가 쓰이는지 확인할 수 없습니다.'),
    literal:t('The fixed input could not be classified from its content.',
      '직접 입력한 값의 정보 분류를 확인할 수 없습니다.'),
    reference:t('The data pill could not be traced to a verified source in the visible design.',
      '조회 가능한 설계에서 데이터 필의 출처를 확인할 수 없습니다.'),
    unmapped:t('The checker could not verify how this action handles its inputs.',
      '이 액션이 입력값을 어떻게 처리하는지 확인할 수 없습니다.'),
    conditional:t('A branch or early exit can skip this assignment.',
      '분기나 조기 종료로 이 값의 할당을 건너뛸 수 있습니다.'),
    unapproved:t('There is no matching approval in your organization’s policy.','회사 정책에 일치하는 허용 규칙이 없습니다.')
  };
  const label = {allow:t('Allowed','허용'),deny:t('Violation','위반'),unknown:t('Unverified','미확인'),
    review:t('Review','검토'),evidence:t('Lookup input','조회 조건')};
  // A subflow's lookup condition describes how an input is used. Keep it
  // separate from review requests, including when the same step has a denial.
  const tone = f => f.channel === 'lookup' && f.destination === 'internal' &&
    f.status === 'review' && f.reason === 'input' ? 'evidence' : f.status;
  const priority = {deny:0,unknown:1,review:2,evidence:3,allow:4};
  // Only the presentation is grouped. Keep every occurrence, including
  // identical paths, and leave the checked server projection untouched.
  function groupFindings(rows) {
    const result = [], unknown = new Map();
    for (const f of [...rows].sort((a,b) => priority[tone(a)]-priority[tone(b)] || a.sink-b.sink)) {
      if (f.status !== 'unknown') {
        result.push(f);
        continue;
      }
      if (!unknown.has(f.sink)) {
        const group = {...f,paths:[],reasons:[]};
        unknown.set(f.sink,group);
        result.push(group);
      }
      const group = unknown.get(f.sink);
      group.paths.push(f);
      if (!group.reasons.includes(f.reason)) group.reasons.push(f.reason);
    }
    return result;
  }
  const stepName = id => id === 0 ? 'Trigger' : '#'+id;
  const dataName = f => category[f.category]+(f.masked ? t(' · masked',' · 마스킹') : '');
  const unclassifiedLookup = f => f.status === 'unknown' && f.reason === 'unclassified' &&
    f.source !== null && current.steps[f.sink].kind === 'lookup';
  const targetName = f => f.channel === 'lookup' || unclassifiedLookup(f) ? t('Internal lookup','내부 조회')+' · '+kind.lookup :
    destination[f.destination]+(f.channel === 'unknown' ? '' : ' · '+kind[f.channel]);
  // Only the validated binding pairs identify a pill and its input. Never
  // infer either from the contact classification or a step's display name.
  const mailPills = [null,'Caller → Email','Assigned to → Email','Requested for → Email','Email',
    'Caller → Phone','Caller → Mobile phone','Phone','Mobile phone','Opened by → Email','Manager → Email'];
  const mailSlots = [null,'Body','Subject','To','CC','BCC'];
  const recipientUse = [null,null,null,t('Recipient address','받는 주소'),
    t('CC address','참조 주소'),t('BCC address','숨은 참조 주소')];
  function appendMailBindings(box,f) {
    // The policy destination applies to the action. A recipient pill can set
    // an address without putting that address in the message.
    const useAddress = f.bindings.some(([,slot]) => recipientUse[slot]);
    const scope = useAddress
      ? t('Policy destination · ','정책상 목적지 · ')+destination[f.destination]
      : t('Saved design','저장된 설계');
    box.append(block('sub',scope));
    for (const [pill,slot] of f.bindings) {
      const path = block('mail-binding');
      path.append(block('mail-pill',mailPills[pill]),
        block('mail-input',' → '+kind.email+t(' · ','의 ')+mailSlots[slot]),
        recipientUse[slot] ? block('mail-use',' · '+recipientUse[slot]) :
          block('mail-destination',' → '+destination[f.destination]));
      box.append(path);
    }
  }
  function findingHeading(row,f,title,detail) {
    row.append(statusTag(tone(f)),block('headline',stepName(f.sink)+'  '+title));
    if (f.bindings) appendMailBindings(row,f);
    else row.append(block('sub',detail));
  }
  const viaLabel = {subflow:t('Input','인자'),custom:t('Action','액션'),loop:t('Item','반복 항목'),
    set_variables:t('Variable','변수'),assign_outputs:t('Output','출력')};
  const customLog = f => f.channel === 'log' && current.steps[f.sink].kind === 'custom';
  // A script-local read has no producer step on the diagram. Only show
  // corroborating reads, never turn a query, write or same-class read into
  // a definite transfer edge. The reviewer projection groups findings.
  function localReads(f) {
    if (!isReviewer() || !current.discovery || f.source !== null || f.via.length ||
        !['unapproved','policy','credential'].includes(f.reason) || f.category === 'unknown') return [];
    return current.discovery.fields.filter(field=>field.category===f.category).flatMap(field=>
      field.origins.filter(o=>o.step===f.sink && o.use==='read' && o.kind!=='pill')
        .map(o=>({path:field.path,method:o.method})));
  }
  const sourceName = f => f.source !== null ? stepName(f.source) : ['literal','dlp'].includes(f.reason)
    ? t('Fixed input','직접 입력값') : localReads(f).length
      ? t('Script read in this step','이 단계의 Script 조회') : t('Unknown source','출처 미확인');
  function pathName(f) {
    const via = f.via.map(id => {
      const type = current.steps[id].kind;
      if (type === 'custom') return stepName(id)+' '+kind.custom;
      return stepName(id)+(['loop','set_variables','assign_outputs'].includes(type) ? ' '+viaLabel[type] : '');
    });
    return [sourceName(f),...via,stepName(f.sink)].join(' → ');
  }
  function appendPath(box,f) {
    const reads=localReads(f);
    if (reads.length) {
      box.append(block('lineage',stepName(f.sink)+t(' · Script reads in this category',' · 이 분류로 읽은 필드')));
      for (const {path,method} of reads.slice(0,3)) {
        const item=block('field-origin read-evidence');
        item.append(block('origin-kind '+(method?'include':'script'),method?'Script Include':'Script'),
          block('field-key',path));
        if (method) item.append(block('origin-method',method));
        box.append(item);
      }
      if (reads.length>3) box.append(block('sub',t('See all reads under Sensitive fields.',
        '민감 정보 설정에서 전체 목록을 확인하세요.')));
      box.append(block('sub design-scope',t(
        'These fields are read in the saved script. The actual return value and delivery were not checked.',
        '저장된 스크립트에서 읽는 필드입니다. 실행 시 반환값과 전달 여부는 확인하지 않았습니다.')));
      return;
    }
    box.append(block('lineage',pathName(f)));
    if (customLog(f)) box.append(block('sub design-scope',t(
      'Static analysis of the Custom Action’s Script and Log steps identified this path. Execution and log entries were not checked.',
      '사용자 지정 액션의 Script와 Log 설정을 정적으로 분석한 경로입니다. 실제 실행 여부나 로그 기록은 확인하지 않았습니다.')));
    else if (f.source !== null) box.append(block('sub design-scope',t(
      'Saved design path. Execution and transfer were not checked.',
      '저장된 설계의 경로입니다. 실행과 전송 여부는 검사하지 않습니다.')));
  }
  function explanation(f) {
    if (f.reason === 'dlp') {
      if (f.category === 'credential') return t(
        'A fixed value matches a credential pattern. Credentials are prohibited here.',
        '직접 입력한 값에서 인증 정보 패턴을 찾았습니다. 이 위치에는 인증 정보를 사용할 수 없습니다.');
      if (f.status === 'review') return t(
        'A fixed value matches a sensitive data pattern. Check its classification in Studio.',
        '직접 입력한 값에서 민감 정보 패턴을 찾았습니다. Studio에서 분류를 확인하세요.');
      return t('A fixed value matches a sensitive data pattern without approval for this destination.',
        '직접 입력한 값에서 이 목적지로 전달이 승인되지 않은 민감 정보 패턴을 찾았습니다.');
    }
    if (customLog(f) && f.status === 'deny' && f.reason === 'policy') return t(
      'Your organization prohibits logging this data.','회사 정책에서 이 정보를 로그에 기록하는 것을 금지합니다.');
    const throughCall = f.channel === 'lookup' && f.via.some(id => current.steps[id].kind === 'subflow');
    if (!throughCall && tone(f) === 'evidence') return t(
      'This step uses the input to filter internal records. This path alone does not show an external transfer.',
      '이 단계에서 입력값으로 내부 레코드를 조회합니다. 이 경로만으로는 외부 전송 여부를 알 수 없습니다.');
    if (tone(f) === 'evidence') return t(
      'The subflow uses this input to filter internal records. This path alone does not show an external transfer.',
      '하위 Flow가 이 인자로 내부 레코드를 조회합니다. 이 경로만으로는 외부 전송 여부를 알 수 없습니다.');
    if (f.channel === 'lookup' && f.reason === 'credential') return t(
      'This step uses credentials as an internal lookup condition.',
      '이 단계에서 인증 정보를 내부 조회 조건에 사용합니다.');
    if (f.reason === 'policy' && f.status === 'deny') return t(
      'Your organization prohibits this data transfer.','회사 정책에서 이 정보의 전달을 금지합니다.');
    if (f.reason === 'policy' && f.status === 'allow') return t(
      'Allowed by the applied policy.','적용 정책에서 허용한 경로입니다.');
    return reason[f.reason] || t('Policy coverage could not be verified.','정책 적용 여부를 확인할 수 없습니다.');
  }
  function decisionBasis(f) {
    if (f.reason === 'policy' && ['allow','deny'].includes(f.status)) {
      const decision = f.status === 'allow' ? t('an allow','허용') : t('a deny','금지');
      return t('The category, channel, destination and masking status match '+decision+' rule.',
        '정보 분류, 채널, 목적지, 마스킹 조건이 '+decision+' 규칙과 일치합니다.');
    }
    if (f.reason === 'unapproved' && f.status === 'deny') return t(
      'No matching approval. The default policy prohibits this path.',
      '일치하는 허용 규칙이 없어 기본 정책에 따라 금지됩니다.');
    if (f.reason === 'unapproved' && f.status === 'review') return t(
      'No matching approval. This input needs review.',
      '일치하는 허용 규칙이 없어 검토가 필요합니다.');
    if (f.reason === 'credential' && f.status === 'deny') return t(
      'Credentials are always prohibited here, regardless of the destination.',
      '목적지와 관계없이 이 위치에는 인증 정보를 사용할 수 없습니다.');
    if (unclassifiedLookup(f)) return t(
      'The filter source is known, but its data category is unverified.',
      '조회 조건의 출처는 확인했지만 정보 분류는 미확인입니다.');
    return explanation(f);
  }
  // Use only the checked projection. A category or a destination class cannot
  // identify a particular field, recipient or runtime value.
  function transferEvidence(f) {
    const details = document.createElement('details'), title = document.createElement('summary');
    details.className = 'transfer-evidence';
    title.textContent = t('View evidence','판정 근거 보기');
    const list = document.createElement('dl');
    function row(name,value) {
      const term = document.createElement('dt'), description = document.createElement('dd');
      term.textContent = name; description.textContent = value;
      list.append(term,description);
    }
    const namedStep = id => id ? stepName(id)+' '+kind[current.steps[id].kind] : stepName(id);
    const channel = {email:t('Email','이메일'),http:t('HTTP request','HTTP 요청'),
      log:t('Log entry','로그 기록'),write:kind.write,lookup:t('Lookup filter','조회 조건'),
      unknown:t('Channel unverified','채널 미확인')};
    const filter = unclassifiedLookup(f);
    row(t('Data','정보 분류'),category[f.category]);
    row(t('Source','출처'),f.source === null ? sourceName(f) : namedStep(f.source));
    if (f.via.length) row(t('Via','경유'),f.via.map(id => current.steps[id].kind === 'subflow'
      ? stepName(id)+' '+t('Subflow input','하위 Flow 인자') : namedStep(id)).join(' → '));
    row(t('Channel','채널'),stepName(f.sink)+' '+channel[filter ? 'lookup' : f.channel]);
    row(t('Destination','목적지'),destination[filter ? 'internal' : f.destination]);
    const settings = {
      email:t('In Send Email compare the recipient, subject and body data pills with the source. A recipient and a value included in the message are different uses.',
        'Send Email의 받는 사람·제목·본문에 연결된 데이터 필을 확인하세요. 수신 주소로 쓰인 값과 메일에 담긴 값을 구분해야 합니다.'),
      lookup:t('Follow the subflow input or source pill to the lookup condition. It does not identify which returned fields are used later.',
        '조회 조건의 데이터 필을 출처나 하위 Flow의 입력 인자와 대조하세요. 조회 결과 중 이후 단계에서 쓰는 필드는 이 조건만으로 알 수 없습니다.'),
      http:t('Check the URL, query parameters, headers and request body separately. The destination class does not identify the endpoint.',
        '요청 주소, 쿼리 매개변수, 헤더, 본문을 각각 확인하세요. 목적지 분류만으로 실제 호출 주소를 알 수 없습니다.'),
      write:t('Check the source pill and the destination field assignment on the record.',
        '레코드에 값을 쓰는 단계에서 입력 데이터 필과 저장 대상 필드의 연결을 확인하세요.'),
      log:localReads(f).length ? t(
        'Check which fields the script returns or logs on each branch. No log contents were read.',
        '스크립트의 각 분기에서 반환하거나 로그에 기록하는 필드를 확인하세요. 실제 로그 내용은 조회하지 않았습니다.') :
        t('Check substitutions and data pills in the log message. The log contents were not read.',
        '로그 메시지에 삽입되는 변수와 데이터 필을 확인하세요. 실제 로그 내용은 조회하지 않았습니다.')
    };
    const setting = settings[filter ? 'lookup' : f.channel];
    if (f.bindings) {
      for (const [pill,slot] of f.bindings) row(mailSlots[slot],mailPills[pill]);
    } else if (setting) row(t('Check inputs','입력 확인'),setting);
    row(t('Masking','마스킹'),f.masked
      ? t('A masking step is configured. Its output was not verified.',
        '마스킹 설정을 확인했습니다. 실제 처리 결과는 검증하지 않았습니다.')
      : t('Masking could not be confirmed from the design.','설계에서 마스킹 여부를 확인할 수 없습니다.'));
    row(t('Reason','근거'),decisionBasis(f));
    details.append(title,list,block('transfer-scope',f.bindings || current.discovery ? t(
      'Standard labels describe the saved design. No values or addresses are shown. Execution and delivery were not checked.',
      '저장된 설계의 연결을 표준 이름으로 표시합니다. 실제 값과 주소는 표시하지 않습니다. 실제 실행이나 전송 여부는 확인하지 않았습니다.') : t(
      'Saved design only. This result omits field names, raw values and addresses. Execution and delivery were not checked.',
      '저장된 설계 기준입니다. 결과에 필드명, 원문, 주소는 포함되지 않습니다. 실제 실행이나 전송 여부는 확인하지 않았습니다.')));
    return details;
  }
  function button(text,action,cls='') {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = text; b.onclick = action;
    return b;
  }
  function statusTag(status,count='',name=label[status]) {
    const tag = document.createElement('span');
    tag.className = 'flag '+status;
    tag.textContent = name+(count !== '' ? ' '+count : '');
    return tag;
  }
  const motion = $('#motion'), check = $('#check');
  let current, findings = [], selected, pathIndex = 0, policy = false, overlay = true;
  // The settings draft is confined to the authorized panel. Never attach it to
  // the Studio binding, send it in a refresh or persist it in extension storage.
  let fieldDraft = null, applying = false, publication = null;
  const isReviewer = () => current?.role === 'reviewer';
  function setMotion(paused) {
    host.classList.toggle('paused',paused);
    motion.textContent = paused ? t('Play motion','모션 재생') : t('Pause motion','모션 정지');
  }
  setMotion(matchMedia('(prefers-reduced-motion: reduce)').matches);
  motion.onclick = () => setMotion(!host.classList.contains('paused'));
  $('#refresh span').textContent = t('Recheck','다시 검사');
  $('#check span').textContent = t('Auto check','자동 검사');
  check.title = t('Show or hide findings. Automatic checks stay on.','검사 표시만 전환합니다. 자동 검사는 계속됩니다.');
  for (const [k,name] of [['action','Action'],['if','Flow Logic'],['end','End Flow']]) {
    $('.fk-key').append(icons.render(k),name);
  }
  function showState(key,retainDraft=false) {
    if (!retainDraft) fieldDraft = null;
    // The integrated sidebar closes the frame on notify(null). During a
    // save or expected republication keep its shell open, with no old
    // counts, paths or step marks. A denial and navigation still clear it.
    const applyingHere=key==='applying' || !!publication && ['stale','delayed','invalid','conflict','uncertain'].includes(key);
    if (!applyingHere) frame?.classList?.remove('fk-edit-fields');
    if (binding) binding.select?.(null);
    if (binding && key !== 'checking')
      binding.notify(applyingHere ? {role:'reviewer',steps:[],marks:[]} : null);
    viewport.update(null,true);
    current = selected = null; findings = []; policy = false;
    host.dataset.tone = '';
    $('.workspace').hidden = aside.hidden = motion.hidden = true;
    $('.fk-map-space').replaceChildren(); aside.replaceChildren();
    $('#role').textContent = ''; $('#counts').replaceChildren();
    $('#empty').hidden = false; $('#empty').textContent = state[key];
    check.disabled = true;
    $('#status').textContent = t('Saved design only · No runtime monitoring','저장된 설계 기준 · 실행 기록 미조회');
  }
  function summary() {
    const counts = $('#counts');
    counts.replaceChildren();
    const count = name => findings.filter(f => tone(f) === name).length;
    if (count('deny')) counts.append(statusTag('deny',count('deny')));
    const unknown = findings.filter(f => f.status === 'unknown');
    if (unknown.length) {
      const types = new Set(unknown.flatMap(group => group.reasons)).size;
      const tag = statusTag('unknown','',t('Unverified steps '+unknown.length+' · Reasons '+types,
        '미확인 '+unknown.length+'단계 · 사유 '+types+'종'));
      tag.classList.add('review');
      counts.append(tag);
    }
    if (count('review')) counts.append(statusTag('review',count('review')));
    if (!counts.childElementCount && count('evidence')) counts.append(statusTag('evidence',count('evidence')));
    if (!counts.childElementCount) counts.textContent = findings.length
      ? t('No flagged paths','지적 경로 없음') : t('No paths identified','식별 경로 없음');
  }
  function diagram() {
    const roots = [], nodes = [];
    for (const s of current.steps) {
      const logic = ['trigger','if','elseif','else','loop','parallel','end'].includes(s.kind);
      const icon = ['trigger','lookup','email','write','log'].includes(s.kind) ? 'servicenow'
        : ['transform','set_variables','assign_outputs'].includes(s.kind) ? 'variables' :
          ['http','custom'].includes(s.kind) ? 'action' : s.kind;
      const node = {id:'step-'+s.id,number:s.id,kind:logic ? s.kind : 'action',icon,
        label:kind[s.kind],notes:[],children:[]};
      if (s.kind === 'custom') node.notes.push(t('Static analysis','정적 분석'));
      nodes.push(node);
      (s.parent === null ? roots : nodes[s.parent].children).push(node);
    }
    for (const s of current.steps) {
      if (s.kind !== 'subflow') continue;
      const call = nodes[s.id];
      call.notes.push(call.children.length
        ? t('Nested steps below','하위 단계 포함')
        : t('Nested design unverified','하위 설계 미확인'));
    }
    const graph = block('fk-graph');
    graph.dataset.centerTree = '';
    graph.append(sequence(roots),block('fk-wires'));
    $('.fk-map-space').replaceChildren(graph);
    for (const s of current.steps) {
      const card = $('#step-'+s.id);
      if (s.kind === 'subflow' && nodes[s.id].children.length) {
        card.parentElement.parentElement.classList.add('security-call');
      }
      const paths = findings.filter(f => f.sink === s.id && (isReviewer() || f.status !== 'allow'));
      if (paths.length) {
        const first = tone(paths[0]);
        const size = paths.filter(f => tone(f) === first).length;
        card.append(statusTag(first,size > 1 ? size : ''));
        card.onclick = () => choose(selected && paths.includes(selected) && overlay && !policy ? null : paths[0]);
      } else card.disabled = true;
    }
  }
  function advice(f) {
    if (f.reason === 'scoped') return t(
      'Check the class definition in Studio, including any Script Include handling these inputs.',
      'Studio에서 이 입력을 처리하는 클래스나 Script Include의 정의를 확인하세요.');
    if (f.reason === 'rest') return t(
      'Check the request URL, headers and body in the action definition. The script was not run.',
      '액션 정의에서 요청 주소와 헤더, 본문을 확인하세요. 스크립트는 실행하지 않았습니다.');
    if (unclassifiedLookup(f)) return isReviewer()
      ? t('Check the source field in Studio and its classification in the company policy.',
        'Studio에서 원본 필드를 확인하고 회사 정책의 필드 분류와 대조하세요.')
      : t('Ask your security team to check the data type of the source field.',
        '보안 관리자에게 원본 필드의 정보 분류를 확인해 달라고 요청하세요.');
    if (f.channel === 'lookup' && f.category === 'credential') return t(
      'Remove credentials from the filter and confirm the lookup key with your security team.',
      '조회 조건에서 인증 정보를 제거하고 보안 관리자와 조회 기준을 확인하세요.');
    if (f.category === 'credential') return t('Remove the credential value and use an approved connection alias.',
      '입력한 인증 정보를 빼고 회사에서 승인한 연결 별칭을 사용하세요.');
    if (f.category === 'wallet_address') return t(
      'Check whether the wallet address links a person to a transaction. Use a request ID if the address is unnecessary.',
      '지갑 주소가 특정인과 거래를 연결하는지 확인하세요. 주소가 필요 없다면 요청 번호만 남기세요.');
    if (f.category === 'rpc_endpoint') return t(
      'Check the RPC endpoint for private node details or embedded credentials. Use an approved connection alias.',
      'RPC 주소에 비공개 노드 정보나 인증 정보가 포함됐는지 확인하고 승인된 연결 별칭을 사용하세요.');
    if (f.reason === 'literal') return isReviewer()
      ? t('Check the fixed value in Studio against the data policy for this destination.',
        'Studio에서 직접 입력한 값을 확인하고 해당 목적지의 정보 처리 정책과 대조하세요.')
      : t('Review the fixed value in Studio and remove any unnecessary sensitive details.',
        'Studio에서 직접 입력한 값을 확인하고 불필요한 민감 정보를 제거하세요.');
    if (f.reason === 'reference') return isReviewer()
      ? t('Check access to the source step and trace the pill through input and output mappings in Studio.',
        '원본 단계의 조회 권한을 확인하고 Studio에서 데이터 필의 입출력 연결을 따라가세요.')
      : t('Check that the data pill points to the intended step and field in Studio.',
        'Studio에서 데이터 필이 의도한 단계와 필드를 가리키는지 확인하세요.');
    if (f.reason === 'conditional') return isReviewer()
      ? t('Review all reachable exits and the value returned by each path.',
        '각 경로의 종료 지점과 그때 반환되는 값을 확인하세요.')
      : t('Check whether every branch sets this value before the flow ends.',
        '모든 분기에서 Flow가 끝나기 전에 이 값을 설정하는지 확인하세요.');
    if (f.reason === 'unmapped') return isReviewer()
      ? t('Verify the action version, inputs and destinations before adding a policy mapping.',
        '액션 버전과 입력, 목적지를 확인한 후 정책에 동작 매핑을 등록하세요.')
      : t('Ask the action owner which inputs it reads and where it stores or sends them.',
        '액션 담당자에게 어떤 입력을 읽고 어디에 저장하거나 전달하는지 확인하세요.');
    if (f.status !== 'deny') return isReviewer()
      ? t('Verify the step’s input types and destination in Studio. Compare them with the approved scope before publishing.',
        'Studio에서 이 단계의 입력과 수신처를 확인하고, 게시 전에 승인 범위와 대조하세요.')
      : t('Ask your security team to verify the data type and destination before publishing.',
        '게시 전에 보안 관리자에게 이 단계의 정보 종류와 목적지 검토를 요청하세요.');
    return t('Remove this data from the step or use a destination approved for it. Save in Studio to recheck.',
      '이 단계의 입력에서 해당 정보를 빼거나 회사가 허용한 목적지로 바꾸세요. Studio에 저장하면 다시 검사합니다.');
  }
  const groupSummary = group => t('Reasons '+group.reasons.length+' · Findings '+group.paths.length,
    '사유 '+group.reasons.length+'종 · 세부 항목 '+group.paths.length+'건');
  function unknownDetail(box,group,f) {
    for (const [i,key] of group.reasons.entries()) {
      const message = key === f.reason && unclassifiedLookup(f)
        ? t('The source step is known. The type of data used in the filter is unverified.',
          '출처 단계는 확인했습니다. 조회 조건에 쓰인 정보의 분류는 미확인입니다.')
        : reason[key];
      const note = block('explanation unknown-reason',(i+1)+'. '+(message ||
        t('Policy coverage could not be verified.','정책 적용 여부를 확인할 수 없습니다.')));
      if (key === f.reason) note.setAttribute('aria-current','true');
      box.append(note);
    }
    if (group.paths.length > 1) {
      const select = document.createElement('select');
      select.className = 'unknown-paths';
      select.setAttribute('aria-label',t('Select a finding to trace','경로를 볼 세부 항목 선택'));
      for (const [i,path] of group.paths.entries()) {
        const option = document.createElement('option');
        option.textContent = (i+1)+' / '+group.paths.length+' · '+t('Reason ','사유 ')+
          (group.reasons.indexOf(path.reason)+1)+' · '+pathName(path)+' · '+dataName(path)+' → '+targetName(path);
        select.append(option);
      }
      select.selectedIndex = pathIndex;
      select.onchange = () => {
        pathIndex = select.selectedIndex;
        paint();
        $('.unknown-paths')?.focus({preventScroll:true});
      };
      box.append(select);
    }
    box.append(block('sub',dataName(f)+' → '+targetName(f)));
    appendPath(box,f);
  }
  function userDetail(f) {
    const evidence = tone(f) === 'evidence';
    const box = block('fk-properties issue'+(evidence ? ' evidence' : ''));
    if (f.status === 'unknown') {
      box.append(block('headline',groupSummary(selected)));
      unknownDetail(box,selected,f);
    } else {
      if (!f.bindings) box.append(block('headline',dataName(f)+' → '+targetName(f)));
      else if (!binding) {
        box.append(block('headline',dataName(f)));
        appendMailBindings(box,f);
      }
      if (f.source !== null || customLog(f) || f.reason === 'dlp') appendPath(box,f);
      box.append(block('explanation',explanation(f)));
    }
    box.append(transferEvidence(f));
    const controls = block('issue-actions');
    controls.append(button(t('Collapse','접기'),() => choose(null),'fold'));
    box.append(controls);
    if (evidence) return box;
    const detail = document.createElement('details'), title = document.createElement('summary');
    title.textContent = f.status === 'deny' ? t('View suggestion','수정안 보기') : t('Next steps','확인 방법');
    detail.append(title);
    if (f.status === 'deny' && f.channel !== 'unknown') {
      detail.append(block('proposal',stepName(f.sink)+' · '+kind[f.channel]+' · '+dataName(f)+t(' excluded',' 제외')));
    }
    detail.append(block('guide',advice(f)));
    controls.prepend(detail);
    return box;
  }
  // Preview the effect of one explicit rule on the returned paths only.
  // Unresolved and mandatory decisions are never overridden, even locally.
  function ruleCard(rule) {
    const row = block('rule');
    const decision = rule.decision === 'deny' ? t('Prohibit','금지') : label.allow;
    row.append(statusTag(rule.decision,'',decision),block('headline',dataName(rule)),block('sub',targetName(rule)));
    const matched = findings.filter(f => f.channel !== 'lookup' && f.reason === 'policy' && f.status === rule.decision &&
      ['category','channel','destination','masked'].every(key => f[key] === rule[key]));
    if (!matched.length || rule.category === 'credential') return row;
    const trial = document.createElement('details'), title = document.createElement('summary');
    const change = rule.decision === 'allow' ? t('Prohibit','금지') : t('Allow','허용');
    title.textContent = t('Preview impact','영향 미리보기');
    const affected = [...new Set(matched.map(f => stepName(f.sink)))].join(', ');
    trial.append(title,block('proposal',t('Simulation only · ','미적용 · ')+decision+' → '+change),
      block('sub',t('Matching paths in this design','이 설계에서 바뀌는 경로')+' '+matched.length+' · '+affected),
      block('sub',t('Other findings stay unchanged.','다른 판정과 미확인 경로는 유지됩니다.')));
    row.append(trial);
    return row;
  }
  // Only the dedicated reviewer projection includes field metadata. Group on
  // its exact path, keeping the source and usage distinct even for one field.
  function fieldEditor(list) {
    const {fields,partial} = current.discovery;
    const draft = fieldDraft ||= {key:active.key,flow:current.flow,revision:current.revision,
      editToken:current.editToken,signature:JSON.stringify(current.discovery),changes:new Map(),term:'',filter:'all',collapsed:new Set()};
    const {changes} = draft;
    const direct = !!draft.editToken && typeof reader.apply==='function';
    const sources = {pill:t('Data pill','데이터 필'),script:'Script',include:'Script Include'};
    const uses = {read:t('Read','읽기'),query:t('Filter','조회 조건'),write:t('Write','쓰기')};
    const groups = new Map();
    const unknown = t('Unclassified','미분류');
    const name = value => value === 'unknown' ? unknown : category[value];
    function selectBox(label,cls,items,value) {
      const select = document.createElement('select');
      select.className = cls;
      select.setAttribute('aria-label',label);
      for (const [key,text] of items) {
        const option = document.createElement('option');
        option.value=key; option.textContent=text;
        select.append(option);
      }
      select.value=value;
      return select;
    }
    for (const field of fields) {
      const table = field.path.split('.')[0];
      if (!groups.has(table)) groups.set(table,[]);
      groups.get(table).push(field);
    }
    list.classList.add('field-editor');
    const intro = block('field-intro');
    const count = block('field-count');
    count.setAttribute('role','status');
    const tip = block('field-tip',direct ? t(
      'Policy v'+draft.revision+' · Review and apply changes to this Flow only.',
      '정책 v'+draft.revision+' · 변경안을 검토한 뒤 이 Flow에만 적용할 수 있습니다.') : t(
      'Draft for this Flow only. Review changes before merging in ServiceNow.',
      '이 Flow의 분류 초안입니다. 변경안을 확인한 뒤 ServiceNow에서 적용하세요.'));
    if (publication?.ready) {
      const {expected,error,prior} = publication;
      const notice=block(error?'field-partial apply-result':'apply-success apply-result');
      notice.setAttribute('role','status');
      if (error) notice.textContent=error==='conflict'
        ? t('The Flow or policy changed. Review the current classifications and edit again.',
          'Flow 또는 정책이 변경됐습니다. 최신 분류를 확인하고 다시 선택하세요.') : state[error];
      else {
        const now=current.findings.filter(f=>f.status==='deny').length;
        notice.append(block('apply-heading',t('Policy v'+expected+' applied · Rechecked',
          '정책 v'+expected+' 적용 · 재검사 완료')),
          block('apply-counts',t('Violations '+prior+' → '+now,'위반 '+prior+'건 → '+now+'건')));
        if (current.revision>expected) notice.append(block('field-tip',t(
          'Showing the latest policy v'+current.revision+'.','최신 정책 v'+current.revision+' 결과를 표시합니다.')));
      }
      intro.append(notice);
    }
    intro.append(count,tip);
    if (partial) intro.append(block('field-partial',t(
      'Some references could not be resolved. Check dynamic queries and restricted scripts in Studio.',
      '일부 참조를 추적하지 못했습니다. Studio에서 동적 조회와 접근이 제한된 스크립트를 확인하세요.')));
    list.append(intro);
    if (!fields.length) {
      count.textContent=t('No fields identified','확인된 필드 없음');
      tip.textContent=t('No field paths could be confirmed in this saved design.',
        '저장된 Flow에서 개별 필드 경로를 확인하지 못했습니다.');
      return;
    }
    const controls = block('field-tools');
    const search = document.createElement('input');
    search.type='search'; search.autocomplete='off'; search.spellcheck=false;
    search.className='field-search'; search.maxLength=160;
    search.placeholder=t('Table, field or method','테이블, 필드, 메서드 검색');
    search.setAttribute('aria-label',search.placeholder);
    search.value=draft.term;
    const filter = selectBox(t('Filter fields','필드 필터'),'field-filter',[
      ['all',t('All fields','전체 필드')],['unknown',unknown],['script',t('All scripts','스크립트 전체')],
      ['include','Script Include'],['query',uses.query],['write',uses.write],['changed',t('Edited','변경한 필드')]
    ],draft.filter);
    controls.append(search,filter);
    const tables = block('field-groups');
    const bar = block('draft-actions'), changeCount = block('draft-count');
    changeCount.setAttribute('role','status');
    const cancel = button(t('Reset','초기화'),() => {
      if (!confirm.hidden) {
        changes.clear();
        if (draft.filter === 'changed') filter.value=draft.filter='all';
        render(); search.focus(); return;
      }
      confirm.hidden=false; preview.hidden=true;
      cancel.textContent=t('Discard edits','변경 취소');
    },'draft-clear');
    const confirm = button(t('Keep','유지'),()=>{updateBar(); cancel.focus();},'draft-keep');
    const preview = button(t('Review draft','변경안 보기'),review,'draft-preview');
    bar.append(changeCount,cancel,confirm,preview);
    list.append(controls,tables); aside.append(bar);
    function updateBar() {
      bar.hidden=!changes.size;
      preview.hidden=false; confirm.hidden=true;
      cancel.textContent=t('Reset','초기화');
      changeCount.textContent=t('Draft · '+changes.size+' edited','미적용 · 변경 '+changes.size+'개');
      filter.children[filter.children.length-1].textContent=t('Edited','변경한 필드')+' ('+changes.size+')';
    }
    function originLine(o) {
      const line = block('field-origin');
      line.append(block('origin-kind '+o.kind,sources[o.kind]),
        block('origin-use',stepName(o.step)+' · '+uses[o.use]));
      if (o.method) line.append(block('origin-method',o.method));
      return line;
    }
    function fieldRow(field,matchOrigin) {
      const {path,locked,category:base}=field;
      // Keep the reason a field matched visible, even when it has more
      // than one origin. Do not reorder the saved model or draft signature.
      const origins=field.origins.slice();
      const first=origins.findIndex(matchOrigin);
      if (first>0) origins.unshift(...origins.splice(first,1));
      const row=block('field-row');
      const key=block('field-key',path.slice(path.indexOf('.')+1));
      key.title=path;
      const options=Object.keys(category).filter(value=>value===base ||
        (locked ? value==='credential' : value!=='unknown'));
      const select=selectBox(path,'field-class',options.map(value=>[value,name(value)]),changes.get(path) || base);
      select.disabled=options.length===1;
      const heading=block('field-line');
      heading.append(key,select);
      const why=block('field-origins');
      why.append(originLine(origins[0]));
      if (origins.length>1) {
        const more=document.createElement('details'), summary=document.createElement('summary');
        more.className='more-origins';
        summary.textContent=t('Show '+(origins.length-1)+' more','출처 '+(origins.length-1)+'개 더 보기');
        more.append(summary,...origins.slice(1).map(originLine));
        why.append(more);
      }
      row.append(heading,why);
      if (locked) row.append(block('field-lock',base==='credential' ?
        t('Set by shared policy','공통 정책으로 고정') :
        t('Shared policy · Can only change to credentials','공통 정책 · 인증 정보로만 변경 가능')));
      const edit=block('field-edit');
      const revert=button(t('Undo','되돌리기'),()=>{select.value=base; select.onchange(); select.focus();},'field-undo');
      edit.append(block('field-was',t('Applied · ','적용 중 · ')+name(base)),revert);
      row.append(edit);
      function paintRow() {
        row.classList.toggle('edited',changes.has(path));
        edit.hidden=!changes.has(path);
        select.classList.toggle('unclassified',select.value==='unknown');
      }
      select.onchange=()=>{
        if (!options.includes(select.value)) {select.value=changes.get(path) || base;return;}
        if (select.value===base) changes.delete(path);
        else changes.set(path,select.value);
        if (draft.filter==='changed' && !changes.has(path)) {render(); filter.focus();}
        else {paintRow(); updateBar();}
      };
      paintRow();
      return row;
    }
    function render() {
      const term=draft.term.trim().toLowerCase();
      const originMatch=field=>o=>{
        if (term && !field.path.includes(term) && !o.method.toLowerCase().includes(term)) return false;
        switch(draft.filter) {
          case 'include': return o.kind==='include';
          case 'script': return o.kind!=='pill';
          case 'query': case 'write': return o.use===draft.filter;
          default: return true;
        }
      };
      const matches = field => {
        const {path,origins}=field;
        if (!origins.some(originMatch(field))) return false;
        switch(draft.filter) {
          case 'unknown': return field.category==='unknown';
          case 'changed': return changes.has(path);
          default: return true;
        }
      };
      tables.replaceChildren();
      let visible=0;
      for (const [table,rows] of groups) {
        const items=rows.filter(matches);
        if (!items.length) continue;
        visible+=items.length;
        const group=document.createElement('details'), title=document.createElement('summary');
        group.className='field-group';
        group.open=!!term || draft.filter!=='all' || !draft.collapsed.has(table);
        group.ontoggle=()=>{
          if (!group.isConnected || draft.term || draft.filter!=='all') return;
          if (group.open) draft.collapsed.delete(table);
          else draft.collapsed.add(table);
        };
        title.append(block('field-table',table),block('table-count',String(items.length)));
        group.append(title,...items.map(field=>fieldRow(field,originMatch(field))));
        tables.append(group);
      }
      const missing=fields.filter(field=>field.category==='unknown').length;
      count.textContent=term || draft.filter!=='all'
        ? t(visible+' of '+fields.length+' fields',fields.length+'개 중 '+visible+'개 표시')
        : t('Tables '+groups.size+' · Fields '+fields.length+' · Unclassified '+missing,
          '테이블 '+groups.size+'개 · 필드 '+fields.length+'개 · 미분류 '+missing+'개');
      if (!visible) tables.append(block('field-none',t('No fields match.','조건에 맞는 필드가 없습니다.')),
        button(t('Clear filters','필터 지우기'),()=>{
          search.value=draft.term=''; filter.value=draft.filter='all'; render();search.focus();
        },'field-reset'));
      updateBar();
    }
    function review() {
      if (!changes.size || fieldDraft!==draft) return;
      const offset=list.scrollTop, back=button(t('← Back to fields','← 필드로 돌아가기'),()=>{
        list.replaceChildren(intro,controls,tables); bar.replaceChildren(changeCount,cancel,confirm,preview);
        updateBar(); list.scrollTop=offset; preview.focus();
      },'draft-back');
      list.replaceChildren(back,block('field-count',t('Proposed changes · '+changes.size,'미적용 변경안 · '+changes.size+'개')));
      bar.hidden=true;
      const diff={};
      for (const field of fields) if (changes.has(field.path)) {
        diff[field.path]=changes.get(field.path);
        const line=block('draft-change');
        line.append(block('field-key',field.path),block('draft-values',name(field.category)+' → '+name(diff[field.path])));
        list.append(line);
      }
      if (draft.revision>=2147483647) {
        list.append(block('field-partial',t('Revision limit reached. Contact your policy owner.',
          '정책 버전 한도에 도달했습니다. 정책 담당자에게 문의하세요.')));
        back.focus(); return;
      }
      if (direct) {
        list.append(block('field-tip',t(
          'Only these classifications will change. Security Check will run again automatically.',
          '이 Flow의 표시된 분류만 변경하고 Security Check를 자동으로 다시 실행합니다.')));
        const save=button(t('Apply policy','정책 적용'),()=>{
          if (save.disabled || save.isConnected===false || applying || manual ||
              fieldDraft!==draft || draft.key!==active?.key || draft.editToken!==current?.editToken ||
              document.hidden || frame?.hidden || policy!=='fields') return;
          save.disabled=true;
          return applyPolicy(diff);
        },'draft-apply');
        bar.replaceChildren(block('draft-count',t('This Flow · v','이 Flow · v')+draft.revision+' → v'+(draft.revision+1)),save);
        bar.hidden=false;
        list.scrollTop=0; back.focus();
        return;
      }
      list.append(block('field-tip',t(
        'Merge only these fields into policy v'+draft.revision+' in ServiceNow. Keep other settings and increase the revision. No changes have been applied.',
        'ServiceNow 정책 v'+draft.revision+'에 변경한 필드만 병합하고 버전을 올리세요. 다른 설정은 유지하세요. 아직 적용되지 않았습니다.')));
      const json=JSON.stringify({revision:draft.revision+1,flowFields:{[draft.flow]:diff}},null,2);
      const code=document.createElement('textarea');
      code.className='draft-json'; code.readOnly=true; code.spellcheck=false;
      code.setAttribute('aria-label',t('Proposed field changes JSON','필드 변경안 JSON')); code.value=json;
      const message=block('copy-result'); message.setAttribute('role','status');
      const copy=button(t('Copy JSON','JSON 복사'),async()=>{
        if (fieldDraft!==draft || !code.isConnected) return;
        try {
          await navigator.clipboard.writeText(json);
          message.textContent=t('Draft copied','변경안을 복사했습니다.');
        } catch {
          if (!code.isConnected) return;
          code.focus(); code.select();
          message.textContent=t('Copy the selected text manually.','선택된 내용을 직접 복사하세요.');
        }
      },'draft-copy');
      list.append(code,copy,message);
      list.scrollTop=0; back.focus();
    }
    search.oninput=()=>{draft.term=search.value; render();};
    filter.onchange=()=>{draft.filter=filter.value; render();};
    render();
  }
  function reviewerPanel() {
    aside.replaceChildren();
    aside.hidden = !overlay || !isReviewer();
    const editing = !aside.hidden && policy === 'fields' && !!current.discovery;
    frame?.classList?.toggle('fk-edit-fields',editing);
    aside.classList.toggle('editing-fields',editing);
    if (aside.hidden) return;
    const bar = block('review-heading',t('Security review','보안 검토'));
    bar.append(block('revision',t('Applied · v','적용 중 · v')+current.revision));
    const nav = block('tabs');
    const listTab = button(t('Findings','검토 목록'),() => { policy = false; paint(); });
    const rulesTab = button(t('Applied policy','적용 정책'),() => refresh(true));
    listTab.setAttribute('aria-pressed',String(!policy)); rulesTab.setAttribute('aria-pressed',String(policy === true));
    nav.append(listTab,rulesTab);
    if (current.discovery) {
      const fieldsTab = button(t('Sensitive fields','민감 정보 설정'),() => {
        if (!editing) refresh('fields');
      },'fields-tab');
      fieldsTab.setAttribute('aria-pressed',String(editing));
      nav.append(fieldsTab);
    }
    aside.append(bar,nav);
    const list = block('review-list');
    aside.append(list);
    if (editing) return fieldEditor(list);
    if (policy) {
      // A classification can come from a fixed input or a field even when
      // no explicit rule exists for its channel and destination.
      const seen = new Set(current.findings.map(f => f.category));
      seen.delete('unknown');
      if (seen.size) list.append(block('headline',t('Detected in this design','이 설계에서 확인한 분류')),
        block('hint detected-categories',[...seen].map(key => category[key]).join(' · ')));
      list.append(block('headline',t('Configured rules','등록된 규칙')+' · '+current.rules.length),
        block('hint',t('Read only. Rules are managed in your ServiceNow instance.',
          '읽기 전용입니다. 정책은 고객사 ServiceNow에서 관리합니다.')));
      for (const rule of current.rules) list.append(ruleCard(rule));
      if (!current.rules.length) list.append(block('hint',t('No explicit rules.','등록된 규칙이 없습니다.')));
      return;
    }
    if (!findings.length) list.append(block('hint',t('No paths identified in this design.','설계에서 식별한 경로가 없습니다.')));
    for (const f of findings) {
      const style = tone(f);
      const item = block('review-item '+style);
      const row = button('',() => choose(f),'review-row');
      if (binding) row.dataset.fkFinding = String(f.sink);
      const detail = f.paths ? groupSummary(f) : f.channel === 'unknown' && f.destination === 'unknown' && reason[f.reason]
        ? reason[f.reason] : targetName(f);
      const heading = f.paths ? (f.sink ? kind[current.steps[f.sink].kind] : '') : dataName(f);
      findingHeading(row,f,heading,detail);
      row.setAttribute('aria-expanded',String(selected === f)); item.append(row);
      if (selected === f) {
        const info = block('review-detail');
        if (f.paths) unknownDetail(info,f,f.paths[pathIndex]);
        else {
          appendPath(info,f);
          if (detail !== explanation(f)) info.append(block('explanation',explanation(f)));
        }
        const path = f.paths?.[pathIndex] || f;
        info.append(transferEvidence(path));
        if (style !== 'allow' && style !== 'evidence') info.append(block('guide',advice(path)));
        item.append(info);
      }
      list.append(item);
    }
    const active = list.querySelector('[aria-expanded=true]');
    if (active) list.scrollTop = Math.max(0,active.offsetTop-12);
  }
  const marker = f => tone(f)==='evidence' ? 'lookup' : tone(f);
  function place(state) {
    const open = document.querySelector('.inspect-setting');
    if (!open) return;
    open.disabled = state==='unmatched';
    open.textContent = state==='nested' ? t('Find subflow on map','호출 단계에서 하위 흐름 보기') :
      state==='container' ? t('Child not matched · Locate call','하위 단계 매칭 불가 · 호출 위치 보기') :
      state==='matched' ? t('Show step inputs','단계 입력 보기') :
      state==='focus' ? t('Locate on map','단계 위치 보기') :
      t('Saved step not matched on map','저장된 단계와 현재 지도를 연결하지 못했습니다');
  }
  function detailPane(f,jump) {
    if (!isReviewer()) {
      aside.hidden=false;
      const list=block('review-list user-findings');
      aside.replaceChildren(list);
      for (const item of findings) {
        if (item.status==='allow') continue;
        const card=block('review-item '+tone(item));
        const row=button('',()=>choose(selected===item ? null : item),'finding-row');
        row.dataset.fkFinding=String(item.sink);
        row.setAttribute('aria-expanded',String(selected===item));
        findingHeading(row,item,dataName(item),targetName(item));
        card.append(row);
        if (selected===item && f) card.append(userDetail(f));
        list.append(card);
      }
      if (!list.childElementCount) list.append(block('hint',t('No flagged paths in this result.','이 결과에 표시할 항목이 없습니다.')));
    }
    const location=binding.select(f ? {source:f.source,via:[...f.via],sink:f.sink,status:marker(f)} : null,jump);
    const evidence = aside.querySelector('.transfer-evidence');
    if (evidence && f) {
      const open=button('',()=>binding.inspect(),'inspect-setting');
      evidence.before(open);
      place(location);
    }
    const selectedRow=aside.querySelector('[data-fk-finding][aria-expanded=true]');
    if (selectedRow) {
      const list=aside.querySelector('.review-list');
      list.scrollTop=Math.max(0,selectedRow.parentElement.offsetTop-2);
    }
  }
  function paint(jump=false) {
    const f = overlay && !policy ? selected?.paths?.[pathIndex] || selected : null;
    check.setAttribute('aria-pressed',String(overlay));
    host.classList.toggle('plain',!overlay);
    host.dataset.tone = f ? tone(f) : '';
    motion.hidden = !f || f.source === null;
    for (const card of host.querySelectorAll('[data-review-mark]')) {
      delete card.dataset.reviewMark; card.removeAttribute('aria-current');
    }
    host.querySelectorAll('.issue,.mark,.picked').forEach(el => el.remove());
    reviewerPanel();
    if (binding) return detailPane(f,jump);
    const target = f && $('#step-'+f.sink);
    if (f) {
      const mark = (id,key,text) => {
        const card = $('#step-'+id);
        card.dataset.reviewMark = key; card.append(block('mark',text));
      };
      if (f.source !== null) mark(f.source,'source',t('Source','출처'));
      for (const id of f.via) mark(id,'via',viaLabel[current.steps[id].kind] || t('Via','가공'));
      target.dataset.reviewMark = 'target'; target.setAttribute('aria-current','step');
      const badge = target.querySelector('.flag');
      if (badge && !badge.classList.contains(tone(f))) {
        const chosen = statusTag(tone(f));
        chosen.classList.add('picked');
        target.append(chosen);
      }
      if (!isReviewer()) {
        const info = userDetail(f);
        const evidence = tone(f) === 'evidence';
        const issues = findings.filter(item => item.status !== 'allow' && (tone(item) === 'evidence') === evidence);
        const related = !evidence && findings.find(item => item.sink === f.sink && tone(item) === 'evidence');
        if (related) info.querySelector('.issue-actions').append(button(label.evidence,() => choose(related),'fold'));
        if (issues.length > 1) {
          const i = issues.indexOf(selected);
          info.querySelector('.issue-actions').append(button(t('Next','다음')+'  '+(i+1)+' / '+issues.length,
            () => choose(issues[(i+1)%issues.length]),'cycle'));
        }
        target.parentElement.append(info);
      }
    }
    viewport.update(pane,true); viewport.highlight(target || null); viewport.trace();
    if (jump && target) {
      viewport.prepareJump(target);
      target.parentElement.scrollIntoView({block:'center',inline:'center'});
    }
  }
  function choose(f) {
    // Clicking a card can also reopen a collapsed reviewer view.
    if (!overlay && isReviewer()) {
      overlay = true;
      return refresh(false,f?.sink);
    }
    selected = f; pathIndex = 0; policy = false; overlay = true; paint(true);
  }
  check.onclick = () => {
    overlay = !overlay;
    if (overlay && isReviewer()) return refresh(policy);
    paint(overlay);
  };
  function display(model,environment,request) {
    if (model.role !== 'reviewer' || !model.discovery || fieldDraft && (
        fieldDraft.key !== active.key || fieldDraft.flow !== model.flow ||
        fieldDraft.editToken !== model.editToken || fieldDraft.revision !== model.revision ||
        fieldDraft.signature !== JSON.stringify(model.discovery))) {
      fieldDraft = null;
    }
    if (!model.editToken || model.role!=='reviewer' || !model.discovery ||
        publication?.ready && publication.ready!==model.revision) publication=null;
    if (publication && !publication.ready) {
      // A newer revision can supersede a successful POST before the first
      // GET. Only claim success for fields actually present in this result.
      if (publication.changes) {
        const actual=new Map(model.discovery.fields.map(f=>[f.path,f.category]));
        if (Object.entries(publication.changes).some(([path,value])=>actual.get(path)!==value))
          publication={error:'conflict'};
        else delete publication.changes;
      }
      publication.ready=model.revision;
      request={rules:'fields'};
    }
    if (binding) {
      // Send only structural enums and ordinal marks to the native map. No
      // inputs, policy rules, category values or raw records go to the editor.
      binding.notify({role:model.role,denied:model.findings.filter(f=>f.status==='deny').length,
        steps:model.steps.map(({id,parent,kind})=>({id,parent,kind})),
        marks:groupFindings(model.findings).filter(f=>f.status!=='allow' || model.role==='reviewer')
          .map(f=>({id:f.sink,status:marker(f)}))});
      if (frame.hidden) return;
    }
    const same = current && JSON.stringify(model) === JSON.stringify(current);
    if (!same) {
      viewport.update(null,true);
      current = model;
      findings = groupFindings(model.findings);
      pathIndex = 0;
      const requested = isReviewer() && findings.find(f => f.sink === request?.sink);
      selected = requested || findings.find(f => f.status !== 'allow') || null;
      policy = false;
      $('#role').textContent = (isReviewer() ? t('Security admin','보안 관리자') : t('User','일반 사용자'))+
        (environment === 'A' ? ' · On-premise' : ' · SaaS');
      $('#empty').hidden = true; $('.workspace').hidden = false; check.disabled = false;
      summary();
      if (!binding) diagram();
    }
    if (request?.rules && isReviewer()) {
      policy = request.rules === 'fields' ? (current.discovery ? 'fields' : false) : true;
      overlay = true;
    }
    if (!same || request?.rules) paint(!same);
    if (request?.rules === 'fields') aside.querySelector('.fields-tab')?.focus();
    $('#status').textContent = t('Saved design checked','저장본 자동 검사 완료')+' · '+
      new Date().toLocaleTimeString(document.documentElement.lang)+' · '+t('Design only','설계 기준');
  }

  // Keep one in-memory result. Drop it immediately on navigation, loss of access
  // or a new save. A late reply cannot repopulate a different tab or document.
  const reader = globalThis.flokySecurityReader, recheck = $('#refresh');
  let epoch = 0, active, timer, next = 0, pending = false, manual = null;
  const retryAfter = [2000,4000,8000,15000];
  let misses = 0;
  function schedule(delay) {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(scan,delay);
  }
  function reset() {
    epoch++; active = null; next = 0; misses = 0; overlay = true;
    publication=null;
    finishRefresh();
    showState('waiting'); schedule(100);
  }
  function finishRefresh() {
    manual = null; recheck.disabled = false;
  }
  function refresh(rules=false,sink) {
    // Only navigation invalidates an in-flight denial. Coalesce manual clicks.
    if (manual || applying) return;
    manual = {rules,sink}; recheck.disabled = true; next = 0;
    if (isReviewer()) showState('checking',true);
    if (!pending) schedule(0);
  }
  function waitingForPolicy() {
    const revision=publication.expected;
    $('#empty').textContent=t('Policy v'+revision+' saved. Waiting for the new Security Check result…',
      '정책 v'+revision+' 저장 완료. 새 Security Check 결과를 기다리고 있습니다…')+
      (misses===retryAfter.length ? ' '+state.delayed : '');
  }
  async function applyPolicy(changes) {
    // Discard any older poll, retire the draft and hide all prior findings.
    // A timed-out POST may have committed. Only GETs are ever retried.
    const id=++epoch, editor=active, model=current;
    applying=true; publication=null; recheck.disabled=true;
    showState('applying');
    let result;
    try {
      const before=await reader.locate(binding);
      if (id!==epoch) return;
      if (before?.key!==editor.key || before.settling) return reset();
      try { result=await reader.apply(editor,model,changes); } catch { /* unknown outcome */ }
      if (id!==epoch) return;
      const after=await reader.locate(binding);
      if (id!==epoch) return;
      if (after?.key!==editor.key || after.settling) return reset();
      misses=0; next=0;
      if (result?.error==='denied') {
        showState('denied'); next=Date.now()+15000;
      } else if (result?.revision===model.revision+1 && !result.error) {
        publication={expected:result.revision,changes,prior:model.findings.filter(f=>f.status==='deny').length};
        waitingForPolicy();
      } else {
        const error=result?.error==='stale'?'conflict':result?.error==='invalid'?'invalid':'uncertain';
        publication={error};
        showState(error);
      }
    } catch {
      if (id===epoch) { showState('uncertain'); next=0; }
    } finally {
      applying=false;
      if (id===epoch) finishRefresh();
      schedule(0);
    }
  }
  async function scan() {
    if (pending || applying || document.hidden) return;
    const id = epoch;
    let delay = 1500;
    pending = true;
    try {
      const editor = await reader.locate(binding);
      if (id !== epoch) return;
      if (!editor) {
        if (active) reset();
        else {
          // Switching workspaces clears active before locating the editor again.
          // Do not leave the parent showing the last role and violation count.
          binding?.notify(null);
          finishRefresh();
        }
        return;
      }
      if (editor.key !== active?.key) {
        // Preserve a user's display choice through saves, only for this document and Flow.
        if (editor.documentKey !== active?.documentKey) overlay = true;
        active = editor; next = 0; misses = 0; publication=null; finishRefresh();
        showState(editor.settling ? 'stale' : 'checking');
      }
      if (editor.settling || Date.now() < next) return;
      host.setAttribute('aria-busy','true');
      const request = manual;
      let response = await reader.read(editor);
      if (id !== epoch) return;
      if (response.error==='denied' || response.model && response.model.role!=='reviewer') publication=null;
      // A successful write can precede event-driven publication. Never
      // present the previous revision as a freshly checked result.
      if (publication?.expected && response.model?.revision<publication.expected) response={error:'stale'};
      // Clear privileged content before waiting for another editor lookup.
      misses = response.error === 'stale' ? Math.min(misses+1,retryAfter.length) : 0;
      if (!response.model) showState(misses === retryAfter.length ? 'delayed' : response.error);
      else if (isReviewer() && response.model.role !== 'reviewer') showState('checking');
      if (publication?.expected && response.error==='stale') waitingForPolicy();
      const after = await reader.locate(binding);
      if (id !== epoch) return;
      if (after?.key !== active.key || after.settling) return reset();
      if (!request && manual && response.model?.role === 'reviewer') {
        // The automatic GET predates the click. Recheck before revealing rules.
        delay = 0;
        return;
      }
      if (response.model) display(response.model,editor.instance.environment,request);
      finishRefresh();
      next = Date.now()+(misses ? retryAfter[misses-1] : 15000);
    } catch {
      if (id === epoch) {
        misses = 0; showState('unavailable'); finishRefresh(); next = Date.now()+15000;
      }
    } finally {
      pending = false; host.removeAttribute('aria-busy');
      schedule(epoch === id ? delay : 100);
    }
  }
  recheck.onclick = () => refresh(overlay && policy);
  if (binding) {
    const close=button('×',()=>binding.back(),'close-details');
    close.setAttribute('aria-label',t('Close security details','보안 상세 닫기'));
    document.querySelector('header').append(close);
    document.querySelector('header').append($('#counts'));
    frame.addEventListener('floky-location',e=>place(e.detail));
    frame.addEventListener('floky-finding',e=>{
      if (frame.hidden || !current) return;
      const entry=findings.find(f=>f.sink===e.detail && (f.status!=='allow'||isReviewer()));
      if (entry) choose(entry);
    });
    // Never reveal the previous session's rules on a workspace switch.
    frame.addEventListener('floky-view-change',() => {
      epoch++; active = null; next = 0; misses = 0; overlay = true;
      publication=null;
      finishRefresh(); showState('checking'); schedule(0);
    });
    document.addEventListener('keydown',event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) binding.back();
    });
  }
  chrome.tabs.onActivated.addListener(reset);
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (active?.target.tabId === id && (change.status === 'loading' || change.url)) reset();
  });
  document.addEventListener('visibilitychange',reset);
  window.addEventListener('pagehide',reset);
  reset();
})();
