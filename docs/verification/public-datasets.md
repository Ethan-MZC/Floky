# 공개 데이터셋 검토

2026-12-18에 공개 카드와 미리보기의 필드명을 대조했다. 아래 라이선스는 카드의 표시다. 원본 재배포와 제품 내 사용 권한은 별도로 확인한다. 현재 원본 데이터는 포함하지 않는다.

| 출처 | 관찰한 구조 및 조건 | 적용 |
|---|---|---|
| [BigDocs-Sketch2Flow](https://huggingface.co/datasets/ServiceNow/BigDocs-Sketch2Flow) | Apache-2.0, identifier, images, queries, annotations, task, source. JSON 코드 블록에 type, scope, trigger, components가 있다. | annotations만 입력받아 구조를 검사한다. API 응답으로 간주하지 않는다. |
| [servicenow-docs](https://huggingface.co/datasets/ServiceNow-AI/servicenow-docs) | release, locale, lastmod, loc, clean_text, rich_text. 확인한 화면에서 라이선스 불명 | 버전별 색인 후보로만 남긴다. |
| [AgentJudgeBench](https://huggingface.co/datasets/ServiceNow-AI/AgentJudgeBench) | Apache-2.0, dag_type, expected_tool_calls, generated_tool_calls, score_* | 선택·매개변수·순서·요구 범위를 분리 측정하는 방식 참고 |
| [servicenow-tasks](https://huggingface.co/datasets/ServiceNow-AI/servicenow-tasks) | Apache-2.0, task_seed, task_config, goal, validation | 검증기와 시나리오 분리. 데이터 속 코드를 실행하지 않는다. |
| [EnterpriseOps-Gym](https://huggingface.co/datasets/ServiceNow-AI/EnterpriseOps-Gym) | Apache-2.0, domain, selected_tools, reset_database_between_runs, verifiers | 상태 격리와 결과 기반 판정 설계 참고 |

## 2026-12-18 미리보기 검사

Hugging Face의 공개 메타데이터와 첫 행 API를 읽었다. 행 수는 미리보기 응답 크기다. 데이터셋 전체 크기를 나타내지 않는다.

| 저장소 | 조회 당시 HEAD | 설정 / 분할 | 응답 행 |
|---|---|---|---:|
| BigDocs-Sketch2Flow | cb54efdc1563551b1d456f7a5ffbb0879815dd52 | default / train | 10 |
| servicenow-docs | a62896eeb8200f1f3457bec8ec8053777de030bd | default / train | 10 |
| AgentJudgeBench | 13ac79a58bb39ded101e1222f1bdb80dcfbe27f6 | gpt5_4 / train | 19 |
| servicenow-tasks | c80681768c648dd3daee8c03962cd0492339be70 | default / train | 29 |
| EnterpriseOps-Gym | c8e538eae8a6205294f0a86675fefdc1fac408f6 | oracle / calendar | 37 |

[미리보기 검사](../../scripts/check-sketch-sample.ps1)는 Sketch2Flow에서 annotations가 잘린 5건을 제외한다. 완전한 train 0–4번의 24개 단계에 대해 [예상 구조](../../tests/sketch-structure.json)와 [어댑터](../../scripts/sketch2flow.cjs)를 대조했다. 5건 모두 일치했다. 구조 투영의 SHA-256은 `9c8e0971b130ac83a5ee65dffbd5433d6542df94e4ca327c180c17698e5dfab0`이다. 이 해시는 원본 데이터 해시가 아니다.

정렬 순서만으로 분기 부모나 합류를 추정하지 않는다. 선형 동작만 연결하고 나머지는 부분 그래프로 남긴다. 사용자 입력, 주석 본문, 이미지, 실행 코드와 원본 문서는 확장에 포함하지 않는다. 다른 네 데이터셋은 구조와 평가 방식 검토에 사용했다. 향후 라이선스, 분할과 버전이 바뀌면 별도 확인한다.
