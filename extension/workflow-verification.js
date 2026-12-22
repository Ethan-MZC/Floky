// Local-only projection. No flow IDs, record content, action captions or user values.
globalThis.flokyWorkflow=(()=>{
  const supports=r=>/^(?:x_|u_)[a-z0-9_]{2,78}$/.test(r?.trigger?.table);
  function snapshot(report){
    const {trigger:t,rows}=report;
    const ref=({source,output})=>({from:rows.get(source)?.order??(/^(trigger|Updated_1)$/i.test(source)?'trigger':
      /^(flow_?variables?|flow_?vars?)$/i.test(source)?'variable':source==='forEach'?'forEach':'?'),output});
    const definitions=new Map();
    const def=id=>{if(!id)return 0;if(!definitions.has(id))definitions.set(id,definitions.size+1);return definitions.get(id);};
    const steps=[...rows.values()].map(r=>({
      n:r.order,parent:rows.get(r.parent)?.order||0,kind:r.step.kind,logic:r.step.studioType||'',def:def(r.definitionId),
      effect:r.verifiedAction?r.effect:undefined,assignment:!!r.assignment,partial:!!r.partial,
      inputs:r.inputs.filter(i=>!i.redacted).map(i=>({
        key:i.name,refs:i.refs.map(ref),direct:!!i.direct,missing:!!i.missing,
        value:i.state??i.table??i.constant??i.boolean,eq:i.equalField,canary:i.canary,limit:i.limit,
        tests:i.comparisons,types:i.tests?.map(t=>t.type??'?')
      }))
    }));
    return {event:t.onUpdate?'updated':t.created?'created':'?',table:t.table,approved:!!t.approvedOnly,partial:!!t.partial,steps};
  }
  function describe(report){
    const p=snapshot(report);
    const line=i=>i.key+(i.missing?'?':'')+(i.value!=null?'='+i.value:'')+(i.eq?'['+i.eq+']':'')+
      (i.canary?'*':'')+i.refs.map((r,j)=>(i.direct?'→':'~')+r.from+'.'+r.output+(i.tests?.[j]||'')+(i.types?.[j]?'('+i.types[j]+')':'')).join('');
    return [p.table,p.event,p.approved?'approved':'?',p.partial?'partial':''].join(' ')+'\n'+p.steps.map(s=>
      '#'+s.n+'/'+s.parent+' '+(s.effect||s.logic||s.kind)+(s.partial?'?':'')+' '+s.inputs.map(line).join(' ')).join('\n');
  }

  function panel({element,button,msg,verifySaved}){
    const el=element('div');el.className='fk-verification';el.hidden=true;
    const ko=globalThis.chrome?.i18n?.getUILanguage?.().startsWith('ko')??false;
    const words={
      incompatible:'호환 실패',compatible:'호환 성공',notApproved:'미승인',approved:'승인됨',lockFailed:'잠금 실패',lockAcquired:'잠금 획득',
      preFailed:'사전 검사 실패',executionFailed:'노드 실행 실패',executedOK:'노드 실행 성공',postFailed:'사후 검사 실패',
      clusterFailed:'클러스터 검사 실패',loopFailed:'반복 내 실패',canary:'카나리',completed:'노드 완료',second:'두 번째 항목',
      empty:'빈 목록',nonempty:'항목 있음',verifyFailed:'최종 검증 실패',verified:'최종 검증 성공',canClose:'종료 허용',
      cannotClose:'종료 불가',manualPending:'수동 확인 대기',acquiring:'잠금 시도',closing:'종료 처리 시도',
      approvedUpdateOnly:'승인 상태 갱신만',lookupSame:'동일 요청 조회',compatibilityOK:'호환 통과',approval:'승인 요청',
      approvalOK:'승인 결과 통과',requestUpdate:'요청 갱신',acquire:'잠금 획득 시도',release:'잠금 해제 요청',
      listWork:'노드 작업 조회',listMatching:'현재 요청의 작업 목록 조회',eachOnce:'각 항목 한 번 방문',serial:'순차 실행',
      preGate:'사전 검사',executeNode:'노드 실행',postGate:'사후 검사',clusterGate:'클러스터 검사',completeNode:'노드 완료 처리',
      setFailed:'실패 변수 참',breakLoop:'반복 탈출',error:'오류 로그',warn:'경고 로그',observe:'카나리 로그',log:'로그',
      verify:'최종 검증',verificationOK:'최종 검증 통과',closureAllowed:'종료 승인',close:'요청 닫기',end:'흐름 종료',
      flow:'흐름 전체',item:'각 항목',later:'이후 항목',never:'금지',once:'정확히 1회',atMostOnce:'최대 1회',
      truncated:'조회 한도로 전체 목록 미확인',nodeBinding:'노드 ID 연결 미확인',noWitness:'해당 경로 없음',incomplete:'저장 정보 불완전',state:'상태값 미확인',lock:'잠금 연결 미확인',
      held:'획득 성공 가정',releaseRequested:'해제 요청',duplicateRelease:'동일 잠금 재요청',unavailable:'획득 실패 가정',unknown:'미확인',
      'missing/order':'누락 또는 순서 오류',duplicate:'중복',forbidden:'금지 동작 도달',count:'횟수 오류'
    };
    const label=x=>ko&&Object.hasOwn(words,x)?words[x]:x;
    function describeRule(r){
      return [label(r.scope),r.when.map(label).join(' ∧ '),r.ordered.map(label).join(' → '),
        ...['never','once','atMostOnce'].map(k=>r[k].length?label(k)+' '+r[k].map(label).join(', '):'')].filter(Boolean).join(' · ');
    }
    let generation=0;
    function reset(){generation++;el.hidden=true;el.replaceChildren();}
    function offer(report,ir){
      reset();
      if(ir.status!=='ready')return [msg(ir.status==='needs_clarification'?'verifyClarify':'verifyUnsupported'),...ir.notes].join('\n');
      const ticket=generation,source=snapshot(report),info=element('small'),body=element('div'),detail=element('details');
      let outcome;
      el.hidden=false;
      detail.append(element('summary',msg('workflowEvidence')),element('pre',describe(report)+'\n'+JSON.stringify(ir,null,2)));
      const save=button(msg('workflowExport'),()=>{
        if(ticket!==generation||!outcome)return;
        const file=new Blob([JSON.stringify({format:'floky-workflow-1',source,ir,outcome},null,2)],{type:'application/json'});
        const link=element('a');link.href=URL.createObjectURL(file);link.download='Floky-workflow.json';link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      });
      save.hidden=true;
      const confirm=button(msg('verifyConfirm'),async()=>{
        if(ticket!==generation||confirm.disabled)return;
        confirm.disabled=true;globalThis.flokyLoading.show(info,msg('verifyWorking'));body.replaceChildren();outcome=null;save.hidden=true;
        try{
          const fresh=await verifySaved();
          if(ticket!==generation)return;
          if(JSON.stringify(snapshot(fresh))!==JSON.stringify(source))throw Error('runStale');
          const engine=globalThis.flokyWorkflowModel,model=engine.simulate(source);
          outcome=engine.evaluate(model,ir);
          const scenario=engine.assumeCurrentItem(source);
          const conditional=scenario&&engine.evaluate(engine.simulate(scenario),ir);
          if(conditional)outcome.assumedItem=conditional.verdict;
          info.textContent=outcome.verdict+' · '+msg('workflowRange',[outcome.traces,model.maxItems,model.unknown].map(String))+
            (model.unresolved.length?'\n'+msg('workflowBinding')+' · #'+model.unresolved.join(', #'):'')+
            (conditional&&outcome.rules.some(r=>r.reasons.includes('nodeBinding'))?'\n'+msg('workflowAssume',conditional.verdict):'')+
            (model.maxResults&&ir.rules.some(r=>r.ordered.includes('listMatching'))?'\n'+msg('workflowLimit',String(model.maxResults)):'');
          info.className='fk-workflow-'+outcome.verdict;
          outcome.rules.forEach((r,i)=>{
            const row=element('details'),e=r.evidence;
            row.open=r.verdict!=='PASS';
            row.append(element('summary',(i+1)+' · '+r.verdict+' · '+msg('workflowCount',[r.checked,r.failures].map(String))));
            if(r.reasons.length)row.append(element('small',r.reasons.map(label).join(' · ')));
            if(e)row.append(element('small',[e.why.split(' ').map(label).join(' · '),
              e.signals.filter(x=>!x.startsWith('step')||ir.rules[i].when.includes(x)).map(label).join(' · '),
              e.path.map(n=>'#'+n).join(' → '),e.locks.map(x=>'#'+x.step+' '+label(x.state)).join(' · ')].filter(Boolean).join('\n')));
            body.append(row);
          });
          save.hidden=false;
        }catch(e){info.textContent=msg(['runStale','verifyBudget'].includes(e.message)?e.message:'verifyFailed');}
        finally{confirm.disabled=false;}
      });
      el.append(element('b',source.table));
      const lines=ir.rules.map((r,i)=>(i+1)+' · '+describeRule(r));
      for(const text of lines)el.append(element('p',text));
      el.append(element('small',msg('workflowNote')),confirm,info,body,detail,save);
      return '';
    }
    return {el,reset,offer};
  }
  return {supports,snapshot,describe,panel};
})();
