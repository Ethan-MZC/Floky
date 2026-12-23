// Development fixture only. Never import into a distribution. Run from a
// temporary test panel bound to the PDI, not from the product's reader.
async function seedCatalogLab(url,batch,mode) {
  if(!/^https:\/\/dev\d+\.service-now\.com$/.test(location.origin) || location.href!==url ||
     !/^FLKBN\d{10}$/.test(batch) || !['check','create','resume','inspect'].includes(mode))return {error:'scope'};
  const id=v=>typeof v==='string' && /^[a-f0-9]{32}$/.test(v);
  const headers={Accept:'application/json','Content-Type':'application/json'};
  if(window.g_ck)headers['X-UserToken']=window.g_ck;
  const signal=AbortSignal.timeout(150000),prefix=batch+'-';
  const made=new Map(),existing=new Map(),summary={batch,created:0,updated:0,skipped:[]};
  let stage='check',account;
  const check=(ok,key)=>{if(!ok)throw Error(key);};
  const call=async(path,method='GET',values)=>{
    check(location.href===url && (!window.g_user?.userID || !account || window.g_user.userID===account),'stale');
    const res=await fetch(location.origin+path,{method,headers,signal,credentials:'same-origin',cache:'no-store',
      redirect:'error',body:values?JSON.stringify(values):undefined});
    check(res.ok,'http'+res.status);
    return (await res.json()).result;
  };
  const user=async()=>window.g_user?.userID || (await call('/api/now/ui/user/current_user')).user_sys_id;
  const table='/api/now/table/';
  const params=(fields,opts={})=>new URLSearchParams({sysparm_fields:'sys_id,'+fields,
    sysparm_exclude_reference_link:'true',sysparm_display_value:'false',...opts});
  const get=async(name,query,fields)=>{
    const result=await call(table+name+'?'+params(fields,{sysparm_query:query,sysparm_limit:'60'}));
    check(Array.isArray(result) && result.every(x=>id(x.sys_id)) && result.length<60,'read');
    return result;
  };
  async function safeMail(){
    stage='outbound';
    const props=await get('sys_properties','name=glide.email.smtp.active','name,value');
    check(props.length===1 && props[0].name==='glide.email.smtp.active' && ['false','0'].includes(props[0].value),'unknown');
    summary.smtp='disabled';
  }
  const base='number,correlation_id,state,active,short_description,sys_created_by';
  const byType={sc_request:'',sc_req_item:',request,cat_item,approval',sc_task:',request_item,assignment_group,assigned_to'};
  async function inspect(){
    const counts={},states={};
    for(const [name,extra] of Object.entries(byType)){
      stage='read '+name;
      const rows=await get(name,'correlation_idSTARTSWITH'+prefix,base+extra);
      check(rows.every(r=>r.correlation_id?.startsWith(prefix)),'scope');
      counts[name]=rows.length;
      for(const r of rows){
        const key=r.correlation_id.slice(prefix.length);
        check(/^[RIT]\d\d$/.test(key) && !states[key],'duplicate');
        existing.set(key,{name,row:r});
        states[key]=[r.state,r.active,r.approval].filter(Boolean).join('/');
      }
    }
    summary.counts=counts;
    summary.states=states;
  }
  try{
    account=await user();
    check(id(account),'account');
    await inspect();
    if(mode==='inspect')return summary;
    await safeMail();
    stage='groups';
    const names=['Incident Management','Change Management','Data Manager Admin Users'];
    const groups=await get('sys_user_group','nameIN'+names.join(',')+'^active=true','name,active');
    const [a,b,c]=names.map(n=>{
      const found=groups.filter(g=>g.name===n && g.active==='true');
      check(found.length===1,'group');
      return found[0].sys_id;
    });
    summary.groups=3;
    if(mode==='check')return summary;
    if(mode==='resume'){
      check(existing.size===19 && !existing.has('T07') && existing.has('I07'),'duplicate');
    }else check(!existing.size,'duplicate');
    const create=async(key,title,attrs={})=>{
      const name={R:'sc_request',I:'sc_req_item',T:'sc_task'}[key[0]];
      stage='create '+key;
      const values={correlation_id:prefix+key,short_description:'['+batch+'] '+title,...attrs};
      const prior=existing.get(key);
      if(prior)check(prior.name===name && prior.row.short_description===values.short_description &&
        prior.row.sys_created_by===existing.get('I07').row.sys_created_by,'stale');
      const row=prior?.row || await call(table+name+'?'+params(base+byType[name]),'POST',values);
      check(id(row?.sys_id) && row.correlation_id===values.correlation_id,'write');
      check(!attrs.request || row.request===attrs.request && !row.cat_item,'parent');
      check(!attrs.request_item || row.request_item===attrs.request_item,'parent');
      made.set(key,{name,row});
      if(!prior)summary.created++;
      return row.sys_id;
    };
    const change=async(key,attrs)=>{
      stage='update '+key;
      const {name,row}=made.get(key);
      check(id(row.sys_id) && row.correlation_id===prefix+key && await user()===account,'stale');
      const path=table+name+'/'+row.sys_id+'?'+params(base+byType[name]+',sys_mod_count');
      const before=await call(path);
      check(before?.sys_id===row.sys_id && before.correlation_id===prefix+key,'stale');
      let result;
      try{result=await call(path,'PATCH',attrs);}
      catch(e){
        if(e.message!=='http403')throw e;
        summary.skipped.push(key+' '+Object.keys(attrs).join(','));
        return;
      }
      check(result?.sys_id===row.sys_id && result.correlation_id===prefix+key,'write');
      summary.updated++;
    };
    const titles=['VPN access · ownership bounce','Laptop provisioning · parallel work','ERP role · approval wait',
      'Database access · resubmission','Onboarding · residual work','Badge · pending vendor','SSO · returned to queue',
      'Hardware · complete','Software · reopened','Shared folder · cancelled'];
    // Standalone simulated requests, with no catalog item, requested
    // fulfillment Flow, order, approval recipient or manual audit entries.
    for(let i=0;i<5;i++){
      const num=x=>String(x).padStart(2,'0');
      const req=await create('R'+num(i+1),'ITSM scenario '+(i+1),{requested_for:account});
      for(const k of [2*i+1,2*i+2]){
        const item=await create('I'+num(k),titles[k-1],{request:req});
        if(k===3)continue;
        const task=(n,title,group,fields={})=>create('T'+num(n),title,{request_item:item,assignment_group:group,...fields});
        const due=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,19).replace('T',' ');
        await task(k,titles[k-1],[a,b,c][i%3],k===1?{due_date:due(-1)}:
          k===7?{assignment_group:''}:k===6?{due_date:due(0.25)}:{});
        if(k===2){await task(11,'Laptop provisioning · imaging',b);await task(12,'Laptop provisioning · delivery',c);}
        if(k===5)await task(13,'Onboarding · follow-up',b);
      }
    }
    await safeMail();
    for(const [key,values] of [
      ['T01',{assignment_group:b}],['T07',{assigned_to:account}],['I03',{approval:'requested'}],['I04',{approval:'requested'}],
      ['T06',{state:'-5'}],['T09',{state:'3'}],['T07',{assigned_to:'',assignment_group:c}],['T11',{state:'3'}],
      ['T01',{assignment_group:a}],['I04',{approval:'rejected'}],['T08',{state:'3'}],
      ['I05',{state:'3',active:'false'}],['T06',{state:'2'}],['T09',{state:'1',active:'true'}],
      ['I04',{approval:'requested'}],['I08',{state:'3',active:'false'}],['T10',{state:'7'}],
      ['T12',{state:'3'}],['I04',{approval:'approved'}]
    ])await change(key,values);
    await inspect();
    return summary;
  }catch(e){
    const reason=/^(stale|scope|unknown|account|write|duplicate|parent|group|read|http\d{3})$/.test(e.message)?e.message:'incomplete';
    return {...summary,error:stage+' '+reason};
  }
}
if(typeof module!=='undefined')module.exports=seedCatalogLab;
