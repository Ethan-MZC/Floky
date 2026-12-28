// Each observation belongs to one RITM and one saved instance. A Task lifetime
// is never a Step duration. Hint, typed record and execution clocks stay separate.
globalThis.flokyStepBottlenecks=(()=>{
  const unique=list=>[...new Set(list)];
  const mapBy=(rows,key)=>new Map(rows.map(r=>[r[key],r]));
  function merge(a,b){
    if(!a)return b;
    if(a.binding!==b.binding||a.scope!==b.scope)throw Error('stale');
    const items=mapBy(a.items,'sys_id'),tasks=mapBy(a.tasks,'sys_id');
    if(b.items.some(r=>items.has(r.sys_id))||b.tasks.some(r=>tasks.has(r.sys_id)))throw Error('stale');
    const x=a.links,y=b.links;
    if(x?.version&&y?.version&&(x.version!==y.version||x.master!==y.master||x.updated!==y.updated||
        JSON.stringify(x.steps)!==JSON.stringify(y.steps)))throw Error('stale');
    const links={...(x?.version?x:y),different:(x?.different||0)+(y?.different||0)};
    for(const k of ['confirmed','catalogOnly','uncertain','facts','queue','skipped','runs'])
      links[k]=[...x?.[k]||[],...y?.[k]||[]];
    const requests=[...mapBy([...a.requests,...b.requests],'sys_id').values()];
    // Observations from separate pages retain their own cutoffs, so live
    // waiting intervals don't advance on a page that wasn't re-read.
    return {...b,items:[...a.items,...b.items],requests,tasks:[...a.tasks,...b.tasks],links,
      now:Math.max(a.now,b.now),groupNames:{...a.groupNames,...b.groupNames},
      approvalProof:{...a.approvalProof,...b.approvalProof},
      groupMetrics:[...a.groupMetrics||[],...b.groupMetrics||[]],
      assignmentEvidence:{...a.assignmentEvidence,...b.assignmentEvidence},
      audit:[...a.audit||[],...b.audit||[]],slas:[...a.slas||[],...b.slas||[]],
      notices:unique([...a.notices,...b.notices]),calls:a.calls+b.calls};
  }
  function aggregate(report,links,threshold){
    if(!links)return [];
    const cases=new Map(report.cases.map(c=>[c.item.id,c]));
    const steps=new Map(links.steps.map(s=>[s.key,{...s,groups:{},observed:new Set(),issues:new Set()}]));
    const typed=links.facts.filter(f=>f.source==='report'&&f.task);
    const reserved=new Set(typed.map(f=>f.task)),pairs=new Set(typed.map(f=>f.key+'|'+f.rid));
    function add(s,kind,c,task,duration,reasons,completed=true){
      const bucket=s.groups[kind]??={kind,examples:new Map(),problems:new Set(),times:[]};
      const rid=c.item.id;
      if(bucket.examples.has(rid))return;
      if(completed&&duration!=null)bucket.times.push(duration);
      bucket.examples.set(rid,{rid,task:task?.id,ms:duration,reasons});
      s.observed.add(rid);
      if(reasons.length){bucket.problems.add(rid);s.issues.add(rid);}
    }
    for(const f of links.facts){
      const c=cases.get(f.rid),s=steps.get(f.key);
      if(!s||!c)continue;
      if(f.source==='report'){
        if(f.failed||f.waiting||f.ms!=null){
          const reasons=[...(f.failed?['error']:[]),...(f.waiting?['waiting']:[]),...(f.ms>threshold?['slow']:[])];
          add(s,'step',c,null,f.ms,reasons);
        }
      }
      if(f.source==='approval'){
        const waits=c.item.waits;
        if(waits.length||c.item.pending||c.item.rejected){
          const ms=waits.length?Math.max(...waits):null;
          add(s,'approval',c,null,ms,[...(ms>threshold?['slow']:[]),...(c.item.rejected?['rejected']:[])],!c.item.pending);
        }
      }
      if(!f.task||f.source==='hint'&&(reserved.has(f.task)||pairs.has(f.key+'|'+f.rid)))continue;
      const task=c.children.find(t=>t.id===f.task);
      if(!task)continue;
      const ms=task.active?task.age:task.elapsed,reasons=[];
      if(task.breaches)reasons.push('breached');
      if(task.late)reasons.push('late');
      if(task.returns)reasons.push('bounce');
      if(task.reopened)reasons.push('reopened');
      if(task.active&&c.residual)reasons.push('residual');
      if(ms!=null&&ms>=threshold)reasons.push(task.active?'agedTask':'slowTask');
      if(ms!=null||reasons.length)add(s,f.source==='hint'?'hint':'task',c,task,ms,reasons,!task.active);
    }
    return Array.from(steps.values(),s=>{
      const buckets=['step','task','hint','approval'].map(k=>s.groups[k]).filter(Boolean).map(b=>{
        const times=b.times.sort((a,b)=>a-b);
        const n=b.examples.size,hits=b.problems.size;
        return {kind:b.kind,hits,n,rate:hits/n,timing:distribution(times,threshold),examples:[...b.examples.values()],
          median:times.length?(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2:null,
          issues:[...b.problems]};
      });
      // Combine only comparable Task observations for the badge. Retain
      // provenance for every example. Step clocks always have their own rate.
      const direct=buckets.find(b=>b.kind==='task'),hint=buckets.find(b=>b.kind==='hint');
      let combined=null;
      if(direct&&hint){
        const examples=[direct,hint].flatMap(b=>b.examples.map(x=>({...x,origin:b.kind})));
        const issues=[...direct.issues,...hint.issues];
        combined={kind:'mixed',examples,issues,hits:issues.length,n:examples.length,rate:issues.length/examples.length};
      }
      const primary=buckets.find(b=>b.kind==='step'&&b.hits)||combined||buckets.find(b=>b.hits)||buckets[0];
      return {ui:s.ui,key:s.key,order:s.order,kind:s.kind,buckets,primary,combined,
        affected:s.issues.size,observed:s.observed.size};
    }).sort((a,b)=>b.affected-a.affected||b.observed-a.observed||a.order-b.order);
  }
  // The live diagram generates its own DOM ids. Only join through unique
  // Studio UI instance IDs, never through order, type labels or titles.
  function match(steps,structure){
    const normalized=value=>String(value||'').replace(/_actionUiUId$/i,'').replace(/-/g,'').toLowerCase();
    const nodes=(structure||[]).filter(n=>n.instance&&n.kind!=='trigger'&&n.kind!=='stage');
    const result=[];
    for(const s of steps){
      const matches=nodes.filter(n=>normalized(n.instance)===normalized(s.ui));
      if(matches.length!==1||steps.filter(o=>normalized(o.ui)===normalized(s.ui)).length!==1)continue;
      const node=matches[0];
      if(s.kind==='action'&&node.kind!=='action'||s.kind==='subflow'&&node.kind!=='subflow'||
         s.kind==='logic'&&['action','subflow'].includes(node.kind))continue;
      result.push({node,step:s});
    }
    return result;
  }
  function distribution(values,threshold){
    const xs=values.filter(x=>Number.isFinite(x)&&x>=0).sort((a,b)=>a-b),n=xs.length;
    const slow=xs.filter(x=>x>threshold);
    return {n,median:n?(xs[Math.floor((n-1)/2)]+xs[Math.floor(n/2)])/2:null,
      p90:n?xs[Math.ceil(n*.9)-1]:null,slow:slow.length,rate:n?slow.length/n:null,
      excess:n?slow.reduce((s,x)=>s+x-threshold,0):null};
  }
  // Contexts and records have separate identities. Never infer the number
  // of affected records from the size of the source table or the run count.
  function summarize(history,threshold){
    const {runs,records,groups,latest,size,version,until}=history;
    const seen=new Set(),sources=mapBy(records,'id'),bySource=new Map(),snapshots=new Map();
    const full=size!=null&&runs.length===size&&!history.cursor;
    const terminal=new Set(['COMPLETE','COMPLETED','ERROR','FAILED']);
    const error=s=>s==='FAILED'||s==='ERROR';
    const versions=(snapshot)=>{
      if(!snapshots.has(snapshot))snapshots.set(snapshot,{snapshot,latest:!!latest&&snapshot===latest,
        total:0,done:0,failed:0,waiting:0,elapsed:[],runtime:[],origins:new Set()});
      return snapshots.get(snapshot);
    };
    let linked=0,missing=0,current=0,unknown=0;
    const pending=[],checked=new Set(history.checked||[]);
    for(const c of runs){
      if(!c.context||seen.has(c.context)||version&&c.snapshot!==version)throw Error('stale');
      seen.add(c.context);
      if(!c.record)missing++;
      else{
        if(!bySource.has(c.record))bySource.set(c.record,[]);
        bySource.get(c.record).push(c);
        if(sources.has(c.record))linked++;
      }
      if(!latest||!c.snapshot)unknown++;
      else if(c.snapshot===latest){
        current++;
        if(c.record&&sources.has(c.record)&&c.reporting!=='OFF'&&!checked.has(c.context))pending.push(c.context);
      }
    }
    const population=groups||runs.map(c=>({...c,n:1}));
    for(const g of population){
      const v=versions(g.snapshot);
      v.total+=g.n;
      if(terminal.has(g.state))v.done+=g.n;
      if(error(g.state))v.failed+=g.n;
      if(g.state==='WAITING')v.waiting+=g.n;
    }
    const all=Array.from(snapshots.values());
    const completeCounts=!!groups||full&&!version;
    const rows=[];
    for(const [rid,contexts] of bySource){
      contexts.sort((a,b)=>(a.created??Infinity)-(b.created??Infinity));
      const source=sources.get(rid);
      rows.push({rid,source,contexts});
      for(const c of contexts){
        const v=snapshots.get(c.snapshot);
        if(!v)throw Error('stale');
        v.origins.add(rid);
        if(['COMPLETE','COMPLETED'].includes(c.state)){
          if(Number.isFinite(c.ms))v.elapsed.push(c.ms);
          if(Number.isFinite(c.runtime))v.runtime.push(c.runtime);
        }
      }
    }
    const byVersion=all.map(v=>({...v,origins:v.origins.size,
      failureRate:v.done?v.failed/v.done:null,timing:distribution(v.elapsed,threshold),raw:distribution(v.runtime,Infinity),
      measuredFull:full&&(!version||version===v.snapshot)}))
      .sort((a,b)=>Number(b.latest)-Number(a.latest)||b.total-a.total);
    const active=records.filter(r=>r.active===true).map(r=>{
      const age=r.created!=null&&r.created<=until?until-r.created:null;
      const flags=[];
      if(r.due!=null&&r.due<until)flags.push('late');
      if(r.approval)flags.push('approval');
      if(r.unassigned)flags.push('free');
      if(r.ungrouped)flags.push('ungrouped');
      if(age!=null&&age>=threshold)flags.push('agedTask');
      return {...r,age,flags};
    }).sort((a,b)=>(b.age??-1)-(a.age??-1));
    const observed=unique((history.facts||[]).map(f=>f.context)).length;
    const timed=unique((history.facts||[]).filter(f=>f.ms!=null).map(f=>f.context)).length;
    return {full,completeCounts,linked,missing,current,unknown,other:runs.length-current-unknown,
      distinct:bySource.size,repeats:runs.length-missing-bySource.size,observed,timed,
      repeated:rows.filter(r=>r.contexts.length>1).length,active,pending,byVersion,
      rows:rows.sort((a,b)=>b.contexts.length-a.contexts.length)};
  }
  // Only use version-specific, recorded durations. A contrast between two
  // cohorts is descriptive and does not attribute a change to a deployment.
  function compare(before,after){
    if(!before?.snapshot||!after?.snapshot||before.snapshot===after.snapshot)return null;
    const delta=(a,b)=>a==null||b==null?null:b-a;
    const measured=before.measuredFull&&after.measuredFull;
    return {failure:delta(before.failureRate,after.failureRate),
      median:measured?delta(before.timing.median,after.timing.median):null,
      p90:measured?delta(before.timing.p90,after.timing.p90):null,
      delay:measured?delta(before.timing.rate,after.timing.rate):null};
  }
  function comparable(history,threshold,field,value){
    if(history.version||history.cursor||history.runs.length!==history.size||!['priority','item'].includes(field)||!value)
      throw Error('scope');
    const records=history.records.filter(r=>r[field]===value),ids=new Set(records.map(r=>r.id));
    const runs=history.runs.filter(c=>ids.has(c.record));
    return summarize({...history,records,runs,groups:null,size:runs.length},threshold);
  }
  function measuredSteps(history,threshold){
    const facts=new Map(),byContext=mapBy(history.runs,'context');
    for(const f of history.facts||[]){
      const c=byContext.get(f.context);
      if(!c||!history.latest||c.snapshot!==history.latest||c.record!==f.rid)throw Error('stale');
      const k=f.rid+'|'+f.key;
      const prev=facts.get(k);
      // A retried case contributes at most one duration to each Step.
      facts.set(k,{...f,task:null,failed:!!(prev?.failed||f.failed),waiting:!!(prev?.waiting||f.waiting),
        ms:prev?.ms==null?f.ms:f.ms==null?prev.ms:Math.max(prev.ms,f.ms)});
    }
    const cases=history.records.map(r=>({item:{id:r.id},children:[]}));
    return aggregate({cases},{steps:history.steps||[],facts:[...facts.values()]},threshold);
  }
  function worklist(cases,threshold){
    const queue=[];
    for(const c of cases)for(const row of [c.item,...c.children]){
      if(!row.active)continue;
      const flags=[];
      const push=(key,ms)=>flags.push({key,ms:ms??null});
      if(row.pending)push('approval',row.waitAge);
      if(row.assigned===false)push('free',row.unassignedAge);
      if(row.onHold)push('hold',row.holdAge);
      if(row.returns)push('bounce',row.groupAge);
      else if(row.reassigned)push('history',row.groupAge);
      if(row.late)push('late',row.age);
      if(row.breaches)push('breached');
      if(c.residual)push('residual');
      if(row.age!=null&&row.age>=threshold)push('agedTask',row.age);
      if(flags.length)queue.push({rid:c.item.id,row,flags});
    }
    return queue.sort((a,b)=>(b.row.age??-1)-(a.row.age??-1));
  }
  return {aggregate,match,merge,distribution,summarize,compare,comparable,measuredSteps,worklist};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyStepBottlenecks;
