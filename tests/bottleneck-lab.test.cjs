const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const seed=require('../scripts/bottleneck-pdi-lab');
const key=n=>n.toString(16).padStart(32,'0');
function lab(outbound='false'){
  const origin='https://dev111.service-now.com',url=origin+'/now/workflow-studio';
  const db=[],edits=[],groups=['Incident Management','Change Management','Data Manager Admin Users']
    .map((name,i)=>({sys_id:key(i+1),name,active:'true'}));
  const fetch=async(raw,opts)=>{
    const u=new URL(raw);
    assert.equal(u.origin,origin);
    const [,, , ,table,id]=u.pathname.split('/');
    const values=opts.body?JSON.parse(opts.body):null;
    let result;
    if(table==='sys_properties')result=[{sys_id:key(10),name:'glide.email.smtp.active',value:outbound}];
    else if(table==='sys_user_group')result=groups;
    else{
      assert.ok(['sc_task','sc_req_item','sc_request'].includes(table));
      if(opts.method==='POST'){
        assert.ok(!values.cat_item);
        result={...values,table,sys_id:key(20+db.length)};db.push(result);
      }else if(opts.method==='PATCH'){
        const row=db.find(x=>x.sys_id===id&&x.table===table);
        assert.ok(row);
        result=Object.assign(row,values);edits.push(values);
      }else result=id?db.find(x=>x.sys_id===id):db.filter(x=>x.table===table);
    }
    return Response.json({result});
  };
  const run=vm.runInNewContext('('+seed.toString()+')',{window:{g_user:{userID:key(99)}},location:{href:url,origin},fetch,AbortSignal,URLSearchParams});
  return {run:mode=>run(url,'FLKBN1234567890',mode),db,edits};
}
test('PDI lab refuses active email and duplicate batches, preflight is read only',async()=>{
  const denied=lab('true');
  assert.match((await denied.run('create')).error,/outbound/);
  assert.equal(denied.db.length,0);
  const f=lab();
  assert.equal((await f.run('check')).smtp,'disabled');
  assert.equal(f.db.length,0);
  const r=await f.run('create');
  assert.equal(r.error,undefined);
  assert.equal(r.created,27);
  assert.equal(r.updated,19);
  assert.equal(r.counts.sc_task,12);
  assert.equal(r.counts.sc_req_item,10);
  assert.equal(r.counts.sc_request,5);
  assert.match((await f.run('create')).error,/duplicate/);
  assert.equal(f.db.length,27);
  f.db.splice(19);
  const resumed=await f.run('resume');
  assert.equal(resumed.created,8);
  assert.equal(f.db.length,27);
});
