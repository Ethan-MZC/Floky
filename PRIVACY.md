# Floky privacy policy

Updated December 13, 2026 · Floky 0.27.1 · [한국어](#한국어)

Floky helps you navigate and edit flows in ServiceNow Workflow Studio. It starts when you click the extension or use its activation shortcut. It checks the active tab’s URL for a supported HTTPS service-now.com instance. While enabled, it follows the active editor within that tab.

## What Floky uses

- **Workflow content.** To show the diagram, search fields and help you edit, Floky reads the editor URL, flow and step identifiers, labels, annotations, inputs, field values, conditions, data pill references and icons. These can include personal or confidential information. Floky processes your selections, keyboard commands and searches in the active editor. It does not keep a keystroke log.
- **ServiceNow requests.** Floky reads saved Subflow definitions and step icons from your current instance. When multiple visible assignees have the same name, it uses their displayed names, record IDs and usernames. If a username is missing, it can request it by ID from the same instance. These read requests use your existing ServiceNow session and permissions. For Subflow requests, the page can supply its session token to that same instance. Floky does not save the token or passwords as extension settings. Commands that edit a flow operate through Studio’s controls. Your instance handles changes and its own records under your organization’s policies.
- **Local chat.** Floky answers questions about the current diagram on your device. Questions, replies and drafts can contain workflow details. They are not sent to a chatbot service. Avoid entering secrets.

## Storage, sharing and controls

Chrome stores palettes, keyboard shortcuts, layout and window positions in the local extension profile until changed or removed. Tab and editor identifiers are kept in Chrome session storage for panel routing. The side panel uses session storage keyed by tab and editor URL for the draft and up to 60 recent chat entries per flow. Session information expires with the corresponding browser or panel session. Workflow views and lookup results are processed in memory. Chrome may cache static images.

Floky has no developer-operated data server, advertising, analytics or external AI service. It does not sell data, transfer it for unrelated purposes or use it for credit decisions. Requests described above go to your own ServiceNow instance. Floky’s use of information received from Chrome APIs follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data), including its Limited Use requirements.

Use the × control to turn off Floky. End the panel and browser sessions to clear temporary state. Removing the extension clears its local settings. This does not delete records or changes in ServiceNow. Contact your instance administrator about those records.

For privacy questions, contact the publisher through [Floky issues](https://github.com/Ethan-MZC/Floky/issues). Issues are public. Please omit credentials, instance URLs, personal information and workflow data.

## 한국어

Floky는 ServiceNow Workflow Studio에서 플로우를 탐색하고 편집하는 확장 프로그램입니다. 아이콘을 누르거나 실행 단축키를 사용하면 현재 탭의 URL이 지원되는 HTTPS service-now.com 인스턴스인지 확인합니다. 실행 중에는 같은 탭 안에서 활성 편집기를 따라갑니다.

### 처리하는 정보와 목적

- **워크플로 콘텐츠** — 다이어그램 표시, 필드 검색과 편집을 위해 편집기 URL, 플로우와 단계 식별자, 이름, 주석, 입력값, 조건, 데이터 필 참조와 아이콘을 읽습니다. 여기에 개인 정보나 업무 기밀이 포함될 수 있습니다. 활성 편집기에서 선택, 단축키와 검색어를 처리하며 키 입력 기록을 남기지 않습니다.
- **ServiceNow 요청** — 현재 인스턴스에서 저장된 Subflow 정의와 단계 아이콘을 읽습니다. 담당자 목록에 동명이인이 있으면 표시 이름, 레코드 ID와 사용자명을 이용해 구별합니다. 사용자명이 없으면 같은 인스턴스에 ID로 조회할 수 있습니다. 조회에는 기존 로그인 세션과 권한을 사용합니다. Subflow 조회 시 페이지의 세션 토큰을 같은 인스턴스로 보낼 수 있습니다. 토큰이나 비밀번호를 확장 프로그램 설정으로 저장하지 않습니다. 편집 명령은 Studio의 화면 요소를 통해 수행하며 변경 사항과 레코드는 조직의 정책에 따라 해당 인스턴스에서 관리합니다.
- **로컬 채팅** — 현재 다이어그램에 관한 질문을 기기에서 처리합니다. 질문, 답변, 작성 중인 문구에는 업무 정보가 포함될 수 있습니다. 외부 챗봇에 전송하지 않습니다. 비밀 정보는 입력하지 마세요.

### 보관, 공유 및 삭제

색상 설정, 단축키, 레이아웃과 창 위치는 변경하거나 삭제할 때까지 Chrome 프로필의 로컬 확장 프로그램 저장소에 보관합니다. 패널을 연결하기 위한 탭과 편집기 식별자는 Chrome 세션 저장소에 보관합니다. 사이드 패널은 탭과 편집기 URL을 기준으로 플로우별 최근 대화 항목 최대 60개와 작성 중인 문구를 세션 저장소에 보관합니다. 해당 브라우저 또는 패널 세션이 끝나면 세션 정보가 만료됩니다. 플로우 화면과 조회 결과는 메모리에서 처리하며 Chrome이 정적 이미지를 캐시할 수 있습니다.

Floky는 개발자 운영 데이터 서버, 광고, 사용 분석 또는 외부 AI 서비스를 사용하지 않습니다. 데이터를 판매하거나 관련 없는 목적으로 전달하지 않으며 신용 평가에 사용하지 않습니다. 위에서 설명한 요청은 사용자의 ServiceNow 인스턴스로 전송합니다. Chrome API에서 받은 정보는 제한적 사용 요건을 포함한 [Chrome 웹스토어 사용자 데이터 정책](https://developer.chrome.com/docs/webstore/program-policies/user-data)에 따라 사용합니다.

× 버튼으로 Floky를 끌 수 있습니다. 임시 정보를 지우려면 패널과 브라우저 세션을 종료하세요. 확장 프로그램을 삭제하면 로컬 설정이 삭제됩니다. ServiceNow에 저장된 레코드와 변경 사항은 유지됩니다. 해당 데이터에 관한 문의는 인스턴스 관리자에게 해 주세요.

개인정보 관련 문의는 [Floky 이슈](https://github.com/Ethan-MZC/Floky/issues)를 이용해 주세요. 공개 게시판이므로 인증 정보, 인스턴스 URL, 개인 정보와 워크플로 데이터는 올리지 마세요.
