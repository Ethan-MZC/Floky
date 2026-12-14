import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {intent,empty,changeDraft,draftHash,mailSnapshot} from './draft.mjs';
import {session} from './session.mjs';
import {parse,unpack,value,digest} from './log.mjs';

const target={origin:'https://dev123.service-now.com',user:'a'.repeat(32),flow:'b'.repeat(32),name:'QA'};
const set='c'.repeat(32),draft={kind:'notify_existing',subject:'QA 1214 & "확인"'};
const metadata='<sys_documentation action="INSERT_OR_UPDATE"><sys_id>'+'e'.repeat(32)+'</sys_id><label>Keep</label></sys_documentation>';
const xml='<record_update sys_domain="global" table="sys_hub_flow"><sys_hub_flow action="INSERT_OR_UPDATE">'+
  '<sys_id>'+target.flow+'</sys_id><type>flow</type><name>QA</name><internal_name>keep_me</internal_name>'+
  '<sys_scope>global</sys_scope><sys_package>global</sys_package><active>false</active><run_as>user</run_as>'+
  '<status>draft</status><label_cache>[{"name":"old"}]</label_cache></sys_hub_flow>'+
  '<sys_hub_action_instance_v2 action="delete_multiple"/>'+metadata+'</record_update>';
const withMetadata=payload=>payload.replace('</record_update>',metadata+'</record_update>');
const withLabels=text=>xml.replace('[{"name":"old"}]',text);
test('empty Studio label cache accepts null or empty values and rejects malformed data',()=>{
  for(const text of ['null','', '  ', '[]'])assert.deepEqual(empty(withLabels(text),target).labels,[]);
  for(const text of ['{}','[null]','broken'])assert.throws(()=>empty(withLabels(text),target),/unsupported/);
});
test('fresh Global draft with a JSON null cache reaches email review after choosing an Update Set',async t=>{
  const root=await mkdtemp(join(tmpdir(),'floky-fresh-'));
  const data={identity:'test',xml:withLabels('null'),sets:[{sys_id:set,name:'QA set'}],updates:[]};
  const client=session(root,{inspect:async()=>structuredClone(data)},async(flow,payload)=>{
    const labels=JSON.parse(value(parse(payload,target).flow,'label_cache'));
    assert.ok(labels.some(x=>x.name==='Created_1.current.caller_id'));
    assert.ok(labels.some(x=>x.name.endsWith('.Record.assigned_to.email')));
    return {dispose:async()=>{},install:async()=>assert.fail('unapproved install')};
  });
  t.after(async()=>{await client.close();await rm(root,{recursive:true,force:true});});
  assert.equal((await client.receive({op:'inspect',target,draft})).state,'editor');
  const review=await client.receive({op:'prepare',target,set});
  assert.equal(review.state,'review');assert.equal(review.set,set);
  assert.deepEqual(review.after,draft);
  assert.equal((await client.receive({op:'cancel',target})).state,'cancelled');
  assert.deepEqual(await readdir(root),[]);
});
test('empty draft rejects other scopes, active flows, existing steps, scripts and recipient overrides',()=>{
  for(const input of [{...draft,to:'x'}, {...draft,subject:'{{Created_1.current}}'}, {...draft,subject:'javascript:test()'},
    {...draft,subject:''},{kind:'incident_created',script:'x'}, {kind:'build_incident',priority:9,message:'abc'}])
    assert.throws(()=>intent(input),/invalidDraft/);
  for(const source of [xml.replace('false','true'),xml.replace('>global<','>other<'),xml.replace('>flow<','>subflow<')])
    assert.throws(()=>empty(source,target));
  assert.throws(()=>empty(xml.replaceAll('sys_documentation','sys_hub_trigger_instance_v2'),target),/notEmpty/);
});
test('Fluent builds a single combined approval with guarded email and preserves the original Flow',async t=>{
  const root=await mkdtemp(join(tmpdir(),'floky-empty-'));
  const data={identity:'test',xml,sets:[{sys_id:set,name:'QA set'}],updates:[]};
  let calls=0;
  const client=session(root,{inspect:async()=>structuredClone(data)},async(flow,payload)=>{
    assert.equal(flow,target.flow);
    assert.doesNotMatch(payload,/delete_multiple|sys_documentation|FlokyPlaceholder|floky_draft_template/);
    assert.match(payload,/keep_me/);assert.match(payload,/old/);
    const {rows}=parse(payload,target);
    assert.equal(rows.length,5);
    const [trigger,lookup,gate,mail]=rows.slice(1);
    assert.equal(value(trigger,'trigger_type'),'record_create');
    assert.equal(value(mail,'action_type'),mailSnapshot);
    assert.equal(value(mail,'parent_ui_id'),value(gate,'ui_id'));
    const get=(row,name)=>{
      const data=unpack(value(row,'values'));
      return (data.inputs??data).find(x=>x.name===name).value;
    };
    const email='{{'+value(lookup,'ui_id')+'.Record.assigned_to.email}}';
    assert.equal(get(mail,'ah_to'),email);
    assert.equal(get(mail,'ah_subject'),draft.subject);
    assert.equal(get(gate,'condition'),'{{'+value(lookup,'ui_id')+'.Record}}ISNOTEMPTY^'+email+'ISNOTEMPTY');
    assert.equal(get(lookup,'conditions'),'caller_id={{Created_1.current.caller_id}}^active=true^number!={{Created_1.current.number}}');
    return {hash:digest(payload),verify:async()=>{},dispose:async()=>{},install:async()=>{
      calls++;
      data.xml=withMetadata(payload);
      data.updates=[{update_set:set,sys_id:'f'.repeat(32),payload:data.xml}];
    }};
  });
  t.after(async()=>{await client.close();await rm(root,{recursive:true,force:true});});
  const send=(op,extra={})=>client.receive({op,target,...extra});
  await assert.rejects(send('inspect'),/noLog/);
  assert.deepEqual((await send('inspect',{draft})).draft,draft);
  const review=await send('prepare',{set,draft:{...draft,subject:'override'}});
  assert.deepEqual(review.after,draft);assert.equal(calls,0);
  await assert.rejects(send('approve',{request:'wrong'}),/expired/);
  assert.equal((await send('approve',{request:review.request})).state,'completed');
  await assert.rejects(send('approve',{request:review.request}),/expired/);
  await assert.rejects(send('inspect',{draft}),/notEmpty/);
  assert.equal(calls,1);assert.deepEqual(await readdir(root),[]);
});
for(const input of [{kind:'incident_created'},{kind:'build_incident',priority:2,message:'긴급'}])
  test('real SDK generates '+input.kind+' and detects unrelated changes',async()=>{
    const result=await changeDraft(xml,target,input);
    const readback=withMetadata(result.payload);
    assert.equal(result.ids.length,input.priority?3:1);
    assert.equal(draftHash(readback,target,result.ids),result.expected);
    assert.notEqual(draftHash(readback.replace('Keep','Changed'),target,result.ids),result.expected);
    assert.doesNotMatch(result.payload,/delete_multiple|sys_documentation/);
  });
