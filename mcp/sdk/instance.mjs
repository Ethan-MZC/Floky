import {createRequire} from 'node:module';
import {generators} from 'openid-client';
import {check,digest,id,logSnapshot} from './log.mjs';
import {lookupSnapshot,mailSnapshot} from './draft.mjs';
const require=createRequire(import.meta.url);
const {Connector}=require('@servicenow/sdk-api/connector');
const {LazyCredential}=require('@servicenow/sdk-api/credentials');
const auth=require('@servicenow/sdk-cli/dist/auth');
const {oAuthClient}=require('@servicenow/sdk-cli/dist/auth/OAuth/CodeGrant');
const redirect='/sdk-oauth.do';

export function targetOf(input) {
  const {origin,user,flow,name}=input||{};
  check(typeof origin==='string' && /^https:\/\/dev[0-9]+\.service-now\.com$/.test(origin) &&
    id(user) && id(flow) && typeof name==='string' && name.trim() && name.length<=200,'target');
  return {origin,user,flow,name};
}
export function aliasFor(target){
  return 'floky-'+digest(target.origin+'|'+target.user).slice(0,32);
}
export async function beginLogin(target) {
  const client=await oAuthClient(target.origin,redirect);
  const state=generators.state(),verifier=generators.codeVerifier(),until=Date.now()+300000;
  const url=client.authorizationUrl({state,redirect_uri:redirect,code_challenge:generators.codeChallenge(verifier),
    code_challenge_method:'S256',scope:''});
  return {url,async complete(code){
    check(typeof code==='string' && code.trim() && code.length<4096 && Date.now()<until,'login');
    const token=await client.oauthCallback(redirect,{code:code.trim(),state},
      {code_verifier:verifier,state,response_type:'code'});
    check(token.access_token && token.refresh_token && token.expires_at,'login');
    const cred=new LazyCredential(new URL(target.origin),()=>({type:'oauth',token:token.access_token,expiresAt:token.expires_at}));
    await requireAdmin(new Connector(cred),target);
    await auth.storeCredentials(aliasFor(target),{instanceUrl:target.origin,type:'oauth',access_token:token.access_token,
      token_type:token.token_type,refresh_token:token.refresh_token,expires_at:token.expires_at},false);
  }};
}
export async function disconnect(target) {
  const alias=aliasFor(target);
  if((await auth.fetchCredentials()).has(alias))await auth.removeCredentials(alias);
}
async function query(c,table,encodedQuery,fields,limit=100) {
  const result=await c.queryTable({table,encodedQuery,fields,limit,excludeReferenceLink:true,displayValue:'false'});
  check(!result.hasMore && Array.isArray(result.records),'incomplete');
  return result.records;
}
export async function requireAdmin(c,t) {
  check(c.getHost().origin===t.origin,'identity');
  const r=await c.fetch('/api/now/ui/user/current_user',{method:'GET',headers:{Accept:'application/json'}});
  check(r.ok,'login');
  const user=(await r.json()).result?.user_sys_id;
  check(id(user) && user===t.user,'identity');
  const roles=await query(c,'sys_user_has_role','user='+user+'^role.name=admin','user,role.name,state');
  check(roles.some(x=>x.user===user && x['role.name']==='admin' && x.state==='active'),'admin');
}
export async function inspect(t,setId,kind) {
  const alias=aliasFor(t),entry=(await auth.fetchCredentials()).get(alias);
  check(entry?.instanceUrl===t.origin && entry.type==='oauth','login');
  const c=new Connector(await auth.credentialProvider(alias));
  await requireAdmin(c,t);
  const q=(...params)=>query(c,...params);
  const flows=await q('sys_hub_flow','sys_id='+t.flow,'sys_id,name,sys_scope,sys_package,active,status,run_as,version_record');
  const f=flows[0];
  check(flows.length===1 && f.sys_id===t.flow && f.name===t.name && f.sys_scope==='global' && f.sys_package==='global' &&
    f.active==='false' && f.status==='draft' && f.run_as==='user','ineligible');
  const record='sys_hub_flow_'+t.flow;
  check(!(await q('sys_claim','metadata_update_name='+record,'sys_id')).length,'ineligible');
  const expected=kind==='notify_existing'?[[lookupSnapshot,'Look Up Record'],[mailSnapshot,'Send Email']]:
    kind==='incident_created'?[]:[[logSnapshot,'Log']];
  const defs=await Promise.all(expected.map(async ([key,name])=>{
    const rows=await q('sys_hub_action_type_snapshot','sys_id='+key,'sys_id,parent_action,parent_action.name,parent_action.sys_scope');
    check(rows.length===1 && rows[0].sys_id===key && rows[0]['parent_action.sys_scope']==='global' &&
      rows[0]['parent_action.name']===name,'unsupported');
    return rows[0];
  }));
  if(setId!==undefined)check(id(setId),'set');
  const sets=await q('sys_update_set','application=global^state=in progress'+(setId?'^sys_id='+setId:'^ORDERBYname'),
    'sys_id,name,application,state',500);
  check(sets.length && sets.every(s=>id(s.sys_id) && s.name && s.application==='global' && s.state==='in progress' &&
    (!setId || s.sys_id===setId)),'set');
  const xml=await c.unloadRecords([t.flow],'global');
  check(xml.length===1 && xml[0].sysId===t.flow && xml[0].tableName==='sys_hub_flow','incomplete');
  const updates=await q('sys_update_xml','name='+record,'name,update_set,sys_id,payload');
  check(updates.every(u=>u.name===record && id(u.update_set) && id(u.sys_id) && u.payload),'incomplete');
  return {xml:xml[0].content,sets,updates,identity:digest(JSON.stringify([t,f,defs]))};
}
