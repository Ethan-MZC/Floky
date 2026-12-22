// Direct providers receive a single request at a time. Maps use only the local projection, never chat history or Studio tools.
globalThis.flokyProvider=(()=>{
  const providers={
    gemini:['Gemini','https://generativelanguage.googleapis.com/v1beta','gemini-3.5-flash-lite'],
    claude:['Claude','https://api.anthropic.com/v1','claude-sonnet-4-6'],
    ollama:['Ollama','http://localhost:11434/v1','llama3.2'],
    lmstudio:['LM Studio','http://localhost:1234/v1',''],
    openai:['OpenAI API','https://api.openai.com/v1','gpt-4.1-mini'],
    other:['OpenAI-compatible','','']
  };
  // Other endpoints use the schema in the prompt and the same local validation.
  const capabilities=Object.fromEntries(Object.keys(providers).map(id=>[id,{
    output:id==='openai'?'json_schema':id==='gemini'?'json':'prompt',discovery:true,timeout:60000
  }]));
  // Offline suggestions from the providers' model docs. A live list supersedes
  // these examples, and selection always remains up to the user.
  const examples={
    gemini:['gemini-3.8-flash','gemini-3.6-flash'],
    claude:['claude-haiku-4-5','claude-opus-4-8'],
    openai:['gpt-4.1','gpt-4o-mini']
  };
  const errors=new Set(['aiInvalid','aiDenied','aiAuth','aiQuota','aiUnavailable','aiBadRequest',
    'cliClaudeMissing','cliGeminiMissing','cliClaudeLogin','cliGeminiLogin','cliGeminiAccess','cliFailed',
    'aiModelMissing','aiServer','aiTimeout','aiEmpty','aiNetwork','aiKeyRequired','aiBilling','aiNoModels']);
  const errorCode=e=>errors.has(e?.message)?e.message:'aiUnavailable';
  const conversation='Answer questions about ServiceNow Flow design in the language of the user. You only see the conversation. You cannot inspect, change or run a Flow. Never claim that you did. Tell users to prefix a requirement with /check for Floky to check the saved Flow locally.';
  function configure(id,base,model,key,listing=false) {
    model=model.trim();key=key.trim();
    if(id==='gemini') model=model.replace(/^models\//,'');
    if(listing) model='list';
    if(!Object.hasOwn(providers,id) || !model.trim() || model.length>160 || /[\r\n]/.test(model+key)) throw Error('aiInvalid');
    const [label,address]=providers[id];
    const url=new URL(address || base.trim());
    const loopback=['localhost','127.0.0.1'].includes(url.hostname);
    if((url.protocol!=='https:' && !(loopback && url.protocol==='http:')) ||
       url.username || url.password || url.search || url.hash || id==='gemini' && !/^[\w.-]+$/.test(model)) throw Error('aiInvalid');
    if(!loopback && !key) throw Error('aiKeyRequired');
    url.pathname=url.pathname.replace(/\/+$/,'')+(listing?'/models':id==='claude'?'/messages':
      id==='gemini'?'/models/'+model+':generateContent':'/chat/completions');
    return {id,label,model,key,url:url.href,origin:url.protocol+'//'+url.hostname+'/*'};
  }
  async function request(config,url,signal,body) {
    const headers={};
    if(config.id==='gemini') headers['x-goog-api-key']=config.key;
    else if(config.id==='claude') {
      headers['x-api-key']=config.key;
      headers['anthropic-version']='2023-06-01';
      headers['anthropic-dangerous-direct-browser-access']='true';
    } else if(config.key) headers.Authorization='Bearer '+config.key;
    if(body) headers['Content-Type']='application/json';
    let response;
    try {
      response=await fetch(url,{method:body?'POST':'GET',headers,body:body && JSON.stringify(body),signal,
        redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
    } catch {throw Error('aiNetwork');}
    const result=await response.json().catch(()=>null);
    if(!response.ok) {
      // Never pass a provider message, key or echoed request through to the UI.
      const status=response.status,err=result?.error;
      if([401,403].includes(status) || err?.details?.some?.(d=>d?.reason==='API_KEY_INVALID')) throw Error('aiAuth');
      if(status===429) throw Error('aiQuota');
      if(status===402 || /credit balance|insufficient credits|billing/i.test(String(err?.message))) throw Error('aiBilling');
      if(status===404) throw Error('aiModelMissing');
      if(status===400 || status===422) throw Error('aiBadRequest');
      if(status>=500) throw Error('aiServer');
      throw Error('aiUnavailable');
    }
    if(!result) throw Error('aiUnavailable');
    return result;
  }
  async function listModels(config,signal) {
    const found=new Set(),pages=new Set(),url=new URL(config.url);
    const google=config.id==='gemini',claude=config.id==='claude';
    if(google) url.searchParams.set('pageSize','100');
    if(claude) url.searchParams.set('limit','100');
    for(let page=0;page<10;page++) {
      const result=await request(config,url.href,signal);
      const rows=google?result.models:result.data;
      if(!Array.isArray(rows)) throw Error('aiNoModels');
      for(const item of rows.slice(0,1000)) {
        const raw=google?item?.name:item?.id;
        if(typeof raw!=='string' || raw.length>160 || raw.includes(config.key || '\0') || /[\x00-\x1f]/.test(raw)) continue;
        const id=google?raw.replace(/^models\//,''):raw.trim();
        if(!id || google && (!/^[\w.-]+$/.test(id) || !item.supportedGenerationMethods?.includes('generateContent') ||
           /(?:^|-)(?:tts|image|audio|live|embedding|robotics)(?:-|$)/i.test(id))) continue;
        if(claude && item.lifecycle==='retired') continue;
        if(config.id==='openai' && (!/^(?:gpt-|chatgpt-|o\d)/.test(id) ||
           /(?:audio|realtime|transcribe|tts|image|embedding|codex)/i.test(id))) continue;
        found.add(id);
      }
      const cursor=google?result.nextPageToken:claude && result.has_more?result.last_id:null;
      if(!cursor || typeof cursor!=='string' || pages.has(cursor) || cursor.length>2048) break;
      pages.add(cursor);url.searchParams.set(google?'pageToken':'after_id',cursor);
    }
    if(!found.size) throw Error('aiNoModels');
    return [...found];
  }
  async function send(config,kind,messages,signal,onUsage) {
    const contract=globalThis.flokyContract;
    const schema=kind==='map'?contract.mapSchema:kind==='check'?contract.schema:kind==='explain'?contract.explanation:null;
    const structured=!!schema;
    const system=structured?(kind==='map'?contract.mapInstructions:kind==='check'?contract.instructions:contract.explainInstructions)+
      '\nJSON Schema: '+JSON.stringify(schema):kind==='test'?'Reply with OK only.':conversation;
    const claude=config.id==='claude',google=config.id==='gemini';
    let body={model:config.model,messages};
    if(claude) {
      body.system=system;body.max_tokens=kind==='map'?8192:structured?4096:kind==='chat'?2048:512;
    } else if(google) {
      body={systemInstruction:{parts:[{text:system}]},contents:messages.map(m=>({
        role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}))};
    } else {
      body.messages=[{role:'system',content:system},...messages];
    }
    if(structured && capabilities[config.id].output==='json') body.generationConfig={responseMimeType:'application/json'};
    if(structured && capabilities[config.id].output==='json_schema')
      body.response_format={type:'json_schema',json_schema:{name:'floky_'+kind,strict:true,schema}};
    const result=await request(config,config.url,signal,body);
    const tokens=result.usage?.total_tokens;
    if(Number.isSafeInteger(tokens) && tokens>=0) onUsage?.(tokens);
    const text=google?result.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text).join(''):
      claude?result?.content?.filter(item=>item.type==='text').map(item=>item.text).join(''):result?.choices?.[0]?.message?.content;
    if(!text?.trim?.() && !result.error) throw Error('aiEmpty');
    if(typeof text!=='string' || !text.trim() || text.length>(structured && kind!=='map'?12000:32000)) throw Error('aiUnavailable');
    return structured?text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'):text;
  }
  function create({make,msg,agentEvent}) {
    const form=make('div','ai-provider'),select=make('select','ai-service');
    for(const [id,[name]] of Object.entries(providers)) select.add(new Option(id==='other'?msg('aiOther'):name,id));
    const base=make('input','ai-base'),model=make('input','ai-model'),key=make('input','ai-secret');
    base.placeholder='https://example.com/v1';key.type='password';
    for(const field of [base,model,key]) {field.autocomplete='off';field.spellcheck=false;}
    function label(title,field) {
      const el=make('label','',msg(title));el.append(field);return el;
    }
    const urlLabel=label('aiBase',base);
    const note=make('small','',msg('aiPrivacy')),care=make('small','ai-care',msg('aiDataCare'));
    const picker=make('select','ai-model-options'),models=make('div','ai-models');
    const load=make('button','ai-load',msg('aiFetchModels')),hint=make('small','ai-model-hint');
    load.type='button';load.title=msg('aiFetchHint');
    hint.setAttribute('role','status');model.setAttribute('aria-label',msg('aiManual'));
    models.append(label('agentModel',picker),load);
    form.append(label('aiService',select),urlLabel,label('aiKey',key),models,model,hint,note,care);
    function options(ids,live=false) {
      const selected=model.value;
      picker.replaceChildren(...ids.map(id=>new Option(id,id)),new Option(msg('aiManual'),''));
      picker.value=ids.includes(selected)?selected:ids[0] || '';
      model.hidden=!!picker.value;
      if(model.hidden) model.value=picker.value;
      hint.textContent=live?msg('aiFetched',String(ids.length)):ids.length?msg('aiRecommended'):msg('aiFetchHint');
    }
    picker.onchange=()=>{
      model.hidden=!!picker.value;
      if(model.hidden) model.value=picker.value;
      else {model.focus();model.select();}
    };
    function defaults() {
      const id=select.value;
      model.value=providers[id][2];
      options([model.value,...(examples[id] || [])].filter(Boolean));
    }
    select.onchange=()=>{
      const [,address]=providers[select.value];
      urlLabel.hidden=!!address;
      care.hidden=select.value!=='gemini';
      base.value=address;key.value='';delete hint.dataset.live;defaults();
      model.placeholder=msg('aiModelHint');
    };
    base.oninput=()=>{key.value='';defaults();};
    key.oninput=()=>{if(hint.dataset.live) {delete hint.dataset.live;defaults();}};
    select.onchange();
    let current,operation,history=[];
    function interrupt() {operation?.abort();}
    function reset() {
      interrupt();operation=current=null;history=[];key.value='';delete hint.dataset.live;defaults();
    }
    async function run(config,kind,input,signal) {
      if(signal?.aborted) throw Error('agentStopped');
      if(operation) throw Error('goalAiBusy');
      const request=operation=new AbortController();
      const stop=()=>request.abort();
      let expired=false;
      const timer=setTimeout(()=>{expired=true;stop();},kind==='models'?20000:capabilities[config.id].timeout);
      signal?.addEventListener('abort',stop,{once:true});
      try {
        const text=kind==='models'?await listModels(config,request.signal):await send(config,kind,input,request.signal);
        if(request.signal.aborted || operation!==request) throw Error('agentStopped');
        return text;
      } catch(e) {
        if(expired) throw Error('aiTimeout');
        if(request.signal.aborted) throw Error('agentStopped');
        throw Error(errorCode(e));
      } finally {
        clearTimeout(timer);signal?.removeEventListener('abort',stop);
        if(operation===request) operation=null;
      }
    }
    async function connect(valid,listing=false) {
      let config;
      try {config=configure(select.value,base.value,model.value,key.value,listing);}
      catch(e) {throw Error(e.message==='aiKeyRequired'?'aiKeyRequired':'aiInvalid');}
      const granted=await chrome.permissions.request({origins:[config.origin]}).catch(()=>false);
      if(!valid()) return;
      if(!granted) throw Error('aiDenied');
      if(listing) {
        const ids=await run(config,'models');
        if(valid()) {options(ids,true);hint.dataset.live='true';}
        return;
      }
      await run(config,'test',[{role:'user',content:'OK'}]);
      if(valid()) {current=config;key.value='';}
    }
    function ask(text) {
      if(operation || !current) return false;
      const session=current;
      const input=[...history,{role:'user',content:text}];
      const answer=run(session,'chat',input);
      answer.then(reply=>{
        if(current!==session) return;
        history=[...input,{role:'assistant',content:reply}].slice(-8);
        agentEvent({type:'agentDelta',item:'provider',text:reply});
        agentEvent({type:'agentEnd',state:'done'});
      },e=>{
        if(current===session) agentEvent({type:'agentEnd',state:e.message==='agentStopped'?'stopped':'failed',error:e.message});
      });
      return true;
    }
    return {form,select,load,picker,connect,reset,ask,interrupt,
      get active(){return !!current;},get name(){return current?.id==='other'?new URL(current.url).host:current?.label;},
      get summary(){return [current?.label,current?.model].join(' · ');},
      goal:(text,signal,sample=false)=>run(current,sample==='map'?'map':sample==='explain'?'explain':sample?'sample':'check',[{role:'user',content:text}],signal)};
  }
  return {configure,send,create,listModels,errorCode,capabilities};
})();
