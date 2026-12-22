# Floky MCP 아키텍처 제안

사용자는 데스크톱 AI 에이전트에서 대화하고, Studio에서는 어떤 Flow와 단계가 바뀌는지 확인한다. **대화와 의도 해석은 사용자의 에이전트가, 편집 대상 확인과 실행은 Floky 확장이 맡는다.** 첫 구현 대상으로 로컬 프로세스를 실행할 수 있는 MCP 클라이언트, Windows 또는 macOS용 Chrome, 로그인된 편집 가능 초안 한 개를 제안한다. [제품 로드맵](../ROADMAP.md)

## 사이드바에서 시작하는 대화

Windows 개발 빌드의 [Codex 전용 호스트](../mcp/CodexHost.cs)는 Chrome의 요청을 [Node 프로세스](../mcp/agent-host.mjs)에 전달한다. macOS에서는 [설치 프로그램](../mcp/setup.mjs)이 만든 실행 파일이 같은 Node 프로세스를 시작한다. [어댑터](../mcp/codex.mjs)는 로컬 `codex app-server`와 표준 입출력으로 통신한다. `account/read`로 상태를 확인하고 필요하면 사용자가 `account/login/start`로 ChatGPT 인증을 시작한다. 완료된 요청 ID와 계정 상태를 확인한 후 `thread/start`로 새 임시 대화를 열고 `model/list`에서 확인한 모델과 추론 강도를 `turn/start`로 사용자 메시지와 함께 전달한다. 다른 앱에서 열어 둔 대화는 가져오지 않는다.

```mermaid
sequenceDiagram
    participant User as 사용자
    participant Side as Floky 사이드바
    participant Host as Codex 호스트와 MCP
    participant Codex as Codex App Server
    User->>Side: 메시지 전송
    Side->>Host: agentAsk
    Host->>Codex: turn/start
    Codex->>Host: item/tool/call
    Host->>Side: Flow 조회 또는 변경 제안
    Side->>User: 변경 미리보기
    User->>Side: 승인 또는 취소
    Side->>Host: 결과 상태
    Host->>Codex: 도구 응답
    Codex-->>Host: 응답 스트림
    Host-->>Side: agentDelta, agentEnd
```

호스트는 공식 MCP SDK의 메모리 전송으로 [공용 서버](../mcp/tools.mjs)에 연결한다. `tools/list`에서 얻은 네 도구만 Codex 동적 도구로 등록한다. 로컬 셸과 플러그인을 비활성화하며, 다른 MCP 도구가 노출되면 대화를 열지 않는다. 변경 제안은 사용자 메시지당 한 번만 받는다. 편집기 전환 시 현재 대화와 도구 연결을 닫는다. [Codex App Server 문서](https://developers.openai.com/codex/app-server/)

## 외부 에이전트에서 시작하는 연결

```mermaid
flowchart LR
    Text["사용자의 채팅"] --> Agent["사용자의 AI 에이전트"]
    Voice["2단계 · 음성 인식과 전사문 수정"] -.-> Agent
    Agent <-->|MCP stdio| Server["로컬 Floky MCP 서버"]
    Server <-->|Windows named pipe 또는 macOS Unix socket| Host["Chrome Native Messaging 호스트"]
    Host <-->|Native Messaging| Panel["Floky 사이드바"]
    Panel <-->|선택한 문서에 메시지| Editor["Studio 편집 어댑터"]
    Editor <-->|현재 선택과 다이어그램| Studio["열려 있는 Flow 초안"]
```

에이전트가 MCP 서버 프로세스를 시작한다. 사용자가 Studio 탭에서 **이 Flow 연결**을 누르고 선택 권한을 허용하면 [사이드바](../extension/mcp-panel.js)가 `connectNative()`를 호출하고 Chrome이 네이티브 호스트를 시작한다. 패널이 포트를 직접 소유해 닫을 때 연결을 함께 정리한다. 두 프로세스는 시작 주체와 표준 입출력 형식이 달라서 별도 진입점을 둔다. Windows에서는 현재 사용자 전용 named pipe로, macOS에서는 소유자와 접근 권한을 확인한 전용 디렉터리의 [Unix 소켓](../mcp/mac-bridge.mjs)으로 연결한다. [설치와 테스트](../mcp/README.md) · [MCP 아키텍처](https://modelcontextprotocol.io/docs/learn/architecture) · [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)

| 구성 요소 | 맡는 일 |
| --- | --- |
| 로컬 MCP 서버 | 에이전트에 도구와 입력 스키마를 제공하고, 연결된 확장의 구조화된 결과를 반환한다. |
| 네이티브 호스트 | 허용한 확장 ID와 일치하는 호출만 받고 Chrome과 로컬 서버 사이에서 메시지를 전달한다. |
| 사이드바 | 사용자가 에이전트에서 받은 일회용 코드를 입력하면 현재 패널에 연결된 편집 문서만 공유한다. Flow 전환이나 문서 교체 시 연결을 끊는다. |
| Studio 편집 어댑터 | 매 요청마다 다이어그램을 다시 읽고 선택한 카드를 확인한다. 다이어그램이 준비되지 않으면 이전 결과를 반환하지 않는다. |

개발 브랜치의 [Flow 읽기 코드](../extension/flow-context.js)는 사이드바 다이어그램에서 단계, 선택, 부모 경로와 로컬 revision을 읽는다. 로컬 채팅에서는 [사이드바](../extension/sidebar-workspace.js)가 변경 전후를 보여 주고 [편집기](../extension/editor.js)가 현재 선택과 기존 값을 다시 확인해 주석 입력란을 채운다. `filled`는 입력 직후 화면에서 값을 확인했다는 뜻이다. 사용자가 Studio에서 Enter로 저장한다. [오픈소스 비교와 구현 결정](../old/docs/mcp-voice-plan.md)

## 첫 도구 계약

[현재 서버](../mcp/server.mjs)는 네 도구를 등록한다. `propose_edit`은 `set_annotation`과 `duplicate_action`을 지원한다. `propose_flow`는 [Studio 초안 구성 코드](../extension/studio-builder.js)에 정의한 네 작업을 지원한다. 각 변경은 사용자가 사이드바에서 승인해야 한다.

| MCP 도구 | 입력 | 반환값 |
| --- | --- | --- |
| `get_flow` | 선택적 `scope`. 기본값 `selection`, 전체 구조는 `outline` | 세션, revision, Flow 이름, 선택 단계와 상위 경로. `outline`에만 표시 중인 단계 목록이 포함된다. 주석·입력값은 두 범위에서 모두 제외한다. |
| `propose_edit` | 세션, revision, 대상 단계 참조, 연산, 요청 ID. 주석에만 값 추가 | 제안 ID와 `pending_review`. 변경 전후의 문구는 패널에서만 비교한다. |
| `propose_flow` | 세션, revision, 요청 ID, [작업 종류별 인자](../mcp/README.md#incident-초안-만들기) | 제안 ID와 `pending_review`. 단계 선택이 필요 없으므로 `step_ref`는 `null`이다. |
| `get_edit_result` | 세션, 제안 ID | 검토 대기·취소·만료·적용 중·필드 입력·생성·일부 적용 가능·사용 불가·결과 불명 상태와 사용자 수정 여부. 입력 본문은 제외한다. |

기존 초안에서는 승인 순간의 편집기 문서 ID, URL, 이름, 다이어그램, 선택 상태를 확인해 해당 문서에만 코드를 실행한다. 새 초안 생성은 같은 탭의 Studio 상단 Create 메뉴에서 시작한다. 새 이름과 기본 앱을 확인한 후 Build flow를 한 번 누른다. 새 편집기와 상위 탭의 Flow ID가 일치하고 이름과 비활성 초안 표시를 확인해야 단계 구성을 시작한다. 문서 전환은 이전 세션을 종료하므로 생성 결과는 사이드바 상단에 표시한다. 새 Flow 조회에는 다시 연결해야 한다.

### 에이전트는 요청 형식을 어떻게 아는가

사용자는 평소처럼 문장으로 요청한다. [MCP 도구 표준](https://modelcontextprotocol.io/specification/latest/server/tools)에 따라 클라이언트는 `tools/list`에서 도구 이름, 설명, `inputSchema`를 읽는다. Floky가 도구별로 허용하는 인자를 정의하면 에이전트는 그 정보를 바탕으로 도구와 값을 고른다. 클라이언트가 `tools/call`로 전달한다. 아래는 제안 중인 `params` 예시다.

```json
{
  "name": "propose_edit",
  "arguments": {
    "session": "a583de25-0475-4cb5-b5aa-90a344401db7",
    "revision": 12,
    "step_ref": "fk-step-5",
    "operation": "set_annotation",
    "value": "야간 온콜 확인",
    "request_id": "request_01"
  }
}
```

위 주석 요청은 여섯 인자가 필요하며 복제 요청은 `value`를 제외한 다섯 인자가 필요하다. 추가 키는 허용하지 않는다. `revision`은 읽을 때의 Flow 상태를 식별하는 정수다. 확장 프로그램 배포 버전과는 독립적이다. `step_ref`와 `session`은 연결된 Flow를 조회했을 때 받은 값이다. 형식이 맞아도 해당 세션에 없는 단계나 만료된 revision이면 변경을 거부한다. 같은 요청 ID에 같은 내용을 다시 보내면 이전 제안을 반환하고 내용이 다르면 충돌을 알린다. 모델이 승인 여부를 인자로 보내는 기능은 두지 않는다.

예를 들어 사용자가 **“선택한 승인 단계에 ‘야간 온콜 확인’이라고 주석 달아 줘”**라고 하면 다음과 같이 처리한다.

1. 에이전트가 `get_flow`를 호출한다. 이름이 같은 승인 단계 두 개 중 현재 선택한 두 번째 단계의 참조와 revision을 받는다.
2. `propose_edit`가 두 번째 단계의 기존 주석과 새 문구를 패널에 표시한다. 사용자는 **Studio에 입력** 또는 **취소**를 누른다.
3. 확장이 문서·단계·기존 값을 다시 확인하고 Studio 주석 입력란을 채운다. Enter로 저장하는 일은 사용자가 맡는다. 에이전트는 `get_edit_result`로 입력 여부만 확인한다. `duplicate_action`의 경우 `value`를 생략하고, 사용자가 **액션 1개 복제**를 누르면 같은 분기에서 원본 바로 뒤에 새 액션이 보이는지 검사한다.

## 채팅에서 ServiceNow API를 쓰는 기준

사이드바는 현재 다이어그램에서 Flow 요약과 단계 정보를 로컬로 읽는다. 첫 채팅 편집도 이 경로에서 출발한다. 사이드바와 외부 MCP 클라이언트가 같은 작업 계약을 호출하고, 확장이 연결된 문서에서 작업을 수행한다. 자연어 해석 방식이나 모델 제공자는 이 계약과 독립적으로 선택할 수 있다. [현재 사이드바](../extension/sidebar-workspace.js)

| 채팅 요청 | 확장이 사용할 경로 | 응답에 담을 근거 |
| --- | --- | --- |
| “선택한 단계가 어느 분기에 있어?” | 다이어그램에서 단계와 부모를 읽는다. 추가 입력값이 필요하면 Studio 속성을 연다. | 연결한 Flow, 단계 참조, 관찰한 분기와 입력값 |
| “이 단계의 담당자를 김민수로 바꿔 줘” | Studio의 해당 필드에서 후보를 검색한다. 동명이인의 로그인명이 필요할 때 Table API로 후보 ID를 일괄 조회한다. | 현재 그룹과 필드에서 실제로 선택 가능한 후보, 구별에 필요한 표시값 |
| “주석을 바꿔 줘”, “이 분기에 액션을 추가해 줘” | 변경 전후를 미리 보여 주고 기존 Studio 편집기로 적용한다. 단계의 입력값과 부모·순서를 다시 읽는다. | 요청값, 적용 후 관찰값, 저장 확인 상태 |

### 담당자 변경 한 건의 처리

1. 채팅이 `get_flow`로 대상 단계를 정한다. 이후 추가할 `find_reference(session, revision, step_ref, field, text)`는 **그 단계의 참조 선택기**에서 후보를 읽는다. 고정 그룹과 트리거 데이터 필은 서로 다른 입력 문맥이다.
2. 확장은 동명 후보 중 로그인명이 빠진 ID만 모아 같은 인스턴스의 `GET /api/now/table/sys_user`에 요청한다. 반환 필드는 `sys_id,user_name`으로 제한한다. 이 경로는 현재 편집기의 동명이인 처리에 이미 있다. 테이블 접근에는 호출자의 권한이 적용된다. [기존 조회 코드](../extension/editor.js) · [ServiceNow Table API](https://www.servicenow.com/docs/r/api-reference/rest-apis/c_TableAPI.html)
3. 채팅은 후보별 표시 이름, 구별값, 해당 검색에서만 유효한 `candidate_ref`를 받는다. 후보가 여럿이면 사용자가 고른다. 조회 실패와 검색 결과 0건은 별개 상태로 전달한다. API가 실패해도 선택기에 이미 표시된 후보와 확인 가능한 식별값을 유지한다.
4. `propose_edit`에 `set_reference`와 선택한 참조를 전달한다. 적용 직전에 그룹 입력과 후보를 다시 확인한다. 그룹이 바뀌었으면 후보를 다시 검색한다. 적용 뒤 Studio에서 선택한 레코드 ID를 대조한다. 이름만 읽혀서 동명이인을 구분할 수 없으면 결과를 `unknown`으로 돌려준다.

### 호출이 늘어날 때

ServiceNow 요청은 확장의 인스턴스별 조회 함수에 모은다. 채팅 도구에는 필드와 검색어를 받는 작업을 등록하고, URL·테이블·조회 필드·결과 상한은 확장 코드에서 정한다. 같은 문서에서 진행 중인 동일 조회는 합치고, 검색어가 바뀌면 이전 응답을 버린다. 권한 오류는 즉시 반환하고 요청 제한 응답은 서버가 알려 준 대기 시간을 따른다. 그룹이나 문서가 바뀌면 해당 후보 참조를 만료시킨다.

첫 구현은 `get_flow → propose_edit(set_annotation) → get_edit_result` 한 번을 사이드바에서 끝까지 연결한다. 다음으로 담당자 검색과 선택을 붙인 뒤 조건·단계 삽입으로 넓힌다. 여러 단계를 한 문장으로 요청하면 순서 있는 변경 목록을 보여 주고, 각 작업의 저장 결과를 기록한다. 중간에 실패하면 채팅에 완료된 작업과 멈춘 위치를 표시한다.

담당자 기능의 인수 테스트는 매번 새 PDI Flow에서 진행하고 Flow 이름과 결과를 기록한다. 고정 그룹과 트리거 데이터 필 양쪽에서 같은 멤버·비멤버를 검색한다. 그룹 변경 뒤 담당자 유지 여부, 새로고침 뒤 그룹·담당자 저장값, 그룹만 빈 경우·담당자만 빈 경우·둘 다 빈 경우의 실제 실행 결과를 함께 확인한다. 로컬 회귀 테스트에는 동명이인 선택, 조회 오류, Enter·Esc 뒤 포커스 복귀를 포함한다.

## 대상과 결과를 보장하는 방법

- **단계 참조**는 해당 문서 세션에서만 유효하다. Studio가 제공하는 안정적인 식별자를 우선 사용한다. 렌더링 후 같은 단계인지 확인할 수 없으면 다시 선택하도록 한다. 화면 순번이나 같은 이름만으로 대상을 복원하지 않는다.
- **동시 편집**은 Flow당 하나의 적용 작업으로 직렬화한다. revision은 Floky가 관찰한 단계 구조와 관련 값의 버전이다. 적용 직전에 대상·부모·기존 값을 다시 비교하고, 달라졌으면 제안을 만료시킨다. Studio UI를 통한 편집이므로 적용 후에도 다시 확인한다.
- **재시도**는 같은 요청 ID와 내용이면 기존 제안을 반환한다. 적용이 시작된 직후 연결이 끊기면 결과를 `unknown`으로 두고 재접속 후 실제 값을 비교한다. 특히 단계 삽입은 결과가 불분명한 상태에서 자동 반복하지 않는다.
- **접근 범위**는 사용자가 연결한 Flow의 구조와 요청에 필요한 필드로 제한한다. 주석과 필드 값은 데이터로 취급하고, 실행할 연산은 스키마에 등록한다. ServiceNow 인증은 브라우저 세션에 둔다. 에이전트에 전달한 데이터는 해당 에이전트의 모델 처리 경로를 따르므로 연결 화면에 공유 범위를 표시한다.
- **연결 종료**는 패널의 연결 해제, 탭 닫기, Flow 전환, 편집기 문서 교체 시 처리한다. 대기 중 제안을 만료시키고 새 문서에서 다시 연결한다. 서비스 워커 재시작 후에도 오래된 제안이 적용되지 않도록 세션 세대를 구분한다. [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [서비스 워커 수명 주기](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

## 구현 순서와 인수 테스트

| 순서 | 구현 범위 | 통과 기준 |
| --- | --- | --- |
| 1. 읽기 전용 연결 | 편집기 어댑터, 로컬 호스트 설치·등록, 페어링, `get_flow` | PDI 초안 두 개를 열고 하나만 연결한다. 에이전트가 연결된 Flow의 이름과 선택한 단계를 맞히고, 연결 해제 후에는 읽기가 종료된다. |
| 2. 첫 편집 | 주석 제안, 패널 미리보기, 적용·취소, 결과 조회 | 동명 단계, 중복 요청, 사용자 수동 편집, 문서 교체를 검증한다. 새 PDI Flow에서 적용 후 새로고침해도 선택한 단계의 주석만 바뀌어 있다. |
| 3. 조건과 단계 추가 | 트리거 필드·연산자·선택지 조회, If 삽입과 자식 배치 | “P1일 때만 승인”을 분기 전후 트리로 미리 본다. 새 PDI Flow에서 승인 단계의 부모와 후속 단계 순서를 읽어 확인하고 P1·비P1 두 입력으로 분기를 테스트한다. |
| 4. 음성 입력 | 먼저 음성 입력을 지원하는 에이전트에서 전사문을 같은 대화에 전달한다. 확장 내 녹음 UI는 이후 선택할 수 있다. | “P1”과 그룹명을 사용자가 정정할 수 있고, 같은 최종 문장을 입력하면 채팅과 음성에서 동일한 대상·연산·값이 제안된다. |

배포의 첫 기술 검증은 **로컬 에이전트 → MCP 서버 → 실제 Studio에서 선택한 단계 이름 반환**이다. 개발용 unpacked 확장 ID와 배포용 확장 ID에 맞는 호스트 등록을 각각 확인한다. 이 왕복이 동작하면 같은 연결에 주석 편집을 추가할 수 있다.
