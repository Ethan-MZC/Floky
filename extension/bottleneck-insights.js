// A scope is one result screen. No probes, instance flags or cross-tab cache.
globalThis.flokyBottleneckInsights=({t,el,button,elapsed,diagram})=>{
  const model=globalThis.flokyBottleneckEvidence;
  const names={
    completion:t('Task 완료 대기','Wait for task'),independent:t('완료 대기 안 함','No task wait'),
    unknown:t('Task 대기 설정 미확인','Task wait unknown'),approval:t('승인','Approval'),
    timer:t('시간 대기','Timer'),condition:t('조건 대기','Condition'),event:t('이벤트 대기','Event'),
    branch:t('조건 분기','Branch'),parallel:t('병렬 합류','Parallel join'),lane:t('병렬 경로','Parallel branch'),loop:t('반복','Loop'),
    subflow:'Subflow',integration:t('외부 연계','Integration'),other:t('기타','Other'),
    observed:t('실행 대기 관측','Waiting observed'),candidate:t('설계상 대기 가능','May wait'),
    conflict:t('설정과 실행 불일치','Conflicting evidence'),
    definition:t('대조된 설계','Matched design'),saved:t('저장본만 확인','Saved design only'),
    references:t('Flow 참조 RITM','Flow-linked items'),
    table:t('테이블 전체','Table total'),catalog:t('현재 품목 RITM','Current catalog items'),
    runs:t('일반 실행','Runs'),tasks:'Task',current:t('현재 버전 일치','Current version'),
    linkedRecords:t('실행 연결 원본','Linked records'),readable:t('원본 확인 실행','Runs with source'),
    reports:t('확인한 상세 중 Step 근거','Checked runs with steps'),
    timed:t('완료 Step 시각 확인','Completed steps timed'),wait:t('Task 생성 시 Wait 판독','Task wait flag read'),
    direct:t('출력 ID 직접 연결','Task output links'),audit:t('변경 이력 있는 원본','With audit rows'),
    assignment_group:t('그룹 필드 읽음','Group field read'),assigned_to:t('개인 필드 읽음','Assignee field read'),
    ownership:t('그룹 이력 일부 이상 확인','Group history observed'),
    staffing:t('개인 이력 일부 이상 확인','Assignee history observed'),
    approvals:t('조회 대상 중 승인 연결','Approval records linked'),sla:t('SLA 행 연결','With SLA rows'),
    context:t('실행 연결','Context'),report:t('실행 상세','Run details'),metrics:t('그룹 측정','Group metrics'),
    vacancy:t('개인 미배정 측정','Vacancy metrics'),policy:t('감사 설정','Audit policy'),
    sequence:t('변경 순번','Checkpoints'),groups:t('그룹명','Group names'),source:t('원본','Source'),
    steps:'Step',partial:t('일부 조회','Partial'),minutes:t('5분 집계','5-minute count')
  };
  const why={denied:t('접근 거부','Access denied'),missing:t('경로 응답 없음 (404)','Endpoint unavailable (404)'),
    unsupported:t('요청 미지원','Unsupported request'),invalid:t('검증 실패','Validation failed'),
    partial:t('일부 누락 또는 한도 도달','Incomplete or capped'),
    iteration:t('반복 실행 상세 제외','Iteration report excluded')};
  const status=d=>d.status==='unknown'?t('대기 미확인','Unverified'):names[d.status];
  const label=d=>d.status==='observed'?t('대기 관측 ','Waiting ')+d.waiting:
    d.status==='conflict'?names.conflict:d.type==='independent'?t('완료 미대기','No wait'):names[d.type];
  const note=text=>el('small','bn-caption',text);
  function view(data){
    const {design,history,sample,report}=data;
    const diag=model.diagnose(data);
    const group=el('div','bn-insights'),coverage=el('details','bn-coverage');
    const heading=el('summary');
    const warnings=diag.notices.length+diag.rows.filter(r=>['unavailable','partial','unlinked','off'].includes(r.state)).length;
    heading.append(el('b','',t('분석 가능 범위','Data coverage')),el('span','',
      diag.limited?t('표본 조회','Sample'):warnings?t('일부 미확인','Some unavailable'):
      data.summary?t('집계 기준','Aggregates'):t('조회분 기준','Loaded only')));
    coverage.append(heading,note(data.summary?t('이력과 실행 상세는 해당 목록을 연 뒤 진단해요.','History and run details are checked on drill-down.'):
      t('각 행은 조회한 대상만 세요. 이력 확인에는 직접 기록과 복원 구간을 포함해요.',
        'Only loaded rows count. History includes direct and reconstructed intervals.')));
    const units={records:t('원본','records'),tasks:'Task',runs:t('실행','runs'),steps:'Step'};
    for(const r of diag.rows){
      const line=el('div','bn-proof-line');
      const value=r.state==='unread'?t('상세 조회 전','Not checked'):r.state==='off'?t('실행 보고 꺼짐','Reporting off'):
        r.state==='notApplicable'?t('대상 요청 없음','No parent items'):r.state==='unlinked'?t('실행 연결 없음','No linked run'):
        r.n==null?t('미확인','Unavailable'):r.total===0?t('대상 없음','No sample'):
        r.n+(r.total==null?'':' / '+r.total)+' '+units[r.unit];
      line.dataset.state=r.state;
      line.append(el('span','',names[r.key]||r.key),el('b','',value));coverage.append(line);
    }
    for(const notice of diag.notices){
      const [area,reason]=notice.split('-');
      coverage.append(el('small','bn-warn',[names[area]||area,why[reason]].filter(Boolean).join(' · ')));
    }
    coverage.append(note(t('0건은 보이는 기록이 없다는 뜻이에요. 권한에 가려진 행과 보존 만료는 구분할 수 없어요.',
      'Zero means no visible rows. Hidden and expired rows cannot be distinguished.')));
    group.append(coverage);
    const facts=history?.facts||sample?.links?.facts;
    const all=model.dependencies(design?.steps,facts,report?.cases);
    const rows=all.filter(d=>d.type!=='other'||d.waiting);
    if(!rows.length){
      if(design||data.summary)group.append(note(!design||!all.length?
        t('현재 버전의 Step 정의를 확인하지 못했어요.','No verified step definitions.'):
        t('판독한 설계에서 지원되는 대기 조건을 찾지 못했어요.','No supported waits in the matched design.')));
      return {group,rows};
    }
    const box=el('details','bn-waits'),title=el('summary'),live=rows.filter(d=>d.waiting).length;
    const candidates=rows.filter(d=>d.status==='candidate').length;
    title.append(el('b','',t('Flow 대기 조건','Flow waits')),el('span','',live?t('관측 ','Observed ')+live+' Step':
      t('설계 후보 ','Candidates ')+candidates+' · '+rows.length+' Step'));
    box.append(title);
    const top=el('div','bn-proof-line');
    top.append(note(design?.savedOnly?t('저장본만 확인 · 실행 연결 제외','Saved only · no execution mapping'):
      t('현재 설계 기준 · 실행 경로는 별도 확인','Current design · verify the executed path')),
      button('bn-wait-map',t('Diagram 보기','Diagram'),diagram));
    box.append(top);
    for(const d of rows){
      const row=el('div','bn-wait-row'),line=el('div','bn-proof-line');
      row.tabIndex=-1;row.dataset.step=d.key;row.dataset.status=d.status;
      const route=d.ancestors.map(a=>'#'+a.order+' '+names[a.type]).join(' › ');
      if(route)row.append(note(route+' ›'));
      line.append(el('b','','#'+d.order+' '+names[d.type]),el('span','',d.status==='independent'?'Wait = false':status(d)));
      row.append(line);
      if(d.broken)row.append(note(t('상위 경로 미확인','Unverified parent path')));
      if(d.successor)row.append(note(t('설계상 대기 해제 후 → #','After release → #')+d.successor+
        (d.parallel?t(' · 이 병렬 경로만',' · this parallel path only'):'')));
      if(d.observed)row.append(note(t('대기 관측 / 확인한 실행 ','Waiting / seen runs ')+d.waiting+' / '+d.observed));
      if(d.startedWait)row.append(note(t('시작 후 완료 대기 중인 카드 (NOT_READY) · ','Started, awaiting completion (NOT_READY) · ')+d.startedWait));
      if(d.linkedOpen||d.hintOpen)row.append(note(t('열린 Task · 직접 ','Open tasks · linked ')+d.linkedOpen+
        t(' · 추정 ',' · hints ')+d.hintOpen+t(' · 대기 여부 별도 확인',' · verify waiting separately')));
      if(d.runtimeWait+d.runtimeSkip)row.append(note('Wait = true × '+d.runtimeWait+' · false × '+d.runtimeSkip));
      for(const pair of d.overlaps)row.append(note(pair.task+' · '+t('완료 대기와 겹친 시간 ','Overlap with task wait ')+elapsed(pair.ms)));
      if(d.type==='parallel')row.append(note(t('각 경로의 완료 조건을 확인하세요. 병렬 시간은 더하지 않아요.',
        'Check each branch before the join. Parallel times are not added.')));
      if(d.type==='subflow'||d.type==='integration')row.append(note(t('호출 내부의 대기와 응답 방식은 별도 확인해요.',
        'Internal waits and response mode require separate evidence.')));
      box.append(row);
    }
    box.append(note(t('완료 미대기는 이 카드에만 적용돼요. 다른 단계에서 같은 Task를 기다릴 수 있어요. 대기 관측은 현재 버전의 실행 상세에서만 확인해요.',
      'No wait applies to this action only. A later step can still wait for the task. Observations require current-version run details.')));
    group.append(box);
    return {group,rows};
  }
  return {view,label};
};
