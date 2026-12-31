'use strict';
// node scripts/security-ovh-compare.cjs
// Compare the pre-graph expectations against a fresh, local analysis of the same
// synthetic inputs. No live Flow, saved response or original definition is read.
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const {Script}=require('node:vm');
const build=require('../enterprise/servicenow/build.cjs');
const {fixture,earlyExitFixture,extendedFixture,execute,previous,baseline}=require('../tests/security-ovh.test.cjs');

function summary(rows,includeSource){
  const count=status=>rows.filter(row=>row.status===status).length;
  const unresolved=rows.filter(f=>f.status==='unknown').map(({sink,reason,source,via})=>
    includeSource && source!==null?{sink,reason,source,via}:{sink,reason});
  return {findings:rows.length,deny:count('deny'),review:count('review'),allow:count('allow'),
    unknown:unresolved.length,unknownSteps:new Set(unresolved.map(f=>f.sink)).size,unresolved};
}

// Copy only ordinals and closed enums. The Flow ID and policy definitions are
// valid parts of some REST responses but never fields of this comparison.
function paths(rows){
  return rows.filter(row=>row.status!=='unknown').map(
    ({source,via,sink,category,channel,destination,status,reason,masked})=>
      ({source,via,sink,category,channel,destination,status,reason,masked}));
}

function compare(program,make,prior,{custom=false,includeSource=false}={}){
  const f=make();
  const results=['user','reviewer'].map(role=>{
    const {status,result}=execute(f,role,program);
    assert.equal(status,200);
    assert.equal(result.role,role);
    assert.deepEqual(result.steps,prior.steps.map(s=>custom && s.id===10?{...s,kind:'custom'}:s));
    assert.deepEqual(result.rules,role==='user'?[]:baseline.rules);
    return result;
  });
  const [user,reviewer]=results;
  assert.deepEqual(user.findings,reviewer.findings);
  const before=paths(prior.findings),after=paths(user.findings);
  const common=[],removed=[];
  for(const row of before){
    const i=after.findIndex(other=>isDeepStrictEqual(row,other));
    if(i<0) removed.push(row);
    else common.push(...after.splice(i,1));
  }
  return {steps:user.steps.length,rules:{user:user.rules.length,reviewer:reviewer.rules.length},
    before:summary(prior.findings,includeSource),after:summary(user.findings,includeSource),paths:{common,removed,added:after}};
}

try {
  const program=new Script(build());
  const report={synthetic:true,designOnly:true};
  if(process.argv.includes('--advanced')){
    const {advancedFixture,before,modes}=require('../tests/security-local-analysis.test.cjs');
    const custom=new Script(build('x_floky',advancedFixture().inventory));
    report.advanced={};
    for(const mode of modes){
      report.advanced[mode]=compare(custom,()=>advancedFixture(mode),before(mode),{includeSource:true});
    }
  } else if(process.argv.includes('--pills')){
    const {pillFixture,before,modes}=require('../tests/security-pill.test.cjs');
    const custom=new Script(build('x_floky',pillFixture().inventory));
    report.pills={};
    for(const mode of modes){
      report.pills[mode]=compare(custom,()=>pillFixture(mode),before(mode),{includeSource:true});
    }
  } else if(process.argv.includes('--actions')){
    const {customFixture,before}=require('../tests/security-custom.test.cjs');
    const custom=new Script(build('x_floky',customFixture().inventory));
    report.actions={};
    for(const mode of ['missing','local','log','opaque']){
      const approved=mode!=='missing';
      report.actions[mode]=compare(approved?custom:program,()=>customFixture(mode),before,{custom:approved});
    }
  } else Object.assign(report,{
    standard:compare(program,fixture,previous.standard),
    hypotheticalEarlyExit:compare(program,earlyExitFixture,previous.earlyExit),
    hypotheticalReturn:compare(program,extendedFixture,previous.extended)});
  console.log(JSON.stringify(report,null,2));
} catch {
  // A failing assertion could otherwise print the whole projection to a CI log.
  console.error('OVH comparison failed. Run node --test tests/security-*.test.cjs for details.');
  process.exitCode=1;
}
