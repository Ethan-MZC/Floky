// Observational accounting, in elapsed milliseconds. Never sum parallel task
// lifetimes as request duration or attribute one second to two improvements.
globalThis.flokyBottleneckImpact=(()=>{
  const bucket=()=>({total:0,solo:0,late:0,lateSolo:0,free:0,back:0,linked:0,lateLinked:0,qualified:0,lateQualified:0});
  const plus=(a,b)=>{for(const k of Object.keys(b))a[k]+=b[k];};
  function analyze(cases,threshold){
    if(!Number.isFinite(threshold)||threshold<0)throw Error('threshold');
    const totals=new Map(),routes=new Map(),unknown=new Map(),names=new Map(),gaps=[],windows=[];
    const sum={size:cases.length,valid:0,covered:0,excluded:0,incomplete:0,untimed:0,untimedApprovals:0,
      elapsed:0,late:0,shared:0,lateShared:0,unseen:0,lateUnseen:0,transfers:0,returns:0};
    const remember=(key,name)=>{
      if(name)names.set(key,name);
      else if(!unknown.has(key))unknown.set(key,unknown.size+1);
    };
    for(const c of cases){
      const {item,children}=c;
      if(!item.trace.valid){sum.excluded++;continue;}
      sum.valid++;
      const start=item.start,end=item.trace.end,deadline=start+threshold;
      windows.push({item,children,from:start,to:end,deadline});
      sum.elapsed+=end-start;sum.late+=Math.max(0,end-deadline);
      const events=[],parts=new Map();
      const sourceRows=[item,...children];
      let incomplete=false;
      function add(key,row,from,to,free=false,back=false,linked=false){
        const a=Math.max(start,from),b=Math.min(end,to);
        if(b<=a)return;
        const span={key,row,from:a,to:b,free,back,linked};
        events.push({at:a,span,enter:true},{at:b,span,enter:false});
        if(!parts.has(key))parts.set(key,{...bucket(),spans:[]});
        parts.get(key).spans.push(span);
      }
      for(const row of sourceRows){
        if(!row.trace.valid||row.gap||row.audit==null)incomplete=true;
        if(!row.trace.valid||row.start>=end||row.trace.end<=start)continue;
        if(row.pending&&row.waitAge==null)sum.untimedApprovals++;
        for(const p of row.trace.waits){
          add('approval',row,p.start,p.end);
          for(const proof of p.linked)add('approval',row,proof.start,proof.end,false,false,true);
        }
        if(!row.periods.length&&(row.group||row.trace.groupPresent))sum.untimed++;
        let path=[];
        const finish=()=>{
          if(!path.length)return;
          const ids=[path[0].fromId,...path.map(x=>x.toId)];
          const key=ids.join('/');
          if(!routes.has(key))routes.set(key,{ids,visits:[],returns:0,transfers:0,items:new Set()});
          const route=routes.get(key);
          const back=path.filter(x=>x.back).length;
          route.visits.push({item,row,path});route.items.add(item.id);
          route.returns+=back;route.transfers+=path.length;
          sum.returns+=back;sum.transfers+=path.length;path=[];
        };
        for(const move of row.handoffs){
          if(move.at<start||move.at>=end)continue;
          remember(move.fromId,move.from);remember(move.toId,move.to);
          if(path.length&&path.at(-1).chain+1!==move.chain)finish();
          path.push({...move,end:Math.min(end,move.end)});
        }
        finish();
        for(const p of row.periods){
          remember(p.key,p.group);
          const back=row.handoffs.some(h=>h.at===p.start&&h.toId===p.key&&h.back);
          add(p.key,row,p.start,p.end,false,back);
          for(const f of row.trace.free){
            if(f.start<p.end&&p.start<f.end)add(p.key,row,Math.max(f.start,p.start),Math.min(f.end,p.end),true);
          }
        }
      }
      if(incomplete)sum.incomplete++;
      if(parts.size)sum.covered++;
      // Count each active key once even when several child tasks share it.
      // Unassignment is an intersection within a group, never another owner.
      const active=new Map();
      let cursor=start;
      function advance(at){
        if(at===cursor)return;
        const ms=at-cursor,late=Math.max(0,at-Math.max(cursor,deadline));
        if(!active.size){
          sum.unseen+=ms;sum.lateUnseen+=late;
          gaps.push({item,children,from:cursor,to:at,deadline});
        }
        if(active.size>1){sum.shared+=ms;sum.lateShared+=late;}
        for(const [key,count] of active){
          const v=parts.get(key);
          v.total+=ms;v.late+=late;
          if(count.linked){v.linked+=ms;v.lateLinked+=late;}
          if(active.size===1){
            v.solo+=ms;v.lateSolo+=late;
            if(key!=='approval'||count.linked){v.qualified+=ms;v.lateQualified+=late;}
          }
          if(count.free)v.free+=ms;
          if(count.back)v.back+=ms;
        }
        cursor=at;
      }
      for(const {at,span,enter} of events.sort((a,b)=>a.at-b.at)){
        advance(at);
        const k=span.key,counts=active.get(k)||{n:0,free:0,back:0,linked:0},n=enter?1:-1;
        counts.n+=n;
        if(span.free)counts.free+=n;
        if(span.back)counts.back+=n;
        if(span.linked)counts.linked+=n;
        if(counts.n)active.set(k,counts);else active.delete(k);
      }
      advance(end);
      for(const [key,part] of parts){
        if(!totals.has(key))totals.set(key,{key,...bucket(),examples:[]});
        const entry=totals.get(key),{spans,...amounts}=part;
        plus(entry,amounts);
        entry.examples.push({item,...part,spans:spans.filter(x=>!x.free&&!x.linked).sort((a,b)=>a.from-b.from)});
      }
    }
    const candidates=[...totals.values()];
    const duplicates=new Map();
    for(const n of names.values())duplicates.set(n,(duplicates.get(n)||0)+1);
    const groupName=(id,fallback)=>{
      const n=names.get(id);
      if(!n)return fallback+' '+unknown.get(id);
      return duplicates.get(n)>1?n+' · '+id.slice(-6):n;
    };
    return {...sum,candidates,groupName,gaps,windows,approval:totals.get('approval'),
      routes:[...routes.values()].sort((a,b)=>b.returns-a.returns||b.items.size-a.items.size||b.transfers-a.transfers)};
  }
  function rank(analysis,lateOnly){
    const key=lateOnly?'lateQualified':'qualified';
    return analysis.candidates.filter(x=>x[key]>0).map(x=>({...x,score:x[key],
      affected:x.examples.filter(v=>v[key]>0).length})).sort((a,b)=>b.score-a.score||b.affected-a.affected);
  }
  // Partition the complement of the ranked / shared / status-only timeline.
  // A visible lifecycle is evidence of stage, never proof of who caused delay.
  function explain(analysis,lateOnly){
    const buckets=new Map(),items=new Set(),conflicts=new Set(),groups=new Map();
    let total=0,unknown=0,estimated=0,measured=0,ungrouped=0,reconstructed=0;
    for(const {item,children,from,to,deadline} of analysis.gaps){
      const begin=lateOnly?Math.max(from,deadline):from;
      if(begin>=to)continue;
      const cuts=new Set([begin,to]),rows=[item,...children];
      const cut=t=>{if(t!=null&&t>begin&&t<to)cuts.add(t);};
      for(const row of rows){
        const tr=row.trace;
        cut(row.start);cut(tr.end);cut(tr.hint?.start);
        for(const p of tr.assignment?.spans||[]){cut(p.start);cut(p.end);}
        for(const p of [...tr.cycles,...tr.hold,...tr.free,...tr.metrics]){cut(p.start);cut(p.end);}
        if(tr.metricConflict)conflicts.add(row.id);
      }
      const edges=[...cuts].sort((a,b)=>a-b);
      for(let i=1;i<edges.length;i++){
        const start=edges[i-1],end=edges[i],ms=end-start;
        const covers=p=>p&&p.start<=start&&p.end>=end;
        const active=[],closed=[];
        let uncertain=false,resumed=false;
        for(const r of children){
          if(r.start!=null&&r.start>=end)continue;
          if(!r.trace.timed){uncertain=true;continue;}
          if(r.trace.end<=start)continue;
          const cycle=r.trace.cycles.find(covers);
          if(!cycle){uncertain=true;continue;}
          if(cycle.mode==='closedCycle')closed.push(r);
          else{active.push(r);if(cycle.mode==='reopened')resumed=true;}
        }
        const running=[item,...active];
        const held=running.filter(r=>r.trace.hold.some(covers));
        const free=running.filter(r=>r.trace.free.some(covers));
        const timed=running.flatMap(row=>row.trace.metrics.filter(covers).map(p=>({...p,row})));
        const metrics=new Set(timed.map(p=>p.key));
        let kind='unknown',related=active,team=null;
        if(held.length){kind='hold';related=held;}
        else if(active.length>1||metrics.size>1){kind='parallel';related=running.filter(r=>r!==item||timed.some(p=>p.row===r));}
        else if(resumed){kind='reopened';}
        else if(free.length){kind='free';related=free;}
        else if(active.length){kind='task';}
        else if(closed.length){kind='closedCycle';related=closed;}
        else if(!uncertain&&end<=item.trace.waits[0]?.start){kind='beforeApproval';}
        else if(children.length&&!uncertain){
          const past=children.filter(r=>r.trace.end<=start).sort((a,b)=>b.trace.end-a.trace.end);
          const future=children.filter(r=>r.start>=end&&r.start<item.trace.end).sort((a,b)=>a.start-b.start);
          if(future.length){
            kind=past.length?'between':'before';
            related=[past[0],future[0]].filter(Boolean);
          }else if(past.length===children.length){
            related=past.filter(r=>r.trace.end===past[0].trace.end);
            kind=related.every(r=>r.state==='cancelled')?'afterCancel':'afterTasks';
          }
        }
        if(metrics.size===1){
          team={...timed[0],measured:true};
          if(kind==='task'||kind==='unknown')kind='metric';
          measured+=ms;
        }else if(!timed.length&&!uncertain&&active.length<=1){
          const row=active[0]||item,hint=row.trace.hint;
          const p=row.trace.assignment?.spans.find(covers);
          if(p?.key&&p.ownership==='history'){
            team={...p,row,measured:false,history:true};reconstructed+=ms;
            if(kind==='unknown'&&!children.length)kind='history';
          }else if(covers(hint)){
            team={...hint,row,measured:false};
            if(hint.key)estimated+=ms;else ungrouped+=ms;
            if(kind==='unknown'&&!children.length)kind=hint.key?'snapshot':'ungrouped';
          }
        }
        if(team&&!related.includes(team.row))related=[...related,team.row];
        if(team?.key){
          const id=(team.measured?'measured':team.history?'history':'estimated')+team.key;
          if(!groups.has(id))groups.set(id,{key:team.key,name:team.group,measured:team.measured,history:team.history,ms:0,items:new Set(),vacant:new Set()});
          const group=groups.get(id);
          group.ms+=ms;group.items.add(item.id);
          if(team.row.active&&team.row.assigned===false)group.vacant.add(team.row.id);
        }
        if(!buckets.has(kind))buckets.set(kind,{kind,ms:0,items:new Set(),spans:[]});
        const entry=buckets.get(kind);
        entry.ms+=ms;entry.items.add(item.id);items.add(item.id);total+=ms;
        if(kind==='unknown')unknown+=ms;
        const last=entry.spans.at(-1);
        if(last&&last.item===item&&last.end===start&&last.team?.key===team?.key&&last.team?.row===team?.row&&
          last.team?.history===team?.history&&last.team?.measured===team?.measured&&last.related.length===related.length&&last.related.every((r,j)=>r===related[j]))
          last.end=end;
        else entry.spans.push({item,related,start,end,team});
      }
    }
    return {total,unknown,estimated,measured,ungrouped,reconstructed,affected:items.size,conflicts:conflicts.size,
      groups:[...groups.values()].sort((a,b)=>Number(b.measured)-Number(a.measured)||b.ms-a.ms),
      buckets:[...buckets.values()].sort((a,b)=>b.ms-a.ms)};
  }
  return {analyze,rank,explain};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyBottleneckImpact;
