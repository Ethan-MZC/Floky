# Flow IR 1.0

[Flow API](https://www.servicenow.com/docs/r/application-development/servicenow-sdk/fluent-flow-api.html)는 정의 작성과 정적 메타데이터의 참고 자료다. [Table API](https://www.servicenow.com/docs/r/api-reference/rest-apis/c_TableAPI.html)는 현재 사용자가 볼 수 있는 저장본을 읽는 경로다. 내부 sys_hub 테이블과 인코딩은 릴리스 의존적이다. Studio 다이어그램은 탐색 ID와 대조에 사용한다. 저장 전 입력의 일치까지 보장할 수 없다.

```ts
type Node = { id: string, stepNumber: number, type: string, parentId: string | null,
  action: string | null, condition: object[] | null, partial: boolean }
type Edge = { from: string | null, to: string | null, kind: string }
type Dependency = { from: string | null, to: string, output: string, input: string }
```

verification-engine.js의 어댑터는 flow-review.js에서 일치가 확인된 경로 모델을 투영한다. 분기 진입과 복귀, 거짓 분기, 종료를 나타낸다. [데이터 필](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/data-population.html)은 생산자와 소비자의 입력을 연결한다. 식별자와 정의, 변경 시각은 로컬에만 남긴다. 소스 버전, 진단과 누락 가능성을 보존한다. 반복의 진입·이탈과 병렬 분기·합류를 구별한다. 호출은 부모 카드와 연결하며 제한이 확인된 직렬 하위 정의의 동작 종류와 변경 시각만 남긴다. 의존성 인덱스는 대상 단계에서 상위 조건과 입력 생산자를 역추적한다. 경로 해석은 review-paths.js 한 곳에서 수행한다.
