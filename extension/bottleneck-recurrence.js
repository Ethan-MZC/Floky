// One vote per source record and location. Different types of clocks are
// deliberately separate, even if they overlap on the same request.
globalThis.flokyRecurrence=(()=>{
  const enough=n=>n>=2;
  function overview(summary){
    const all=[];
    for(const [kind,list] of [['group',summary.groups],['hint',summary.steps]]){
      for(const row of list||[]){
        if(row.agedTasks==null||row.slowTasks==null)continue;
        const count=row.agedTasks+row.slowTasks;
        if(!enough(count)||summary.items<2)continue;
        if(row.delayedItems!=null&&!enough(row.delayedItems))continue;
        all.push({kind,row,count,items:row.delayedItems??null});
      }
    }
    return all.sort((a,b)=>(b.items??0)-(a.items??0)||b.count-a.count||a.row.tasks-b.row.tasks);
  }
  function union(list){
    let end=-Infinity,ms=0;
    for(const p of list.sort((a,b)=>a.start-b.start)){
      ms+=Math.max(0,p.end-Math.max(p.start,end));
      end=Math.max(end,p.end);
    }
    return ms;
  }
  const verified=kind=>['event','metric','history'].includes(kind);
  function details(cases,steps,threshold){
    if(!Number.isFinite(threshold)||threshold<=0)throw Error('threshold');
    const items=new Map(cases.map(c=>[c.item.id,c.item])),signals=new Map();
    function sample(kind,key,item,label){
      const id=JSON.stringify([kind,key]);
      if(!signals.has(id))signals.set(id,{id,kind,key,label,observations:new Map()});
      const rows=signals.get(id).observations;
      if(!rows.has(item.id))rows.set(item.id,{item,spans:[],longest:0,ongoing:false,history:false});
      return rows.get(item.id);
    }
    for(const {item,children} of cases){
      for(const r of [item,...children]){
        // A native SLA decision does not require assignment audit history.
        for(const sla of r.clocks||[]){
          if(!sla.definition||!sla.name)continue;
          const observed=sample('sla',sla.definition,item,sla.name);
          observed.breached||=sla.breached;
        }
        const trace=r.trace;
        if(!trace?.timed||r.state==='cancelled')continue;
        const live=trace.cycles.filter(p=>p.mode!=='closedCycle');
        const add=(kind,key,label,span,history=false)=>{
          for(const cycle of live){
            const start=Math.max(cycle.start,span.start),end=Math.min(cycle.end,span.end);
            if(!(end>start))continue;
            const observed=sample(kind,key,item,label);
            observed.spans.push({start,end});
            observed.ongoing||=r.active&&end===trace.end;
            observed.history||=history;
          }
        };
        for(const p of trace.waits)add('approval','',null,p);
        for(const p of trace.hold)add('hold','',null,p);
        for(const p of trace.assignment?.spans||[]){
          const owner=verified(p.ownership),free=verified(p.staffing)&&p.vacant===true;
          if(owner&&p.key)add('team',p.key,p.group,p,p.ownership==='history');
          if(free)add('vacant',owner?p.key:null,owner?p.group:null,p,
            p.staffing==='history'||p.ownership==='history');
        }
      }
    }
    // Measured Step duration and the lifetime of a linked or inferred task
    // answer different questions. Never promote an error or a retry to a delay.
    for(const step of steps)for(const b of step.buckets||[]){
      for(const example of b.examples){
        const item=items.get(example.rid);
        if(!item||!Number.isFinite(example.ms)||example.ms<0)continue;
        const current=sample(b.kind==='approval'?'approvalHint':b.kind,step.key,item,step.order);
        if(example.ms>=current.longest){
          current.longest=example.ms;
          current.ongoing=example.reasons.includes('agedTask');
        }
      }
    }
    const rows=[];
    for(const {id,kind,key,label,observations} of signals.values()){
      const hits=[];
      for(const r of observations.values()){
        if(kind==='sla'){
          if(r.breached)hits.push({id:r.item.id,number:r.item.number});
          continue;
        }
        const ms=r.spans.length?union(r.spans):r.longest;
        if(ms>threshold||r.ongoing&&ms===threshold)
          hits.push({id:r.item.id,number:r.item.number,ms,history:r.history,ongoing:r.ongoing});
      }
      if(!enough(hits.length))continue;
      if(kind==='sla'){
        rows.push({id,kind,label,hits,observed:observations.size,median:null,excess:null});
        continue;
      }
      hits.sort((a,b)=>b.ms-a.ms);
      const i=Math.floor(hits.length/2);
      rows.push({id,kind,key,label,hits,observed:observations.size,median:(hits[i].ms+hits[Math.floor((hits.length-1)/2)].ms)/2,
        excess:hits.reduce((n,h)=>n+h.ms-threshold,0),history:hits.filter(h=>h.history).length});
    }
    // Avoid two identical leads when a team's delayed intervals were entirely
    // vacant. The vacancy spans for this same key are a subset of team spans.
    const teams=new Map(rows.filter(r=>r.kind==='team').map(r=>[r.key,r]));
    return rows.filter(r=>{
      const team=r.kind==='vacant'&&teams.get(r.key);
      if(!team||team.hits.length!==r.hits.length)return true;
      const matching=new Map(team.hits.map(h=>[h.id,h]));
      if(!r.hits.every(h=>matching.get(h.id)?.ms===h.ms))return true;
      team.unassigned=true;
      team.history=r.hits.filter(h=>h.history||matching.get(h.id).history).length;
      return false;
    }).sort((a,b)=>b.hits.length-a.hits.length||(b.excess||0)-(a.excess||0));
  }
  return {overview,details};
})();
if(typeof module!=='undefined')module.exports=globalThis.flokyRecurrence;
