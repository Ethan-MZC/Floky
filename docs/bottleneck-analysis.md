# Floky 병목 분석 설계

**[Aggregate API와 원본 대조](bottleneck-pdi-aggregate.md)** · 입력란이 비어 있으면 기간 전체를 먼저 집계하고 선택한 조건의 원본만 조회한다. 아래의 두 경로 표본 조회는 별도 메뉴로 제공한다.

**설계 기준** · Floky 0.29.0 (`ec551eb`), 저장소의 ServiceNow SDK 4.15.0, ServiceNow 공개 문서. [Bottleneck 업무 목록](bottleneck.md)은 개발판에 구현했다. 현재 버전의 Step 연결과 근거별 주의 빈도, Diagram 이동을 구현했다. 적용 범위와 한도는 [사용법](bottleneck.md)을 기준으로 한다. 아래의 장기 설계에는 후속 제안도 포함한다. [과거 실험용 수집기](../scripts/catalog-run-poc.js)는 출시 패널에 연결하지 않는다.

**[PDI 첫 검증 결과](bottleneck-pdi-poc.md)** · 일반 요청 1건에서 Table API 다섯 테이블과 Studio 화면을 대조했다. 카드 위치를 확인한 것, 실제 경과 시간을 측정한 것, 업무 레코드를 직접 연결한 것은 각각 따로 집계한다.

**[2차 확장 자동 수집](bottleneck-pdi-poc-2.md)** · 같은 실행에서 `sys_hub_action_instance_v2`의 master 두 행과 저장본 두 행을 Table API로 읽고 두 실행 키를 대조했다. Basic 보고서에 Step `endTime` 필드는 없었고 두 Action의 입출력 데이터 항목 수는 모두 0이었다. SCTASK ID 두 개와 작업 경과는 업무 테이블에서 별도로 얻었다.

**[실험 A · 후속 참조](bottleneck-pdi-experiment-a.md)** · 각 생성 결과를 후속 Action의 Source Record로 연결해도 네 Action의 보고서 입출력이 모두 비었다. 설계상 참조 경로만으로 런타임 Task ID를 부여하지 않는다. 다음 직렬 Step까지의 시작 시각 차이도 정확한 종료 시각과 분리한다.

**[실험 B · Full 비교](bottleneck-pdi-experiment-b.md)** · 같은 게시본의 Full 실행에서 생성 출력과 후속 입력의 `displayValue`가 실제 Task ID와 일치했다. `value.table`, 부모 요청, 두 참조를 대조해 생성 카드 두 개에 각 작업의 경과를 연결했다. Step 종료 시각은 0/4였다. 보고 수준은 실행별로 구분한다.

**[실험 C · 후속 참조 없는 Full](bottleneck-pdi-experiment-c.md)** · 최초 두 단계 Flow에서 대기 중과 완료 후 모두 생성 출력과 실제 Task가 2/2 일치했다. 대기 중인 카드의 출력 한 개에 Task ID가 있었다. 작업의 활성 여부와 실행 상태를 함께 확인하고, 정확한 종료 시각이 없는 Step의 경과는 비워 둔다.

**[실험 D · 업무 기록만 대조](bottleneck-pdi-experiment-d.md)** · 실행 상세와 Context 없이 요청과 Task는 8/8 확인했다. 각 요청의 두 Task가 같은 초에 생성됐고 그룹도 비어 있었다. 현재 카드와 작업의 고정 설명 대조는 후보 조사에만 사용한다. 실제 Off 실행은 미확보다.

**[실험 E · 완료 요청의 열린 작업](bottleneck-pdi-experiment-e.md)** · 번호가 같은 RITM 두 건을 발견해 하위 Task의 `request_item`과 부모 `sys_id`로 구분했다. 완료 요청의 승인 대기는 81초였고 약 29일이 지난 열린 Task 세 건을 확인했다. 진행 중인 요청만 조회하면 이 사례를 놓친다. 열린 Task에서도 부모를 역조회하고, 현재 배정 상태와 변경 이력으로 측정한 기간을 각각 표시한다.

**첫 번째 제품 질문** · 열린 Service Catalog Flow에서 지금 오래 기다리는 요청은 무엇이고, 반복해서 오래 걸리는 단계는 어디인가? 그 단계에서 담당자 미배정이나 승인 대기를 실제로 확인할 수 있는가?

## 1. 어디까지 보여줄 수 있나

Chrome 확장만 사용한다. Workflow Studio의 오른쪽 사이드바 헤더에서 **Bottleneck → 분석**을 눌렀을 때 현재 문서와 세션으로 읽기 전용 조회를 시작한다. 현재 Flow와 연결된 품목 또는 직접 지정한 업무가 대상이다. 인스턴스 앱, 별도 서버, 관리자 스크립트, Helper, AI, Flow 수정이나 실행이 필요 없는 범위로 한정한다. 감사·리포팅·보존 설정도 변경하지 않는다.

| 관측 가능한 근거 | 사용자에게 제공하는 결과 | 한계 |
|---|---|---|
| 저장된 정의와 Studio 카드 | 대기 가능 단계, 승인, 병렬 분기, 호출 관계 | 실행 빈도와 실제 시간은 모른다. |
| 카탈로그 항목과 업무 레코드만 | 해당 품목의 미종료 요청, 관련 Task의 경과 시간과 현재 배정 현황 | 현재 품목 설정만으로 과거 실행 Flow를 확정할 수 없다. 별도 ‘품목 보기’에 표시한다. |
| Flow Context와 RITM의 연결 | 이 Flow에서 시작한 요청, 진행 상태, 연결된 Task 목록 | 실행 상태가 Waiting이어도 대기 중인 Step은 모를 수 있다. |
| 실행 보고서와 실행 버전의 단계 식별자 | 실행 당시 Action별 시간·상태, 현재 카드와 일치할 때 지도 표시 | 생성 Task나 개별 승인자를 모르는 상태에서도 단계 시간은 측정 가능하다. |
| 실행 당시 Action 출력에 있는 Task ID와 검증된 부모 요청 | 특정 단계가 생성한 SCTASK, 완료 대기 설정에 따른 관계 | 출력 ID는 운영 환경에서 누락될 수 있다. ‘생성’만으로 ‘완료 대기’를 추정하지 않는다. |
| 해당 Task에 대한 배정·상태 변경 이력 | 실제로 관측한 그룹별 미배정 시간, 인계, 재배정 | 누락 구간은 미확인으로 남긴다. 실제 작업 시간이나 개인 과실은 판단하지 않는다. |

**세 개의 판단을 독립적으로 유지한다.** ① 이 요청은 어느 실행에 속하는가? ② 이 실행에서 어떤 Step이 얼마나 걸렸는가? ③ 어느 업무 레코드가 그 Step의 지연을 설명하는가? ②가 없어도 ①의 요청을 진단할 수 있고, ③이 없어도 ②의 시간을 표시할 수 있다.

ServiceNow의 [실행 상세 보고 수준](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-execution-details.html)에 따르면 일반 실행 상세는 기본적으로 Off이며 Basic에서는 Flow·Subflow·Action의 상태와 소요 시간을 제공한다. 운영 인스턴스의 일반 실행에서 개별 Action의 입력·출력 원문이나 내부 Step별 통계를 전제할 수 없다. 사후에 보고 수준을 바꿔도 과거 실행의 누락된 데이터가 채워지지 않는다. [기본 보존 정책](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-reporting.html)은 완료 Context 2주, 오류·취소 6주다. 오래된 오류만 남은 기간의 실패율은 왜곡된다.

여기서 **Step**은 Workflow Studio의 Flow 카드 한 개다. Custom Action 내부 구현 단계는 첫 버전의 측정 대상에서 제외한다.

## 2. 현재 코드와 확장 지점

| 기존 코드 | 확인한 동작 | 설계 변경 |
|---|---|---|
| [sidepanel.js](../extension/sidepanel.js) · `definition()` | 활성 Flow URL에서 ID를 읽고 `boundDocument`에 MAIN world 함수를 주입한다. 전후 문서와 URL을 검증한다. | 별도 `readBottlenecks` 콜백을 같은 문서에 연결한다. 조회 세대·계정·저장본도 검증한다. |
| [subflow-reader.js](../extension/subflow-reader.js) · `readSubflow()`, `executions()` | 같은 출처의 Table API로 저장본과 최근 Context 최대 15건을 읽는다. 상세 대조는 종료된 Studio 테스트 한 건으로 제한한다. | 기존 `reviewRuns`, `reviewRun`, `runTestOnly`를 보존한다. 운영 분석은 별도 진입점과 반환 형식을 쓴다. |
| [flow-review.js](../extension/flow-review.js) · `analyzeMap()` | 저장본의 `ui_id`와 Studio 카드의 `instance`, 부모, 유형, 순서를 대조한다. | `report.rows`를 현재 단계 색인으로 사용한다. `screenOnly`, 식별 불가, 저장본 불일치는 현재 지도 표시를 막는다. |
| [review-execution.js](../extension/review-execution.js) | 테스트 보고서의 작업 키, UI ID, 유형, 저장 시각을 확인한다. | 기존 비교기는 완료된 테스트와 검증 규칙용이다. 운영 실행의 버전과 미종료 상태는 별도 처리한다. |
| [review-schema.js](../extension/review-schema.js), [생성기](../mcp/sdk/review-schema.mjs) | 승인 Action과 출력 스키마가 있다. [flow-map.js](../extension/flow-map.js)의 일부 Action 힌트는 표시명에서 유추한다. | SDK에서 분석 전용 Trigger·Action ID와 허용 필드를 생성한다. 표시명 힌트는 연결 근거로 사용하지 않는다. |
| [diagram-review.js](../extension/diagram-review.js), [flow-map-panel.js](../extension/flow-map-panel.js) | 저장본 검사, 카드 이동, 가상 재생, 재검사 생명주기를 관리한다. | 독립된 병목 보기와 관측치 레이어를 둔다. 기존 예측 경로·규칙 판정·AI 입력을 변경하지 않는다. |

제안하는 파일은 다음과 같다. 이름은 구현 전에 바꿀 수 있다.

    sidepanel.js → diagram-explorer.js → diagram-review.js
        ├─ bottleneck-panel.js       선택, 진행, 취소, 근거와 카드 이동
        ├─ bottleneck-reader.js      Studio 문서에서 고정된 GET 조회와 최소 필드 추출
        ├─ bottleneck-mapping.js     실행 버전, 단계, 업무 간 연결 및 충돌 판정
        └─ bottleneck-metrics.js     구간 복원, 중복 제거, 통계와 순위

읽기 함수는 `chrome.scripting.executeScript({func})`로 직렬화되므로 바깥 클로저에 의존하지 않는다. 분석 데이터는 패널의 해당 검사 세대에만 둔다. 일반 `report`, 경로 모델, MCP 또는 AI용 객체에 붙이지 않는다. 새 스크립트는 `sidepanel.html` 및 패키지 검사에 반영한다.

## 3. 조회 경로와 최소 데이터

### 3.1 기본 연결

    현재 Flow F
      ├─ sys_flow_context.flow = F  ───────────────── 실행 C, snapshot S
      │    ├─ source_table = sc_req_item + source_record = R  ─┐
      │    ├─ sc_req_item.flow_context = C  ───────────────────┴─ RITM R
      │    │     ├─ sc_task.request_item = R                → SCTASK T
      │    │     ├─ sysapproval_approver.sysapproval = R    → 승인 후보
      │    │     └─ task_sla.task = R 또는 T                → 해당 업무 SLA
      │    └─ 실행 보고서 C → 실행 버전 S → 작업 K → 현재 카드 U
      │                                   └─ 출력 Task ID = T → 생성 관계
      └─ sc_cat_item.flow_designer_flow = F → 현재 품목 설정만 확인

승인 대상이 SCTASK일 때는 대상 T도 별도로 검사한다. REQ 한 건에 여러 RITM이 있을 수 있어 `sc_request`는 첫 버전의 결합 키로 사용하지 않는다. Service Catalog Trigger가 RITM을 넘기는 동작은 [공식 설명](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/create-sc-flow.html)과 일치한다.

### 3.2 필드 계약

아래는 질의 후보 목록이다. 테이블 정의, 현재 사용자의 읽기 권한, 필드가 채워지는지 여부를 따로 검증한다. 모든 표에서 레코드 식별을 위한 `sys_id`를 포함한다.

| 조회 대상 | 필수 또는 선택 필드 | 사용 시점 |
|---|---|---|
| `sys_hub_trigger_instance_v2`, `sys_hub_flow_component`, Action·Logic·Subflow 인스턴스 | 기존 `review`에 더해 Trigger 정의 ID, Action 정의 ID, `ui_id`, `parent_ui_id`, 실행 대기 여부의 제한된 표현 | 현재 저장본을 읽을 때 |
| `sys_flow_context` | `flow, state, sys_created_on, is_test_run, calling_source, snapshot, source_table, source_record` | 시작 시. `reporting`은 가용성 힌트로만 선택 조회 |
| `sc_req_item` | `flow_context, cat_item, priority, active, state, sys_created_on, closed_at` | 실행에서 원본을 확인하거나 역방향 연결을 검증할 때. 우선순위는 조회 시점 기준으로 명시 |
| `sc_task` | `request_item, active, state, sys_created_on, closed_at, assignment_group, assigned_to` | 확인한 RITM 묶음별. 담당자는 초기에는 배정 여부만 반환 |
| `sysapproval_approver` | `sysapproval, state, sys_created_on` 및 필요 시 `document_id, source_table` | 실제 승인 대상만. 대체 필드는 사전 정의와 대상 테이블 일치 시 허용 |
| `task_sla` | `task, sla, stage, has_breached, start_time, end_time, planned_end_time` | 해당 SLA 정의·주기가 확인될 때. 업무 전체와 개별 Task를 구분 |
| `sys_audit` | `tablename, documentkey, fieldname, oldvalue, newvalue, sys_created_on` | 상세 분석에서 선택한 업무의 `assigned_to, assignment_group, state`만. 승인 이력은 `state`만 |
| `metric_instance` | `id, definition, start, end, calculation_complete`와 검증된 값 필드 | 기존 측정 정의가 같은 대상을 같은 의미로 측정할 때만 별도 대안 |
| `sc_cat_item` | `flow_designer_flow` | Context를 읽지 못하는 경우에만 현재 설정에 연결된 품목을 별도 조회 |

확인한 SDK 파일은 `mcp/sdk/node_modules/@servicenow/sdk-core/src/`의 `fluent/tables/{sys_flow_context,sc_req_item,sc_task,sc_cat_item,task_sla}.now.ts`와 `external/flow/built-ins/` 아래다. SDK는 필드 계약의 출발점이다. 생산 인스턴스의 실제 응답을 보장하지 않는다. 특히 `sc_req_item.context`는 기존 Workflow의 `wf_context` 참조다. Flow Designer 연결에는 **`flow_context`**를 사용한다.

### 3.3 조회 순서

1. **시작점 고정** · 사용자가 시작할 때 문서, origin, URL, 계정 지문, Flow ID, 저장본 지문, 조회 시작 시각 T와 세대 번호를 저장한다. Service Catalog Trigger를 정의 ID로 확인한다. 현재 인스턴스의 메타데이터 접근과 실제 응답 필드 유무를 점검한다. 현재 `trigger.table === 'incident'`용 조회는 재사용하지 않는다.
2. **실행 목록** · 기본 30일 안에 생성된 품목별 RITM과 명시적으로 테스트가 아닌 RITM 실행을 각각 최신순 25건까지 읽는다. 기간과 무관하게 다음 묶음은 사용자가 선택한다.
3. **업무 연결** · 원본이 RITM인 ID와 역참조에 필요한 Context ID를 별도 묶음으로 조회한다. 양방향이 일치하면 교차 검증, 한쪽만 유효하면 단방향 연결로 표시한다. 서로 다른 RITM을 가리키거나 역참조가 다른 실행을 가리키면 충돌로 분리한다. 반복 실행으로 같은 RITM이 여러 번 나타나면 실행 수와 요청 수를 따로 센다.
4. **먼저 표시** · 연결한 RITM의 Task, 현재 미배정 건, 열려 있는 기간과 SLA를 먼저 보여준다. Context 연결이 없으면 선택한 품목의 조회 결과를 별도 표시한다. 현재 설정으로 과거 Flow나 Step을 역추론하지 않는다.
5. **단계 시간** · 기본 요청 조회에서는 상세 보고서를 읽지 않는다. 사용자가 선택하면 현재 버전과 연결을 검증한 실행을 최대 5건씩 확인한다. 대기·오류와 종료된 실행의 경과 시간을 구분한다.
6. **원인 후보** · 사용자가 선택한 단계 또는 요청의 관련 Task·승인 이력만 추가 조회한다. 결과에 연결 방식, 관측 시각, 누락 이유를 표시한다. 상세 조회 도중 상태가 바뀌면 해당 건을 다시 확인하거나 이번 계산에서 제외한다

조회 예시에서 대괄호는 타입 검사를 마친 내부 값이다. 실제 요청은 `URLSearchParams`로 인코딩한다. `F`는 Studio에서 확인한 Flow ID이고 `C`, `R`, `T`는 앞선 응답에서 확인한 ID의 쉼표 구분 목록이다. 아래의 `[until]`은 조회 기준 시각이다.

~~~text
GET /api/now/table/sys_flow_context
  sysparm_query=flow=[F]^sys_created_on>=[from]^sys_created_on<[until]^ORDERBYDESCsys_created_on^ORDERBYDESCsys_id
GET /api/now/table/sc_req_item
  sysparm_query=sys_idIN[R]^ORDERBYsys_id
GET /api/now/table/sc_req_item
  sysparm_query=flow_contextIN[C]^ORDERBYsys_id
GET /api/now/table/sc_task
  sysparm_query=request_itemIN[R]^ORDERBYsys_id
GET /api/now/table/sysapproval_approver
  sysparm_query=sysapprovalIN[R]^ORDERBYsys_id
GET /api/now/table/task_sla
  sysparm_query=taskIN[T]^ORDERBYsys_id
GET /api/now/table/sys_audit
  sysparm_query=documentkeyIN[T]^tablename=sc_task^fieldnameINassigned_to,assignment_group,state^ORDERBYsys_created_on^ORDERBYsys_id
~~~

시간 경계는 서버가 해석하는 시간대와 UTC 변환을 검증해 사용한다. 별도 미종료 조회는 인스턴스에서 검증한 열린 상태 목록으로 필터링한다. 단일 요청에 임의의 검색어·스크립트·사용자가 작성한 encoded query를 받지 않는다. 비어 있는 ID 목록으로 요청하지 않는다.

### 3.4 권한·성능 한계

- [Table API](https://www.servicenow.com/docs/r/api-reference/rest-apis/c_TableAPI.html)와 [REST 접근 제어](https://www.servicenow.com/docs/r/api-reference/rest-api-explorer/c_RESTAPI.html)에 따라 테이블 웹 서비스 접근, API 권한과 레코드·필드 ACL이 모두 적용된다. Studio에서 보이는 값도 API에서 빠질 수 있다. `403`은 해당 경로 중단, `401`은 전체 분석 폐기, 빈 배열은 ‘조회된 행 없음’, 필드 생략은 ‘확인 불가’다.
- 잘못된 필터가 무시될 수 있다. 고정된 표준 필터를 사용하고 선택 필드로 필터링하기 전에 사전 또는 검증된 스키마로 확인한다. 행마다 부모 ID, 기간, 테이블, 필드 허용 목록을 다시 검사한다. 범위 밖 행이 오면 해당 배치 전체를 버린다. `sysparm_display_value=false`, `sysparm_exclude_reference_link=true`, 명시적 `sysparm_fields`를 적용한다.
- 페이지 크기는 ACL 판정 전에 적용될 수 있다. 반환 행 개수로 다음 offset을 정하지 않는다. 다음 페이지 정보가 확인되면 요청한 페이지 크기 기준으로 직접 다음 요청을 만들고, 정렬 키와 ID로 중복을 제거한다. 링크를 그대로 따라가지 않는다. 한도·페이지 정보 누락·변경 중인 데이터는 부분 표본으로 표시한다.
- 초기 제안값은 ID 묶음 20개, 테이블 페이지 100행, 이력 상세 최대 10개 업무·1,000행, 동시 요청 2개, 상세 보고서 1건당 최대 4 MiB다. 요청당 8초, 최초 분석 30초 또는 40요청에서 멈추고 확인한 결과를 보여준다. 확대 조회도 한 번에 별도 한도를 적용한다. 응답 크기는 스트림에서 제한하고 `429`에서는 추가 요청을 멈춘다. 수치는 실측 후 조정한다.
- 원본 감사 테이블 전체, `sysevent`, 로그 본문, 댓글, 작업 메모, 변수 전체를 수집하지 않는다. 변경 필드 이력이 필요할 때만 [감사 데이터](https://www.servicenow.com/docs/r/platform-security/exploring-auditing.html)를 읽는다. [Metric 정의](https://www.servicenow.com/docs/r/platform-administration/create-metric.html)는 정의 전의 기간을 소급 생성하지 않는다.

## 4. 실행 결과를 현재 Step에 매핑하는 방법

### 4.1 실행 보고서 경계

현재 코드에서 Studio 테스트를 읽는 경로는 `GET /api/now/processflow/operations/flow/context/{contextId}`다. PDI 일반 실행 1건에서는 같은 경로의 응답을 읽었다. 운영 인스턴스의 권한과 응답 형식은 별도 검증 대상이다. 안정적인 외부 연동 계약으로 가정하지 않는다. 인스턴스 정책상 허용되고 실제 비테스트 응답이 검증된 조합에서만 분석 어댑터를 활성화한다. 응답을 사용할 수 없으면 업무 분석으로 끝낸다. 내부 저장용 청크나 실행 계획을 직접 읽지 않는다.

보고서에 입력값과 개인정보가 포함될 수 있다. 전체 응답은 Studio 문서 안에서만 일시 처리한다. 패널로 전달하는 것은 검증한 키, 상태, 시간, 필요한 레코드 참조와 근거 코드뿐이다. 해당 환경에서 보고서 원문 조회가 허용되지 않으면 ‘업무 기록만’ 모드를 선택할 수 있게 한다.

### 4.2 식별자 네 종류

| 기호 | 의미 | 확인 위치 |
|---|---|---|
| F / C | 원본 Flow ID / 실행 Context ID | 현재 URL, `sys_flow_context.flow`, `sys_flow_context.sys_id`, `flowReport.operationsCore.context` |
| S | 실행 버전 또는 스냅샷 ID | `sys_flow_context.snapshot`, `flowReport.flowId`, `result.flow.id`의 의미 및 일치 관계를 릴리스별로 검증 |
| K | 실행 당시 그 위치에 놓인 구성 요소의 인스턴스 ID | 보고서의 operation key, `instanceReference`, 실행 정의의 인스턴스 `id` |
| U | 해당 구성 요소의 UI ID | 실행 정의의 `uiUniqueIdentifier / uiId / ui_id` → 저장본 `row.id` → `report.rows.get(U)` → `map.byId.get(U)` |

같은 Create Catalog Task를 세 번 배치하면 Action **정의** ID는 세 곳이 동일하다. Step 위치를 구분하는 키는 K와 U다. `row.record`는 현재 저장본의 인스턴스 ID다. 실행 버전이 다르면 K와 달라질 수 있다.

**PDI 관측** · 해당 실행의 `sys_flow_context.snapshot`은 `sys_hub_flow.latest_snapshot`과 같았다. 이 값으로는 Action 행을 찾지 못했고, 같은 Flow의 `master_snapshot`에 속한 두 행에서 실행 화면의 K를 찾았다. 실행별 K가 어떤 버전에 속하는지 확인한 뒤 U를 대조한다. 최신 `master_snapshot`을 과거 실행의 기본값으로 쓰지 않는다.

### 4.3 매핑 절차

1. `C.flow === F`를 확인하고 보고서가 C를 가리키는지, 테스트 플래그와 상태가 맞는지 대조한다. 원본 Flow ID와 스냅샷 ID를 구분한다. 실행 중 상태가 바뀌면 1회 재조회하고 여전히 모순되면 제외한다.
2. `result.flow.actionInstances`, `subflowInstances`, `flowLogicInstances` 등 검증한 목록으로 실행 버전의 `K → {U, kind, definitionId, parent, version}` 색인을 만든다. 보고서에 정의가 없으면 S가 확인되고 읽을 수 있는 경우에만 동일 스냅샷의 구성 요소로 보완한다. 현재 초안을 과거 실행 정의로 사용하지 않는다.
3. `flowReport.actionOperationsReports`, `subflowOperationsReports`, `flowLogicOperationsReports`를 순회한다. key와 `instanceReference`가 모두 있으면 일치해야 한다. 일부 형식은 Logic도 Action 목록에 담는다. 이 경우 실행 버전의 명시적인 정의로 유형이 확인될 때만 분리한다.
4. 동일 버전이 증명된 경우 K와 현재 `row.record`를 직접 매칭하고 U가 있다면 교차 검증한다. 별도 스냅샷이면 K에서 U를 구한 뒤 저장본의 U가 유일한지, 유형·정의·부모 경로·실행에 관련된 설정과 분기 구조가 같은지 확인한다. 스냅샷과 저장본의 버전 동일성 또는 검증한 동등성 지문이 있어야 현재 카드에 표시한다. 현재의 `row.digest` 하나나 수정 시각 비교만으로는 부족하다.
5. **일치** 시 U로 카드에 연결한다. **버전 차이·미확인**이면 S와 K 기준으로 ‘실행 당시 단계’에만 표시한다. 키 충돌, 중복 UI ID, 모순된 부모는 **연결 불가**다. 이름·번역·순번·시각 근접만으로 대체하지 않는다.
6. 관측 단위는 `(contextId, snapshotId, callPath, operationKey, iteration, attempt)`다. 같은 Subflow의 서로 다른 호출 위치를 분리한다. 반복·재시도를 구분할 수 없으면 보고된 상위 구간만 표시하고 개별 실행 순위에서 제외한다. 병렬 구간은 합류를 마지막까지 기다리게 한 분기가 증명될 때만 전체 지연에 귀속한다.

예를 들어 실행 스냅샷의 `K17 → U9`와 편집기의 `K84 → U9`는 다른 인스턴스다. 검증된 카드 경로와 설정이 같으면 U9로 이동할 수 있다. 같은 U9의 Wait가 변경됐다면 이전 수치는 기존 스냅샷에만 남긴다.

동등성 판정은 버전당 한 번만 수행한다. 양쪽에서 같은 방식으로 읽을 수 있는 Trigger 정의와 조건, 각 U의 종류·부모·순서·분기·호출 대상·Action 버전·실행 입력과 참조를 정규화해 로컬에서 비교한다. 실행 시 실제로 계산된 입력값은 설계 입력과 비교하지 않는다. 화면 번호나 표시명, 서로 다른 버전에서 새로 부여되는 K는 지문에서 제외한다. 순서는 형제 노드 안의 실행 순서로 표현한다. 동적 스크립트나 참조를 양쪽에서 같은 기준으로 확인할 수 없으면 동등성을 유보한다. 비교 결과만 남기고 원문은 버린다.

### 4.4 업무 레코드와의 연결

| 단계 | 직접 확인할 근거 | 근거가 부족한 경우 |
|---|---|---|
| Service Catalog Trigger | SDK 정의 `c43a1011c36813002841b63b12d3ae15`의 출력은 `request_item`이다. Context의 대상과 RITM 참조를 대조한다. | 기존 Incident용 `current`만 찾아서 누락 처리하지 않는다. 현재 품목 설정만 보이면 품목 단위로 제한한다. |
| Ask for Approval | `f8f2e9920b10030085c083eb37673abd`. Action 구간과 `approval_state`는 별도 관측한다. 개별 승인 행은 실제 대상과 해당 실행·Action에 대한 직접 참조가 함께 확인될 때만 Step에 귀속한다. | 승인 대상과 시간대가 맞아도 여러 승인 라운드가 있을 수 있다. 직접 참조가 없으면 ‘관련 승인 후보’로만 표시한다. |
| Create Catalog Task | `af51fd0e73141300612c273ffff6a785`. 출력 `Catalog Task`의 레코드 ID, 대상 테이블 `sc_task`, `sc_task.request_item`과 당시 `ah_requested_item` 또는 검증된 Trigger 참조를 대조한다. | Basic에서 출력이 생략되면 단계 시간까지만 실측한다. RITM에 속한 작업은 별도 목록에 둔다. |
| Wait for Condition | `89ce8a4187120010663ca1bb36cb0be3`. 기다린 레코드 ID와 테이블 또는 확인된 이전 출력의 직접 참조를 검증한다. 단계 시작부터 재개까지 측정한다. | 대기 사유나 타임아웃 근거가 없으면 ‘조건 대기’만 표시한다. |
| 기간 대기·일정 대기 | 실행 당시 정의와 목표 시각이 검증되면 계획 대기와 초과분을 구분한다. | 예정된 대기는 일반 지연 순위에서 제외한다. |
| 일반 Action·연계·Subflow | 보고서에서 확인한 실행 단위의 경과 시간과 상태만 측정한다. | 외부 시스템, 큐, 네트워크, 사람의 책임을 추정하지 않는다. 자식 시간과 상위 시간을 더하지 않는다. |

SDK 출력 명칭은 런타임 JSON 경로가 아니다. `Catalog Task`의 실제 키·표현·테이블·ID는 허용된 예시 응답으로 확인한 뒤 허용 목록에 등록한다. 32자리 값을 무작위로 찾거나 표시 번호로 결합하지 않는다. 현재 `reviewInputs()`는 공백이 있는 출력 이름을 일반 참조로 해석하지 못할 수 있다. 기존 파서를 넓히기보다 해당 표준 Action의 명시적 출력 계약을 검증한다.

**후보 표시 기준** · 출력이 없어도 같은 요청, 일치하는 대상 테이블, 실행 구간과 양립하는 생성 시각, 실행 당시 정적으로 확인한 배정 그룹을 모두 만족하는 Task가 하나면 상세 목록에서 ‘후보 1건’으로 표시할 수 있다. 최초 배정 그룹과 현재 그룹은 구분한다. 두 Step이 같은 후보를 가리키거나 여러 후보가 남으면 ‘구분 불가’로 표시한다. 후보는 직접 연결률, Step별 담당 그룹 순위, 지연 시간 분해에서 제외한다.

**설명만 일치하는 경우** · 실험 D의 ‘후보’는 현재 정의와의 문자열 일치만 보여 주는 실험용 표시다. 위 조건을 모두 확인한 후보와 구분한다. 제목이 바뀌거나 현재 Flow와 과거 게시본이 달라질 수 있으므로 조사 단서로만 다룬다. 일치하지 않은 나머지 Task를 순서나 소거법으로 배정하지 않는다.

[Create Catalog Task](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/create-catalog-task-flow-designer.html)의 `ah_wait`는 **실행 당시** 평가값 또는 실행 당시의 명확한 정적 상수로 판정한다. `true`면 작업 생존 구간과 Action 구간의 교집합을 ‘작업 완료 대기와 겹친 시간’으로 표시한다. `false`면 생성 관계만 유지한다. 동적 입력값이 없으면 대기 여부를 미확인으로 둔다. 이후 별도 Wait가 등장하면 그 Wait에서 실제로 겹친 시간만 다룬다.

[Ask for Approval](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/ask-approval-flow-designer.html)의 표준 출력은 승인 상태다. 승인자별 레코드 ID를 보장하지 않는다. 여러 사람의 동시 대기를 합산하지 않는다. 승인 요청 시점은 `requested` 전이, 종료는 결정·취소·더 이상 필요하지 않음 등의 확인된 전이로 구분한다. `sys_updated_on`을 승인 시각으로 사용하지 않는다.

### 4.5 매핑 출력 계약

~~~ts
type Finding = {
  runKey: string
  snapshotKey?: string
  operationKey?: string
  uiId?: string
  caseLink: 'crossChecked' | 'direct' | 'catalogOnly' | 'unknown' | 'conflict'
  stepLink: 'current' | 'snapshotOnly' | 'unknown' | 'conflict'
  recordLink: 'direct' | 'candidate' | 'none' | 'conflict'
  wait: 'blocking' | 'nonBlocking' | 'unknown'
  state: 'completed' | 'waiting' | 'running' | 'error' | 'cancelled' | 'skipped' | 'unknown'
  startUtcMs?: number
  endUtcMs?: number
  durationMs?: number
  openAgeMs?: number
  reasons: string[]
}
~~~

내부 키는 검사 세대 내에서만 유효하다. 예를 들어 `NO_REPORT`, `VERSION_MISMATCH`, `NO_OUTPUT_ID`, `MULTIPLE_CANDIDATES`, `AUDIT_GAP`, `PARTIAL_PAGE`를 근거로 보존한다. 필드 누락은 0이나 실행 생략을 뜻하지 않는다. 직접 연결되지 않은 작업으로 산출한 그룹·개인 지표를 Step 통계에 넣지 않는다.

## 5. 지연 계산과 우선순위

### 5.1 서로 다른 시계

| 표시값 | 계산 | 사용 조건 |
|---|---|---|
| 완료된 Step 경과 | `operation.endTime − operation.startTime` | 동일 실행·작업의 유효한 UTC 시각 쌍. 시작·끝이 없으면 단위와 의미가 검증된 런타임 duration만 별도 출처로 사용 |
| 진행 중인 Step 경과 | `asOf − operation.startTime` | 해당 단계의 진행·대기 상태가 명시된 경우. 대기 전환 시각이 없으면 ‘대기 시작 후’로 표시하지 않음 |
| 열린 Task 경과 | `asOf − sys_created_on` | 활성 업무. 배정 대기 시간과 분리 |
| 완료된 Task 경과 | `closed_at − sys_created_on` | 종료 상태와 시각이 일치. 재오픈·취소는 분리 |
| 그룹 내 미배정 | `assignment_group = G`이면서 `assigned_to`가 비어 있는 것으로 확인된 구간의 길이 | 그룹·담당자 두 필드의 이력 범위가 겹쳐야 함 |
| 특정 Step과 겹친 미배정 | 미배정 구간과 완료 대기 Step, 해당 Task의 유효 구간이 모두 겹친 길이 | 직접 연결과 완료 대기 확인이 필수 |

현재 [테스트 비교기](../extension/subflow-reader.js)의 `startMs`와 `elapsedMs`는 각각 **Flow 시작부터** 해당 Action 시작·종료까지의 오프셋이다. 두 값이 모두 유효할 때 Action 시간은 `elapsedMs - startMs`다. 예를 들어 09:00 시작, 09:30 진입, 15:30 종료라면 누적 6시간 30분 중 해당 Action은 6시간이다. `sys_flow_context.run_time`, `sys_updated_on`, Studio의 Run time으로 대체하지 않는다. PDI에서 작업 B의 생성부터 종료까지는 464초였고 이를 기다린 카드의 Run time은 139ms였다. 이 두 값으로 해당 Step의 실제 종료 시각을 복원하지 않는다.

모든 구간은 UTC의 반열린 구간 `[start, end)`으로 계산한다. 음수·미래·모호한 지역 시각은 제외한다. 첫 버전은 달력상 경과 시간이다. 영업시간은 검증된 SLA의 업무시간 필드에만 별도 표시한다. SLA 위반 건수는 SLA 정의와 주기별로 처리하고 하나의 업무에서 여러 위반이 있어도 영향받은 요청 수는 고유 RITM으로 센다. SLA 동시 발생은 원인 판정과 구분한다.

### 5.2 이력 복원

1. Task별, 필드별로 변경 전후 값과 변경 시각을 정렬한다. 테이블·레코드·필드가 모두 허용 목록 안에 있어야 한다. 동일 이벤트 ID는 한 번만 처리한다.
2. 연속 이벤트의 이전 값과 직전 결과, 마지막 값과 현재 상태를 대조한다. 같은 초에 여러 변경이 있으면 검증된 변경 순서 또는 유일하게 이어지는 전이만 사용한다. ID 정렬로 시간 순서를 만들어내지 않는다.
3. 생성 시 초기값 또는 생성부터의 감사 범위를 확인한 경우에만 최초 배정 지연을 계산한다. 감사 시작이 늦었거나 페이지가 잘렸다면 입증되는 구간만 하한으로 표시한다. 현재 미배정이라는 사실만으로 생성 이후 계속 미배정이었다고 보지 않는다.
4. 모든 상태 경계에서 구간을 잘라 그룹별 미배정·담당자 지정·그룹 미지정·미확인으로 나눈다. 그룹 A → B → A는 그룹 변경 2회, 복귀 1회다. 최초 배정은 재배정에서 제외한다. 보류·승인과 겹치면 중첩 사유로 표시하고 총시간에 중복 반영하지 않는다.
5. `assigned_to`는 당시 배정 대상, 감사 행의 변경자는 기록을 변경한 주체다. 그룹 기본 화면을 제공한다. 담당자 이름은 권한이 있는 사용자가 원본 업무를 열어 확인한다. 담당 기간을 실작업 시간으로 환산하지 않는다.

### 5.3 첫 화면 두 목록

**지금 확인할 요청**에는 미종료 요청과 완료 요청에 남은 열린 작업을 구분해 넣는다. 범위 안의 열린 SCTASK에서 부모를 역조회하고 RITM과 SCTASK 각각의 ID로 중복을 제거한다. 확인된 SLA 위반, 임박한 예정 시각, 오래 열린 작업을 구분해 정렬 근거를 표시한다. Step 대기가 미확인이면 RITM 또는 SCTASK 목록에서만 경과 시간을 보여준다. 상세를 열면 마지막으로 검증한 상태와 시각을 표시한다.

**Flow 대기와 업무 미종료**를 따로 센다. PDI 사례처럼 `Context.state=COMPLETE`이고 `RITM.active=true`이면 ‘Flow 완료 후 열린 요청’에 표시한다. `Context.state=WAITING`이어도 특정 카드의 대기 상태를 확인해야 그 위치를 강조한다. 이번 화면에서 두 번째 카드는 `NOT_READY`와 `Waiting`을 함께 표시했다. `NOT_READY`만으로 대기 중이라고 추정하지 않는다.

**반복 지연 단계**에는 동일 실행 버전·품목·우선순위의 비교 가능한 완료 건만 넣는다. 해당 단계의 대표값은 P50, 긴 꼬리는 P90으로 제시한다. 초기 기준은 유효 완료 10건 이상에서 순위, 20건 이상에서 P90을 표시하는 것이다. 분위수는 오름차순 `ceil(p × n)`번째 값으로 계산한다. 분기 미진입, 미종료, 오류, 취소, 중복, 측정 실패 수를 별도 표시한다.

- 합의된 단계 목표 시간 B가 있으면 각 실행에서 `max(0, duration − B)`를 구한다. 없으면 같은 조건에서의 단계별 P50을 기준으로 **중앙값 초과 시간**을 구한다. 두 기준의 순위를 섞지 않는다. 중앙값 기준은 변동이 큰 단계를 찾는 용도라서 항상 느린 단계는 P50 내림차순도 함께 검토한다.
- 검증된 독립 구간만 단계별로 합산해 상위 3개와 초과 건수, 고유 요청 수, 기준값을 표시한다. 반복·병렬·상하위 중복이 해소되지 않으면 별도 관측치로 남긴다. 단계별 합을 전체 요청 절감 예상 시간으로 표현하지 않는다. 표본이 적으면 순위 대신 개별 사례를 보여준다.
- 예를 들어 10건의 동일 Step 중 8건이 1시간, 나머지가 5시간과 7시간이면 P50은 1시간, 중앙값 초과 합은 10시간이다. 진행 중인 20시간짜리 한 건은 ‘지금 확인할 요청’에만 나타난다.
- 결과 상단에는 `조회 Context / 비테스트 확인 / RITM 연결 / 보고서 조회 시도 / 보고서 사용 가능 / 현재 버전 연결`을 건수로 표시한다. 단계별로 `완료 시간 실측 건수`, `생성 Task 직접 연결 건수 / 확인한 생성 실행 수`, `배정 이력 복원 건수 / 직접 연결 Task 수`를 따로 표시한다. 분모가 0이면 비율을 내지 않는다. 표본 상한에 도달하면 ‘최근 N건’으로 표시한다.

## 6. 한 요청으로 검증하는 예

가상의 RITM0042에 두 개의 동일한 Create Catalog Task Action이 있다. 현재 버전과 실행 버전은 일치한다.

| 시간 | 실행과 업무 이력 | 표시할 내용 |
|---|---|---|
| 09:00–09:30 | #01 승인 요청 시작과 종료 | 승인 Action 경과 30분. 승인자별 지연은 미확인 |
| 09:30–15:30 | #02가 SCTASK0101을 생성하고 종료까지 대기 | Action 경과 6시간 |
| 09:30–14:30 | SCTASK0101은 보안팀에 속하며 담당자 없음 | 직접 연결과 배정 이력 모두 확인 시 #02와 겹친 미배정 5시간 |
| 14:30–15:30 | 담당자 지정 후 Task 종료 | 배정 후 경과 1시간 |
| 15:30:00–15:30:02 | #03이 SCTASK0102를 생성하고 즉시 진행 | #03 경과 2초 |
| 15:30–18:30 | SCTASK0102는 운영팀에서 생성 시 배정, 3시간 후 종료 | 업무 처리 경과 3시간. #03의 지연에 넣지 않음 |

같은 사례에서 **출력 Task ID만 가리면** #02의 6시간은 유지되고 보안팀 5시간은 SCTASK0101의 이력에서만 보인다. **보고서까지 가리면** 두 업무의 경과 시간은 남지만 현재 Step에는 시간이 표시되지 않는다. **이력만 가리면** 확인된 생성 관계와 소요 시간은 유지되고 미배정 시간만 사라진다.

## 7. 구현 순서와 출시 판단

현재 [Step 집계와 Diagram 연결](bottleneck.md)까지 개발판에서 확인했다. 아래의 첫 실험은 A~E에서 진행한 범위를 설명한다. 단계별 분석을 위한 추가 표본 확보는 첫 화면 개발과 분리한다.

### 첫 실험

가장 먼저 실제 대상 릴리스에서 **기존 비테스트 실행 1건**을 사용자의 권한으로 읽어 아래 표의 가능 여부를 기록한다. 같은 RITM의 두 Task를 서로 다른 Action이 만든 사례가 가장 유용하다. Studio 테스트 성공으로 운영 가용성을 대신 판정하지 않는다.

| 확인할 질문 | 확인할 값 | 실패 시 제품 동작 |
|---|---|---|
| 원본 연결이 가능한가? | F, C, R, 양쪽 참조 일치, 비테스트 확인 | 별도 품목 보기 또는 조회 불가 |
| 실행 시간이 노출되는가? | 보고서 형식, 실행 당시 보고 수준, Action별 상태·시각·단위 | 요청·Task 현황만 제공 |
| 실제 카드와 맞는가? | 스냅샷 S, K와 U, 부모·정의·설정 동등성 | 실행 버전별 목록만 제공 |
| 어떤 Task가 어느 카드에서 생성됐는가? | 실제 출력 경로, 레코드 ID, 부모 요청과 Wait 근거 | Step 시간과 업무 목록 분리 |
| 대기 원인을 분해할 수 있는가? | 초기 배정 근거, 변경 이력 연속성, 그룹·상태 필드 접근 | 경과 시간과 현재 배정만 표시 |

이후 10건으로 확대해 수작업으로 확인한 실행 상세·요청·Task 타임라인과 대조한다. 테스트 기록은 익명화된 구조, 분모, 누락 사유, 정답 대비 오연결 수만 남긴다. **잘못된 직접 연결 0건**을 첫 통과 기준으로 둔다. 직접 연결률이 낮으면 업무 현황과 실행 시간 표시를 먼저 출시하고 Step별 원인 분석은 해당 근거가 있는 환경에서만 연다.

### 회귀 시나리오

- 기존 Studio 테스트 비교는 계속 운영 실행과 미종료 실행을 거부한다. 병목 분석은 명시적 시작 전 네트워크 요청이 없다.
- 동일 Action 두 개, 동일 이름의 Step, 재배포 후 순서·Wait 변경, 동일 Subflow의 두 호출, 같은 RITM 재실행을 각기 분리한다.
- 보고 Off, Basic에서 출력 생략, 테스트만 존재, 보존 만료, 필드 ACL 누락, 조회 범위 밖 결과, 부분 페이지, 429, 중간 계정 변경을 검증한다.
- 병렬 4시간과 6시간이 겹치면 총 10시간으로 보고하지 않는다. 미종료 건은 완료 분포에 들어가지 않는다. `approved` 상태만 있으면 승인 일을 추정하지 않는다.
- 세션 토큰과 원본 입력·출력, 이메일, 메모, 담당자 이름을 외부 모델·MCP·Helper·로그·브라우저 영구 저장소로 전달하지 않는다. 상세 이동은 직접 읽은 ID와 허용된 테이블로 같은 인스턴스의 원본을 연다.
- 문서·Flow·저장본·계정 전환, 재검사, 취소, 닫기 시 다음 배치를 중지하고 이전 세대의 지연 응답과 패널 데이터를 폐기한다. 이미 주입된 요청은 문서 내 타임아웃으로도 제한한다. 출시 전 [개인정보 안내](../PRIVACY.md)와 [스토어판 안내](webstore/PRIVACY.md)는 실제 배포 범위에 맞게 갱신한다.
