# 검증 엔진 개발 순서

| 단계 | 산출물과 통과 기준 |
|---|---|
| 0 | 현재 구조와 기준선, 공개 데이터 형식 조사 |
| 1 | 직렬화 가능한 Flow IR, 요구사항 계약, 판정·근거와 지원 범위 |
| 2 | 모델별 JSON 요청, 확인 질문과 취소, 비정상 응답 차단 |
| 3 | 조건·수신 경로·횟수, 누락과 반례, 오프라인 재검사 |
| 4 | 합성 변이, 공개 JSON 어댑터, 한국어 평가 자료와 크기별 측정 |
| 5 | 사이드바 확인, 판정별 이동과 해설, 재검사 차이 |
| 6 | 승인 순서·시간, 반복·병렬, 중첩 호출, 실행 근거와 버전별 문서 검색 |

미리보기와 실제 인스턴스 테스트를 구별한다. 새 버전 번호, 원격 반영과 배포는 이번 작업 범위에서 제외한다.

## 2026-12-18 구현 기록

| 단계 | 변경과 판단 근거 | 확인한 동작 및 한계 |
|---|---|---|
| 0 | [현황](current-state.md), [공개 자료](../../../docs/verification/public-datasets.md)와 기존 테스트 기준선 | 기존 경로 모델과 읽기 경계를 유지한다. 원본 데이터 재배포는 보류했다. |
| 1 | [계약](../../../verification-contract.js), [어댑터](../../../verification-engine.js), [리더](../../../subflow-reader.js), [SDK 생성기](../../../mcp/sdk/review-schema.mjs), review-schema.js | JSON 왕복, 잘못된 형식·충돌 거부, SDK 4.15.0 정의 대조. 표시 이름만 같은 커스텀 액션은 보류한다. |
| 2 | [직접 연결](../../../ai-provider.js), mcp-panel.js, [Codex](../../../mcp/codex.mjs), scripts/package_helper.py | 직접 연결 6종 모의 응답, Codex 별도 스레드와 도구 차단, 취소 및 형식 오류. 이전 Helper는 새 규칙을 처리할 수 없어 업데이트 안내를 표시한다. |
| 3 | [검증](../../../verification-engine.js), [경로 계산](../../../review-paths.js), flow-review.test.cjs, verification.test.cjs | 합성 Table API 저장본에서 담당자와 관리자 경로 및 로그를 검사했다. 검증된 수신 경로와 실제 수신 여부를 구별한다. |
| 4 | [측정](../../../docs/verification/benchmark.md), scripts/sketch2flow.cjs, scripts/compiler-benchmark.cjs, scripts/verification-benchmark.cjs, tests/ | 공개 형식 변환은 구조 투영까지만 지원한다. 합성 결과와 실제 LLM 평가를 분리했다. |
| 5 | [검사 UI](../../../review-checks.js), [규칙 표시](../../../verification-panel.js), diagram-review.js, diagram.css, sidepanel.html, 양 언어 메시지, README, PRIVACY, 사용 가이드 | 확인, 카드 이동, 해설 실패, 재검사, 계정 전환을 모의 환경에서 검증했다. 실제 Incident 예시 조회는 직접 설정에서 사용한다. 확정 규칙은 개별 테스트 실행과 비교할 수 있다. |
| 6 | [검증기](../../../verification-engine.js), [Worker](../../../verification-worker.js), [실행 비교](../../../review-execution.js), [문서 색인](../../../verification-docs.js), [승인·PDI 사례](../../../tests/advanced-fixtures.cjs) | 승인 조건, 순서, 시간, 반복·병렬, 하위 호출과 실행 근거를 지원 범위 내에서 검사한다. [한계](../../../docs/verification/verification-engine.md)와 [실서버 검증](pdi-checks.md)을 참조한다. |

### 검증 결과

2026-12-18 로컬 미리보기 SHA-256은 `591c8c8601c8367dd31d2dc4e9ff68e0701f2518ae1eb2e08354540be9370557`이다. ZIP 3,469,029바이트에 확장 파일 81개가 있다. 개발용 샘플, 테스트 및 Helper는 ZIP에서 제외했다.

Windows x64용 Helper ZIP은 105,839,925바이트다. SHA-256은 `6f8bb1266845bcd202912b54d1178030164d033740529fe3f1c7b69bdd619860`이다. 같은 검증 계약과 Codex 모듈이 포함됐는지 해시로 확인했다. 실제 Chrome 등록은 변경하지 않았다.

- Node 단위·통합 및 Codex 모의 연결 168건, 실제 SDK 로컬 빌드를 포함한 16건, Python 패키지 21건이 통과했다. SDK 4.15.0에서 액션 33개와 로직 정의 14개를 다시 생성해 대조했다.
- Windows Helper의 임시 설치 점검, Codex와 MCP 서버를 함께 검사한 19건 중 첫 실행에서 18건이 통과했다. Windows 명명된 파이프 1건에서 요청을 받지 못했다. 같은 QA 바이너리로 샌드박스 밖에서 서버 3건을 재실행해 모두 통과했다. Codex 검사 15건은 위 Node 집계와 중복된다.
- Chromium 모의 Workflow Studio 한국어·영어 각 76건이 순차 실행에서 통과했다. 두 언어를 동시에 실행한 시도에서는 각각 MCP 화면 응답 대기 중 시간 초과가 발생했다. 테스트 대기 기준은 유지했다.
- tests/verification-panel.cjs에서 규칙 4개 충족, 5번 단계의 수신자 오류, 복구, 계정 전환에 따른 초기화를 확인했다. 모의 모델 요청은 최초 한 번뿐이었다. SDK 대화와 양 언어 패널, Studio 빌더 및 Helper 다운로드 테스트도 통과했다.
- 이번에 추가한 문구는 두 언어에 모두 있다. 기존 영어 전용 필드 선택 문구 9개는 그대로 두었다. 실제 고객 인스턴스, 외부 모델 및 설치된 네이티브 Helper 조합은 미검증이다.
- [개발 PDI](pdi-checks.md)에서 비활성 로그 초안의 네 경로를 7회 확인했다. 메일 초안은 Aside 설치본에서 Codex로 검증했고 발송하지 않았다. 공개 데이터셋 5종은 미리보기와 버전을 확인했다.
- [실제 Codex 측정](codex-benchmark-20261218.md)으로 기존 120문장과 별도 DVT 시험을 완료했다. 첫 DVT 40개 경로는 별도 로컬 재현이었다.
- [DVT 재검증](dvt-workflow-20261218.md)에서 사용자 정의 트리거, 출력 조건, 단일 For Each의 최대 세 항목, 실패 변수와 잠금 요청 참조를 지원했다. 저장본 경로 151개를 확인했고 Node 및 Codex 회귀 테스트 178건이 통과했다.

### 반복 가능한 검사

```sh
node --test core.test.cjs core-script.test.cjs flow-context.test.cjs local-engine.test.cjs flow-review.test.cjs ai-provider.test.cjs verification.test.cjs tests/workflow-model.test.cjs mcp/test/codex.test.mjs
node mcp/sdk/review-schema.mjs --check
node --test mcp/sdk/draft.test.mjs mcp/sdk/log.test.mjs
python -m unittest discover -s scripts -p 'test_*.py'
python scripts/release.py preview
node tests/verification-panel.cjs
```

MCP와 SDK 테스트는 각각의 잠금 파일에 맞는 의존성이 필요하다. 브라우저 테스트는 Playwright와 Chromium을 사용한다. [릴리스 검증 구성](../../../.github/workflows/release.yml)은 압축 해제한 폴더를 FK_EXTENSION으로 지정한다. 자동화한 브라우저 회귀 테스트는 모의 Studio를 사용한다. 실서버 검증은 별도 기록으로 관리한다.
