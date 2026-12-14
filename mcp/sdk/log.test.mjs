import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {changeLog,listLogs,storedHash,logSnapshot,digest} from './log.mjs';
import {session} from './session.mjs';
import {targetOf,requireAdmin,beginLogin} from './instance.mjs';
import {build} from './project.mjs';

const target={origin:'https://dev123456.service-now.com',user:'a'.repeat(32),flow:'b'.repeat(32),name:'QA'};
const log='c'.repeat(32),set='d'.repeat(32),setName='Test',suffix=' {{Created_1.current.number}}';
function source(text='Old',tail=suffix){
  const inputs=[{name:'log_level',value:'info',scriptActive:false},
    {name:'log_message',value:text+tail,displayValue:text+tail,scriptActive:false,parameter:{type:'string'}}];
  const data=gzipSync(JSON.stringify(inputs)).toString('base64');
  return '<record_update sys_domain="global" table="sys_hub_flow"><sys_hub_flow action="INSERT_OR_UPDATE">'+
    '<sys_id>'+target.flow+'</sys_id><sys_scope>global</sys_scope><sys_package>global</sys_package>'+
    '<active>false</active><status>draft</status><name>QA</name><run_as>user</run_as><version_record>7</version_record></sys_hub_flow>'+
    '<sys_hub_action_instance_v2 action="delete_multiple" query="flow='+target.flow+'"/>'+
    '<sys_hub_action_instance_v2 action="INSERT_OR_UPDATE"><sys_id>'+log+'</sys_id><flow>'+target.flow+'</flow>'+
    '<order>1</order><sys_scope>global</sys_scope><action_type>'+logSnapshot+'</action_type><values>'+data+'</values></sys_hub_action_instance_v2>'+
    '<sys_documentation action="INSERT_OR_UPDATE"><sys_id>'+'e'.repeat(32)+'</sys_id><label>Keep</label></sys_documentation></record_update>';
}
test('preserves pills, labels, existing version and IDs, never packages delete directives',()=>{
  const d=changeLog(source(),target,log,'수정 & QA');
  assert.equal(d.before.suffix,suffix);
  assert.doesNotMatch(d.payload,/delete_multiple|sys_documentation/);
  assert.equal(d.expected,storedHash(source('수정 & QA'),target,log));
  assert.notEqual(d.expected,storedHash(source('수정 & QA').replace('Keep','Missing'),target,log));
  assert.equal(listLogs(source('Simple',''),target)[0].suffix,'');
  for(const v of ['','Old','{{unsafe}}','fd_script:1','\n','\u202e','x'.repeat(501)])
    assert.throws(()=>changeLog(source(),target,log,v));
  for(const xml of [source().replace('false','true'),source().replace('draft','published'),source().replace('global</sys_scope>','x</sys_scope>'),
    source().replace(logSnapshot,target.flow),source('Old',' {{Other.secret}}'),source().replace('delete_multiple','DELETE')])
    assert.throws(()=>changeLog(xml,target,log,'new'));
});
test('rejects other origins and verifies the session user and real admin grant',async()=>{
  for(const origin of ['https://prod.service-now.com','https://dev123.service-now.com.evil','http://dev1.service-now.com'])
    assert.throws(()=>targetOf({...target,origin}));
  const role={user:target.user,'role.name':'admin',state:'active'};
  const client={getHost:()=>new URL(target.origin),fetch:async()=>({ok:true,json:async()=>({result:{user_sys_id:target.user}})}),
    queryTable:async()=>({records:[role]})};
  await requireAdmin(client,target);
  await assert.rejects(requireAdmin(client,{...target,user:log}),/identity/);
  role.state='inactive';await assert.rejects(requireAdmin(client,target),/admin/);
  const login=new URL((await beginLogin(target)).url);
  assert.equal(login.origin,target.origin);assert.equal(login.searchParams.get('code_challenge_method'),'S256');
});
test('real SDK 4.15 configuration build keeps the reviewed file intact',async()=>{
  const {payload}=changeLog(source(),target,log,'New');
  const pkg=await build(target.flow,payload);
  try {await pkg.verify();assert.equal(pkg.hash,digest(payload));} finally {await pkg.dispose();}
});
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'floky-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const data={xml:source(),sets:[{sys_id:set,name:setName}],identity:'identity',updates:[]};
  let time=1;
  const calls=[];
  const open=()=>{
    const api={inspect:async()=>structuredClone(data)};
    const client=session(root,api,async(flow,payload)=>({
      hash:digest(payload),verify:async()=>{},dispose:async()=>{},
      async install(alias,selected){
        calls.push(selected);
        if(data.down)throw Error('interrupted');
        data.xml=source('New');
        data.updates=[{update_set:set,sys_id:log,payload:data.partial?source():data.xml}];
      }
    }),()=>time);
    t.after(()=>client.close());
    return (op,extra={})=>client.receive({op,target,...extra});
  };
  const send=open();
  await send('inspect');
  const {request}=await send('prepare',{log,text:'New',set});
  return {data,root,open,send,calls,request,expire(){time+=600001;}};
}
test('one reviewed installation with readback, rejects replay and unrelated targets',async t=>{
  const {send,calls,request,root}=await fixture(t);
  assert.equal(calls.length,0);
  await assert.rejects(send('approve',{request,target:{...target,user:set}}),/identity/);
  await assert.rejects(send('approve',{request:'wrong'}),/expired/);
  assert.equal((await send('approve',{request})).state,'completed');
  await assert.rejects(send('approve',{request}),/expired/);
  assert.deepEqual(calls,[set]);assert.deepEqual(await readdir(root),[]);
});
for(const mode of ['cancel','expire','set','child']){
  test(mode+' blocks installation',async t=>{
    const f=await fixture(t);
    if(mode==='cancel')await f.send('cancel');
    if(mode==='expire')f.expire();
    if(mode==='set')f.data.sets[0].name='Renamed';
    if(mode==='child')f.data.xml=source('Other');
    await assert.rejects(f.send('approve',{request:f.request}),/expired|conflict/);
    assert.equal(f.calls.length,0);
  });
}
for(const state of ['unknown','partial']){
  test(state+' survives restart and permits only reconciliation',async t=>{
    const f=await fixture(t);
    f.data.down=state==='unknown';f.data.partial=state==='partial';
    assert.equal((await f.send('approve',{request:f.request})).state,state);
    const again=f.open();
    assert.equal((await again('inspect')).state,state);
    await assert.rejects(again('prepare',{log,set,text:'New'}));
    f.data.xml=source('New');f.data.updates=[{update_set:set,sys_id:log,payload:f.data.xml}];
    assert.equal((await again('verify')).state,'completed');
    assert.deepEqual(f.calls,[set]);
  });
}
