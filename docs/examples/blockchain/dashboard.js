// Bundled with the same Security Check engine used by the Node run. The saved
// designs and replay receipts are fixed. Only synthetic field labels can change.
(() => {
  const {designs,basePolicy,defaults} = demo;
  let settings = demo.settings, active = designs[0], revision = 1;
  const $ = id => document.getElementById(id);
  const node = (tag,text,cls) => {
    const item = document.createElement(tag);
    if (text!==undefined) item.textContent = text;
    if (cls) item.className = cls;
    return item;
  };
  const categories = {credential:'인증 정보',financial:'금융 정보',personal:'개인 정보',
    wallet_address:'지갑 주소',rpc_endpoint:'RPC 주소',
    contact:'연락처',internal:'내부 정보',identifier:'식별자',free_text:'자유 입력','':'미분류'};
  const states = {deny:'위반',review:'의심',unknown:'미확인',allow:'허용',lookup:'조회 조건',
    trigger:'시작',if:'조건',skip:'건너뜀'};
  const ports = {ah_subject:'메일 제목',ah_body:'메일 본문',body:'HTTP 본문',values:'레코드',log_message:'로그'};
  const destinations = {external:'외부',partner:'협력사',internal:'내부',unknown:'미확인'};
  const channels = {http:'HTTP 요청',email:'메일',log:'로그',write:'레코드 쓰기'};
  function showRules({rules,findings}) {
    $('rules').replaceChildren();
    for (const rule of rules) {
      const steps = new Set(findings.filter(f=>f.reason==='policy' && f.status===rule.decision &&
        ['category','channel','destination','masked'].every(k=>f[k]===rule[k])).map(f=>'#'+f.sink));
      const row = node('div'), text = node('div',categories[rule.category]);
      const path = [destinations[rule.destination],channels[rule.channel],rule.masked?'마스킹':'원문',...steps];
      text.append(node('small',path.join(' · ')));
      row.append(text,node('span',rule.decision==='deny'?'금지':'허용','badge '+rule.decision));
      $('rules').append(row);
    }
  }
  function analyze(d,labels) {
    return analyzeFlokySecurity(d.saved,policyFor(designs,basePolicy,labels,revision),'reviewer',true);
  }
  function status(rows,kind) {
    if (rows.some(f=>f.status==='deny')) return 'deny';
    if (rows.some(f=>f.status==='unknown')) return 'unknown';
    if (kind==='lookup') return 'lookup';
    if (rows.some(f=>f.status==='review')) return 'review';
    return rows.length ? 'allow' : kind;
  }
  function refresh() {
    const {flow,cases,fields} = active, labels = settings[flow.key];
    const selected = cases[Number($('case').value)];
    const result = analyze(active,settings);
    showRules(result);
    const stats = counts(result);
    $('percent').textContent = stats.percent+'%';
    $('ratio').textContent = '위반 '+stats.deny+' / '+stats.total+'단계';
    $('suspicious').textContent = '의심 '+stats.suspicious;
    $('unknown').textContent = '미확인 '+stats.unknown;
    const changed = fields.filter(path=>labels[path]!==defaults[flow.key][path]).length;
    const lowered = fields.some(path=>defaults[flow.key][path]==='credential' && labels[path]!=='credential');
    $('warning').hidden = !changed;
    $('warning').textContent = (lowered ? '인증 정보의 분류가 낮아졌습니다. ' : '')+
      '분류를 바꿔도 전달 경로는 그대로입니다. 노출을 막으려면 단계 입력을 수정하세요.';
    $('edits').textContent = '참조 필드 '+fields.length+'개 · 기본값에서 '+changed+'개 변경';
    $('bar').replaceChildren();
    $('rows').replaceChildren();
    let reached = 0;
    for (const {id,kind,parent} of result.steps) {
      const rows = result.findings.filter(row=>row.sink===id);
      const state = status(rows,kind);
      $('bar').append(node('i',undefined,state));
      const present = !id || selected.steps.includes(id);
      if (state==='deny' && selected.receipts.some(r=>r.sink===id)) reached++;
      const badge = present ? state : 'skip';
      const li = node('li',undefined,parent===null?'':'nested');
      const line = node('div',undefined,'step'+(present?'':' skip'));
      const detail = node('div');
      detail.append(node('strong',id ? flow.steps[id-1].label : '블록체인 업무 요청 등록'));
      if (id===0) detail.append(node('small',flow.table));
      if (kind==='lookup') detail.append(node('small','u_case_id → '+flow.steps[0].inputs.table+' · 내부 조회'));
      if (kind==='if') detail.append(node('small',selected.guard?'조건 충족 · 하위 단계 실행':'조건 미충족 · 하위 단계 생략'));
      for (const receipt of selected.receipts.filter(r=>r.sink===id)) {
        const category = labels[receipt.path] || 'unknown';
        const source = receipt.path.startsWith(flow.table+'.') ? 0 : 1;
        const f = rows.find(row=>row.category===category && row.source===source);
        const note = node('small');
        note.append(node('span',receipt.path.split('.')[1]+' · '+categories[labels[receipt.path] || '']),
          ' → '+destinations[f.destination]+' '+ports[receipt.port]+' · '+states[f.status]);
        detail.append(note);
      }
      const badges = node('div',undefined,'badges');
      badges.append(node('span',states[badge],'badge '+badge));
      if (present && kind!=='lookup') {
        for (const extra of ['unknown','review']) {
          if (extra!==state && rows.some(r=>r.status===extra))
            badges.append(node('span',states[extra],'badge '+extra));
        }
      }
      line.append(node('span',String(id).padStart(2,'0'),'num'),detail,badges);
      li.append(line);
      $('rows').append(li);
    }
    $('run').textContent = (selected.guard?'조건 충족':'조건 미충족')+' · Verify 예상 경로와 일치 · 위반 '+
      reached+'단계에서 합성 표식 확인';
  }
  function editFields() {
    const {flow,fields,cases} = active;
    $('fields').replaceChildren();
    const samples = cases.find(c=>c.guard).receipts;
    for (const table of new Set(fields.map(path=>path.split('.')[0]))) {
      const header = node('div',undefined,'group');
      header.append(node('code',table),node('small',flow.table===table?'트리거':'조회 결과'));
      $('fields').append(header);
      for (const path of fields.filter(name=>name.startsWith(table+'.'))) {
        const field = node('label',undefined,'field'), name = path.slice(table.length+1);
        const info = node('div'), select = node('select');
        const uses = [...new Set(samples.filter(r=>r.path===path).map(r=>'#'+r.sink))];
        if (name==='u_case_id') uses.unshift('#1');
        info.append(node('code',name),node('small',uses.join(' · ') || '#3 조건 전용'));
        for (const [key,caption] of Object.entries(categories)) select.add(new Option(caption,key));
        select.setAttribute('aria-label',path);
        select.value = settings[flow.key][path] || '';
        field.classList.toggle('changed',select.value!==defaults[flow.key][path]);
        select.onchange = () => {
          if (select.value) settings[flow.key][path] = select.value;
          else delete settings[flow.key][path];
          field.classList.toggle('changed',select.value!==defaults[flow.key][path]);
          ++revision;
          refresh();
        };
        field.append(info,select);
        $('fields').append(field);
      }
    }
  }
  function open(d) {
    active = d;
    const {flow,verification,cases} = d;
    document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(b.id===flow.key)));
    document.querySelector('h1').textContent = flow.name;
    $('summary').textContent = flow.summary;
    $('verification').textContent = 'Verify '+verification.verdict+' · '+cases.length+'개 사례 일치';
    $('remediation').textContent = flow.remediation;
    $('case').replaceChildren(...cases.map((c,i)=>new Option(c.label,String(i))));
    editFields();
    refresh();
  }
  for (const [i,d] of designs.entries()) {
    const button = node('button');
    button.id = d.flow.key;
    button.append(node('small','0'+(i+1)),['자금 승인','노드 운영','SDK 배포'][i]);
    button.onclick = () => open(d);
    document.querySelector('nav').append(button);
  }
  $('case').onchange = refresh;
  $('reset').onclick = () => {
    const key = active.flow.key;
    settings[key] = {...defaults[key]};
    ++revision;
    editFields();
    refresh();
  };
  $('save').onclick = () => {
    const a = node('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(settings,null,2)],{type:'application/json'}));
    a.download = 'floky-blockchain-settings.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('load').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (!file) return;
    $('file').value = '';
    try {
      if (file.size>64000) throw Error();
      const next = JSON.parse(await file.text());
      for (const d of designs) analyze(d,next);
      settings = next;
      ++revision;
      $('notice').hidden = true;
      editFields();
      refresh();
    } catch {
      $('notice').textContent = '설정을 불러오지 못했습니다. 세 Flow의 필드 경로와 분류를 확인하세요. 기존 설정을 유지합니다.';
      $('notice').hidden = false;
    }
  };
  open(active);
})();
