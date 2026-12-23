# Floky에서 기존 PDI 일반 실행 읽기 · 2차 PoC

**결론** · Chrome의 Floky 확장이 기존 Basic 실행에서 두 Action을 찾고 두 SCTASK의 ID와 처리 경과를 읽었다. **Step 종료 시각은 0/2, 어느 Step이 어떤 Task를 생성했는지 직접 확인한 건수도 0/2**다. 두 Action 모두 실행 상세에 `endTime` 필드가 없었고, 출력 데이터는 비어 있었다.

이번 실험의 질문은 [1차 수작업 대조](bottleneck-pdi-poc.md)에서 화면으로 볼 수 없었던 정보가 실행 상세 응답에는 남아 있는지였다. 같은 PDI 계정과 이미 완료된 일반 요청 한 건을 사용했다. Flow 재실행, 새 주문, Task 변경, 보고 수준 변경 없이 진행했다.

[후속 실험 A](bottleneck-pdi-experiment-a.md)에서는 Flow 복사본에 두 Task를 각각 참조하는 조회 Action을 추가했다. Basic 일반 실행에서 생성 출력과 후속 입력 모두 Task ID가 0/2였다.

## 실제로 받은 근거

| 읽은 값 | Step 1 | Step 2 |
|---|---|---|
| 실행 당시 Action 키 → 저장본 UI ID | 일치 | 일치 |
| 상태 | 완료 | 완료 |
| `operationsCore.startTime` | 같은 초, 시간대 표기 없음 | 같은 초, 시간대 표기 없음 |
| `operationsCore.endTime` | 필드 없음 | 필드 없음 |
| `operationsCore.runTime` | 181 | 139 |
| `operationsInput.data` 항목 수 | 0 | 0 |
| `operationsOutput.data` 항목 수 | 0 | 0 |
| 생성 Task 직접 연결 | 보류 | 보류 |

두 시작 시각은 `YYYY-MM-DD HH:mm:ss` 형식으로 Studio에서 확인한 초와 일치했다. UTC 오프셋이 없어서 원래 표현을 유지했다. Flow 전체의 `operationsCore.endTime`에도 값이 없었다. `runTime`은 1차 Studio 화면의 181ms와 139ms에 각각 대응했다.

**Task 목록은 별도로 검증했다.** `sc_task.request_item`으로 같은 RITM에 속한 서로 다른 레코드 두 건을 확인했다. 각 Task의 `closed_at − sys_created_on`은 **438초와 464초**였다. 1차에서 수작업으로 확인한 7분 18초와 7분 44초가 그대로 재현됐다. 이 숫자는 Step에 배분하지 않는다.

이 구분은 실제 병목 해석에 영향을 준다. 1차에서 A를 닫은 뒤에도 Step 2는 계속 기다렸고, B를 닫자 완료됐다. Step 2의 `runTime`은 139ms였다. 여기에 시작 시각을 더하면 수분간 기다린 사실이 사라진다. 두 작업이 같은 초에 만들어졌으므로 생성 시각으로 짝을 고를 수도 없다.

## 자동 수집 경로

[수집기](../scripts/catalog-run-poc.js)는 사용자가 Floky 사이드 패널의 **PDI · Basic 실행 1건 확인**을 누를 때만 실행된다. 기존 [Studio 테스트 비교](../extension/subflow-reader.js)의 일반 실행 제외 규칙은 유지했다.

| 순서 | 조회 대상 | 교차 검증 |
|---|---|---|
| 1 | 현재 계정 | 시작할 때와 반환하기 전에 같은 계정인지 확인 |
| 2 | `sys_hub_flow` | 열린 편집기의 ID, 실험용 이름, 두 스냅샷 참조 확인 |
| 3 | `sys_flow_context` | 동일 Flow의 Service Catalog 일반 실행이 정확히 한 건이고 Basic·완료 상태인지 확인 |
| 4 | `sc_req_item` | 원본 RITM의 `flow_context`가 해당 실행을 가리키는지 확인 |
| 5 | `sc_task` | 두 Task의 고유 ID와 부모 확인. 비활성·완료 상태와 시각이 유효할 때만 경과 계산 |
| 6 | `/api/now/processflow/operations/flow/context/{C}` | 보고서의 Context와 실행 상태를 대조한 뒤 두 Action의 시각과 출력 검사 |
| 7 | `sys_hub_action_instance_v2` | 실행 키 두 개와 master 소속 행을 대조한 뒤 UI ID로 저장본 두 행과 연결 |

이 환경에서는 한 번 누를 때 **GET 8회**가 발생했다. 계정 확인 2회, Table API 5회, 실행 상세 1회다. 진단 코드를 보완하며 같은 실행을 총 3회 조회했다. 분석 표본은 **일반 실행 1건**이다.

1차에는 API Explorer 목록에서 Action 테이블을 선택할 수 없었다. 이번에는 Floky에서 같은 세션으로 Table API GET을 호출해 **master 두 행과 저장본 두 행을 읽었다.** 실행 Context의 `snapshot`이 Flow의 `latest_snapshot`과 일치하는지 확인하고, 실행 상세의 작업 키가 `master_snapshot`에 실제로 존재하는지 대조했다. 두 쪽의 UI ID, 표준 Action 정의, 루트 위치와 순서도 일치했다. 과거 버전의 설정 동등성이나 Wait 값까지 자동으로 입증한 결과는 아니다.

### 무엇을 확인하지 못했나

- **Task ID의 출처**가 중요하다. 업무 테이블에서 Task ID를 자동으로 얻는 데 성공했지만, Action 출력에는 대응할 ID가 없었다. 따라서 직접 연결의 오연결률은 분모가 0이라 평가할 수 없다.
- 이번 계정과 이 Basic 실행에서 조회한 응답에 관한 결과다. 보고 수준, 보존 정책, 계정 권한 중 무엇이 누락을 결정했는지는 이 한 건으로 구분할 수 없다.
- 이 리더는 완료된 단일 사례 전용이다. 실시간 대기 상태 추적, 재배포, 여러 실행·반복·병렬, 승인과 배정 이력은 이번 자동 수집 범위 밖이다. 실제로 출력이 채워지는 경우의 키와 자료형도 추가 검증이 필요하다.

## 제품에 적용할 기준

1. **기본 화면**에서 요청별로 열린 Task와 현재 경과를 보여준다. 완료된 업무의 생성부터 종료까지는 Task 이력으로 표시한다.
2. **Flow 지도**에는 검증된 카드 위치와 상태를 표시한다. 시각 쌍이 없는 완료 Step에는 ‘경과 미확인’을 표시하고 반복 지연 순위에서 제외한다.
3. **생성 관계**는 출력의 Task ID, 대상 테이블, 실제 부모 RITM이 일치할 때만 표시한다. 시간 근접도, 작업 순서, 설명, 현재 Wait 설정은 직접 연결의 근거로 쓰지 않는다.

다음으로는 이미 상세 기록이 남아 있는 별도 일반 실행에서 출력 자료형과 종료 시각을 확인하는 실험이 가장 유용하다. 기존 실행만으로 비교할 수 없을 때는 새 실행을 별도 계획한다. 이번 실험에서는 설정을 올리거나 요청을 추가하지 않았다.

## 구현과 재현

- [사이드 패널](../extension/sidepanel.js)이 현재 Studio 문서에만 함수를 실행한다. 대상은 HTTPS 기반 `dev숫자.service-now.com`과 이름이 `Floky PDI Mapping` 뒤에 네 자리 숫자가 붙는 실험 Flow다. 선택한 조건에 맞는 실행이 여러 건이면 하나를 임의로 고르지 않는다.
- GET은 동일 출처로 한정하고 리다이렉트를 거부한다. 전체 조회 시간은 15초, 응답당 크기는 4 MiB로 제한했다. 원본 응답과 레코드 ID는 Studio 문서 안에서만 다루고 패널에는 시각, 건수와 판정만 반환한다.
- Chrome에서 실제 사용 중인 로컬 미리보기에 필요한 파일 세 개만 임시 적용했다. 테스트 종료 후 기존 두 파일의 해시가 원본과 일치하는지 확인하고 임시 파일을 제거했다. 재현하려면 이 저장소의 `extension/`을 사용하는 개발 빌드에서 기존 실험 Flow를 연다. 배포 패키지는 변경하지 않았다.
- [테스트](../tests/catalog-run-poc.test.cjs)는 관측한 Basic 응답 구조를 익명 시각과 기호화한 레코드로 재현한다. 종료 시각과 출력 ID가 채워진 경우는 합성 데이터로만 검증했다. 동일 탭의 중복 클릭, 문서·계정 변경, 다른 부모, 중복 ID, 접근 거절과 크기 초과도 확인한다.

~~~sh
node --test tests/catalog-run-poc.test.cjs tests/bottleneck-poc.test.cjs
~~~

[제품 로드맵](bottleneck-roadmap.md) · [매핑 설계](bottleneck-analysis.md) · [1차 실험](bottleneck-pdi-poc.md)
