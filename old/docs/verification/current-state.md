# 기존 구현과 차이

2026-12-18 기준 `codex/sidebar-flow-chat`의 ea643cb. README의 개발 미리보기와 ROADMAP의 L1–L4, CHANGELOG의 0.28.1 배포 기능을 구별했다. 기존 Node 6개 파일 102건, Python 패키지 21건 통과.

| 기존 파일 | 재사용할 동작 | 보완할 부분 |
|---|---|---|
| subflow-reader.js, flow-review.js | 저장본 GET, 입력 지문, 계정·카드·순서·부모 일치 검사, 변경 비교 | 출처와 불완전성, 직렬화 가능한 그래프 |
| review-paths.js, review-evidence.js | 3값 분기, 종료와 반복 근사, 데이터 필 및 출력 비교 | 한 개의 목표와 정규식 제안에서 조건별 선언형 규칙으로 확장 |
| review-schema.js, mcp/sdk/review-schema.mjs | SDK 4.15.0 정의 일부를 정적으로 생성 | 인스턴스별 정의와 권한은 별도 관리 |
| review-execution.js, review-checks.js, diagram-review.js | 실제 시험 한 건 대조, 검사 UI, 카드 이동 | 규칙별 반례와 재검사 차이, 명시적 확인 |
| ai-provider.js, mcp-panel.js, mcp/codex.mjs | 직접 연결 6종, 모델 선택, 도구 없는 Codex 목표 요청 | 동일 스키마, 질문 및 해설 |
| flow-context.js, core-*.js, mcp/tools.mjs, mcp/sdk | 선택 영역과 편집 계획, SDK 초안 작성 | 편집 권한을 검사에 전달하지 않는다 |

저장소에는 local-engine.js 단일 파일이 없다. local-engine.test.cjs가 core-model, core-planner, core-routes, core-execution 등 분리 모듈을 테스트한다. flow-review.test.cjs는 모의 Table API, PDI 기록 재현 및 ACL 경계를 다룬다. 기존 엔진의 성공만으로 새 요구사항의 충족 여부를 추정할 수 없다.
