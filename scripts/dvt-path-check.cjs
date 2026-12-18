// Offline projection of the displayed 55-step graph. No PDI access or action invocation.
// A trace records *reaching* an action, never the success of its external effects.
const assert=require('node:assert/strict');
const {writeFileSync,mkdirSync}=require('node:fs');
const {join}=require('node:path');
const exits=['preGate','execution','postGate','clusterGate'];
const postStates=['failed','manual','closable'];
function inputs() {
  const cases=['incompatible','notApproved','noLock'].map(block=>({block}));
  // Bound the list to 0, 1 and 2 records. Omit outputs never read after an exit.
  function work(count,nodes) {
    if(count===nodes.length){
      for(const post of postStates)cases.push({count,nodes,post});
      return;
    }
    for(const failure of exits)cases.push({count,nodes:[...nodes,failure]});
    for(const kind of ['regular','canary'])work(count,[...nodes,kind]);
  }
  for(const n of [0,1,2])work(n,[]);
  return cases;
}
function trace({block,nodes,post}){
  const path=[1,2,3];
  if(block==='incompatible')return path.concat(4,5,6);
  path.push(7,8);
  if(block==='notApproved')return path.concat(9,10);
  path.push(11,12,13);
  if(block==='noLock')return path.concat(14,15,16);
  path.push(17,18);
  let loopFailed=false;
  for(const node of nodes){
    path.push(19,20);
    if(node==='preGate'){path.push(21,22,23);loopFailed=true;break;}
    path.push(24,25);
    if(node==='execution'){path.push(26,27,28);loopFailed=true;break;}
    path.push(29,30);
    if(node==='postGate'){path.push(31,32,33);loopFailed=true;break;}
    path.push(34,35);
    if(node==='clusterGate'){path.push(36,37);loopFailed=true;break;}
    path.push(38,39);
    if(node==='canary')path.push(40);
  }
  path.push(41,42);
  if(loopFailed)return path.concat(43,44);
  path.push(45,46,47,48);
  if(post==='failed')path.push(49,50);
  else {
    path.push(51);
    if(post==='manual')path.push(52);
  }
  return path.concat(53,54,55);
}
function analyze(){
  return inputs().map((input,index)=>{
    const path=trace(input);
    const at=n=>path.includes(n);
    const times=n=>path.filter(x=>x===n).length;
    const done=input.nodes?.filter(x=>['canary','regular'].includes(x))??[];
    const interrupted=input.nodes?.some(x=>exits.includes(x))??false;
    const releaseCalls=times(41)+times(54);
    const findings=[];
    if(input.block)assert(!at(17)&&!at(19)&&!at(55));
    else {
      assert.equal(times(19),input.nodes.length);
      assert.equal(times(38),done.length);
      assert.equal(times(40),done.filter(x=>x==='canary').length);
      assert(at(41)&&path.indexOf(41)<path.indexOf(42));
      if(interrupted) {
        const stop=path.findIndex(n=>[23,28,33,37].includes(n));
        assert(stop>=0 && path[stop+1]===41 && at(44)&&!at(47)&&!at(55));
      }
      if(input.post!=='closable'&&at(53))findings.push('closureStepWithoutClearance');
      if(input.post!=='closable'&&at(55))findings.push('completionLogWithoutClearance');
      if(releaseCalls>1)findings.push('repeatReleaseCall');
      if(!input.count&&at(47))findings.push('emptyWorkReachesVerification');
    }
    return {id:'PATH-'+String(index+1).padStart(2,'0'),input,path,releaseCalls,findings};
  });
}
if(require.main===module){
  const cases=analyze(),count=f=>cases.filter(f).length;
  const summary={cases:cases.length,early:count(x=>x.input.block),interrupted:count(x=>x.path.includes(44)),
    post:count(x=>x.path.includes(47)),...Object.fromEntries([...new Set(cases.flatMap(x=>x.findings))].map(f=>[f,count(x=>x.findings.includes(f))]))};
  const out=join(__dirname,'..','dist','benchmark-dvt');
  mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'paths.json'),JSON.stringify({summary,cases},null,2)+'\n');
  console.log(JSON.stringify(summary));
}
module.exports={inputs,trace,analyze};
