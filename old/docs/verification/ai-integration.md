# 요구사항 해석과 해설

자연어는 선택한 LLM에만 맡긴다. 모델 없이 직접 설정, 구조 검사와 확인한 JSON의 재검사를 지원한다. ai-provider.js의 Gemini, Claude, OpenAI, Ollama, LM Studio, 호환 서버와 mcp/codex.mjs의 도구 없는 임시 요청을 재사용한다. 사내 호환 엔드포인트는 기존 연결 정책을 따른다. Apriel 전용 연결은 검증 전이다.

- 입력은 최대 400자 요구 문장, 정적 기능 목록과 계약이다. 실제 Flow, 사용자 계정, 레코드, API 키, 세션, 채팅 이력은 검사 프롬프트에 넣지 않는다. 민감정보는 입력하지 않는다.
- 검증 응답은 JSON만 수용한다. 임의 코드는 실행하지 않는다. 스키마와 의미를 검사하고 질문 또는 미리보기를 표시한다. AI가 지원하지 않는 조건을 생략하지 않도록 지시한다. 누락된 의도는 사용자 확인에서 추가로 점검한다.
- 해설은 별도 클릭에서만 요청한다. 규칙 ID, 판정, 표준 액션·수신 경로와 공개 가능한 정적 근거만 전달한다. 반환된 글은 텍스트로만 별도 표시하며 판정 객체에 병합하지 않는다.
- 중단과 시간 제한, 연결 전환을 기존 요청 수명에 연결한다. 유료 요청이 중복될 수 있는 자동 재전송은 하지 않는다. 연결 또는 응답 오류 후 사용자가 다시 요청할 수 있다.

## 문서 검색과 해설

[로컬 색인](../../../verification-docs.js)은 검토한 Zurich 공개 문서의 요약을 담는다. [승인](https://www.servicenow.com/docs/r/zurich/build-workflows/workflow-studio/ask-approval-action-designer.html), [병렬 처리](https://www.servicenow.com/docs/r/zurich/build-workflows/workflow-studio/flow-logic-do-following-in-parallel.html), [데이터 필](https://www.servicenow.com/docs/r/zurich/build-workflows/workflow-studio/data-population.html), [실행 상세](https://www.servicenow.com/docs/r/zurich/build-workflows/workflow-studio/flow-execution-details.html)를 포함한다.

규칙의 동작·조건과 진단 코드를 키로 검색해 상위 3개까지 원문 링크를 표시한다. 사용자가 해설을 요청할 때만 해당 버전명과 검토한 사실 요약을 첨부한다. 사용자 문장으로 외부 검색을 하지 않는다. 인스턴스 버전 자동 감지와 전체 문서 색인은 지원하지 않는다. 원화 금액과 실제 실행 기록은 해설에서 제외한다.
