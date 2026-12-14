import {readFile,writeFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {id,check,digest,listLogs,changeLog,storedHash} from './log.mjs';
import * as sdk from './instance.mjs';
import {intent,empty,changeDraft,draftHash} from './draft.mjs';
import {build} from './project.mjs';

function otherSets(s,set) {
  const entries=s.updates.filter(u=>u.update_set!==set).map(u=>[u.update_set,u.sys_id,digest(u.payload)]);
  return digest(JSON.stringify(entries.sort()));
}
function version(s) {
  return digest(JSON.stringify([s.identity,digest(s.xml),otherSets(s,null)]));
}
function chosen(s,set) {
  const found=s.sets.filter(x=>x.sys_id===set);
  check(id(set) && found.length===1,'set');
  return found[0].name;
}
export function session(root,api=sdk,compile=build,now=Date.now) {
  let target,login,proposal,baseline,closed=false,busy=false,timeout;
  const key=()=>digest(target.origin+'|'+target.flow);
  const journal=()=>join(root,key()+'.pending');
  const owner=()=>sdk.aliasFor(target);
  async function pending(){
    try {return JSON.parse(await readFile(journal(),'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;}
  }
  async function dispose(){
    clearTimeout(timeout);
    const old=proposal; proposal=null;
    if(old)await old.pkg.dispose();
  }
  async function reconcile(job) {
    check(job.owner===owner(),'identity');
    try {
      const s=await api.inspect(target,job.set,job.kind);
      const updates=s.updates.filter(x=>x.update_set===job.set);
      const signature=xml=>job.ids?draftHash(xml,target,job.ids):storedHash(xml,target,job.log);
      const actual=signature(s.xml);
      if(actual===job.expected && updates.length===1 &&
        signature(updates[0].payload)===actual && otherSets(s,job.set)===job.others &&
        chosen(s,job.set)===job.setName) {
        if((await pending())?.request===job.request)await unlink(journal());
        return {state:'completed',request:job.request,set:job.set,setName:job.setName};
      }
      return {state:version(s)===job.base?'unknown':'partial'};
    }catch(e){if(e.message==='login')throw e;return {state:'unknown'};}
  }
  async function handle(m) {
    const t=sdk.targetOf(m.target);
    if(!target)target=t;
    check(JSON.stringify(target)===JSON.stringify(t),'identity');
    if(m.op==='cancel'){login=null;baseline=null;await dispose();return {state:'cancelled'};}
    if(m.op==='logout'){await dispose();login=baseline=null;await api.disconnect(target);return {state:'disconnected'};}
    if(m.op==='authorize'){
      await dispose();baseline=null;login=await api.beginLogin(target);
      return {state:'authorize',url:login.url};
    }
    if(m.op==='login'){
      const l=login;login=null;check(l,'login');await l.complete(m.code);
    }
    if(m.op==='inspect'||m.op==='login'||m.op==='verify') {
      await dispose();baseline=null;
      const job=await pending();
      if(job)return reconcile(job);
      const draft=m.draft===undefined?undefined:intent(m.draft);
      const s=await api.inspect(target,undefined,draft?.kind);
      if(draft)empty(s.xml,target);
      const editor=draft?{draft}:{logs:listLogs(s.xml,target)};
      baseline={version:version(s),sets:s.sets,draft};
      return {state:'editor',...editor,sets:s.sets.map(x=>({id:x.sys_id,name:x.name}))};
    }
    if(m.op==='prepare'){
      await dispose();
      check(baseline && !(await pending()),'conflict');
      const setName=chosen(baseline,m.set);
      const s=await api.inspect(target,m.set,baseline.draft?.kind);
      check(version(s)===baseline.version && chosen(s,m.set)===setName,'conflict');
      const delta=baseline.draft?await changeDraft(s.xml,target,baseline.draft):changeLog(s.xml,target,m.log,m.text);
      const pkg=await compile(target.flow,delta.payload);
      if(closed){await pkg.dispose();throw Error('closed');}
      const request=randomUUID();
      const job={request,owner:owner(),kind:baseline.draft?.kind,ids:delta.ids,log:delta.ids?undefined:m.log,set:m.set,setName,expected:delta.expected,
        base:version(s),others:otherSets(s,m.set),hash:digest(delta.payload)};
      proposal={pkg,job,expires:now()+600000};
      timeout=setTimeout(()=>{if(!busy)void dispose().catch(()=>{});},600000);
      timeout.unref();
      return {state:'review',request,setName,set:m.set,before:delta.before,after:delta.after};
    }
    check(m.op==='approve' && proposal && m.request===proposal.job.request,'expired');
    const {job,pkg,expires}=proposal;
    proposal=baseline=null;clearTimeout(timeout);
    try {
      check(now()<expires && !(await pending()),'expired');
      const current=await api.inspect(target,job.set,job.kind);
      check(version(current)===job.base && chosen(current,job.set)===job.setName,'conflict');
      await pkg.verify();
      check(!closed && pkg.hash===job.hash && now()<expires,'expired');
      // The exclusive, per-Flow marker survives a host crash. Only readback can clear it.
      try{await writeFile(journal(),JSON.stringify(job),{flag:'wx',mode:0o600});}
      catch{throw Error('conflict');}
      if(closed){await unlink(journal());throw Error('closed');}
      try {await pkg.install(owner(),job.set);}
      catch { /* A transport failure can still mean the request was committed. */ }
      return await reconcile(job);
    } finally {await pkg.dispose();}
  }
  return {async receive(m){
    check(!busy && !closed,'busy');
    busy=true;
    try{return await handle(m);}finally{busy=false;}
  },async close(){closed=true;login=null;await dispose();}};
}
