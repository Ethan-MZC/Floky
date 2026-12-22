// Shared by the side panel and Node tests. No Studio or DOM dependencies.
globalThis.flokyCore=(()=>{
  const check=(ok,reason='invalid')=>{if(!ok) throw Error(reason);};
  const containers=['if','else_if','else','parallel','for_each','do_until','loop','error_handler','stage'];
  const kinds=[...containers,'trigger','action','custom_action','subflow','end_flow','exit_loop','logic'];
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const identifier=s=>typeof s==='string' && /^[\w-]{1,80}$/.test(s);
  function tree(steps) {
    const byId=new Map(),children=new Map([[null,[]]]);
    for(const s of steps) {
      check(identifier(s.id) && !byId.has(s.id),'identity');
      check(kinds.includes(s.kind),'unsupported');
      byId.set(s.id,s);
      children.set(s.id,[]);
    }
    for(const s of steps) {
      check(s.parent===null || containers.includes(byId.get(s.parent)?.kind),'parent');
      children.get(s.parent).push(s);
    }
    const order=[],paths=new Map();
    function visit(parent,path) {
      check(path.length<=64,'depth');
      let prev;
      for(const s of children.get(parent)) {
        if(['else_if','else'].includes(s.kind)) check(['if','else_if'].includes(prev),'branch');
        if(s.kind==='trigger') check(!order.length && !parent,'trigger');
        if(s.kind==='exit_loop') check(path.some(id=>['for_each','do_until','loop'].includes(byId.get(id).kind)),'loop');
        paths.set(s.id,path);
        order.push(s);
        visit(s.id,[...path,s.id]);
        prev=s.kind;
      }
    }
    visit(null,[]);
    check(order.length===steps.length,'cycle');
    return {order,byId,children,paths};
  }
  function model({revision=1,steps,complete=false,editable=false,...metadata}) {
    check(Number.isSafeInteger(revision) && revision>0 && Array.isArray(steps));
    const nodes=structuredClone(steps).map(s=>({
      parent:null,inputs:{},outputs:[],pills:[],annotation:'',condition:null,
      readable:true,editable,complete,change:'unchanged',...s
    }));
    const {order,children,byId}=tree(nodes);
    order.forEach((s,i)=>{
      s.order=i+1;
      s.children=children.get(s.id).map(n=>n.id);
      s.branch=byId.get(s.parent)?.kind || null;
    });
    return {...metadata,revision,complete:complete && order.every(s=>s.complete && s.readable),editable,steps:order};
  }
  // Studio alternates are siblings. Only a false edge can enter the next alternative.
  function control(flow) {
    const {children,order}=tree(flow.steps),edges=new Map(order.map(s=>[s.id,[]]));
    function sequence(nodes,next,exit) {
      let join=next;
      for(let i=nodes.length-1;i>=0;i--) {
        const {kind,id}=nodes[i],body=children.get(id),out=edges.get(id);
        if(!['else','else_if'].includes(nodes[i+1]?.kind)) join=next;
        let entry=id;
        if(kind==='exit_loop') out.push(exit);
        else if(kind==='end_flow') {} // terminal
        else if(kind==='if' || kind==='else_if') out.push(sequence(body,join,exit),next);
        else if(kind==='parallel' && body.length) for(const child of body) out.push(sequence([child],next,exit));
        else if(['for_each','loop','do_until'].includes(kind)) {
          const first=sequence(body,id,next);
          out.push(first,next);
          if(kind==='do_until') entry=first;
        } else out.push(sequence(body,next,exit));
        next=entry;
      }
      return next;
    }
    const roots=children.get(null),stack=[sequence(roots.filter(s=>s.kind!=='error_handler'),null,null)];
    for(const s of roots) if(s.kind==='error_handler') stack.push(sequence([s],null,null));
    const seen=new Set();
    while(stack.length) {
      const id=stack.pop();
      if(id && !seen.has(id)) {seen.add(id);stack.push(...edges.get(id));}
    }
    return {edges,unreachable:order.filter(s=>!seen.has(s.id)).map(s=>s.id)};
  }
  function dependencies(flow) {
    const {order,byId,paths}=tree(flow.steps);
    const edges=new Map(order.map(s=>[s.id,new Set()]));
    const counts=new Map(order.map(s=>[s.id,0]));
    const problems=[];
    for(const s of order) for(const {source,output} of s.pills) {
      const producer=byId.get(source);
      if(!producer || !output) {problems.push(s.id);continue;}
      if(!edges.get(source).has(s.id)) {
        edges.get(source).add(s.id);
        counts.set(s.id,counts.get(s.id)+1);
      }
      const path=paths.get(source),target=paths.get(s.id);
      if(producer.order>=s.order || path.some((p,i)=>target[i]!==p || byId.get(p).kind==='parallel') ||
        producer.outputsKnown && !producer.outputs.some(o=>o.name===output)) problems.push(s.id);
    }
    const sorted=order.filter(s=>!counts.get(s.id)).map(s=>s.id);
    for(const id of sorted) for(const dest of edges.get(id)) {
      counts.set(dest,counts.get(dest)-1);
      if(!counts.get(dest)) sorted.push(dest);
    }
    return {edges,sorted,cycle:sorted.length!==order.length,problems};
  }
  return {check,same,identifier,tree,model,control,dependencies};
})();
