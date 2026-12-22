# Floky Admin QA · 빈 Global 초안 구성과 기존 Log 수정

개발 인스턴스의 `admin` 사용자용 첫 빌드다. 유효한 변경 한 건을 검토하고 비활성 상태로 저장하는 경로를 제공한다. 저장 버튼을 누르면 실제 개발 PDI의 Flow와 선택한 Update Set에 반영된다.

## 설치와 사용

1. Chrome에서 `Floky-Admin-QA-0.28.1.zip`을 풀고 `chrome://extensions`의 개발자 모드에서 압축을 푼 폴더를 로드한다. 시험할 때는 같은 탭에서 Floky 확장 두 개를 동시에 작동시키지 않는다. 확장 ID 32자를 복사한다.
2. **채팅 → 설치 안내**에서 추천된 [통합 Helper](../mcp/README.md#새-컴퓨터에-설치)를 받는다. Windows x64는 `Install.cmd`, Mac Apple Silicon·Intel은 `Install.command`를 실행한다. 확장 ID와 등록 경로를 확인한다. 이 개발 패키지는 서명되지 않았다. OS의 설치 제한을 유지한다.
3. 개발 PDI에서 기존 Global 초안을 열고 편집 중인 단계가 없는지 확인한다. **Inactive / Status: Draft**가 표시돼야 한다. 이 빌드는 영어 Studio 상태 표시를 읽는다. 한국어와 영어는 Floky 패널 언어다.
4. **빈 초안**에서 Floky 채팅을 열고 통합 Helper의 Codex를 연결한다. 액션과 필드 검색을 허용하고 아래처럼 요청한다. 기존 Log 문구만 수정하려면 `/sdk QA 문구 수정`을 입력한다. 이 명령은 모델로 전송되지 않는다.

   > 새 장애가 등록되면 같은 신고자의 다른 활성 장애 중 가장 최근 건을 찾아 담당자 이메일이 있을 때만 그 담당자에게 제목 QA 1214로 메일을 보내는 Flow를 만들어 줘.

5. 처음에는 Chrome의 로컬 프로그램 연결 권한과 ServiceNow OAuth 승인이 필요하다. 현재 탭과 동일한 계정으로 인증하고 일회용 코드를 사이드바의 전용 입력란에 붙여 넣는다. 코드, 비밀번호 및 토큰을 채팅으로 보내지 않는다.
6. 현재 Chrome 세션에서 선택한 Update Set이 진행 중인 Global 세트라면 바로 검증한다. 검토 카드에서 **세트 변경**을 누르면 직접 바꿀 수 있다. 현재 세트를 사용할 수 없으면 목록에서 고르거나 ServiceNow에서 바꾼 뒤 **ServiceNow 선택 다시 확인**을 누른다. 기존 Log 편집 시에는 대상 Log도 선택하고 **변경 검토**를 누른다. 변경안과 세트를 대조하고 **비활성 초안 저장**을 한 번 누른다.
7. 서버와 세트에 저장된 내용이 일치하면 현재 Studio 탭의 Flow 편집 화면이 자동으로 새로고침된다. 같은 Flow와 계정이 확인되면 열린 채팅에서 바로 이어서 질문할 수 있다. 저장 중 편집을 시작했거나 화면 상태를 확인할 수 없으면 자동으로 새로고침하지 않는다. 이때는 편집 중인 내용을 확인하고 직접 새로고침한다. 활성화, 실행, 메일 발송은 하지 않는다.

### 범위와 중단 조건

- `https://dev숫자.service-now.com` 형식의 PDI에서 현재 브라우저와 SDK의 사용자 ID가 같고 활성 admin 역할을 확인할 수 있어야 한다. 이 버전은 보관한 PDI 표본에 맞춰 Global, Draft, Inactive, Run as user, 소유권 이전 기록이 없는 대상만 받는다.
- Global Log의 일반 문자열을 바꾼다. 맨 뒤에 있는 Incident 번호 또는 간단한 설명 Data Pill 한 개는 고정한다. 다른 참조·스크립트·지원하지 않는 레코드 형식은 차단할 수 있다. 여러 Log 중 지원하지 않는 입력이 섞여 있으면 전체 검토를 중단한다.
- 패키지는 기존 Flow와 생성한 단계 또는 변경한 Log만 포함한다. 삭제 지시를 제외하고 원본, 대상, 선택 세트, 파일과 사용자 역할을 다시 검사한다. 채팅 검토는 5분, Helper 내부 승인안은 최대 10분간 유효하다.
- 중단이나 단절 후 같은 Flow에서 SDK 패널을 열면 이전 결과를 조회한다. `결과 미확인` 또는 `일부 결과 불일치`가 지속되면 재설치하지 않고 관리자와 원본, 현재 서버 정의, 세트 항목을 대조한다. 자동 잠금 해제나 자동 원복은 제공하지 않는다.
- SDK 연결 해제는 Floky의 해당 계정용 로컬 별칭을 제거한다. 서버에서의 OAuth 권한 철회는 별도다. 통합 설치에서는 MCP와 SDK, Codex 선택 시 Codex까지 각자 Chrome 포트에 등록한다. [제거 안내](../mcp/README.md#문제-해결과-제거)를 참고한다.
- 빈 초안에서는 Incident Created 단독, 우선순위 If와 Log, 최신 장애의 기존 담당자에게 보내는 이메일을 지원한다. 이메일은 신고자가 있는 새 장애에서 시작하며 같은 번호를 제외한다. 조회 오류 시에도 다음 조건을 검사하고, 결과 또는 담당자 이메일이 없으면 건너뛴다. 메일 제목만 입력받는다.
- 개발 PDI의 빈 초안 채팅에서는 미지원 변경을 Studio 자동 입력으로 전환하지 않는다. 별도 Flow 레코드 생성은 이 경로에 포함되지 않는다. 이미 단계가 있는 초안의 일반 편집과 외부 MCP는 기존 경로를 유지한다.

## 개발과 검증

```sh
npm ci --prefix mcp --ignore-scripts
npm ci --prefix mcp/sdk --ignore-scripts --include=optional
node --test mcp/sdk/*.test.mjs
node tests/sdk-chat.test.cjs
node tests/sdk-panel.test.cjs
python3 scripts/release.py admin-qa
python3 scripts/package_helper.py --target darwin-arm64
```

패널 시험은 기존 저장소의 Playwright 설정을 사용한다. Helper는 대상 OS와 아키텍처에서 빌드한다. `setup.mjs --check`는 임시 폴더에서 모듈을 로드하고 사용자 Chrome에는 등록하지 않는다. 시험 ZIP과 SHA-256은 `dist/`에 생성된다.

**검증 경계** · 개발 PDI에서 사용자가 승인한 장애 알림의 서버 XML과 QA 세트 XML이 일치했고 Studio의 새 탭에서 트리거와 세 단계가 표시됐다. 현재 세트 조회는 PDI에서 확인했다. 자동 선택과 예외 처리는 모의 브라우저에서 시험했다. 통합 Helper의 기종별 시험 범위는 [로드맵](../ROADMAP.md)에 기록한다.
