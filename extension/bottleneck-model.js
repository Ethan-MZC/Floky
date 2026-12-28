// Pure calculations in the panel. All times are elapsed UTC milliseconds.
globalThis.flokyBottleneckModel=(()=>{
  const assignments=typeof module!=='undefined'?require('./bottleneck-assignment'):globalThis.flokyBottleneckAssignment;
  const day=86400000;
  function stamp(raw) {
    if(typeof raw!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)) return null;
    const iso=raw.replace(' ','T')+'.000Z',ms=Date.parse(iso);
    return Number.isFinite(ms)&&new Date(ms).toISOString()===iso?ms:null;
  }
  const id=v=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v);
  const span=(a,b)=>a!=null&&b!=null&&a<=b?b-a:null;
  const sum=times=>times.length?times.reduce((a,b)=>a+b,0):null;
  // Intersect the record status with each approval's own cycles. The first
  // observed exit can corroborate a request from the approval's creation.
  // A current state without transitions cannot support an earlier cycle.
  function linkedWaits(proof,waits,now){
    const spans=[];
    for(const r of proof||[]){
      const created=stamp(r.created);
      if(created==null||created>now)continue;
      const seq=n=>/^\d{1,9}$/.test(n)?Number(n):null;
      const rows=r.changes.map(e=>({...e,at:stamp(e.at),seq:seq(e.seq)}))
        .sort((a,b)=>a.at-b.at||a.seq-b.seq);
      if(!rows.length){
        if(r.state==='requested')spans.push({start:created,end:now,snapshot:true});
        continue;
      }
      if(rows.at(-1).to!==r.state||rows.some((e,i)=>{
        const prev=rows[i-1];
        return e.at==null||e.at<created||e.at>now||prev&&(prev.to!==e.from||
          (prev.seq!=null&&e.seq!=null?e.seq<=prev.seq:e.at===prev.at));
      }))continue;
      let start=rows[0].from==='requested'?created:null;
      for(const e of rows){
        if(e.from==='requested'&&start!=null)spans.push({start,end:e.at});
        start=e.to==='requested'?e.at:null;
      }
      if(start!=null)spans.push({start,end:now});
    }
    for(const p of waits){
      p.linked=spans.flatMap(s=>{
        if(s.snapshot&&(!p.current||s.start<p.start))return [];
        const start=Math.max(p.start,s.start),end=Math.min(p.end,s.end);
        return end>start?[{start,end}]:[];
      });
    }
  }
  function index(rows,key){
    const map=new Map();
    for(const row of rows||[]){
      const k=row[key];
      if(!map.has(k))map.set(k,[]);
      map.get(k).push(row);
    }
    return map;
  }
  // Catalog defaults are a starting point. RITM and SCTASK can override
  // task.state separately. Never apply these codes to record triggers.
  const defaults=Object.freeze({done:'3',other:'4,7',hold:'-5'});
  function catalogStates(input={}){
    function parse({done,other,hold}=defaults){
      const codes=other===''?[]:other.split(',').map(s=>s.trim());
      const all=[done,...codes,...(hold===''?[]:[hold])];
      if(codes.length>10||new Set(all).size!==all.length||
        !all.every(v=>typeof v==='string'&&/^[\w-]{1,40}$/.test(v)))throw Error('states');
      return {done,other:codes.join(','),hold,terminal:[done,...codes]};
    }
    return {item:parse(input.item),task:parse(input.task)};
  }
  function analyze(data,profile){
    const catalog=catalogStates(profile);
    const source=!!data.recordSource;
    const {now,items,tasks,audit,slas,groupNames={},requests=[]}=data;
    if(!Number.isFinite(now))throw Error('clock');
    const keys=new Set();
    for(const r of [...requests,...items,...tasks]){
      if(!id(r.sys_id)||keys.has(r.sys_id))throw Error('scope');
      keys.add(r.sys_id);
    }
    const parents=new Map(items.map(r=>[r.sys_id,r]));
    if(tasks.some(t=>!parents.has(t.request_item)))throw Error('scope');
    const jobs=index(tasks,'request_item'),events=index(audit,'documentkey'),agreements=index(slas,'task');
    const measures=index(data.groupMetrics,'record');
    const groupName=k=>groupNames[k]||null;
    function record(row,task){
      const now=row._observed??data.now;
      const start=stamp(row.sys_created_on),end=stamp(row.closed_at),due=stamp(row.due_date);
      const lines=events.get(row.sys_id)||[];
      let gap=false;
      const invalid=new Set();
      // Never infer the first change from the current value or sort a tie by sys_id.
      function trail(field){
        const all=lines.filter(l=>l.fieldname===field);
        if(!all.length)return [];
        const seq=s=>/^\d{1,9}$/.test(s)?Number(s):null;
        const list=all.map(l=>({at:stamp(l.sys_created_on),seq:seq(l.record_checkpoint),
          from:l.oldvalue,to:l.newvalue})).sort((a,b)=>a.at-b.at||a.seq-b.seq);
        if(list.at(-1).to!==row[field] || list.some((e,i)=>{
          const prev=list[i-1];
          return span(start,e.at)==null||e.at>now||typeof e.from!=='string'||typeof e.to!=='string'||e.from===e.to||
            (field==='assignment_group'&&[e.from,e.to].some(k=>k!==''&&!id(k)))||
            (prev&&(prev.to!==e.from||(prev.seq!=null&&e.seq!=null?e.seq<=prev.seq:e.at===prev.at)));
        })){gap=true;invalid.add(field);return [];}
        return list;
      }
      const states=trail('state'),approvals=trail('approval');
      const moves=trail('assignment_group'),people=trail('assigned_to');
      const codes=task?catalog.task:catalog.item;
      const terminal=s=>!source&&codes.terminal.includes(s);
      const resumed=states.filter(c=>terminal(c.from)&&!terminal(c.to));
      const reopened=resumed.length,latest=resumed.at(-1)?.at;
      // Reopening an SCTASK can leave the original closed_at intact.
      const priorClose=span(start,end)!=null&&span(end,latest)!=null;
      const active=row.active==='true'&&!!row.state&&!terminal(row.state)&&(row.closed_at===''||priorClose);
      const closed=row.active==='false'&&(source||terminal(row.state))&&span(start,end)!=null&&end<=now;
      const until=active?now:closed?end:null;
      const age=active?span(start,now):null;
      const state=active?'open':closed?(source||row.state===codes.done?'done':'cancelled'):'unknown';
      function intervals(list,predicate){
        const result=[];
        for(const [i,e] of list.entries()){
          const next=list[i+1];
          if(!predicate(e.to)||until==null||e.at>until)continue;
          const stop=Math.min(next?.at??until,until);
          result.push({start:e.at,end:stop,value:e.to,current:!next&&active});
        }
        return result;
      }
      const held=s=>!source&&!!codes.hold&&s===codes.hold;
      const hold=intervals(states,held);
      const waits=intervals(approvals,s=>s==='requested');
      linkedWaits(data.approvalProof?.[row.sys_id],waits,now);
      const groupPeriods=intervals(moves,id),free=intervals(people,s=>s==='');
      const seen=new Set(),handoffs=[];
      let returns=0;
      for(const [i,e] of moves.entries()){
        if(until==null||e.at>until)continue;
        if(!id(e.from)||!id(e.to))seen.clear();
        if(id(e.from))seen.add(e.from);
        if(id(e.from)&&id(e.to)){
          const back=seen.has(e.to);
          if(back)returns++;
          handoffs.push({from:groupName(e.from),to:groupName(e.to),at:e.at,
            fromId:e.from,toId:e.to,back,chain:i,end:Math.min(moves[i+1]?.at??until,until)});
        }
      }
      const periods=groupPeriods.map(g=>({
        group:groupName(g.value),key:g.value,start:g.start,end:g.end,ms:g.end-g.start,current:g.current,
        unassigned:sum(free.filter(f=>f.start<g.end&&g.start<f.end)
          .map(f=>Math.min(g.end,f.end)-Math.max(g.start,f.start)))
      }));
      const rows=agreements.get(row.sys_id)||[];
      const measured=rows.filter(s=>['in_progress','paused','completed'].includes(s.stage)&&['true','false'].includes(s.has_breached));
      const breaches=measured.filter(s=>s.has_breached==='true').length;
      const imminent=measured.some(s=>{
        const t=stamp(s.planned_end_time);
        return s.stage==='in_progress'&&s.has_breached==='false'&&t!=null&&t>=now&&t-now<=day;
      });
      const group=task?(id(row.assignment_group)?groupName(row.assignment_group):null):null;
      const assigned=task?(row.assigned_to===''?false:row.assigned_to?.startsWith('u')?true:null):null;
      const currentLength=arr=>arr.at(-1)?.current?now-arr.at(-1).start:null;
      const pending=active&&row.approval==='requested';
      const late=active&&due!=null&&due<now;
      const soon=active&&due!=null&&due>=now&&due-now<=day;
      const reassigned=handoffs.length||null;
      // Additional evidence is for explaining uncovered time only. A snapshot
      // cannot prove a historical assignment or fill a broken change chain.
      const updated=stamp(row.sys_updated_on),createdOnly=row.sys_mod_count==='0'&&updated===start&&!lines.length;
      const blankGroup=(source||task)&&row.assignment_group==='';
      const stable=active&&(id(row.assignment_group)||blankGroup)&&!invalid.has('assignment_group')&&
        span(start,updated)!=null&&updated<=now&&(createdOnly||/^[1-9]\d*$/.test(row.sys_mod_count))&&
        lines.every(l=>stamp(l.sys_created_on)!=null&&stamp(l.sys_created_on)<=updated);
      const hint=stable?{start:updated,end:now,createdOnly,key:row.assignment_group,group:groupName(row.assignment_group),
        vacant:row.assigned_to===''&&!invalid.has('assigned_to')}:null;
      const metrics=(measures.get(row.sys_id)||[]).map(m=>{
        const a=stamp(m.start),b=m.complete==='true'?stamp(m.end):
          m.complete==='false'&&m.end===''&&active&&m.group===row.assignment_group?now:null;
        if(!id(m.group)||span(start,a)==null||span(a,b)==null||a===b||b>now||until==null||b>until||
          (b===now&&active&&m.group!==row.assignment_group))return null;
        return {start:a,end:b,key:m.group,group:groupName(m.group)};
      });
      const conflict=invalid.has('assignment_group')||moves.length>0||metrics.some((m,i)=>!m||
        (hint&&m.key!==hint.key&&m.end>hint.start)||
        metrics.slice(0,i).some(p=>p.key!==m.key&&p.start<m.end&&m.start<p.end));
      // A stale closed_at cannot date an earlier cycle. Use the actual
      // terminal and reopen transitions, leaving an unmatched prefix unknown.
      const timed=until!=null&&span(start,until)!=null&&!invalid.has('state')&&
        !states.some(e=>e.at>until);
      const cycles=[];
      if(timed){
        let at=start,mode='task';
        if(reopened){
          if(terminal(states[0].from))mode=null;
          for(const e of states){
            if(terminal(e.from)===terminal(e.to))continue;
            if(mode&&e.at>at)cycles.push({start:at,end:e.at,mode});
            at=e.at;mode=terminal(e.to)?'closedCycle':'reopened';
          }
        }
        if(until>at&&mode!=='closedCycle')cycles.push({start:at,end:until,mode});
      }
      const assignment=timed&&(source||task)?assignments.timeline({row,lines,stamp,id,invalid,moves,people,
        metrics:conflict?[]:metrics,metricConflict:!!metrics.length&&!!conflict,cycles,active,start,end:until,now,groupName,
        evidence:data.assignmentEvidence?.[row.sys_id]}):null;
      return {id:row.sys_id,number:row.number,matched:row._matched===true,active,closed,state,raw:row.state,start,age,
        elapsed:closed&&state==='done'&&!reopened?span(start,end):null,due,late,soon,
        group,groupEmpty:task&&row.assignment_group==='',assigned,periods,handoffs,returns,reassigned,
        groupAge:currentLength(groupPeriods),unassignedAge:currentLength(free),
        hold:sum(hold.map(p=>p.end-p.start)),holdAge:currentLength(hold),onHold:active&&held(row.state),reopened,
        reopenedAge:active?span(latest,now):null,
        pending,waits:waits.map(p=>p.end-p.start),waitAge:currentLength(waits),
        rejected:approvals.filter(e=>e.to==='rejected').length,
        firstAssignment:people[0]?.from===''&&people[0].to&&people[0].seq===1?span(start,people[0].at):null,
        audit:!audit?null:lines.length,gap,
        // Keep actual boundaries for intersections. A snapshot alone cannot date a change.
        trace:{end:until,waits,free,hold,cycles,timed,source,assignment,hint:conflict&&metrics.length?null:hint,
          metrics:conflict?[]:metrics,metricConflict:!!metrics.length&&!!conflict,
          groupPresent:id(row.assignment_group),valid:until!=null&&span(start,until)!=null&&!reopened&&
          state!=='cancelled'&&!invalid.has('state')},
        clocks:measured.map(s=>({definition:id(s.sla)?s.sla:null,name:s['sla.name'],stage:s.stage,breached:s.has_breached==='true',
          elapsed:stamp(s.business_duration),pause:stamp(s.business_pause_duration),left:stamp(s.business_time_left),
          updated:stamp(s.sys_updated_on)})),
        breaches,measured:measured.length,imminent:active&&imminent,paused:rows.filter(s=>s.stage==='paused').length};
    }
    const groups=new Map();
    const requestById=new Map(requests.map(r=>[r.sys_id,r]));
    const cases=items.map(r=>{
      const item=record(r,false),children=(jobs.get(r.sys_id)||[]).map(t=>record(t,true));
      const request=requestById.get(r.request);
      const open=children.filter(t=>t.active),current=[item,...children].filter(t=>t.active);
      const residual=item.closed&&!!open.length;
      const all=[item,...children];
      const assigned=open.filter(t=>t.assigned===false).length;
      for(const t of open){
        const k=t.group??(t.groupEmpty?'':'?');
        if(!groups.has(k))groups.set(k,{name:k,count:0,free:0,oldest:null});
        const g=groups.get(k);g.count++;g.free+=Number(t.assigned===false);
        if(t.age!=null)g.oldest=Math.max(g.oldest||0,t.age);
      }
      const ages=current.map(t=>t.age).filter(x=>x!=null);
      const oldest=ages.length?Math.max(...ages):null;
      const attention=!!current.length;
      const flags=[];
      const flag=(condition,key)=>{if(condition)flags.push(key);};
      flag(current.some(t=>t.breaches),'breached');
      flag(current.some(t=>t.late),'late');
      flag(current.some(t=>t.imminent),'imminent');
      flag(current.some(t=>t.soon),'soon');
      flag(residual,'residual');
      flag(current.some(t=>t.pending),'approval');
      flag(current.some(t=>t.returns),'bounce');
      flag(current.some(t=>t.reopened),'reopened');
      flag(current.some(t=>t.onHold),'hold');
      flag(assigned,'free');
      flag(oldest>=7*day,'aged');
      flag(all.some(t=>t.state==='unknown'||t.gap),'incomplete');
      const reason=flags[0]||(attention?'open':item.state);
      const order=['breached','late','imminent','soon','residual','approval','bounce','reopened','hold','free','aged','incomplete','open','done','cancelled','unknown'];
      return {item,children,request,attention,residual,assigned,oldest,flags,reason,rank:order.indexOf(reason),
        measured:all.reduce((n,t)=>n+t.measured,0),breaches:all.reduce((n,t)=>n+t.breaches,0)};
    }).sort((a,b)=>Number(b.attention)-Number(a.attention)||a.rank-b.rank||
      (b.oldest??-1)-(a.oldest??-1)||a.item.number.localeCompare(b.item.number));
    const total=key=>cases.reduce((n,c)=>n+Number(c[key]),0);
    return {cases,groups:[...groups.values()].sort((a,b)=>b.count-a.count||(b.oldest||0)-(a.oldest||0)),
      open:total('attention'),residual:total('residual'),free:total('assigned'),
      approvals:cases.filter(c=>c.flags.includes('approval')).length,
      breaches:total('breaches'),impacted:cases.filter(c=>c.breaches).length,measured:total('measured')};
  }
  return {analyze,stamp,catalogStates};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyBottleneckModel;
