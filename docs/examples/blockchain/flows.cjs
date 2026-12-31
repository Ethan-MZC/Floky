'use strict';

// Synthetic saved designs only. The only recipients are in the offline replay.
const request = field => '{{trigger.current.u_' + field + '}}';
const record = field => '{{lookup.Record.u_' + field + '}}';
const email = (id, label, to, body) => ({id, label, kind:'email',
  inputs:{ah_to:to+'@partner.invalid', ah_subject:request('case_id'), ah_body:body}});
const post = (id, label, endpoint, body) => ({id, label, kind:'http',
  inputs:{url:'https://'+endpoint+'.invalid/report', body}});
const write = (id, label, table, value) => ({id, label, kind:'write',
  inputs:{table_name:table, values:'u_value='+value+'^EQ'}});
const log = (id, label, value) => ({id, label, kind:'log', inputs:{log_message:value}});

function scenario({key, name, number, summary, remediation, lookup, table, guard, condition,
  preflight, branch, success}) {
  return {
    key, name, summary, remediation, id:number.toString(16).padStart(32,'0'), table:'u_chain_request',
    goal:{guardSource:'lookup', guardOutput:'Record.u_'+guard, success, always:['preflight','audit']},
    steps:[
      {id:'lookup', kind:'lookup', label:lookup,
        inputs:{table, conditions:'u_request='+request('case_id')+'^EQ'}},
      preflight,
      {id:'gate', kind:'if', label:condition, inputs:{condition:record(guard)+'=true^EQ'}},
      ...branch.map(step => ({...step, parent:'gate'})),
      log('audit', '공통 감사 기록에 요청 번호만 남김', request('case_id'))
    ]
  };
}

const flows = [
  scenario({
    key:'treasury', number:0xbc01, name:'3-of-5 멀티시그 출금 승인',
    summary:'정족수를 확인하기 전에 수취인과 출금 주소가 로그에 남습니다. 정족수를 채우면 서명 키가 협력사 메일에 들어갑니다.',
    remediation:'서명 키는 서명 장치에만 두고, 승인 내역과 수취인 매핑 대신 요청 번호로 대조하세요.',
    table:'u_safe_proposal', lookup:'출금 제안과 서명자 승인 내역 조회',
    guard:'quorum_met', condition:'등록된 5명 중 3명 이상이 같은 거래를 승인했는가?',
    preflight:log('preflight','수취인과 출금 주소의 매핑을 진단 로그에 기록',request('context')),
    success:['handover','settle','signers','recovery','ledger','exception'],
    branch:[
      email('handover','서명 인계 메일에 개인키 포함','custody',record('private_key')),
      post('settle','정산 연동에 미공개 수취 주소 전달','settlement',record('beneficiary_address')),
      write('signers','공유 지원 티켓에 서명자 연락처 복사','u_shared_ticket',record('signer_email')),
      log('recovery','복구 절차 추적 로그에 복구 구문 기록',record('recovery_phrase')),
      email('ledger','감사 대행사에 출금 예정액 전달','audit',request('amount')),
      email('exception','예외 승인 메모를 인계 메일에 첨부','review',request('notes'))
    ]
  }),
  scenario({
    key:'fork', number:0xbc02, name:'하드포크 노드 업그레이드',
    summary:'준비 점검이 끝나기 전에 관리 IP가 지원 티켓에 복사됩니다. 전환 준비가 끝나면 진단 경로에 인증 비밀과 내부 구성이 노출됩니다.',
    remediation:'진단 자료에는 버전과 점검 결과만 남기고, 관리망 주소와 Engine API 비밀은 공유 대상에서 제외하세요.',
    table:'u_node_rollout', lookup:'대상 노드의 클라이언트와 복구 점검 결과 조회',
    guard:'ready', condition:'실행·합의 클라이언트와 롤백 시험이 모두 준비됐는가?',
    preflight:write('preflight','공유 지원 티켓에 관리 IP 복사','u_shared_ticket',record('management_ip')),
    success:['topology','trace','metrics','change','rollback','diagnosis'],
    branch:[
      email('topology','유지보수 업체에 노드 배치도 전송','support',request('context')),
      log('trace','연결 진단 로그에 Engine API JWT 비밀 기록',record('jwt_secret')),
      post('metrics','외부 모니터링에 비공개 RPC 주소 전달','metrics',record('rpc_endpoint')),
      write('change','공유 변경 기록에 운영 인증 토큰 복사','u_change_digest',record('ops_token')),
      email('rollback','복구 담당 업체에 대기 서버 주소 포함','recovery',record('standby_host')),
      post('diagnosis','외부 지원 접수에 장애 분석 메모 포함','support',request('notes'))
    ]
  }),
  scenario({
    key:'release', number:0xbc03, name:'지갑 SDK 패키지 배포',
    summary:'배포 자격 확인 전부터 게시자 세션이 빌드 로그에 남습니다. 출처와 이중 검토를 확인해도 릴리스 자료에 인증 정보가 섞입니다.',
    remediation:'게시 권한은 단기 워크로드 인증으로 분리하고, 외부에는 공개된 버전과 검증 결과만 전달하세요.',
    table:'u_sdk_release', lookup:'릴리스 출처 증명과 게시자 권한 조회',
    guard:'verified', condition:'출처 증명, 독립 검토, 게시 계정 활성 확인을 모두 통과했는가?',
    preflight:log('preflight','빌드 진단 로그에 게시자 세션 기록',record('publisher_session')),
    success:['registry','backup','runner','maintainer','advisory','changelog'],
    branch:[
      post('registry','품질 분석 서비스에 패키지 게시 토큰 전달','quality',record('registry_token')),
      email('backup','배포 지원 메일에 복구 코드 포함','release',record('recovery_code')),
      write('runner','공유 빌드 결과에 실행기 인증 정보 복사','u_build_summary',record('runner_auth')),
      email('maintainer','외주 검토자에게 담당자 개인 연락처 전달','qa',request('context')),
      post('advisory','공개 전 보안 공지를 외부 변경 피드에 전달','updates',record('embargoed_advisory')),
      write('changelog','공유 릴리스 기록에 자유 입력 메모 복사','u_release_digest',request('notes'))
    ]
  })
];
module.exports = {flows};
