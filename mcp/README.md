# Floky 로컬 MCP 연결

Windows와 macOS용 Chrome에서 사이드바에 연결한 Flow를 자신의 에이전트로 읽고, 주석을 작성하거나 액션을 복제한다. 개발 빌드에서는 Global Log와 우선순위 조건을 추가하거나 Incident Created 초안을 새로 만들 수도 있다. 각 변경은 사용자가 사이드바에서 승인한다. 자동 활성화와 실행은 지원하지 않는다.

## 대화를 시작할 위치

| 목적 | Floky 채팅에서 선택 | 동작 |
| --- | --- | --- |
| Studio 안에서 Codex와 대화 | **Codex → Codex 연결** | 사용자 PC에 로그인한 Codex로 이 Flow 전용 임시 대화를 연다. 답변은 채팅에 실시간으로 표시되고, 승인 또는 취소 결과가 같은 대화로 돌아간다. |
| 외부 에이전트 채팅에서 호출 | **MCP 연결 → 이 Flow 연결** | 에이전트가 `get_flow`를 호출하면 8자리 코드로 연결한다. 에이전트가 `get_edit_result`로 결과를 확인한다. |
| 기기에서만 조회 | 연결하지 않고 입력 | 요약, 단계 검색, 주석 미리보기를 로컬에서 처리한다. |

한 패널에서 한 연결을 사용한다. 전환할 때는 **연결 해제**를 누른다. 기존 Codex 데스크톱 대화와 사이드바 대화는 독립적이다.

## 새 컴퓨터에 설치

Chrome 확장과 운영체제에 맞는 연결 프로그램 하나를 사용한다. 연결 프로그램에 Node.js와 MCP 라이브러리가 들어 있어 개발 도구를 따로 설치할 필요가 없다.

| 컴퓨터 | 압축을 풀 파일 | 실행 파일 |
| --- | --- | --- |
| Windows x64 | `Floky-Helper-Windows-x64.zip` | `Install.cmd` |
| Mac · Apple Silicon | `Floky-Helper-Mac-Apple-Silicon.zip` | `Install.command` |
| Mac · Intel | `Floky-Helper-Mac-Intel.zip` | `Install.command` |

1. 개발용 확장 ZIP을 계속 사용할 폴더에 푼다. `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**로 `manifest.json`이 있는 폴더를 연다. 이미 설치한 개발본을 갱신할 때는 같은 폴더를 유지하고 Floky 카드의 새로고침을 누른다.
2. Floky 카드에서 영문 소문자 32자리 ID를 복사한다. 위 표의 파일을 풀고 설치 프로그램을 실행한다. ID를 붙여 넣고 현재 사용자에게 설치할지 확인한다. 이 개발본은 서명되지 않았으며 Mac 실기기 검증 전이다. 기기 정책에서 차단하면 보안 설정을 유지한다.
3. 설치 프로그램이 찾은 Codex 경로를 확인한다. Codex가 없으면 동의한 경우에만 공식 CLI를 내려받고 SHA-256을 검사한다. 외부 에이전트만 사용하면 다운로드를 건너뛰고 MCP만 설치해도 된다. 로그인 정보는 설치 프로그램에 입력하지 않는다.
4. Windows는 `%LOCALAPPDATA%\Floky`, Mac은 `~/Library/Application Support/Floky` 아래에 설치된다. 설치 완료 시 표시되는 폴더를 기록한다. 확장 ID나 Codex 경로가 바뀌면 다시 설치하고 기존 등록을 교체할지 확인한다.

## Windows에서 소스로 직접 설치할 때

이미 연결 프로그램 ZIP으로 설치했다면 이 절을 건너뛴다.

1. Windows x64, Node.js 22.13 이상, npm, .NET Framework 4.x의 C# 컴파일러가 필요하다. 신뢰하는 경로에 저장소를 두고 Chrome의 `chrome://extensions`에서 개발자 모드를 켠 뒤 이 저장소의 루트를 **압축해제된 확장 프로그램을 로드합니다**로 연다. 이미 열었다면 새로고침한다. Floky 카드에서 소문자 32자리 확장 ID를 복사한다.
2. 저장소 루트의 PowerShell에서 다음을 실행한다. `-Register`를 지정하면 현재 사용자의 Chrome에만 등록된다. 설치 경로를 옮기거나 확장 ID가 바뀌면 다시 등록한다.

```powershell
npm ci --prefix mcp --omit=dev --ignore-scripts
.\mcp\install.ps1 -ExtensionId (Read-Host 'Chrome extension ID') -Register
(Get-Command node.exe).Source
(Resolve-Path .\mcp\server.mjs).Path
```

3. **사이드바에서 Codex를 사용할 경우** 로그인한 Codex CLI가 필요하다. 다음 명령은 외부 MCP 호스트를 유지하고 Codex 호스트만 등록한다. 처음부터 둘 다 설치하려면 2단계 설치 명령에 `-WithCodex`를 추가한다. `node.exe`와 `codex.exe`의 경로는 `-NodePath`와 `-CodexPath`로 지정할 수 있다. CLI 업데이트로 설치 경로가 바뀌면 다시 등록한다.

```powershell
codex login status
.\mcp\install.ps1 -ExtensionId (Read-Host 'Chrome extension ID') -Register -CodexOnly
```

## 사이드바에서 바로 시작하기

로그아웃 상태에서는 연결 후 **ChatGPT로 로그인**을 누른다. 공식 로그인 탭에서 인증을 마치고 Studio로 돌아오면 Codex가 대화를 연다. 이미 로그인한 계정은 그대로 사용한다. **모델**과 **추론 강도**에서 계정과 모델이 지원하는 조합을 선택한다. 변경한 설정은 다음 메시지부터 사용하고, 다시 연결하면 Codex의 기본 설정을 불러온다.

1. Chrome에서 개발용 확장과 Workflow Studio 탭을 새로고침한다. Floky 사이드바의 **채팅 → Codex → Codex 연결**을 선택하고 로컬 앱 통신 권한을 확인한다. 전용 호스트가 해당 패널과 직접 통신하므로 별도 MCP 등록이나 8자리 코드가 필요하지 않다.
2. “이 Flow를 요약하고, 맨 끝에 ‘확인 완료’라는 Global Log 한 개를 추가하도록 제안해 줘”라고 입력한다. Flow 이름과 설정을 확인하고 **초안에 추가** 또는 **취소**를 선택한다. 승인한 결과가 돌아올 때까지 새 제안을 보내지 않는다. **응답 중지**는 이미 적용된 단계를 되돌리지 않는다.
3. 연결을 끊거나 Flow를 바꾸면 전용 대화가 끝난다. 새 Flow 생성으로 편집기가 바뀐 경우에는 사이드바 상단에서 결과를 확인하고 새로 연결한다. 로컬 대화와 작성 중이던 문구는 별도로 유지된다.

사용자가 보낸 메시지, 요청한 Flow 구조와 제안 결과는 Codex의 모델 서비스로 전송될 수 있다. [Codex App Server](https://developers.openai.com/codex/app-server/)의 실험적 동적 도구 기능을 사용한다. Codex CLI 0.177.1에서 확인했다. Codex 쪽에는 일반 셸이나 다른 MCP 서버가 필요하지 않다.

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

1. 새로고침한 Workflow Studio에서 Floky를 열고 오른쪽 사이드바의 **채팅 → MCP 연결 → 이 Flow 연결**을 선택한다. 처음에는 Chrome이 로컬 앱 통신 권한을 요청한다.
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
- 제거할 때는 사이드바 연결을 끊고 등록한 에이전트 설정에서 `floky`를 삭제한다. Codex에서는 `codex mcp remove floky`를 실행한다. Windows는 `HKCU\Software\Google\Chrome\NativeMessagingHosts`의 `com.floky.bridge`와 `com.floky.codex` 키, Mac은 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts`의 같은 이름의 JSON 파일 중 이 설치 경로를 가리키는 항목만 제거한다. 이후 설치 완료 시 표시된 폴더를 정리할 수 있다.

## 개발 검증

```powershell
npm ci --prefix mcp --ignore-scripts
.\mcp\install.ps1 -ExtensionId aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -Destination "$PWD\mcp\build\qa" -WithCodex
node --test mcp/test/server.test.mjs mcp/test/codex.test.mjs
node --test flow-context.test.cjs
node studio-builder.test.cjs
```

QA 빌드는 Chrome에 등록하지 않는다. [Chromium 테스트](../workflow-studio.test.cjs)에서 `FK_MCP_QA=1`을 지정하면 모의 Studio에 설치한 확장과 실제 SDK 클라이언트·서버, Windows 호스트, 파이프를 연결한다. `FK_CODEX_QA=1`을 별도로 지정하면 실제 Codex 계정으로 모의 Flow에 관한 두 요청을 전송하고 사용량이 발생할 수 있다. 기본 테스트와 CI는 실제 모델 호출을 생략한다. 테스트가 Chrome의 권한 요청과 네이티브 포트 연결을 대신한다. 등록된 Chrome과 실제 Studio 간 검증은 별도로 수행한다.
