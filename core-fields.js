(core=>{
  const {check,identifier,model,dependencies}=core;
  const blocked=/password|passwd|secret|token|credential|private.?key|api.?key|authorization|cookie|script|encrypted|securestring|암호|비밀번호/i;
  const simple=s=>typeof s==='string' && s.length<=2000 && !/[<>\x00-\x1f]|\{\{|\$\{|javascript:|fd_script:/i.test(s);
  const handlers={
    string:simple,
    table_name:v=>typeof v==='string' && /^[a-z][a-z0-9_]{0,79}$/.test(v),
    number:n=>Number.isFinite(n),
    integer:n=>Number.isSafeInteger(n),
    boolean:b=>typeof b==='boolean',
    choice:(v,f)=>simple(v) && f.choices?.includes(v),
    reference:(v,f)=>identifier(f.table) && v?.table===f.table && /^[a-f0-9]{32}$/i.test(v.id) &&
      Object.keys(v).length===2,
    datetime:v=>typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v) &&
      Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v.replace('Z','.000Z'),
    condition:v=>identifier(v?.field) && v.operator==='equals' && simple(v.value) && Object.keys(v).length===3,
    script:()=>false
  };
  const types=new Map([['glide_date_time','datetime'],['decimal','number'],['float','number'],['true_false','boolean'],['email','string']]);
  const normalized=t=>types.get(t) || t;
  const safeName=s=>!blocked.test(s.replace(/description/gi,''));
  function compatible(f,o) {
    return safeName([o.name,o.label,o.type,f.name,f.label,f.type].join(' ')) &&
      ['string','number','integer','boolean','datetime','reference','choice'].includes(f.type) &&
      normalized(o.type?.toLowerCase())===f.type && (f.table || '')===(o.table || '') &&
      (f.type!=='reference' || identifier(f.table));
  }
  function schema(step) {
    return (step.schema || []).filter(f=>identifier(f.name) && safeName([f.name,f.label,f.type].join(' ')))
      .map(f=>({name:f.name,...f.label?{label:f.label}:{},type:normalized(f.type),required:!!f.required,
        table:f.table || '',choices:f.choices || []}));
  }
  function catalog(flow,query) {
    check(simple(query));
    return flow.steps.filter(s=>['action','custom_action','subflow','trigger'].includes(s.kind) &&
      (s.name+' '+(s.spoke || '')).toLowerCase().includes(query.toLowerCase()))
      .slice(0,40).map(({id,name,kind,spoke})=>({ref:id,name,kind,spoke:spoke || ''}));
  }
  function pills(flow,target,query='') {
    const consumer=flow.steps.find(s=>s.id===target);
    check(consumer && simple(query),'missing_target');
    const result=[];
    const {paths,byId}=core.tree(flow.steps),path=paths.get(target);
    const graph=dependencies(flow);
    check(!graph.cycle && !graph.problems.length,'dependency');
    for(const s of flow.steps) {
      if(s.id===target) break;
      if(paths.get(s.id).some((id,i)=>path[i]!==id || byId.get(id).kind==='parallel')) continue;
      for(const {name,type} of s.outputs) {
        if(!name.toLowerCase().includes(query.toLowerCase()) || !safeName(name+' '+type)) continue;
        result.push({source:s.id,output:name,type});
        if(result.length===40) return result;
      }
    }
    return result;
  }
  // Field edits produce a local model only. The Studio writer separately advertises its supported subset.
  function field(flow,target,name,op,value) {
    const next=model(flow),s=next.steps.find(s=>s.id===target);
    check(next.complete && next.editable && s?.editable,'readonly');
    const matches=schema(s).filter(f=>f.name===name),f=matches[0];
    check(matches.length===1 && !['__proto__','constructor','prototype'].includes(name),'unsupported');
    s.pills=s.pills.filter(p=>p.input!==name);
    if(op==='clear_value') {check(!f.required && value===undefined);delete s.inputs[name];}
    else if(op==='bind_data_pill') {
      const {source,output}=value || {};
      const producer=next.steps.find(step=>step.id===source);
      const outputs=producer?.outputs.filter(o=>o.name===output);
      check(outputs?.length===1 && compatible(f,outputs[0]),'dependency');
      s.pills.push({source,output,input:name});
      s.inputs[name]={source,output};
    } else {
      check(op===(f.type==='reference'?'set_reference':'set_value') && Object.hasOwn(handlers,f.type) &&
        handlers[f.type](value,f) && (!f.required || typeof value!=='string' || value.trim()),'invalid_field');
      s.inputs[name]=structuredClone(value);
    }
    const graph=dependencies(next);
    check(!graph.cycle && !graph.problems.length,'dependency');
    s.change='updated';next.revision++;
    return next;
  }
  const validLiteral=(f,v)=>Object.hasOwn(handlers,f.type) && handlers[f.type](v,f) &&
    (typeof v!=='string' || v.length<=500 && v===v.trim() && !!v && !/[\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(v));
  Object.assign(core,{schema,catalog,pills,field,validLiteral,compatible});
})(globalThis.flokyCore);
