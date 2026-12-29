# 실험 C · 후속 참조 없이도 Full에서 Task를 찾을 수 있을까?

**2026-12-23 UTC · 최초 Flow의 일반 주문 1건 · 대기 중과 완료 후 두 번 관찰**

**찾을 수 있었다.** Floky는 후속 Step이 없는 두 생성 Action의 출력으로 실제 Task 두 건을 각각 연결했다. 두 번째 Action이 대기 중일 때도 열린 Task의 ID가 있었다. 완료 후에도 같은 연결을 확인했다. 두 시점 모두 Step 종료 시각은 0/2였다.

## 1. 무엇을 비교했나

[최초 대조군](bottleneck-pdi-poc-2.md)과 같은 게시본, 같은 전용 품목, 같은 계정을 사용했다. Flow는 Service Catalog 트리거와 두 개의 Create Catalog Task로 끝난다. ①은 Wait 해제, ②는 Wait 선택 상태다. 두 Task 모두 트리거의 요청 품목(RITM)에 속한다. 생성 결과를 읽는 후속 Action, 추가 로그, 필드 기록은 없다.

Flow를 편집하거나 다시 게시하지 않고 해당 Flow의 Reporting Level만 Basic에서 Full로 바꿨다. 인스턴스 기본값은 OFF로 유지했다. 전용 품목을 잠시 활성화해 일반 요청 한 건을 제출하고 다시 비활성화했다. 실행은 `is_test_run=false`, `calling_source=SERVICE_CATALOG`, `reporting=FULL`이었다.

| 일반 실행 | 보고 수준 | 후속 참조 | 생성 출력과 실제 Task 연결 | Step 종료 시각 |
|---|---|---|---:|---:|
| [최초 대조군](bottleneck-pdi-poc-2.md) | Basic | 없음 | 0/2 | 0/2 |
| [실험 A](bottleneck-pdi-experiment-a.md) | Basic | 있음 | 0/2 | 0/4 |
| [실험 B](bottleneck-pdi-experiment-b.md) | Full | 있음 | 2/2 | 0/4 |
| **실험 C** | **Full** | **없음** | **2/2** | **0/2** |

같은 게시본끼리 비교할 수 있는 쌍은 최초 대조군과 C, A와 B다. 각 조건은 일반 실행 한 건이다. C를 대기 중과 완료 후에 읽은 결과는 한 건으로 집계한다. 최초 Basic 실행도 C와 같은 수집기로 다시 읽었으며 두 생성 Action의 입력과 출력은 각각 0개였다.

## 2. 열린 Task를 찾은 시점

두 Step은 같은 초에 시작했다. 작업 A만 닫은 뒤 Flow는 Waiting이었다. 이때 Studio의 두 출력에 모두 Task 링크가 있었고 Floky에서도 같은 요청의 실제 Task를 두 건 찾았다. 작업 B를 닫자 Flow가 Complete로 바뀌었다.

| Floky 조회 시점 | Step | 상태 | 입력 / 출력 항목 | Run time | 직접 확인한 Task |
|---|---|---|---:|---:|---|
| Flow 대기 중 | ① Wait 해제 | 완료 | 7 / 3 | 79ms | A · 완료, 35초 |
| Flow 대기 중 | ② Wait 선택 | 대기 | 7 / 1 | 85ms | B · 열림 |
| Flow 완료 후 | ① Wait 해제 | 완료 | 7 / 3 | 79ms | A · 완료, 35초 |
| Flow 완료 후 | ② Wait 선택 | 완료 | 7 / 3 | 97ms | B · 완료, 174초 |

**②가 대기하던 동안에도 출력 한 개에 Catalog Task가 들어 있었다.** 완료 후에는 출력이 세 개였다. Studio에서 먼저 본 대기 중 Run time은 78ms였고 이후 확장이 읽은 값은 85ms였다. 대기 중에 관찰한 값이므로 최종값과 구분한다.

두 시점의 Studio 링크를 요청 하위 Task 목록과 수작업으로 대조했다. 같은 카드가 같은 Task를 가리켰다. Floky는 매번 레코드를 다시 조회하고 ID를 페이지 내부에서 대조했다. 두 시점의 원본 ID를 저장하거나 외부로 전송하지 않았다.

## 3. 연결을 인정한 조건

1. 실행 당시 보고 수준으로 일반 실행 한 건을 선택했다. 실행의 원본 요청과 `sc_req_item.flow_context`가 서로 가리키고 해당 RITM에 서로 다른 Task가 두 건 있는지 확인했다.
2. 실행 스냅샷과 최신 게시본을 확인하고 실행 키, Action 유형, 순서, UI ID를 대조해 두 생성 카드를 찾았다.
3. 출력 `operationsOutput.data['Catalog Task']`의 `value.table`은 `sc_task`였다. `value.sys_id`는 배열이었고 `displayValue`에서 읽은 32자리 16진수 값이 실제 하위 Task의 `sys_id`와 일치했다. 입력의 생성 대상 테이블과 `ah_requested_item`의 테이블·부모 ID도 대조했다.
4. C에서는 후속 입력을 검사할 Step이 없다. 각 카드에 독립적인 생성 출력이 있어야 한다. 중복되거나 상충하는 값, 부모 불일치, 출력 누락은 연결을 보류한다. 설명·번호·목록 순서·시각으로 남은 한 건을 추정하지 않는다. B에서는 기존대로 후속 입력까지 일치해야 한다.
5. 대기 판정은 이 실험의 두 번째 Action에 한정했다. 실행 Context와 보고서가 대기 상태로 일치하고 해당 카드에 오류와 종료 시각이 없으며 출력으로 연결한 Task가 활성 상태이고 닫히지 않았는지 확인했다. 열린 작업에는 완료 경과를 표시하지 않는다.

## 4. 병목 분석에 적용할 범위

- **지금 확인할 수 있는 것**은 이 Full 실행에서 대기 중인 카드와 실제 열린 Task의 관계다. 별도 ServiceNow 앱이나 참조용 Action을 추가하지 않았다. 한 번의 클릭으로 현재 상태를 읽었다. 자동 새로고침과 다건 모니터링은 검증하지 않았다.
- **시간의 의미**를 구분한다. 작업 B의 174초는 `sc_task.closed_at − sys_created_on`이다. 사람이 실험을 진행하며 작업을 열어 둔 시간도 포함한다. ②의 최종 Run time은 97ms였다. 두 Action 모두 `operationsCore.endTime` 키가 없었다. Task 종료 시각이나 Run time으로 정확한 Step 종료 시각을 대체하지 않는다.
- **일반화할 수 없는 부분**은 다른 릴리스·권한·보존 정책, 병렬·반복·재실행, 다른 Action의 출력 형식이다. Basic에서는 이 직접 연결을 전제하지 않는다. 후속 검증에서는 여러 요청을 동시에 읽을 때의 오연결과 조회 도중 상태가 바뀌는 경우를 측정한다.

## 5. 재현과 정리

저장소의 개발용 확장에서 최초 Flow 편집기를 열어 **PDI · Basic 실행 1건 확인**과 **실험 C · Full 실행 1건 확인**을 각각 선택한다. 해당 보고 수준의 일반 실행이 정확히 한 건이고 보고서에 접근할 수 있어야 한다. 이번 조회는 한 번에 GET 8회였다. 완료된 실행에서 이전 대기 상태로 돌아갈 수 없으므로 [회귀 테스트](../tests/catalog-run-poc.test.cjs)에 두 시점의 관찰값을 익명화해 남겼다.

Flow는 Basic으로 복구했고 저장된 실행은 FULL과 Complete를 유지했다. 두 Task는 Closed Complete이며 RITM은 Open이다. 전용 품목은 비활성 상태다. 외부 발송과 외부 연계 없이 진행했다. 애플리케이션 범위, 업데이트 세트, Floky 패널 배치와 Chrome 미리보기 파일을 복구했다.

[수집기](../scripts/catalog-run-poc.js) · [로드맵](bottleneck-roadmap.md) · [상세 설계](bottleneck-analysis.md)
