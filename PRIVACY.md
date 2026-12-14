# Floky privacy policy

Development draft · December 14, 2026 · Optional MCP applies only to builds with Connect MCP · [한국어](#한국어)

Floky helps you navigate and edit flows in ServiceNow Workflow Studio. It starts when you click the extension or use its activation shortcut. It checks the active tab’s URL for a supported HTTPS service-now.com instance. While enabled, it follows the active editor within that tab.

## What Floky uses

- **Workflow content.** To show the diagram, search fields and help you edit, Floky reads the editor URL, flow and step identifiers, labels, annotations, inputs, field values, conditions, data pill references and icons. These can include personal or confidential information. Floky processes your selections, keyboard commands and searches in the active editor. It does not keep a keystroke log.
- **ServiceNow requests.** Floky reads saved Flow and Subflow definitions and step icons from your current instance. When multiple visible assignees have the same name, it uses their displayed names, record IDs and usernames. If a username is missing, it can request it by ID from the same instance. These read requests use your existing ServiceNow session and permissions. For definition requests, the page can supply its session token to that same instance. Floky does not save the token or passwords as extension settings. Commands that edit a flow operate through Studio’s controls. Your instance handles changes and its own records under your organization’s policies.
- **Local chat.** Floky answers questions about the current diagram on your device. Questions, replies and drafts can contain workflow details. They are not sent to a chatbot service. Avoid entering secrets.
- **Optional Codex chat.** Choosing Connect Codex starts a temporary conversation through local Codex. When needed, Floky opens the official ChatGPT sign-in page. Codex handles credentials. The extension receives the sign-in status and available model options. It does not collect passwords or access tokens. Sent messages, requested Flow metadata described below and proposal results can go to the model provider under your Codex account settings and policies. Floky holds this conversation in memory, separately from local chat history and unsent local drafts. Disconnecting, closing the sidebar or switching editors ends this connection. This does not erase data already received by the provider.
- **Optional MCP connection.** If you install the Windows or macOS bridge, grant native messaging permission and confirm the code from your agent, that agent can request the connected Flow’s name, selection, step labels, types, numbers, branches, parent relationships, temporary references and revision. The outline can include all steps in the diagram. Labels can contain confidential information. A connected agent can request field metadata, available choices, reference table names, dependency sources and data pill paths. The tool excludes annotations and current input values, chat history, editor URLs and login credentials. Your chosen agent may store responses or send them to a cloud model under its own policies.

For paired agents, you approve each annotation, action duplication, batch of step changes or new draft in the sidebar. Studio receives the approved changes, which can include the new Flow name, application, priority condition and literal Log message. Studio may save partial changes. Opening another Flow ends the pairing. During the connection, the agent can check the proposal status and whether you edited the proposed annotation. Floky keeps proposal details in memory and excludes input text from the status response. An action copy may include its original input values in ServiceNow.

**Action discovery.** The Codex connection offers automatic discovery by default. External MCP connections start with discovery off. You can turn it off before connecting or during the conversation. When enabled, Floky reads action definitions and requested field and reference metadata from your instance. It ranks names and scopes in memory and may share matching names, scopes, input and output metadata and temporary references with your agent. An agent can also search the instance by a name fragment. Turning discovery off clears the local catalog cache. It cannot recall data already sent.

**Local review.** Floky uses a temporary fingerprint of the editor’s user and scope context to invalidate cached metadata. Existing inline scripts are parsed locally. Their source is excluded from agent responses and persistent storage. A generated calculation requires a separate preview and approval. You can disable generation in the connection settings. After an editor change, the sidebar can hold the first user request in memory for up to five minutes. On the same instance you can copy it into the new composer, edit it, send it yourself or discard it. Approvals and tool responses do not transfer.

## Storage, sharing and controls

**Optional Admin SDK QA.** Choosing SDK Log or typing `/sdk` uses a separate local host and your development PDI. The host checks your account ID and active admin role, reads the saved Flow, action definition, ownership metadata and update records, and builds a temporary local package. The one-time OAuth code goes to the local SDK through a dedicated input. SDK credentials are stored in a separate local credential store. Disconnect SDK removes the local alias. This command sends no Flow data to AI. Saving requires a separate button. Temporary package files are removed on normal completion, expiry or cancellation. A pending write marker with identifiers, update set name and hashes remains until the server result is verified. Interrupted processes may leave temporary files.

Chrome stores palettes, keyboard shortcuts, layout and window positions in the local extension profile until changed or removed. Tab and editor identifiers are kept in Chrome session storage for panel routing. The side panel uses session storage keyed by tab and editor URL for the draft and up to 60 recent chat entries per flow. Session information expires with the corresponding browser or panel session. Workflow views and lookup results are processed in memory. Chrome may cache static images.

Floky has no developer-operated data server, advertising or analytics. It does not sell data, transfer it for unrelated purposes or use it for credit decisions. ServiceNow requests go to your own instance. The optional local bridge forwards requested information to your paired agent in memory. Choose **Disconnect**, close the panel or switch Flows to stop sharing. Chrome can retain the permission. Disconnecting does not erase responses your agent already received. The bridge is installed and [removed separately](mcp/README.md). Floky’s use of information received from Chrome APIs follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data), including its Limited Use requirements.

Use the × control to turn off Floky. End the panel and browser sessions to clear temporary state. Removing the extension clears its local settings. This does not delete records or changes in ServiceNow. Contact your instance administrator about those records.

For privacy questions, contact the publisher through [Floky issues](https://github.com/Ethan-MZC/Floky/issues). Issues are public. Please omit credentials, instance URLs, personal information and workflow data.

## 한국어

2026년 12월 14일 개발 초안입니다. 선택적 MCP 연결 항목은 **MCP 연결** 기능이 있는 버전에만 적용됩니다.

Floky는 ServiceNow Workflow Studio에서 플로우를 탐색하고 편집하는 확장 프로그램입니다. 아이콘을 누르거나 실행 단축키를 사용하면 현재 탭의 URL이 지원되는 HTTPS service-now.com 인스턴스인지 확인합니다. 실행 중에는 같은 탭 안에서 활성 편집기를 따라갑니다.

### 처리하는 정보와 목적

**액션 자동 탐색** — 내장 Codex 연결 화면에서는 기본으로 선택되어 있고 외부 MCP에서는 꺼져 있습니다. 연결 전이나 대화 중에 끌 수 있습니다. 허용하면 현재 초안에서 쓰지 않은 액션도 인스턴스에서 조회합니다. 이름과 범위를 메모리에서 비교하고 후보의 이름, 범위, 입출력 정보와 임시 참조를 에이전트와 공유할 수 있습니다. 에이전트가 이름 일부로 인스턴스에 검색을 요청할 수도 있습니다. 끄면 기기의 탐색 캐시를 지웁니다. 이미 보낸 정보는 회수할 수 없습니다.

- **워크플로 콘텐츠** — 다이어그램 표시, 필드 검색과 편집을 위해 편집기 URL, 플로우와 단계 식별자, 이름, 주석, 입력값, 조건, 데이터 필 참조와 아이콘을 읽습니다. 여기에 개인 정보나 업무 기밀이 포함될 수 있습니다. 활성 편집기에서 선택, 단축키와 검색어를 처리하며 키 입력 기록을 남기지 않습니다.
- **ServiceNow 요청** — 현재 인스턴스에서 저장된 Flow와 Subflow 정의와 단계 아이콘을 읽습니다. 담당자 목록에 동명이인이 있으면 표시 이름, 레코드 ID와 사용자명을 이용해 구별합니다. 사용자명이 없으면 같은 인스턴스에 ID로 조회할 수 있습니다. 조회에는 기존 로그인 세션과 권한을 사용합니다. 정의 조회 시 페이지의 세션 토큰을 같은 인스턴스로 보낼 수 있습니다. 토큰이나 비밀번호를 확장 프로그램 설정으로 저장하지 않습니다. 편집 명령은 Studio의 화면 요소를 통해 수행하며 변경 사항과 레코드는 조직의 정책에 따라 해당 인스턴스에서 관리합니다.
- **로컬 채팅** — 현재 다이어그램에 관한 질문을 기기에서 처리합니다. 질문, 답변, 작성 중인 문구에는 업무 정보가 포함될 수 있습니다. 외부 챗봇에 전송하지 않습니다. 비밀 정보는 입력하지 마세요.
- **선택적 Codex 대화** — Codex 연결을 선택하면 로컬 Codex로 임시 대화를 시작합니다. 로그인이 필요하면 공식 ChatGPT 인증 페이지가 열립니다. Codex가 인증을 처리하고 확장은 로그인 상태와 사용 가능한 모델 옵션을 전달받습니다. 확장은 비밀번호나 액세스 토큰을 수집하지 않습니다. 보낸 메시지, 아래에 설명한 플로우 조회 정보와 제안 결과는 Codex 계정의 설정과 정책에 따라 모델 제공자에게 전송될 수 있습니다. Floky는 이 대화를 로컬 채팅 기록과 작성 중이던 문구와 분리해 메모리에서 처리합니다. 연결을 끊거나 패널을 닫거나 편집기를 바꾸면 연결이 끝납니다. 모델 제공자가 이미 수신한 정보는 해당 제공자의 정책을 따릅니다.
- **선택적 MCP 연결** — Windows 또는 macOS용 브리지를 설치하고 로컬 앱 통신을 허용한 뒤 에이전트의 연결 코드를 확인하면 해당 에이전트가 연결된 플로우 이름, 선택 단계, 단계 이름·유형·번호·분기·상위 관계, 임시 참조와 리비전을 요청할 수 있습니다. 구조 조회에는 다이어그램의 모든 단계가 포함될 수 있습니다. 이름에도 기밀 정보가 들어갈 수 있습니다. 에이전트는 필드 정보, 선택지, 참조 테이블 이름, 의존 단계와 데이터 필 경로를 요청할 수 있습니다. 주석과 현재 입력값, 대화 기록, 편집기 URL과 로그인 정보는 응답 필드에서 제외합니다. 사용자가 선택한 에이전트는 자체 정책에 따라 응답을 보관하거나 클라우드 모델에 전송할 수 있습니다.

에이전트의 주석 입력, 액션 복제, 단계 일괄 변경과 새 초안 생성 제안은 사이드바에서 건별로 승인합니다. Studio는 승인한 Flow 이름, 애플리케이션, 우선순위 조건과 로그 문구 등을 처리하고 일부 변경만 저장할 수도 있습니다. 다른 Flow로 이동하면 연결이 종료됩니다. 연결 중에 에이전트는 제안 상태와 사용자가 주석 문구를 수정했는지 확인할 수 있습니다. Floky는 제안 정보를 메모리에 보관하고, 입력 본문은 상태 응답에 포함하지 않습니다. 액션 복제 시 원본 입력값도 ServiceNow 안에서 복사될 수 있습니다.

### 보관, 공유 및 삭제

**선택 기능인 관리자 SDK QA**에서 SDK Log 버튼 또는 `/sdk` 명령을 사용하면 로컬 전용 Helper가 개발 PDI에서 본인의 계정 ID와 활성 admin 역할, 저장된 Flow, 액션 정의, 소유권 및 업데이트 기록을 확인합니다. OAuth 일회용 코드는 전용 입력란을 통해 로컬 SDK로 전달합니다. 인증 정보는 별도 로컬 저장소에 보관하며 SDK 연결 해제로 로컬 별칭을 제거합니다. 이 명령은 AI에 Flow 데이터를 보내지 않습니다. 저장에는 별도 승인 버튼을 사용합니다. 정상 완료, 만료, 취소 시 임시 패키지를 정리합니다. 결과를 확인할 때까지 식별자, 세트 이름과 해시를 포함한 미확정 작업 기록을 남깁니다. 프로세스 강제 종료 시 임시 파일이 남을 수 있습니다.

색상 설정, 단축키, 레이아웃과 창 위치는 변경하거나 삭제할 때까지 Chrome 프로필의 로컬 확장 프로그램 저장소에 보관합니다. 패널을 연결하기 위한 탭과 편집기 식별자는 Chrome 세션 저장소에 보관합니다. 사이드 패널은 탭과 편집기 URL을 기준으로 플로우별 최근 대화 항목 최대 60개와 작성 중인 문구를 세션 저장소에 보관합니다. 해당 브라우저 또는 패널 세션이 끝나면 세션 정보가 만료됩니다. 플로우 화면과 조회 결과는 메모리에서 처리하며 Chrome이 정적 이미지를 캐시할 수 있습니다.

Floky는 개발자 운영 데이터 서버, 광고 또는 사용 분석을 사용하지 않습니다. 데이터를 판매하거나 관련 없는 목적으로 전달하지 않으며 신용 평가에 사용하지 않습니다. ServiceNow 요청은 사용자의 인스턴스로 전송합니다. 선택적 로컬 브리지는 요청한 정보를 메모리에서 연결된 에이전트로 전달합니다. **연결 해제**, 패널 닫기 또는 플로우 전환으로 공유를 중지할 수 있습니다. Chrome에 부여한 권한은 남을 수 있으며, 연결을 끊어도 이미 전달된 응답은 에이전트에서 삭제되지 않습니다. 브리지는 [별도로 설치하고 제거](mcp/README.md)합니다. Chrome API에서 받은 정보는 제한적 사용 요건을 포함한 [Chrome 웹스토어 사용자 데이터 정책](https://developer.chrome.com/docs/webstore/program-policies/user-data)에 따라 사용합니다.

× 버튼으로 Floky를 끌 수 있습니다. 임시 정보를 지우려면 패널과 브라우저 세션을 종료하세요. 확장 프로그램을 삭제하면 로컬 설정이 삭제됩니다. ServiceNow에 저장된 레코드와 변경 사항은 유지됩니다. 해당 데이터에 관한 문의는 인스턴스 관리자에게 해 주세요.

개인정보 관련 문의는 [Floky 이슈](https://github.com/Ethan-MZC/Floky/issues)를 이용해 주세요. 공개 게시판이므로 인증 정보, 인스턴스 URL, 개인 정보와 워크플로 데이터는 올리지 마세요.
