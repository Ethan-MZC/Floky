// Saved structure is authoritative. Scenarios are illustrative, never execution evidence.
globalThis.flokyFlowMap=(()=>{
  const guard=n=>n.type==='if'||n.type==='elseif';
  const branches=n=>guard(n)||n.type==='else';
  function build(report) {
    const flow=globalThis.flokyVerification.flowIR(report);
    const byId=new Map(),out=new Map(),blocks=[];
    const add=(n,b)=>{b.nodes.push(n);n.block=b.index;};
    for(const edge of flow.edges) {
      if(!out.has(edge.from))out.set(edge.from,[]);
      out.get(edge.from).push(edge);
    }
    // Keep complete sibling chains and their descendants indivisible when collapsed.
    let last;
    for(const n of flow.nodes) {
      const parent=byId.get(n.parentId);
      const row=report.rows.get(n.id);
      n.depth=parent?parent.depth+1:0;
      n.label=row.step.name;
      // The reader verifies the saved SET_FLOW_VARIABLES definition. A variable
      // may be unknown while the single outgoing control edge is still known.
      n.assignment=n.type==='logic' && row.assignment===true && out.get(n.id)?.length===1;
      // The composite order has already been matched to the parent and
      // grandparent by analyzeMap. Never infer a lane from a caption.
      if(row.laneOrder && parent?.type==='logic' && parent.stepNumber===row.laneOrder &&
         byId.get(parent.parentId)?.type==='parallel')parent.laneStart=n.id;
      globalThis.flokyMapPaths.prepare(n,row);
      n.decision=decision(n,byId);
      if(n.type==='action'&&!n.action)n.hint=actionHints.find(([pattern])=>pattern.test(n.label))?.[1];
      byId.set(n.id,n);
      if(parent){add(n,blocks[parent.block]);continue;}
      const prev=blocks.at(-1);
      const attach=last && (['elseif','else'].includes(n.type)&&guard(last) ||
        n.type==='if' && (n.condition?.some(t=>t.source===last.id)||
          row.inputs.some(i=>i.name==='condition'&&i.refs.some(r=>r.source===last.id))));
      if(!attach)blocks.push({index:blocks.length,nodes:[]});
      add(n,attach?prev:blocks.at(-1));last=n;
    }
    // A single outer guard can enclose an entire workflow. Give the model
    // smaller, ordered units inside large trees without changing the CFG.
    const units=[];
    for(const block of blocks){
      if(block.nodes.length<=8){units.push(block);continue;}
      let unit;
      for(const n of block.nodes){
        if(!unit || unit.nodes.length>=8 || n.parentId!==unit.nodes[0].parentId ||
           branches(n) || n.type==='loop' || n.type==='parallel' || n.laneStart){
          unit={nodes:[]};units.push(unit);
        }
        unit.nodes.push(n);
      }
    }
    units.forEach((b,index)=>{b.index=index;for(const n of b.nodes)n.block=index;});
    const map={flow,blocks:units,byId,out,screenOnly:!!report.trigger?.screenOnly,branches:flow.nodes.filter(branches)};
    refresh(map);
    return map;
  }
  function refresh(map){
    map.routes=globalThis.flokyMapPaths.sample(map);
    contrasts(map.routes);
    // The structure layer has no write access to path constraints. Rebuild its
    // evidence after a Studio scan, including newly resolved producer links.
    const dependencies=map.flow.dependencies.slice();
    for(const n of map.flow.nodes){
      const refs=[...(n.expression||[]),...(n.writes||[]).map(w=>w.ref)];
      for(const ref of refs)if(ref&&map.byId.has(ref.source)&&ref.source!==n.id)
        dependencies.push({from:ref.source,to:n.id});
    }
    const structure=globalThis.flokyStructure.analyze({...map.flow,dependencies});
    map.structure=structure;
    map.groups=structure.groups;
  }

  // Only exact direct references can establish identity. Never compare display names.
  function lint(report,map) {
    const findings=new Map();
    for(const route of map.routes) {
      const writes=new Map();
      for(const {n,assumed} of route.frames) {
        const row=report.rows.get(n.id);
        if(assumed||n.partial||n.type==='action'&&!n.action){writes.clear();continue;}
        if(n.action!=='update_record')continue;
        const record=row.inputs.find(i=>i.name==='record');
        const state=row.inputs.find(i=>i.name==='values')?.state;
        const ref=record?.direct&&record.refs.length===1?record.refs[0]:null;
        if(!ref){writes.clear();continue;}
        const key=JSON.stringify([ref.source,ref.output]);
        const prev=writes.get(key);
        if(prev && state && prev.state!==state && prev.state.split('=')[0]===state.split('=')[0]){
          const code='mapOverwrite';
          const pair=JSON.stringify([prev.n.id,n.id]);
          if(!findings.has(pair))findings.set(pair,{code,step:n.card,source:prev.n.card,
            detail:'#'+prev.n.stepNumber+' '+prev.state+' → #'+n.stepNumber+' '+state,route});
        }
        if(state)writes.set(key,{state,n});else writes.delete(key);
      }
    }
    return [...findings.values()];
  }

  const actionHints=[
    [/^(?:global - )?send notification\b/i,'send_notification'],
    [/^(?:global - )?get catalog variables\b/i,'get_catalog_variables'],
    [/^(?:global - )?create catalog task\b/i,'create_catalog_task'],
    [/^(?:global - )?look up (?:.{1,48} )?records\b/i,'lookup_many'],
    [/^(?:global - )?wait for (?:.{1,60} )?condition\b/i,'wait_for_condition']
  ];
  function decision(n,byId,studio=false){
    if(!guard(n)||n.expression?.length!==1)return;
    const t=n.expression[0],source=byId.get(t.source)?.stepNumber;
    if(!['=','!=','>=','<=','>','<'].includes(t.op) ||
       !(source<n.stepNumber || ['trigger','flow_variable'].includes(t.source)) ||
       !(typeof t.value==='boolean'||Number.isSafeInteger(t.value)||t.valueLabel))return;
    const field=studio?t.fieldLabel:t.output;
    if(!field)return;
    return {source,field,variable:t.source==='flow_variable',op:t.op,value:t.valueLabel||t.value,studio};
  }
  // A finite lifecycle vocabulary. Only canonical categories may leave the
  // extension. Unrecognized, custom and free-form text has no projection.
  const phases=new Set(('draft submitted requested waiting_for_approval approval approved request_approved rejected '+
    'cancelled canceled triage assessment planning review authorization implementation testing scheduling '+
    'in_progress work_in_progress fulfillment awaiting_delivery delivery configuration deployment '+
    'resolution resolved verification closure closed complete completed onboarding offboarding pending').split(' '));
  function lifecycle(text){
    const key=typeof text==='string'&&text.trim().toLowerCase().replace(/ +/g,'_');
    if(phases.has(key))return key;
  }
  // Read only disabled controls. Display labels remain local to the sidebar.
  async function readStudioConditions(url,targets,context=[]){
    const safe=()=>location.href===url && document.visibilityState==='visible' &&
      !!document.querySelector('.read-only-text')?.getClientRects().length;
    if(!safe() || targets.length>128)return [];
    const facts=[];
    const keys=new Map();
    const token=text=>{
      if(!keys.has(text))keys.set(text,'p'+keys.size);
      return keys.get(text);
    };
    const variable=name=>token('var:'+name.trim().toLowerCase().replace(/ +/g,'_'));
    function reference(pill){
      const path=pill.getAttribute('aria-label')?.replace(/^Delete pill: /,'').split('➛');
      if(!path || path.length<2)return;
      const field=path.at(-1).trim().toLowerCase();
      if(path[0]==='Flow Variables' && path.length===2)return {source:'flow_variable',output:variable(field)};
      if(/^Trigger(?:\s+-|$)/i.test(path[0]))return {source:'trigger',output:token('trigger:'+path.slice(1).join('➛'))};
      const ordinal=path[0].match(/^(\d+)(?:\s*➛\s*(\d+))?\b/);
      const source=Number(ordinal?.[2]||ordinal?.[1]);
      if(source)return {source,output:token('out:'+path.slice(1).join('➛').toLowerCase())};
    }
    function assignment(card){
      const rows=card.querySelectorAll('.two-column-item-row'),writes=[];
      if(!rows.length)return;
      for(const row of rows){
        const key=row.querySelector('.cell-name')?.innerText.trim();
        if(!key)return;
        const name=variable(key);
        const field=row.querySelector('.cell-data .form-element.boolean.element-disabled');
        const check=field?.querySelector('input[type=checkbox]:disabled');
        const pills=field?.querySelectorAll('.delete_pill')||[];
        if(field?.querySelector('.inline-script-disabled-input[readonly]'))writes.push({name,runtime:true});
        else if(pills.length===1 && !field.querySelector('.transform_function'))writes.push({name,ref:reference(pills[0])});
        else if(!pills.length && check)writes.push({name,value:check.checked});
        else writes.push({name});
      }
      return {writes};
    }
    const label=text=>text && /^[\p{L}\p{N} _./()-]{1,64}$/u.test(text) &&
      !/[\da-f]{32}|secret|token|password|api[_ ]?key/i.test(text)?text:undefined;
    function read(card,loop){
      if(!loop && !card.querySelector('input#condition_name')?.readOnly)return;
      const rows=[...card.querySelectorAll('.condition_builder_row')];
      const expression=[];
      let join='^NQ';
      for(const row of rows){
        if(row.classList.contains('condition-set-header')){join='^NQ';continue;}
        if(row.classList.contains('condition-type') && row.innerText.trim()==='OR'){join='^OR';continue;}
        const op=row.querySelector('select.dropdown');
        if(!op){if(row.classList.contains('condition-row'))return;continue;}
        const pills=row.querySelectorAll('.delete_pill');
        if(pills.length!==1 || !op.disabled)return;
        const path=pills[0].getAttribute('aria-label')?.replace(/^Delete pill: /,'').split('➛');
        const value=row.querySelector('select#condition,input.form-control');
        if(value && !value.disabled && !value.readOnly)return;
        const ref=reference(pills[0]);
        const t={...ref,join,op:op.value,fieldLabel:label(path?.at(-1).trim())};
        if(row.querySelector('.transform_function'))return;
        if(ref && ['=','!='].includes(t.op) && value?.selectedOptions?.length){
          const options=Array.from(value.options,o=>o.value).filter(Boolean);
          if(options.length===2 && options.includes('true') && options.includes('false') && options.includes(value.value))
            Object.assign(t,{type:'boolean',value:value.value==='true'});
          else if(options.length && options.length<=80 && options.includes(value.value))
            Object.assign(t,{type:'choice',valueLabel:label(value.selectedOptions[0].textContent.trim()),choices:options.map(x=>token('choice:'+x)),value:token('choice:'+value.value)});
        }else if(ref && value?.type==='number' && /^-?\d{1,9}$/.test(value.value))
          Object.assign(t,{type:'integer',value:Number(value.value)});
        expression.push(t);
        join='^';
      }
      if(!expression.length || expression.length!==card.querySelectorAll('.condition_builder_row .colfield.datapill').length)return;
      return {expression};
    }
    // Studio renders each predicate inside several open shadow roots. Associate
    // a warning only with the field in its own row, never its neighboring rows.
    function descend(root,selector){
      const found=[],work=root.shadowRoot?[root,root.shadowRoot]:[root];
      while(work.length){
        const part=work.pop();
        for(const el of part.querySelectorAll('*')){
          if(el.matches(selector))found.push(el);
          if(el.shadowRoot)work.push(el.shadowRoot);
        }
      }
      return found;
    }
    function predicates(card){
      const table=card.querySelector('.form-element.table_name.element-disabled .select2-container')?.innerText
        .match(/\[([a-z][a-z0-9_]{0,79})\]/)?.[1];
      const rows=descend(card,'now-condition-builder-row');
      if(!table||!rows.length)return;
      const columns=[];
      for(const row of rows.slice(0,32)){
        const field=descend(row,'input[aria-label="Field"]')[0]?.value?.trim();
        const alerts=descend(row,'[role="alert"]').filter(e=>e.getClientRects().length);
        const missing=alerts.some(e=>/field does not exist on table|테이블에 필드가 없/i.test(e.textContent));
        const name=field&&/^[a-z][a-z0-9_]{0,79}$/.test(field)?field:undefined;
        if(missing || name)columns.push({table,field:name,missing});
      }
      if(columns.length)return {columns};
    }
    const opener=card=>card?.querySelector('a.textOpener[href="#"]');
    function toggle(link){
      const prevent=e=>e.preventDefault();
      link.addEventListener('click',prevent,{capture:true,once:true});
      try{link.click();}finally{link.removeEventListener('click',prevent,true);}
    }
    const expanded=()=>document.querySelector('.componentInstance.active a.textOpener[aria-label^="Collapse Action "]');
    const original=expanded()?.closest('.componentInstance');
    // The top and bottom of Do Until deliberately share a Studio UI id.
    const find=(id,loop)=>loop?Array.from(document.querySelectorAll('.componentInstance.sandwich-bottom'))
      .find(c=>c.id===id+'_actionUiUId'):document.getElementById(id+'_actionUiUId');
    for(const {id,number} of context.slice(0,300)){
      const card=find(id,false);
      const stage=card?.closest('.instance-component-stage-container')?.querySelector('.stage-container .btn-stage:disabled');
      if(stage && Number.isSafeInteger(number) && stage.getAttribute('aria-label')?.includes('before Action '+number+' - ')){
        const name=label(stage.innerText.trim());
        if(name)facts.push({id,stage:name});
      }
    }
    const scroll=[];
    for(let el=document.getElementById(targets[0]?.id+'_actionUiUId');el;el=el.parentElement)
      if(el.scrollHeight>el.clientHeight)scroll.push([el,el.scrollTop]);
    let interrupted=false,changed=false;
    const stop=e=>{if(e.isTrusted)interrupted=true;};
    const deadline=performance.now()+18000;
    const events=['pointerdown','keydown','wheel','touchstart'];
    for(const event of events)document.addEventListener(event,stop,true);
    const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
    try{
      for(const {id,number,assign,loop,predicate} of targets){
        if(!safe() || interrupted || performance.now()>deadline)break;
        const card=find(id,loop),link=opener(card);
        const type=predicate?'action':'flowlogic';
        const title=predicate?'.+':assign?'Set Flow Variables$':loop?'Do the following until$':'(Else )?If:';
        if(!Number.isInteger(number) || !card?.matches('.componentInstance.instance-type-'+type) ||
           !link?.getClientRects().length || !new RegExp('^(Expand|Collapse) Action '+number+' - '+title).test(link.ariaLabel))continue;
        if(link.ariaLabel.startsWith('Expand')){
          toggle(link);changed=true;
        }
        // Re-resolve cards because Studio can replace them as values arrive.
        let last,stable=0;
        for(let i=0;i<(predicate?50:12) && safe() && !interrupted;i++){
          await wait();
          const active=find(id,loop);
          if(!active?.classList.contains('active'))continue;
          const fact=predicate?predicates(active):assign?assignment(active):read(active,loop);
          if(!fact)continue;
          if(predicate){
            // The initial value often arrives before the schema validation.
            // Let the row settle, giving the field wrapper time to attach.
            const key=JSON.stringify(fact.columns);
            stable=key===last?stable+1:0;last=key;
            if(stable<3 || i<10&&!fact.columns.some(c=>c.missing))continue;
          }
          facts.push({id,...fact});break;
        }
      }
    }finally{
      if(changed && safe() && !interrupted){
        const previous=original && opener(original.classList.contains('sandwich-top')?
          Array.from(document.querySelectorAll('.sandwich-bottom')).find(c=>c.id===original.id):document.getElementById(original.id));
        if(previous?.ariaLabel?.startsWith('Expand Action '))toggle(previous);
        else if(!original && expanded())toggle(expanded());
        await wait();
        if(!interrupted && safe())for(const [el,y] of scroll)el.scrollTop=y;
      }
      for(const event of events)document.removeEventListener(event,stop,true);
    }
    return facts;
  }
  function studioTargets(map,report){
    const logic=[],predicates=[],fields=[];
    for(const n of map.flow.nodes){
      const id=n.id,number=n.stepNumber;
      if(n.assignment || (guard(n)||n.type==='loop'&&n.studioType==='DOUNTIL') && !n.condition?.length)
        logic.push({id,number,assign:n.assignment,loop:n.type==='loop'});
      if(n.type!=='action')continue;
      const inputs=report.rows.get(id).inputs;
      const tables=new Set(inputs.map(i=>i.schemaTable).filter(Boolean));
      if(tables.size===1)for(const input of inputs)for(const field of input.schemaFields||[])
        fields.push({id,table:[...tables][0],field});
      if(n.hint==='wait_for_condition'||n.hint==='lookup_many'||n.action==='look_up_record'||
         inputs.some(i=>['conditions','filter','condition'].includes(i.name)))
        predicates.push({id,number,predicate:true});
    }
    return {targets:[...logic,...predicates].slice(0,128),fields};
  }

  // No application records. A dictionary miss alone could be an ACL filter.
  // Keep the direct editor warning separate from an inconclusive metadata read.
  async function checkSchema(fields,observations,lookup){
    const checks=new Map(),lookups=new Map();
    const valid=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,79}$/.test(s)&&
      !/[a-f0-9]{32}|secret|password|credential|token|api_?key/i.test(s);
    function add(id,{table,field,missing}){
      if(!valid(table)||!valid(field)&&!missing)return;
      if(!valid(field))field=undefined;
      const key=JSON.stringify([id,table,field]);
      if(!checks.has(key)||missing)checks.set(key,{id,table,field,missing:!!missing});
    }
    for(const c of fields)add(c.id,c);
    for(const f of observations)for(const c of f.columns||[])add(f.id,c);
    const pending=[...checks.values()];
    async function worker(){
      while(pending.length){
        const c=pending.shift(),{table,field}=c,key=table+'.'+field;
        if(field && !lookups.has(key) && lookups.size<32)
          lookups.set(key,Promise.resolve().then(()=>lookup({table,field})).catch(()=>null));
        const meta=await lookups.get(key);
        const verified=meta?.field?.name===field&&valid(meta?.field?.type)&&valid(meta?.owner);
        c.status=c.missing?'warning':verified?'verified':'unknown';
        if(verified){c.type=meta.field.type;c.owner=meta.owner;}
        c.absent=meta?.error==='field_missing';
        if(c.absent)c.status='warning';
      }
    }
    await Promise.all(Array.from({length:4},worker));
    return [...checks.values()];
  }
  function applySchema(map,report,checks){
    report.issues=report.issues.filter(i=>!i.schema);
    for(const n of map.flow.nodes)n.schema=[];
    for(const c of checks){
      const n=map.byId.get(c.id);
      if(!n||n.type!=='action')continue;
      n.schema.push(c);
      if(c.status==='warning')report.issues.unshift({schema:true,step:n.card,
        code:c.missing?'mapMissingColumn':'mapDictionaryEmpty',detail:[c.table,c.field].filter(Boolean).join('.')});
    }
    for(const r of map.routes){
      r.warnings=r.frames.filter(f=>f.n.schema.some(c=>c.status==='warning')).map(f=>f.n.stepNumber);
    }
  }
  function applyConditions(map,facts){
    const ids=new Map(map.flow.nodes.map(n=>[n.stepNumber,n.id]));
    const bind=t=>({...t,source:['flow_variable','trigger'].includes(t.source)?t.source:ids.get(t.source)});
    for(const {id,expression,writes,stage} of facts){
      const n=map.byId.get(id);
      if(!n)continue;
      if(stage)n.phase=lifecycle(stage);
      if(n.assignment && writes?.length)n.writes=writes.map(w=>({...w,ref:w.ref&&bind(w.ref)}));
      if((guard(n)||n.type==='loop') && !n.condition?.length && expression?.length){
        n.expression=expression.map(bind);
        n.decision=decision(n,map.byId,true);
      }
    }
    refresh(map);
  }

  // Find a short set of branch decisions that separates this trace from
  // others with the same destination. A skipped guard is not a false guard.
  function contrasts(routes){
    const decisions=routes.map(r=>new Map(r.frames.filter(f=>guard(f.n)).map(f=>[f.n,f.taken])));
    for(const [i,r] of routes.entries()){
      const end=r.frames.at(-1).n;
      let peers=routes.flatMap((other,j)=>j!==i&&other.frames.at(-1).n===end?[decisions[j]]:[]);
      const remaining=r.frames.filter(f=>guard(f.n)),key=[];
      while(peers.length && remaining.length){
        let best=-1,score=0;
        for(const [index,f] of remaining.entries()){
          const count=peers.filter(p=>p.get(f.n)!==f.taken).length;
          if(!count)continue;
          const rank=count*4+(f.n.decision||f.n.condition?.length?2:0)+(f.taken?1:0);
          if(rank>score){score=rank;best=index;}
        }
        if(best===-1)break;
        const [f]=remaining.splice(best,1);
        key.push(f);peers=peers.filter(p=>p.get(f.n)===f.taken);
      }
      r.contrast=key;
    }
  }
  // Construct a new allowlisted document. Never serialize the IR itself or raw annotations.
  function project(map,language) {
    const {flow,blocks,byId}=map,C=globalThis.flokyContract;
    const number=id=>byId.get(id)?.stepNumber;
    const kinds=['if','elseif','else','loop','end','exitloop','parallel','logic','action','subflow'];
    const dependencies=new Map();
    for(const [id,evidence] of map.structure.evidence){
      const sources=evidence.sources.map(number).filter(Number.isSafeInteger);
      if(sources.length)dependencies.set(id,sources);
    }
    const fields=new Map();
    function predicate(n){
      if(!n.decision)return;
      const t=n.expression[0],key=JSON.stringify([t.source,t.output]);
      if(!fields.has(key))fields.set(key,fields.size+1);
      return {kind:n.decision.variable?'variable':t.source==='trigger'?'trigger':'output',
        field:fields.get(key),source:n.decision.source,op:n.decision.op,
        value:typeof t.value==='boolean'?t.value:undefined,
        lifecycle:/^(?:stage|state|approval|status)$/i.test(n.decision.field)?lifecycle(t.valueLabel):undefined};
    }
    const data={language:language==='ko'?'ko':'en',table:C.capabilities.tables.includes(flow.table)?flow.table:'other',
      grouping:{maxStepsPerPhase:8,localPhaseStarts:map.groups.map(g=>g.nodes[0].stepNumber),
        goal:'Name distinct business phases using lifecycle, actions and handoffs. Separate alternative arms and shared work after convergence. Preserve uncertainty.'},
      blocks:blocks.map(b=>b.nodes.map((n,i)=>({
        block:i?undefined:b.index+1,
        step:n.stepNumber,parent:number(n.parentId),kind:kinds.includes(n.type)?n.type:'unknown',
        action:Object.hasOwn(C.capabilities.actions,n.action)?n.action:undefined,role:n.assignment?'set_flow_variables':n.laneStart?'parallel_lane':undefined,
        schemaWarning:n.schema?.some(c=>c.status==='warning')||undefined,
        lifecycle:phases.has(n.phase)?n.phase:undefined,hint:n.hint,predicate:predicate(n),convergesAt:guard(n)?number(map.structure.evidence.get(n.id).join):undefined,
        recipient:Object.hasOwn(C.capabilities.recipients,n.recipient)?n.recipient:undefined,
        tests:n.condition?.filter(t=>Object.hasOwn(C.capabilities.fields,t.field)).map(t=>({
          field:t.field,op:['=','!=','>','>=','<','<='].includes(t.op)?t.op:undefined,
          value:C.capabilities.fields[t.field]?.includes(String(t.value))||typeof t.value==='boolean'?t.value:undefined
        })),uses:dependencies.has(n.id)?[...dependencies.get(n.id)]:undefined
      }))),
      routes:map.routes.map((route,i)=>({
        id:i+1,steps:route.frames.map(f=>f.n.stepNumber),
        falseAt:route.frames.filter(f=>f.taken===false).map(f=>f.n.stepNumber),
        distinguishingSteps:route.contrast.map(f=>f.n.stepNumber),
        runtimeAt:route.runtime?.length?route.runtime:undefined,assumed:!!route.uncertain,truncated:route.truncated
      }))};
    const text=JSON.stringify(data);
    if(!blocks.length||text.length>32000||map.branches.length>64||flow.nodes.length>300)throw Error('verifyBudget');
    return text;
  }
  // Call only after the review has checked flow, account and stable record IDs.
  function changes(before,after){
    const counts=new Map();
    function collect(report,weight){
      const ids=new Map([...report.rows.values()].map(r=>[r.step.id,r.record]));
      for(const i of report.issues){
        const key=JSON.stringify([i.code,ids.get(i.step),ids.get(i.source),i.input,i.output]);
        counts.set(key,(counts.get(key)||0)+weight);
      }
    }
    collect(before,-1);collect(after,1);
    let added=0,removed=0;
    for(const count of counts.values())if(count>0)added+=count;else removed-=count;
    return {added,removed};
  }
  return {build,lint,studioTargets,checkSchema,applySchema,readStudioConditions,applyConditions,project,guard,branches,changes};
})();
