# 실험 B · Full에서 생성 Step과 Task를 연결할 수 있을까?

**2026-12-23 · 같은 PDI, 같은 게시본, 일반 카탈로그 실행 두 건 비교**

Floky가 Full 실행에서 **생성 Step과 Task를 2/2 연결**했다. 후속 입력과 실제 요청의 하위 Task까지 일치했다. **Step 종료 시각은 0/4**였다. 두 번째 Step이 만든 Task가 85초 동안 열려 있었다는 사실은 확인했다. 두 번째 Step의 종료 시각은 확인할 수 없었다.

## Reporting Level이 바꾸는 것

Reporting Level은 ServiceNow가 **실행 시점에 어떤 정보를 실행 상세에 기록할지** 정하는 설정이다. 이 Flow의 두 번째 Action은 작업 B를 만들고 완료를 기다린다. Basic과 Full 모두 같은 작업을 만들고 기다린다. Full에서는 그때 반환한 레코드와 다음 Action으로 전달한 값도 조사할 수 있다.

| 설정 | ServiceNow가 제공하는 정보 | 이 실험에서 확인한 내용 |
|---|---|---|
| Basic | Flow·Subflow·Action의 실행 상태와 소요 시간, 트리거 및 Subflow 입출력 등 | 네 Action의 상태·시작 시각·Run time을 읽었다. 각 Action의 입력과 출력은 비었다. |
| Full | Action의 설정과 실행 당시 입력·출력 값까지 포함하는 디버깅용 상세 정보 | 생성된 Task와 후속 조회의 대상 레코드를 모두 읽었다. |

Workflow Studio에서 해당 Flow를 열고 **⋯ → Flow Reporting Settings → Reporting Level → Full → Update**를 선택했다. 인스턴스 기본값은 OFF로 유지했다. 기존 Basic 기록은 그대로 남았다. 일반 실행을 새로 한 이유다. Studio의 Test는 별도 보고 수준인 Trace를 사용하므로 비교에서 제외했다.

개별 Flow의 설정은 전역 기본값보다 우선한다. 실행 값이 더 많이 저장되므로 민감한 업무 데이터와 저장 비용을 고려해야 한다. ServiceNow는 상세 값 조회에 `fd_read_operations_all` 역할을 안내한다. 운영 환경에서 Full을 사용할 수 있는지와 사용자에게 보이는 값은 해당 환경에서 따로 확인해야 한다. [실행 상세와 조회 권한](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-execution-details.html) · [개별 Flow 설정과 성능 주의사항](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-execution-settings.html)

## 비교 조건과 결과

[실험 A](bottleneck-pdi-experiment-a.md)의 게시된 Flow와 전용 품목을 그대로 사용했다. Flow를 복사하거나 편집·재게시하지 않았다. 두 실행 모두 동일한 최신 스냅샷 및 네 카드와 일치했다. 이번에 새로 생성한 주문은 한 건이다. Task를 사람이 닫은 시각은 두 실행에서 다르므로 성능 차이를 검증하는 실험은 아니다.

| 측정 항목 | A · Basic | B · Full |
|---|---:|---:|
| 일반 실행 표본 | 1건 | 1건 |
| 두 방향의 요청 ↔ 실행 참조 확인 | 1/1 | 1/1 |
| 완료 및 편집기 카드 일치 | 4/4 | 4/4 |
| 업무 테이블에서 읽은 Task ID | 2/2 | 2/2 |
| 생성 출력에서 확인한 Task ID | 0/2 | **2/2** |
| 후속 입력에서 확인한 Task ID | 0/2 | **2/2** |
| 출력·입력·실제 Task가 일치한 연결 | 0/2 | **2/2** |
| Action별 `operationsCore.endTime` 필드 | 0/4 | **0/4** |

같은 최종 버전의 [확장 수집기](../scripts/catalog-run-poc.js)로 두 실행을 각각 다시 읽었다. 한 번 읽을 때 GET 8회가 발생했다. 수집기 개발 중 같은 기록을 여러 번 조회했으며 표본은 늘어나지 않았다.

### Full에서 실제로 본 네 카드

아래 Step은 Flow 편집기에 보이는 Action 한 개를 뜻한다. 첫 Step 시작 시각을 0초로 두었다. Task 경과는 해당 업무 레코드의 생성부터 종료까지다.

| Step | 시작 | Run time | 입력 / 출력 항목 | 확인한 참조 | 연결된 Task 경과 |
|---|---:|---:|---:|---|---:|
| ① Create Catalog Task · Wait 해제 | 0초 | 83ms | 7 / 3 | 작업 A 생성 | 44초 |
| ② Create Catalog Task · Wait 선택 | 0초 | 82ms | 7 / 3 | 작업 B 생성 | 85초 |
| ③ Get Attachments on Record | +85초 | 3ms | 2 / 4 | 작업 A 조회 | — |
| ④ Get Attachments on Record | +85초 | 3ms | 2 / 4 | 작업 B 조회 | — |

작업 A를 닫은 뒤 Context는 Waiting을 유지했다. 작업 B를 닫자 후속 두 Action이 실행되고 Context가 Complete로 전환됐다. **②의 Run time은 82ms, 작업 B의 경과는 85초, ②와 ③의 시작 시각 차이는 85초**다. 두 85초가 일치한 것은 한 건의 관측이다. 시작 시각 간격에는 재개 처리와 초 단위 정밀도의 영향이 섞일 수 있다. ①이 만든 작업도 44초 열려 있었지만 ②는 ①과 같은 초에 시작했다. Task 경과 전체를 Flow 대기 시간에 더하면 과대 집계한다.

보고서의 시작 시각에는 시간대 표기가 없었다. 같은 보고서 안에서 상대적인 차이만 비교했다. 네 Action 모두 `endTime` 키가 없었고 Flow 전체의 `operationsCore.endTime`에도 값이 없었다. 작업 종료, 다음 Step 시작, 시작 시각에 Run time을 더한 값을 Step 종료 시각으로 대입하지 않았다.

## Floky가 ID를 확인한 방법

1. `sys_flow_context`에서 같은 Flow의 `is_test_run=false`, `calling_source=SERVICE_CATALOG`, `source_table=sc_req_item` 실행을 당시의 `reporting` 값으로 구분한다. 선택한 수준의 표본이 정확히 한 건이고 완료 상태인지 확인한다.
2. 실행의 원본 요청과 `sc_req_item.flow_context`가 서로 가리키는지 확인한다. `sc_task.request_item`이 같은 요청인 두 작업의 서로 다른 `sys_id`를 확보한다.
3. 실행 스냅샷, Action 인스턴스 키, 저장된 UI ID와 Action 유형·위치가 일치해야 출력과 입력을 카드에 붙인다.
4. Full에서 관찰한 레코드의 `value.sys_id`는 배열이었다. 배열을 문자열로 변환하지 않았다. 아래 필드의 `value.table`과 32자리 16진수 `displayValue`를 함께 검사했다. Studio의 실제 레코드 링크와 요청의 하위 Task 목록으로도 대조했다.

| 실행 상세의 필드 | `value.table` | `displayValue`를 대조한 대상 |
|---|---|---|
| 생성 입력 `operationsInput.data.ah_requested_item` | `sc_req_item` | 해당 실행의 부모 RITM ID |
| 생성 출력 `operationsOutput.data['Catalog Task']` | `sc_task` | 해당 요청의 실제 Task ID |
| 후속 입력 `operationsInput.data.source_record` | `sc_task` | 해당 요청의 실제 Task ID |

5. 생성 대상 `ah_table_name.value`도 `sc_task`여야 한다. 이미 확인한 Data Pill 연결 ①→③, ②→④마다 서로 다른 두 출처가 같은 작업을 가리킬 때만 생성 Step에 Task 경과를 붙인다. ID가 중복되거나 충돌하면 해당 연결을 보류한다.

이 PDI의 해당 필드에서 확인한 형식이다. 다른 Action의 표시 문자열을 일반적인 레코드 ID로 취급하지 않는다. 원본 ID와 입출력 값은 페이지 안에서 대조하고 패널로는 일치 여부와 개수·시간만 전달한다.

## 제품 판단과 재현

- **기본 분석**은 요청별 Task 목록과 처리 경과를 기반으로 한다. Basic의 빈 입출력이나 같은 초에 생성된 순서만으로 생성 Step을 정하지 않는다.
- **상세 분석**은 실제로 확인한 연결에 한해 해당 Step에서 생성한 Task의 경과를 제공한다. 정확한 Step 종료 시각과 대기 시간은 독립적으로 검증한다.
- 이 표본은 단일 계정, 게시본 하나, 미리 확인한 두 쌍의 직렬 연결이다. 반복·병렬·재실행, 운영 환경의 권한과 보존 정책에 대한 일반화는 보류한다. [후속 실험 C](bottleneck-pdi-experiment-c.md)에서는 후속 참조가 없는 최초 Flow에서 대기 중과 완료 후에 각각 두 작업을 구분했다.

저장소의 개발용 확장에서 실험 A의 Flow 편집기를 열고 **PDI · Basic 실행 1건 확인**과 **실험 B · Full 실행 1건 확인**을 각각 누른다. 현재 설정을 바꾸거나 새 주문을 만들 필요가 없다. 보고서가 보존되어 있고 당시와 같은 조회 권한이 있어야 한다. [익명화한 회귀 테스트](../tests/catalog-run-poc.test.cjs)는 Task의 조회 순서가 뒤집혀도 같은 결과가 나오는지와 중복·상충·부모 불일치 시 연결을 보류하는지 점검한다.

실험 후 Flow를 **Basic**으로 복구했고 완료된 실행에는 **FULL**이 유지됨을 확인했다. 전용 품목은 다시 비활성화했다. 신규 Task 두 건은 Closed Complete이며 요청 품목인 RITM은 Open 상태다. 외부 발송·연계 없이 진행했고 기존 애플리케이션 범위, 업데이트 세트, Chrome 미리보기 파일과 패널 배치도 원래대로 복구했다.

[실험 A](bottleneck-pdi-experiment-a.md) · [제품 로드맵](bottleneck-roadmap.md) · [병목 분석 설계](bottleneck-analysis.md)
