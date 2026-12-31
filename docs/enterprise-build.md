# Floky 사내판 빌드 · Security Check

기존 편집기, Verify, Bottleneck을 함께 사용하려면 [Floky QA 통합판](integrated-qa.md)을 설치한다. 아래 내용은 보안 검사만 제공하는 전용 패키지에 해당한다.

이 패키지는 승인한 Workflow Studio 인스턴스에서 **저장된 Flow의 설계 검사 결과**를 Diagram으로 검토하는 용도다. [사내 배포 설계](enterprise.md)의 A 자체 구축과 B SaaS를 한 번에 설정할 수 있다. 실시간 관제·발신 차단, 일반 편집기, Verify, Bottleneck, AI, Helper, MCP는 이 빌드에 포함하지 않는다.

## 1. 인스턴스와 역할 준비

각 인스턴스에서 [ServiceNow 설치 안내](../enterprise/servicenow/README.md)에 따라 보안 검사 전용 API와 기업 정책을 준비한다. 해당 API가 설치돼 있지 않으면 확장만으로는 판정할 수 없다.

| 화면 | 필요한 서버 역할 | 확인 범위 |
|---|---|---|
| 일반 사용자 | `x_floky.security_user` | 저장본의 단계와 경로별 검사 결과 |
| 보안 관리자 | 위 역할과 사용자에게 직접 부여한 `x_floky.security_reviewer` | 일반 결과와 현재 적용 중인 정책 규칙의 분류별 요약 |
| 민감 정보 설정 | 보안 관리자 역할과 실제 `admin` 권한 | [Application 서버 빌드](../enterprise/servicenow/separated.md#필드-목록과-script-include)에서 `fieldDiscovery`를 켠 경우 이 Flow의 테이블·필드 경로, 출처와 분류 변경안 |
| 정책 적용 | 민감 정보 설정과 같은 권한 | [분할 저장용 속성](../enterprise/servicenow/separated.md#정책-분할-저장)을 준비하고 `fieldWrites`와 [적용 API](../enterprise/servicenow/separated.md#필드-분류-적용-api)를 켜면 변경안 검토 후 이 Flow의 분류를 저장하고 재검사 |

`x_floky`는 고객 앱 범위에 맞게 바꾼다. ServiceNow의 `admin` 역할만으로는 검사할 수 없다. 검토자 역할만으로는 정책을 변경할 수 없다.

위 화면에는 ServiceNow의 `security_admin` 승격이 필요 없다. 설치 담당자는 ACL을 만들거나 수정할 때만 승격하고 작업 직후 해제한다. 실제 Chrome에서 같은 이름의 확장이 두 개면 도구 설명이 **Floky Security Check**인 아이콘을 누른다. [PDI 역할별 사용 절차와 실측](security-pdi-f6.md)을 참고한다.

[이벤트 분석과 결과 조회를 분리](../enterprise/servicenow/separated.md)하면 조회 계정에 `flow_admin`이 필요 없다. 승인한 원본과 하위 정의의 헤더 읽기 권한과 전용 역할을 확인한다. 저장하면 전용 계정이 영향받은 Flow의 단계와 데이터 필을 읽어 다시 분석한다. 정책 변경 시에는 해당 정책을 쓰는 승인 대상 전체를 갱신한다. 화면의 다시 검사는 게시된 결과를 재조회한다.

설치 담당자는 [예제 설정](../scripts/enterprise.example.json)을 저장소 밖에 복사해 필요한 인스턴스만 남긴다. 예제 주소는 빌드 시험용이다. 운영 패키지에 그대로 사용하지 않는다.

| 필드 | 형식 | 예 |
|---|---|---|
| `environment` | 자체 구축은 `A`, ServiceNow SaaS는 `B` | `A` |
| `origin` | 경로와 끝 슬래시가 없는 정확한 HTTPS 출처 | A `https://studio.corp.example:8443` · B `https://example.service-now.com` |
| `endpoint` | 동일 출처의 보안 검사 API 기본 경로 | `/api/x_floky/security_check/security` |

- A는 사내 호스트와 포트를 지정할 수 있다. B는 `.service-now.com`으로 끝나는 개별 테넌트 주소와 기본 HTTPS 포트를 사용한다. 호스트는 소문자로 정리하고 `:443`은 생략한다. 정리 후 같은 출처가 두 번 나오면 빌드가 중단된다.
- 주소에 와일드카드·사용자 정보·경로·쿼리·조각을 넣지 않는다. API 경로는 `/api/<namespace>/<api>/security`로 지정한다. 각 이름은 영문 소문자로 시작해 소문자·숫자·밑줄로 최대 64자까지 쓴다. 내장 `now` 네임스페이스는 허용하지 않는다. Flow ID를 경로에 덧붙이지 않는다.
- 설정은 최상위 `instances` 배열과 위 세 필드로 제한한다. 이 목록은 패키지의 `security-config.js`에 그대로 읽을 수 있는 형태로 들어간다. 비밀값·사용자 이름·업무 데이터는 넣지 않는다. 고객별 설정 파일과 산출물은 해당 조직의 배포 담당자만 관리한다.

## 2. 로컬 빌드와 대조

저장소 루트에서 Python 표준 라이브러리만 사용한다. 예제 빌드는 네트워크에 접속하지 않는다.

```powershell
python scripts/enterprise.py
python -m unittest discover -s scripts -p 'test_*.py'
```

운영 설정은 아래처럼 파일 경로를 지정한다. 빌드마다 같은 출력 경로를 사용하므로 다른 고객의 완료본은 먼저 별도 위치에 보관한다.

```powershell
python scripts/enterprise.py --config C:\Floky\instances.json
Get-FileHash -Algorithm SHA256 dist/floky-enterprise.zip
Get-Content dist/floky-enterprise.zip.sha256
```

확장 패키징에는 Node.js가 필요하지 않다. 고객사 설치용 스크립트 조립과 아래 개발 검증에서는 Node.js를 사용한다.

| 산출물 | 확인 항목 |
|---|---|
| `dist/floky-enterprise/` | 로컬 검증용 압축 해제본. `security-config.js`의 주소와 API 경로를 승인 목록과 대조한다. |
| `dist/floky-enterprise.zip` | 같은 파일을 담은 사내 전달용 ZIP. 기존 GitHub·웹스토어 배포 경로와 분리한다. |
| `dist/floky-enterprise.zip.sha256` | ZIP의 SHA-256과 파일 이름. 전달 후 승인한 빌드의 해시와 비교한다. |

빌드가 실패하면 이전 파일이 남아 있을 수 있다. 성공 메시지와 해시를 확인한 빌드만 사용한다. 출력 폴더에 무관한 파일이나 링크가 있으면 빌드가 중단된다. 설정을 바꾸면 패키지를 다시 생성한다. 이 명령은 설치·서명·게시를 수행하지 않는다.

## 3. 사용자가 보는 동작

1. 등록한 Workflow Studio 탭에서 **Floky** 아이콘을 누르면 현재 탭에 한해 접근 권한을 얻고 사이드 패널이 열린다. 다른 탭이나 다른 출처로 이동한 경우 그 탭에서 다시 연다. 프레임이 여럿이면 현재 Flow ID와 일치하는 편집기 한 개를 확인할 때까지 검사를 보류한다.
2. 패널이 보이는 동안 약 1.5초마다 편집 문서와 저장 신호를 확인한다. 편집기 열기, Flow 전환, 인식한 저장 버튼·Ctrl/Cmd+S 이후 자동 조회한다. 저장 신호 뒤 최소 1.2초를 기다리며, 신호를 놓치거나 서버 반영이 늦는 경우를 위해 마지막 응답에서 약 15초 후에도 재조회한다. 저장 버튼을 누른 사실만으로 저장 성공을 확정하지 않는다. 하단 시각은 응답을 받은 시각이다.
3. **자동 검사** 버튼으로 경로 표시를 접어도 검사는 계속된다. 강조선은 저장본의 연결 관계를 나타낸다. **수정안 보기**는 안내만 제공한다. 실제로 바꾸려면 Studio에서 원하는 항목을 수정하고 저장한다. 분류하지 못한 입력이나 스크립트는 미확인으로 남는다. 판정한 경로가 없더라도 전체 Flow를 안전으로 승인하지 않는다.
4. 보안 관리자는 **검토 목록**에서 허용 경로를 포함한 결과를 선택할 수 있다. **적용 정책**을 열 때 다시 서버 응답을 확인한다. **영향 미리보기**는 해당 규칙을 반대로 적용할 경우 달라질 경로 수와 단계만 계산한다. 현재 응답에서 규칙과 일치하는 경로에 한정하며, 미확인·인증 정보·다른 규칙의 판정에는 영향을 주지 않는다. 정책 초안을 저장하거나 서버로 전송하지 않는다.
5. 탭·편집 문서가 바뀌거나 패널이 숨겨지면 현재 결과를 폐기한다. 검토자 화면을 펼치거나 수동으로 다시 검사하면 직전 정책을 먼저 감추고 서버에서 권한을 확인한다. 검사 중 연속 클릭은 한 번으로 처리한다. 권한 거부·일반 사용자 전환을 확인하는 즉시 기존 검토자 정보를 지운다. 열린 화면은 고객사 세션에 역할 회수가 반영되고 다음 응답이 올 때까지 이전 상태일 수 있다.
6. 최신 결과가 없어 409가 반복될 때는 재조회 간격을 2초에서 최대 15초로 늘린다. 네 번째 연속 응답부터 지연 안내를 표시한다. 새 저장 신호가 오면 대기 간격을 초기화한다. 수동 재조회로도 분석을 예약할 수 없다.

자동 검사와 수동 재검사는 같은 출처의 전용 GET을 사용한다. 기존 세션에서 제공되는 경우 위조 요청 방지용 `g_ck`를 동일 문서에 묶인 요청의 `X-UserToken` 헤더로 일시 전달한다. 토큰과 결과를 저장하거나 로그로 내보내지 않는다. API나 헤더가 없거나 응답 형식이 다르면 검사 불가로 표시한다. 표준 테이블 API나 화면의 입력값을 대체 자료로 읽지 않는다. 이 범위는 전용 빌드에 한정한다. 다른 확장이나 공개판을 같이 설치한 경우 각각의 데이터 접근 범위는 별도다.

기존 검사 GET은 `X-Floky-Fields: 1`을 함께 보낸다. 서버 설정과 권한이 맞으면 **[민감 정보 설정](../enterprise/servicenow/policy.md#flow별-민감-정보-설정)**에서 필드 경로와 Script Include의 클래스·메서드명을 볼 수 있다. 변경안을 검토하고 **정책 적용**을 누르면 `X-UserToken`을 확인한 뒤 같은 출처의 `POST /security/{flow}/fields`에 정책 버전, 게시 토큰, 변경 경로와 새 분류만 보낸다. 쓰기 요청을 자동 재시도하지 않는다. 직접 적용을 제공하지 않는 경우 **JSON 복사**를 선택하면 Flow ID와 바꾼 필드 경로·분류, 다음 정책 버전이 클립보드에 남는다. 승인된 정책 편집 환경에서만 사용한다.

일반 사용자와 보안 관리자 모두 **조회 조건**을 선택하면 출처 → 하위 Flow 인자 → 조회 단계가 강조된다. 파란 조회 조건은 외부 전송 경고 수에 포함하지 않는다. 위반·미확인과 조회 조건이 같은 단계에 있으면 일반 사용자는 먼저 보이는 경고에서 **조회 조건**을 눌러 이동한다. 인증 정보를 조회 조건으로 사용한 경로는 위반으로 유지한다.

### 확장 페이지의 통신 제한

사내판의 `content_security_policy.extension_pages`는 사이드 패널과 백그라운드 서비스 워커에 적용된다. `default-src 'none'`을 기본으로 두고 스크립트·스타일시트·이미지는 패키지 내부에서만 읽는다. 화면은 시스템 글꼴과 패키지 아이콘을 사용한다. `connect-src 'none'`으로 두 실행 환경의 직접적인 `fetch`·WebSocket 연결을 차단한다. 승인한 인스턴스도 여기에 예외로 추가하지 않는다. [Chrome 확장 페이지 보안 정책](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)

Studio 문서에 주입한 콘텐츠 스크립트에는 별도 정책이 적용된다. [Chrome 콘텐츠 스크립트와 실행 환경](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) 따라서 확장 페이지의 CSP만으로 Studio나 다른 확장의 통신까지 차단했다고 볼 수 없다. [검사 API 모듈](../extension/security-reader.js)은 현재 문서의 격리된 실행 환경에서 승인한 출처와 Flow를 확인하고, GET과 선택적 POST에 `mode: 'same-origin'`과 `redirect: 'error'`를 적용한다. 배포 전에는 패널·워커의 직접 요청 차단과 편집기에서의 승인된 요청을 각각 확인한다.

**미확인**은 같은 도착 단계의 여러 사유를 묶어서 센다. 사유 종류와 영향을 받는 단계 수를 표시하고 상세 화면에서 각 원본 판정과 경로를 선택한다. 위반과 미확인이 같은 단계에 함께 있으면 둘 다 유지한다. 조건 열이 없는 V2 정의는 [중첩 입력](../enterprise/servicenow/policy.md#v2-조건과-할당)을 대조한다. 읽기가 거부된 조건은 미확인으로 유지한다.

## 4. 로컬 일괄 검증

Python, Node.js, Playwright와 Chromium이 설치된 개발 환경에서 저장소 루트를 기준으로 실행한다. 필요하면 `FK_PLAYWRIGHT`와 `FK_BROWSER`로 로컬 모듈과 실행 파일 경로를 지정한다. [실행 스크립트](../scripts/security_local.py)는 임시 폴더에서 예제 A·B 및 단일 B 패키지를 빌드한다. 기존 배포본이나 로그인된 Chrome 프로필을 변경하지 않는다.

```powershell
python scripts/security_local.py
```

Node 보안 테스트와 Python 테스트를 실행하고 ZIP의 통신 범위, 한국어·영어 Studio, 조회 조건, 중첩 호출과 역할 회수를 검증한다. 모의 ServiceNow 환경에서는 생성한 변경 감지 규칙에서 게시 작업과 GET까지 연결한다. 브라우저 검증은 예제 요청을 가로채고 모의 응답을 돌려준다. 이 결과만으로 실제 인스턴스의 권한과 외부 통신을 확정할 수 없다.

[OVH HOODI 합성 시험](../tests/security-ovh.test.cjs)은 이전 응답에서 단계 구조와 판정만 사용한다. 조건·할당·액션 입력과 단계별 정의 연결은 가정한 값이다. [전후 비교](../enterprise/analysis/README.md#ovh-hoodi-비교)는 원래 18단계와 반환 경로를 추가한 21단계 두 종류를 구분한다. 일괄 검증은 원래 예시, 조기 종료 없는 반환 예시, [Custom Action 내부 로그 예시](../enterprise/analysis/custom-actions.md)와 [데이터 필 복원 예시](../enterprise/analysis/data-pills.md), [직접 입력과 조건부 로그](../enterprise/analysis/local-analysis.md)를 확장 화면에 재생한다.

```powershell
node scripts/security-ovh-compare.cjs
node scripts/security-ovh-compare.cjs --actions
node scripts/security-ovh-compare.cjs --pills
node scripts/security-ovh-compare.cjs --advanced
node tests/security-pdi-replay.cjs --synthetic-ovh --expect-trace
node tests/security-pdi-replay.cjs --synthetic-return --expect-trace
node tests/security-pdi-replay.cjs --synthetic-action --expect-trace
node tests/security-pdi-replay.cjs --synthetic-pill --expect-trace
node tests/security-pdi-replay.cjs --synthetic-dlp --expect-trace
```

이전 검사의 비식별 결과 두 개가 로컬에 있으면 같은 실행에 역할 대조와 UI 재생을 추가할 수 있다. 이 파일에는 원본 정의가 없어 새 분석기로 재분석할 수 없다. 각 파일은 루트 ID를 숫자 1로 32자리 채운 `{"result": ...}` 형식이어야 한다. 원본 응답, HAR, 인증 정보는 입력하지 않는다.

```powershell
python scripts/security_local.py --offline-pair user.json reviewer.json
```

## 5. 배포 전 확인

1. `manifest.json`의 권한은 `activeTab`, `sidePanel`, `scripting` 세 개다. 상시 호스트 권한, 선택 권한, 웹 페이지에 공개하는 리소스는 없다. 진입점은 `security-worker.js`와 `security-panel.html`이다.
2. 승인한 시험 환경마다 새 비활성 테스트 Flow와 합성 데이터를 준비한다. 해당 Workflow Studio 탭에서 Floky를 연다. 일반 사용자와 검토자에게 각각 허용된 정보만 보이는지 확인한다.
3. 미등록 호스트, 유사 도메인, 다른 포트에서 검사 요청이 발생하지 않는지 확인한다. 승인된 인스턴스에서도 API가 없거나 권한을 잃으면 이전 결과가 남지 않는지 검증한다. 확인 불가를 위반 0건으로 처리하지 않는다.
4. 시험 Flow 이름·인스턴스 버전·빌드 해시·정책 버전·관측 결과를 기록한다. 패키지 단위 테스트가 통과해도 고객 인스턴스의 동작은 별도 검증이 필요하다.

### 다음 PDI 검증에서 함께 확인할 항목

일반 사용자와 검토자 모두 `admin`·`flow_admin` 없이 같은 비활성 Flow의 저장본을 연다. 검토자에게만 `security_reviewer`를 직접 부여한다. 메일 전송이나 업무 실행 없이 합성 표식과 정의만 사용한다.

| 검증 | 통과 기준 |
|---|---|
| 신규 승인 초안과 미승인 대조 초안 | 승인 초안의 GET은 두 역할 모두 200이다. 동일한 단계를 복사한 미승인 초안은 두 역할 모두 403이고 결과가 생성되지 않는다. |
| 권한 회수 | 검토자가 정책을 접은 뒤 역할을 회수한다. 다시 펼치기와 빠른 연속 재조회에서 직전 정책이 표시되지 않아야 한다. 기본 역할도 회수하면 단계 정보가 사라진다. |
| 하위 호출과 정책 | 호출 인자와 내부 조회 조건을 따로 확인한다. 두 응답의 단계·경로는 일치하고 일반 사용자의 `rules`는 빈 배열이다. |
| OVH HOODI 조건과 액션 | 동일한 고정 하위 버전을 연결한 새 승인 초안으로 검사한다. 이전 24건·14단계에 대해 미확인 건수와 단계 수를 따로 비교한다. 기존 메일 위반과 하위 조회 3곳이 유지되는지, 새 쓰기 판정에 근거가 있는지 확인한다. 합성 결과를 목표 수치로 강제하지 않는다. |
| Custom Action과 Script | 새 비활성 시험 Flow에서 승인한 액션 버전과 내부 단계의 읽기 범위를 대조한다. 입력 가공, 식별자 로그 호출, 미지원 함수, 내부 단계 누락을 구분하고 스크립트 변경 시 관련 결과만 갱신되는지 확인한다. 코드와 원문 표식이 캐시·응답에 없어야 한다. |
| Data Pill 출처 복원 | 새 비활성 시험 Flow에서 단건 조회의 필드를 다음 조회 조건에 연결한다. 실제 저장 타입 주석 유무를 기록하고 하위 인자와 직접 연결을 구분한다. 반복 항목의 범위, 미분류·읽기 거부 시 미확인 유지, 연결 삭제 후 양쪽 화면의 경로 제거를 확인한다. |
| DLP·Script·연속 저장 | 승인된 새 비활성 초안에서 고정 문구, 합성 연락처, 합성 인증키, 조건부 로그와 반복문을 구분한다. 임의 메서드와 동적 REST 호출은 미확인으로 남겨야 한다. 패널·워커 요청 및 응답과 캐시에 표식이 없는지 대조한다. 연속 저장과 작업 중 변경에서 마지막 판정만 남는지 확인한다. |
| 변경과 복구 | 승인된 시험용 하위 정의를 바꿔 참조하는 루트만 갱신되는지 확인한다. QA 전용 결과 키 하나가 없을 때 GET은 409이며 작업을 요청하지 않는다. 다음 승인 변경 때 누락된 결과가 복구되고 무관한 정상 결과의 시각이 유지돼야 한다. |
| 전송과 정리 | 아래 절차로 두 역할의 요청·응답과 외부 통신을 분리해 확인한다. 시험용 계정과 추가 권한을 원복하고 반복 트리거가 0개인지 확인한다. |

## 6. 역할별 네트워크 확인

시험 전용 Chrome에서 대상 Workflow Studio 탭 하나를 열고 테스트 계정별로 새로 기록한다. 개발자 도구 Network에서 처음 로드한 Studio 트래픽을 지운 뒤 필터 없이 Floky를 열고 다시 검사를 누른다. 전용 GET, 다른 출처로 향하는 요청, 리디렉션, 응답 본문을 구별한다. 패널과 워커의 통신은 각각 별도 검사한다. 탭 기록만으로 다른 실행 환경의 요청 유무를 확정할 수 없다.

필요하면 해당 구간만 로컬에 민감한 헤더를 제외한 HAR로 저장한다. 기본 정제 기능이 모든 본문과 사용자 지정 헤더를 제거하지는 않는다. 캡처 파일을 외부에 공유하거나 저장소에 넣지 않는다. [Chrome Network 기록과 내보내기](https://developer.chrome.com/docs/devtools/network/reference/)

```powershell
node tests/security-pdi-har.cjs user.har --config instances.json --manifest manifest.json --root-index 0 --role user --markers markers.json
node tests/security-pdi-har.cjs reviewer.har --config instances.json --manifest manifest.json --root-index 0 --role reviewer --markers markers.json
```

`manifest.json`은 서버의 승인 목록이다. 대상 순번은 0부터 시작한다. `markers.json`은 합성 표식 문자열 배열로 로컬에만 둔다. 검사기는 원문 없이 집계만 출력한다. 결과가 `review`이면 외부 요청, 본문 누락, 역할 불일치 등을 개별 확인한다. 합성 표식이 발견되지 않아도 인코딩된 변형이나 관측에서 빠진 본문은 확인할 수 없다.
