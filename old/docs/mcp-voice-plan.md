# Floky 대화 편집과 음성 입력 구현 계획

2026-12-14 · [제품 로드맵](../ROADMAP.md) · [편집 계약과 PDI 인수 기준](../../docs/mcp-architecture.md)

**첫 연결은 Windows Chrome과 로컬 MCP 서버로 구성한다.** 가장 먼저 검증할 질문은 “지금 선택한 승인 단계는 어느 분기에 있어?”다. 사용자가 연결한 Studio 초안의 선택을 정확히 읽을 수 있어야 주석 변경이나 조건 삽입도 같은 대상을 가리킨다.

현재 개발 브랜치에는 [Windows용 로컬 MCP 서버와 네이티브 호스트](../../mcp/README.md), Flow 조회, 사용자 승인형 주석 입력과 액션 복제, Incident 초안 구성과 결과 조회가 있다. 마이크, 모델 실행과 자동 저장 검증은 아직 구현 전이다.

## 대화가 시작되는 곳

| 사용자가 원하는 동작 | 연결 방법 |
| --- | --- |
| 평소 쓰는 에이전트에서 Floky를 호출한다 | 에이전트의 MCP 클라이언트 설정에 로컬 실행 파일과 인자를 등록한다. 클라이언트가 필요할 때 프로세스를 시작하고 표준 입출력으로 도구를 부른다. |
| Floky 사이드바에서 AI에게 질문한다 | Windows용 Codex 호스트가 [Codex App Server](https://developers.openai.com/codex/app-server/)에 전용 대화를 열고 MCP 조회 및 제안 도구를 제공한다. 사용자 승인·취소 결과를 돌려주고 답변을 사이드바에 표시한다. |
| 브라우저가 닫힌 상태에서 저장된 작업을 조회하거나 실행한다 | 관리자와 함께 [ServiceNow MCP Server Console](https://www.servicenow.com/docs/r/intelligent-experiences/sn-ai-impl-overview-tools.html)에 공개한 도구를 별도 연결로 검토한다. 열려 있는 초안의 선택 정보는 확장에서 읽는다. |

외부 대화와 사이드바 전용 대화는 각각 연결할 수 있다. 둘 다 [같은 도구 계약](../../mcp/tools.mjs)을 사용한다. 다른 에이전트로 확대할 때는 [ACP의 세션 설정과 MCP 서버 목록](https://agentclientprotocol.com/protocol/session-setup)을 검토한다.

## 재사용할 오픈소스

| 자료 | Floky에서 가져올 방법 |
| --- | --- |
| [공식 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) · [MCP Inspector](https://github.com/modelcontextprotocol/inspector) | 별도 로컬 패키지에 SDK v2 서버와 입출력 스키마를 둔다. 호환 버전을 고정하고 Inspector로 도구 목록, 잘못된 인자, 취소, 연결 해제를 검증한다. 확장에는 서버 의존성을 넣지 않는다. |
| [Chrome Native Messaging 예제](https://github.com/GoogleChrome/chrome-extensions-samples/tree/main/api-samples/nativeMessaging) · [프로토콜](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) | 설치 프로그램이 사용자 범위에 호스트와 허용 확장 ID를 등록한다. 확장은 연결 중 `connectNative()` 포트를 유지한다. MCP 표준 입출력은 줄 단위 JSON이고 Chrome은 길이 헤더를 쓰므로 프로세스 진입점을 분리한다. |
| [Playwright 확장 연결](https://github.com/microsoft/playwright/blob/main/packages/extension/README.md) | 사용자가 대상을 고르고 연결을 철회하는 방식을 참고한다. Floky에서는 선택한 탭 안의 Flow와 편집기 문서까지 고정한다. 범용 브라우저 조작 도구는 노출하지 않는다. |
| [onlyflowstech/servicenow-mcp](https://github.com/onlyflowstech/servicenow-mcp) | 인스턴스별 권한 제한과 요청 범위 설정을 참고한다. 쓰기 승인은 패널의 실제 사용자 동작으로 한정한다. 모델이 보낸 확인 플래그만으로 적용할 수 없다. |

로컬 서버와 Chrome 호스트 사이는 현재 OS 사용자에게만 열리는 Windows named pipe로 연결한다. 최초 연결에서는 짧게 유효한 일회용 코드로 클라이언트와 패널을 짝짓는다. 인스턴스 쿠키와 인증 토큰은 브라우저에 남긴다. 로컬 서버에 연결해도 에이전트가 원격 모델을 쓰면 도구 응답은 그 모델로 전달될 수 있다. 연결 화면에서 대상 Flow와 공유할 필드를 확인하고 사용자가 요청한 에이전트의 코드만 입력한다.

## 에이전트가 사용할 도구

1. **get_flow**는 선택한 단계와 상위 경로를 기본으로 돌려준다. 선택이 없으면 빈 선택을 반환한다. `outline`은 다이어그램의 단계 구조를 포함한다. 응답은 256 KiB로 제한하며 주석·조건·속성 값은 내보내지 않는다.
2. **propose_edit**는 `set_annotation`이나 `duplicate_action`을 받는다. 세션, revision, 단계 참조와 요청 ID를 검증한 후 패널에서 대상과 변경 사항을 보여 준다. 편집 직전에 실제 카드를 다시 비교한다.
3. **propose_flow**는 Log 추가, Priority 조건과 Log 추가, 빈 초안 구성 또는 새 Incident Created Flow 생성을 제안한다. 새 초안은 사용자가 지정한 앱과 기본 앱이 일치할 때만 만든다. 새 편집기로 전환하면 기존 연결을 종료한다.
4. **get_edit_result**는 연결 중에 제안 상태와 사용자 수정 여부를 돌려준다. `filled`는 Studio 필드에 문구가 들어간 상태이며 `created`는 복제된 액션이나 새로 추가된 단계가 화면에 보이는 상태다. 저장 후 재조회는 후속 과제다. `partial`이나 `unknown`이면 중복을 피하기 위해 재입력을 보류한다.

**크기 실험** · [로컬 테스트](../../flow-context.test.cjs)에서 주석과 조건을 가진 가상 200단계 Flow의 UTF-8 JSON은 36,064바이트였다. 선택한 한 단계와 부모 한 단계만 담은 결과는 251바이트였다. 5단계에서도 동일한 경로는 같은 크기였다. `node --test flow-context.test.cjs`로 재현할 수 있다. 실제 MCP 전송 크기, 모델 토큰 수, 응답 시간은 연결 후 별도 측정한다.

## 로컬에서 클라우드로 넘어가는 조건

로컬 프로세스를 실행할 수 없는 에이전트를 지원하거나 조직별 접근 통제가 필요해질 때 [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports)와 [OAuth 2.1 기반 인가](https://modelcontextprotocol.io/specification/latest/basic/authorization)를 추가한다. 이때도 Studio의 미저장 초안에 접근하려면 브라우저와 연결이 필요하다.

- **원격 요청 경로**는 에이전트 → HTTPS MCP 서버 → 사용자가 연결한 로컬 호스트 → 확장이다. 로컬 호스트가 서버로 연결을 시작하고, 서버는 사용자·조직·브라우저 프로필·Flow가 일치하는 연결에만 전달한다. 연결이 없으면 즉시 종료한다.
- **권한과 운영**은 읽기와 제안 권한을 분리하고, 사건 기록에는 요청 ID, 작업 종류, 결과, 소요 시간만 남긴다. 음성, 주석 본문, 원본 화면은 기본 로그에서 제외한다. 도구 계약은 두 전송 방식에서 공유한다.
- **배포** 전에 개발용과 배포용 확장 ID로 각각 설치·연결·해제를 확인한다. [Chrome 권한 경고](https://developer.chrome.com/docs/extensions/reference/permissions-list)와 [개인정보처리방침 초안](../../PRIVACY.md)을 검토해 실제 공유 대상과 보관 기간을 반영한다. 개발 브랜치의 [매니페스트](../../manifest.json)는 `nativeMessaging`을 선택 권한으로 선언한다.

## 음성 모델 선택

입력 경로는 **말하기 → 전사문 수정 → 같은 텍스트 요청 → 변경안 검토 → Studio에서 확인**으로 통일한다. 먼저 에이전트 자체의 받아쓰기를 쓴다. 자체 음성 입력이 필요한 경우에만 녹음 버튼을 추가한다. 말하는 동안 생성된 중간 결과로는 도구를 실행하지 않는다.

| 후보 | 시도할 환경과 확인할 점 |
| --- | --- |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) + [Whisper 다국어 모델](https://github.com/openai/whisper) | Windows CPU 기준선. 양자화한 다국어 small로 시작해 고유명사 오류가 많으면 turbo와 비교한다. 기기에 맞는 모델만 선택 설치한다. |
| [Qwen3-ASR-0.6B](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) | 한국어를 명시적으로 지원하며 스트리밍 추론 도구가 있다. 같은 녹음에서 한영 혼합 용어와 숫자 보존율, 첫 응답 시간과 메모리를 비교한다. |
| [ServiceNow Apriel Voice 27B Preview](https://huggingface.co/ServiceNow-AI/Apriel-Voice-27B-preview) | 음성 전사, 문맥 추론, 도구 호출을 함께 시험할 서버 후보. [기술 보고서](https://arxiv.org/html/2610.40738v1)에서 영어 중심 평가와 다국어 편차를 명시한다. 한국어 혼합 명령과 배포 비용을 검증한 뒤 채택한다. |

모델 선택 실험에는 실제 고객 정보가 없는 한국어·영어 혼합 명령 30개를 준비한다. 우선순위와 숫자, 그룹명과 동명이인, 부정·정정 표현을 각각 10개씩 구성하고 조용한 환경과 소음 환경에서 같은 문장을 녹음한다. 예를 들어 “P2, 아니 P1일 때만 승인 요청”, “Network Support 그룹은 그대로 두고 주석만 바꿔 줘”, “저장하지 마”를 포함한다.

전사 모델은 핵심 값 일치율, 수정 횟수, 발화 종료부터 최종 문장까지 p50·p95 시간, 최대 메모리로 비교한다. 의도 해석은 동일한 확정 문장과 Flow 상태에서 대상·연산·값의 일치 여부로 따로 평가한다. 잘못된 단계에 쓰거나 승인 없이 실행된 사례가 하나라도 있으면 배포를 보류한다. **현재 수치는 JSON 크기 실험에만 해당하며 음성 모델 실측은 아직 없다.**

## 다음 검증 순서

1. 새 PDI Flow에서 같은 이름의 단계 두 개를 만들고 한쪽 주석만 입력한다. 취소, 편집 중 선택 변경, 직접 수정과 새로고침 후 저장값을 검증한다.
2. 로컬 MCP 읽기 연결을 두 새 PDI 초안에서 검증한다. 한쪽만 연결해 다른 탭으로 이동해도 대상이 유지되고, 해제하면 읽기가 종료되는지 확인한다.
3. 승인과 저장 재조회까지 연결한 뒤 중복 요청·연결 단절·제안 만료를 검증한다. 이후 담당자, 조건과 단계 삽입으로 넓힌다. P1과 비P1 입력의 실제 실행 경로를 비교한다.
4. 확정한 전사문과 키보드로 입력한 문장에서 동일한 변경안이 나오는지 확인한다. 독립적인 모델 선택 실험과 실제 Studio 적용 검증을 구분해 기록한다.
