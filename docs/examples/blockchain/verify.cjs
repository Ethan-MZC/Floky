'use strict';

// Project just the synthetic fixture vocabulary into the extension's saved
// review. No Studio session, script execution, action calls or field values.
for (const file of ['review-paths','review-evidence','flow-review','verification-contract',
  'workflow-verification','workflow-model']) require('../../../extension/'+file+'.js');

const required={
  lookup:['table','conditions'],if:['condition'],email:['ah_to','ah_body'],
  log:['log_message'],http:['url','body'],write:['table_name','values']
};
const pending=(code,step=0)=>({ok:false,verdict:'INCONCLUSIVE',cases:[],
  issues:[{code,step}],links:0,unknown:1});

function project(step,order,goal) {
  const {id,kind,parent=''}=step,values=step.inputs??{};
  const row={id,parent,order,record:id,type:kind==='if'?'logic':'action',inputs:[]};
  if (kind==='lookup') {
    row.effect='lookup';
    row.verifiedAction=true;
  }
  for (const name of new Set([...required[kind],...Object.keys(values)])) {
    const raw=values[name]??'',refs=[];
    if (typeof raw!=='string') {row.partial=true;continue;}
    const rest=raw.replace(/\{\{([\w-]+)\.([\w-]+(?:\.[\w-]+)*)\}\}/g,(_,source,output)=>{
      refs.push({source,output});
      return '';
    });
    if (/\{\{|\}\}|javascript:|fd_script:|\$\{/i.test(rest)) row.partial=true;
    const input={name,refs,direct:refs.length===1 && !rest,missing:required[kind].includes(name) && !raw.trim()};
    if (kind==='if' && name==='condition') {
      // The fixture declares one boolean lookup column. Never infer its type
      // from the operator, and never replace the saved comparison with the goal.
      const test=/^\{\{[\w-]+\.Record\.[a-z][a-z0-9_]*\}\}(!?=)(true|false)(?:\^EQ)?$/.exec(raw);
      if (test && refs[0]?.source===goal.guardSource && refs[0].output===goal.guardOutput) {
        input.tests=[{...refs[0],op:test[1],value:test[2]==='true',type:'boolean',join:'^NQ'}];
        input.comparisons=[test[1]+test[2]];
      }
    }
    row.inputs.push(input);
  }
  return row;
}

function verify(flow) {
  const {goal,steps}=flow;
  if (!goal || !Array.isArray(goal.success) || !Array.isArray(goal.always))
    return pending('invalidGoal');
  const output=/^Record\.([a-z][a-z0-9_]{0,63})$/.exec(goal.guardOutput);
  const index=new Map(steps.map((s,i)=>[s.id,i+1]));
  const lookup=index.get(goal.guardSource);
  const targets=[...goal.success,...goal.always];
  if (!output || steps[lookup-1]?.kind!=='lookup' || steps[lookup-1].parent ||
      !goal.success.length || goal.success.length>6 || goal.always.length>6 ||
      new Set(targets).size!==targets.length || !targets.every(id=>index.has(id)))
    return pending('invalidGoal');
  if (index.size!==steps.length || index.has('trigger') || steps.length>300 ||
      steps.filter(s=>s.kind==='if').length!==1)
    return pending('invalidStructure');
  const tree=[{id:'trigger',kind:'trigger'}],saved={flow:flow.id,account:'local',
    trigger:{table:flow.table,created:true},steps:[]};
  for (const [i,step] of steps.entries()) {
    const {kind,id,parent}=step;
    if (!id || !Object.hasOwn(required,kind) || parent &&
        (steps[index.get(parent)-1]?.kind!=='if' || index.get(parent)>i))
      return pending('invalidStructure',i+1);
    tree.push({id,instance:id,number:i+1,parent,kind:kind==='if'?'if':'action',
      studioType:kind==='if'?'IF':''});
    saved.steps.push(project(step,i+1,goal));
  }
  const report=globalThis.flokyFlowReview.analyze(tree,saved);
  const issues=report.issues.map(({code,step})=>({code,step:index.get(step)??0}));
  const links=report.links.length;
  if (issues.length) return {ok:false,verdict:'INCONCLUSIVE',cases:[],issues,links,unknown:1};

  const workflow=globalThis.flokyWorkflow,engine=globalThis.flokyWorkflowModel;
  if (!workflow.supports(report)) return pending('unsupportedTrigger');
  const snapshot=workflow.snapshot(report);
  // The custom Verify contract accepts a named output, not a dotted field.
  // Only flatten the declared column on the validated guard in this local copy.
  const gate=snapshot.steps.find(s=>s.logic==='IF');
  gate.inputs.find(input=>input.key==='condition').refs[0].output=output[1];
  const model=engine.simulate(snapshot);
  const signal='step'+lookup+'.'+output[1]+'=';
  const rules=[];
  const events=ids=>ids.map(id=>'step'+index.get(id));
  for (const guard of [false,true]) {
    const base={scope:'flow',when:[signal+guard],ordered:[],never:[],once:[],atMostOnce:[]};
    rules.push({...base,[guard?'once':'never']:events(goal.success)});
    if (goal.always.length) rules.push({...base,once:events(goal.always)});
  }
  const result=engine.evaluate(model,{status:'ready',notes:[],rules});
  const cases=model.traces.map(trace=>{
    const guard=trace.facts.has(signal+'true');
    const violations=result.rules.flatMap((rule,i)=>
      rules[i].when[0]===signal+guard && rule.verdict==='FAIL'?[rule.evidence.why]:[]);
    return {guard,steps:trace.path,violations};
  });
  return {ok:result.verdict==='PASS',verdict:result.verdict,cases,issues,links,unknown:result.unknown};
}

module.exports={verify};
