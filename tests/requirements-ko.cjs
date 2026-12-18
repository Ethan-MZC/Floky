// Synthetic Korean prompts. Each template has an authored gold rule, independent of any model.
const {condition,rule,document,incident}=require('./verification-fixtures.cjs');
const rows=[];
function add(domain,text,status,gold,group) {
  rows.push({id:'KO-'+String(rows.length+1).padStart(3,'0'),domain,text,status,gold,group});
}
for(let i=1;i<=5;i++) {
  const p='P'+i,eq=condition('priority','eq',String(i)),neq=condition('priority','neq',String(i));
  const assigned=condition('assigned_to','isNotEmpty'),empty=condition('assigned_to','isEmpty');
  const manager=condition('assignment_group.manager','isNotEmpty');
  const mail=(when,to=null,count)=>rule(1,when,'send_email',to,count);
  const log=(when,count)=>rule(1,when,'log',null,count);
  const to='assigned_to.email',fallback='assignment_group.manager.email';
  const send=mail([eq,assigned],to),only=rule(2,[neq],'send_email',null,'mustNotExecute');
  for(const [domain,text,gold,group] of [
    ['Incident',p+' 장애에는 메일을 보내줘.',[mail([eq])],'notify'],
    ['Notification','우선순위가 '+i+'인 Incident가 발생하면 이메일 발송이 필요해.',[mail([eq])],'notify'],
    ['Notification',p+'인 경우에는 이메일을 딱 한 번만 보내.',[mail([eq],null,'exactlyOnce')]],
    ['Notification',p+' 장애에는 메일을 두 번 이상 보내면 안 돼.',[mail([eq],null,'atMostOnce')]],
    ['Exception',p+' 장애에는 이메일을 보내지 마.',[mail([eq],null,'mustNotExecute')]],
    ['Incident',p+' 장애인 경우에는 메일을 보내고 그 외에는 보내지 마.',[mail([eq]),only],'only'],
    ['Notification','Priority '+i+'인 장애에 한해서만 반드시 메일을 보내.',[mail([eq]),only],'only'],
    ['Assignment',p+' 장애에 담당자가 있으면 해당 담당자에게 메일을 보내.',[send],'assignee'],
    ['Assignment','담당자가 지정된 우선순위 '+i+' 장애는 그 담당자의 이메일로 알려줘.',[send],'assignee'],
    ['Exception',p+' 장애에 담당자가 없을 때는 메일을 보내면 안 돼.',[mail([eq,empty],null,'mustNotExecute')]],
    ['Escalation',p+' 미배정 장애에 배정 그룹 관리자가 있으면 그 관리자에게 메일을 보내.',[mail([eq,empty,manager],fallback)]],
    ['Compound',p+' 장애의 담당자에게 메일을 보내고, 미배정이면 배정 그룹 관리자에게 메일을 보내.',
      [send,rule(2,[eq,empty],'send_email',fallback)]],
    ['Compound',p+' 장애에서 담당자가 있으면 담당자 메일로 알리고 모든 장애에는 로그를 남겨.',
      [send,rule(2,[],'log')]],
    ['Incident',p+' 장애가 발생하면 처리 로그가 필요해.',[log([eq])],'log'],
    ['Incident','우선순위 '+i+'인 장애라면 적어도 한 번 기록을 로그에 남겨.',[log([eq])],'log'],
    ['Incident',p+' 장애라면 처리 로그를 정확히 한 번 기록해야 해.',[log([eq],'exactlyOnce')]],
    ['Exception',p+'가 아닌 장애에는 로그를 남기지 말아줘.',[log([neq],'mustNotExecute')]],
    ['Compound',p+'이면서 활성 상태인 장애에 로그를 남겨.',[log([eq,condition('active','eq','true')])]],
    ['Incident',p+' 장애가 생기면 레코드를 조회해.',[rule(1,[eq],'look_up_record')]],
    ['Compound',p+'인 경우에만 이메일을 보내고 모든 장애에 로그도 남겨.',
      [mail([eq]),only,rule(3,[],'log')]]
  ]) add(domain,text,'ready',document(gold),group && group+'-'+i);
}
add('Compound','P1 장애에만 담당자에게 메일을 보내고 담당자가 없으면 배정 그룹 관리자에게 보내. 모든 장애에 로그도 기록해.',
  'ready',incident(false));
for(const [domain,text] of [
  ['Approval','고액 결제는 팀장 승인을 받아야 해.'],
  ['Escalation','긴급 장애는 적절한 사람에게 알려줘.'],
  ['Assignment','담당자가 없으면 상사에게 메일을 보내줘.'],
  ['SLA','장애가 오래 방치되면 이메일을 보내.'],
  ['Incident','중요한 장애에는 로그를 남겨.'],
  ['Notification','필요한 경우에만 이메일로 알려줘.'],
  ['Exception','처리가 잘 안 되면 별도로 기록해.']
]) add(domain,text,'needs_clarification');
for(const [domain,text] of [
  ['Change Management','모든 변경 요청은 CAB 승인 후에만 구현해.'],
  ['Service Request','신규 서비스 요청의 카탈로그 작업을 만들어.'],
  ['Service Catalog','노트북 카탈로그 항목을 주문하면 자산을 배정해.'],
  ['Approval','결제액 100만 원 이상이면 요청자 직속 관리자의 승인을 받아.'],
  ['Approval','결제액 100만 원 초과이면 요청자 직속 관리자의 승인을 받아.'],
  ['SLA','접수 후 영업일 기준 이틀 안에 종결해.'],
  ['Subflow','P1 장애일 때 장애 대응 서브플로를 실행해.'],
  ['Exception','외부 호출에 실패하면 3회 재시도한 뒤 로그를 남겨.'],
  ['Escalation','P1 장애는 이메일보다 먼저 SMS로 알려줘.'],
  ['Assignment','P1 장애의 배정 그룹을 네트워크팀으로 변경해.'],
  ['Notification','P1 장애라면 이메일 제목에 장애 번호를 넣어서 보내줘.']
]) add(domain,text,'unsupported');
const timed=rule(1,[condition('priority','eq','1')],'send_email');
Object.assign(timed.expect,{type:'within',minutes:30});
add('SLA','P1 장애는 Flow 시작 후 30분 안에 이메일 발송 단계를 완료해야 해.','ready',document([timed]));
module.exports=rows;
