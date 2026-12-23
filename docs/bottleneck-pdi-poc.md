# PDI에서 확인한 Floky 병목 분석의 범위

**2026-12-23 UTC · 일반 카탈로그 요청 1건 · 해당 Flow만 Basic · 1차 대조 완료**

**후속 검증** · [2차 Floky 자동 수집 결과](bottleneck-pdi-poc-2.md)에서 이 실행의 실제 API 응답과 카드 연결 결과를 확인할 수 있다. 아래 내용은 1차 수작업 대조 시점의 기록이다.

**첫 화면에서는 지금 기다리는 Step과 같은 요청에 속한 작업을 함께 보여줄 수 있다.** 이번 사례에서 실행 카드 두 개의 위치를 모두 찾았다. 다만 Basic 화면에서 각 카드가 생성한 Task ID를 확인하지 못했다. 작업별 소요 시간은 요청 아래에 표시하고, 어느 단계가 그 시간을 기다렸는지는 별도 근거가 있을 때만 표시한다.

가장 중요한 관측은 **작업 B가 7분 44초 동안 열려 있었고, B를 닫은 뒤 완료된 두 번째 카드에 Studio가 표시한 Run time은 139ms**였다는 점이다. Run time으로 정렬하면 이 사례에서 실제로 기다리던 카드가 더 빠르게 보인다.

## 1. 한 요청으로 대기를 구분한 방법

기존 PDI에서 Flow Context 참조가 있는 RITM 한 건을 찾았지만 Studio가 해당 실행을 열지 못했다. 사용자 승인 범위에서 전용 Flow와 카탈로그 품목을 만들고 **일반 주문을 한 번만** 제출했다. 같은 표준 Action을 두 번 배치해 이름과 생성 시각이 겹치는 상황을 만들었다.

| 설정 | 첫 번째 Create Catalog Task | 두 번째 Create Catalog Task |
|---|---|---|
| 대상 | Trigger의 Requested Item | 같은 Requested Item |
| Wait | 꺼짐 | 켜짐 |
| 실험자가 식별한 작업 | A | B |
| 두 작업이 열려 있을 때 | Completed | Waiting |
| A만 닫은 후 | Completed | Waiting |
| B도 닫은 후 | Completed | Completed |
| 최종 Studio Run time | 181ms | 139ms |
| 작업 생성부터 종료까지 | 438초 · 7분 18초 | 464초 · 7분 44초 |

A와 B 표식은 **실험 정답을 확인할 때만** 사용했다. 자동 연결 코드에는 설명이나 번호를 주지 않았다. 사람이 대조할 수 있는 정답과 Floky가 일반 요청에서 직접 증명할 수 있는 연결을 구분하기 위해서다.

| 요청 생성 후 | 원본에서 확인한 사실 |
|---|---|
| 0초 | 전용 품목의 RITM 1건 생성 |
| 3초 | Context와 SCTASK 두 건 생성. 두 카드의 시작 시각도 같은 초로 표시 |
| 441초 | A를 Closed Complete로 변경. B는 열려 있고 Context는 WAITING |
| 467초 | B를 Closed Complete로 변경. 이후 Context는 COMPLETE, Studio 두 카드 모두 Completed |
| 최종 조회 | 두 Task는 비활성. RITM은 여전히 활성이고 종료 시각은 비어 있음 |

두 작업을 생성한 뒤 검증하면서 의도적으로 기다렸다. 이 시간은 병목을 재현한 실험값이다. 실제 업무의 평균 처리 시간이나 담당자 성과를 추정할 수 없다. Flow에 RITM을 닫는 단계를 넣지 않았으므로 **활성 RITM을 자동으로 대기 중인 Flow로 세면 이 요청이 오탐**이 된다.

## 2. 연결별 판정

| 검증 항목 | 관측 수 | 판정 |
|---|---:|---|
| 대상 Flow의 일반 실행 | 1/1 | `is_test_run=false`, `calling_source=SERVICE_CATALOG`, `reporting=BASIC` |
| Context ↔ RITM 양방향 일치 | 1/1 | 원본 테이블·레코드와 RITM 역참조 일치 |
| SCTASK → RITM | 2/2 | 두 작업의 부모, 부모의 품목과 Context 일치 |
| 작업 종료와 상태 감사 기록 대조 | 2/2 | 각각 `1 → 3` 전이 시각이 `closed_at`과 같은 초 |
| 실행 카드의 상태·시작·Run time | 2/2 | Studio 화면에서 확인. 대기 중 두 번째 카드의 표시 시간도 변함 |
| 실행 카드 → 편집기 위치 | 2/2 | 인스턴스 키와 UI ID로 찾은 위치를 수작업으로 대조. 위치 오연결 0/2 |
| 실행본과 현재 설정 전체의 동등성 | 미확인 | 카드 위치는 일치. 입력·분기까지 정규화한 지문 비교는 미수행 |
| 완료 Step의 실제 경과 시간 | 0/2 | 시작과 정확한 종료 시각 쌍을 얻지 못함 |
| Step 출력 → 생성한 Task ID | 0/2 | 검증한 Basic 화면에 출력 ID가 없어 두 건 모두 연결 보류 |
| 직접 연결한 Task 중 오연결 | 평가 불가 | 직접 연결 분모가 0건. 정확도 통과 판정 보류 |
| 미배정·재배정 구간 복원 | 평가 불가 | 두 Task에 담당자·그룹 변경 기록이 없고 Step 직접 연결도 없음 |

Studio에서 Flow 전체 Run time은 최종 324ms였고 Context의 `run_time` 원시값은 `866`이었다. 서로 다른 관측값으로 보관한다. `sys_updated_on`도 Step 종료 시각으로 쓰지 않는다. 작업 두 개의 생존 구간이 겹치므로 438초와 464초를 합산하지 않는다.

## 3. 앱 설치 없이 실제로 읽은 경로

로그인한 PDI 세션에서 REST API Explorer의 Table API GET, ServiceNow 목록과 Show XML, Workflow Studio의 실행 상세와 편집기를 사용했다. 다음 다섯 테이블에서 범위를 제한한 GET 응답을 확인했다. 표의 기호는 익명 ID다. 조회 재현 시 현재 계정 권한과 반환 행의 소속을 다시 검사한다.

| Table API | 이 실험에서 사용한 조건 | 응답에서 대조한 필드 |
|---|---|---|
| `sys_flow_context` | `sys_id=C^flow=F` | `sys_id,flow,snapshot,source_table,source_record,reporting,is_test_run,calling_source,state,run_time` |
| `sc_req_item` | `sys_id=R^cat_item=I` | `sys_id,cat_item,flow_context,active,state,sys_created_on,closed_at` |
| `sc_task` | `request_item=R^sys_idIN[T1,T2]` | ID, 부모, 생성·종료 시각, 상태, 배정 여부. `request_item.flow_context`와 `request_item.cat_item`도 일치 |
| `sys_audit` | `documentkeyIN[T1,T2]^tablename=sc_task^fieldnameINassigned_to,assignment_group,state` | 문서 키, 필드, 이전·이후 값, 변경 시각. 상태 변경 2행 |
| `sys_hub_flow` | `sys_id=F` | `sys_id,active,latest_snapshot,master_snapshot` |

처음에는 전용 품목의 RITM을 조회해 Context를 찾고 `sc_task.request_item=R` 목록에서 두 Task를 확인했다. 위의 제한된 GET은 이렇게 얻은 ID를 재검증한 것이다. 다섯 테이블을 조회했다는 사실로 자동 수집에 필요한 총 호출 수나 응답 속도를 추정할 수 없다.

### 카드 연결에서 발견한 두 종류의 스냅샷

이 실행에서 `C.snapshot = F.latest_snapshot = S`였고 `F.master_snapshot = M`은 S와 달랐다. 아래 결과는 한 버전에서 얻은 관측이다.

~~~text
실행 Context C → 원본 Flow F
    C.snapshot = S → action_instance_v2.flow = S 조회 0행
    F.master_snapshot = M → action_instance_v2.flow = M 조회 2행

실행 상세 카드의 DOM id K
    → M 소속 sys_hub_action_instance_v2.sys_id = K
    → 해당 행의 ui_id = U
    → F 소속 저장본의 유일한 ui_id = U
    → 편집기 DOM id = U + "_actionUiUId"
~~~

두 실행 카드 모두 K가 현재 저장본 인스턴스 ID와 달랐다. 각각의 U는 유지됐고 두 카드의 `action_type`, 부모와 순서가 대응했다. 같은 Action 정의가 두 번 등장하므로 정의 ID만으로 위치를 정할 수 없다. 저장본과 M의 원시 `values` 문자열도 서로 달랐다. 문자열 차이만으로 동작이 달라졌다고 판단할 수 없고 설정 동등성도 보증할 수 없다.

`sys_hub_action_instance_v2`는 이 세션의 Explorer 테이블 선택기에 나타나지 않아 **목록과 Show XML**로 확인했다. 이 결과만으로 해당 테이블의 REST 접근 거부를 단정할 수 없다. 과거 실행에는 최근의 M을 일괄 적용하지 않는다. 실행별 K와 버전의 관계가 불확실하면 편집기 표시를 보류한다.

### 아직 검증하지 못한 부분

- Basic 실행 상세에 보존 정책 안내가 표시됐고 카드를 펼쳐도 생성한 Task의 출력 ID를 확인하지 못했다. 두 Task의 XML에서도 Context ID, K, U를 직접 찾지 못했다. 보존 만료나 모든 API에서의 출력 부재로 단정할 근거는 없다.
- Floky의 [Studio 테스트 리더](../extension/subflow-reader.js)가 쓰는 실행 상세 경로에서 **일반 실행**의 시작·종료 시각과 출력 ID가 제공되는지는 아직 확인하지 못했다. 이번 검증은 확장 프로그램의 자동 수집 테스트와 구분한다.
- 기존 RITM은 실행 상세가 열리지 않았다. 업무 기록에는 승인 1건과 승인 상태 전이 6건, 동시에 생성된 하위 Task 3건이 있었다. 현재 품목의 Flow와 매칭하지 않고 위의 일반 실행 분모에서 제외했다. 새 Flow에는 승인·SLA·재배정·재실행 사례가 없다.

## 4. Floky에 적용할 판단

1. **현재 대기 보기부터 만든다.** Context가 Waiting이고 해당 실행 카드도 Waiting이면 그 위치를 보여준다. 같은 RITM의 활성 Task와 생성 후 경과 시간을 별도 목록으로 보여준다. Context가 이미 완료된 활성 요청은 따로 표시한다.
2. **카드에 붙일 숫자를 제한한다.** 확실한 시작·종료 시각이 있을 때만 완료 Step의 경과와 순위를 계산한다. 진행 중이면 시작 후 경과와 대기 전환 후 경과를 구분한다. Run time은 별도 참고값이다.
3. **직접 연결이 있을 때만 원인을 좁힌다.** 생성 출력의 테이블·ID와 부모 RITM이 맞고 당시 Wait와 배정 이력까지 검증되면 대기와 겹친 구간을 구한다. 그 전에는 특정 팀이나 개인에게 Step 지연을 귀속하지 않는다.

다음 검증에서는 **이미 만든 실행**으로 일반 실행 상세의 허용 필드와 버전 대응을 먼저 확인한다. 이후 확보된 일반 실행 10건에서 권한·누락 사유·연결률·오연결·응답 시간을 측정한다. 이번에는 추가 주문을 만들지 않았다.

## 5. 재현과 실험 종료 상태

[익명 표본](../tests/bottleneck-pdi.json)은 ID를 기호로 바꾸고 날짜를 같은 간격으로 옮겼다. 표준 Action 정의 ID와 시간 차이는 유지했다. [로컬 재생 코드](../scripts/bottleneck-poc.cjs)는 이 단일 사례에 한정되며 네트워크 요청을 보내지 않는다. 양방향 참조, 카드 위치, 작업 경과와 감사 전이를 확인한다. 테스트의 출력 ID가 있는 예제만 별도 합성한 경우다.

~~~sh
node scripts/bottleneck-poc.cjs
node --test tests/bottleneck-poc.test.cjs
~~~

최종 상태 재생 결과는 `OPEN_AFTER_FLOW`, 작업 목록 순서상 464초와 438초, 카드 위치 U1·U2, 카드별 `elapsedMs=null`, `recordLink=none`이다. [회귀 테스트](../tests/bottleneck-poc.test.cjs)에서는 A만 닫은 시점도 재현한다. 이때 `FLOW_WAITING`으로 분류하고 Studio에서 대기가 확인된 U2만 표시한다. 순서 뒤집기, 중복 키, 다른 실행, 잘못된 부모, 미종료 작업과 누락된 감사 이력도 확인한다.

**PDI 종료 상태** · 실험용 Flow는 게시 상태로 보존하고 해당 Flow에만 Basic을 적용했다. 주문 경로는 카탈로그·카테고리에 등록하지 않았고 검증 뒤 품목을 비활성화했다. 자동 생성된 실험 Task 두 건만 순서대로 완료했으며 RITM은 관측된 열린 상태로 두었다. 전역 보고·감사 설정은 변경하지 않았다. 외부 발송·연계 Action을 넣지 않았고 PDI의 메일 송신 비활성 상태를 확인했다. 기존 Application scope와 Update Set을 복구했다.

[제품 방향 및 검증 기준](bottleneck-roadmap.md) · [데이터 수집 및 Step 매핑 설계](bottleneck-analysis.md)
