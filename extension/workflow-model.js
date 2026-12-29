// Bounded symbolic execution over a sanitized saved definition. No API calls or scripts.
// A path is a possible sequence of action attempts. External success is never inferred.
globalThis.flokyWorkflowModel=(()=>{
  const field=(s,k)=>s?.inputs.find(i=>i.key===k);
  const value=(s,k)=>field(s,k)?.value;
  const direct=(s,k)=>{const f=field(s,k);return f?.direct&&f.refs.length===1?f.refs[0]:null;};
  const is=(ref,from,...names)=>ref && ref.from===from && names.includes(ref.output);
  // Bind by the data pill path. Ambiguous or indirect inputs cannot prove identity.
  const directRefs=s=>s.inputs.filter(i=>i.direct&&!i.missing&&i.refs.length===1).map(i=>i.refs[0]);
  const alias=r=>r.from==='forEach'&&/^[a-zA-Z_]\w{0,79}\.sys_id$/.test(r.output);
  const branches=new Set(['IF','ELSEIF','ELSE']);
  const localFacts=new Set(['second','completed','canary','preFailed','executionFailed','executedOK','postFailed','clusterFailed']);
  const status=(fail,unknown)=>fail?'FAIL':unknown?'INCONCLUSIVE':'PASS';
  function bind(p) {
    if(!p?.table || !/^(?:x_|u_)[a-z0-9_]{2,78}$/.test(p.table)||!p.steps.length||p.steps.length>300)throw Error('verifyBudget');
    const root={children:[]},by=new Map([[0,root]]),limits=new Set(),bindings=[];
    let loop;
    for(const s of p.steps) {
      const parent=by.get(s.parent);
      if(!parent || by.has(s.n)|| !Number.isInteger(s.n)||s.n<1||s.n>9999||s.inputs.length>100)throw Error('invalidRequirement');
      const node={...s,children:[],outputs:new Map(),inside:parent.logic==='FOREACH'?parent.n:parent.inside};
      node.logic=['action','subflow'].includes(s.kind)?'':s.logic;
      if(node.logic==='FOREACH'){
        if(loop)throw Error('verifyBudget');
        loop=node;
      }
      if(s.parent && !branches.has(parent.logic)&&parent.logic!=='FOREACH')throw Error('invalidRequirement');
      if(['ELSE','ELSEIF'].includes(node.logic)&&!['IF','ELSEIF'].includes(parent.children.at(-1)?.logic))throw Error('invalidRequirement');
      by.set(s.n,node);parent.children.push(node);
    }
    const nodes=[...by.values()].slice(1);
    for(const s of nodes) {
      const cond=field(s,'condition');
      if(!['IF','ELSEIF'].includes(s.logic))continue;
      if(!cond?.tests?.length||cond.tests.length!==cond.refs.length||s.partial){s.unknown=true;continue;}
      s.checks=cond.refs.map(({from,output},j)=>{
        const op=cond.tests[j],src=by.get(from);
        const bool=/^!?=(true|false)$/.test(op);
        const valid=from==='variable'?output==='loop_failed'&&bool:
          src?.logic==='FOREACH'?s.inside===from&&output==='item.is_canary'&&bool:
          src && src.n<s.n && (!src.inside||s.inside===src.inside) &&
          (bool && cond.types?.[j]==='boolean' || src.effect==='approval' && output==='approval_state' && /^!?=approved$/.test(op));
        if(!valid)s.unknown=true;
        else if(src && src.logic!=='FOREACH')src.outputs.set(output,bool?'boolean':'approval');
        return {from,output,op};
      });
    }
    const request=s=>value(s,'table_name')===p.table||value(s,'table')===p.table;
    const equality=s=>{
      const fields=s?.inputs.filter(i=>i.key==='conditions')||[];
      const f=fields[0];
      return fields.length===1&&!s.partial&&f.refs.length===1&&!f.missing&&
        typeof f.eq==='string'&&/^[a-z][a-z0-9_]{0,79}$/.test(f.eq)?f:null;
    };
    const current=ref=>is(ref,'trigger','current','current.sys_id');
    const requests=new Set(nodes.filter(s=>s.effect==='lookup'&&request(s)&&
      equality(s)?.eq==='sys_id'&&current(equality(s).refs[0])).map(s=>s.n));
    const linked=(ref,n)=>current(ref)||ref&&ref.from<n&&requests.has(ref.from)&&['Record','Record.sys_id'].includes(ref.output);
    const list=by.get(direct(loop,'items')?.from);
    const boundList=list?.effect==='lookup' && direct(loop,'items')?.output==='Records' && list.n<loop.n;
    const listFilter=equality(list);
    // This establishes a direct filter on the trigger ID, not a dictionary relationship.
    const matching=boundList && listFilter && !listFilter.eq.startsWith('sys_') &&
      linked(listFilter.refs[0],list.n) && value(list,'table') && value(list,'table')!==p.table;
    for(const s of nodes){
      const refs=directRefs(s),items=refs.filter(r=>is(r,s.inside,'item.sys_id','item')||alias(r));
      const op=value(s,'operation'),gate=value(s,'gate_type'),ref=direct(s,'record');
      if(s.effect==='lookup')s.role=requests.has(s.n)?'lookupSame':s===list?'listWork':'lookup';
      else if(s.effect==='update'){
        if(request(s)&&linked(ref,s.n))s.role='requestUpdate';
        else if(boundList && s.inside && value(s,'table_name')===value(list,'table') &&
            is(ref,loop.n,'item','item.sys_id') && ['state=completed','state=complete'].includes(value(s,'values')))s.role='completeNode';
        else {s.unknownUpdate=request(s)||!value(s,'table_name')&&!value(s,'table');limits.add('update #'+s.n);}
      } else if(s.effect==='approval'&&linked(ref,s.n)&&request(s))s.role='approval';
      else if(s.effect==='log')s.role='log';
      else if(['acquire','release'].includes(op)&&field(s,'lock_sys_id')&&s.def&&s.kind==='action')s.role=op;
      else if(s.kind==='subflow'&&s.outputs.has('all_compatible'))s.role='compatibility';
      else if(s.kind==='subflow'&&s.outputs.has('verification_passed'))s.role='verify';
      else if(s.inside&&s.kind==='subflow'&&s.outputs.has('gate_passed')&&['pre_node','post_node'].includes(gate))
        s.role=gate==='pre_node'?'preGate':'postGate';
      else if(s.inside&&s.kind==='subflow'&&s.outputs.has('success')&&items.length&&
        (field(s,'lock_sys_id')||refs.some(r=>linked(r,s.n))))s.role='executeNode';
      else if(s.inside&&s.kind==='action'&&s.outputs.has('passed')&&['cluster','cluster_level'].includes(gate))s.role='clusterGate';
      if(['preGate','postGate','executeNode'].includes(s.role)&&(items.length!==1||alias(items[0]))){
        s.unbound=true;limits.add('item binding #'+s.n);
      }
      if(['acquire','release','compatibility','verify','preGate','postGate','executeNode','clusterGate'].includes(s.role)
        && refs.filter(r=>linked(r,s.n)).length!==1){s.badRequest=true;limits.add('request binding #'+s.n);}
      if(s.partial)limits.add('partial #'+s.n);
      if(s.role)bindings.push({step:s.n,role:s.role});
    }
    return {root,by,nodes,loop,list,matching,boundList,limits,bindings};
  }
  function simulate(p,{maxItems=3}={}){
    if(!Number.isInteger(maxItems)||maxItems<1||maxItems>3)throw Error('verifyBudget');
    const {root,by,nodes,loop,list,matching,boundList,limits,bindings}=bind(p);
    const traces=[],queue=[[]];
    const maxResults=field(list,'max_results')?.limit??null;
    const checksCanary=!!loop&&nodes.some(s=>!s.unknown&&s.checks?.some(c=>
      c.from===loop.n&&c.output==='item.is_canary'));
    const bound=maxResults>0?Math.min(maxResults,maxItems):maxItems;
    let visits=0,unknown=0;
    function run(seed){
      const facts=new Set(),items=[],out=new Map(),events=[],path=[],locks=new Map(),lockOps=[],uncertain=new Set();
      let cursor=0,index=0,count,failed=false,steps=0;
      const choose=n=>{
        if(cursor>=seed.length)throw {branches:n};
        return seed[cursor++];
      };
      const key=(n,name)=>n+'.'+(by.get(n)?.inside?index:0)+'.'+name;
      const add=(name,n,extra={})=>events.push({name,n,index,...extra});
      const signal=name=>(index?items[index-1]:facts).add(name);
      const test=c=>{
        const x=c.from==='variable'?failed:c.from===loop?.n&&c.output==='item.is_canary'?
          items[index-1]?.has('canary'):out.get(key(c.from,c.output));
        if(x===undefined)throw Error('unknown');
        return c.op.startsWith('!=')?String(x)!==c.op.slice(2):String(x)===c.op.slice(1);
      };
      function block(children){
        let taken=false;
        for(const s of children){
          if(++steps>1200||++visits>350000)throw Error('verifyBudget');
          const n=s.n,code=s.logic,role=s.role;
          if(['ELSE','ELSEIF'].includes(code)&&taken)continue;
          path.push(n);add('step'+n,n);
          if(branches.has(code)){
            if(s.unknown)throw Error('unknown');
            taken=code==='ELSE'||s.checks.every(test);
            if(taken){const result=block(s.children);if(result)return result;}
            continue;
          }
          if(code==='END'){add('end',n);return 'end';}
          if(code==='BREAK'){
            if(!index)throw Error('unknown');
            add('breakLoop',n);return 'break';
          }
          if(code==='SETFLOWVARIABLES'){
            const v=value(s,'loop_failed');
            if(v==null||s.partial||!s.assignment)throw Error('unknown');
            failed=[true,'1','true'].includes(v);
            if(failed)add('setFailed',n);
            continue;
          }
          if(code==='FOREACH'){
            if(!boundList||count===undefined||s.partial)throw Error('unknown');
            let visited=0;
            for(let j=1;j<=count;j++){
              index=j;visited++;
              const item=new Set();items.push(item);
              if(j===2)item.add('second');
              if(checksCanary&&choose(2))item.add('canary');
              const result=block(s.children);
              index=0;
              if(result==='end')return result;
              if(result==='break')break;
            }
            if(visited===count)add('eachOnce',n);
            if(nodes.some(x=>x.inside===n&&x.role==='executeNode') &&
               items.every((_,i)=>events.filter(e=>e.index===i+1&&e.name==='executeNode').length<=1))add('serial',n);
            continue;
          }
          if(code||!['action','subflow'].includes(s.kind))throw Error('unknown');
          if(s.unknownUpdate)uncertain.add('state');
          if(s.badRequest)uncertain.add('request');
          if((s.partial&&role!=='approval')||s.inputs.some(i=>i.missing))uncertain.add('partial');
          for(const [name,type] of s.outputs){
            const x=choose(2)===1;
            out.set(key(n,name),type==='approval'?(x?'approved':'other'):x);
            if(type==='boolean')signal('step'+n+'.'+name+'='+x);
          }
          const output=name=>out.get(key(n,name));
          if(role)add(role,n);
          if(role==='listWork'){
            count=choose(bound+1);facts.add(count?'nonempty':'empty');
            if(matching)add('listMatching',n);
          }
          if(role==='compatibility'){
            signal(output('all_compatible')?'compatible':'incompatible');
            if(output('all_compatible'))add('compatibilityOK',n);
          }
          if(role==='approval'&&s.outputs.has('approval_state')){
            const ok=output('approval_state')==='approved';
            signal(ok?'approved':'notApproved');
            if(ok)add('approvalOK',n);
          }
          if(role==='acquire'){
            signal('acquiring');
            const ok=output('success');
            if(ok==null){uncertain.add('lock');continue;}
            signal(ok?'lockAcquired':'lockFailed');
            locks.set(n,ok?'held':'unavailable');
            lockOps.push({step:n,source:n,state:locks.get(n)});
          }
          if(role==='release'){
            const lock=direct(s,'lock_sys_id'),owner=by.get(lock?.from);
            const valid=owner?.role==='acquire'&&owner.def===s.def&&lock.output==='lock_sys_id'&&locks.has(lock.from);
            if(!valid){uncertain.add('lock');limits.add('lock_sys_id #'+n);}
            const state=valid?locks.get(lock.from):'unknown';
            events.at(-1).lock=valid?lock.from:null;
            lockOps.push({step:n,source:valid?lock.from:null,state:state==='held'?'releaseRequested':state==='releaseRequested'?'duplicateRelease':state});
            if(valid&&state==='held')locks.set(lock.from,'releaseRequested');
          }
          if(role==='executeNode'){
            const lock=direct(s,'lock_sys_id');
            if((lock||locks.size) && (!lock || lock.output!=='lock_sys_id'||locks.get(lock.from)!=='held'))uncertain.add('lock');
          }
          const gate={preGate:['gate_passed','preFailed'],executeNode:['success','executionFailed'],
            postGate:['gate_passed','postFailed'],clusterGate:['passed','clusterFailed']}[role];
          if(gate){
            if(output(gate[0])===false){signal(gate[1]);facts.add('loopFailed');}
            else if(role==='executeNode')signal('executedOK');
          }
          if(role==='completeNode')signal('completed');
          if(role==='log'){
            const level=value(s,'log_level');
            if(level==='error')add('error',n);
            if(['warn','warning'].includes(level))add('warn',n);
            if(field(s,'log_message')?.canary)add('observe',n);
          }
          if(role==='verify'){
            const passed=output('verification_passed'),permitted=output('can_close');
            signal(passed?'verified':'verifyFailed');
            if(passed)add('verificationOK',n);
            if(permitted!==undefined){
              signal(permitted?'canClose':'cannotClose');
              if(permitted)add('closureAllowed',n);
              if(passed&&!permitted)signal('manualPending');
            }
          }
          if(role==='requestUpdate'){
            if(value(s,'values')==='state=closed'){signal('closing');add('close',n);}
            if(!value(s,'values')){uncertain.add('state');limits.add('state #'+n);}
          }
        }
      }
      if(p.approved&&p.event==='updated'&&!p.partial)add('approvedUpdateOnly',0);
      block(root.children);
      return {facts,items,events,path,lockOps,uncertain,count};
    }
    while(queue.length){
      if(traces.length+queue.length+unknown>2048)throw Error('verifyBudget');
      const seed=queue.pop();
      try{traces.push(run(seed));}
      catch(e){
        if(e.branches){for(let k=e.branches-1;k>=0;k--)queue.push([...seed,k]);}
        else if(e.message==='unknown')unknown++;
        else throw e;
      }
    }
    const unresolved=nodes.filter(s=>s.unbound).map(s=>s.n);
    return {traces,unknown,limits:[...limits],bindings,unresolved,maxItems,partial:p.partial,
      maxResults,table:p.table};
  }
  function evaluate(model,proposal){
    const ir=globalThis.flokyContract.parseWorkflow(JSON.stringify(proposal));
    if(ir.status!=='ready')return {verdict:'INCONCLUSIVE',rules:[],notes:ir.notes};
    const seen=new Set(model.traces.flatMap(t=>t.events.map(e=>e.name)));
    const results=ir.rules.map(rule=>{
      const {ordered,when,never,once,atMostOnce,scope}=rule;
      const targets=[...ordered,...never,...once,...atMostOnce];
      const isLocal=scope!=='flow'||when.some(x=>localFacts.has(x)||model.traces.some(t=>t.items.some(set=>set.has(x))));
      const reasons=new Set();
      if([...never,...atMostOnce].some(x=>/^step\d+$/.test(x)&&!seen.has(x)))reasons.add('noWitness');
      if(model.unknown||model.partial)reasons.add('incomplete');
      if(model.unresolved.length && [...when,...targets].some(x=>['preFailed','executionFailed','postFailed','executedOK','preGate','executeNode','postGate','serial'].includes(x)))
        reasons.add('nodeBinding');
      let checked=0,failures=0,example,proof;
      for(const t of model.traces){
        const anchors=isLocal?t.items:[new Set()];
        for(const [j,item] of anchors.entries()){
          if(!when.every(x=>item.has(x)||t.facts.has(x)))continue;
          let events=t.events;
          if(scope==='item')events=events.filter(e=>e.index===j+1);
          if(scope==='later')events=events.filter(e=>e.index>j+1);
          if(when.includes('manualPending')){
            const start=events.findIndex(e=>e.name==='verify');
            const stop=events.findIndex((e,i)=>i>start&&e.name==='approvalOK');
            events=events.slice(start+1,stop<0?undefined:stop);
          }
          if(t.uncertain.has('request')||t.uncertain.has('partial'))reasons.add('incomplete');
          if(t.uncertain.has('lock')&&targets.some(x=>['release','acquire','executeNode'].includes(x)))reasons.add('lock');
          if(t.uncertain.has('state')&&targets.some(x=>['close','requestUpdate'].includes(x)))reasons.add('state');
          if(model.maxResults>0 && targets.includes('listMatching') && t.count!==undefined)reasons.add('truncated');
          checked++;
          // A preceding log cannot respond to a subsequent failure.
          const cause=when.includes('verifyFailed')?'verify':when.includes('lockFailed')?'acquire':
            when.includes('incompatible')?'compatibility':when.includes('notApproved')?'approval':null;
          const after=cause?events.findLastIndex(e=>e.name===cause)+1:0;
          const relevant=(e,i,name)=>e.name===name && (!['log','error','warn'].includes(name)||i>=after);
          let offset=0,why='';
          for(const name of ordered){
            const hit=events.findIndex((e,i)=>i>=offset&&relevant(e,i,name));
            if(hit<0){why='missing/order '+name;break;}
            if(['close','acquire'].includes(name)&&events.slice(0,offset).some(e=>e.name===name)){
              why='forbidden '+name;break;
            }
            offset=hit+1;
          }
          for(const name of never)if(events.some(e=>e.name===name))why='forbidden '+name;
          for(const name of once)if(events.filter((e,i)=>relevant(e,i,name)).length!==1)why='count '+name;
          for(const name of atMostOnce){
            const matches=events.filter(e=>e.name===name);
            if(name==='release'?new Set(matches.map(e=>e.lock)).size<matches.length:matches.length>1)why='duplicate '+name;
          }
          const evidence=()=>({path:t.path,steps:[...new Set(events.filter(e=>targets.includes(e.name)).map(e=>e.n))],
            count:t.count,item:isLocal?j+1:undefined,signals:[...t.facts,...item],locks:t.lockOps,why});
          if(why){failures++;if(!example||example.path.length>t.path.length)example=evidence();}
          else proof??=evidence();
        }
      }
      if(!checked)reasons.add('noWitness');
      const verdict=status(failures&&!reasons.has('incomplete')&&!reasons.has('state')&&!reasons.has('lock'),reasons.size);
      return {verdict,checked,failures,reasons:[...reasons],evidence:example||proof};
    });
    return {verdict:status(results.some(r=>r.verdict==='FAIL'),results.some(r=>r.verdict==='INCONCLUSIVE')),rules:results,
      maxItems:model.maxItems,traces:model.traces.length,unknown:model.unknown,limits:model.limits,unresolved:model.unresolved,maxResults:model.maxResults};
  }
  // A named item in an imported definition is not a verified Studio instance ID.
  // Offer a separate, explicitly hypothetical path check, never a silent substitution.
  function assumeCurrentItem(source){
    const loops=source.steps.filter(s=>s.logic==='FOREACH');
    if(loops.length!==1||direct(loops[0],'items')?.output!=='Records')return null;
    const copy=structuredClone(source),by=new Map(copy.steps.map(s=>[s.n,s]));
    let changed=false;
    for(const s of copy.steps){
      if(s.kind!=='subflow')continue;
      const candidates=directRefs(s).filter(r=>alias(r)||is(r,loops[0].n,'item','item.sys_id'));
      if(candidates.length!==1||!alias(candidates[0]))continue;
      const ref=candidates[0];
      let parent=by.get(s.parent);
      for(let n=0;parent&&parent.n!==loops[0].n&&n<copy.steps.length;n++)parent=by.get(parent.parent);
      if(parent?.n!==loops[0].n)continue;
      ref.from=parent.n;ref.output='item.sys_id';changed=true;
    }
    return changed?copy:null;
  }
  return {simulate,evaluate,assumeCurrentItem};
})();
