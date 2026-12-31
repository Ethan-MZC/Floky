'use strict';

// Independent examples of the business inputs behind the stored boolean.
// No signatures, network services or ServiceNow actions are involved.
function cases(key) {
  if (key==='treasury') {
    const registered=new Set(['A','B','C','D','E']);
    const quorum=votes=>new Set(votes.filter(([who,proposal])=>
      registered.has(who) && proposal==='P').map(([who])=>who)).size>=3;
    return ['u_quorum_met',quorum,[
      ['동일 안건에 등록된 5명 중 3명 승인',true,[['A','P'],['B','P'],['C','P']]],
      ['5명 중 2명만 승인',false,[['A','P'],['B','P']]],
      ['한 명이 중복 승인',false,[['A','P'],['B','P'],['A','P']]],
      ['세 번째 서명자가 다른 안건 승인',false,[['A','P'],['B','P'],['C','Q']]],
      ['세 번째 서명자가 미등록',false,[['A','P'],['B','P'],['X','P']]]
    ]];
  }
  if (key==='fork') {
    const ready=({execution,consensus,rollback})=>execution && consensus && rollback;
    const ok={execution:true,consensus:true,rollback:true};
    return ['u_ready',ready,[
      ['실행·합의 클라이언트 준비 및 복구 시험 통과',true,ok],
      ['실행 클라이언트 준비 미완료',false,{...ok,execution:false}],
      ['합의 클라이언트 준비 미완료',false,{...ok,consensus:false}],
      ['복구 시험 실패',false,{...ok,rollback:false}]
    ]];
  }
  if (key==='release') {
    const verified=({provenance,first,second,publisherActive})=>
      provenance && !!first && !!second && first!==second && publisherActive;
    const ok={provenance:true,first:'A',second:'B',publisherActive:true};
    return ['u_verified',verified,[
      ['빌드 출처 확인 및 독립 검토 완료, 게시자 계정 활성',true,ok],
      ['빌드 출처 확인 실패',false,{...ok,provenance:false}],
      ['첫 번째 검토자 누락',false,{...ok,first:null}],
      ['두 번째 검토자 누락',false,{...ok,second:null}],
      ['동일 검토자가 두 번 승인',false,{...ok,second:'A'}],
      ['게시자 계정 비활성',false,{...ok,publisherActive:false}]
    ]];
  }
  throw Error('Unsupported synthetic scenario');
}

function check(ok) {
  if (!ok) throw Error('Unsupported synthetic replay input');
}
const name=value=>typeof value==='string' && /^[a-z][a-z0-9_]{0,79}$/.test(value);
const ports={
  lookup:['table','conditions'],if:['condition'],email:['ah_to','ah_body','ah_subject'],
  http:['url','body'],write:['table_name','values'],log:['log_message']
};
const marker='__FLOKY_CANARY_';

// Inspect only the final payloads captured by the four in-memory destinations.
// Repeated copies in one port yield a single receipt. No payload leaves here.
function inspect(destinations,canaries) {
  const receipts=[];
  for (const {sink,payload} of Object.values(destinations).flat().sort((a,b)=>a.sink-b.sink)) {
    for (const [port,value] of Object.entries(payload)) {
      for (const [path,token] of canaries) {
        if (value.includes(token)) receipts.push({sink,port,path});
      }
    }
  }
  return receipts;
}

function replay(flow) {
  const [column,evaluate,examples]=cases(flow.key);
  const [lookup]=flow.steps;
  check(name(flow.table) && lookup?.kind==='lookup' && lookup.id==='lookup' &&
    name(lookup.inputs.table) && lookup.inputs.conditions==='u_request={{trigger.current.u_case_id}}^EQ');
  const ids=new Set();
  for (const {kind,id,parent,inputs} of flow.steps) {
    check(name(id) && !ids.has(id) && (!parent || (parent==='gate' && ids.has(parent))));
    check(Object.hasOwn(ports,kind) && Object.keys(inputs).every(k=>
      ports[kind].includes(k) && typeof inputs[k]==='string'));
    if (kind==='lookup') check(id==='lookup');
    if (kind==='if') check(id==='gate' && !parent &&
      inputs.condition==='{{lookup.Record.'+column+'}}=true^EQ');
    if (kind==='email') check(/^[\w.+-]+@(?:[\w-]+\.)+invalid$/.test(inputs.ah_to));
    if (kind==='http') check(/^https:\/\/(?:[\w-]+\.)+invalid(?:\/[\w./-]*)?$/.test(inputs.url));
    if (kind==='write') check(name(inputs.table_name) &&
      /^u_value=\{\{(?:trigger\.current|lookup\.Record)\.[a-z][a-z0-9_]*\}\}\^EQ$/.test(inputs.values));
    ids.add(id);
  }
  check(flow.steps.filter(s=>s.kind==='if').length===1);
  return examples.map(([label,expected,businessInput])=>{
    const guard=evaluate(businessInput);
    check(guard===expected);
    const steps=[],canaries=new Map(),destinations={email:[],http:[],write:[],log:[]};
    function render(raw) {
      check(typeof raw==='string' && !raw.includes(marker) && !/javascript:|fd_script:|\$\{/i.test(raw));
      const value=raw.replace(/\{\{(trigger\.current|lookup\.Record)\.([a-z][a-z0-9_]*)\}\}/g,(_,ref,field)=>{
        check(name(field) && !(ref==='lookup.Record' && field===column));
        const path=(ref==='trigger.current'?flow.table:lookup.inputs.table)+'.'+field;
        if (!canaries.has(path)) canaries.set(path,marker+canaries.size+'__');
        return canaries.get(path);
      });
      check(value.includes(marker) && !/\{\{|\}\}/.test(value));
      return value;
    }
    for (const [index,{kind,parent,inputs}] of flow.steps.entries()) {
      if (parent && !guard) continue;
      const sink=index+1;
      steps.push(sink);
      if (kind==='lookup' || kind==='if') continue;
      const payload={};
      if (kind==='email') {
        if (inputs.ah_subject) payload.ah_subject=render(inputs.ah_subject);
        payload.ah_body=render(inputs.ah_body);
      }
      if (kind==='http') payload.body=render(inputs.body);
      if (kind==='log') payload.log_message=render(inputs.log_message);
      if (kind==='write') payload.values=render(inputs.values.slice('u_value='.length,-3));
      destinations[kind].push({sink,payload});
    }
    return {label,guard,steps,receipts:inspect(destinations,canaries)};
  });
}

module.exports={replay};
