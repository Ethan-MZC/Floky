// One saved, verified batch per paired document. Recovery can only reverse
// commands produced here. A client cannot supply an ID or a deletion command.
(core=>{
  const {check,model,tree,snapshot,same,previewRows,diff}=core;
  function review(before,commands) {
    const after=commands.at(-1).expected;
    const changed=new Set(diff(before,after).map(d=>d.id));
    return {commands,after,preview:[previewRows(before,changed),previewRows(after,changed)]};
  }
  function inverse(entry) {
    const {commands,identities}=entry;
    const restore=flow=>model({...flow,steps:flow.steps.map(s=>({...s,...identities.get(s.id),
      definition:s.action_ref?flow.catalog[s.action_ref].key:s.definition}))});
    return commands.slice().reverse().map(c=>{
      const previous=restore(c.expected),expected=restore(c.previous);
      const rev={previous,expected,id:c.id,kind:c.kind,move:c.move,remove:!c.move};
      if(c.edit) {
        check(c.edit.field==='subject' && c.previous.steps.find(s=>s.id===c.id)?.flowValues.subject.empty,'unsupported_plan');
        rev.remove=false;
        rev.edit={field:'subject',type:'clear_subject',mode:c.edit.type,value:'',
          original:c.previous.steps.find(s=>s.id===c.id).digest};
      } else if(c.move) {
        const {byId,children}=tree(expected.steps),step=byId.get(c.id),list=children.get(step.parent);
        const index=list.indexOf(step),prior=list[index-1];
        Object.assign(rev,{parent:step.parent,prior:prior?.kind==='trigger'?null:prior?.id,next:list[index+1]?.id});
      } else {
        const step=previous.steps.find(s=>s.id===c.id);
        check(step?.change==='added' && !step.children.length && !step.pills.some(p=>p.source===step.id),'unsupported_plan');
      }
      return rev;
    });
  }
  function recovery() {
    let entry,epoch=0;
    function reset() {epoch++;entry=null;}
    function current(flow,session) {
      return entry && entry.session===session && same(snapshot(flow),entry.saved);
    }
    function last(flow,session) {
      if(!current(flow,session) || entry.undone || !entry.notification) return null;
      return flow.steps.find(s=>s.instance===entry.notification)?.id || null;
    }
    function propose(flow,session,kind) {
      check(current(flow,session) && (kind==='redo')===entry.undone,'stale');
      const commands=entry.undone?entry.commands:inverse(entry);
      const before=commands[0].previous;
      check(same(snapshot(before),snapshot(flow)),'stale');
      for(const c of commands) {core.scriptSafety(c.previous);core.scriptSafety(c.expected);}
      const plan={operation:'core',session,before,recovery:kind,epoch,...review(before,commands)};
      if(entry.subject) {
        plan.authorization=entry.subject;
        plan.preview=kind==='undo'?[...entry.subject.preview].reverse():entry.subject.preview;
      }
      return plan;
    }
    function record(plan,commands,identities) {
      if(plan.recovery) {
        check(entry && plan.epoch===epoch,'stale');
        entry.undone=plan.recovery==='undo';
        if(!entry.undone) entry.identities=identities;
      } else {
        entry={session:plan.session,commands,identities,undone:false,
          notifyRef:plan.notifyRef,subject:plan.subject?structuredClone(plan):null};
      }
      epoch++;
      const after=commands.at(-1).expected;
      const steps=after.steps.map(s=>({...s,...identities.get(s.id),
        definition:s.action_ref?after.catalog[s.action_ref].key:s.definition}));
      entry.saved=snapshot({...after,steps});
      entry.notification=identities.get(entry.notifyRef)?.instance;
    }
    return {last,record,propose,reset,tracksTrigger:()=>!!entry?.saved.rows[0]?.digest,
      valid:plan=>!plan.recovery || plan.epoch===epoch};
  }
  Object.assign(core,{recovery});
})(globalThis.flokyCore);
