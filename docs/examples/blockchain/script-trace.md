# R21 · 스크립트에서 로그로 넘어가는 필드 확인하기

Workflow Studio의 **Floky QA - Script Field Trace - R21**은 컴포넌트 버전 등록을 가정한 비활성 초안이다. 릴리스 점검 로그에 이미지 식별 정보와 고객 이름을 남기는 설계가 정책을 위반하는지 확인한다. 두 조회 모두 일치할 레코드가 없도록 0으로 채운 테스트 ID와 한 건 제한을 사용했다. Flow를 활성화하거나 실행하지 않았다.

## 판정 읽기

**Security Check → 검토 목록**에서 Log를 선택하면 같은 단계가 해당 분류로 읽는 필드와 메서드를 볼 수 있다. **민감 정보 설정**에는 `<scope>_comp_ver` 테이블 하나와 다음 세 필드가 표시된다.

| 필드 | 사용 위치 | R21 분류 | Security Check |
| --- | --- | --- | --- |
| `img_digest` | 1번 Log에서 직접 `GlideRecordSecure`로 읽어 반환 | 내부 정보 | 사내 로그로 보내는 허용 규칙이 없어 위반 |
| `client_name` | 2번 Log가 호출한 `FlokyQaTraceR21.readVersion`에서 읽어 반환 | 식별자 | 사내 로그로 보내는 허용 규칙이 없어 위반 |
| `sys_id` | 두 스크립트 모두 `addQuery`에서 사용 | 미분류 | 조회 조건으로만 사용하므로 위반 수에 포함하지 않음 |

기존 QA 분석기 11과 정책 4로 저장본을 다시 검사했을 때 두 Log 모두 미확인이었다. QA 분석기 12와 정책 5에서는 두 필드를 R21에 한해 분류했다. 위반 2건, 미확인 0건이다. 등록 규칙은 기존 10개를 유지했다. 미분류 필드 수와 미확인 판정 수는 서로 다르다. 이 결과는 저장된 설계에서 가능한 경로를 가리킨다. 실제 로그나 업무 데이터는 읽지 않았다.

**Verify**는 저장된 액션 2개, 그룹 1개, 분기 0개, 대표 경로 1개, 조건 일치 1개를 표시했다. **검토할 항목 2개**에서 각 Log 메시지의 실제 반환값은 실행 전에 확인할 수 없다는 안내를 확인했다. 필수 입력의 실행 시 값과 민감 필드의 사용 가능성은 별개로 판단한다.

## 분류를 바꿔 보기

1. **민감 정보 설정**에서 `readVersion`을 검색한다. `client_name`의 읽기와 `sys_id`의 조회 조건이 모두 2번 메서드로 표시된다. 검색을 비우고 `sys_id`의 **출처 1개 더 보기**를 펼치면 1번과 2번에서 쓰는 조건을 비교할 수 있다.
2. 이번 UI 검사에서는 `img_digest`의 분류를 임시로 지갑 주소로 선택했다. **변경안 보기**에서 R21 한 필드와 다음 개정 번호만 담긴 JSON을 확인하고 **필드로 돌아가기 → 되돌리기**로 원래 분류를 복원했다. 서버에는 정책 5가 남아 있다.
3. 실제 변경에는 [정책 병합 절차](../../../enterprise/servicenow/policy.md#flow별-민감-정보-설정)를 따른다. 검사 당시 PDI 정책 속성의 사용량은 4,000자 중 3,974자였다. 필드를 더 추가할 때는 병합한 전체 길이를 확인한다.

## 분석 범위와 재현

Studio가 `scriptActive`와 `script.log_message.scriptActive`를 모두 켠 경우에만 해당 중첩 본문을 사용한다. 직접 문자열로 저장한 형태도 지원한다. 스크립트 선택 상태만 저장되고 본문이 비어 있으면 출처를 확정하지 않는다.

R21은 서버 전용 Script Include의 API 이름과 앱, 레코드 ID, 버전 0, 본문을 배포 전에 대조했다. [승인된 사본](../../../enterprise/servicenow/separated.md#필드-목록과-script-include)을 정적으로 읽기 때문에 원본을 바꾼 뒤에는 재검토와 재배포가 필요하다. 런타임에서 임의의 Include 정의를 조회하지 않는다. 일반 사용자에게는 필드 목록을 보내지 않는다.

로컬에서는 다음 명령으로 저장 형식, 승인 범위, 출처, 접근 권한, 분류 편집을 합성 데이터로 검사한다.

```powershell
node --test tests/security-inline-fields.test.cjs tests/security-script-reads.test.cjs tests/security-custom-fields.test.cjs tests/security-applications.test.cjs tests/security-panel.test.cjs tests/flow-review.test.cjs
```
