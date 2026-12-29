// Read-only, local view. All joins and calculations use validated collector output.
globalThis.flokyBottleneckExplorer=({t,el,button,metric,clock,elapsed,labels,stats,openLink,verify,load,diagram,back})=>{
  const pct=x=>x==null?'—':Math.round(x*1000)/10+'%';
  const note=text=>el('small','bn-caption',text);
  const title=text=>el('h3','',text);
  const versionName=(v,latest)=>!v?t('버전 미상','Unknown version'):
    (latest===v?t('현재 · ','Current · '):'')+v.slice(0,8);
  const advice={
    approval:t('승인 대상과 반려 후 경로, 만료 조건을 확인하세요.','Check approvers, rejection paths and timeouts.'),
    free:t('작업 생성 시 담당자와 기본 배정 그룹을 확인하세요.','Check assignee and fallback group when creating a task.'),
    ungrouped:t('그룹을 결정하는 분기와 기본 경로를 확인하세요.','Review routing conditions and the default group.'),
    history:t('그룹 변경 이력과 재배정 조건을 대조하세요.','Compare assignment changes with routing conditions.'),
    bounce:t('이전 그룹으로 돌아간 기록과 분기 조건을 확인하세요.','Inspect returns to a previous group and routing rules.'),
    hold:t('보류를 해제하는 조건과 대기 한도를 확인하세요.','Check the conditions and timeout for leaving a hold.'),
    residual:t('작업 종료 전에 요청을 닫을 수 있는 경로를 확인하세요.','Check whether the request can close before its tasks.'),
    breached:t('SLA의 일시 정지와 재개 시점을 확인하세요.','Check when the SLA paused and resumed.'),
    late:t('기한과 승인·배정 시각을 대조하세요.','Compare the due date with approval and assignment times.'),
    error:t('오류 처리 분기와 실패 후 재시도 조건을 확인하세요.','Review error handling and retry conditions.'),
    waiting:t('대기 해제 조건과 시간 초과 처리 경로를 확인하세요.','Review wait conditions and timeout handling.'),
    agedTask:t('작업 생성 후의 대기 조건과 종료 경로를 확인하세요.','Review waits and completion paths after task creation.')
  };
  function tip(key){return advice[key]||advice.agedTask;}
  function timing(m){
    if(!m?.n)return note(t('완료 시간 미확인','No completed timings'));
    const block=el('div','bn-time-note');
    block.append(el('span','',t('초과 ','Over ')+m.slow+'/'+m.n+' · '+pct(m.rate)),
      el('span','',t('중앙값 ','Median ')+elapsed(m.median)),el('span','','P90 '+elapsed(m.p90)),
      el('span','',t('누적 초과 ','Excess ')+elapsed(m.excess)));
    return block;
  }
  function worklist(cases,threshold,select){
    const queue=stats.worklist(cases,threshold);
    const box=el('details','bn-work');
    box.append(el('summary','',t('대기 업무 · 경과순 ','Open work by age · ')+queue.length));
    if(!queue.length){box.append(note(t('현재 목록에 대기 신호가 없어요.','No wait signals in this list.')));return box;}
    const options=el('select','bn-select'),list=el('div','bn-stack');
    options.setAttribute('aria-label',t('대기 원인','Wait reason'));
    options.add(new Option(labels.all,''));
    const kinds=[...new Set(queue.flatMap(x=>x.flags.map(f=>f.key)))];
    for(const key of kinds)options.add(new Option(labels[key]+' · '+queue.filter(x=>x.flags.some(f=>f.key===key)).length,key));
    box.append(options,note(t('업무 생성 후 경과순이에요. 사유별 시간은 변경 이력이 있을 때만 표시해요.',
      'Sorted by age. Wait durations require change history.')),list);
    function show(){
      const key=options.value;
      const rows=queue.filter(x=>!key||x.flags.some(f=>f.key===key));
      list.replaceChildren();
      for(const {rid,row,flags} of rows){
        const line=button('bn-work-row',null,()=>select(rid));
        line.append(metric(row.number,elapsed(row.age)),note([row.group,...flags.map(f=>labels[f.key]+
          (f.ms!=null&&!['late','agedTask'].includes(f.key)?' '+elapsed(f.ms):''))].filter(Boolean).join(' · ')));
        list.append(line);
      }
      const lead=key||kinds.slice().sort((a,b)=>queue.filter(x=>x.flags.some(f=>f.key===b)).length-
        queue.filter(x=>x.flags.some(f=>f.key===a)).length)[0];
      list.prepend(verify(labels[lead],tip(lead)));
    }
    options.onchange=show;show();
    return box;
  }
  function paint(root,h,threshold,tab,selectTab,stepKey){
    const s=stats.summarize(h,threshold),steps=stats.measuredSteps(h,threshold);
    const name=v=>versionName(v,h.latest);
    const nav=el('div','bn-switch');
    for(const [key,label] of [['links',t('연결','Links')],['active',t('대기','Queue')],['steps','Step'],['versions',t('버전 비교','Versions')]]){
      const b=button('bn-view',label,()=>selectTab(key));b.dataset.view=key;
      b.setAttribute('aria-pressed',String(tab===key));nav.append(b);
    }
    const area=el('div','bn-insights');
    root.replaceChildren(button('bn-return',t('← 전체 집계','← Totals'),back),nav,area);
    const scope=(h.version?name(h.version)+' · ':'')+(s.full?t('기간 내 실행 ','Period runs '):t('확인한 표본 ','Sample '))+
      h.runs.length+' / '+(h.size??'—');
    area.append(el('div','bn-inscope',scope));
    if(!s.full)area.append(note(t('고유 원본·재실행·시간 통계는 확인한 실행에 한정돼요.','Unique records, repeats and timings cover loaded runs only.')));
    if(h.cursor&&h.runs.length<100)area.append(button('bn-next-runs',t('다음 실행 25건 추가','Add next 25 runs'),()=>load('nextHistory')));
    if(h.cursor&&h.runs.length>=100)area.append(note(t('100건 한도 · 기간 또는 버전을 좁혀 주세요.','100-run limit. Narrow the dates or version.')));
    if(h.version)area.append(button('bn-all-runs',t('전체 버전 보기','All versions'),()=>load('history')));
    const link=r=>openLink(h.table,r.id,r.number||t('번호 없음 · 원본','Open source'));
    function sourceLine(x){
      const box=el('details','bn-origin'),summary=el('summary');
      summary.textContent=(x.source?.number||t('번호 미확인','No number'))+' · '+x.contexts.length+t('회',' runs')+
        (x.contexts.length>1?t(' · 반복',' · Repeated'):'');
      box.append(summary);
      if(x.source)box.append(link(x.source));
      else box.append(note(t('원본 레코드를 읽을 수 없어요.','Source record not visible.')));
      for(const c of x.contexts){
        const row=el('div','bn-run');
        row.append(openLink('sys_flow_context',c.context,clock(c.created)+' · '+(c.state||'—')),
          note([name(c.snapshot),c.reporting,elapsed(c.ms),c.reverse?t('RITM 역참조','RITM back-link'):''].filter(Boolean).join(' · ')));
        box.append(row);
      }
      return box;
    }
    const ratio=(n,d)=>n+'/'+d+' · '+pct(d?n/d:null);
    if(tab==='links'){
      const grid=el('div','bn-totals');
      for(const [k,n] of [[t('고유 원본 ID','Source IDs'),s.distinct],[t('반복 원본','Repeated'),s.repeated],[t('추가 실행','Extra runs'),s.repeats]]){
        const x=el('div');x.append(el('span','',k),el('strong','',String(n)));grid.append(x);
      }
      area.append(grid,metric(t('원본 확인 실행','Source verified'),ratio(s.linked,h.runs.length)),
        metric(t('현재 버전 / 다른 버전 / 미상','Current / other / unknown'),[s.current,s.other,s.unknown].join(' / ')),
        metric(t('Step 확인 / 현재 버전 실행','Step evidence / current runs'),h.checked?.length?
          ratio(s.observed,s.current):s.pending.length?t('상세 조회 전','Not inspected'):t('확인 불가','Unavailable')),
        note(t('실행 생성일 기준이에요. 같은 원본의 두 번째 실행부터 추가 실행으로 세요. Step 탭에서 실행 상세를 확인하세요.',
          'Uses run creation dates. Extra runs follow the first observed run per source. Inspect details under Step.')));
      if(s.missing)area.append(note(t('원본 ID 미상 · ','Missing source ID · ')+s.missing));
      for(const x of s.rows)area.append(sourceLine(x));
      if(!h.runs.length)area.append(note(t('기간 안에 확인된 실행이 없어요.','No runs found in this period.')));
    }else if(tab==='active'){
      area.append(title(t('실행에 연결된 열린 원본','Open linked records')+' · '+s.active.length),
        note(t('원본 생성 후 경과순이에요. 승인·미배정은 현재 상태이며 대기 시작 시각은 별도로 확인해야 해요.',
          'Sorted by record age. Approval and assignment are current status, not wait durations.')));
      const suggestions=new Set();
      for(const r of s.active){
        const row=el('div','bn-open-source');
        row.append(link(r),metric([r.team,r.state].filter(Boolean).join(' · ')||'—',elapsed(r.age)),
          note(r.flags.map(k=>labels[k]).join(' · ')));
        for(const key of r.flags)suggestions.add(key);
        area.append(row);
      }
      for(const key of suggestions)area.append(verify(labels[key],tip(key)));
      const waiting=h.runs.filter(c=>['WAITING','ERROR','FAILED'].includes(c.state));
      area.append(title(t('대기·오류 실행','Waiting / failed runs')+' · '+waiting.length));
      for(const c of waiting)area.append(openLink('sys_flow_context',c.context,clock(c.created)+' · '+c.state));
      if(waiting.length)area.append(verify(waiting[0].state,tip(waiting[0].state==='WAITING'?'waiting':'error')));
      if(h.records.some(r=>r.active==null))area.append(note(t('활성 필드 미확인 원본은 대기 집계에서 제외했어요.','Records without an active flag are excluded.')));
    }else if(tab==='steps'){
      const checked=h.checked?.length||0;
      const off=h.runs.filter(c=>c.reporting==='OFF').length;
      area.append(metric(t('Step 확인 / 현재 실행','Evidence / current'),checked?ratio(s.observed,s.current):
        s.pending.length?t('상세 조회 전','Not inspected'):t('확인 불가','Unavailable')),
        metric(t('Off 실행 / 다른 버전','Off runs / other versions'),off+' / '+s.other),
        metric(t('시각 확인 / 상세 조회','Timed / inspected'),s.timed+' / '+(h.checked?.length||0)),
        note(t('같은 원본이 반복되면 Step별 가장 긴 완료 시간 한 건만 사용해요. 대기와 오류는 주의 건수에 포함해요.',
          'Uses the longest completed Step per record. Waiting and failures are flagged separately.')));
      if(s.pending.length)area.append(button('bn-measure',t('실행 상세 확인 · ','Inspect runs · ')+Math.min(5,s.pending.length)+' / '+s.pending.length,()=>load('measure')));
      if(checked){
        const statusOnly=(h.steps||[]).map(step=>({step,count:new Set(h.facts.filter(f=>f.key===step.key&&f.ms==null&&
          !f.failed&&!f.waiting).map(f=>f.rid)).size})).filter(x=>x.count);
        if(statusOnly.length){
          area.append(note(t('완료 상태만 확인 · 아래 원본은 시간 통계에서 제외했어요.',
            'Completion only. These observations have no duration.')));
          for(const {step,count} of statusOnly)area.append(metric('Step '+step.order,t('시각 미확인 ','Untimed ')+count));
        }
      }
      if(!steps.some(x=>x.primary))area.append(note(t('실행 상세가 없으면 연결·대기·버전에서 업무 근거를 확인하세요. 카탈로그는 요청 표본의 Task 추정도 이용할 수 있어요.',
        'If reports are unavailable, use Links, Queue or Versions. Catalog samples also offer task estimates.')));
      else{
        area.append(diagram());
        for(const step of steps.filter(x=>x.primary&&(!stepKey||x.key===stepKey))){
          const b=step.primary,name='Step '+step.order;
          area.append(title(name+' · '+t('주의 ','Flagged ')+ratio(b.hits,b.n)),timing(b.timing));
          const first=b.examples.flatMap(e=>e.reasons)[0];
          if(first)area.append(verify(name,tip(first)));
          for(const ex of b.examples){
            const record=h.records.find(r=>r.id===ex.rid);
            if(!record)continue;
            const a=link(record);
            a.append(document.createTextNode(' · '+elapsed(ex.ms)+' '+ex.reasons.map(k=>labels[k]).join(' · ')));
            area.append(a);
          }
        }
        if(stepKey)area.append(button('bn-back',t('전체 Step','All Steps'),()=>selectTab('steps')));
      }
    }else{
      const body=el('div','bn-vers-body');
      if(s.full&&!h.version&&h.records.length){
        const filter=el('select','bn-select');
        filter.setAttribute('aria-label',t('동일 조건 비교','Compare within a cohort'));
        filter.add(new Option(t('전체 실행','All runs'),''));
        for(const k of ['item','priority']){
          const values=new Set(h.records.map(r=>r[k]).filter(Boolean));
          for(const value of values)filter.add(new Option(k==='item'?t('품목 ID · ','Item ID · ')+value.slice(0,8):
            t('현재 우선순위 · ','Current priority · ')+value,k+'|'+value));
        }
        filter.onchange=()=>{
          const [field,value]=filter.value.split('|');
          const scoped=field?stats.comparable(h,threshold,field,value):s;
          body.replaceChildren();
          if(field)body.append(note(t('현재 원본 값으로 한정 · 실행 ','Filtered by current source values · runs ')+scoped.byVersion.reduce((n,v)=>n+v.total,0)));
          versions(body,h,scoped,name);
        };
        if(filter.length>1)area.append(filter);
      }
      versions(body,h,s,name);area.append(body);
    }
    return steps;
  }
  function versions(area,h,s,name){
    const candidates=s.byVersion.filter(v=>v.snapshot);
    const pctDelta=x=>x==null?'—':(x>0?'+':'')+Math.round(x*1000)/10+' pp';
    const timeDelta=x=>x==null?'—':(x<0?'−':x>0?'+':'')+elapsed(Math.abs(x));
    area.append(title(t('스냅샷별 실행','Runs by snapshot')),
      note(s.completeCounts?t('건수는 버전별 기간 집계예요. 시간은 시작과 종료 시각이 확인된 완료 실행만 사용해요.',
        'Period counts by version. Timings use completed runs with verified timestamps.'):
        t('버전별 전체 집계를 읽지 못해 현재 표본만 표시해요.','Full version counts unavailable. Showing sample only.')));
    if(candidates.length>1){
      const box=el('div','bn-compare'),selects=[];
      for(const [idx,label] of [[1,t('기준 버전','Baseline')],[0,t('비교 버전','Compare')]]){
        const line=el('label','',label),field=el('select');
        for(const v of candidates)field.add(new Option(name(v.snapshot),v.snapshot));
        field.selectedIndex=idx;selects.push(field);line.append(field);box.append(line);
      }
      const diff=el('div','bn-delta');
      function update(){
        const [a,b]=selects.map(f=>candidates.find(c=>c.snapshot===f.value));
        const delta=stats.compare(a,b);diff.replaceChildren();
        if(!delta){diff.append(note(t('서로 다른 버전을 선택하세요.','Choose distinct versions.')));return;}
        diff.append(metric(t('오류율 변화','Failure rate change'),pctDelta(delta.failure)),
          metric(t('기준 초과율 변화','Delay rate change'),pctDelta(delta.delay)),
          metric(t('중앙값 변화','Median change'),timeDelta(delta.median)),
          metric('P90',timeDelta(delta.p90)));
        if(a.measuredFull&&b.measuredFull&&a.raw?.n&&b.raw?.n){
          const change=b.raw.median-a.raw.median;
          diff.append(metric(t('Context Runtime 원시값 중앙값 차이','Raw Context Runtime median difference'),
            (change>0?'+':'')+change));
        }
      }
      for(const field of selects)field.onchange=update;
      update();box.append(diff);area.append(box,note(t('비교 버전에서 기준 버전을 뺀 값이에요. 업무 구성과 표본 크기가 달라질 수 있어요.',
        'Comparison minus baseline. Work mix and sample sizes can differ.')));
    }else area.append(note(t('버전 두 개 이상이 확인되면 변화량을 계산해요.','Changes require two identified versions.')));
    if(s.byVersion.some(v=>v.raw.n))area.append(note(t('Context Runtime은 원시값이에요. Studio 경과 시간, Step 시간 및 지연율과 별도로 표시해요.',
      'Context Runtime is a raw value. It is excluded from Studio durations, Step timings and delay rates.')));
    for(const v of s.byVersion){
      const card=el('div','bn-version'),line=el('div','bn-title');
      const label=el('b','',name(v.snapshot)+' · '+v.total);
      label.title=v.snapshot||'';line.append(label);
      if(h.groups&&v.snapshot&&!s.full&&h.version!==v.snapshot)
        line.append(button('bn-filter-ver',t('이 버전만','Isolate'),()=>load('history',v.snapshot)));
      card.append(line,metric(t('오류 / 완료·오류','Failures / terminal'),v.failed+' / '+v.done+' · '+pct(v.failureRate)),
        metric(t('대기','Waiting'),v.waiting),timing(v.timing));
      if(v.raw.n)card.append(metric('Context Runtime · '+v.raw.n,t('중앙값 ','Median ')+v.raw.median+' · P90 '+v.raw.p90));
      if(!v.measuredFull)card.append(note(t('시간은 현재 표본 기준','Timings use the current sample')));
      area.append(card);
    }
  }
  function impact(cases,threshold,table,expanded,linked){
    const engine=globalThis.flokyBottleneckImpact,box=el('details','bn-impact');
    const summary=el('summary','',t('개선 우선순위','Improvement priorities'));
    const scope=el('select'),nav=el('div','bn-switch'),body=el('div','bn-iv-body');
    const count=el('small','bn-caption');
    for(const [value,name] of [['all',t('조회 전체','Loaded')],['open',t('진행 중','Open')],['closed',t('종료','Closed')]])
      scope.add(new Option(name,value));
    scope.setAttribute('aria-label',t('분석할 원본','Sources to analyze'));
    const top=el('div','bn-title');top.append(count,scope);
    let tab='priority',analysis,lateOnly=true,gapsOnly=true,rate=20;
    const buttons=new Map();
    for(const [key,label] of [['priority',t('순위','Priority')],['groups',t('그룹 체류','Groups')],
      ['approval',t('승인','Approvals')],['routes',t('재배정','Routes')],['gaps',t('미귀속','Gaps')],['assignments',t('배정 근거','Assignment')]]){
      const b=button('bn-view',label,()=>{tab=key;show();});
      b.dataset.impact=key;buttons.set(key,b);nav.append(b);
    }
    const raw=ms=>ms!=null&&ms>0&&ms%86400000===0?(ms/86400000)+t('일','d'):elapsed(ms);
    const share=(part,total)=>total<=0?'—':part>0&&part/total<0.0005?'<0.1%':
      part<total&&part/total>=0.9995?'>99.9%':pct(part/total);
    const team=k=>analysis.groupName(k,labels.unknown);
    const name=e=>e.key==='approval'?labels.approval:team(e.key);
    function record(row,item){
      return openLink(row===item?table:'sc_task',row.id,row.number||t('원본 열기','Open record'));
    }
    function examples(entry,late=null){
      const key=late===null?'total':late?'lateQualified':'qualified';
      const box=el('details','bn-iv-cases'),rows=entry.examples.filter(x=>x[key]>0).sort((a,b)=>b[key]-a[key]);
      box.append(el('summary','',t('근거 원본 ','Source records ')+rows.length));
      box.ontoggle=()=>{
        if(!box.open||box.childElementCount>1)return;
        for(const example of rows){
          const group=el('div','bn-iv-example'),{item,spans}=example;
          group.append(record(item,item),metric(t('관측 / 단독 / 초과 후 단독','Observed / solo / late solo'),
            [example.total,example.solo,example.lateSolo].map(raw).join(' · ')));
          if(entry.key==='approval')group.append(metric(t('승인 업무와 대조','Linked approval'),
            example.linked?raw(example.linked):t('미확인','Unverified')));
          for(const s of spans){
            const line=el('div','bn-path');
            if(s.row!==item)line.append(record(s.row,item));
            line.append(el('div','',clock(s.from)+' → '+clock(s.to)),el('b','',raw(s.to-s.from)+(s.back?' · '+labels.bounce:'')));
            group.append(line);
          }
          box.append(group);
        }
      };
      return box;
    }
    function basis(){
      const select=el('select','bn-iv-basis');
      select.setAttribute('aria-label',t('순위 기준','Rank by'));
      select.add(new Option(t('요청 지연 기준 이후','After threshold')+' · '+raw(threshold),'late'));
      select.add(new Option(t('요청 전체 경과','Whole lifetime'),'all'));
      select.value=lateOnly?'late':'all';
      select.onchange=()=>{lateOnly=select.value==='late';show();};
      return select;
    }
    const duration=ms=>{
      const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
      const d=Math.floor(h/24);
      return (d?d+t('일 ','d '):'')+(h?h%24+t('시간 ','h '):'')+(m||h?m+t('분 ','m '):'')+(s%60)+t('초','s');
    };
    function timeValue(ms){
      const seconds=Math.floor(ms/1000),days=Math.floor(seconds/86400);
      const unit=n=>String(Math.floor(n)%60).padStart(2,'0');
      const h=String(Math.floor(seconds/3600)%24).padStart(2,'0');
      const time=el('time','bn-value',(days?days+t('일 ','d '):'')+h+':'+unit(seconds/60)+':'+unit(seconds));
      time.title=duration(ms);time.setAttribute('aria-label',time.title);
      time.dateTime='PT'+seconds+'S';
      return time;
    }
    function totalLine(label,ms){
      const row=el('div','bn-kpi');
      row.append(el('span','',label),el('b','',duration(ms)));
      return row;
    }
    // Each part has a corresponding text row. Color is supplementary.
    function composition(parts,base){
      const bar=el('div','bn-iv-stack');bar.setAttribute('aria-hidden','true');
      for(const [key,ms] of parts){
        if(!ms||!base)continue;
        const part=el('i');part.dataset.tone=key;
        part.style.width=(100*ms/base)+'%';bar.append(part);
      }
      return bar;
    }
    function legend(label,key){
      const text=el('span','bn-key',label);
      text.dataset.tone=key;
      return text;
    }
    function evidenceRange(start,end){
      const span=el('div','bn-interval');
      const a=new Date(start),b=new Date(end);
      const fmt=d=>[d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
      const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('.');
      if(day(a)===day(b)&&a.getTimezoneOffset()===b.getTimezoneOffset()){
        span.append(el('span','',day(a)),el('span','',fmt(a)+' → '+fmt(b)));
      }else span.append(el('span','',clock(start)+' → '+clock(end)));
      span.title=clock(start)+' → '+clock(end);
      return span;
    }
    function assignments(a){
      const s=globalThis.flokyBottleneckAssignment.summarize(a,lateOnly,gapsOnly);
      const mode=el('select','bn-assign-mode');
      mode.setAttribute('aria-label',t('배정 분석 범위','Assignment scope'));
      mode.add(new Option(t('미귀속 구간의 작업','Work in gaps'),'gaps'));
      mode.add(new Option(t('전체 작업','All work'),'all'));
      mode.value=gapsOnly?'gaps':'all';
      mode.onchange=()=>{gapsOnly=mode.value==='gaps';show();};
      body.append(basis(),mode);
      if(s.skipped)body.append(note(t('작업 시간 경계 미확인 · ','Missing task boundaries · ')+s.skipped));
      if(!s.residence.total){
        body.append(note(t('선택한 구간에 계산 가능한 작업이 없어요.','No timed tasks in this selection.')));
        return;
      }
      const levels={direct:t('직접 기록','Direct'),history:t('이력 복원','Reconstructed'),
        estimate:t('현재 값 추정','Estimated'),unknown:labels.unknown,event:t('변경 이력','Change event'),metric:t('측정 기록','Metric')};
      const why={conflict:t('기록 불일치','Conflicting evidence'),hidden:t('필드 미확인','Field unavailable'),
        policy:t('필드 감사 설정 미확인','Audit settings unverified'),incomplete:t('갱신 순번·시각 미확인','Incomplete update sequence')};
      const total=el('div','bn-evidence');
      total.append(totalLine(t('작업 시간 합계','Task time'),s.residence.total));
      if(s.parallel)total.append(metric(t('병렬 작업 중복분','Overlapping work'),duration(s.parallel)));
      const table=el('table','bn-proof');
      table.setAttribute('aria-label',t('배정 근거별 시간','Assignment time by evidence'));
      const keys=['direct','history','estimate','unknown'];
      const headingRow=table.createTHead().insertRow();
      for(const label of [t('근거','Evidence'),t('그룹 체류','Group'),t('개인 미배정','Unassigned')]){
        const th=el('th','',label);th.scope='col';headingRow.append(th);
      }
      const data=table.createTBody();
      for(const k of keys){
        if(k!=='direct'&&!s.residence[k]&&!s.vacancy[k])continue;
        const row=data.insertRow(),label=el('th');
        label.scope='row';label.append(legend(levels[k],k));row.append(label);
        for(const axis of [s.residence,s.vacancy]){
          const cell=row.insertCell();
          cell.append(timeValue(axis[k]),composition([[k,axis[k]]],axis.total));
        }
      }
      total.append(table);
      if(s.residence.ungrouped)total.append(metric(t('그룹 미지정 · 복원·추정 포함','No group incl. estimates'),duration(s.residence.ungrouped)));
      if(s.vacancy.assigned)total.append(metric(t('개인 배정 · 추정 포함','Assigned incl. estimates'),duration(s.vacancy.assigned)));
      const help=el('details','bn-explain');
      help.append(el('summary','',t('시간 계산과 근거 구분','How time and evidence are counted')),
        note(t('같은 작업의 두 구간이 겹친 시간만 그룹별 미배정으로 세고, 더 약한 근거를 표시해요. 병렬 작업은 각각 세며 닫혀 있던 시간은 뺍니다.',
          'Group vacancy takes the weaker evidence across overlapping intervals on the same task. Parallel tasks count separately. Closed periods are excluded.')),
        note(t('직접 기록은 배정 변경이나 기존 측정 기록이에요. 이력 복원은 감사 설정, 수정 순번과 시각을 대조해요. 현재 값 추정은 마지막 갱신 이후에만 적용해요.',
          'Direct time uses assignment events or metrics. Reconstruction checks audit settings, update numbers and times. Estimates start at the last update.')));
      body.append(total,note(t('두 열은 같은 작업 시간을 기준으로 해요. 합산하지 마세요.',
        'Both columns describe the same task time. Do not add them.')));
      if(s.residence.history||s.vacancy.history)body.append(note(t('복원 구간에는 감사가 생략되거나 권한으로 숨겨진 변경이 있을 수 있어요.',
        'Reconstructed intervals can include hidden or unaudited changes.')));
      body.append(help,title(t('그룹별 작업 시간','Task time by group')));
      const heading=g=>g.key===undefined?labels.unknown:g.key===''?labels.ungrouped:
        (g.name||labels.unknown)+(g.name&&!s.groups.some(x=>x.name===g.name&&x.key!==g.key)?'':' · '+g.key.slice(-6));
      for(const g of s.groups){
        const card=el('div','bn-iv-row bn-assignment'),box=el('details','bn-iv-cases');
        card.append(metric(heading(g),duration(g.residence.total)));
        const breakdown=keys.filter(k=>g.residence[k]>0);
        card.append(composition(breakdown.map(k=>[k,g.residence[k]]),s.residence.total));
        const tags=el('div','bn-evidence-tags');
        for(const k of breakdown)tags.append(legend(levels[k]+(breakdown.length>1?' '+duration(g.residence[k]):''),k));
        card.append(tags);
        if(g.key){
          for(const k of ['direct','history','estimate','unknown']){
            if(g.joint[k])card.append(metric((k==='unknown'?t('개인 배정 상태','Assignee'):t('미배정','Vacant'))+' · '+levels[k],duration(g.joint[k])));
          }
        }
        box.append(el('summary','',t('원본 근거 · 작업 ','Evidence · tasks ')+g.records.size));
        box.ontoggle=()=>{
          if(!box.open||box.childElementCount>1)return;
          for(const p of g.parts){
            const line=el('div','bn-iv-example'),m=p.meta;
            line.append(record(p.item,p.item));
            if(p.row!==p.item)line.append(record(p.row,p.item));
            line.append(evidenceRange(p.start,p.end),el('b','',duration(p.end-p.start)),
              metric(t('그룹','Group'),levels[p.ownership]),
              metric(p.vacant==null?t('개인 배정 상태','Assignee'):p.vacant?labels.free:t('개인 배정','Assigned'),levels[p.staffing]));
            if(m.complete)line.append(note(m.count==='0'?t('생성 후 갱신 0회','No updates after creation'):
              t('갱신 순번 대조 ','Updates checked ')+m.count+' / '+m.count));
            const reasons=new Set();
            for(const [kind,reason] of [[p.ownership,m.group],[p.staffing,m.person]])
              if((kind==='unknown'||kind==='estimate')&&reason)reasons.add(why[reason]);
            if(reasons.size)line.append(note([...reasons].join(' · ')));
            box.append(line);
          }
        };
        card.append(box);body.append(card);
      }
    }
    function gaps(a){
      const g=engine.explain(a,lateOnly);
      const base=lateOnly?a.late:a.elapsed;
      body.append(basis());
      if(!g.total){
        body.append(totalLine(t('미귀속 합계','Unattributed'),0),
          note(t('선택한 범위에 미귀속 구간이 없어요.','No gaps in this selection.')));
        return;
      }
      const lead=el('div','bn-evidence');
      lead.append(totalLine(t('미귀속 합계','Unattributed'),g.total),el('small','',t('해당 원본 ','Sources ')+g.affected+' · '+t('선택 시간의 ','Share ')+share(g.total,base)),
        composition([['direct',g.total-g.unknown],['unknown',g.unknown]],g.total),
        metric(t('구간 단서 있음','With context'),duration(g.total-g.unknown)),
        metric(t('단서 부족','Unexplained'),duration(g.unknown)));
      if(g.measured)lead.append(metric(t('그중 그룹 측정','Group measured'),duration(g.measured)));
      if(g.reconstructed)lead.append(metric(t('그중 그룹 이력 복원','Group reconstructed'),duration(g.reconstructed)));
      if(g.estimated)lead.append(metric(t('그중 그룹 추정','Group estimated'),duration(g.estimated)));
      if(g.ungrouped)lead.append(metric(t('그중 그룹 미지정 추정','No group · estimated'),duration(g.ungrouped)));
      body.append(lead,note(t('그룹 변경이나 승인 요청 이력으로 귀속하지 못한 시간이에요. 아래 구간은 한 번씩만 세며 순위에 더하지 않아요.',
        'These intervals lack dated assignments or approval requests. Each counts once, outside the ranking.')));
      body.append(button('bn-gap-jump bn-assignment-jump',t('그룹 체류와 개인 미배정 대조','Compare group and unassigned time'),()=>{
        tab='assignments';gapsOnly=true;show();
      }));
      if(g.conflicts)body.append(note(t('시각 또는 그룹이 맞지 않아 제외한 측정 원본 · ','Sources with inconsistent metrics · ')+g.conflicts));
      const groupLabel=team=>team.key===''?labels.ungrouped:
        (team.group||labels.unknown)+(team.group&&!g.groups.some(x=>x.name===team.group&&x.key!==team.key)?'':' · '+team.key.slice(-6));
      if(g.groups.length){
        const list=el('details','bn-iv-cases bn-gap-groups');
        list.append(el('summary','',t('그룹별 시간과 근거','Time and evidence by group')));
        for(const entry of g.groups){
          const line=el('div','bn-iv-example');
          line.append(metric(groupLabel({key:entry.key,group:entry.name}),duration(entry.ms)),
            note((entry.measured?t('측정','Measured'):entry.history?t('이력 복원','Reconstructed'):t('추정','Estimate'))+' · '+t('원본 ','Sources ')+entry.items.size+
              (entry.vacant.size?' · '+t('현재 개인 미배정 작업 ','Currently unassigned tasks ')+entry.vacant.size:'')));
          list.append(line);
        }
        list.append(note(t('현재 미배정은 조회 시점의 상태예요. 미배정 지속 시간은 변경 이력이 있어야 알 수 있어요.',
          'Unassigned counts reflect the current snapshot. Duration needs change history.')));
        body.append(list);
      }
      const guide={
        history:[t('그룹 이력 복원','Reconstructed group'),t('배정 근거에서 갱신 순번과 개인 배정 상태를 확인하세요.','Check the update sequence and assignee under Assignment.')],
        beforeApproval:[t('첫 승인 요청 상태 전','Before first approval request'),t('첫 승인 요청 상태까지의 접수와 분기 조건을 확인하세요.','Check intake and routing before the first requested status.')],
        closedCycle:[t('종료 후 재오픈 전','Closed before reopening'),t('작업이 닫혀 있던 구간이에요. 재오픈 사유를 확인하세요.','The task was closed during this interval. Check why it was reopened.')],
        ungrouped:[t('그룹 미지정 추정','No group · estimated'),t('현재 그룹 값이 비어 있어요. 기본 배정 규칙과 필드 조회 권한을 확인하세요.','The group field is blank. Check default routing and field permissions.')],
        task:[t('작업 열림','Open task'),t('작업이 열린 동안의 배정 이력과 완료 조건을 확인하세요.','Review assignment history and task completion conditions.')],
        reopened:[t('재오픈 이후','After reopening'),t('다시 열린 작업의 재처리와 종료 조건을 확인하세요.','Check rework and closure rules after reopening.')],
        afterCancel:[t('미완료·건너뜀 후 요청 유지','Open after skipped / incomplete task'),t('마지막 작업이 정상 완료되지 않을 때 요청도 종료할지 확인하세요.','Review how a skipped or incomplete final task affects request closure.')],
        afterTasks:[t('작업 종료 후 요청 유지','Open after tasks closed'),t('마지막 작업 뒤의 승인, 대기 조건과 요청 종료 처리를 확인하세요.','Check approvals, waits and request closure after the last visible task.')],
        before:[t('첫 작업 생성 전','Before first task'),t('접수부터 첫 작업 생성까지의 분기와 대기를 확인하세요.','Check routing and waits before task creation.')],
        between:[t('작업 사이','Between tasks'),t('앞 작업 종료와 다음 작업 생성 사이의 조건을 확인하세요.','Check the transition between tasks.')],
        parallel:[t('여러 작업·그룹 동시 관측','Parallel work or groups'),t('어떤 작업이 끝나야 다음 단계로 가는지 확인하세요.','Check which tasks must finish for the next step to start.')],
        hold:[t('보류 이력','Recorded hold'),tip('hold')],
        free:[t('담당자 배정 해제','Unassigned'),tip('free')],
        metric:[t('그룹 체류 측정 기록','Measured group residence'),t('기존 그룹 측정 기록이 이 구간을 덮어요. 처리와 대기는 구분되지 않아요.','An existing metric covers this period. It includes both work and waiting.')],
        snapshot:[t('현재 배정으로 추정','Current assignment hint'),t('현재 값과 마지막 갱신 시각으로 가능한 구간만 표시해요.','Only time since the last update is considered.')],
        unknown:[t('단서 부족','Unexplained'),t('보이는 작업이나 유효한 변경 시각이 부족해요. 원본 이력과 조회 권한을 확인하세요.','Insufficient visible tasks or timestamps. Check source history and read access.')]
      };
      for(const b of g.buckets){
        const [label,action]=guide[b.kind],card=el('div','bn-iv-row'),track=el('div','bn-track'),bar=el('i');
        card.dataset.gap=b.kind;
        bar.style.width=(100*b.ms/g.total)+'%';track.append(bar);
        const box=el('details','bn-iv-cases');
        box.append(el('summary','',t('원본 ','Sources ')+b.items.size+' · '+t('구간 ','Intervals ')+b.spans.length+' · '+share(b.ms,g.total)));
        box.ontoggle=()=>{
          if(!box.open||box.childElementCount>1)return;
          for(const s of b.spans.slice().sort((a,b)=>(b.end-b.start)-(a.end-a.start))){
            const line=el('div','bn-iv-example'),{team,item}=s;
            line.append(record(item,item));
            for(const r of s.related)if(r!==item)line.append(record(r,item));
            line.append(evidenceRange(s.start,s.end),el('b','',duration(s.end-s.start)));
            if(team){
              const tag=team.measured?t('그룹 측정','Measured group'):team.history?t('그룹 이력 복원','Reconstructed group'):team.createdOnly?
                t('생성 후 갱신 없음 · 추정','No updates · estimate'):t('최근 갱신 이후 · 추정','Since update · estimate');
              line.append(metric(tag,groupLabel(team)));
              if(team.row!==item&&s.related.length>1)line.append(note(team.row.number));
              if(team.vacant)line.append(note(t('조회 시점에 개인 담당자가 비어 있어요.','No individual assignee at observation.')));
            }
            box.append(line);
          }
        };
        card.append(metric(label,duration(b.ms)),track,note(action),box);body.append(card);
      }
      body.append(note(t('조회 가능한 원본과 작업을 기준으로 해요. 그룹 추정은 실제 배정 시작 시각이나 지연 책임을 확정하지 않아요.',
        'Uses visible records only. Estimates do not establish assignment start or responsibility for delays.')));
    }
    function priority(a){
      const select=basis();
      const base=lateOnly?a.late:a.elapsed,shared=lateOnly?a.lateShared:a.shared,unseen=lateOnly?a.lateUnseen:a.unseen;
      const ranked=engine.rank(a,lateOnly);
      const verified=ranked.reduce((n,r)=>n+r.score,0),unverified=base-shared-unseen-verified;
      const summaryTime=el('div','bn-evidence');
      summaryTime.append(totalLine(lateOnly?t('초과 시간 합계','Total time past threshold'):t('경과 합계','Total elapsed'),base));
      body.append(select,summaryTime);
      if(base){
        const parts=[
          ['direct',verified,t('순위 반영','Ranked')],
          ['history',shared,t('시간 겹침','Overlap')],
          ['estimate',unverified,t('승인 상태만 확인','Approval status only')],
          ['unknown',unseen,t('미귀속','Unattributed')]
        ];
        summaryTime.append(composition(parts,base));
        for(const [key,ms,label] of parts){
          if(!ms&&key!=='direct')continue;
          const row=el('div','bn-contribution');
          row.append(legend(label,key),el('span','',share(ms,base)),timeValue(ms));
          summaryTime.append(row);
        }
        if(unseen){
          const g=engine.explain(a,lateOnly);
          body.append(button('bn-gap-jump',t('미귀속 구간 보기 · 원본 ','Explore gaps · sources ')+g.affected+
            ' · '+t('단서 있음 ','With context ')+share(unseen-g.unknown,unseen),()=>{tab='gaps';show();}));
        }
        if(a.approval&&a.approval.linked<a.approval.total)
          body.append(note(t('승인 요청 상태만으로는 실제 승인 업무의 존재를 확인할 수 없어요. 승인 탭에서 대조 결과를 확인하세요.',
            'Requested status alone does not establish an approval task. Check the Approvals tab.')));
      }
      if(!ranked.length){
        body.append(note(!base?t('이 범위에 기준을 넘은 시간이 없어요.','No time beyond the threshold.'):
          t('순위를 정할 단독 근거가 부족해요.','Not enough independent evidence to rank.')));
        if(lateOnly&&a.elapsed)body.append(button('bn-back',t('전체 경과로 보기','Show whole lifetime'),()=>{lateOnly=false;show();}));
        return;
      }
      const lead=ranked[0],summary=el('div','bn-iv-lead'),choice=el('select');
      for(const n of [10,20,30,50])choice.add(new Option(n+'%',n));
      choice.value=String(rate);choice.setAttribute('aria-label',t('단축 가정','Reduction scenario'));
      const forecast=el('b','bn-iv-forecast'),line=el('div','bn-title');
      const update=()=>{
        rate=Number(choice.value);
        const ms=Math.round(lead.score*rate/100);
        forecast.textContent=ms<60000?ms/1000+t('초','s'):raw(ms);
      };
      choice.onchange=update;update();
      line.append(choice,el('span','',t('단축 가정','reduction scenario')),forecast);
      summary.append(el('small','',ranked[1]?.score===lead.score?t('공동 1순위','Tied first'):t('먼저 검토할 항목','Review first')),
        el('strong','',name(lead)),line);
      body.append(summary);
      if(ranked.length>1)body.append(metric(t('다음 항목과의 차이','Gap to next'),raw(lead.score-ranked[1].score)));
      body.append(note(t('한 원본에서 승인 또는 한 그룹만 관측된 시간순이에요. 단축 가정은 이 구간에만 적용하며 실제 절감은 달라질 수 있어요.',
        'Ranked by time observed for a single group or approval. The scenario scales that interval only. Actual savings may vary.')));
      const flag=lead.key==='approval'?'approval':lead.free?'free':lead.back?'bounce':'history';
      const scopeKey=lateOnly?'lateQualified':'qualified';
      if(lead.examples.every(x=>!x[scopeKey]||linked.has(x.item.id)))body.append(verify(name(lead),tip(flag)));
      else body.append(note(tip(flag)+' '+t('현재 Flow와 연결이 확인되지 않은 원본이 있어요.',
        'Some affected records have no verified link to the current Flow.')));
      for(const x of ranked){
        const card=el('div','bn-iv-row'),bar=el('div','bn-track'),mark=el('i');
        mark.style.width=100*x.score/lead.score+'%';bar.append(mark);
        card.append(metric(name(x),raw(x.score)),bar,
          note(t('원본 ','Sources ')+x.affected+' · '+t('선택 시간의 ','Share ')+share(x.score,base)),examples(x,lateOnly));
        body.append(card);
      }
    }
    function show(){
      const a=analysis;
      body.replaceChildren();
      for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===tab));
      if(!a.valid)body.append(note(t('유효한 원본 경과 구간이 없어요. 상태와 종료 시각을 확인하세요.',
        'No valid source window. Check state and closure timestamps.')));
      else if(tab==='priority')priority(a);
      else if(tab==='gaps')gaps(a);
      else if(tab==='assignments')assignments(a);
      else if(tab==='groups'){
        body.append(note(t('같은 원본에서 같은 그룹의 병렬 작업은 한 번만 세요. 체류에는 실제 처리와 대기가 모두 포함될 수 있어요.',
          'Parallel work for the same group counts once per source. Residence includes work and waiting.')));
        const groups=a.candidates.filter(r=>r!==a.approval).sort((x,y)=>y.total-x.total);
        for(const g of groups){
          const card=el('div','bn-iv-row');
          card.append(metric(name(g),raw(g.total)),metric(t('단독 / 겹침','Alone / shared'),raw(g.solo)+' / '+raw(g.total-g.solo)),
            metric(t('기준 초과 후 단독','Alone past threshold'),raw(g.lateSolo)),
            metric(t('확인된 개인 미배정','Verified unassigned'),raw(g.free||null)),
            metric(t('복귀 후 체류','After returning'),raw(g.back||null)),examples(g));
          body.append(card);
        }
        if(!groups.length)body.append(note(t('배정 시각이 확인된 그룹이 없어요.','No dated group assignment.')));
        if(a.untimed)body.append(note(t('그룹은 있으나 체류 시각 미확인 · ','Group present without dated residence · ')+a.untimed));
      }else if(tab==='approval'){
        const x=a.approval;
        if(x){
          body.append(metric(t('승인 요청 상태 / 전체 경과','Requested status / elapsed'),raw(x.total)+' / '+raw(a.elapsed)),
            metric(t('전체 경과 중 요청 상태','Requested status share'),share(x.total,a.elapsed)),
            metric(t('기준 초과 후 요청 상태','Requested past threshold'),raw(x.late)+' · '+share(x.late,a.late)),
            metric(t('초과 후 그룹과 겹침','Late overlap with groups'),raw(x.late-x.lateSolo)),
            metric(t('승인 업무와 대조된 시간','Linked approval time'),x.linked?raw(x.linked)+' · '+share(x.linked,a.elapsed):t('미확인','Unverified')),
            metric(t('초과 후 승인 업무와 대조','Linked past threshold'),x.linked?raw(x.lateLinked)+' · '+share(x.lateLinked,a.late):'—'),
            metric(t('초과 후 승인 단독 기여','Linked solo share of delay'),x.linked?raw(x.lateQualified)+' · '+share(x.lateQualified,a.late):'—'),
            note(t('승인 레코드의 대기 상태 또는 결정 이력과 대조한 구간만 순위에 넣어요. 실제 승인자 작업 시간은 알 수 없어요.',
              'Ranking requires a linked pending approval or a decision event. These intervals do not measure approver effort.')),
            note(t('비율은 이 목록의 유효한 원본 전체 시간을 기준으로 해요. 반려 후 재요청은 별도 구간으로 표시해요.',
              'Shares use all valid sources in this list. Resubmissions appear as separate intervals.')),examples(x));
        }else body.append(note(t('시작 시각이 확인된 승인 구간이 없어요.','No dated approval intervals.')));
        if(a.untimedApprovals)body.append(note(t('시작 시각 미확인 승인 대기 · ','Pending without a start time · ')+a.untimedApprovals));
      }else{
        body.append(metric(t('인계 / 이전 그룹 복귀','Transfers / returns'),a.transfers+' / '+a.returns));
        if(!a.routes.length)body.append(note(t('직접 인계가 확인되지 않았어요.','No verified direct transfers.')));
        for(const r of a.routes){
          const card=el('details','bn-iv-route');
          card.append(el('summary','',r.ids.map(team).join(' → ')),
            note(t('원본 ','Sources ')+r.items.size+' · '+t('인계 ','Transfers ')+r.transfers+' · '+t('복귀 ','Returns ')+r.returns));
          for(const v of r.visits){
            const line=el('div','bn-iv-example');
            line.append(record(v.item,v.item));
            if(v.row!==v.item)line.append(record(v.row,v.item));
            for(const m of v.path)line.append(el('div','bn-path',clock(m.at)+' · '+team(m.toId)+' · '+raw(m.end-m.at)+(m.back?' · '+labels.bounce:'')));
            card.append(line);
          }
          body.append(card);
        }
      }
      if(a.excluded||a.incomplete)body.append(note(t('원본 제외 / 일부 이력 미확인 · ','Excluded / partial histories · ')+a.excluded+' / '+a.incomplete));
      body.append(note(t('조회한 원본의 생성부터 종료 또는 조회 시각까지 계산해요. 최초 변경 전과 종료 후 잔여 작업은 순위에서 제외해요.',
        'Uses creation through closure or observation. Time before recorded changes and post-closure work are excluded from ranking.')));
    }
    function refresh(){
      const list=cases.filter(c=>scope.value==='all'||(scope.value==='open'?c.item.active:c.item.closed));
      analysis=engine.analyze(list,threshold);
      count.textContent=t('유효 원본 ','Valid sources ')+analysis.valid+' / '+list.length;
      count.title=t('변경 시각을 확인한 원본 ','Sources with dated events ')+analysis.covered;
      summary.textContent=t('개선 우선순위','Improvement priorities')+' · '+t('조회 원본 ','Loaded ')+cases.length;
      show();
    }
    scope.onchange=refresh;
    box.append(summary,top,nav,body);
    if(expanded){box.open=true;refresh();}
    else{
      summary.textContent+=' · '+t('조회 원본 ','Loaded ')+cases.length;
      box.ontoggle=()=>{if(box.open&&!analysis)refresh();};
    }
    return box;
  }
  return {paint,worklist,timing,tip,impact};
};
