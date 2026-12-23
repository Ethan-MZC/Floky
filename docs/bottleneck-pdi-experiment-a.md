# 실험 A · Basic에서 후속 Step이 Task를 참조하면 ID가 보일까?

**2026-12-23 · PDI 일반 실행 두 건 비교 · 기존 대조군 1건, 신규 실험군 1건**

**이번 실험에서는 후속 Step에서 Task를 사용해도 Floky가 실행 상세에서 Task ID를 얻지 못했다.** 생성 Action 출력 0/2, 후속 Action 입력 0/2였다. 업무 테이블에서 같은 요청에 속한 Task ID 두 개를 확인했고 실행 카드 네 개도 모두 찾았다. 어떤 카드가 어느 Task를 생성했는지를 직접 증명하는 값은 없었다.

[후속 실험 B](bottleneck-pdi-experiment-b.md)에서 같은 Flow에 Full을 적용하자 두 생성 출력과 후속 입력에서 실제 Task ID를 확인했다. Step 종료 시각은 여전히 0/4였다.

## 1. 무엇을 바꿨나

[기존 대조군](bottleneck-pdi-poc-2.md)을 복제했다. 같은 PDI 계정에서 Service Catalog 트리거, 두 생성 Action의 대상, 설명, Wait 설정과 Flow별 Basic을 유지했다. 복사본에 아래 두 조회만 추가했다.

| 순서 | Action | 입력 또는 설정 | 목적 |
|---|---|---|---|
| 1 | Create Catalog Task | Trigger의 Requested Item · Wait 해제 | 작업 A 생성 |
| 2 | Create Catalog Task | 같은 Requested Item · Wait 선택 | 작업 B 생성 후 완료 대기 |
| 3 | Get Attachments on Record | Source Record ← **1번 Catalog Task** | 작업 A 레코드 사용 |
| 4 | Get Attachments on Record | Source Record ← **2번 Catalog Task** | 작업 B 레코드 사용 |

후속 입력에 레코드형 Data Pill을 연결했다. 작업 설명, 로그, 별도 필드에 ID를 복사하지 않았다. 두 입력을 저장한 뒤 다시 열어 연결 방향을 대조했다. 실험용 레코드는 첨부를 추가하지 않았고 후속 Action은 해당 레코드의 첨부 목록 조회만 수행한다.

전용 품목의 기존 요청과 복사본의 실행이 각각 0건임을 확인한 뒤 일반 주문 1건을 생성했다. `is_test_run=false`, `calling_source=SERVICE_CATALOG`, `reporting=BASIC`과 양방향 RITM 참조를 확인했다. A를 닫은 뒤 Context는 WAITING을 유지했다. B를 닫은 뒤 두 후속 조회가 모두 실행됐고 Context는 COMPLETE로 전환됐다.

## 2. 같은 수집기로 얻은 결과

[Floky 수집기](../scripts/catalog-run-poc.js)로 실험군과 기존 대조군을 각각 한 번씩 읽었다. 조회당 GET 8회였다. 대조군은 과거의 동일 실행을 다시 조회했으며 주문을 추가하지 않았다.

| 측정 항목 | 대조군 · 후속 참조 없음 | 실험 A · 후속 참조 있음 |
|---|---:|---:|
| 완료 Action / 예상 Action | 2/2 | 4/4 |
| 실행 키와 저장본 위치 일치 | 2/2 | 4/4 |
| RITM 하위 Task ID 수집 | 2/2 | 2/2 |
| 생성 Action 출력의 Task ID | 0/2 | **0/2** |
| 후속 Action 입력의 Task ID | 해당 없음 | **0/2** |
| Step 종료 시각 | 0/2 | 0/4 |
| 작업별 생성~종료 경과 | 438초, 464초 | 77초, 96초 |

실험 A의 `flowReport.actionOperationsReports`에서 네 Action 모두 `operationsInput.data`와 `operationsOutput.data`의 항목 수가 0이었다. 기대한 필드의 이름만 못 찾은 경우와 구분된다. 생성 출력의 `Catalog Task`와 후속 입력의 `source_record`를 별도 검사하고, 값이 존재하면 같은 RITM의 실제 `sc_task.sys_id`와 비교하도록 했다. 직접 연결을 한 건도 표시하지 않았으므로 오연결률은 계산할 수 없다.

### 실제 대기와 실행 시간

첫 생성 Step의 시작을 0초로 맞췄다. API의 시작 시각에는 시간대 표기가 없어 같은 보고서 안의 초 단위 차이만 비교했다.

| Step | 시작 시각 차이 | Studio Run time | 종료 시각 | 입력 / 출력 항목 |
|---|---:|---:|---|---:|
| 1 · 생성 | 0초 | 102ms | 없음 | 0 / 0 |
| 2 · 생성 및 대기 | 0초 | 131ms | 없음 | 0 / 0 |
| 3 · A 조회 | +97초 | 4ms | 없음 | 0 / 0 |
| 4 · B 조회 | +97초 | 1ms | 없음 | 0 / 0 |

이 직렬 실행에서는 2번 시작부터 3번 시작까지 **97초**가 지났다. 작업 B는 **96초** 동안 열려 있었다. 실험자가 작업을 종료한 시점이 두 값에 영향을 줬다. 시작 시각 간격에는 재개 처리와 시각 정밀도 영향이 섞일 수 있다. 이를 2번 Step의 정확한 대기 시간으로 표시하거나 1초를 엔진 지연으로 단정하지 않는다.

## 3. 제품 판단

- **기각할 가정** · Basic에서 후속 Action이 출력 레코드를 참조하기만 하면 실행 상세에 해당 ID가 보인다는 가정은 이 사례에서 성립하지 않았다.
- **가능한 기능** · 확인된 카드별 실행 상태와 같은 RITM에 속한 Task의 처리 경과를 구분해 표시한다. 직렬 경로가 확실하면 다음 Step까지의 시작 간격을 참고값으로 제공할 수 있다.
- **보류할 기능** · 출력이나 입력의 직접 근거가 없을 때 Task의 지연 시간을 특정 Step이나 담당 팀에 귀속하지 않는다. 같은 초에 생성된 작업의 순서나 설명은 직접 연결의 근거로 삼지 않는다.
- **남은 불확실성** · 각 조건의 표본은 한 건이다. 조회 전용 일반 Action에 레코드를 전달한 경우만 시험했다. Subflow 입출력, 다른 릴리스나 권한, 보존 정책, 다른 보고 수준에서의 동작은 결론에 포함하지 않는다. Studio에는 보존 정책 안내도 표시됐다. 이번 비교만으로 누락 원인을 하나로 확정할 수 없다.

## 4. 실험 종료 상태와 재현

실험 A의 Flow는 게시 상태로 보존했다. 전용 품목은 비활성화했고 두 하위 Task를 완료했다. RITM 자체를 닫는 단계는 없어 조회 시 활성 상태였다. 기존 대조군과 전역 보고 설정은 변경하지 않았다. 외부 발송이나 외부 연계 없이 진행했고 기존 Application scope와 Update Set을 복구했다. 임시 Chrome 미리보기는 검증 후 원래 파일로 복구했다.

[회귀 테스트](../tests/catalog-run-poc.test.cjs)는 익명화한 시간 차이와 빈 입출력을 재현한다. ID가 상충하거나 중복되는 경우는 합성 데이터로 검사한다. 저장된 실행을 다시 읽을 때는 이 저장소의 개발용 확장에서 해당 편집기를 열고 **PDI · Basic 실행 1건 확인**을 선택한다. 실험용 리더는 선택한 보고 수준에 맞는 일반 실행이 하나일 때만 결과를 반환한다.

~~~sh
node --test tests/catalog-run-poc.test.cjs tests/bottleneck-poc.test.cjs
~~~

[1차 수작업 대조](bottleneck-pdi-poc.md) · [2차 자동 수집](bottleneck-pdi-poc-2.md) · [제품 로드맵](bottleneck-roadmap.md)
