// Read-only analysis. Keep the editable Studio model and its stricter write
// checks independent. Review never matches a card by its caption or position.
globalThis.flokyFlowReview=(()=>{
  const check=(ok,reason,...values)=>{
    if(!ok) throw Object.assign(Error('reviewMismatch'),{reason,values:values.map(String)});
  };
  const typeOf=n=>['action','subflow'].includes(n.kind)?n.kind:'logic';
  const sameDocument=(a,b)=>a && b && a.flow===b.flow && !!a.account && a.account===b.account;
  function analyze(tree,saved) {
    check(Array.isArray(tree) && saved?.steps);
    check(!tree.some(n=>n.error),'reviewErrorLane');
    const triggers=tree.filter(n=>n.kind==='trigger');
    const nodes=tree.filter(n=>n.kind!=='trigger' && n.kind!=='stage');
    check(nodes.length===saved.steps.length,'reviewCounts',nodes.length,saved.steps.length);
    check(triggers.length===(saved.trigger?1:0),'reviewTriggers',triggers.length,saved.trigger?1:0);
    const rows=new Map(),cards=new Map(tree.map(n=>[n.id,n])),records=new Set();
    check(cards.size===tree.length && !cards.has(undefined));
    const trigger=triggers[0];
    const issues=[],links=[];
    const entry=(code,step,props={})=>({code,step:step.id,...props});
    if(saved.trigger?.partial) issues.push(entry('reviewPartial',trigger));
    for(const [i,row] of saved.steps.entries()) {
      const n=nodes[i];
      const parent=cards.get(n.parent);
      check(row.order===n.number,'reviewNumbers',n.number,row.order);
      check(row.id && !rows.has(row.id) && n.instance===row.id,'reviewIdentity',n.number);
      check(typeOf(n)===row.type,'reviewKind',n.number,typeOf(n),row.type);
      check(row.parent?rows.get(row.parent)?.step===parent && !!parent:!n.parent || parent?.kind==='stage',
        'reviewParent',n.number,parent?.number ?? '–',row.parent?rows.get(row.parent)?.order ?? '?':'–');
      if(row.record) {check(!records.has(row.record));records.add(row.record);}
      if(row.parent) check(rows.get(row.parent).path.length<128);
      const path=row.parent?[...rows.get(row.parent).path,row.parent]:[];
      rows.set(row.id,{...row,step:n,path});
    }
    for(const row of rows.values()) {
      const {step}=row;
      if(row.partial) issues.push(entry('reviewPartial',step,row.inlineLog===true?{inlineLog:true}:{}));
      for(const input of row.inputs) {
        if(input.missing) issues.push(entry('reviewRequired',step,{input:input.name}));
        const seen=new Set();
        for(const {source,output} of input.refs) {
          const key=source+'.'+output;
          if(seen.has(key)) continue;
          seen.add(key);
          const alias=source==='trigger' || source==='Created_1' && saved.trigger?.created &&
            (output==='current' || output.startsWith('current.'));
          const producer=rows.get(source);
          const origin=alias && !producer?trigger:!alias && producer?.step;
          const ref={input:input.name,output,source:origin?.id};
          if(!origin) {issues.push(entry('reviewUnresolved',step,ref));continue;}
          links.push(entry('reviewLink',step,ref));
          if(!producer) continue;
          // A value created inside a conditional or loop may not exist outside it.
          // Only warn, since an early exit can make the surviving path sufficient.
          // Do Until checks its condition at the bottom of the iteration.
          // A nested branch can still skip a producer. A pre-test While,
          // a self reference or an unrelated later step is never exempt.
          if(input.name==='condition' && step.kind==='loop' && step.studioType==='DOUNTIL' &&
              producer.path.includes(row.id)) {
            if(producer.parent!==row.id) issues.push(entry('reviewBranch',step,ref));
          } else if(producer.order>=row.order) issues.push(entry('reviewOrder',step,ref));
          else if(producer.path.some((id,i)=>row.path[i]!==id))
            issues.push(entry('reviewBranch',step,ref));
        }
      }
    }
    const rank={reviewOrder:0,reviewRequired:1,reviewBranch:2,reviewUnresolved:3,reviewPartial:4};
    issues.sort((a,b)=>rank[a.code]-rank[b.code]);
    const report={flow:saved.flow,account:saved.account,identifiable:records.size===rows.size,
      rows,trigger:trigger && {step:trigger,...saved.trigger},
      issues,links,partial:issues.some(i=>['reviewPartial','reviewUnresolved'].includes(i.code))};
    report.paths=globalThis.flokyReviewPaths.build(report);
    globalThis.flokyReviewEvidence(report);
    issues.push(...report.paths.warnings);
    report.partial=issues.some(i=>['reviewPartial','reviewUnresolved'].includes(i.code) || i.code.endsWith('Unknown'));
    return report;
  }

  // Studio may show a trigger even when the V2 trigger query returns no row.
  // Only the read-only map may use this start point. Preserve all saved-step
  // checks and leave the entry condition unknown, including for path sampling.
  function analyzeMap(tree,saved) {
    // A still-mounted older Studio renderer may use the lane number for
    // both cards. Repair only this exact pair, never renumber by position.
    if(Array.isArray(tree) && saved?.steps?.some(r=>r.laneOrder)){
      const rows=new Map(saved.steps.map(r=>[r.id,r])),cards=new Map(tree.map(n=>[n.id,n]));
      tree=tree.map(n=>{
        const item=rows.get(n.instance);
        if(!item?.laneOrder)return n;
        const lane=cards.get(n.parent),outer=cards.get(lane?.parent);
        check(outer?.kind==='parallel' && lane?.kind==='logic' && lane.instance===item.parent &&
          lane.number===item.laneOrder && item.order===item.laneOrder+1 && rows.get(lane.instance)?.parent===outer.instance,'reviewNumbers',n.number,item.order);
        return n.number===item.laneOrder?{...n,number:item.order}:n;
      });
    }
    if(saved?.trigger!==null || !saved.flow || !saved.steps?.length ||
       !saved.steps.every(row=>row.record) || !Array.isArray(tree) ||
       tree.filter(n=>n.kind==='trigger').length!==1)return analyze(tree,saved);
    const report=analyze(tree,{...saved,trigger:{screenOnly:true,partial:true,filter:null}});
    report.identifiable=false;
    return report;
  }

  function compare(before,after) {
    if(!sameDocument(before,after) || !before.identifiable || !after.identifiable) return null;
    const changes=[];
    const add=(code,row,props={})=>changes.push({code,step:row.step.id,...props});
    const removed=row=>changes.push({code:'reviewRemoved',old:row.step.name,number:row.step.number});
    if(before.trigger && !after.trigger) removed(before.trigger);
    if(after.trigger && !before.trigger) add('reviewAdded',after.trigger);
    if(before.trigger?.digest && after.trigger?.digest && before.trigger.digest!==after.trigger.digest)
      add('reviewUpdated',after.trigger);
    // Compare sibling order among surviving records. Inserting a new first step
    // must not mark all later rows as moved.
    const common=new Set();
    for(const [id,old] of before.rows) {
      const next=after.rows.get(id);
      if(!next || next.record!==old.record || next.type!==old.type) removed(old);
      else common.add(id);
    }
    function positions(rows,other) {
      const position=new Map(),counts=new Map();
      for(const [id,row] of rows) if(common.has(id) && row.parent===other.get(id).parent) {
        const index=counts.get(row.parent) || 0;
        position.set(id,index);counts.set(row.parent,index+1);
      }
      return position;
    }
    const left=positions(before.rows,after.rows),right=positions(after.rows,before.rows);
    for(const [id,row] of after.rows) {
      if(!common.has(id)) {add('reviewAdded',row);continue;}
      const old=before.rows.get(id);
      if(old.parent!==row.parent || left.get(id)!==right.get(id)) add('reviewMoved',row,{from:old.order,to:row.order,
        oldParent:before.rows.get(old.parent)?.order,newParent:after.rows.get(row.parent)?.order});
      if(old.digest && row.digest && old.digest!==row.digest) add('reviewUpdated',row);
      const fields=new Map(old.inputs.map(f=>[f.name,f]));
      const current=new Map(row.inputs.map(f=>[f.name,f]));
      for(const input of new Set([...fields.keys(),...current.keys()])) {
        if((!current.has(input) && row.partial) || (!fields.has(input) && old.partial)) continue;
        if(fields.get(input)?.digest!==current.get(input)?.digest) add('reviewInput',row,{input});
      }
    }
    return changes;
  }
  return {analyze,analyzeMap,compare};
})();
