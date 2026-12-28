# Bottleneck 관리자 전용 정책 도입 전의 PDI 권한 비교

> 현재 버전에서는 활성 `admin` 역할이 확인돼야 Bottleneck을 사용할 수 있다. 아래 비관리자 실측과 API 비용은 정책 도입 전의 기록이다. [현재 사용 조건](bottleneck.md)을 먼저 확인한다.

2026-12-28 · Chrome 개발 미리보기 · Service Catalog 일반 실행

당시 이 PDI에서 번호로 요청 하나를 조사할 때는 `sn_request_read`로 충분했다. Flow 단위의 반복 지연을 찾고 원본까지 확인한 가장 작은 직접 부여 조합은 `sn_request_read`와 `fd_read_flows`였다. 두 역할을 합쳐도 Step별 지연율과 Diagram 배지를 만들 수 없었다.

## 비교 방법

- [반복 지연 실험](bottleneck-recurrence.md)의 게시된 `Floky PDI Mapping A 1223`을 열었다. 관리자 기준 최근 30일의 RITM 5건, 하위 Task 10건, 일반 실행 5건과 지연 기준 5분을 고정했다. 지연된 3건은 Basic이다. 대조군에는 Basic 1건과 Full 1건이 있다.
- 직접 역할이 없는 임시 사용자를 한 명 만들었다. 역할을 바꿀 때마다 직접·상속 역할 목록을 대조한 뒤 PDI의 표준 사용자 전환 기능으로 다시 접속했다. 같은 Studio 탭에 이전 권한 안내가 남은 경우 새 탭의 같은 Flow에서 다시 검사했다. 계정별 실제 로그인, 고객사 SSO 정책, 라이선스 조건은 검증 범위 밖이다.
- ServiceNow 기본 목록과 설치된 Floky 패널을 따로 비교했다. 목록은 동일한 5개 RITM과 그 하위 Task, 해당 Flow의 일반 실행 및 저장본 Action으로 제한했다. 확장에서는 번호를 비워 기간 전체를 분석하고, 번호 조회에는 `RITM0010017`을 사용했다. 표의 ‘목록’은 화면에 보이는 행 수다. 0건과 접근 거부는 구분했다.

## 임시 사용자 실측

직접 역할을 순서대로 바꿨다. 상속을 포함한 역할 수는 이 PDI의 사용자 역할 목록에서 확인한 수치다.

| 직접 부여 | 상속 포함 | 목록 RITM / Task / 실행 | Studio 캔버스 | Floky 결과 |
|---|---:|---|---|---|
| 없음 | 0 | 0 / 0 / 0 | 접근 거부 | 이 조건은 원본 목록과 Studio만 검사 |
| `sn_request_read` | 17 | 5 / 10 / 0 | 접근 거부 | 직접 번호로 RITM 1건과 Task 2건 확인. 기간 전체는 세 지표 모두 미확인 |
| `sn_request_read` + `fd_read_flows` | 22 | 5 / 10 / 5 | 읽기 전용 | 전체 5 / 10 / 5. 그룹 미지정에서 지연 3건을 발견하고 상세에서 동일한 RITM 3건과 Task 6건 확인 |
| `sn_request_read` + `fd_read` | 25 | 5 / 10 / 5 | 읽기 전용 | 전체와 지연 수가 위와 동일. `fd_read_actions`도 상속했지만 Step 정의 접근 제한 유지 |
| `fd_read_flows` | 6 | 0 / 0 / 5 | 읽기 전용 | 일반 실행 5건. RITM과 Task 집계는 미확인. 번호로도 업무 내용 미확인 |

- **업무 조회** · `sn_request_read`로 Task 10건의 번호, 설명, 완료 상태가 보였다. 번호로 연 요청에서 변경 이력·SLA·미배정 측정은 접근 제한이 표시됐다. `fd_read_flows`를 더해도 이 세 가지 제한이 남았다.
- **전체 집계** · 두 조합에서 모두 Floky의 그룹 집계는 **3/10(30%)**, 고유 지연 RITM은 **3건**이었다. 이번 데이터는 10건 모두 그룹 미지정이었다. 실제 여러 담당 그룹 간의 비교는 이번 시험에서 검증하지 않았다.
- **상세** · `sn_request_read`와 `fd_read_flows` 조합에서 RITM0010017, RITM0010018, RITM0010019 및 SCTASK0010026, SCTASK0010028, SCTASK0010030을 확인했다. 실행·버전 분석은 5/5 실행의 원본을 확인했다. Step 정의를 읽지 못해 어느 Step에 몰렸는지 확정할 수 없었다.
- **비용** · `sn_request_read` + `fd_read_flows`의 새 캔버스 집계는 GET 13회, 4.01초였다. 같은 조합에서 장기 완료 상세는 GET 17회, 5.14초였다. `sn_request_read` + `fd_read` 집계는 GET 13회, 4.02초였다. 각각 한 번의 측정값이다.
- **오해하기 쉬운 안내** · `fd_read_flows`만 있는 상태에서 이미 RITM 번호를 입력해도 ‘RITM으로 좁혀 주세요’라는 안내가 나왔다. 관리자가 동일 번호를 볼 수 있다면 우선 업무 행과 필드의 읽기 범위를 대조한다.

## 기존 계정과 교차 검증

| 계정의 직접 역할 | 기본 목록 RITM / Task / 실행 | Floky에서 확인한 범위 |
|---|---|---|
| `itil` | 5 / 10 / 0 | 번호 조회 1 / 2. 실행 연결 0건, 현재 품목 기준 1건. 전체 지표는 미확인. Studio 접근 거부 |
| `itil` + `sla_manager` | 5 / 10 / 5 | `flow_operator`와 `fd_read_operations` 포함. Flow 전체 집계 5 / 10 / 5, 지연 3/10. 상세 3건 모두 실행 연결. Step과 감사 이력은 제한. Studio는 추가 권한 안내 표시 |
| 관리자 | 5 / 10 / 5 | 동일 그룹의 3/10과 함께 Step 1은 0/5, Step 2는 **3/5(60%)**. Diagram에 표시 가능. 전체 GET 16회, 4.83초 |

Studio에서 설계가 열리지 않아도 대상 Flow 주소가 있는 탭에서 Floky 패널은 열렸다. 패널은 해당 사용자의 세션으로 허용된 API만 읽었다. 운영자 계정에는 다른 상속 역할도 있으므로 `flow_operator` 단독 효과는 검증하지 않았다. `sla_manager`를 분석용으로 부여할 근거도 없다.

## Step에서 막힌 이유

이 PDI의 `sys_hub_action_instance_v2`, `sys_hub_flow_logic_instance_v2`, `sys_hub_sub_flow_instance_v2`는 모두 `sys_hub_flow_component`를 상속한다. 활성 레코드 읽기 ACL을 조회했을 때 이 상위 테이블에 연결된 역할은 `flow_admin`이었다. 저장된 Action 목록은 관리자에게 4건이 보였고, 시험한 비관리자에게는 접근 거부가 표시됐다. Studio의 읽기 전용 캔버스와 Floky가 Table API로 사용하는 설계 테이블의 접근 결과가 달랐다.

`flow_admin`을 부여하거나 ACL을 변경하지 않았다. 해당 역할만으로 분석 전체가 된다는 결론은 내릴 수 없다. 분석을 위해 쓰기 가능한 역할을 확대하지 않는다. ServiceNow도 `flow_designer` 직접 부여의 높은 권한을 명시한다. [Workflow Studio 사용자별 접근](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/user-access-flow-designer.html)

### 고객사에서 확인할 순서

1. **번호 조회** · 접근을 허용한 RITM과 하위 Task 한 쌍에서 `sc_req_item`, `sc_task`의 번호, 부모 참조, 상태, 생성·완료 시각이 보이는지 비교한다. REQ로 시작할 때는 `sc_request`도 필요하다.
2. **Flow 전체** · `sc_req_item.flow_context`, `sc_task.request_item`, `sys_flow_context`의 Flow·원본·테스트 여부·버전을 확인한다. Table API와 Aggregate API를 각각 확인하고, 권한 있는 비교 계정과 같은 기간·조건의 건수를 대조한다. 행 필터가 있으면 정상 응답도 전체보다 작을 수 있다. [Table API](https://www.servicenow.com/docs/r/api-reference/rest-apis/c_TableAPI.html) · [Aggregate API](https://www.servicenow.com/docs/r/api-reference/rest-apis/c_AggregateAPI.html) · [REST 접근 제어](https://www.servicenow.com/docs/r/api-reference/rest-api-explorer/c_RESTAPI.html)
3. **Step과 Diagram** · 저장본과 게시본의 `sys_hub_flow` 및 Action 정의, 입력값, 버전과 고정 설명을 읽을 수 있는지 확인한다. 접근 제한이 있으면 그룹·원본 분석과 Step 분석을 구분한다. 실행 상세의 기록 수준과 조회 권한도 별개다. [실행 상세 권한](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-execution-details.html)
4. **체류·미배정·SLA** · 해당 업무에 필요한 `sys_audit`, `metric_instance`, `task_sla`와 감사 범위를 각각 확인한다. 읽기 제한이나 기록 부재를 체류 시간 0으로 해석하지 않는다.

## 현재 Flow에 한정되는 범위

| 조회 경로 | 실제 대상 |
|---|---|
| 카탈로그에서 번호를 비운 기간 집계 | 현재 Flow를 참조하는 RITM과 하위 Task가 우선이다. 실행은 테스트를 제외한다. 참조 집계가 비거나 제한되면 현재 연결 품목 기준을 시도한다. 품목 연결만으로 과거 실행을 증명할 수 없다. |
| 요청 표본 직접 조회 | 현재 연결 품목의 RITM과 일반 실행에서 찾은 원본을 합쳐 중복을 제거한다. |
| REQ, RITM, SCTASK 번호 직접 조회 | 동일 인스턴스에서 볼 수 있는 해당 요청과 하위 작업을 가져온 뒤 현재 Flow와의 관계를 별도로 대조한다. 한 REQ에 여러 품목이 있을 수 있다. |
| Record 트리거 | 해당 Flow의 일반 실행과 해당 기간 원본 테이블 전체를 구분해서 집계한다. 후자에는 이 Flow가 실행되지 않은 기록도 들어간다. |

**교차 확인** · `Floky PDI Mapping A 1223`을 연 채 다른 Flow인 `Floky PDI Mapping 1223`의 RITM0010002를 입력했다. RITM 1건과 Task 2건이 보였고 현재 Flow에 대한 실행 연결 표시는 없었다. 같은 탭에 RITM0010017을 입력하면 실행 연결 1건이 표시됐다. 이때 직접 역할은 `sn_request_read`와 `fd_read`였다. [수집 코드](../extension/bottleneck-reader.js)

검증이 끝난 뒤 임시 사용자의 직접·상속 역할이 0개이고 `active=false`인 것을 다시 확인했다. 비밀번호와 이메일은 설정하지 않았다. 기존 사용자 역할, ACL, Flow, 업무 데이터, Reporting Level은 변경하지 않았고 사용자 전환을 종료했다.
