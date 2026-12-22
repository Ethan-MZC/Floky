// A small, versioned reference index. Only editor-reviewed facts may enter the
// explanation request. Never query a site using user prose, data pills or run values.
globalThis.flokyVerificationDocs=(()=>{
  const base='https://www.servicenow.com/docs/r/zurich/build-workflows/workflow-studio/';
  const records=[
    ['ask-approval-action-designer','Ask for Approval',['ask_for_approval','approval','approval_state'],
      'Approval state is an output for later decisions. A request can end without approval.'],
    ['flow-logic-do-following-in-parallel','Do the following in parallel',['parallel','orderUnknown'],
      'Separate branches can run concurrently. The block awaits all branches.'],
    ['flow-execution-details','Flow execution details',['within','time','late','evidence'],
      'Execution details show runtime states and timing. Check reporting availability before interpreting absent details.'],
    ['data-population','Workflow Studio data',['send_email','recipient','unavailable','condition','unknown'],
      'Check the source and field of a data pill. A configured reference alone does not establish its runtime value.']
  ];
  function retrieve(report,release='Zurich') {
    if(release!=='Zurich') return [];
    const keys=new Set(report.results.flatMap(r=>[r.expected.action,r.expected.type,r.expected.after,
      r.evidence.reason,...r.limitations,...Object.keys(report.cases[r.evidence.caseIndex] || {})]));
    return records.map(([slug,title,tags,fact])=>({title,release,fact,url:base+slug+'.html',
      score:tags.filter(t=>keys.has(t)).length})).filter(r=>r.score).sort((a,b)=>b.score-a.score).slice(0,3);
  }
  return {retrieve};
})();
