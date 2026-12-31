# Floky 버전 관리와 배포

`extension/manifest.json`의 `version`을 기준으로 한다. 개발 커밋이나 문서 수정만으로는 배포 버전이 올라가지 않는다. 새 워크플로가 `main`에 반영되어야 GitHub Actions에서 실행할 수 있다.

## 배포 준비

Security Check는 [별도 사내판 빌드](enterprise-build.md)로 준비한다. 공개판 패키징은 기업 전용 진입점 또는 설정 파일이 포함되면 중단한다. 고객의 설정과 설치 파일은 공개 릴리스에 첨부하지 않는다.

로컬 사이드바를 확인하려면 저장소 루트에서 `python scripts/release.py preview`를 실행한다. `dist/preview/Floky-Sidebar.zip`과 압축을 푼 `dist/preview/extension`을 만들고 파일 수와 압축 전후 바이트를 출력한다. 개발용 패키지는 같은 위치에서 갱신한다. 기존 버전별 배포 ZIP은 유지된다. 기존에 다른 경로로 설치했다면 폴더 변경 시 Chrome 확장 ID가 달라져 Helper를 다시 연결해야 할 수 있다.

1. 기능을 `main`에 모은 뒤 **Actions → Prepare extension version → Run workflow**에서 `main`을 선택한다.
2. 변경 범위와 사용자에게 보여 줄 한 줄 요약을 입력한다. [준비 워크플로](../.github/workflows/prepare-release.yml)가 매니페스트, README, 변경 이력과 버전별 릴리스 노트를 갱신하고 `codex/release-X.Y.Z` 브랜치에 초안 PR을 만든다.
3. PR에서 새 권한과 사용자 안내를 확인하고 필요하면 `docs/releases/X.Y.Z.md`를 보완한다. Chrome 웹스토어에 직접 제출한 버전과 별도 테스트 배포본보다 새 버전이 높은지 확인한다.
4. PR을 병합하면 [배포 워크플로](../.github/workflows/release.yml)가 버전 변경을 확인한다. ZIP을 풀어 Chromium에서 한국어·영어 테스트를 실행한다. Windows에서 [MCP 브리지](../mcp/README.md)를 별도로 빌드하고 통신을 검증한다. 검증한 파일의 SHA-256과 일치하는 ZIP을 병합 커밋의 `vX.Y.Z` 릴리스에 첨부한다.

확장 ZIP에는 선택적으로 연결하는 사이드바 코드만 들어간다. MCP 서버, Node 의존성, Windows·macOS 실행 파일과 호스트 등록 정보는 제외한다. `nativeMessaging` 권한을 처음 제출할 때는 웹스토어의 선택 권한 사용 사유와 개인정보 공개 항목을 확인한다.

### 통합 Helper

- 대상 기기에서 `npm ci --prefix mcp --ignore-scripts`와 `npm ci --prefix mcp/sdk --ignore-scripts --include=optional`을 실행한다. Windows의 `python scripts/package_helper.py --target win32-x64`는 현재 C# 소스에서 두 호스트를 빌드한다. `--binaries`로 미리 빌드한 경로를 지정하면 SDK 실행 파일 분기 지원을 확인한다. Mac은 `python3 scripts/package_helper.py --target darwin-arm64` 또는 `--target darwin-x64`로 ZIP과 SHA-256을 만든다.
- 교차 빌드는 `mcp/sdk/package*.json`을 `mcp/build/sdk-<대상>/`에 복사한 뒤 그 경로에 npm ci의 `--os=darwin --cpu=arm64` 또는 `--os=darwin --cpu=x64` 옵션으로 모듈을 준비한다. 별도 경로는 `--sdk-dependencies`로 지정한다. 교차 빌드 후에는 대상 기기에서 별도 검증한다.
- 개발본은 저장소 루트를 확장으로 열면 `dist/`의 ZIP과 체크섬을 사용한다. 배포본은 버전에 맞춰 GitHub Releases에서 다운로드한다. 배포 워크플로는 세 기종별로 `setup.mjs --check`와 호스트 검사를 거친 ZIP과 체크섬을 새 버전 릴리스에 첨부한다. 과거 릴리스는 자동 변경하지 않는다. 확장 ZIP에는 Helper를 넣지 않는다. 현재 개발용 Helper에는 코드 서명이 없다.

| 선택 | 기준 | 0.27.1에서 증가한 예 |
| --- | --- | --- |
| patch | 버그 수정 | 0.27.2 |
| minor | 기능 추가 | 0.28.0 |
| major | 호환성이 깨지는 변경 | 1.0.0 |

Floky는 세 자리 숫자 버전을 쓴다. [Chrome 버전 규칙](https://developer.chrome.com/docs/extensions/reference/manifest/version)에 맞춰 각 자리는 0~65535, 불필요한 앞자리 0과 전체 0은 금지한다. 기존 배포 태그와 같거나 낮으면 준비를 중단한다. 개인정보처리방침의 날짜와 적용 버전은 정책 내용을 검토한 경우에만 갱신한다.

**GitHub 권한** · 작업 브랜치 쓰기와 PR 생성 권한이 필요하다. 저장소에서 Actions의 PR 생성이 비활성화되어 있으면 준비 작업의 요약에 남은 비교 링크로 브랜치에서 PR을 연다. 자동 생성된 PR의 검사에 승인이 필요하면 검토 후 실행한다. 병합 시 검증은 다시 진행한다. [GitHub 워크플로 트리거](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

## 로컬에서 준비할 때

Python 3.10 이상과 Git을 사용한다. 아래 예시의 `prepare`는 현재 작업 폴더의 파일을 수정한다. 작업 브랜치에서 실행하고 결과를 검토한다. Windows에서는 설치 환경에 따라 `python3` 대신 `py -3`을 쓴다.

```sh
git fetch origin main --tags
python3 scripts/release.py prepare minor --summary "Review the selected step's annotation in the sidebar."
python3 scripts/release.py check --base origin/main
python3 scripts/release.py package
python3 -m unittest discover -s scripts -p 'test_*.py'
node --test tests/flow-context.test.cjs
```

`package`만 실행하면 현재 버전의 `dist/Floky-X.Y.Z.zip`과 `.zip.sha256`을 만든다. ZIP 루트에는 매니페스트가 있다. 런타임 파일과 라이선스만 포함하며 테스트, 문서, 로컬 환경 설정은 제외한다. 새 진입점이나 리소스를 추가할 때 [패키지 파일 구성](../scripts/release.py)도 확인한다.

## Chrome 웹스토어 자동 심사 요청

자동 제출을 켜기 전에 [0.29.0 심사 점검표](webstore-0.29.0.md)의 공개 설명, 개인정보, Helper 및 테스트 안내를 확인한다.

기본값은 꺼짐이다. GitHub Release만 게시하면 기존 웹스토어 설치본은 업데이트되지 않는다. [Chrome 웹스토어 업데이트 안내](https://developer.chrome.com/docs/webstore/update)

1. 기존 웹스토어 항목에 대해 [Chrome Web Store API v2와 서비스 계정](https://developer.chrome.com/docs/webstore/service-accounts)을 설정한다. 게시자 대시보드에 연결한 서비스 계정은 그 게시자의 항목을 관리할 수 있다.
2. [Google GitHub Actions 인증 가이드](https://github.com/google-github-actions/auth)에 따라 Workload Identity Federation을 구성한다. 신뢰하는 저장소와 `refs/heads/main`으로 한정하고, 지정 서비스 계정에 대한 Workload Identity User 권한을 해당 주체에만 부여한다. 워크플로는 단기 토큰을 사용한다.
3. GitHub의 `chrome-web-store` 환경에 배포 가능 브랜치를 `main`으로 제한하고 아래 환경 변수를 설정한다. 원하는 경우 환경 승인자를 지정한다.

| 환경 변수 | 값 |
| --- | --- |
| `CWS_IDENTITY_PROVIDER` | `projects/…/locations/global/workloadIdentityPools/…/providers/…` 형식의 공급자 경로 |
| `CWS_SERVICE_ACCOUNT` | 게시자에 연결한 서비스 계정 이메일 |
| `CWS_PUBLISHER_ID` | Chrome 웹스토어 게시자 ID |
| `CWS_EXTENSION_ID` | 기존 Floky 확장 프로그램 ID |

4. 자동 심사 요청을 시작할 때 **저장소 수준** Actions 변수 `CWS_AUTO_SUBMIT`을 `true`로 설정한다. 이때부터 검증을 통과한 새 릴리스를 대기열에 등록한다. 이전 릴리스는 자동으로 등록하지 않는다. 승인 후 자동 게시되는 기본 모드를 쓴다. 이 변수를 끄더라도 이미 접수된 심사는 취소되지 않는다.

## 대기열

[Process Chrome Web Store queue](../.github/workflows/store.yml)는 릴리스 직후와 이후 6시간마다 실행한다. 예약 시각은 UTC 00:17, 06:17, 12:17, 18:17이다. GitHub 일정에 따라 지연될 수 있다. 보호된 환경에서 실행 승인자를 지정하면 자동 진행에 사람의 승인이 필요하다.

- 검증한 ZIP의 SHA-256과 처리 단계를 릴리스 커밋의 `floky/webstore` [GitHub 상태](https://docs.github.com/en/rest/commits/statuses)에 기록한다. `main`의 현재 버전과 같은 태그만 처리한다. 새 버전이 대기열에 들어오면 이전 버전은 건너뛴다. 해당 태그가 없거나 대기 건이 없으면 Google 인증 없이 종료한다.
- `queued` 상태에서 [스토어 심사 상태](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus)를 조회한다. 이전 버전이 심사 중이거나 게시 대기 상태면 ZIP을 받지 않고 다음 조회를 기다린다. 준비되면 GitHub의 정식 릴리스 ZIP을 받고 해시, 버전과 스토어 상태를 다시 확인한다.
- 네트워크 오류나 실행 중단이 중복 제출로 이어지지 않도록 업로드 직전에 `sending`을 기록한다. [업로드 및 심사 요청](https://developer.chrome.com/docs/webstore/using-api) 후 `submitted`로 바뀌면 상태만 조회하고, `published`에서 종료한다. 기존 심사를 자동 취소하는 경로는 없다.
- 반려·취소 또는 검증 실패 시 `blocked`로 멈춘다. 원인은 Actions 실패 로그와 해당 커밋의 상태 링크에서 확인한다. 알림을 받으려면 GitHub에서 이 워크플로의 실패 알림을 켠다.

## 실패와 재시도

- 동일 버전의 심사·게시·게시 대기 상태가 확인되면 중복 요청을 건너뛴다. 수동 업로드와 자동 제출을 동시에 진행하지 않는다.
- 업로드가 실패하거나 처리 완료를 확인하지 못하면 게시 요청을 보내지 않는다. 응답을 받지 못한 경우 대시보드에서 초안과 제출 상태를 먼저 확인한다.
- GitHub Release가 이미 게시됐다면 기존 태그와 파일을 덮어쓰지 않는다. 같은 커밋과 ZIP인지 확인한다. 작성 중인 릴리스나 파일 불일치는 수동 검토가 필요하다.
- `sending` 또는 `blocked`가 남아 있으면 대시보드에서 기존 업로드와 심사를 먼저 확인한다. 다시 시도해도 안전한 경우에만 **Process Chrome Web Store queue → Run workflow**에서 `main`을 선택하고 `resume_version`에 현재 버전 숫자를 정확히 입력한다. 심사 거절 상태가 남아 있으면 여기서도 자동 재제출을 차단한다. 반려 사유를 고쳐 대시보드에서 처리한 뒤 같은 버전의 상태를 동기화할 수 있다. 일반적인 상태 조회는 버전 입력 없이 실행한다.
