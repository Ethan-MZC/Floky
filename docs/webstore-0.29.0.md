# Floky 0.29.0 웹스토어 제출 점검

**GitHub 릴리스와 Chrome 웹스토어 심사는 별개다.** [릴리스 작업](../.github/workflows/release.yml)은 main에 extension/manifest.json 변경이 들어오면 검증 후 GitHub Release와 Helper ZIP을 게시할 수 있다. 저장소 변수 `CWS_AUTO_SUBMIT`이 `true`인 경우 스토어 대기열에도 등록된다. 이번 조회에서는 변수가 없었다. 아래 항목을 마친 뒤에만 자동 제출을 활성화한다. [배포 절차](release.md)

## 제출 전 확인할 사항

- [ ] **공개 설명과 이미지 갱신** · 검토한 [스토어 0.27.1](https://chromewebstore.google.com/detail/floky/ogljnkolphdcilkeobpoenljhgiebjbb)은 로컬 채팅과 외부 AI 전송이 없다는 설명을 포함한다. 0.29.0에는 선택형 AI 전송과 MCP가 있다. 아래 문안으로 각 언어의 설명을 맞추고 구버전 채팅 화면을 교체한다. [정확한 표시와 공개 의무](https://developer.chrome.com/docs/webstore/program-policies/policies)
- [ ] **개인정보** · 병합 뒤 [공개 방침](https://github.com/Ethan-MZC/Floky/blob/main/PRIVACY.md)이 0.29.0이며 로그인 없이 열리는지 확인한다. 대시보드의 URL, 홈페이지 링크, Limited Use 준수 문구와 실제 데이터 사용 신고를 함께 대조한다. 웹사이트 콘텐츠, 개인 식별 정보, 인증 정보, 개인 커뮤니케이션, URL 및 사용자 활동 등 실제로 처리하는 분류를 검토한다. 외부 MCP는 이름과 필드 메타데이터까지 읽을 수 있다. 생성용 데이터의 범위와 구분한다. [사용자 데이터 FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [ ] **AI 데이터의 2차 사용** · 원문을 제외한 구조와 경로도 업무 데이터다. 제공자별 보관, 목적 외 사용, 사람의 열람과 학습 조건을 확인한다. 특히 [Gemini 무료 서비스](https://ai.google.dev/gemini-api/terms#unpaid-services)는 결제 상태와 지역에 따라 제품 개선과 검토에 이용할 수 있다. 사용자 지정 서버, 로컬 서버의 외부 중계와 외부 MCP 에이전트도 확인한다. UI 안내만으로 제공자의 데이터 처리를 보장할 수 없다. 적합성을 확인할 수 없는 구성은 스토어판에서 제한한 뒤 제출한다.
- [ ] **Helper 배포** · GitHub Release에서 해당 버전의 Windows x64, Mac Intel, Mac Apple Silicon ZIP 및 SHA-256이 실제로 열리는지 검사한다. 사용자별로 별도 설치되며 개발용 Helper는 서명되지 않았다. OS 차단 우회를 안내하지 않는다. 설치 프로그램은 MCP와 SDK를 등록하며 Codex CLI 추가 다운로드 여부를 별도로 묻는다. 등록 대상은 사용자가 입력한 확장 ID 하나다. [설치와 제거](../mcp/README.md) · [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
- [ ] **심사 재현** · [테스트 안내 탭](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions)에 비민감 테스트 인스턴스, 접근 절차, 지원 플랫폼, Helper 원본과 설치·제거 방법을 제공한다. 공개 설명에 인증 정보나 실제 업무 데이터를 넣지 않는다.
- [ ] **MV3 검토** · [맵 응답 검증](../extension/verification-contract.js)은 구조와 근거 번호를 확인한다. 응답을 브라우저 코드로 실행하지 않는다. 외부 MCP의 일괄 변경과 스크립트 제안은 별도로 검토한다. 확장에 포함된 동작 목록, 입력 검사, 사용자 미리보기와 승인 범위를 심사자가 확인할 수 있게 한다. 승인만으로 외부 명령 해석 제한이 면제되지는 않는다. [Manifest V3 요건](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)

## 스토어 설명 초안

### 한국어

Floky는 ServiceNow Workflow Studio의 Flow를 검토하고 편집하는 도구입니다. 지원되는 인스턴스에서 Flow를 열고 Floky를 클릭하세요. 단계와 필드를 찾고, 저장된 Flow의 분기를 따라 대표 경로를 재생하고, 조건과 필드 경고를 확인할 수 있습니다. 재생은 실제 업무를 실행하지 않습니다.

기본 검증에는 AI와 Helper가 필요 없습니다. 검증은 현재 ServiceNow 세션으로 저장된 정의와 필드 정보를 조회합니다. 선택 기능인 그룹과 경로 이름 생성을 요청하면 전체 단계 구조, 표준 액션·필드와 일부 조건값, 경고 여부 및 대표 경로를 선택한 AI로 보냅니다. 직접 API 연결에 키와 요금이 필요할 수 있습니다. 조직에서 허용한 서비스만 사용하세요.

Codex, 외부 MCP 앱 연결 및 관리자용 SDK 기능에는 별도 설치하는 무료 Floky Helper가 필요합니다. Windows x64와 macOS Intel·Apple Silicon을 지원합니다. 페어링한 외부 앱은 Flow 이름과 단계 및 필드 정보를 요청하고 클라우드로 보낼 수 있습니다. 변경 제안은 사이드바에서 승인합니다. 관리자 SDK는 허용된 개발 인스턴스에서만 사용하세요.

### English

Review and edit ServiceNow Flows in Workflow Studio. Open a Flow on a supported instance and click Floky. Find steps and fields, follow branches, play representative paths and inspect condition and field warnings. Playback does not run the Flow.

Base checks use your current ServiceNow session to read saved definitions and field metadata. They work without AI or a Helper. Optional naming sends the full step structure, standard actions and fields, selected condition values, warning flags and representative paths to the AI you select. Direct API connections may require a key and incur charges. Use only approved services.

Codex, external MCP apps and the admin SDK require a separate Floky Helper installation for Windows x64 or macOS on Intel or Apple Silicon. Paired agents can request Flow names, steps and field information and forward them to cloud services. Review proposed edits in the sidebar before approval. Use the admin SDK only on an authorized development instance.

## 권한과 심사 동선

| 권한 | 제출 시 설명할 사용 목적 |
| --- | --- |
| activeTab, scripting | 사용자가 실행한 탭의 지원되는 Studio 편집기에서 단계와 필드를 읽고 선택한 동작을 수행한다. |
| storage, sidePanel | 로컬 설정과 세션별 편집기 연결을 유지하고 Chrome 사이드 패널에 지도와 검증 결과를 표시한다. |
| 선택 nativeMessaging | 사용자가 연결한 Codex, MCP 또는 SDK를 로컬 Helper와 통신시킨다. |
| 선택 HTTPS 호스트 | 사전 지정 API와 사용자가 지정한 OpenAI 호환 서버를 지원한다. 요청 시 선택한 호스트만 권한을 요청한다. |
| 선택 localhost, 127.0.0.1 | 사용자가 지정한 로컬 모델 서버에 연결한다. |

1. 일반 탭에서 Floky를 열어 PDI 안내를 확인한다. HTTPS service-now.com 테스트 인스턴스에서 저장된 분기 Flow를 열고 Floky를 다시 실행한다.
2. 검증을 연다. AI를 연결하지 않은 상태에서 단계 이동, 경로 재생 및 가능한 필드 검사를 확인한다.
3. 연결 패널에서 제공자와 모델을 선택한다. 목록 조회 및 연결 테스트에는 Flow가 포함되지 않는다. 검증 지도에서 전송 대상을 확인한 뒤 이름 생성을 누른다. AI 전환 시 이전 결과와 연결이 사라지는지 확인한다.
4. Helper는 별도로 테스트한다. MCP를 선택하고 외부 앱의 페어링 코드를 확인한 뒤 읽기 범위를 확인한다. 변경 제안을 취소하여 Studio에 반영되지 않는지 확인한다.
