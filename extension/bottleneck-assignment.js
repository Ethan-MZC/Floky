// Assignment timelines are independent of Flow runs, workflow steps and
// scoring. Only a boolean vacancy, never an assignee identity, is retained.
globalThis.flokyBottleneckAssignment=(()=>{
  const covers=(p,start,end)=>p.start<=start&&p.end>=end;
  const level=kind=>kind==='event'||kind==='metric'?'direct':kind;
  function checkpoints(lines,stamp,count,start,updated,now){
    if(!/^\d{1,9}$/.test(count)||start==null||updated==null||updated<start||updated>now)return false;
    const n=Number(count);
    if(n===0)return start===updated&&!lines.length;
    if(n>lines.length)return false;
    const times=new Map();
    for(const l of lines){
      const at=stamp(l.sys_created_on),k=Number(l.record_checkpoint);
      if(!/^[1-9]\d*$/.test(l.record_checkpoint)||k>n||at==null||at<start||at>updated||
         times.has(k)&&times.get(k)!==at)return false;
      times.set(k,at);
    }
    if(times.size!==n||times.get(n)!==updated)return false;
    for(let i=2;i<=n;i++)if(times.get(i)<times.get(i-1))return false;
    return true;
  }

  // Build one dimension at a time. A checkpoint sequence can corroborate
  // a prefix but can never turn the absence of changes into an event.
  function dimension({current,changes,metrics,allowed,broken,stable,start,updated,end}){
    if(broken||current===undefined)return {spans:[],reason:broken?'conflict':'hidden'};
    const spans=[],first=changes[0],prior=first?first.from:current;
    if(allowed&&start<(first?.at??end))
      spans.push({start,end:Math.min(end,first?.at??end),kind:'history',value:prior});
    else if(!first&&stable&&updated<end)
      spans.push({start:updated,end,kind:'estimate',value:current});
    changes.forEach((e,i)=>{
      const stop=Math.min(end,changes[i+1]?.at??end);
      if(e.at<stop)spans.push({start:e.at,end:stop,kind:'event',value:e.to});
    });
    const clashes=metrics.some(m=>!m||spans.some(p=>p.start<m.end&&m.start<p.end&&p.value!==m.value));
    if(clashes)return {spans:[],reason:'conflict'};
    // A metric supersedes a reconstruction only where it actually applies.
    return {spans:[...metrics,...spans],reason:null};
  }
  function timeline({row,lines,stamp,id,invalid,moves,people,metrics,metricConflict,cycles,
    active,start,end,now,evidence={},groupName}){
    const updated=stamp(row.sys_updated_on);
    const updates=lines.concat(evidence.checkpoints||[]);
    const complete=invalid.size===0&&checkpoints(updates,stamp,row.sys_mod_count,start,updated,now);
    const stable=active&&updated!=null&&updated>=start&&updated<=now&&
      (row.sys_mod_count==='0'?complete:/^[1-9]\d*$/.test(row.sys_mod_count))&&
      updates.every(l=>stamp(l.sys_created_on)!=null&&stamp(l.sys_created_on)<=updated);
    const vacant=(e)=>e===''?true:/^u\d+$/.test(e)?false:undefined;
    const group=(e)=>e===''||id(e)?e:undefined;
    function read(field,convert,changes,measurements,conflict=false){
      return dimension({current:convert(row[field]),start,end,updated,stable,metrics:measurements,
        allowed:complete&&evidence.coverage?.[field]===true,
        broken:conflict||invalid.has(field)||changes.some(e=>convert(e.from)===undefined||convert(e.to)===undefined),
        changes:changes.map(e=>({at:e.at,from:convert(e.from),to:convert(e.to)}))});
    }
    const teams=read('assignment_group',group,moves,metrics.map(m=>({...m,value:m.key,kind:'metric'})),metricConflict);
    const empty=(evidence.vacancies||[]).map(m=>{
      const a=stamp(m.start),b=m.complete==='true'?stamp(m.end):
        m.complete==='false'&&active&&m.end===''&&row.assigned_to===''?end:null;
      if(a==null||b==null||a<start||b>end||a>=b)return null;
      return {start:a,end:b,value:true,kind:'metric'};
    });
    const staff=read('assigned_to',vacant,people,empty);
    const status=field=>!complete?'incomplete':!evidence.coverage?.[field]?'policy':null;
    const meta={count:row.sys_mod_count,complete,group:teams.reason||status('assignment_group'),
      person:staff.reason||status('assigned_to')};
    const live=cycles.filter(c=>c.mode!=='closedCycle');
    const bounds=[...new Set([...live,...teams.spans,...staff.spans].flatMap(s=>[s.start,s.end]))].sort((a,b)=>a-b);
    const spans=[];
    for(let i=1;i<bounds.length;i++){
      const from=bounds[i-1],to=bounds[i],contains=p=>covers(p,from,to);
      if(!live.some(contains))continue;
      const g=teams.spans.find(contains),p=staff.spans.find(contains);
      const part={start:from,end:to,key:g?.value,group:g?.value?groupName(g.value):null,
        ownership:g?.kind||'unknown',vacant:p?.value,staffing:p?.kind||'unknown'};
      const prev=spans.at(-1);
      if(prev&&prev.end===from&&['key','ownership','vacant','staffing'].every(k=>prev[k]===part[k]))prev.end=to;
      else spans.push(part);
    }
    return {spans,meta};
  }
  const totals=()=>({total:0,direct:0,history:0,estimate:0,unknown:0,assigned:0,ungrouped:0});
  function add(tier,key,ms){tier.total+=ms;tier[key]+=ms;}
  // Conservation here is in task-time, deliberately separate from the
  // request clock. Compute the union too, so parallel time is visible.
  function summarize(analysis,lateOnly,gapsOnly){
    const groups=new Map(),windows=new Map(),skipped=new Set();
    const residence=totals(),vacancy=totals(),joint=totals();
    const selection=gapsOnly?analysis.gaps:analysis.windows;
    for(const {item,children,from,to,deadline} of selection){
      const left=lateOnly?Math.max(from,deadline):from;
      if(left>=to)continue;
      const rows=item.trace.source?[item]:children;
      for(const row of rows){
        if(!row.trace.timed){skipped.add(row.id);continue;}
        const {spans,meta}=row.trace.assignment;
        for(const s of spans){
          const start=Math.max(s.start,left),end=Math.min(s.end,to),ms=end-start;
          if(ms<=0)continue;
          const key=s.key;
          if(!groups.has(key))groups.set(key,{key,name:s.group,residence:totals(),joint:totals(),parts:[],records:new Set()});
          const entry=groups.get(key);
          const g=level(s.ownership),v=s.vacant==null?'unknown':s.vacant?level(s.staffing):'assigned';
          const both=v==='assigned'?'assigned':!key||v==='unknown'?'unknown':
            g==='estimate'||v==='estimate'?'estimate':g==='history'||v==='history'?'history':'direct';
          add(residence,key===''?'ungrouped':g,ms);add(vacancy,v,ms);add(joint,both,ms);
          add(entry.residence,g,ms);add(entry.joint,both,ms);
          entry.records.add(row.id);
          entry.parts.push({...s,item,row,start,end,meta});
          if(!windows.has(item.id))windows.set(item.id,[]);
          windows.get(item.id).push({start,end});
        }
      }
    }
    let union=0;
    for(const list of windows.values()){
      let cursor=-Infinity;
      for(const p of list.sort((a,b)=>a.start-b.start)){
        union+=Math.max(0,p.end-Math.max(p.start,cursor));cursor=Math.max(cursor,p.end);
      }
    }
    return {residence,vacancy,joint,union,parallel:residence.total-union,skipped:skipped.size,
      groups:[...groups.values()].sort((a,b)=>b.residence.total-a.residence.total)};
  }
  return {timeline,summarize};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyBottleneckAssignment;
