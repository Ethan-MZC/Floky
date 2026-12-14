// Serialized into the Studio frame. Only bounded, fixed metadata queries are allowed.
// Never return default values, scripts, sample records, headers or raw API errors.
async function readActionCatalog(request) {
  const id=/^[a-f0-9]{32}$/i;
  const term=/^[\p{L}\p{N}][\p{L}\p{N} ._&()/-]{1,79}$/u;
  const value=f=>String((f && typeof f==='object'?f.value:f) ?? '').trim();
  const label=f=>String(f?.display_value ?? value(f)).trim();
  const safe=s=>s && s.length<=120 && !/[<>\x00-\x1f\u202a-\u202e\u2066-\u2069]|\{\{|\x24\{|https?:|javascript:|\b[a-f0-9]{32}\b/i.test(s);
  const headers={Accept:'application/json'};
  if(window.g_ck) headers['X-UserToken']=window.g_ck;
  const signal=AbortSignal.timeout(8500);
  async function get(table,filter,fields,limit,offset=0) {
    const params=new URLSearchParams({sysparm_query:filter+'^ORDERBYname^ORDERBYsys_id',
      sysparm_fields:fields,sysparm_display_value:'all',sysparm_exclude_reference_link:'true',
      sysparm_limit:String(limit),sysparm_offset:String(offset)});
    const res=await fetch(location.origin+'/api/now/table/'+table+'?'+params,{
      headers,signal,credentials:'same-origin',cache:'no-store',redirect:'error'});
    if(!res.ok) throw Error([401,403].includes(res.status)?'catalog_denied':'catalog_unavailable');
    const {result}=await res.json();
    if(!Array.isArray(result) || result.length>limit) throw Error();
    return result;
  }
  const key=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,79}$/.test(s) && !id.test(s);
  async function dictionary({table,field}) {
    if(!key(table) || !key(field)) return {error:'invalid_field'};
    const visited=new Set();
    for(let depth=0;depth<8;depth++) {
      if(visited.has(table)) return {error:'reference_cycle'};
      visited.add(table);
      const rows=await get('sys_dictionary','name='+table+'^element='+field,
        'name,element,column_label,internal_type,reference,active,array,mandatory,sys_updated_on',2);
      if(rows.length) {
        const r=rows[0],title=label(r.column_label),raw=value(r.internal_type);
        const type=(id.test(raw)?label(r.internal_type):raw).toLowerCase().replace(/\s+/g,'_');
        if(rows.length!==1 || value(r.name)!==table || value(r.element)!==field ||
          !safe(title) || !key(type) || /^(false|0)$/.test(value(r.active)) ||
          type==='reference' && !key(value(r.reference))) return {error:'incomplete'};
        return {owner:table,version:value(r.sys_updated_on),field:{name:field,label:title,
          type:/^(true|1)$/.test(value(r.array))?'array':type,table:type==='reference'?value(r.reference):'',
          required:/^(true|1)$/.test(value(r.mandatory))}};
      }
      const parents=await get('sys_db_object','name='+table,'name,super_class,super_class.name',2);
      if(parents.length!==1 || value(parents[0].name)!==table || !('super_class' in parents[0]))
        return {error:'incomplete'};
      if(!value(parents[0].super_class)) return {error:'field_missing'};
      table=value(parents[0]['super_class.name']);
      if(!key(table)) return {error:'incomplete'};
    }
    return {error:'depth'};
  }
  try {
    if(request.context===true) {
      const user=window.g_user;
      const scope=String(window.g_scope || window.NOW?.scope || '');
      const scripting=user?.hasRoleExactly?.('flow_designer_scripting')===true;
      const data=JSON.stringify([location.origin,user?.userID || '',scope,user?.roles || '',scripting]);
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
      return {key:Array.from(new Uint8Array(digest)).join('-'),permission:scripting && !!user?.userID,scope};
    }
    if(request.dictionary) return await dictionary(request.dictionary);
    const {query,offset=0,definition,index=false}=request;
    const detail=definition!==undefined;
    if(!Number.isInteger(offset) || offset<0 || offset>9960 || (detail?!id.test(definition):!index && !term.test(query || '')))
      return {error:'invalid'};
    const limit=index?250:40;
    const rows=await get('sys_hub_action_type_definition',detail?'sys_id='+definition:index?'nameISNOTEMPTY':'nameLIKE'+query,
      'sys_id,name,sys_scope,active,state,draft_state,sys_updated_on',detail?1:limit+1,detail?0:offset);
    const items=[];
    for(const r of rows.slice(0,limit)) {
      const key=value(r.sys_id),name=value(r.name),scope=label(r.sys_scope);
      if(!id.test(key) || !safe(name) || !safe(scope) || /^(false|0)$/.test(value(r.active))) continue;
      if(detail?key!==definition:!index && !name.toLowerCase().includes(query.toLowerCase())) continue;
      items.push({key,name,spoke:scope,scopeId:value(r.sys_scope),version:value(r.sys_updated_on),
        state:value(r.state) || value(r.draft_state)});
    }
    if(!detail) return {items,next:rows.length===limit+1 && offset+limit<=9960?offset+limit:null};
    if(items.length!==1) return {error:'stale'};
    async function variables(table) {
      // These variables inherit dictionary columns. "name" is the table,
      // "element" is the actual input/output key used in the Studio form.
      const rows=await get(table,'model='+definition,'model,element,label,internal_type,mandatory,reference,array,choices',101);
      if(rows.length>100 || rows.some(r=>value(r.model)!==definition)) throw Error();
      if(!rows.length) return {result:[],incomplete:table==='sys_hub_action_input'};
      const result=[];
      let incomplete=false;
      const names=new Set();
      for(const r of rows) {
        const name=value(r.element),title=label(r.label),raw=value(r.internal_type);
        const type=(id.test(raw)?label(r.internal_type):raw).toLowerCase().replace(/\s+/g,'_');
        if(!/^[\w-]{1,80}$/.test(name) || names.has(name) || !/^[\w-]{1,80}$/.test(type) ||
            /password|passwd|secret|token|credential|private.?key|api.?key|authorization|cookie|script|encrypted|securestring|비밀번호|암호/i.test([name,title,type].join(' ').replace(/description/gi,''))) {
          incomplete=true;continue;
        }
        names.add(name);
        const table=value(r.reference);
        result.push({name,...safe(title)?{label:title}:{},type:/^(true|1)$/.test(value(r.array))?'array':type,
          required:/^(true|1)$/.test(value(r.mandatory)),table:key(table)?table:'',
          choices:Array.isArray(r.choices)?r.choices.slice(0,100).map(value).filter(safe):[]});
      }
      return {result,incomplete};
    }
    const [inputs,outputs]=await Promise.all([
      variables('sys_hub_action_input'),variables('sys_hub_action_output')]);
    return {...items[0],schema:inputs.result,outputs:outputs.result,incomplete:inputs.incomplete || outputs.incomplete};
  } catch(e) {return {error:signal.aborted?'catalog_timeout':e.message==='catalog_denied'?'catalog_denied':'catalog_unavailable'};}
}

(core=>{
  const {check,identifier,same}=core;
  const writable=['string','integer','number','boolean','table_name','choice'];
  // Match locally against the live names and scopes. No prompt, record number,
  // address, quoted message or field value becomes an encoded Table API query.
  const concepts=[
    [/생성|등록|작성|만들|만들어|추가|개설|신규|^add$|^open$/,'create'],
    [/조회|검색|찾|가져|불러|^find$|^fetch$|^lookup$/,'look up'],
    [/수정|갱신|변경|바꿔|업데이트|^edit$|^change$/,'update'],
    [/레코드|테이블|인시던트|장애|티켓|요청건|^incident$|^ticket$/,'record'],
    [/여러|목록|리스트|전부|다건|모든|모두|^all$|^list$/,'records'],
    [/이메일|메일|^mail$/,'email'],[/발송|전송|보내|전달|^notify$/,'send'],
    [/승인|결재/,'approval'],[/알림|통지|알려|^notify$/,'send notification'],[/로그|기록/,'log'],
    [/포맷|서식|형식/,'format'],[/텍스트|문자열/,'text'],[/컨테이너/,'container'],
    [/도커/,'docker'],[/메시지|메세지/,'message'],[/첨부/,'attachment'],
    [/변환/,'convert'],[/복사|복제/,'copy'],[/작업|태스크/,'task']
  ];
  const clean=s=>s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s_]+/gu,' ').trim();
  function rankActions(text,items) {
    const phrase=clean(text.replace(/(["'‘“\x60]).*?["'’”\x60]/g,' '));
    const tokens=phrase.split(' ').filter(t=>t.length>1)
      .map(t=>t.replace(/^([a-z0-9]+)(?:에서|으로|로|을|를|의|에|와|과)$/,'$1'));
    const terms=new Set(tokens);
    for(const [pattern,words] of concepts) if(tokens.some(t=>pattern.test(t))) for(const word of words.split(' ')) terms.add(word);
    if(terms.has('records')) terms.delete('record');
    const stop=new Set(['a','an','the','of','for','and','or','by','in','to','on','from','with','action','flow']);
    const ranked=[];
    for(const item of items) {
      const name=clean(item.name),scope=clean(item.spoke);
      const words=name.split(' ').filter(w=>w && !stop.has(w));
      const hits=words.filter(w=>terms.has(w) || w.length>3 && w.endsWith('s') && terms.has(w.slice(0,-1)));
      const exact=(' '+phrase+' ').includes(' '+name+' ');
      const brand=scope.split(' ').some(w=>w.length>=2 && !['spoke','global','core'].includes(w) && terms.has(w));
      if(!exact && (!hits.length || hits.length===1 && words.length>1 && !brand)) continue;
      const coverage=hits.length/Math.max(words.length,1);
      if(!exact && !brand && coverage<0.55) continue;
      const score=Number(exact)*20+Number(brand)*9+coverage*7+hits.length+
        Number(words.every(w=>terms.has(w)))*3;
      ranked.push({item,score});
    }
    ranked.sort((a,b)=>b.score-a.score || a.item.name.localeCompare(b.item.name));
    return ranked;
  }
  function lookupChoice(text,candidates) {
    const intent=clean(text.replace(/(["'‘“\x60]).*?["'’”\x60]/g,' '));
    if(/(?:한|1)\s*건|하나|단건|최신|첫\s*번째|여러|목록|리스트|전부|다건|모든|모두|각각|\b(?:one|single|first|latest|all|each|list|many|records|incidents|tickets)\b/.test(intent)) return false;
    const top=candidates[0];
    if(!top || !/^look up records?$/.test(clean(top.name))) return false;
    const names=new Set(candidates.filter(c=>c.spoke===top.spoke).map(c=>clean(c.name)));
    return names.has('look up record') && names.has('look up records');
  }
  function catalogClient(fetchMetadata) {
    let binding=null,index=null,generation=0;
    const entries=new Map(),schemas=new Map();
    function reset() {generation++;entries.clear();schemas.clear();binding=null;index=null;}
    async function read(scope,request) {
      if(scope!==binding) {reset();binding=scope;}
      const ticket=generation;
      const response=await fetchMetadata(request);
      check(binding===scope && generation===ticket,'stale');
      check(response && !response.error,response?.error || 'catalog_unavailable');
      return response;
    }
    async function search(scope,query,offset=0) {
      check(typeof query==='string' && query.trim().length>=2 && query.length<=80,'invalid');
      const {items,next}=await read(scope,{query:query.trim(),offset});
      check(Array.isArray(items) && items.length<=40,'catalog_unavailable');
      return {actions:expose(items),next};
    }
    function expose(items) {
      return items.map(({key,name,spoke,scopeId,version,state})=>{
        const existing=[...entries].find(([,item])=>item.key===key);
        const ref=existing?.[0] || 'action-'+crypto.randomUUID();
        if(!existing) {
          if(entries.size>=256) {
            const first=entries.keys().next().value;
            entries.delete(first);schemas.delete(first);
          }
          entries.set(ref,{key,name,spoke,scopeId,version,state});
        } else if(!same(existing[1],{key,name,spoke,scopeId,version,state})) {
          entries.delete(ref);schemas.delete(ref);index=null;throw Error('stale');
        }
        return {ref,name,spoke,kind:'action'};
      });
    }
    async function suggest(scope,text) {
      check(typeof text==='string' && text.length<=2000);
      if(!index || binding!==scope || Date.now()>index.expires) {
        const records=new Map();
        let offset=0;
        for(let page=0;page<8 && offset!==null;page++) {
          const response=await read(scope,{index:true,offset});
          for(const item of response.items) records.set(item.key,item);
          offset=response.next;
        }
        index={items:[...records.values()],expires:Date.now()+60000,truncated:offset!==null};
      }
      const ranked=rankActions(text,index.items);
      const actions=expose(ranked.slice(0,4).map(r=>r.item));
      const candidates=await Promise.all(actions.map(async action=>{
        try {
          const {fields,outputs,complete,state}=await resolve(scope,action.ref);
          const unsupported=core.capabilities?core.capabilities({fields,complete,state,...action}).fields.filter(f=>f.required && f.reason):
            fields.filter(f=>f.required && (!writable.includes(f.type) || f.type==='choice' && !f.choices.length));
          return {...action,fields:fields.slice(0,24),outputs:outputs.slice(0,24),
            supported:complete && !/^(draft|inactive|retired|unpublished)$/i.test(state) && !unsupported.length && fields.length<=24};
        } catch {return {...action,fields:[],outputs:[],supported:false};}
      }));
      check(scope===binding && candidates.every(c=>entries.has(c.ref)),'stale');
      const chooseCount=lookupChoice(text,candidates.filter(c=>c.supported));
      return {candidates,...chooseCount?{decision:'record_count'}:{},
        ambiguous:chooseCount || ranked.length>1 && ranked[0].score===ranked[1].score,
        truncated:index.truncated || ranked.length>4};
    }
    async function resolve(scope,ref) {
      const found=entries.get(ref);
      check(found && scope===binding,'stale');
      const data=await read(scope,{definition:found.key});
      check(entries.get(ref)===found,'stale');
      const fields=core.schema(data),outputs=core.schema({schema:data.outputs});
      const complete=!data.incomplete && fields.length===data.schema.length && outputs.length===data.outputs.length;
      const signature=JSON.stringify([fields,outputs,complete]);
      if(!Object.keys(found).every(k=>data[k]===found[k]) || schemas.has(ref) && schemas.get(ref)!==signature) {
        entries.delete(ref);schemas.delete(ref);index=null;throw Error('stale');
      }
      schemas.set(ref,signature);
      return {...found,fields,outputs,complete};
    }
    return {search,resolve,reset,suggest};
  }
  // Global Look Up Record's choice arrays can be empty in the dictionary.
  // Only these observed literals may then reach the live Studio option check.
  const lookupDefaults=new Map([
    ['sort_column',['field_name','sys_created_on']],
    ['sort_type',['choice','sort_desc']],
    ['if_multiple_records_are_found_action',['choice','use_first_record']],
    ['__snc_dont_fail_on_error',['boolean',true]]
  ]);
  function lookupLiteral(definition,f,value) {
    const spec=lookupDefaults.get(f.name);
    return !!spec && definition.name==='Look Up Record' && definition.spoke==='Global' &&
      f.type===spec[0] && value===spec[1] && (!f.choices?.length || f.choices.includes(value));
  }
  function prepareAction(definition,op) {
    const {name,spoke,fields,complete,state}=definition;
    check(complete && op.name===name && op.kind==='action' && op.action_ref,'identity');
    check(!/^(draft|inactive|retired|unpublished)$/i.test(state),'unsupported_plan');
    const provided=op.inputs || [],seen=new Set(),values=[];
    for(const {field,value} of provided) {
      const matches=fields.filter(f=>f.name===field),f=matches[0];
      check(matches.length===1 && !seen.has(field) && identifier(field) &&
        !['constructor','prototype','__proto__'].includes(field),'invalid_field');
      check(core.binding(value) || core.predicate(value) || lookupLiteral(definition,f,value) ||
        writable.includes(f.type) && core.validLiteral(f,value),'invalid_field');
      seen.add(field);values.push({field,value,type:f.type});
    }
    check(fields.every(f=>!f.required || seen.has(f.name)),'invalid_field');
    // Set table selectors before dependent inputs. The picker must match the installed scope exactly.
    values.sort((a,b)=>Number(b.type==='table_name')-Number(a.type==='table_name'));
    return {name,spoke,values};
  }
  // Explanations, moves and reviews of existing steps do not need catalog context.
  function creationRequest(text) {
    if(/요약|설명|분석만|추가하지|만들지|(?:추가한|만든|생성한).*(?:있어|알려|보여|확인)|\b(?:summari[sz]e|explain|do not add)\b/i.test(text)) return false;
    return /만들|만드|생성|추가|등록|구성|작성|구현|설계|보내|전송|조회해|찾아|가져|불러|연동|자동화|변환|처리해|해\s*줘|\b(?:add|build|create|insert|append|send|make|fetch|look up|post|convert|automate)\b/i.test(text);
  }
  Object.assign(core,{catalogClient,prepareAction,lookupLiteral,rankActions,creationRequest});
})(globalThis.flokyCore);
