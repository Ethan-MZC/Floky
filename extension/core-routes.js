// Expand a business decision against ONE saved draft. A comparison never writes.
(core=>{
  const {check,tree,validate,simulate,previewRows}=core;
  const clean=(s,max)=>typeof s==='string' && s.trim()===s && !!s && s.length<=max &&
    !/[\x00-\x1f<>\u2028\u2029\u202a-\u202e\u2066-\u2069]|\{\{|\$\{/u.test(s);
  const only=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).every(k=>keys.includes(k)));
  function batches({operations,comparison:c}) {
    validate(operations);
    const all=[operations];
    if(c===undefined) return all;
    if(c?.mode==='priority') {
      only(c,['mode','priority']);
      check(Number.isInteger(c.priority) && c.priority>=1 && c.priority<=5,'condition');
      check(operations.length<16 && operations.every(op=>op.type==='insert' && op.kind==='action' &&
        op.action_ref && !op.parent && !op.after && op.position!=='first'),'unsupported_plan');
    } else if(c?.mode==='outcome') {
      only(c,['mode','source','output','when']);
      check(core.identifier(c.source) && core.identifier(c.output) && ['missing','approved','rejected','error','success'].includes(c.when),'condition');
      const index=operations.findIndex(op=>op.ref===c.source);
      check(index>=0 && index<operations.length-1 && operations.length<16 && operations.every(op=>
        op.type==='insert' && op.kind==='action' && op.action_ref && !op.parent && !op.after && op.position!=='first'),'unsupported_plan');
    } else if(c?.mode==='continuation') {
      only(c,['mode','branch']);
      check(core.identifier(c.branch) && operations.length<16);
    } else {
      only(c,['mode','title','impact','alternatives']);
      check(c.mode==='custom' && Array.isArray(c.alternatives) && c.alternatives.length>=1 && c.alternatives.length<=2);
      const names=new Set();
      for(const option of [c,...c.alternatives]) {
        if(option!==c) {
          only(option,['title','impact','operations']);
          validate(option.operations);all.push(option.operations);
        }
        check(clean(option.title,60) && clean(option.impact,180));
        const name=option.title.normalize('NFKC').toLowerCase();
        check(!names.has(name),'duplicate_route');names.add(name);
      }
    }
    check(new Set(all.flat().map(op=>op.action_ref).filter(Boolean)).size<=4,'limit');
    return all;
  }
  function expand(before,message) {
    const all=batches(message),{comparison:c,operations}=message;
    if(!c) return [{operations}];
    if(c.mode==='custom') return [c,...c.alternatives].map(({title,impact},i)=>({title,impact,operations:all[i]}));
    const used=new Set([...before.steps.map(s=>s.id),...operations.map(op=>op.ref)]);
    let ref='route';
    for(let n=1;used.has(ref);n++) ref='route_'+n;
    if(c.mode==='outcome') {
      const cut=operations.findIndex(op=>op.ref===c.source)+1;
      const condition={source:c.source,output:c.output,...c.when==='missing'?{operator:'empty'}:{operator:'equals',value:c.when}};
      return [{key:'Always',operations},{key:'Outcome_'+c.when,operations:[
        ...operations.slice(0,cut),{type:'insert_branch',logic:'if',ref,condition},
        ...operations.slice(cut).map(op=>({...op,parent:ref}))]}];
    }
    if(c.mode==='priority') {
      check(before.steps[0]?.name==='Incident Created' && before.steps[0].kind==='trigger','condition');
      // A pre-existing terminal or loop could prevent the common tail from running.
      check(!before.steps.some(s=>['end_flow','for_each','loop','do_until','parallel','error_handler'].includes(s.kind)),'unsupported_plan');
      const condition={field:'priority',operator:'equals',value:String(c.priority)};
      return [{key:'All',operations},{key:'Priority',priority:c.priority,operations:[
        {type:'insert_branch',ref,logic:'if',condition},...operations.map(op=>({...op,parent:ref}))]}];
    }
    const base=simulate(before,message).after;
    const {byId,children}=tree(base.steps),branch=byId.get(c.branch);
    check(branch && ['if','else_if','else'].includes(branch.kind) && branch.parent===null,'branch');
    const body=children.get(branch.id),roots=children.get(null);
    const next=roots.slice(roots.indexOf(branch)+1).find(s=>!['else_if','else'].includes(s.kind));
    check(body.length && body.every(s=>s.kind==='action') && next?.kind==='action','unsupported_plan');
    return [{key:'Continue',next:next.name,operations},{key:'Stop',next:next.name,operations:[
      ...operations,{type:'insert',kind:'end_flow',ref,parent:branch.id}]}];
  }
  // Ignore agent-chosen temporary names, preserve the identity of existing steps.
  function signature(before,after) {
    const original=new Set(before.steps.map(s=>s.id));
    const order=new Map(after.steps.map((s,i)=>[s.id,i]));
    const canonical=v=>core.binding(v)?{source:order.get(v.source),output:v.output}:
      core.predicate(v)?(v.all?{all:v.all.map(canonical)}:{...v,value:canonical(v.value)}):v;
    return JSON.stringify(after.steps.map(s=>[original.has(s.id)?s.id:null,s.kind,s.name,
      order.get(s.parent),s.condition?.field,order.get(s.condition?.source),s.condition?.output,s.condition?.operator,s.condition?.value,
      s.action_ref,Object.entries(s.inputs).map(([k,v])=>[k,canonical(v)]).sort(([a],[b])=>a.localeCompare(b)),s.annotation]));
  }
  function comparePlans(before,message,compile) {
    const seen=new Set();
    const routes=expand(before,message).map(option=>{
      const {operations}=option;
      const result=simulate(before,{revision:message.revision,operations});
      const {commands}=compile(before,operations);
      const shape=signature(before,result.after);
      check(!seen.has(shape),'duplicate_route');seen.add(shape);
      const changed=new Set(result.diff.map(d=>d.id));
      const moves=commands.filter(c=>c.move).length;
      const ends=commands.filter(c=>c.kind==='end_flow').length;
      return {...option,changed:[...changed],steps:result.after.steps.length,
        moves,ends,writes:commands.length,preview:[previewRows(before,changed),previewRows(result.after,changed)]};
    });
    // One fewer editor operation is not a reason to run on every incident.
    if(['priority','outcome'].includes(message.comparison?.mode)) return {routes,recommended:2,reason:'scope'};
    // Prefer preserving subsequent steps, then existing placements, then fewer writes.
    const sorted=[...routes].sort((a,b)=>a.ends-b.ends || a.moves-b.moves || a.writes-b.writes);
    const [first,second]=sorted;
    const reason=second && ['ends','moves','writes'].find(k=>first[k]!==second[k]);
    return {routes,...reason?{recommended:routes.indexOf(first)+1,reason}:{}};
  }
  function routeSummary({routes,recommended,reason}) {
    const {changed,steps}=routes[0];
    return {valid:true,executable:true,changed,steps,
      routes:routes.map(({steps,writes,moves,ends})=>({steps,writes,moves,ends})),
      ...reason?{recommended,reason}:{}};
  }
  function selectRoute(plan,index) {
    check(Number.isInteger(index) && plan.routes?.[index] && index>=0,'missing_target');
    const {operations,preview}=plan.routes[index];
    const refs=new Set(operations.map(op=>op.action_ref).filter(Boolean));
    const before={...plan.before};
    if(before.catalog) before.catalog=Object.fromEntries(Object.entries(before.catalog).filter(([ref])=>refs.has(ref)));
    return {operation:'core',session:plan.session,before,operations,preview,selected:index+1};
  }
  Object.assign(core,{batches,comparePlans,routeSummary,selectRoute});
})(globalThis.flokyCore);
