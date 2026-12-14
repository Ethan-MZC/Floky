# Floky Admin QA · 기존 Global Log 수정

개발 인스턴스의 `admin` 사용자용 첫 빌드다. 유효한 변경 한 건을 검토하고 비활성 상태로 저장하는 경로를 제공한다. 저장 버튼을 누르면 실제 개발 PDI의 Flow와 선택한 Update Set에 반영된다.

## 설치와 사용

1. Chrome에서 `Floky-Admin-QA-0.28.1.zip`을 풀고 `chrome://extensions`의 개발자 모드에서 압축을 푼 폴더를 로드한다. 시험할 때는 같은 탭에서 Floky 확장 두 개를 동시에 작동시키지 않는다. 확장 ID 32자를 복사한다.
2. Apple Silicon Mac에서는 `Floky-Admin-Helper-Mac-Apple-Silicon.zip`을 풀고 `Install.command`를 실행한다. 확장 ID와 등록 경로를 확인한다. 이 개발 패키지는 서명되지 않았다. OS의 설치 제한을 유지한다.
3. 개발 PDI에서 기존 Global 초안을 열고 편집 중인 단계가 없는지 확인한다. **Inactive / Status: Draft**가 표시돼야 한다. 이 빌드는 영어 Studio 상태 표시를 읽는다. 한국어와 영어는 Floky 패널 언어다.
4. Floky 사이드바 → 채팅 → **SDK · Log 수정**을 누른다. 또는 `/sdk QA 문구 수정`을 입력하면 수정할 수 있는 Log가 한 개일 때 해당 문구가 미리 입력된다. 이 명령은 채팅 모델로 전송되지 않는다.
5. 처음에는 Chrome의 로컬 프로그램 연결 권한과 ServiceNow OAuth 승인이 필요하다. 현재 탭과 동일한 계정으로 인증하고 일회용 코드를 사이드바의 전용 입력란에 붙여 넣는다. 코드, 비밀번호 및 토큰을 채팅으로 보내지 않는다.
6. 기존 Log와 진행 중인 Global Update Set을 선택하고 **변경 검토**를 누른다. 검토 화면까지는 인스턴스에 Flow 변경을 쓰지 않는다. 문구와 세트를 대조하고 **비활성 초안 저장**을 한 번 누른다. 창을 닫거나 수정하면 기존 제안은 재사용되지 않는다.
7. 서버와 세트가 일치한다는 결과를 확인한 뒤 Studio를 새로고침한다. 오래된 편집기에서 저장을 이어가지 않는다. 실제 실행, 활성화, 메일 발송 기능은 없다.

### 범위와 중단 조건

- `https://dev숫자.service-now.com` 형식의 PDI에서 현재 브라우저와 SDK의 사용자 ID가 같고 활성 admin 역할을 확인할 수 있어야 한다. 이 버전은 보관한 PDI 표본에 맞춰 Global, Draft, Inactive, Run as user, 소유권 이전 기록이 없는 대상만 받는다.
- Global Log의 일반 문자열을 바꾼다. 맨 뒤에 있는 Incident 번호 또는 간단한 설명 Data Pill 한 개는 고정한다. 다른 참조·스크립트·지원하지 않는 레코드 형식은 차단할 수 있다. 여러 Log 중 지원하지 않는 입력이 섞여 있으면 전체 검토를 중단한다.
- 선택 단계의 메시지 외에는 삭제 지시를 포함하지 않고 기존 Flow의 본체와 해당 Log 두 레코드만 패키지에 담는다. 원본, 대상, 선택 세트, 파일과 사용자 역할을 다시 검사한다. 승인 유효기간은 10분이다.
- 중단이나 단절 후 같은 Flow에서 SDK 패널을 열면 이전 결과를 조회한다. `결과 미확인` 또는 `일부 결과 불일치`가 지속되면 재설치하지 않고 관리자와 원본, 현재 서버 정의, 세트 항목을 대조한다. 자동 잠금 해제나 자동 원복은 제공하지 않는다.
- SDK 연결 해제는 Floky의 해당 계정용 로컬 별칭을 제거한다. 서버에서의 OAuth 권한 철회는 별도다. 설치 프로그램은 `com.floky.sdk`만 등록한다. 제거 시 연결 해제 후 Chrome NativeMessagingHosts에서 이 설치 경로를 가리키는 `com.floky.sdk.json`만 제거한다. 기존 Codex와 MCP는 별도다.
- 일반 자연어 명령과 다른 편집은 기존 Studio 경로를 유지한다. 신규 Flow, 액션 추가, 조건 편집 및 임의 Data Pill 수정은 이번 UI에 포함되지 않는다.

## 개발과 검증

```sh
npm ci --prefix mcp/sdk --ignore-scripts
node --test mcp/sdk/log.test.mjs
node sdk-panel.test.cjs
python3 scripts/release.py admin-qa
python3 scripts/package_helper.py --admin-sdk --target darwin-arm64
```

패널 시험은 기존 저장소의 Playwright 설정을 사용한다. Helper는 대상 OS와 아키텍처에서 빌드한다. `setup.mjs --check`는 임시 폴더에서 모듈을 로드하고 사용자 Chrome에는 등록하지 않는다. 시험 ZIP과 SHA-256은 `dist/`에 생성된다.

**검증 경계** · 서버에서 미리 내려받은 기존 초안과 SDK 생성 초안 두 표본으로 동봉 SDK 빌드를 확인했다. 실제 역할 판정·저장·충돌 처리는 새 제품 코드에서 모의 시험했다. 이전 PDI 실험과 설치된 제품 전체의 실서버 승인 시험을 구분한다. 새 설치본의 실계정 OAuth와 저장 왕복, Windows 및 Intel Mac은 미검증이다.
