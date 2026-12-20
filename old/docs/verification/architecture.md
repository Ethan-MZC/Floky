# Floky 검증 아키텍처

첫 목표는 저장된 Incident Flow에서 조건별 수신자와 공통 로그를 설명하고 같은 요구를 다시 검사하는 것이다. 직접 설정과 기존 실행 기록 대조도 유지한다.

```mermaid
flowchart TD
  U[사용자 문장] --> A[선택한 모델]
  A --> V[스키마 및 의미 검사]
  V -->|질문| U
  V --> C[사용자 규칙 확인]
  C --> R[Requirement IR]
  S[Studio 카드] --> M[flow-review.analyze]
  T[저장본 읽기] --> M
  M --> G[Flow IR 및 경로 모델]
  R --> E[Worker에서 정적 검증]
  G --> E
  E --> P[규칙별 근거와 반례]
  P --> D[검사 목록과 다이어그램]
  P -->|사용자 선택 및 최소 요약| X[AI 해설]
  B[Zurich 문서 색인] --> X
  X --> D
  T -->|다시 읽기| M
  L[선택한 Studio 테스트 한 건] --> H[실행 증거 대조]
  R --> H
  H --> D
```

확장은 Vanilla JS와 Manifest V3를 유지한다. [기준선](current-state.md)에서 출발해 [Flow 모델](../../../docs/verification/flow-ir.md), [요구사항 계약](../../../docs/verification/requirement-ir.md), [판정 규칙](../../../docs/verification/verification-engine.md)을 분리한다. [AI 연결](ai-integration.md)은 텍스트와 선언형 데이터만 교환한다. [공개 자료](../../../docs/verification/public-datasets.md)와 [평가](../../../docs/verification/benchmark.md)는 개발 환경에 둔다. [진행 기록](implementation-roadmap.md)에서 검증 범위를 확인한다.
