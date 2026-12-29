// Local projections of already-read data. Design, live execution, and task
// lifetime have different units and never promote one another to measured time.
globalThis.flokyBottleneckEvidence=(()=>{
  const logic=new Map([
    ['IF','branch'],['ELSEIF','branch'],['ELSE','branch'],['FOR_EACH','loop'],
    ['DO_THE_FOLLOWING_UNTIL','loop'],['DO_IN_PARALLEL','parallel'],['WAIT_FOR_A_DURATION','timer']
  ]);
  const actions=new Map([
    ['wait_for_condition','condition'],['wait_for_duration','timer'],['wait_for_a_duration','timer'],
    ['wait_for_event','event'],['soap_request','integration'],['rest_request','integration'],['rest_step','integration']
  ]);
  const gates=new Set(['completion','approval','condition','event','timer']);
  const classify=s=>s.creator?(s.wait===true?'completion':s.wait===false?'independent':'unknown'):
    s.approval?'approval':s.kind==='subflow'?'subflow':logic.get(s.logic)||actions.get(s.operation)||'other';
  const count=(rows,test)=>rows.filter(test).length;
  const distinct=(rows,key)=>new Set(rows.map(r=>r[key]).filter(Boolean)).size;

  function dependencies(steps=[],facts=[],cases=[]){
    // Only name a next action for a unique adjacent sibling. No traversal
    // across missing steps, a separate branch or a parallel join.
    const at=new Map();
    for(const s of steps)at.set(s.order,at.has(s.order)?null:s);
    const next=s=>{
      const n=at.get(s.order+1);
      if(!n||at.get(s.order)!==s||(s.parent||null)!==(n.parent||null)||
         ['ELSE','ELSEIF'].includes(n.logic)||n.parentInvalid||s.parentInvalid)return null;
      return n.order;
    };
    const byUi=new Map(),entries=new Map(),tasks=new Map();
    const lanes=new Set(steps.filter(s=>s.laneOrder).map(s=>s.parent));
    for(const s of steps)byUi.set(s.ui,byUi.has(s.ui)?null:s);
    for(const c of cases)for(const task of c.children)tasks.set(task.id,{rid:c.item.id,task});
    for(const f of facts)if(f.source==='report'){
      if(!entries.has(f.key))entries.set(f.key,[]);
      entries.get(f.key).push(f);
    }
    const linked=new Set(facts.filter(f=>f.source==='report'&&f.task).map(f=>f.task));
    const pairs=new Set(facts.filter(f=>f.source==='report'&&f.task).map(f=>f.key+'|'+f.rid));
    const hints=new Map();
    for(const f of facts)if(f.source==='hint'&&!linked.has(f.task)&&!pairs.has(f.key+'|'+f.rid)){
      if(!hints.has(f.key))hints.set(f.key,[]);
      hints.get(f.key).push(f);
    }
    return steps.map(s=>{
      const type=classify(s),ancestors=[],seen=new Set([s.ui]);
      let parent=s.parent,broken=!!s.parentInvalid;
      while(parent){
        const p=byUi.get(parent);
        if(!p||p.parentInvalid||seen.has(parent)){broken=true;break;}
        ancestors.unshift({order:p.order,type:lanes.has(p.ui)?'lane':classify(p)});
        seen.add(parent);parent=p.parent;
      }
      const reports=entries.get(s.key)||[],overlaps=[];
      const waiting=reports.filter(f=>f.waiting===true);
      const conflicts=reports.filter(f=>s.creator&&(
        typeof s.wait==='boolean'&&typeof f.wait==='boolean'&&f.wait!==s.wait||f.waiting&&(f.wait??s.wait)===false));
      // Intersect only a verified output and bounded completed clocks.
      // Never add intersections across parallel branches or separate runs.
      for(const f of reports){
        const pair=tasks.get(f.task),task=pair?.task;
        if(!s.creator||!task||pair.rid!==f.rid||conflicts.includes(f)||!f.done||
           (f.wait??s.wait)!==true||!Number.isFinite(f.ms)||!Number.isFinite(f.start)||
           !task.trace?.valid||task.reopened||!Number.isFinite(task.elapsed)||!Number.isFinite(task.start))continue;
        const ms=Math.min(f.start+f.ms,task.start+task.elapsed)-Math.max(f.start,task.start);
        if(ms>0)overlaps.push({task:task.number,ms});
      }
      const status=conflicts.length?'conflict':waiting.length?'observed':broken?'unknown':
        type==='independent'?'independent':gates.has(type)?'candidate':'unknown';
      const active=f=>tasks.has(f.task)&&tasks.get(f.task).rid===f.rid&&tasks.get(f.task).task.active;
      const successor=(!broken&&ancestors.at(-1)?.type!=='parallel'&&['candidate','observed'].includes(status))?next(s):null;
      return {...s,type,status,ancestors,broken,overlaps,waiting:distinct(waiting,'context'),
        startedWait:distinct(waiting.filter(f=>f.startedWait),'context'),
        successor,parallel:ancestors.some(a=>a.type==='parallel'),
        linkedOpen:distinct(reports.filter(active),'task'),hintOpen:distinct((hints.get(s.key)||[]).filter(active),'task'),
        observed:distinct(reports,'context'),runtimeWait:count(reports,f=>f.wait===true),
        runtimeSkip:count(reports,f=>f.wait===false)};
    });
  }

  // Keep denominators explicit. A 200 with no readable rows cannot distinguish
  // absence, retention and row-level ACLs. Only an actual 403 is "denied".
  function diagnose({summary,history,sample,source,report,notices=[],design}){
    const rows=[];
    const add=(key,n,total,unit,reason)=>{
      const state=reason||(n==null?'unavailable':total===0||total==null&&n===0?'empty':
        total!=null&&n<total?'partial':'ok');
      rows.push({key,n,total,unit,state});
    };
    const sum=list=>list?.reduce((n,r)=>n+r.count,0)??null;
    if(summary){
      const record=summary.cohort==='source',designOnly=summary.cohort==='design';
      if(!designOnly)add(record?'table':summary.cohort==='catalog'?'catalog':'references',record?sum(summary.states):summary.items,null,'records');
      add('runs',record?sum(summary.runs):summary.runs,null,'runs');
      if(!record&&!designOnly)add('tasks',summary.tasks??null,null,'tasks',summary.items===0?'notApplicable':undefined);
    }
    const links=sample?.links;
    if(source)add('linkedRecords',source.records.every(r=>r.hits!=null)?
      count(source.records,r=>r.hits.length>0):null,source.records.length,'records');
    if(sample&&!sample.recordSource)add('linkedRecords',links?links.confirmed.length:null,sample.items.length,'records');
    if(history)add('readable',count(history.runs,r=>r.readable),history.runs.length,'runs');
    const runs=history?.runs||links?.runs;
    const facts=(history?.facts||links?.facts||[]).filter(f=>f.source==='report');
    let pending=false;
    if(runs?.length){
      const latest=history?.latest||links?.version;
      add('current',latest?count(runs,r=>r.snapshot===latest):null,runs.length,'runs');
      for(const level of ['OFF','BASIC','FULL','TRACE','other']){
        const n=count(runs,r=>level==='other'?!['OFF','BASIC','FULL','TRACE'].includes(r.reporting):r.reporting===level);
        if(n)add(level,n,null,'runs');
      }
      const checked=history?.checked?.length??distinct(facts,'context')+(links?.skipped?.length||0);
      pending=!checked&&(history?runs.some(r=>latest&&r.snapshot===latest&&r.readable&&r.reporting!=='OFF'):!!links.queue?.length);
      const reason=pending?'unread':runs.every(r=>r.reporting==='OFF')?'off':undefined;
      add('reports',distinct(facts,'context'),checked,'runs',reason);
      add('timed',count(facts,f=>Number.isFinite(f.ms)),count(facts,f=>f.done===true),'steps',reason);
    }
    if(design){
      const creators=design.steps.filter(s=>s.creator);
      add(design.savedOnly?'saved':'definition',design.steps.length,null,'steps');
      if(creators.length)add('wait',count(creators,s=>typeof s.wait==='boolean'),creators.length,'steps');
    }
    if(sample){
      const subjects=sample.recordSource?sample.items:sample.tasks;
      if(!sample.recordSource){
        const reason=!subjects.length?undefined:pending?'unread':!links?.confirmed.length?'unlinked':
          runs?.length&&runs.every(r=>r.reporting==='OFF')?'off':undefined;
        add('direct',distinct(facts,'task'),subjects.length,'tasks',reason);
      }
      const all=[...sample.items,...sample.tasks],unit=sample.recordSource?'records':'tasks';
      const audited=new Set((sample.audit||[]).map(a=>a.documentkey));
      add('audit',sample.audit?count(all,r=>audited.has(r.sys_id)):null,all.length,'records');
      const timeline=new Map();
      for(const c of report?.cases||[]){
        for(const r of sample.recordSource?[c.item]:c.children)timeline.set(r.id,r.trace?.assignment?.spans||[]);
      }
      for(const [field,axis] of [['assignment_group','ownership'],['assigned_to','staffing']]){
        const readable=count(subjects,r=>typeof r[field]==='string');
        add(field,readable,subjects.length,unit);
        const usable=r=>(timeline.get(r.sys_id)||[]).some(p=>['event','metric','history'].includes(p[axis]));
        add(axis,subjects.length&&!readable?null:count(subjects,usable),subjects.length,unit);
      }
      const proof=Object.values(sample.approvalProof||{});
      add('approvals',sample.audit&&sample.approvalProof?count(proof,list=>list.length>0):null,proof.length,'records');
      if(!sample.recordSource)add('sla',sample.slas?distinct(sample.slas,'task'):null,all.length,'records');
    }
    return {rows,notices:[...new Set(notices)],limited:!!(sample?.cursor||source?.cursor||
      history&&(history.size==null||history.runs.length<history.size))};
  }
  return {dependencies,diagnose,operations:[...actions.keys()]};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyBottleneckEvidence;
