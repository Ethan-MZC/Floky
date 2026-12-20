# Floky 보관함

현재 사용법과 빌드 절차는 [README](../README.md)와 [배포 문서](../docs/release.md)에 있다. 이 폴더는 확장 프로그램과 Helper의 배포 대상에서 제외한다.

| 경로 | 보관 내용 |
| --- | --- |
| [ROADMAP.md](ROADMAP.md), [QA.md](QA.md) | 이전 계획과 과거 버전 검증 기록 |
| [docs](docs/) | 이전 채팅·음성·SDK 설계, 시연 화면, PDI 실험 기록 |
| [docs/releases](docs/releases/) | 이전 버전별 릴리스 노트. [변경 기록](../CHANGELOG.md)에서 버전별로 열 수 있다. |
| [chat-markdown.js](chat-markdown.js) | 사이드바에서 제거한 채팅 렌더러 |
| [scripts](scripts/) | 폐기된 수동 패키징과 Aside 미리보기 갱신 스크립트. 빌드는 [release.py](../scripts/release.py)를 사용한다. |
| `dist/` | 로컬 전용 백업, 과거 ZIP, 설치본 및 인스턴스별 테스트 자료. Git에서 제외한다. |

과거 파일은 가능한 한 이전 경로를 유지해 보관한다. 파일 이동 시 참조 링크를 함께 갱신하고 현재 실행 코드나 테스트에서 불러오지 않는지 확인한다. 과거 스크립트의 경로와 실행 예시는 해당 시점의 체크아웃 기준이다.
