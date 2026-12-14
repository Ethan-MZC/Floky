// Resolve references against the final tree position, never against picker order.
(core=>{
  const {check,identifier,tree}=core;
  const pathKey=s=>typeof s==='string' && s.split('.').length<=5 && s.split('.').every(identifier);
  const binding=v=>v && typeof v==='object' && !Array.isArray(v) && (
    Object.keys(v).length===2 && identifier(v.source) && pathKey(v.output) ||
    v.auto===true && Object.keys(v).every(k=>['auto','source','query'].includes(k)) &&
      (!('source' in v) || identifier(v.source)) &&
      (!('query' in v) || typeof v.query==='string' && /^[\p{L}\p{N}_. -]{1,100}$/u.test(v.query) && !!v.query.trim()));
  const clause=v=>['equals','not_equals'].includes(v?.operator) && identifier(v.field) &&
    (binding(v.value) || v.field==='active' && typeof v.value==='boolean') && Object.keys(v).length===3;
  const predicate=v=>clause(v) || Array.isArray(v?.all) && Object.keys(v).length===1 &&
    v.all.length>=2 && v.all.length<=5 && v.all.every(clause);
  const links=v=>(v.all || [v]).map(item=>item.value ?? item).filter(binding);
  const incident=[
    {name:'number',label:'Number',type:'string'},
    {name:'short_description',label:'Short description',type:'string'},
    {name:'caller_id',label:'Caller',type:'reference',table:'sys_user'},
    {name:'assigned_to',label:'Assigned to',type:'reference',table:'sys_user'},
    {name:'active',label:'Active',type:'boolean'}
  ];
  function incidentLookup(step) {
    if(step.kind!=='action' || step.spoke!=='Global' || step.name!=='Look Up Record') return false;
    const tables=step.schema?.filter(f=>f.type==='table_name') || [];
    return step.incidentRecord || tables.length===1 && step.inputs?.[tables[0].name]==='incident';
  }
  function recordOutputs(step,dictionary) {
    const trigger=step.kind==='trigger' && step.name==='Incident Created';
    if(!trigger && !incidentLookup(step)) return [];
    const fields=new Map(incident.map(f=>[f.name,f]));
    for(const [name,f] of Object.entries(dictionary || {})) fields.set(name,f);
    return [...fields.values()].map(f=>({...f,name:(trigger?'current.':'Record.')+f.name,
      path:['Incident Record',...f.labels || [f.label]]}));
  }
  function includeRecord(step,dictionary) {
    for(const f of recordOutputs(step,dictionary)) {
      const found=step.outputs.find(o=>o.name===f.name);
      if(!found) step.outputs.push(f);
      else if(f.chain) {check(!found.chain || core.same(found,f),'stale');Object.assign(found,f);}
      else if(found.type==='unknown' || found.type===f.type && (found.table || '')===(f.table || '')) Object.assign(found,f);
    }
    return step;
  }
  const compact=s=>s.toLowerCase().replace(/[_. -]/g,'');
  const aliases=new Map([
    ['신고번호','number'],['장애번호','number'],['번호','number'],['요약','shortdescription'],
    ['간단한설명','shortdescription'],['담당자','assignedto'],['신고자','callerid'],['활성','active']
  ]);
  function incidentQuery(query) {
    if(!query) return;
    const name=aliases.get(compact(query)) || compact(query);
    return incident.find(f=>[f.name,f.label].some(label=>compact(label)===name))?.name;
  }
  function candidates(flow,target,f,query='',source) {
    check(typeof query==='string' && query.length<=100,'invalid_field');
    const {paths,byId}=tree(flow.steps),path=paths.get(target);
    check(path,'missing_target');
    const q=aliases.get(compact(query)) || compact(query);
    const results=[];
    for(const s of flow.steps) {
      if(s.id===target) break;
      if(source && s.id!==source || !s.readable || !s.complete ||
        paths.get(s.id).some((id,i)=>path[i]!==id || byId.get(id).kind==='parallel')) continue;
      for(const o of s.outputs) {
        if(!pathKey(o.name) || !core.compatible(f,o) || s.outputs.filter(a=>a.name===o.name).length!==1) continue;
        const names=[o.name,o.name.split('.').at(-1),o.label || ''].map(compact);
        if(q && !names.some(n=>n.includes(q))) continue;
        const score=q ? (names.includes(q)?2:1) : Number(names.includes(compact(f.name)));
        results.push({source:s.id,output:o.name,type:f.type,score});
      }
    }
    return results.sort((a,b)=>b.score-a.score);
  }
  function resolveInput(flow,target,f,value) {
    if(predicate(value)) {
      const s=flow.steps.find(n=>n.id===target);
      check(['condition','conditions'].includes(f.type) && incidentLookup(s),'invalid_field');
      if(value.all) {
        check(new Set(value.all.map(c=>c.field)).size===value.all.length,'invalid_field');
        return {all:value.all.map(item=>resolveInput(flow,target,f,item))};
      }
      const field=flow.dictionary?.[value.field] || incident.find(o=>o.name===value.field);
      check(field,'invalid_field');
      if(typeof value.value==='boolean') check(field.type==='boolean','invalid_field');
      const operand=typeof value.value==='boolean'?value.value:resolveInput(flow,target,field,value.value);
      return {field:field.name,operator:value.operator,value:operand};
    }
    check(binding(value),'invalid_field');
    const list=candidates(flow,target,f,value.query,value.source);
    const match=value.auto ? list[0] : list.find(o=>o.output===value.output);
    check(match,'dependency');
    if(value.auto) check(list.length===1 || list[1].score<match.score,'ambiguous_pill');
    return {source:match.source,output:match.output};
  }
  function sourceLabel(flow,v) {
    const s=flow.steps.find(x=>x.id===v.source),o=s.outputs.find(x=>x.name===v.output);
    return s.order+' · '+s.name+' → '+(o.path?.join(' → ') || o.label || v.output);
  }
  function previewValue(flow,v) {
    if(predicate(v)) {
      if(v.all) return v.all.map(item=>previewValue(flow,item)).join('\n    AND');
      const operand=typeof v.value==='boolean'?String(v.value):sourceLabel(flow,v.value);
      return ' · '+(flow.dictionary?.[v.field] || incident.find(f=>f.name===v.field)).label+(v.operator==='equals'?' = ':' ≠ ')+operand;
    }
    return binding(v)?' ← '+sourceLabel(flow,v):' = '+JSON.stringify(v);
  }
  function forInput(before,fields,{field,query,parent=null,engine}) {
    const matches=fields.filter(f=>f.name===field);
    check(matches.length===1,'invalid_field');
    const target=crypto.randomUUID();
    const flow=core.model({...before,steps:[...before.steps,{kind:'action',id:target,parent}]});
    const graph=core.dependencies(flow);
    check(!graph.cycle && !graph.problems.length,'dependency');
    check(!core.control(flow).unreachable.includes(target),'unreachable');
    const list=candidates(flow,target,matches[0],query);
    const tied=list.length>1 && list[0].score===list[1].score;
    return list.slice(0,40).map(({source,output,type,score})=>{
      if(engine!==2) return {source,output,type};
      const node=flow.steps.find(s=>s.id===source);
      const origin=node.kind==='trigger'?'trigger':incidentLookup(node)?'lookup':'previous';
      return {source,output,type,origin,path:sourceLabel(flow,{source,output}),tied:tied && score===list[0].score};
    });
  }
  Object.assign(core,{binding,predicate,links,includeRecord,candidates,resolveInput,previewValue,forInput,sourceLabel,incidentQuery});
})(globalThis.flokyCore);
