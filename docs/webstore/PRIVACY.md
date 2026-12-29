# Floky privacy policy · Chrome Web Store edition

Versions 0.29.0 and 0.30.0 · [한국어](#한국어) · [Separate GitHub edition](../../PRIVACY.md)

Floky helps you inspect and edit Flows in ServiceNow Workflow Studio. This policy applies to the local review edition. It has no AI provider, native Helper, external agent connection, advertising, tracking or developer-operated data service.

## What happens when you use Floky

- **Bottleneck access in 0.30.0.** When you open Bottleneck, Floky asks the current ServiceNow instance for your signed-in user ID and checks for an active `admin` role. It repeats this check before reading case records and before showing results. If it cannot confirm access, it clears the analysis and locks the panel. Version 0.29.0 does not include Bottleneck.

- **Bottleneck.** Analyze sends the selected lookup to the current ServiceNow instance. The browser processes aggregate counts, trigger table names, priorities, snapshot identifiers, context times and runtime values, record numbers, states, reference links, catalog and flow links, saved action definitions, task descriptions, request and task identifiers, status and assignment changes, group names and SLA data. Detailed analysis can read existing group duration and empty-assignee metrics, group references, audit settings, dictionary overrides, update numbers and timestamps. When checking other updates for missing sequence numbers, it excludes the old and new values. The panel receives field coverage flags, timing evidence and vacancy intervals. For observed approval requests, the reader checks linked approval references, creation times and state changes. It does not request approver identities or comments. Inspecting runs separately reads execution reports, which may contain inputs and outputs. Descriptions, raw definitions and reports stay out of the sidebar results. Individual assignee IDs are replaced with temporary labels. Results remain in memory during analysis, its diagram and a local Verify handoff. Verify shows a check suggestion without automatically submitting a prompt. Closing the analysis, clearing the overlay or changing flows discards them. This feature does not send case data to AI, MCP or the Helper.

- **Open Floky.** A toolbar click or shortcut lets the extension check the active tab URL for a supported HTTPS ServiceNow instance. In that tab it follows the selected editor and uses the editor address, Flow and step identifiers, names, annotations, actions, conditions, input values, data references and icons to show the diagram and navigate to a step. Searches and keyboard actions control Studio. Floky does not keep a browsing history or keystroke log.
- **Verify.** The extension uses your existing session and access rights to read the saved Flow, related definitions, account identifier, selected field and table metadata, referenced groups and supported properties from the same instance. It may briefly open read-only cards to compare visible conditions and warnings. It uses temporary fingerprints to detect changes in the account or saved data. The browser calculates groups, warnings and representative paths. Playback does not execute the Flow.
- **Look up examples or test runs.** Only when requested, Floky can read an Incident you specify or up to five sample records, recent execution metadata and a selected run. These records, labels, workflow inputs and messages may contain names, usernames, addresses, personal communications or confidential business data. The review uses relevant facts such as priority, recipient availability, step state, approval and timing.
- **Edit.** Selecting an edit in Studio can change your organization's records. Your ServiceNow instance controls access, saving, auditing and retention. For authenticated requests, Floky can use session credentials and a page-provided token with that same instance. Floky does not store your password or session tokens in extension settings.

## Sharing and retention

Processing runs in your browser. Floky communicates with your own ServiceNow instance for the functions above. It does not send workflow content to the publisher, an AI provider or another third party. Opening an external documentation link visits that website under its own policies. Floky does not sell data, use it for advertising or credit decisions, or allow the publisher to read workflow content.

Chrome stores appearance, shortcut and layout preferences locally until changed or removed. Session storage holds tab and editor identifiers for panel routing. Review data and lookup results are held in memory. Chrome may cache static images. Close the panel or turn Floky off to stop reviewing, end the browser session to clear temporary browser state, or uninstall to remove extension settings. Contact your administrator to manage ServiceNow records.

Floky's use of information received through Chrome APIs follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements.

For privacy questions, contact the publisher through [Floky issues](https://github.com/Ethan-MZC/Floky/issues). Issues are public. Omit personal information, credentials, instance URLs and workflow content.

## 한국어

이 방침은 Chrome 웹스토어의 로컬 검증판 0.29.0과 0.30.0에 적용됩니다. AI, 네이티브 Helper, 외부 에이전트 연결, 광고, 추적 및 개발자 운영 데이터 서버가 없습니다.

**0.30.0의 병목 분석 접근 확인** · 병목 분석을 열면 현재 ServiceNow 인스턴스에서 로그인한 사용자의 ID와 활성 `admin` 역할을 확인합니다. 업무 기록을 읽기 전과 결과를 표시하기 전에도 다시 확인합니다. 권한을 확인할 수 없으면 분석 결과를 지우고 병목 분석 화면을 잠급니다. 0.29.0에는 병목 분석 기능이 없습니다.

**병목 분석** · 분석을 누르면 현재 인스턴스에서 지정한 범위의 트리거 테이블명, 품목 연결, 우선순위, 버전 식별자, 실행 시각과 런타임 값, 요청·작업 식별자, 그룹 이름, 상태·배정 이력과 SLA 정보를 조회합니다. 상세 분석에서는 그룹 체류·개인 미배정 측정 기록과 필드별 감사 설정, 수정 순번 및 시각을 확인합니다. 누락된 수정 순번을 대조할 때 다른 필드의 변경 전후 값은 요청하지 않습니다. 승인 요청 이력이 있으면 연결된 승인 기록의 참조, 생성 시각과 상태 변경을 대조합니다. 승인자 정보와 의견은 요청하지 않습니다. 사용자 ID는 사이드바 분석 전에 임시 기호로 바꿉니다. Verify로 이동하면 점검 안내를 표시하며 업무 데이터를 AI로 자동 전송하지 않습니다. 분석을 닫거나 Flow를 바꾸면 결과를 지웁니다.

- **실행과 탐색** · 아이콘이나 단축키로 실행하면 현재 탭의 URL로 지원되는 HTTPS ServiceNow 인스턴스인지 확인합니다. 해당 탭의 편집기에서 Flow와 단계 식별자, 명칭, 주석, 조건, 입력값, 데이터 참조와 아이콘을 읽어 다이어그램과 단계 이동에 사용합니다. 검색과 키보드 조작은 Studio 제어에 사용하며 방문 기록이나 키 입력 로그를 보관하지 않습니다.
- **검증** · 현재 세션과 권한으로 같은 인스턴스의 저장된 Flow, 관련 정의, 계정 식별자, 필드와 테이블 정보, 참조 그룹 및 지원되는 속성을 조회합니다. 조건과 경고를 확인할 때 읽기 전용 카드를 잠시 열 수 있습니다. 계정이나 저장본의 변경을 구분하기 위해 임시 지문을 만듭니다. 그룹, 경고와 대표 경로를 브라우저에서 계산합니다. 경로를 재생해도 Flow가 실행되지 않습니다.
- **사례와 실행 조회** · 요청한 경우에만 지정한 장애 한 건 또는 최대 다섯 사례, 최근 실행 정보와 선택한 실행 결과를 조회합니다. 레코드, 단계명, 입력값과 메시지에 성명, 사용자명, 주소, 개인 간 통신 및 기밀 업무 정보가 포함될 수 있습니다. 검증에는 우선순위, 수신자 유무, 단계 상태, 승인과 소요 시간 등을 사용합니다.
- **편집과 인증** · Studio에서 편집하면 조직의 데이터가 변경될 수 있습니다. 접근, 저장, 감사 및 보존은 해당 인스턴스에서 관리합니다. 인증된 요청에 기존 세션과 페이지 토큰을 같은 인스턴스에서만 사용합니다. 비밀번호와 세션 토큰은 확장 설정에 저장하지 않습니다.

**공유와 보관** · 위 기능을 위해 사용자의 ServiceNow 인스턴스와 통신합니다. Flow 내용을 개발자, AI 사업자 또는 그 밖의 외부 업체에 보내지 않습니다. 외부 문서 링크를 직접 열면 해당 사이트 정책이 적용됩니다. 사용자 정보를 판매하거나 광고나 신용 평가에 사용하지 않으며 개발자가 업무 내용을 열람할 수 없습니다.

테마, 단축키와 레이아웃 설정은 변경 또는 삭제할 때까지 Chrome에 로컬로 저장합니다. 탭과 편집기 식별자는 세션 저장소에, 검증 및 조회 결과는 메모리에 보관합니다. Chrome이 정적 이미지를 캐시할 수 있습니다. 패널을 닫거나 확장을 끄면 검토를 종료할 수 있습니다. 브라우저 세션을 끝내 임시 상태를 지우고 확장을 제거해 설정을 삭제할 수 있습니다. ServiceNow 레코드 관리는 조직 관리자에게 문의하세요.

Floky는 Chrome API로 받은 정보를 [Chrome 웹스토어 사용자 데이터 정책](https://developer.chrome.com/docs/webstore/program-policies/policies)의 제한적 사용 요건에 따라 처리합니다. [공개 문의 게시판](https://github.com/Ethan-MZC/Floky/issues)에 개인정보, 인증 정보, 인스턴스 주소나 업무 내용을 올리지 마세요.
