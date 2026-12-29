# Floky 로컬 MCP 연결

[관리자 QA용 SDK 연결](../docs/admin-sdk-qa.md)은 통합 Helper 안의 Chrome 전용 포트 `com.floky.sdk`를 쓴다. 연결과 저장 승인을 외부 MCP 도구에 노출하지 않는다.

Windows와 macOS용 Chrome에서 사이드바에 연결한 Flow를 자신의 에이전트로 읽고, 주석을 작성하거나 액션을 복제한다. 개발 빌드에서는 Global Log와 우선순위 조건을 추가하거나 Incident Created 초안을 새로 만들 수도 있다. 각 변경은 사용자가 사이드바에서 승인한다. 자동 활성화와 실행은 지원하지 않는다.

## Flow 분석

Floky 확장 0.30.0의 자동 조건 수집, 필드 검사와 Bottleneck 병목 분석은 Helper 없이 실행된다. Bottleneck에는 현재 인스턴스의 활성 `admin` 역할이 필요하다. 업무 그룹과 경로 이름은 직접 연결한 AI 또는 Helper로 연결한 Codex, Claude Code, Gemini CLI로 생성한다. [검증 범위](../docs/verification/long-flow-engine.md)를 참고한다.

## Core v1 실험 기능

Floky 확장 0.30.0과 Helper의 MCP 0.2.1을 함께 사용한다. 외부 MCP 클라이언트는 `get_flow` 응답에서 받은 `session`과 `revision`을 각 조회와 변경 요청에 명시해야 한다. 내장 Codex에서는 Helper가 이번 사용자 요청에서 조회한 값을 새 Core 도구 7개에 전달한다. 도구를 한 번에 하나씩 호출하고 새 요청에서는 Flow를 다시 읽는다.

확장과 Helper 모두 같은 개발 빌드가 필요하다. 연결한 뒤 `get_flow(scope="outline")`에서 session, revision, ref를 읽는다. 기본 조회는 선택 경로로 제한된다. `get_capabilities`로 현재 지원 범위를 확인한다. `get_step`은 한 단계의 구조와 의존 출처를 반환한다. `search_actions`는 현재 초안에서 관찰된 단계와 Spoke를 검색한다. `get_action_schema`는 저장된 매개변수의 이름과 타입, 필수 여부, 참조 테이블, 선택지를 반환한다. `search_data_pills`는 현재 표시된 출력과 기존 참조에서 대상 단계가 사용할 수 있는 후보를 반환한다. 메타데이터에도 업무 정보가 포함될 수 있다.

### 업무 목표에서 액션 찾기

내장 Codex 연결에서 자동 탐색을 허용하면 새 작업 요청의 첫 `get_flow`에 `discovery`가 포함될 수 있다. 후보, 필수 입력과 출력, 지원 여부를 확인한다. `decision: record_count`는 한 건 또는 전체 조회를 구분해야 한다는 뜻이다. 결과가 달라질 때만 업무 용어로 묻는다. 추천 후보나 답변 선택은 쓰기 승인이 아니다.

외부 MCP는 연결마다 탐색을 직접 허용해야 한다. 에이전트가 `search_actions(scope="intent", query="find existing incident")`로 요청의 각 목적에 맞는 설치 액션을 찾는다. 결과가 적거나 잘리면 `scope="instance"`에서 짧은 이름 일부로 재검색하고 next를 offset으로 사용한다. `scope="flow"`는 현재 초안만 읽는다. 전체 사용자 메시지나 레코드 값을 인스턴스 검색어로 보내지 않는다.

후보의 ref를 `get_action_schema(action_ref=...)`로 확인한다. `insert`의 kind는 action, name과 action_ref는 후보에서 가져오고 inputs에는 field와 value 쌍을 쓴다. 현재 문자열, 정수, 숫자, 참·거짓, 테이블 이름을 지원한다. 복합 필드, 확인되지 않은 선택지와 스크립트가 필수이면 제안하지 않는다. 지원 가능 표시만으로 실행을 보장할 수 없다. 검증과 승인, 설치된 선택기 일치 및 저장 확인이 필요하다.

새 액션은 `search_data_pills`에 `action_ref`와 `field`를 전달한다. 선택적으로 분기 `parent`와 검색어 `query`를 지정한다. 기존 단계는 `step_ref`를 쓴다. 새 입력의 `value`로 `{"auto":true,"query":"신고 번호"}` 또는 검색 결과의 `{"source":"fk-step-1","output":"current.number"}` 형태를 쓴다. 같은 계획의 앞 단계에서 값을 받으려면 그 단계의 ref를 source로 지정한다. 동률이면 업무 목적에 맞는 출처를 더 좁힌다. 실제 요청에는 현재 세션에서 받은 참조만 사용한다.

문자열·참조 데이터 필과 Incident 단건 조회 조건을 지원한다. `field`, `operator`, `value`를 갖는 비교 하나 또는 `all` 아래 서로 다른 필드의 비교 2~5개를 쓴다. 연산자는 `equals`와 `not_equals`이고 값은 데이터 필 또는 active의 참·거짓이다. `search_data_pills`의 `path`에 `assigned_to.manager.email`처럼 필요한 경로만 지정한다. 조건과 참조 저장은 모의 Studio에서 검증했다.

### 로컬 엔진 2 · 개발본

`get_capabilities(engine=2)`가 버전 2를 반환할 때만 아래 요청을 쓴다. 설치 액션의 `action_ref`를 지정하면 입력별 지원 형태와 제약을, 기존 단계의 `step_ref`와 `field`를 지정하면 해당 입력의 스크립트 지원 범위를 확인할 수 있다. 명령 실행 전 `validate_plan`으로 실제 조합을 확인한다.

새 Flow는 `propose_flow`의 `create_draft`에 이름과 앱을 지정한다. 연결이 바뀌면 직접 다시 연결하고 새 초안을 읽는다. 아래 표의 `goal`은 `operations`와 `comparison` 대신 사용한다. 같은 목표로 검증한 뒤 실행 가능할 때만 `request_id`와 함께 `propose_changes`에 보낸다.

| goal.kind | 필요한 정보와 동작 |
| --- | --- |
| `incident_created` | 빈 초안에 트리거만 구성하고 저장 정의를 대조한다. |
| `notify_existing` | 확인한 `customer=caller`, `status=active`, `recipient=existing_assignee`, `count=latest`와 현재 연결의 조회·알림 후보 참조를 `lookup`과 `notify`에 넣는다. 수신자 외 추가 필수값은 `inputs`에 지정한다. |
| `notification_subject` | 직전 알림의 빈 subject에 기존 장애 번호를 연결한다. `fallback`을 넣으면 번호와 요약을 결합하고 null과 빈 문자열에만 대체 문구를 쓴다. `policy`는 `auto` 또는 `native_only`다. 코드 본문은 받지 않는다. |
| `urgent_last` | 확인한 `priority` 1~5에 해당할 때만 직전 알림이 실행되도록 감싼다. |
| `undo` · `redo` | 같은 문서에서 직전 검증 배치와 현재 저장 지문이 일치할 때만 역변경 또는 재적용을 검토한다. 외부 효과는 유지된다. |

스크립트가 이미 있는 경우 지원하는 구문만 로컬에서 분석한다. 입력 모드, 원본 지문, 참조, 권한이 바뀌거나 번호 변경 후 같은 출처를 보장할 수 없으면 중단한다. 검증이 불가능한 경우 계산식을 빼거나 임의의 첫 레코드를 쓰지 않는다. 완료 상태는 저장 확인까지이며 실제 실행은 별도 검증 대상이다.

### 설계안 비교 · 0.28.1 이후 개발 코드

확장과 Helper를 같은 소스에서 실행한다. `get_capabilities`의 limits에서 비교 지원을 확인한 뒤, `validate_plan`과 `propose_changes`에 같은 operations와 comparison을 전달한다. 구체적인 의도가 정해져 있으면 comparison을 생략한다.

| comparison | 사용 조건과 결과 |
| --- | --- |
| `{"mode":"priority","priority":1}` | Incident Created 초안에서 최상위에 새로 추가할 설치 액션을 전체 신고에 실행하는 안과 P1에서만 실행하는 안으로 확장한다. |
| `{"mode":"outcome","source":"approval","output":"result","when":"rejected"}` | 앞서 추가한 액션의 출력이 지정한 결과일 때만 후속 단계를 실행할지 비교한다. 승인·거절·성공·오류 선택값 또는 참조 없음이 대상이다. |
| `{"mode":"continuation","branch":"high"}` | 기본 변경안에서 high 분기 다음에 공통 액션이 있을 때 계속 진행과 해당 분기 끝의 End Flow를 비교한다. |
| `{"mode":"custom","title":"…","impact":"…","alternatives":[…]}` | 기본안의 제목과 영향, 대안 1~2개를 업무 용어로 제공한다. 대안마다 title, impact, operations를 넣는다. 각 안은 원래 초안에서 독립적으로 시작한다. |

검증 결과의 routes에는 단계 수와 편집 명령 수, 이동 수, 종료 추가 수가 담긴다. recommended와 reason은 참고 정보다. 적용 범위를 좁히거나 후속 단계와 기존 배치를 보존할 수 있다는 등 근거가 있을 때만 추천한다. 안을 바꾸면 미리보기만 바뀐다. 사용자가 직접 선택하고 승인한 경우에만 selected_option에 1부터 시작하는 번호가 기록된다. 완료 여부는 state와 execution에서 별도로 확인한다. 선택 번호나 승인 값을 요청에 넣을 수 없다.

### 일괄 변경

아래 operations 예시의 두 fk-step 값은 해당 Flow의 최신 ref로 교체한다. 동명 Log가 여러 개면 사용자가 지정한 위치나 선택 단계를 확인한다.

```json
[
  {"type":"insert_branch","logic":"else_if","after":"fk-step-2","ref":"high","condition":{"field":"priority","operator":"equals","value":"2"}},
  {"type":"move","target":"fk-step-3","parent":"high"},
  {"type":"insert","kind":"end_flow","ref":"end","parent":"high","position":"last"}
]
```

1. `validate_plan`에 session, revision, operations를 보낸다. valid는 시뮬레이션 결과다. executable은 Studio 어댑터가 지원하는 조합인지 나타낸다.
2. 실행 가능한 계획에만 고유한 request_id를 추가해 `propose_changes`로 보낸다. 같은 연결에서 같은 요청 ID의 중복 요청은 원래 결과를 돌려준다. 변경 전후 트리를 사이드바에서 확인하고 승인하거나 취소한다.
3. 외부 에이전트는 검토 후 `get_edit_result`를 호출한다. completed는 단계별 저장 정의를 대조했음을 뜻한다. execution.completed는 확인된 작업 수다. partial, unknown, conflict 상태에서는 재시도하지 말고 새로고침 후 원본 단계와 입력값을 확인한다. 브라우저를 닫으면 실행 기록이 사라진다.

영어 Studio의 비활성 초안과 읽기 가능한 V2 정의가 필요하다. 분기는 If, Else If, Else이며 조건 쓰기는 Incident Created의 Priority is 1~5로 한정한다. 이동은 분기 마지막으로 지원한다. End Flow는 분기 안에 추가한다. 검증 현황과 제약은 [작업 기록](../old/docs/core-v1.md)을 참고한다.

## 사이드바의 AI 연결

기존 로그인은 Flow 이름 옆 또는 **검증 → Codex**의 **Codex 연결**을 한 번 눌러 사용한다. 연결하면 모델과 추론 강도가 바로 표시된다. 분석은 **그룹과 경로 이름 생성**을 눌렀을 때 시작한다. 연결 전에는 옆 화살표로 **AI 연결** 메뉴를 열 수 있다. 카탈로그 공유는 기본으로 꺼져 있으며 **연결 설정**에서 켤 수 있다.

| 목적 | 선택 | 동작 |
| --- | --- | --- |
| ChatGPT 계정으로 시작 | **ChatGPT로 로그인** | 공식 로그인 창에서 인증한다. 이 PC의 Codex 계정이 바뀔 수 있다. |
| 저장본 분석 | **Codex 연결** | 검증에서 분석을 요청하면 그룹과 분기 설명, 대표 경로 이름을 받는다. |
| 기존 CLI 로그인 사용 | **Claude Code** 또는 **Gemini CLI** | 설치된 CLI에서 인증하고 기본 모델을 사용한다. |
| 외부 에이전트에서 호출 | **MCP 연결 → 이 Flow 연결** | 에이전트가 `get_flow`를 호출하면 8자리 코드로 연결한다. |
| 기기에서만 조회 | 연결하지 않고 검증 | 단계 검색, 분기 경로 재생, 구조 검사를 로컬에서 처리한다. |

한 패널에서 한 연결을 사용한다. 전환할 때는 **연결 해제**를 누른다.


## Claude Code와 Gemini CLI 연결

최신 Helper와 원하는 공식 CLI를 각각 설치한다. 새로 설치했다면 Chrome을 다시 시작한다.

- [Claude Code](https://code.claude.com/docs/en/setup)는 터미널에서 `claude auth login`으로 Claude 계정에 로그인한다. 이미 로그인했다면 `claude auth status`로 확인할 수 있다.
- [Gemini CLI](https://geminicli.com/docs/get-started/authentication/)는 터미널에서 `gemini` 실행 후 `/auth`에서 Google 로그인을 선택한다. 조직의 Code Assist Standard·Enterprise 권한과 Google Cloud 프로젝트를 확인한다. [Google 공지](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals)에 따라 2026년 6월 18일부터 개인·AI Pro·Ultra 계정은 지원되지 않는다.

**AI 연결 → Claude Code 또는 Gemini CLI → 테스트 후 연결**을 선택한다. 테스트는 Flow 없이 짧은 응답을 요청하며 사용량에 반영될 수 있다. 이름 생성을 누르면 구조와 일부 조건값을 보낸다. CLI는 계정과 모델을 관리한다. Helper는 API 키로 자동 전환하지 않는다.

`com.floky.cli`는 한 패널에서 선택한 프로그램만 실행한다. Studio 조회, 편집 도구와 외부 MCP 페어링 권한이 없다. Windows 개발용으로 기존 등록을 유지하며 이 포트만 추가하려면 저장소 루트에서 다음 명령을 실행한다.

```powershell
.\mcp\install.ps1 -ExtensionId (Read-Host 'Chrome extension ID') -Register -CliOnly
```

## 새 컴퓨터에 설치

Chrome 확장과 운영체제에 맞는 연결 프로그램 하나를 사용한다. Helper에 Node.js와 MCP 라이브러리, ServiceNow SDK 4.15.0이 들어 있어 개발 도구를 따로 설치할 필요가 없다.

| 컴퓨터 | 압축을 풀 파일 | 실행 파일 |
| --- | --- | --- |
| Windows x64 | `Floky-Helper-Windows-x64.zip` | `Install.cmd` |
| Mac · Apple Silicon | `Floky-Helper-Mac-Apple-Silicon.zip` | `Install.command` |
| Mac · Intel | `Floky-Helper-Mac-Intel.zip` | `Install.command` |

1. 개발용 확장 ZIP을 계속 사용할 폴더에 푼다. `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**로 `manifest.json`이 있는 폴더를 연다. 이미 설치한 개발본을 갱신할 때는 같은 폴더를 유지하고 Floky 카드의 새로고침을 누른다.
2. **AI 연결 → 설치 안내**에서 확장 ID 32자를 복사한다. Chrome의 운영체제와 CPU 정보로 추천하는 기종을 확인하고 **Helper 다운로드**를 누른다. 감지되지 않거나 다른 기기에서 쓸 경우 직접 선택한다. ZIP 전체를 풀고 표의 설치 프로그램을 실행한다. 내장된 sdk.tar는 설치 프로그램이 푼다. ID를 붙여 넣고 현재 사용자에게 설치할지 확인한다. 이 개발본은 서명되지 않았으며 Mac 실기기 검증 전이다. 기기 정책에서 차단하면 보안 설정을 유지한다.
3. 설치 프로그램이 찾은 Codex 경로를 확인한다. Codex가 없으면 동의한 경우에만 공식 CLI를 내려받고 SHA-256을 검사한다. Codex를 건너뛰어도 MCP, SDK 및 CLI 연결을 설치한다. SDK 전용 포트의 인증은 실제 사용 시 별도로 진행한다. 로그인 정보는 설치 프로그램에 입력하지 않는다.
4. Windows는 `%LOCALAPPDATA%\Floky`, Mac은 `~/Library/Application Support/Floky` 아래에 설치된다. 설치 완료 시 표시되는 폴더를 기록한다. 확장 ID나 Codex 경로가 바뀌면 다시 설치하고 기존 등록을 교체할지 확인한다.

## Windows에서 MCP와 Codex만 소스로 직접 설치할 때

이미 연결 프로그램 ZIP으로 설치했다면 이 절을 건너뛴다.

1. Windows x64, Node.js 22.13 이상, npm, .NET Framework 4.x의 C# 컴파일러가 필요하다. 신뢰하는 경로에 저장소를 두고 Chrome의 `chrome://extensions`에서 개발자 모드를 켠 뒤 이 저장소의 루트를 **압축해제된 확장 프로그램을 로드합니다**로 연다. 이미 열었다면 새로고침한다. Floky 카드에서 소문자 32자리 확장 ID를 복사한다.
2. 저장소 루트의 PowerShell에서 다음을 실행한다. `-Register`를 지정하면 현재 사용자의 Chrome에만 등록된다. 설치 경로를 옮기거나 확장 ID가 바뀌면 다시 등록한다.

```powershell
npm ci --prefix mcp --omit=dev --ignore-scripts
.\mcp\install.ps1 -ExtensionId (Read-Host 'Chrome extension ID') -Register
(Get-Command node.exe).Source
(Resolve-Path .\mcp\server.mjs).Path
```

3. **사이드바에서 Codex를 사용할 경우** 로그인한 Codex CLI가 필요하다. 다음 명령은 외부 MCP 호스트를 유지하고 Codex 호스트만 등록한다. 처음부터 둘 다 설치하려면 2단계 설치 명령에 `-WithCodex`를 추가한다. `node.exe`와 `codex.exe`의 경로는 `-NodePath`와 `-CodexPath`로 지정할 수 있다. 이 개발본은 Windows Store 버전의 기존 Codex 파일이 사라졌을 때 같은 앱 패키지와 아키텍처의 설치 위치를 다시 찾는다. 다른 경로가 바뀌었거나 구버전 Helper를 쓰면 다시 등록한다.

```powershell
codex login status
.\mcp\install.ps1 -ExtensionId (Read-Host 'Chrome extension ID') -Register -CodexOnly
```

## 사이드바에서 바로 시작하기

Windows와 macOS에서는 **AI 연결 → 설치 안내 → 확장 ID 복사**를 눌러 설치할 때 필요한 ID를 확인할 수 있다. 이미 연결 프로그램이 설치돼 있으면 다음 두 경로 중 하나를 선택한다.

- **ChatGPT로 로그인**을 누르고 안내를 확인한다. 별도 창에 열린 OpenAI 공식 페이지에서 인증한다. 완료될 때까지 Studio와 Floky 패널을 열어 둔다. 인증을 마치면 패널에 **ChatGPT 로그인됨 · Codex**가 표시된다. 다른 계정을 사용하면 이 PC의 Codex 로그인도 바뀔 수 있다.
- **Codex 연결**을 누르면 기존 로그인을 사용한다. 로그인이 필요할 때는 패널에서 **ChatGPT로 로그인**을 선택할 수 있다. 계정 변경은 기존 대화를 연결 해제한 후 진행한다.

연결 후 **모델**과 **추론 강도**에서 지원하는 조합을 선택한다. 변경한 설정은 다음 분석 요청부터 사용하고, 다시 연결하면 Codex의 기본 설정을 불러온다.

1. 첫 연결 시 Chrome의 로컬 앱 통신 권한을 확인한다. 전용 호스트가 해당 패널과 직접 통신하므로 별도 MCP 등록이나 8자리 코드가 필요하지 않다.
2. **검증**에서 **Codex → 그룹과 경로 이름 생성**을 선택하면 저장된 Flow의 일부 구조 정보가 모델 서비스에 전송된다. [분석 범위와 한계](../docs/verification/flow-understanding-mvp.md)를 확인한다.
3. 연결을 끊거나 편집기가 교체되면 세션이 종료된다.

## 외부 채팅에서 시작하기

ZIP으로 설치했다면 설치 완료 시 표시된 `mcp-config.json`의 `floky` 항목을 에이전트의 로컬 MCP 설정에 추가한다. `command`와 `args`의 두 경로(`server.mjs`, `bridge.txt`)를 그대로 사용한다. 기존 다른 서버의 설정은 유지한다.

아래는 Windows에서 소스로 직접 설치했을 때의 표준 입출력(stdio) 설정 예시다. 실행 명령에는 위에서 확인한 Node 경로를, 인자에는 서버 파일의 절대 경로 한 개를 넣는다.

```json
{
  "mcpServers": {
    "floky": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/Projects/Floky/mcp/server.mjs"]
    }
  }
}
```

에이전트가 서버 프로세스를 시작한다. 별도 TCP 포트, ServiceNow 비밀번호, 모델 API 키는 Floky에 설정할 필요가 없다. Chrome 웹스토어 확장 업데이트만으로는 이 로컬 구성 요소가 설치되지 않는다.

[Codex](https://developers.openai.com/codex/mcp/)에서는 위의 JSON 설정 대신 저장소 루트에서 다음 명령으로 등록할 수 있다. 등록했다면 `codex mcp get floky`로 경로를 확인하고 새 채팅에서 시작한다.

```powershell
codex mcp add floky -- (Get-Command node.exe).Source (Resolve-Path .\mcp\server.mjs).Path
codex mcp get floky
```

### 외부 에이전트 연결과 조회

1. 새로고침한 Workflow Studio에서 Floky를 열고 오른쪽 사이드바의 **AI 연결 → MCP 연결 → 이 Flow 연결**을 선택한다. 처음에는 Chrome이 로컬 앱 통신 권한을 요청한다.
2. 에이전트에 “Floky의 get_flow로 선택한 단계가 어느 분기에 있는지 알려 줘. 연결 코드가 나오면 보여 줘”라고 요청한다. 첫 호출은 데이터 없이 코드만 반환한다.
3. **직접 요청한 에이전트**에 표시된 코드 8자리를 2분 안에 사이드바에 입력하고 **조회 및 제안 허용**을 누른다. 세 번 틀리면 연결을 다시 시작한다. 다이어그램을 연 상태에서 같은 에이전트에 다시 조회를 요청한다.
4. **연결 해제**를 누르거나 사이드바를 닫으면 읽기가 종료된다. 에이전트 프로세스나 편집 문서가 바뀌어도 다시 연결해야 한다. 한 번에 한 클라이언트만 지원한다.

| 도구 인자 | 공유되는 내용 |
| --- | --- |
| `{}` 또는 `{"scope":"selection"}` | 세션, 리비전, Flow 이름, 선택 단계와 상위 경로. 선택이 없으면 `step`은 `null`이다. |
| `{"scope":"outline"}` | 위 정보와 다이어그램에 표시된 단계의 임시 참조, 번호, 순서, 이름, 유형, 분기, 부모 참조. 256 KiB를 초과하면 범위를 줄여 다시 조회한다. |

단계 이름과 분기에도 업무 정보가 포함될 수 있다. 연결된 에이전트가 클라우드 모델을 사용하면 응답이 해당 서비스로 전송될 수 있다. 쿠키, 인스턴스 URL, 주석, 채팅 기록, 속성 입력란은 응답 필드에서 제외한다. 연결 코드는 사용자가 요청한 연결을 구별하는 데 쓰인다. 같은 운영체제 계정의 다른 프로그램은 신뢰할 수 있어야 한다.

## 에이전트에서 수정 또는 생성하기

먼저 비활성 테스트 Flow에서 액션 하나를 선택한다. 아래 문장 중 하나를 에이전트에 전송한다.

> Floky의 get_flow로 현재 선택을 확인하고, 선택한 단계에 “야간 온콜 확인” 주석을 넣도록 propose_edit으로 제안해 줘.

> 지금 선택한 Log 액션을 한 개 복제해 바로 아래에 추가하도록 Floky에 제안해 줘.

- **주석**은 기존 문구와 제안 문구를 비교하고 필요하면 수정한 뒤 **Studio에 입력**을 누른다. Studio 주석란에서 Enter로 저장한다.
- **복제**는 원본의 입력값도 복사한다. 대상과 분기를 확인한 뒤 **액션 1개 복제**를 누른다. 중복 동작을 피하려면 활성화 전에 설정을 검토한다.
- 제안은 5분 후 만료된다. 선택 또는 내용이 바뀌거나 연결이 끊기면 대기 중인 제안은 사용할 수 없다. 같은 Flow에서 승인한 후 에이전트에 “방금 제안의 get_edit_result를 확인해 줘”라고 한다.

### Incident 초안 만들기

영어 Workflow Studio에서 사용할 수 있는 실험 기능이다. Floky 사이드바 언어는 한국어나 영어 모두 가능하다. 우선 비활성 테스트 Flow를 열고 위 방법으로 연결한다. 열려 있는 단계 편집 양식과 메뉴를 닫고, 모든 분기를 펼친다. 새 Flow를 만들 때는 자신의 기본 애플리케이션 이름과 새 Flow 이름을 명시한다.

> Floky로 현재 빈 초안을 읽고, Incident가 생성되고 Priority가 1이면 Global Log에 “P1 incident created”를 기록하도록 제안해 줘. 활성화하지 마.

> Floky로 OVH HOODI 앱에 “P1 Log Demo”라는 새 비활성 Flow 생성을 제안해 줘. Incident 생성 시 Priority가 1이면 “P1 incident created”를 기록해 줘.

| `propose_flow`의 `operation` | 승인 후 동작 |
| --- | --- |
| `append_log` | 현재 초안의 최상위 맨 끝에 Global Log 한 개를 추가한다. |
| `append_if_log` | Incident Created 초안의 최상위 맨 끝에 If를 만들고, 트리거의 Incident Record → Priority가 지정 값과 같을 때 실행할 Log를 If 안에 넣는다. |
| `build_incident` | 비어 있는 초안에 Incident Created 트리거와 위의 If, Log를 구성한다. |
| `create_incident` | Studio의 Create → Flow를 사용해 새 초안을 한 번 만들고 같은 구성을 적용한다. 기본 애플리케이션이 요청과 다르면 생성 전에 멈춘다. |

승인 화면에서 대상, 앱, 조건과 문구를 확인한다. 적용 중에는 Studio를 조작하지 않는다. 사용자 입력, 지원하지 않는 UI, 불분명한 검색 결과 등으로 멈추면 일부 단계가 이미 저장됐을 수 있다. 자동 재시도와 자동 삭제는 하지 않는다. **새 Flow를 열면 기존 연결이 종료된다.** 사이드바 상단에서 결과를 확인하고 Studio에서 저장 상태를 확인한 후 새로 연결해 `get_flow`의 `outline`으로 분기와 단계를 검토한다. 로그 본문은 Studio에서 직접 확인한다.

### 도구별 인자와 결과

| 도구 | 호출 규칙 |
| --- | --- |
| `propose_edit` | `get_flow`의 `session`, `revision`, `step.ref`를 각각 `session`, `revision`, `step_ref`에 넣고 고유한 `request_id`를 지정한다. `operation`이 `set_annotation`이면 한 줄 `value`가 필요하다. `duplicate_action`이면 `value`를 생략한다. 같은 ID의 동일 요청은 기존 결과를 돌려준다. |
| `propose_flow` | `session`, `revision`, 고유한 `request_id`, `operation`, 한 줄 일반 텍스트 `message`(최대 500자)를 보낸다. `append_log` 외에는 `priority`(정수 1~5)가 필요하다. `create_incident`에만 `flow_name`(최대 80자)과 `application`(최대 100자)이 필요하다. `step_ref`는 보내지 않는다. |
| `get_edit_result` | `session`과 `proposal_id`를 사용한다. `pending_review`, `applying`, `filled`, `created`, `partial`, `canceled`, `expired`, `unavailable`, `unknown` 중 하나를 반환한다. `user_modified`는 사용자가 제안한 문구를 고쳤는지 표시한다. 입력 본문은 반환하지 않는다. |

`filled`는 필드 입력 확인, `created`는 복제된 액션이나 요청한 단계와 다시 연 Log 문구를 화면에서 확인한 상태다. 둘 다 새로고침 후 저장을 보장하지 않는다. `partial`과 `unknown`이면 재요청에 앞서 Studio에서 직접 결과를 확인한다. 에이전트가 사용자 대신 코드를 입력하거나 제안을 승인하지 않도록 한다.

## 문제 해결과 제거

- 도구가 안 보이면 에이전트가 실행하는 Node 버전과 두 경로를 확인한다. 연결 오류가 나면 `mcp/build/com.floky.bridge.json`의 `allowed_origins`가 현재 확장 ID와 맞는지 확인하고 다른 패널의 연결을 끊는다.
- 다이어그램이 닫혔거나 불러오는 중이면 그 상태에서 읽기를 보류한다. Studio가 선택한 단계를 확인한 후 다시 시도한다.
- 제거할 때는 사이드바 연결을 끊고 등록한 에이전트 설정에서 `floky`를 삭제한다. Codex에서는 `codex mcp remove floky`를 실행한다. Windows는 `HKCU\Software\Google\Chrome\NativeMessagingHosts`의 `com.floky.bridge`, `com.floky.codex`, `com.floky.cli`, `com.floky.sdk` 키, Mac은 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts`의 같은 이름의 JSON 파일 중 이 설치 경로를 가리키는 항목만 제거한다. 이후 설치 완료 시 표시된 폴더를 정리할 수 있다.

## 개발 검증

```powershell
npm ci --prefix mcp --ignore-scripts
.\mcp\install.ps1 -ExtensionId aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -Destination "$PWD\mcp\build\qa" -WithCodex
node --test mcp/test/server.test.mjs mcp/test/codex.test.mjs
node --test tests/flow-context.test.cjs
node tests/studio-builder.test.cjs
```

QA 빌드는 Chrome에 등록하지 않는다. [Chromium 테스트](../tests/workflow-studio.test.cjs)에서 `FK_MCP_QA=1`을 지정하면 모의 Studio에 설치한 확장과 실제 SDK 클라이언트·서버, Windows 호스트, 파이프를 연결한다. `FK_CODEX_QA=1`을 별도로 지정하면 실제 Codex 계정으로 모의 Flow에 관한 두 요청을 전송하고 사용량이 발생할 수 있다. 기본 테스트와 CI는 실제 모델 호출을 생략한다. 테스트가 Chrome의 권한 요청과 네이티브 포트 연결을 대신한다. 등록된 Chrome과 실제 Studio 간 검증은 별도로 수행한다.
