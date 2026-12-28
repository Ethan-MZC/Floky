// The period view uses Aggregate API counts. Evidence from a detail page
// never replaces the period denominator.
globalThis.flokyPatterns=({t,el,button,openLink,since,elapsed,targetFor,groupLabel})=>{
  const model=globalThis.flokyRecurrence;
  const note=text=>el('small','bn-caption',text);
  const titles={team:t('그룹 체류','Group time'),vacant:t('개인 미배정','Unassigned'),
    approval:t('승인 대기','Approval wait'),hold:t('보류','On hold'),
    step:t('실행 시간','Step duration'),hint:t('Task 추정','Task hint'),
    task:t('연결 Task','Linked task'),approvalHint:t('승인 추정','Approval hint')};
  const showTime=ms=>{
    if(ms==null)return '—';
    const secs=Math.floor(Math.abs(ms)/1000);
    return (ms<0?'−':'')+[Math.floor(secs/3600),Math.floor(secs/60)%60,secs%60].map(x=>String(x).padStart(2,'0')).join(':');
  };
  const titleOf=r=>{
    if(r.kind==='sla')return t('SLA 위반 · ','SLA breach · ')+r.label;
    if(['team','vacant'].includes(r.kind))
      return (r.label||t('그룹 미지정·미확인','No known group'))+' · '+titles[r.kind];
    return (r.label!=null?'Step '+r.label+' · ':'')+titles[r.kind];
  };
  function panel(title,caption,rows,render){
    const box=el('section','bn-repeat');
    box.append(el('b','bn-repeat-title',title),note(caption));
    const rest=el('details','bn-repeat-rest');
    rows.forEach((r,i)=>(i<3?box:rest).append(render(r)));
    if(rows.length>3){
      rest.prepend(el('summary','',t('다른 지점 ','More locations ')+(rows.length-3)));
      box.append(rest);
    }
    return box;
  }
  function overview(summary){
    const rows=model.overview(summary);
    if(!rows.length)return document.createDocumentFragment();
    const verified=rows.some(r=>r.items!=null);
    const text=t('기간 전체 · ','Period · ')+elapsed(since())+
      t(' 기준. 그룹은 Task의 현재·최종 값, Step은 고정 설명으로 추정해요.',
        ' threshold. Current or last group. Steps estimated from fixed titles.');
    const box=panel(verified?t('반복 지연','Recurring delays'):t('반복 지연 후보','Possible recurring delays'),text,rows,
      ({kind,row,count,items})=>{
        const byStep=kind==='hint',name=byStep?'Step '+row.order+' · '+titles.hint:groupLabel(row.name);
        const dim=byStep?{step:row.key}:{group:row.group},entry=el('div','bn-repeat-row');
        const line=el('div','bn-repeat-head');
        line.append(el('strong','',name),el('b','',items==null?t('후보','Candidate'):items+' RITM'));
        entry.append(line,note(t('지연 Task ','Delayed tasks ')+count+' / '+row.tasks+' · '+Math.round(100*count/row.tasks)+'%'));
        const actions=el('div','bn-actions');
        for(const [key,label] of [['agedTasks',t('장기 미종료','Aged open')],['slowTasks',t('장기 완료','Long closed')]])
          if(row[key])actions.append(button('bn-repeat-open',label+' '+row[key]+' ›',()=>targetFor(key,dim,name)));
        entry.append(actions);return entry;
      });
    if(rows.some(r=>r.items==null))box.append(note(t('후보는 RITM 중복을 확인하지 못했어요. 상세에서 확인하세요.',
      'Candidate counts may include several tasks for one item. Inspect matching records.')));
    return box;
  }
  function details(cases,steps,table,scope,filter){
    if(cases.length<2)return document.createDocumentFragment();
    const rows=model.details(cases,steps,since());
    const criteria=rows.length&&rows.every(r=>r.kind==='sla')?t('ServiceNow 판정','ServiceNow outcomes'):elapsed(since());
    const box=panel(t('반복 지연','Recurring delays'),scope+' · '+cases.length+
      t('건 중 원본 2건 이상 · ',' loaded · 2+ distinct sources · ')+criteria,rows,r=>{
      const entry=el('div','bn-repeat-row'),head=el('div','bn-repeat-head');
      const title=titleOf(r);
      head.append(el('strong','',title),el('b','',r.hits.length+' / '+r.observed));
      const track=el('div','bn-track'),fill=el('i');
      fill.style.width=(100*r.hits.length/r.observed)+'%';track.append(fill);
      entry.append(head,track);
      if(r.kind==='sla')entry.append(note(t('동일 SLA의 위반 원본 / 판정 가능 원본 · ServiceNow 판정 기준',
        'Breached / assessed sources for this definition, as recorded by ServiceNow.')));
      else{
        if(r.unassigned)entry.append(note(t('지연된 원본 모두에서 그룹 체류와 개인 미배정 시간이 일치해요.',
          'All delayed sources show the same team and unassigned durations.')));
        entry.append(note(t('지연 중앙값 ','Median among delayed ')+elapsed(r.median)+
          t(' · 기준 초과 합계 ',' · excess ')+elapsed(r.excess)+
          (r.history?t(' · 이력 복원 포함 ',' · reconstructed in ')+r.history:'')));
      }
      const examples=el('div','bn-actions');
      for(const hit of r.hits.slice(0,2))examples.append(openLink(table,hit.id,hit.number||t('원본','Source')));
      if(filter)examples.append(button('bn-repeat-open',t('해당 요청 보기','Show affected items')+' ›',()=>filter(r.id,title)));
      else for(const hit of r.hits.slice(2))examples.append(openLink(table,hit.id,hit.number||t('원본','Source')));
      entry.append(examples);return entry;
    });
    if(!rows.length)box.append(note(t('현재 근거로는 반복 지연을 확인할 수 없어요.','No repeated delay established from these observations.')));
    else if(rows.some(r=>r.kind!=='sla'))box.append(note(t('지연 원본 / 시간 확인 원본. 같은 원본의 겹치는 구간은 한 번만 세요. 지점끼리는 시간이 겹칠 수 있어요.',
      'Delayed / timed sources. Overlaps within each location count once. Locations may overlap.')));
    return box;
  }
  function sla(box,row){
    if(!row?.clocks?.length)return;
    const block=el('details','bn-native-sla');
    block.append(el('summary','',t('ServiceNow SLA 시간','ServiceNow SLA clocks')+' · '+row.clocks.length),
      note(t('마지막 갱신 기준 · 시:분:초. 일시 정지는 다시 빼지 않아요.','Stored as of last update · h:mm:ss. Pauses are already accounted for.')));
    for(const c of row.clocks){
      block.append(el('b','',[(c.name||'SLA'),c.stage,c.breached?t('위반','Breached'):''].filter(Boolean).join(' · ')),
        note(t('업무 경과 ','Business elapsed ')+showTime(c.elapsed)+t(' · 정지 ',' · paused ')+showTime(c.pause)+
        t(' · 잔여 ',' · remaining ')+showTime(c.left)));
      if(c.updated!=null)block.append(note(new Date(c.updated).toISOString().slice(0,19).replace('T',' ')+' UTC'));
    }
    box.append(block);
  }
  return {overview,details,sla};
};
