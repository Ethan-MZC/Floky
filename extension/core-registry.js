// Keep saved identities and raw metadata local. Only projected fields cross the MCP boundary.
(core=>{
  const {check,identifier,same}=core;
  const key=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,79}$/.test(s) && !['constructor','prototype'].includes(s);
  function registry(fetchMetadata) {
    let scope,epoch=0;
    const fields=new Map();
    function reset() {scope=undefined;epoch++;fields.clear();}
    async function resolve(context,table,path,fresh=false) {
      if(context!==scope) {reset();scope=context;}
      const generation=epoch,parts=path.split('.'),chain=[],visited=new Set();
      check(key(table) && parts.every(key),'invalid_field');
      check(parts.length<=4,'depth');
      for(const [i,field] of parts.entries()) {
        const id=table+'.'+field;
        check(!visited.has(id),'reference_cycle');
        visited.add(id);
        let item=fields.get(id);
        if(fresh || !item || Date.now()>=item.expires) {
          const data=await fetchMetadata({dictionary:{table,field}});
          check(generation===epoch && context===scope,'stale');
          check(data && !data.error,data?.error || 'catalog_unavailable');
          const valid=core.schema({schema:[data.field]}).at(0);
          check(valid?.name===field && valid.label && data.owner && key(data.owner),'invalid_field');
          item={value:{...valid,owner:data.owner,version:data.version},expires:Date.now()+60000};
          if(fields.size>=256) fields.delete(fields.keys().next().value);
          fields.set(id,item);
        }
        const f=item.value;
        check(f.type!=='array','list_scope');
        chain.push(f);
        if(i<parts.length-1) {
          check(f.type==='reference' && key(f.table),'invalid_field');
          table=f.table;
        }
      }
      return {...chain.at(-1),name:path,labels:chain.map(f=>f.label),chain};
    }
    async function dictionary(context,paths,fresh=false) {
      if(context!==scope) {reset();scope=context;}
      const names=[...new Set(paths)].sort();
      check(names.length<=24,'limit');
      const result={};
      const generation=epoch;
      for(let i=0;i<names.length;i+=4) {
        const batch=names.slice(i,i+4);
        const values=await Promise.all(batch.map(name=>resolve(context,'incident',name,fresh)));
        for(const [j,name] of batch.entries()) result[name]=values[j];
        check(scope===context && generation===epoch,'stale');
      }
      return result;
    }
    return {resolve,dictionary,reset};
  }

  // Restrict the dictionary to requested paths. The built-in five fields remain
  // available for offline simulation, never as evidence for complex writes.
  function pathsFor(batches) {
    const paths=new Set();
    function add(v) {
      if(core.predicate(v)) {
        for(const c of v.all || [v]) {paths.add(c.field);add(c.value);}
      } else if(core.binding(v)) {
        const name=v.output?.match(/^(?:current|Record)\.(.+)$/)?.[1];
        if(name) paths.add(name);
        if(v.auto && core.incidentQuery(v.query)) paths.add(core.incidentQuery(v.query));
      }
    }
    for(const op of batches.flat()) {
      for(const input of op.inputs || []) add(input.value);
      if(op.condition?.source) add({source:op.condition.source,output:op.condition.output});
    }
    return [...paths];
  }
  function enrich(flow,dictionary) {
    flow.dictionary=dictionary;
    for(const step of flow.steps) core.includeRecord(step,dictionary);
    return flow;
  }
  function capabilities(definition,placement='root') {
    const fields=definition.fields.map(f=>{
      const kinds=[];
      if(['string','integer','number','boolean','table_name'].includes(f.type) ||
        f.type==='choice' && f.choices?.length ||
        ['sys_created_on','sort_desc','use_first_record'].some(v=>core.lookupLiteral?.(definition,f,v))) kinds.push('literal');
      if(f.type==='string' || f.type==='reference' && key(f.table)) kinds.push('pill');
      if(['conditions','condition'].includes(f.type) && definition.name==='Look Up Record' &&
        definition.spoke==='Global') kinds.push('incident_and');
      const reason=!definition.complete?'incomplete':/^(draft|inactive|retired|unpublished)$/i.test(definition.state)?
        'inactive':!['root','branch'].includes(placement)?'placement':!kinds.length?'unsupported_input':null;
      return {name:f.name,forms:reason?[]:kinds,required:!!f.required,reason};
    });
    return {adapter:2,placement,fields,version:definition.version || '',verified:false};
  }
  function snapshot(flow) {
    const order=core.tree(flow.steps).order;
    const map=new Map(order.map(s=>[s.id,s.instance || (s.kind==='trigger'?'trigger':null)]));
    const rows=order.map(s=>({id:map.get(s.id),parent:s.parent?map.get(s.parent):null,kind:s.kind,
      definition:s.definition || null,digest:s.digest || null,trigger:s.kind==='trigger'?s.name:null}));
    check(rows.every(r=>identifier(r.id)) && new Set(rows.map(r=>r.id)).size===rows.length,'identity');
    return {flow:flow.flow,rows};
  }
  function rebuild(flow) {
    const copy=core.model(structuredClone(flow));
    check(same(snapshot(flow),snapshot(copy)) && !core.diff(flow,copy).length,'incomplete');
    return copy;
  }
  function validateVariables(declarations,steps) {
    const declared=new Map(),assigned=new Map();
    for(const f of declarations) {
      check(key(f.name) && !declared.has(f.name) && core.schema({schema:[f]}).length===1,'invalid_field');
      declared.set(f.name,f);
    }
    const {paths,byId}=core.tree(steps);
    for(const s of steps) {
      const path=paths.get(s.id);
      for(const name of s.reads || []) check(assigned.get(name)?.some(p=>p.every((id,i)=>
        path[i]===id && byId.get(id).kind!=='parallel')),'unassigned');
      for(const [name,v] of Object.entries(s.assign || {})) {
        check(declared.has(name) && core.validLiteral(declared.get(name),v),'invalid_field');
        if(!assigned.has(name)) assigned.set(name,[]);
        assigned.get(name).push(path);
      }
    }
  }
  function calls(root,definitions) {
    const visiting=new Set(),done=new Set();
    function visit(id) {
      if(done.has(id)) return;
      check(!visiting.has(id),'dependency_cycle');
      check(definitions.has(id),'incomplete');
      visiting.add(id);
      for(const child of definitions.get(id).calls) visit(child);
      visiting.delete(id);done.add(id);
    }
    visit(root);
    return [...done];
  }
  Object.assign(core,{registry,pathsFor,enrich,capabilities,snapshot,rebuild,validateVariables,calls});
})(globalThis.flokyCore);
