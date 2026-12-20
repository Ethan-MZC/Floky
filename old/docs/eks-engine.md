# Floky 엔진을 Amazon EKS에서 운영하는 설계안

2026-12-14 · **보류** · [제품 로드맵](../ROADMAP.md) · [현재 로컬 구조](../../docs/mcp-architecture.md) · [Core v1](core-v1.md)

> [로컬 엔진 개발 및 검증](local-engine-plan.md)을 먼저 진행한다. 아래 내용은 이후 비교할 후보안이며 EKS 도입과 클라우드 구현 일정은 확정하지 않았다.

**클라우드 모드에서는 사용자가 Helper를 설치하지 않고 사이드바에서 업무를 설명한다. EKS가 목표를 해석하고 처리 범위를 비교한다. 확장이 실제 초안으로 변경안을 만들고 사용자 승인 후 Studio에서 저장을 확인한다.** 기존 로컬 채팅, Codex와 외부 MCP 연결은 독립적으로 유지한다.

이 설계에서 클라우드의 가치는 팀에 같은 모델과 업무 규칙을 배포하고 업데이트할 수 있다는 점이다. 탭을 닫은 뒤에도 Studio를 편집하거나 운영 중인 업무를 실행하는 기능은 포함하지 않는다. 활성화된 Flow의 실행은 계속 ServiceNow가 담당한다.

## 사용자가 경험할 한 대화

| 대화 | EKS가 판단할 내용 | 확장이 확인할 내용 |
| --- | --- | --- |
| “장애 신고가 들어오면 기존 건을 찾아줘” | 조회 목적과 건수 조건을 구분한다. 범위가 모호하고 두 방식이 모두 가능할 때만 “일치하는 한 건만 찾을까요, 전부 찾을까요?”라고 묻는다. | 현재 초안과 설치된 조회 액션을 찾는다. 일치 기준이나 한 건을 고르는 기준이 결과를 바꾼다면 먼저 확인한다. |
| “같은 고객의 미처리 건을 전부” | 고객, 처리 상태, 전체 조회라는 업무 조건을 정리한다. | 트리거의 고객 필, 조건과 다건 출력이 실제로 연결되는지 확인한다. 가능하면 변경 전후를 보여 준다. 사용자가 선택만 한 상태에서는 저장하지 않는다. |
| 사용자가 변경안을 승인 | 승인 요청을 받지 않는다. | 최신 초안과 대조하고 단계별로 저장을 확인한다. 새로 저장한 단계의 실제 식별자를 기기에만 보관한다. |
| “방금 추가한 조회는 긴급할 때만 해 줘” | 이전 결과를 가리키는 표현을 해석한다. 긴급의 업무 기준이 불명확하면 확인한다. | 직전 저장 대상과 최신 초안을 다시 맞춘다. 예를 들어 Priority 1로 확인했다면 조회만 조건 안에 넣고 공통 기록은 밖에 남기는 안을 보여 준다. 다시 승인받는다. |

위 표는 목표 시나리오다. 현재 [Studio 변환기](../../studio-core.js)는 일부 복합 조건과 데이터 필 쓰기를 제한한다. 필요한 연결을 만들 수 없으면 이유를 보여 주고 멈춘다. 조건을 빼거나 단건으로 축소해 대신 저장하지 않는다.

## 구성과 책임

```mermaid
flowchart LR
  subgraph Local["사용자 기기"]
    Panel["Chrome 사이드바<br/>대화 · 공유 동의"]
    Core["로컬 Core<br/>후보 탐색 · 검증 · 미리보기"]
    Write["승인 후 Studio 어댑터<br/>적용 · 저장 재조회"]
    Panel <--> Core
    Core -->|사용자 승인| Write
  end
  Studio["ServiceNow Studio"]
  Core <-->|초안 · 설치 액션 조회| Studio
  Write <-->|기존 로그인 세션| Studio
  subgraph AWS["AWS · 단일 리전"]
    ALB["HTTPS ALB"]
    subgraph EKS["EKS · 사설 서브넷"]
      API["floky-engine<br/>인증 · 대화 · 경로 분석"]
    end
    Model["Amazon Bedrock<br/>승인된 모델"]
    ALB --> API
    API <-->|VPC 엔드포인트| Model
  end
  Panel <-->|업무 요청과 제한된 메타데이터| ALB
```

| 경계 | 재사용할 코드와 필요한 변경 |
| --- | --- |
| 확장 → EKS | 사이드바에 선택형 클라우드 연결을 추가한다. [액션 탐색기](../../action-catalog.js)가 사용자 권한으로 찾은 후보 중 필요한 것만 보낸다. 로컬 Helper와 [Codex 로그인](../../mcp/codex.mjs)은 이 경로에서 사용하지 않는다. |
| EKS 내부 | Node 서비스 한 개에서 인증, 업무 의도 분류, 모델 호출과 대안 비교를 처리한다. [core-model.js](../../core-model.js)의 트리와 제어 흐름 분석을 재사용한다. 전달받은 구조가 불완전하면 전체 경로를 추정하지 않는다. 누락된 의존성을 안전하다고 간주하지 않는다. |
| EKS → 확장 | 지원하는 업무 유형과 범위만 데이터로 돌려준다. 확장에 내장한 규칙이 이를 로컬 연산으로 변환한다. [MCP 도구](../../mcp/tools.mjs)를 인터넷에 노출하거나 원격 명령 목록을 받아 실행하지 않는다. |
| 확장 → Studio | [join과 compile](../../studio-core.js), [시뮬레이션](../../core-planner.js), [대안 비교](../../core-routes.js), [실행기](../../core-execution.js)를 유지한다. 실제 저장 정의와 결합한 모델로만 검증한다. 연산과 변환 후 명령은 각각 최대 16개다. |

## 첫 API 계약

사이드바가 매 대화 차례에 `POST /v1/turns`를 호출한다. 서버에 대화 이력을 저장하지 않고, 같은 문서에서 필요한 직전 목표·사용자 선택·확인된 결과 요약만 다음 요청에 포함한다. 첫 버전은 한 번의 HTTPS 요청과 응답으로 끝낸다. 승인 대기 중에는 서버 연결이 필요 없다.

다음은 사용자가 긴급 기준을 명시한 후속 요청의 예다. `contextId`는 확장이 현재 문서 연결에 무작위로 부여한 값이다.

```json
{
  "version": 1,
  "requestId": "turn-9",
  "contextId": "ctx-4d31",
  "revision": 13,
  "message": "방금 추가한 기록은 우선순위 1일 때만 남겨 줘",
  "lastResult": { "state": "COMPLETED", "kind": "log", "count": 1 },
  "capabilities": ["restrict_last_change"],
  "outline": [
    { "ref": "fk-step-1", "kind": "trigger", "parent": null },
    { "ref": "fk-step-2", "kind": "action", "parent": null },
    { "ref": "fk-step-3", "kind": "action", "parent": null }
  ]
}
```

```json
{
  "version": 1,
  "requestId": "turn-9",
  "contextId": "ctx-4d31",
  "revision": 13,
  "result": { "type": "intent", "intent": "restrict_last_change", "priority": 1 }
}
```

- 응답 유형은 추가 질문(`clarify`), 업무 조건(`intent`), 지원 불가(`unsupported`)로 한정한다. 질문은 정해진 사유와 선택지 코드로 받아 사이드바에서 번역한다. 모델에는 승인, 저장, 도구 호출 권한이 없다. 허용 목록에 없는 필드와 유형은 거절한다.
- 위 예에서 로컬에 보관한 직전 저장 ID가 현재 `fk-step-2`에 대응할 때만 확장이 `wrap_steps`를 만든다. `fk-step-3`과 이름이 같아도 위치나 이름으로 추측하지 않는다. 대응이 불분명하면 대상을 다시 확인한다.
- 응답은 활성 요청, 문서 연결, revision, 지원 버전이 모두 일치할 때 한 번만 소비한다. 서버는 요청 식별자를 모델 출력과 분리해 그대로 돌려준다. 확장은 최신 조회로 입력과 권한을 재검사한다. 결과가 다른 실행 가능안이 2~3개면 비교하고 한 가지면 바로 미리보기를 연다.
- 적용은 기존 로컬 검토 경로를 공유한다. 선택과 승인을 분리하고 같은 제안의 중복 승인을 막는다. 다른 탭·기기의 동시 편집까지 잠그지는 못하므로 명령마다 원본과 저장 결과를 대조한다.

| 상황 | 동작 |
| --- | --- |
| 시간 초과, 모델 제한, Pod 교체 | 미완료 응답을 폐기한다. 사용자가 다시 요청하면 새 문맥으로 계산한다. 다른 모델이나 기존 Codex에 자동 전송하지 않는다. |
| 편집기 전환, 문서 교체, 연결 중단 | 대기 중인 검토와 요청을 만료시킨다. 대화를 재개할 때 최신 초안을 읽고 문서가 바뀌었으면 목표를 가져올지 동의받는다. 승인은 이어받지 않는다. |
| 저장 중단 또는 충돌 | `PARTIAL`, `UNKNOWN`, `CONFLICT`를 구분해 확인한 위치를 표시한다. 자동 재실행 없이 다시 읽고 남은 변경을 새로 승인받는다. 로컬 실행 기록은 메모리에만 있어 재시작 후 정확히 한 번의 적용을 보장하지 않는다. |

## EKS 운영안

초기 가정은 조직 한 곳의 시험 운영, 서울 리전 후보, 기존 EKS 우선 사용이다. 실제 리전은 고객의 데이터 처리 범위와 사용할 모델의 리전 내 호출 가능 여부를 확인해 결정한다.

| 항목 | 첫 운영 구성 |
| --- | --- |
| 네트워크 | 두 가용 영역에 걸쳐 HTTPS ALB와 사설 워커를 둔다. 외부에는 대화 API만 공개한다. 신규 클러스터는 [EKS Auto Mode](https://docs.aws.amazon.com/eks/latest/userguide/automode.html)의 [IngressClass와 ALB](https://docs.aws.amazon.com/eks/latest/userguide/auto-configure-alb.html)를 사용한다. 기존 클러스터는 운영 중인 Ingress 구성을 따른다. |
| 워크로드 | ECR 이미지 한 개, Deployment 한 개, ClusterIP Service 한 개로 시작한다. 운영 시 Pod 2개를 서로 다른 가용 영역에 분산한다. readiness, 종료 시 요청 마무리, 롤링 배포와 최소 가용 Pod 1개를 설정한다. |
| 인증 | 조직 IdP와 [Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity)를 통한 Authorization Code + [PKCE](https://www.rfc-editor.org/rfc/rfc9700.html)를 제안한다. 엔진은 짧은 수명의 API 액세스 토큰 서명·발급자·대상·만료·조직·권한을 확인한다. 조직은 검증된 클레임에서 정한다. ServiceNow와 Codex 토큰은 받지 않는다. |
| 모델 | [EKS Pod Identity](https://docs.aws.amazon.com/eks/latest/userguide/pod-identities.html)로 전용 서비스 계정에 [Bedrock Converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html)에 필요한 추론 권한만 부여한다. [bedrock-runtime 엔드포인트](https://docs.aws.amazon.com/bedrock/latest/userguide/vpc-interface-endpoints.html)를 사용하고 시험 운영에서는 교차 리전 추론을 허용하지 않는다. |
| 외부 통신 | 모델과 필요한 AWS 서비스, 인증 키 갱신 경로만 허용한다. 인터넷 출구가 없으면 [사설 클러스터 요구 사항](https://docs.aws.amazon.com/eks/latest/userguide/private-clusters.html)에 따라 ECR, S3, EKS Auth와 로그 등의 엔드포인트 및 IdP 공개 키 공급 경로를 먼저 확인한다. |
| 용량과 관측 | 요청 크기·동시 추론 수·출력 토큰을 제한하고 초과 요청은 대기열을 늘리지 않고 거절한다. p95 응답 시간, 추론 대기, 제한 응답률, 토큰 비용, 로컬 검증 거절률을 구분해 측정한다. 부하 시험 후 동시 요청 수 기반 HPA와 지표 어댑터 도입을 결정한다. 초기에는 별도 DB, Redis, 작업 큐를 두지 않는다. |
| 배포와 복구 | 확장과 엔진은 계약 버전을 함께 검사한다. 합성 요청으로 이전·신규 클라이언트를 확인한 뒤 이미지 digest를 고정해 배포한다. 장애 시 이전 digest로 복귀하거나 클라우드 진입을 차단한다. 로컬 모드는 계속 사용할 수 있다. |

**비용 판단.** [AWS EKS 요금](https://aws.amazon.com/eks/pricing/) 기준 월 730시간이면 신규 클러스터 한 개의 표준 지원 요금은 약 73달러, 연장 지원은 약 438달러다. 총액에는 EC2와 Auto Mode 관리 요금, ALB, NAT 또는 VPC 엔드포인트, 로그와 모델 토큰 비용이 추가된다. 기존 클러스터를 공유하면 증분 비용으로 비교한다. 전용 클러스터가 필요하다면 같은 컨테이너로 ECS Fargate 견적도 비교한 뒤 결정한다.

## 출시 전에 확인할 데이터 경계

- 기본값은 꺼짐이다. [현재 개인정보 처리방침](../../PRIVACY.md)은 개발자 운영 서버가 없다고 명시한다. 외부 사용자에게 제공하기 전에 한·영 고지, 스토어 공개 내용, 처리 주체·리전·보관 기간과 연결 해제 절차를 갱신한다. 기존 MCP나 Codex 동의를 재사용하지 않는다.
- 사용자가 전송할 문장과 공유 항목을 먼저 확인한다. 자동 수집 범위는 임시 참조, 단계 유형과 부모, 지원 기능, 동의한 경우에만 관련 액션 후보 최대 4개와 필요한 입출력 메타데이터다. URL, 쿠키, 원본 ID, 주석, 현재 입력값, 저장 정의, 전체 카탈로그는 제외한다. 자유 입력과 후보 이름에도 기밀이 포함될 수 있다.
- [manifest.json](../../manifest.json)에 API와 로그인에 필요한 출처만 [선택 권한](https://developer.chrome.com/docs/extensions/reference/api/permissions)으로 추가하는 방안을 검증한다. [Chrome MV3 정책](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)은 데이터 형태의 복잡한 원격 명령 해석기도 제한한다. 허용된 업무 값에서 편집 명령을 만드는 모든 규칙을 확장에 포함하고 출시 전 심사 적합성을 확인한다.
- 서버 로그에는 요청 본문, 토큰, 모델 응답을 남기지 않는다. 요청 추적용 임의 ID, 오류 코드, 지연 시간과 집계 사용량만 기록하고 시험 로그는 7일 뒤 삭제하는 안이다. [Bedrock 호출 로깅](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html)과 추적 도구의 본문 수집도 별도 확인한다. 로컬 검증 결과 통계는 동의한 시험 환경에서만 수집한다.

## 검증 순서와 중단 기준

1. **로컬 경계 확인 · 2026-12-14 완료.** Node v24.22.3에서 `node --test core.test.cjs` 18개가 통과했다. 별도의 합성 초안으로 구조만 있는 모델의 제어 흐름 분석과 `incomplete` 차단을 확인했다. 전체 모의 모델에서 동명 Log 두 개 중 하나만 Priority 1로 감싸는 명령 2개가 만들어졌고 이전 revision은 거절됐다. 클라우드 통신과 실제 저장은 시험하지 않았다.
2. **계약 검증 · 예정.** 합성 요청으로 같은 문서의 후속 편집, 문서 전환 후 늦은 응답, 중복 응답, 미지원 버전, 임의 명령·승인 필드, 다른 조직 토큰, 민감값 유출을 시험한다. 취소·잘못된 응답·승인 전 Studio 쓰기가 한 번이라도 있으면 중단한다.
3. **EKS 시험 · 예정.** 합성 데이터로 읽기 전용 비교부터 시작한다. 같은 한국어·영어 요청에서 기존 경로와 업무 범위, 불필요한 질문 수, 로컬 검증 통과율, p95 시간과 성공 요청당 비용을 비교한다. Pod 종료, 모델 제한, 권한 회수와 로그 검사를 포함한다.
4. **실제 PDI · 예정.** 내장 브라우저의 로그인된 Workflow Studio에서 매회 새 비활성 테스트 Flow를 만든다. 먼저 기록 추가 → 취소 → 재제안 및 승인 → 저장 재조회 → 방금 추가한 기록만 Priority 1로 제한 → 재승인 → 새로고침 후 공통 단계 보존을 확인한다. 복합 조건 쓰기를 지원한 뒤 첫 표의 조회 시나리오를 별도 새 Flow에서 검증한다. 이름과 결과 및 실제 확장 연결 여부를 기록한다.
