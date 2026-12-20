// Path feasibility after the trigger fires, not a prediction of external actions.
// Never use captions, Codex text, or the absence of an execution as evidence.
globalThis.flokyMapPaths=(()=>{
  const {matches,MAY,NO}=globalThis.flokyReviewPaths;
  const guard=n=>n.type==='if'||n.type==='elseif';
  const until=n=>n.type==='loop' && n.studioType==='DOUNTIL';
  function prepare(n,row){
    if(n.assignment && !row.partial && row.inputs.length){
      n.writes=row.inputs.map(i=>({name:i.name,value:i.boolean,
        ref:i.type==='boolean'&&i.direct&&i.refs.length===1?i.refs[0]:undefined}));
    }
    if((!guard(n)&&!until(n)) || row.partial || n.condition?.length)return;
    const inputs=row.inputs.filter(i=>i.name==='condition');
    if(inputs.length!==1)return;
    const input=inputs[0];
    if(input.tests?.length)n.expression=input.tests;
    else if(input.mapTests?.length)n.expression=input.mapTests;
  }

  // A state contains the constraints on one set of producer outputs. Each
  // assignment captures the source at that point, even if it is overwritten later.
  function constrain(state,ref,t,yes){
    if(!ref || !['=','!=','>','<','>=','<='].includes(t.op))return {...state,unknown:true};
    const v=t.value,op=yes?t.op:({'=':'!=','!=':'=','>':'<=','<':'>=','>=':'<','<=':'>'})[t.op];
    if(typeof v!=='number' && !['=','!='].includes(op))return {...state,unknown:true};
    if(typeof ref.value==='boolean'){
      if(typeof v!=='boolean')return {...state,unknown:true};
      return (ref.value===v)===(op==='=')?state:null;
    }
    const bool=typeof v==='boolean',num=Number.isSafeInteger(v);
    const typed=bool?['boolean','truefalse'].includes(t.type)||ref.boolean:
      num?['integer','long'].includes(t.type):typeof v==='string'&&t.choices?.includes(v);
    if(!typed)return {...state,unknown:true};
    const old=state.values.get(ref.key);
    if(old && old.type!==typeof v)return {...state,unknown:true};
    const d=old?{...old}:{type:typeof v,min:-Infinity,max:Infinity,excluded:new Set(),
      options:bool?[true,false]:num?null:t.choices};
    if(op==='=') {
      if(d.exact!==undefined && d.exact!==v)return null;
      d.exact=v;
    }else if(op==='!=')d.excluded=new Set([...d.excluded,v]);
    else if(op==='>'||op==='>=')d.min=Math.max(d.min,v+(op==='>'?1:0));
    else d.max=Math.min(d.max,v-(op==='<'?1:0));
    const fits=x=>!d.excluded.has(x) && (d.exact===undefined||x===d.exact) &&
      (!num||x>=d.min&&x<=d.max);
    if(d.options){
      if(!d.options.some(fits))return null;
    }else if(d.exact!==undefined){
      if(!fits(d.exact))return null;
    }else{
      const removed=[...d.excluded].filter(x=>x>=d.min&&x<=d.max).length;
      if(d.max-d.min+1<=removed)return null;
    }
    return {...state,values:new Map(state.values).set(ref.key,d)};
  }

  // Encoded conditions are ORs of condition sets. A set is an AND of
  // clauses, each containing its own ^OR alternatives. Negate the whole
  // expression on a false edge (including Else If fall-through).
  function evaluate(terms,states,resolve,want){
    const groups=[];
    if(!terms?.length||terms.length>24)return states.map(s=>({...s,unknown:true}));
    for(const [i,t] of terms.entries()){
      if(i && !['^NQ','^OR','^'].includes(t.join))return states.map(s=>({...s,unknown:true}));
      if(!i || t.join==='^NQ')groups.push([]);
      const group=groups.at(-1);
      if(!group.length || t.join!=='^OR')group.push([]);
      group.at(-1).push({t,ref:resolve(t)});
    }
    let budget=512;
    function visit(list,input,depth){
      if(!input.length)return [];
      // At an AND, require all children for true, any one for false.
      // At an OR, require any child for true, all children for false.
      const requireAll=depth===1?want:!want;
      if(depth<3 && requireAll){
        for(const child of list)input=visit(child,input,depth+1);
        return input;
      }
      if(depth===3){
        budget-=input.length;
        if(budget<0)throw Error('limit');
        return input.map(s=>constrain(s,list.ref,list.t,want)).filter(Boolean);
      }
      const result=[];
      for(const child of list){
        result.push(...visit(child,input,depth+1));
        if(result.length>48)throw Error('limit');
      }
      return result;
    }
    try{return visit(groups,states,0);}
    catch(e){if(e.message!=='limit')throw e;return states.map(s=>({...s,unknown:true}));}
  }
  function sample(map){
    const {flow,byId,out}=map;
    const tests=[...(flow.trigger?.filter||[]),...flow.nodes.flatMap(n=>n.condition||[])];
    let facts;
    try{
      facts=globalThis.flokyContract.scenarios([],tests.map(t=>t.field),
        tests.filter(t=>globalThis.flokyContract.capabilities.fields[t.field]===null && Number.isSafeInteger(t.value)).map(t=>t.value));
    }catch{facts=[{}];}
    const routes=[],seen=new Set(),limit=Math.min(512,Math.max(1,Math.floor(50000/(flow.nodes.length||1))));
    const approvals=flow.nodes.filter(n=>n.action==='ask_for_approval');
    const count=Math.min(facts.length,limit);
    const queue=Array.from({length:count},(_,i)=>({
      f:facts[Math.floor(i*facts.length/count)],prefix:[],seed:i
    }));
    const blocked=new Set(),repeat=new Set();
    let bounded=facts.length>limit;
    for(let pass=0;pass<queue.length;pass++){
      const {f,prefix,seed,mirror=false}=queue[pass];
      const start=flow.trigger?.filter===undefined?1:matches(flow.trigger.filter,f);
      if(start===NO)continue;
      const frames=[],visited=new Set(),vars=new Map(),choices=[],unknown=new Set(),runtime=new Set();
      let states=[{values:new Map(),unknown:false}],id=out.get(null)?.[0]?.to,invalid=false;
      if(!map.screenOnly && (start===MAY || !flow.trigger || flow.trigger.partial))unknown.add(0);
      function check(n,want){
        // Remember which comparison first made each alternative uncertain.
        for(const term of n.expression||[]){
          const step=resolve(term)?.runtime;
          if(step)runtime.add(step);
        }
        return evaluate(n.expression,states,resolve,want).map(s=>
          s.unknown && !s.at?{...s,at:n.stepNumber}:s);
      }
      const resolve=t=>{
        if(t.source==='trigger' && t.output && !byId.has(t.source))
          return {key:JSON.stringify([t.source,t.output])};
        if(t.source==='flow_variable'&&!byId.has(t.source))return vars.get(t.output);
        if(!visited.has(t.source)||!['action','subflow'].includes(byId.get(t.source)?.type))return;
        return {key:JSON.stringify([t.source,t.output])};
      };
      function pick(options){
        const i=choices.length;
        // Once the seed's high bits run out, always picking the first arm
        // biases deep decisions. Explore the opposite suffix on alternate
        // prefixes, still checking each choice against its local constraints.
        const offset=Math.floor(seed/2**i)%options.length;
        const selected=prefix[i]??options[mirror?options.length-1-offset:offset];
        if(i>=prefix.length)for(const option of options){
          if(option===selected)continue;
          if(queue.length>=limit){bounded=true;break;}
          queue.push({f,prefix:[...choices,option],seed,mirror:!mirror});
        }
        choices.push(selected);
        return selected;
      }
      const choose=()=>pick([true,false]);
      const joins=new Set();
      const lanes=[];
      while(id){
        // A single-lane preview cannot establish that every sibling joined.
        if(joins.has(id))break;
        const n=byId.get(id),edges=out.get(id)||[];
        if(!n){unknown.add(0);break;}
        if(visited.has(id)){
          if(n.type!=='loop'){unknown.add(n.stepNumber);break;}
          if(until(n)){
            const known=!n.partial && n.condition?.length && !n.condition.some(t=>t.field==='approval_state');
            const result=known?matches(n.condition,f):MAY;
            const exit=result===MAY?check(n,true):result===NO?[]:states;
            if(!exit.length){repeat.add(n.stepNumber);invalid=true;break;}
            states=exit;
          }else {unknown.add(n.stepNumber);vars.clear();}
          id=edges.find(e=>e.kind==='exit')?.to;
          continue;
        }
        let assumed=false,edge=edges[0],taken;
        if(guard(n)){
          const missing=n.condition?.some(t=>t.field==='approval_state'&&
            (approvals.length!==1||!visited.has(t.source)));
          if(n.condition?.length && !n.partial && !missing){
            const v=matches(n.condition,f);
            assumed=v===MAY;taken=assumed?choose():!!v;
          }else{
            const yes=check(n,true),no=check(n,false);
            if(!yes.length||!no.length)blocked.add(n.stepNumber);
            taken=yes.length&&no.length?choose():!!yes.length;
            states=taken?yes:no;
            if(!states.length){invalid=true;break;}
            assumed=states.every(s=>s.unknown && s.at===n.stepNumber);
          }
          edge=edges.find(e=>e.kind===(taken?'true':'false'));
        }else if(n.type==='loop'){
          taken=until(n)||choose();
          assumed=!until(n);
          edge=edges.find(e=>e.kind===(taken?'iteration':'exit'));
        }else if(n.assignment){
          if(!n.writes?.length || new Set(n.writes.map(i=>i.name)).size!==n.writes.length){
            vars.clear();assumed=true;
          }else{
            const writes=n.writes.map(i=>{
              const from=i.ref&&resolve(i.ref);
              return [i.name,typeof i.value==='boolean'?{value:i.value,writer:n.stepNumber}:
                i.runtime?{key:JSON.stringify([n.id,i.name]),boolean:true,runtime:n.stepNumber,writer:n.stepNumber}:
                from?{...from,boolean:true,writer:n.stepNumber}:undefined];
            });
            for(const [key,value] of writes)vars.set(key,value);
          }
        }else if(n.type==='parallel'){
          assumed=true;
          vars.clear();
          const forks=edges.filter(e=>e.kind==='fork'),join=edges.find(e=>e.kind==='join');
          if(forks.length && forks.every(e=>byId.get(e.to)?.laneStart)){
            edge=pick(forks);
            lanes.push(byId.get(edge.to).stepNumber);
            if(join?.to)joins.add(join.to);
          }else edge=join;
        }else if(n.laneStart){
          edge=edges.find(e=>e.to===n.laneStart);
        }else if(n.type==='logic'||n.type==='subflow'){
          assumed=true;
          if(n.type==='logic')edge=null;
        }
        if(assumed)unknown.add(n.stepNumber);
        const writers=guard(n)?[...new Set((n.expression||[]).map(t=>resolve(t)?.writer).filter(Boolean))]:[];
        frames.push({n,taken,assumed,writers});
        visited.add(id);id=edge?.to;
      }
      if(invalid || !frames.length)continue;
      const key=frames.map(x=>x.n.stepNumber+(x.taken===undefined?'':x.taken?'T':'F')).join(',');
      if(seen.has(key))continue;
      const last=frames.at(-1).n;
      seen.add(key);
      if(states.every(s=>s.unknown))for(const s of states)unknown.add(s.at);
      const uncertain=unknown.size>0;
      routes.push({facts:f,frames,lanes,uncertain:uncertain||!!runtime.size,runtime:[...runtime],unknown:[...unknown],
        truncated:joins.has(id)||last.type==='logic'&&!last.assignment});
    }
    const cap=24;
    map.bounds={blocked:[...blocked],repeat:[...repeat],bounded:bounded||routes.length>cap};
    routes.sort((a,b)=>Number(a.uncertain)-Number(b.uncertain));
    if(routes.length<=cap)return routes;
    // Only rank traces that survived local constraints. Preserve confirmed
    // paths first and spend the display budget on distinct edges and exits.
    const candidates=routes.map(route=>({route,keys:route.frames.map(({n,taken},i)=>
      JSON.stringify([n.id,taken,route.frames[i+1]?.n.id]))}));
    const covered=new Set(),selected=[];
    while(selected.length<cap){
      const uncertain=candidates[0].route.uncertain;
      let best=0,score=-1;
      for(const [i,c] of candidates.entries()){
        if(c.route.uncertain!==uncertain)break;
        let gain=0;
        for(const key of c.keys)if(!covered.has(key))gain++;
        if(gain>score){score=gain;best=i;}
      }
      const [chosen]=candidates.splice(best,1);
      selected.push(chosen.route);
      for(const key of chosen.keys)covered.add(key);
    }
    return selected;
  }
  return {prepare,sample};
})();
