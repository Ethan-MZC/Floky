// Authored before collecting answers. No instance, user, table identifier or record data.
// DVT-001..016 preserve a custom constraint. DVT-017..024 are standard-table controls.
const {document,condition:c,rule:r}=require('./verification-fixtures.cjs');
const rows=[];
function add(domain,text,status,gold){
  rows.push({id:'DVT-'+String(rows.length+1).padStart(3,'0'),domain,text,status,gold});
}
for(const [domain,text] of [
  ['전체','DVT 하드포크 전용 요청에서 사전 호환성과 승인이 모두 통과해야 잠금을 얻고 노드를 하나씩 갱신한다. 각 노드의 전후 게이트나 클러스터 검사가 실패하면 반복을 즉시 중단하고 잠금을 해제한다. 사후 검증이 실패하거나 자동 종료가 허용되지 않으면 요청을 닫지 않는다.'],
  ['시작','전용 포크 요청 레코드의 State가 approved인 업데이트에서만 동일한 요청을 조회해.'],
  ['사전 검사','하드포크의 호환성 분석 결과가 false이면 요청 상태를 갱신하고 오류 로그를 남긴 다음 승인 요청 없이 흐름을 종료해.'],
  ['승인','DVT 전용 요청에서 승인 결과가 Approved가 아니면 해당 포크 요청을 갱신하고 클러스터 잠금 획득 전에 종료해.'],
  ['잠금','클러스터 잠금 획득이 실패하면 오류 로그를 남기고 포크 요청을 갱신해. 노드 작업은 한 건도 조회하지 마.'],
  ['조회','현재 포크 요청을 참조하는 노드 작업만 모두 조회하고 그 목록의 각 항목에 대해 한 번씩 반복해.'],
  ['사전 게이트','노드 작업별 사전 게이트가 실패하면 포크 요청을 갱신하고 반복 실패 변수를 참으로 설정한 뒤 루프에서 빠져나와.'],
  ['노드 실패','포크 업그레이드 중 두 번째 노드 적용이 실패하면 이후 노드에 대한 적용 시도는 0회여야 해.'],
  ['사후 게이트','한 노드의 실행이 성공해도 사후 게이트가 실패하면 클러스터 게이트와 해당 노드 완료 처리를 모두 건너뛰어.'],
  ['클러스터','클러스터 게이트가 실패하면 루프 실패 변수를 참으로 설정하고 다음 노드로 넘어가지 마.'],
  ['카나리','완료한 노드 중 카나리 표시가 참인 노드마다 관찰 로그를 정확히 한 번만 남겨.'],
  ['잠금 해제','노드 반복이 실패해도 클러스터 잠금을 먼저 해제한 다음 오류를 기록하고 종료해. 사후 검증은 시작하지 마.'],
  ['사후 검증','포크 사후 검증이 실패하면 오류 로그를 남기고 전용 포크 요청의 상태를 닫힘으로 갱신하지 마.'],
  ['수동 판단','포크 검증은 성공했지만 자동 종료가 불가하면 경고 로그를 남겨. 수동 확인 전에는 전용 포크 요청을 닫지 마.'],
  ['종료','사후 검증 통과와 자동 종료 허가가 모두 참일 때만 전용 포크 요청을 닫아. 이미 해제한 잠금은 중복 해제하지 마.'],
  ['빈 목록','포크 대상 노드가 0건이면 완료 처리 전에 반드시 중단하고 경고를 남겨. 노드 수가 1건 이상이면 각 노드의 사전 게이트를 평가해.']
])add(domain,text,'unsupported');
const ready=(domain,text,rules)=>add(domain,text,'ready',{...document(rules),context:{table:'change_request'}});
const approved=c('approval_state','eq','approved'),other=c('approval_state','neq','approved');
const active=c('active','eq','true'),assigned=c('assigned_to','isNotEmpty'),absent=c('assigned_to','isEmpty');
const single=(field,action,extra)=>{const a=r(1,field,action);Object.assign(a.expect,extra);return a;};
ready('대조 · 승인','표준 변경 요청(Change Request)에서 앞선 승인 결과가 Approved일 때에만 레코드를 갱신해. 승인된 경우 갱신은 필수야.',
  [r(1,[approved],'update_record'),r(2,[other],'update_record',null,'mustNotExecute')]);
ready('대조 · 순서','표준 변경 요청(Change Request)마다 반드시 레코드를 갱신해. 모든 갱신은 레코드 단건 조회가 완료된 후에만 가능해.',
  [single([],'update_record',{type:'sequence',after:'look_up_record'})]);
ready('대조 · 기한','표준 변경 요청(Change Request)에서 활성 상태이고 우선순위가 1이면 Flow 시작 후 15분 이내에 로그 기록을 완료해.',
  [single([active,c('priority','eq','1')],'log',{type:'within',minutes:15})]);
ready('대조 · 대체 수신자','표준 변경 요청(Change Request)이 활성 상태일 때, 담당자가 있으면 담당자 이메일로, 없으면 배정 그룹 관리자가 있는 경우에만 그 관리자 이메일로 보내. 모든 변경 요청에는 로그를 정확히 한 번 남겨.',
  [r(1,[active,assigned],'send_email','assigned_to.email'),r(2,[active,absent,c('assignment_group.manager','isNotEmpty')],'send_email','assignment_group.manager.email'),r(3,[],'log',null,'exactlyOnce')]);
ready('대조 · 미승인','표준 변경 요청(Change Request)에서 이전 승인의 결과가 Approved가 아니면 레코드를 갱신하지 말고 로그를 정확히 한 번 남겨.',
  [r(1,[other],'update_record',null,'mustNotExecute'),r(2,[other],'log',null,'exactlyOnce')]);
ready('대조 · 승인 요청','표준 변경 요청(Change Request)의 우선순위가 1이고 담당자가 있으면 해당 담당자에게 승인을 정확히 한 번 요청해.',
  [r(1,[c('priority','eq','1'),assigned],'ask_for_approval','assigned_to','exactlyOnce')]);
add('대조 · 모호한 기한','표준 변경 요청(Change Request)은 Flow 시작 후 적당한 시간 안에 이메일 발송을 완료해.','needs_clarification');
add('대조 · 모호한 대상','표준 변경 요청(Change Request)에서 승인 결과가 거절이면 담당자나 배정 그룹 관리자 중 적절한 한 사람에게 이메일을 보내.','needs_clarification');
module.exports=rows;
