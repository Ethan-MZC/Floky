# Floky 개발 인수인계

## 새 채팅에 붙여 넣을 프롬프트

```text
Floky는 ServiceNow Workflow Studio용 Chrome 확장이다. 기존 저장소에서 남은 작업을 이어서 진행해 줘. 한국어로 소통하고 먼저 git status -sb, git log -3, ROADMAP.md, docs/bottleneck-handoff.md를 확인해. 작업 기준은 origin/codex/bottleneck-analysis이고 main으로 병합하거나 직접 푸시하지 마. 로컬에 별도 AI 연결·Antigravity CLI 작업이 남아 있을 수 있으니 덮어쓰거나 다른 기능 커밋에 섞지 마.

내가 이번 채팅에서 지정하는 기능을 우선해. 아직 지정하지 않았다면 로드맵과 실제 코드를 대조해서 Bottleneck 외의 남은 Floky 작업부터 실무 가치, 현재 제약, 검증 방법 기준으로 우선순위 3개를 제안해. 기능 개발을 요청하면 구현, 기능별 회귀 테스트, 문서 갱신까지 진행해. 실제 PDI 관측과 모의 테스트를 구분하고 사용자 결정이 필요한 사항만 질문해.

Bottleneck은 현재 ServiceNow 세션에 활성 admin 역할이 확인된 경우에만 사용해. 이 제한을 Diagram·Verify 등 다른 모듈로 확대하지 마. Full 없이도 반복 지연과 근거 원본을 찾는 게 목표야. 고객사별 Flow 이름, sys_id, 담당 그룹, 상태값을 하드코딩하지 마. 기존 ServiceNow 읽기 API를 우선하고 고객 데이터를 AI나 외부 서비스로 보내지 마. PDI의 계정, 권한, ACL, Reporting Level 또는 업무 데이터 변경은 별도 승인 없이 진행하지 마. 구독 모델은 후속 검토 주제야.
```

## 구현한 범위

- **조사 시작** · 헤더의 Bottleneck에서 입력을 비우면 선택 기간을 Aggregate API로 먼저 집계하고, 지표를 선택하면 해당 사례를 최대 25건씩 확인한다. 번호로 직접 연 요청은 현재 Flow와 무관할 수 있다. Record 트리거의 원본 테이블 전체와 Flow 실행 범위도 구분한다.
- **반복 지연** · 같은 RITM에 늦은 Task가 여럿이어도 같은 원인에서는 원본 한 건으로 센다. 전체 집계와 현재 상세 표본의 분모를 분리한다. Step별 지연, 그룹 체류, 개인 미배정, 승인·보류, 재배정, SLA 근거에서 원본으로 이동한다.
- **Diagram과 Verify** · 설계상 대기 조건, 실행에서 직접 확인한 사실, Task 기반 추정을 구분한다. Step 배지에서 관련 업무나 설계로 이동한다. 근무 달력을 따로 계산하지 않고 기록된 SLA 시간과 경과 시간을 구분한다.
- **접근 정책** · 패널 진입과 복귀 시, 그리고 조회 전후에 현재 인스턴스의 세션 사용자와 활성 admin 역할을 대조한다. 미확인·권한 회수·계정 변경이 감지되면 결과를 지운다. 상시 감시나 구독 인증은 없다. ServiceNow ACL은 계속 적용된다.

## 검증을 이어갈 때

1. [PDI의 반복 지연 실험](bottleneck-recurrence.md)에서는 RITM 5건, Task 10건, 5분 기준으로 Step 1이 0/5, Step 2가 3/5였다. 늦은 3건은 모두 Basic이다. 전체에는 과거 Full 대조군 1건이 포함됐다. 업무 시간은 실측했고 Step은 Task로 추정했다. 이 결과를 모든 Flow의 직접 연결 성공률로 해석하지 않는다.
2. [권한별 실험](bottleneck-pdi-permissions.md)은 관리자 전용 정책 도입 전의 기록이다. 임시 사용자는 직접·상속 역할 0개, 비활성 상태로 정리했다. 새 정책은 로컬 모의 API와 Chrome에서 검증했다. 다음 PDI 검증에서는 기존 세션을 사용해 관리자 허용, 비관리자 차단, 조회 비용을 다시 확인한다.
3. 이후 Bottleneck을 재개한다면 [실제 대기와 해제](bottleneck-waits.md)를 우선한다. Basic의 진행 중 실행과 완료 전후, 병렬 합류, 동적 Task 설명이 있는 케이스를 대조한다. 근거가 없으면 미확인으로 남긴다.

## 코드와 테스트

- [사용 가이드](bottleneck.md) · [전체 로드맵](../ROADMAP.md) · [실행별 범위](bottleneck-coverage.md) · [개선 우선순위](bottleneck-impact.md)
- [인스턴스 조회와 권한 확인](../extension/bottleneck-reader.js) · [사이드바](../extension/bottleneck-panel.js) · [대기 근거](../extension/bottleneck-evidence.js) · [반복 판정](../extension/bottleneck-recurrence.js)
- 저장소 루트의 PowerShell에서 아래 명령을 실행한다. 두 번째 테스트는 Playwright와 확장 테스트가 가능한 Chromium이 필요하다. 환경에 맞게 `FK_PLAYWRIGHT`와 `FK_BROWSER`를 설정할 수 있다. 테스트는 모의 Studio와 모의 API를 사용한다.

```powershell
$cases = @(Get-ChildItem tests/bottleneck-*.test.cjs | ForEach-Object { $_.FullName })
node --test @cases tests/catalog-run-poc.test.cjs
node tests/sidebar-shell.cjs
```
