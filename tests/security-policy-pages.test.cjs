'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

const source=name=>fs.readFileSync(require.resolve('../enterprise/servicenow/'+name+'-policy-pages.js'),'utf8');
const seed=source('seed'),prepare=source('prepare');
const app='a'.repeat(32),scope='x_demo',root=scope+'.security.policy',registry=root+'.v2.banks';
const banks=['b'.repeat(32),'c'.repeat(32)];
const pages=banks.flatMap(batch=>Array.from({length:18},(_,i)=>root+'.v2.'+batch+'.'+i));
const legacy=JSON.stringify({revision:5,rules:[],flowFields:{}});
const flags={read_roles:'admin',write_roles:'admin',is_private:'1',ignore_cache:'1'};
const row=(name,value)=>({name,value,sys_scope:app,sys_package:app,type:'string',sys_mod_count:'0'});

function fixture(){
  const rows={[root]:{...row(root,legacy),...flags}},writes=[],log=[];
  const gs={
    hasRole:role=>role==='admin',getCurrentApplicationId:()=>app,
    getProperty:(name,fallback)=>rows[name]?.value??fallback,
    setProperty(name,value){
      assert.ok(!rows[name]);
      writes.push(name);
      rows[name]=row(name,value);
    },info:message=>log.push(message),print:message=>log.push(message)
  };
  class Record {
    constructor(table){this.table=table;}
    get(id){assert.equal(this.table,'sys_scope');this.data={scope};return id===app;}
    addQuery(key,name){assert.equal(this.table,'sys_properties');assert.equal(key,'name');this.name=name;}
    setLimit(count){assert.equal(count,2);}
    query(){this.data={...rows[this.name]};}
    next(){return !!this.data.name;}
    hasNext(){return false;}
    canRead(){return true;}
    canWrite(){return true;}
    getValue(key){return this.data[key];}
    getElement(key){return {canWrite:()=>key!==this.data.denied};}
    setValue(key,value){this.data[key]=value;}
    update(){
      if(this.data.fail) return null;
      rows[this.name]=this.data;
      writes.push(this.name);
      return this.name;
    }
  }
  function run(script,apply=false,ids=banks){
    let index=0;
    const body=script.replace("'x_floky'",JSON.stringify(scope)).replace("app = ''","app = '"+app+"'")
      .replace('var banks = [];','var banks = '+JSON.stringify(ids)+';')
      .replace('var apply = false;','var apply = '+apply+';');
    vm.runInNewContext(body,{global:{JSON},gs:{...gs,generateGUID:()=>banks[index++]},GlideRecordSecure:Record},
      {timeout:1000,contextCodeGeneration:{strings:false,wasm:false}});
  }
  return {rows,writes,gs,log,run};
}

test('policy storage dry runs are read-only and the directory is published last',()=>{
  const {rows,writes,log,run}=fixture();
  run(seed,false,[]);
  assert.ok(log[0].includes(JSON.stringify(banks)));
  assert.match(log[0],/create=37 apply=false/);
  assert.deepEqual(writes,[]);
  run(seed,true);
  assert.deepEqual(writes,[...pages,registry]);
  for(const name of writes) assert.equal(rows[name].value,'[]');
  writes.length=0;
  run(prepare);
  assert.match(log.at(-1),/protect=37 apply=false/);
  assert.deepEqual(writes,[]);
  run(prepare,true);
  assert.deepEqual(writes,[...pages,registry]);
  for(const name of writes){
    const value=name===registry?JSON.stringify(banks):'[]';
    assert.deepEqual(rows[name],{...row(name,value),...flags});
  }
  assert.equal(rows[root].value,legacy);
  writes.length=0;
  run(prepare,true,[]);
  assert.throws(()=>run(seed,true),/precondition/);
  assert.throws(()=>run(prepare,true,[...banks].reverse()),/different banks/);
  assert.deepEqual(writes,[]);
});

test('interrupted seeding and protection resume without touching completed pages',()=>{
  const {rows,writes,run}=fixture();
  rows[pages[0]]=row(pages[0],'[]');
  run(seed,true);
  assert.deepEqual(writes,[...pages.slice(1),registry]);
  writes.length=0;
  rows[pages[17]].fail=true;
  assert.throws(()=>run(prepare,true),/update failed/);
  assert.deepEqual(writes,pages.slice(0,17));
  assert.equal(rows[registry].value,'[]');
  writes.length=0;
  delete rows[pages[17]].fail;
  run(prepare,true);
  assert.deepEqual(writes,[...pages.slice(17),registry]);
  assert.equal(rows[registry].value,JSON.stringify(banks));
  assert.equal(rows[root].value,legacy);
});

test('wrong app, missing authority, active pages and invalid placeholders stop before any changes',()=>{
  const {gs,rows,run,writes}=fixture();
  const active=JSON.stringify({revision:6,format:'floky-pages-2',batch:banks[0]});
  rows[root].value=active;
  assert.throws(()=>run(seed,true),/precondition/);
  rows[root].value=legacy;
  assert.throws(()=>run(seed,true,[banks[0],banks[0]]),/precondition/);
  assert.deepEqual(writes,[]);
  run(seed,true);
  writes.length=0;
  rows[root].value=active;
  assert.throws(()=>run(prepare,true),/active page/);
  rows[root].value=legacy;
  const last=pages.at(-1);
  for(const change of [{sys_scope:'global'},{value:'existing'},{denied:'write_roles'},{read_roles:'other'}]){
    rows[last]={...row(last,'[]'),...change};
    assert.throws(()=>run(prepare,true),/Floky policy storage/);
  }
  rows[last]=row(last,'[]');
  gs.getCurrentApplicationId=()=> 'global';
  assert.throws(()=>run(prepare,true),/select target application/);
  gs.getCurrentApplicationId=()=>app;
  gs.hasRole=()=>false;
  for(const script of [seed,prepare]) assert.throws(()=>run(script,true),/Floky policy/);
  assert.deepEqual(writes,[]);
  assert.equal(rows[registry].value,'[]');
  assert.equal(rows[root].value,legacy);
});
