# Security Check 변경 이벤트로 분석하고 결과 조회하기

승인된 Flow나 연결된 정의가 바뀌면 해당 루트에 새 변경 토큰을 부여하고 전용 계정의 **On Demand** 작업을 요청한다. 작업은 현재 토큰에 유효한 결과가 없을 때만 단계들을 읽어 분석한다. GET은 요청자의 권한과 현재 버전을 확인해 게시된 결과만 반환한다. **패널을 열거나 다시 검사해도 서버 작업을 예약하지 않는다.**

개발용 PDI에서 초기 게시와 Workflow Studio 저장 후 개별 재게시를 확인했다. 캐시에 토큰과 결과를 보관한다. 노드 재시작, 항목 축출, 이벤트 누락과 다중 노드 간 일관성에 대한 복구 보장은 없다. 고객 환경에서는 변경 전달과 복구를 검증한 뒤 적용한다.

## 1. 전용 작업과 캐시 준비

기존 주기 설치에서 전환한다면 GET과 기존 2분 주기 작업을 중지하고 실행 중인 작업이 끝났는지 확인한다. 기존 설정과 정책을 보관한다. 이전 캐시의 Table 연결이나 360초 만료 설정을 새 캐시에 옮기지 않는다.

1. [정책 안내](policy.md)에 따라 앱 속성 `x_floky.security.policy`를 등록한다. 이 문서의 `x_floky`는 설치한 앱의 실제 범위로 바꾼다. 정책 편집과 배포 권한은 운영 담당자로 제한한다.
2. 설치 계정과 분리한 비대화형 게시 계정을 준비한다. [원본 필드 목록](README.md)에서 승인된 정의·스냅샷·데이터 필의 읽기와 정책 조회, 전용 캐시 쓰기만 허용한다. 행·필드 ACL과 그룹·상속 역할도 확인한다. 게시 코드는 원본을 읽기 전과 저장 직전에 실행자 ID와 비대화형 세션을 대조하고 `admin`·`security_admin`·`flow_admin`이 있으면 중단한다.
3. 앱 범위의 **Scheduled Script Execution**을 만들거나 기존 작업을 전환한다. **Run**은 **On Demand**, **Run as**는 게시 전용 계정으로 설정한다. **Run this script**는 아래 한 줄과 정확히 일치해야 한다. 이 작업의 `sysauto_script.sys_id`를 매니페스트에 쓴다. 게시 코드 설치 전에는 비활성 상태를 유지한다. [예약 작업 설정](https://www.servicenow.com/docs/r/platform-administration/time-configuration/t_ScheduleAScriptExecution.html)

```javascript
FlokyQAPublishResults();
```

같은 앱의 **System Definition → Scoped Caches**에서 이벤트 전용 캐시를 새로 만든다. 예시 이름은 `floky_events`, **Active**는 선택, **Max Entries**는 100이다. 세대별 대기 표식 하나와 루트마다 토큰과 결과로 두 항목이 필요하고 동시 게시 중에는 이전 키가 더 남을 수 있다. 직접 열람·수정은 운영 담당자에게만 허용한다.

**이벤트 캐시에는 Scoped Cache Pairs를 연결하지 않는다.** Table 방식으로 연결하면 무관한 행의 수정으로도 다른 루트의 토큰과 결과가 함께 사라진다. 다만 공식 API 문서는 페어가 있는 캐시를 전제한다. 설치 대상 버전의 같은 앱에서 임시 키를 `put`으로 저장하고 `get`으로 대조한 뒤 `flushScopedCache`로 그 키만 삭제하고 다시 조회해 누락을 확인한다. 이 확인에 실패하면 전환을 보류한다. [캐시 설정과 무효화](https://www.servicenow.com/docs/r/api-reference/developer-guides/scoped-caches.html) · [ScopedCacheManager API](https://www.servicenow.com/docs/r/api-reference/server-api-reference/ScopedCacheManagerAPI.html)

## 2. 승인 대상과 변경 감시 목록 빌드

### Application 단위 선택

Flow와 Subflow가 추가되는 앱은 아래와 같이 `applications`에 설치 담당자가 허용한 `sys_scope.sys_id`를 지정한다. 이 모드는 이벤트 전용이며 `roots`, `publishedParents`, `references`와 함께 쓰지 않는다. 공용 액션·로직은 별도로 승인한 정의 ID를 `definitions`에 넣는다. 고객별 Custom Action의 내부 분석은 기존 버전별 승인 목록을 유지한다.

```json
{
  "scope": "x_floky",
  "catalog": "floky_events",
  "generation": 8,
  "publisher": "55555555555555555555555555555555",
  "eventScope": "66666666666666666666666666666666",
  "eventJob": "77777777777777777777777777777777",
  "applications": ["88888888888888888888888888888888"],
  "applicationOutputs": true,
  "requireSelection": true,
  "definitions": ["99999999999999999999999999999999"]
}
```

일반 사용자는 기존 Studio 접근 권한과 앱의 `security_user`로 Diagram을 연다. 정책 검토가 필요하면 `security_reviewer`를 추가한다. 일상적인 검사에 `security_admin` 승격이나 액션별 권한 신청은 필요 없다.

`applicationOutputs: true`를 설정하면 선택된 앱의 단계가 참조하는 버전 중 기존 권한으로 확인 가능한 출력 선언을 자동으로 대조한다. 같은 앱 선택 범위에 속한 버전인지, 상위 액션과 수정 횟수가 일치하는지 확인하고 출력 이름·타입·활성 상태를 두 번 읽는다. 이름·타입·값은 응답에 넣지 않는다. 한 분석에서 최대 64개 모델, 모델당 32개 출력을 검사한다. 다른 앱을 자동으로 열지 않으며, 명시적으로 고정할 때만 `outputDefinitions`에 버전 ID와 상위 ID 쌍을 넣고 두 ID 모두 `definitions`에 지정한다. 이 옵션은 ACL을 추가하지 않는다.

출력 선언이나 스냅샷의 소속이 바뀌면 변경 이벤트가 기존 게시 결과를 무효화한다. 선택한 앱의 액션 정의 변경은 여러 호출자에 영향을 줄 수 있어 앱 검사 범위 전체를 다시 확인한다. 운영 담당자는 인스턴스 내부의 게시 기록 `coverage`에서 참조가 비어 있는 액션·로직 횟수와 검증된 출력 선언이 있는 액션 횟수를 확인할 수 있다. 빈 참조만으로 권한 거부라고 단정하지 않는다. 일반 사용자와 검토자의 GET 응답에는 이 집계가 없다.

1. `node enterprise/servicenow/build-separated.cjs manifest.json release-008`로 빌드한다. `acls.json`에는 전용 게시자에게 적용할 읽기 조건만 들어 있다. 기존 플랫폼 규칙과 다른 사용자 권한은 보존한다. 설치한 릴리스에서 개별 소속 필드 규칙이 와일드카드보다 우선하는 경우 `scopeFields: true`로 같은 조건의 필드별 스크립트도 생성할 수 있다. 추가 전 상속과 기존 사용자 접근을 확인한다.
2. 관리자가 **System Properties**에서 문자열 속성 `x_floky.security.applications`를 만들고 쓰기 역할을 `admin`으로 제한한다. 선택한 ID를 JSON 배열로 저장한다. 예를 들어 `["88888888888888888888888888888888"]`는 한 앱을 켜고 `[]`는 전부 끈다. `requireSelection: true`이면 누락도 비활성으로 처리한다. 중복·잘못된 값·미승인 ID가 섞이면 조회와 게시를 중단한다. 새 앱을 허용 범위에 추가할 때만 설치 범위와 읽기 규칙을 함께 갱신한다.
3. 전용 계정의 읽기 허용 여부는 소유 Flow의 소속을 기준으로 검사한다. 단계와 트리거 자체의 앱은 소유자와 다를 수 있다. 저장 이벤트를 전달하는 전역 규칙은 소유자의 앱 ID만 조회한다. 분석은 전용 계정의 `GlideRecordSecure`로만 수행한다. 활성 범위 변경과 최초 게시에는 `x_floky.FlokySecurityChange('x_floky.security.applications','')`를 사용할 수 있다. 실제 설치한 앱 범위로 이름을 바꾼다.
4. 이벤트마다 선택한 앱의 헤더를 대조하고 변경된 정의, 그 호출자, 결과가 없거나 연결이 보류된 정의의 단계를 다시 읽는다. 저장된 하위 버전을 호출별로 따라가고 해당 상위 Subflow에 대한 접근도 확인한다. 앱 밖의 호출과 단독 Subflow에서 호출자 없이는 유추할 수 없는 입력은 미확인으로 남는다. 조회 시에도 선택 목록과 읽기 권한을 재확인한다. 빈 Flow나 트리거가 없는 일반 Flow는 권한으로 행이 숨겨진 경우와 구분할 수 없어 정상 결과를 게시하지 않는다.
5. 설치 허용 범위는 최대 16개 앱, 공용 정의는 최대 128개, 선택된 헤더는 합계 최대 512개다. 헤더 한도를 넘기면 일부만 게시하지 않고 검색을 중지한다. 전용 캐시 용량은 루트별 토큰과 결과, 참조 버전의 토큰, 변경 처리 중인 키까지 감안해 산정한다. 활성 앱에서 제외한 뒤 조회 차단과 다른 앱으로 이동한 Flow, 새로 만든 비활성 Flow와 Subflow를 대조한다.

### 필드 목록과 Script Include

Application 매니페스트에서 필드 목록과 직접 적용은 기본적으로 꺼져 있다. 승인된 Script Include 목록의 기본값은 빈 배열이다. 아래는 세 기능을 함께 쓰는 가상 앱의 예시다.

```json
{
  "fieldDiscovery": true,
  "fieldWrites": true,
  "scriptIncludes": [{
    "api": "x_example.WalletReader",
    "app": "88888888888888888888888888888888",
    "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "version": 0,
    "script": "var WalletReader=Class.create(); WalletReader.prototype={read:function(key){var row=new GlideRecordSecure('u_vault'); if(row.get(key)) return row.getValue('address'); return '';},type:'WalletReader'};"
  }]
}
```

- `fieldDiscovery`를 켜면 게시자가 저장본에서 추적한 필드를 결과와 분리해 같은 캐시에 보관한다. 기존 GET에 `X-Floky-Fields: 1`을 보낸 경우 기본 역할, 직접 부여된 검토자 역할, 역할 목록과 세션의 `admin` 권한을 확인한다. 모두 일치할 때만 [필드 경로와 출처](policy.md#flow별-민감-정보-설정)를 추가한다. 일반 검사에는 관리자 권한이 필요 없다.
- `fieldWrites`를 켜려면 `fieldDiscovery: true`가 필요하다. [분할 저장용 속성](#정책-분할-저장)을 준비하고 [POST 리소스](#필드-분류-적용-api)를 설치하면 검토한 필드 분류를 패널에서 저장할 수 있다. 필드 목록만 켜면 JSON 변경안 복사를 지원한다.
- `scriptIncludes`에는 검토한 서버 정의만 넣는다. 설치 담당자는 빌드 전과 배포 직전에 활성 정의의 API Name, 앱의 `sys_scope.sys_id`, Include의 `sys_id`, `sys_mod_count`, Script 원문이 위 다섯 항목과 순서대로 일치하는지 확인한다. 빌드 도구는 인스턴스에 접속하지 않는다. API와 ID는 중복 없이 최대 16개, 본문은 건당 16,384자, 전체 65,536자까지 허용한다.
- 게시자는 검사 루트가 속한 앱 ID와 호출 코드의 전체 API 이름이 모두 맞을 때만 해당 사본을 정적으로 읽는다. 예시에서는 `new x_example.WalletReader().read(key)` 호출이 대상이다. 중첩 호출도 개별 승인이 필요하다. `sys_script_include`를 검색하거나 업무 레코드를 읽지 않는다. 원문을 포함하는 매니페스트와 `publish.js`는 설치 담당자만 열람하도록 관리한다. 결과 캐시와 GET에는 코드와 인자값이 없다.

**사본의 최신성** · 게시 시점에 Include의 활성 여부·수정 횟수·본문을 다시 대조하지 않는다. 정의를 수정·비활성화·삭제해도 이전 사본으로 판정할 수 있다. 변경 시 대상 사본을 갱신하거나 제거하고 `generation`을 올려 재빌드·재배포한 뒤 최초 게시와 권한별 대조를 반복한다. 패널의 다시 검사만으로 사본은 바뀌지 않는다.

### Flow ID 단위 선택

다음 예시의 ID는 모두 가상 값이다. 실제 ID는 소문자 16진수 32자리로 지정한다. `manifest.json`과 생성물에는 내부 ID가 있으므로 배포 담당자만 접근할 수 있는 위치에 보관한다.

```json
{
  "scope": "x_floky",
  "catalog": "floky_events",
  "generation": 5,
  "publisher": "55555555555555555555555555555555",
  "eventScope": "88888888888888888888888888888888",
  "eventJob": "66666666666666666666666666666666",
  "roots": {
    "11111111111111111111111111111111": [
      "22222222222222222222222222222222",
      "33333333333333333333333333333333"
    ]
  },
  "publishedParents": {
    "33333333333333333333333333333333": "44444444444444444444444444444444"
  },
  "references": {
    "11111111111111111111111111111111": [
      "77777777777777777777777777777777"
    ]
  }
}
```

- `publisher`는 전용 계정, `eventScope`는 작업을 소유한 앱의 `sys_scope.sys_id`, `eventJob`은 해당 앱의 On Demand 작업 ID다. 편집자가 선택한 앱은 작업 소유자와 다를 수 있다. 세 값은 서로 달라야 하고 Flow나 정의 ID와 겹치면 안 된다. 이벤트 모드에는 `maxAge`를 넣지 않는다.
- `roots`의 키는 GET을 허용한 루트다. 각 배열에 간접 호출을 포함해 승인한 하위 정의·스냅샷 ID를 적는다. 하위 호출이 없으면 `[]`로 둔다. 루트는 최대 32개, 루트당 하위 ID는 최대 12개다. 일시적으로 쓰지 않는 항목도 읽기 권한과 버전을 검사한다.
- `publishedParents`는 고정 스냅샷의 원본 하위 Flow를 읽을 수 있는 사용자에게 그 스냅샷의 결과 공개를 승인할 때만 쓴다. 게시자는 지정한 스냅샷의 `parent_flow`를 대조한다. GET은 원본의 읽기 권한·하위 유형·활성 상태·수정 횟수를 확인한다. 다른 버전으로 자동 전환하지 않는다. 이 예외를 생략하면 조회자도 스냅샷과 원본 헤더를 모두 읽어야 한다.
- `references`에는 `roots`와 동일한 키를 모두 넣고 루트와 하위 단계가 참조하는 액션 정의·스냅샷, 로직·변환 정의 ID를 나열한다. 참조가 없으면 `[]`로 둔다. 이 목록은 **변경을 전달할 대상**을 정하며 원본 읽기 권한은 늘리지 않는다. 루트당 최대 256개, 전체 고유 ID는 최대 512개다. 생성 규칙의 스크립트 길이 제한도 적용된다.

[Custom Action 내부 검사](../analysis/custom-actions.md#승인-및-설치-경계)를 켤 때는 매니페스트의 `customActions`와 해당 루트의 `references`에 승인 대상을 등록한다. 빌드 도구가 내부 단계·입출력 선언·변수·매핑 등 변경을 감지하는 규칙 8개를 추가로 생성한다. 변경 전후의 소유 ID를 대조하고 연결된 루트에만 재분석을 요청한다. 매니페스트 변경은 원본 ACL을 변경하지 않는다.

저장소 루트에서 아래 명령을 실행한다. [빌드 도구](build-separated.cjs)는 기존 파일을 덮어쓰지 않으므로 새 폴더를 지정한다.

```powershell
node --test tests/security-separated.test.cjs tests/security-events.test.cjs
node enterprise/servicenow/build-separated.cjs manifest.json release-005
```

## 3. 서버 구성 요소 설치

### 앱 범위의 서버 스크립트 두 개

두 Script Include 모두 **Client callable**을 해제한다. [Script Include 접근 범위](https://www.servicenow.com/docs/r/application-development/servicenow-sdk/fluent-script-include-api.html)

- **FlokyQAPublishResults**의 **Accessible from**은 **This application scope only**로 지정한다. 아래 함수 안에 `release-005/publish.js` 전체를 즉시 실행 함수까지 그대로 넣는다.
- **FlokySecurityChange**에는 `release-005/dispatch.js` 전체를 넣는다. 파일에 함수 선언이 있으므로 한 번 더 감싸지 않는다. Global 규칙이 호출할 수 있게 **Accessible from**을 **All application scopes**로 지정한다. 호출자 접근 제한을 쓰는 환경은 해당 규칙의 호출을 승인한다. 이 함수는 승인된 키만 받아 고정된 작업을 요청한다. REST 리소스나 클라이언트 호출 경로를 추가하지 않는다.

```javascript
function FlokyQAPublishResults() {
    // 이 줄을 생성된 publish.js 전체로 교체한다.
}
```

이제 On Demand 작업을 활성화한다. 변경 처리 함수는 작업 ID, 활성 상태, 실행 방식, 실행 계정, 앱 범위, 스크립트 문자열을 확인한 뒤 `gs.executeNow`를 호출한다. 요청 성공과 게시 완료는 별도로 확인한다. [Scoped GlideSystem](https://www.servicenow.com/docs/r/api-reference/server-api-reference/c_GlideSystemScopedAPI.html)

### Global 범위의 동기 Business Rules

`release-005/rules.json`의 각 항목을 **Global**에서 Business Rule 하나씩으로 등록한다. **Table**에는 `table`, **Advanced → Condition**에는 `condition`, **Script**에는 `script`를 그대로 넣는다. **When**은 **After**, **Insert·Update·Delete**는 모두 선택하고 **Query**는 해제한다. 대상 테이블에 동기 규칙을 설치할 수 있는지 먼저 확인한다. 비동기 규칙에서는 이전 레코드를 읽을 수 없어 소유자가 바뀐 단계의 이전 루트를 놓칠 수 있다. [Business Rule 실행 시점](https://www.servicenow.com/docs/r/api-reference/business-rules-classic/c_BusinessRules.html) · [앱 범위 간 제약](https://www.servicenow.com/docs/r/application-development/r_CreationRestrsAcrossAppScopes.html)

생성된 조건이 `true`인 경우에도 스크립트 본문이 현재·이전 키를 승인 목록과 대조한다. 저장 후 조건과 본문이 잘리지 않았는지 확인한다. 공통 구성 테이블 규칙이 액션·로직·하위 호출의 변경을 모두 받는지, 데이터 필과 별도 정의의 변경도 올바른 루트로 전달되는지 확인한다. 현재 참조가 있는 테이블의 규칙을 활성화한다. PDI는 변환 정의를 참조하지 않아 `sys_transform_definition`을 제외한 9개를 설치했다. 새 참조를 승인할 때는 목록과 규칙도 함께 갱신한다.

### 연속 저장과 게시 경합

단계와 헤더가 차례로 변경되면 매번 해당 루트의 토큰을 교체한다. [변경 처리 함수](dispatch.js)는 첫 요청을 바로 보낸다. 같은 세대에서 작업이 시작되기 전 15초 미만 동안은 새 요청을 대기 중인 작업에 합친다. 추가 변경으로 기한을 연장하지 않는다. 15초가 지나도 타이머나 주기 작업이 실행되지 않는다. 작업 요청이 실패하면 자신이 남긴 표식을 지우고 경고를 기록한다.

[게시자](publish.js)는 실행 계정과 권한을 확인한 뒤 대기 표식을 먼저 지운다. 그 뒤 변경된 루트는 후속 요청을 받을 수 있다. 결과를 쓰기 직전에 현재 토큰·정책·헤더·실행 권한과 기존 결과가 바뀌지 않았는지 확인한다. 일시적인 캐시 쓰기 오류는 분석을 반복하지 않고 같은 검사를 거쳐 한 번만 재시도한다. 저장 직후 토큰이 바뀌었으면 예전 키만 정리한다. 여러 노드에서 동시에 요청하거나 표식이 사라지면 작업이 중복될 수 있다. 캐시의 대기 표식은 분산 잠금이나 작업 성공을 보증하지 않는다.

[로컬 이벤트 시험](../../tests/security-events.test.cjs)에서 단계·트리거·헤더·공유 하위 정의를 연속 변경했다. 대기 표식 저장을 끈 대조군은 작업 요청 4회, 표식을 사용한 경우는 1회였다. 두 경우 모두 변경 때마다 토큰을 교체했다. [분리형 통합 시험](../../tests/security-separated.test.cjs)에서는 작업 실행 중의 새 변경, 권한 없는 작업, 캐시 쓰기 실패와 복구를 대조했다. 이번 보강은 PDI에 설치하지 않았다.

### 결과 조회 API

같은 앱의 Scripted REST API `security_check`에 GET `/security/{flow}`를 만들고 `release-005/results.js` 전체를 설치한다. 인증과 ACL 검사를 켜고 `x_floky.security_user`가 필요한 `REST_Endpoint` 실행 ACL을 연결한다. 관리자 자동 허용은 해제한다. 일반 사용자에게 기본 역할과 승인된 헤더 읽기를 부여하고 검토자에게는 `x_floky.security_reviewer`도 직접 부여한다. 조회용 계정에 원본 단계 읽기를 줄 필요는 없다. [확장 설정](../../docs/enterprise-build.md)의 `endpoint`는 예시 기준 `/api/x_floky/security_check/security`다.

### 필드 분류 적용 API

1. 직접 적용을 사용하는 Application 빌드에서만 `apply.js`가 생성된다. [정책 분할 저장](#정책-분할-저장)을 먼저 준비하고 같은 세대의 게시자, 조회기, 변경 처리 코드와 함께 설치한다. 같은 Scripted REST API에 **POST** 리소스를 만들고 상대 경로를 `/security/{flow}/fields`로 지정한다. 요청과 응답은 `application/json`으로 설정하고 생성한 `apply.js` 전체를 설치한다.
2. GET과 같은 인증 및 ACL 검사를 켜고 같은 `REST_Endpoint` 실행 ACL을 연결한다. 관리자 자동 허용은 해제한다. 서버가 기본 역할과 직접 부여된 검토자 역할, 현재 `admin` 권한 및 대상 헤더 읽기 권한을 다시 검사한다. 확장은 같은 편집 문서의 세션으로 `X-UserToken`과 `X-Floky-Fields: 1`을 보낸다. ServiceNow의 세션 인증과 위조 요청 방지 검사를 유지한다.
3. 게시자가 발급한 `editToken`은 편집 가능한 GET 결과에만 포함된다. POST는 이 토큰, 현재 `revision`, 변경 목록 `changes`만 받는다. 서버가 게시된 필드 1~128개에 대해 경로와 분류, 공통 정책 잠금을 대조한다. 분류가 바뀐 경로만 해당 루트에 반영한다. 다른 Flow의 분류와 공통 규칙을 유지한다.
4. 저장 전과 분할 저장의 마지막 전환 전에 사용자 권한, 정책 원본, 게시 결과와 Flow·하위 버전을 재확인한다. 충돌은 `409`, 권한 부족은 `403`, 요청 또는 필드 검증 실패는 `400`이나 `422`다. 저장에 필요한 속성이 없거나 읽기 검증에 실패하면 `503`으로 중단한다.
5. 성공하면 `200`, `Cache-Control: no-store`, `X-Floky-Applied: 1`과 새 `result.revision`을 반환한다. 정책 변경으로 승인된 루트의 재게시를 요청한다. 패널은 GET으로 새 버전과 판정을 확인한다. 응답을 받지 못한 경우 먼저 최신 버전을 조회한다. 확장은 POST를 자동으로 재시도하지 않는다.

### 정책 분할 저장

**인스턴스마다 관리자가 한 번 준비한다.** 기존 단일 JSON과 이전 방식의 분할 정책은 첫 적용 전까지 그대로 읽는다.

1. 현재 정책을 백업한다. 검사 앱의 시작 속성 `<scope>.security.policy`는 문자열로 두고 **Private**과 **Ignore cache**를 켠다. 읽기와 쓰기 역할은 모두 `admin`으로 설정한다.
2. **빈 속성 생성** · 상단 앱 선택기와 **Scripts - Background** 실행 범위에서 모두 검사 API를 설치한 앱을 선택한다. [생성 스크립트](seed-policy-pages.js)의 `scope`에 매니페스트의 `scope`를 넣는다. 최초에는 `apply = false`, `banks = []`로 실행한다. 생성 예정 개수를 확인하고 출력된 두 ID의 배열을 `banks`에 넣은 뒤 `apply = true`로 실행한다. `Floky empty policy pages verified`를 확인한다. 새 조각 36개와 묶음 목록의 초기값은 모두 `[]`다. 이 단계에서는 정책 내용을 쓰지 않는다.
3. **접근 제한과 활성화** · 상단 앱 선택기는 그대로 두고 **Scripts - Background** 실행 범위만 **Global**로 바꾼다. [설정 스크립트](prepare-policy-pages.js)의 `scope`와 `app`에 각각 매니페스트의 `scope`와 `eventScope`를 넣고 `banks`에 앞 단계와 같은 배열을 넣는다. `apply = false`로 변경 대상을 확인한 뒤 `apply = true`로 실행한다. 스크립트는 37개 속성에 시작 속성과 같은 접근 제한과 캐시 설정을 적용하고 마지막에 묶음 목록을 활성화한다. 사용자 역할이나 ACL 추가는 필요 없다.
4. **확인** · `Floky policy storage verified`가 표시되고 `<scope>.security.policy.v2.banks`에 서로 다른 32자리 소문자 16진수 ID 두 개가 JSON 배열로 들어 있는지 확인한다. ID마다 `<scope>.security.policy.v2.<ID>.<번호>`가 0~17번까지 있어야 한다. 설치 도중 중단되면 해당 단계에서 같은 두 ID로 사전 검사부터 다시 진행한다.

**저장 동작** · 서버가 정책 전체를 최대 **64,000자**로 제한하고 본문을 **3,600자**씩 최대 18개로 나눈다. 두 묶음 중 사용하지 않는 쪽에만 쓰고 새 조각을 모두 다시 읽어 확인한다. 마지막으로 시작 속성에 묶음 ID, 형식 `floky-pages-2`, 길이, 검사값과 정책 버전을 기록한다. POST는 새 속성을 만들지 않는다. 묶음 목록이나 필요한 조각이 없으면 저장을 중단한다. 조회기와 게시자는 활성 조각이 누락되거나 길이·검사값·개정 번호가 맞지 않으면 결과를 제공하지 않는다.

**운영과 복구** · 다른 Flow를 편집할 때도 같은 정책을 쓰므로 한 번에 한 명만 적용한다. 여러 노드에서 동시 변경을 원자적으로 처리한다는 보장은 없다. 직전 묶음은 다음 저장 시 재사용하므로 복구용으로 시작 속성, 묶음 목록과 해당 정책의 모든 조각을 함께 백업한다. 활성 조각을 직접 수정하지 않는다. 분할 저장을 지원하지 않는 버전으로 전환할 때는 해당 버전에서 읽을 수 있는 크기와 형식으로 정책을 준비한다.

여러 필드를 한 변경안으로 모아 적용한다. `gs.setProperty`는 캐시 재구성으로 성능에 영향을 줄 수 있다. 대상 인스턴스에서 저장 도중 검사 결과가 유지되는지 확인한다. [ServiceNow Scoped GlideSystem 문서](https://www.servicenow.com/docs/r/api-reference/server-api-reference/c_GlideSystemScopedAPI.html)

## 4. 최초 게시와 인수 검사

설치 직후에는 변경 토큰이 없다. 운영 담당자가 **해당 앱 범위의 서버 스크립트**에서 아래 둘 중 하나를 한 번 실행한다. 실제 값으로 바꾼다. 정책 속성명을 넘기면 정책을 편집하지 않고 승인된 모든 루트의 게시를 요청한다.

```javascript
// 한 루트만 게시할 때
FlokySecurityChange('11111111111111111111111111111111', '');
```

```javascript
// 모든 루트를 게시할 때
FlokySecurityChange('x_floky.security.policy', '');
```

1. 작업이 지정한 비대화형 계정으로 실행되고 새 세대에 결과가 생성됐는지 확인한다. 같은 토큰의 결과가 이미 있으면 재호출해도 원본을 다시 읽지 않는다.
2. 제한된 검증 계정으로 GET을 확인한다. 두 역할 모두 `200`, `X-Floky-Projection: 1`, `Cache-Control: no-store`를 받아야 한다. `rules`는 일반 사용자에게 빈 배열이고 검토자에게만 규칙을 제공한다. 미승인 루트와 헤더 권한 회수는 `403`을 확인한다.
3. 새 비활성 테스트 Flow에서 루트 단독 수정, 공유 하위 정의 수정, 승인 목록 밖 수정, 연속 저장을 대조한다. 영향받은 루트만 다시 게시되고 늦게 끝난 이전 작업이 최신 결과를 바꾸지 않아야 한다. 정책 변경은 `revision`을 올리고 모든 루트가 갱신되는지 확인한다.
4. 변경 없이 6분이 지나도 현재 결과가 유지되는지, 토큰이나 결과가 사라지면 `409`가 되고 GET만 반복할 때 게시가 일어나지 않는지 확인한다. 아래 복구 절차까지 검증한 뒤 사용 범위를 넓힌다.
5. 직접 적용을 켰다면 합성 Flow 두 개에서 같은 필드를 사용하고 한 Flow의 분류만 바꾼다. 미리보기까지 POST가 없고 적용 후 새 정책 버전에서 해당 Flow의 판정만 바뀌는지 확인한다. 4,000자를 넘는 정책을 세 번 연속 변경해 두 묶음이 번갈아 쓰이고 속성 수가 늘지 않는지 확인한다. 이전 게시 토큰, 권한 회수, 등록되지 않은 필드와 공통 분류 변경 제한도 대조한다.

## 5. 장애 복구와 전환 관리

| 관찰한 상태 | 운영 담당자의 조치 |
|---|---|
| `400·403` | ID 형식, 로그인, 실제 역할, 승인 목록, 헤더 ACL과 고정 스냅샷 원본의 활성 상태를 확인한다. |
| `409` | 게시 중이거나 토큰·결과 누락, 원본 버전·정책 불일치일 수 있다. 작업 완료 후 다시 조회한다. 계속되면 아래 절차로 재게시한다. |
| `422·503` 또는 게시 경고 | 필수 컬럼, 권한, 응답 한도, 캐시, 정책 형식, 작업의 활성 상태와 Run as를 확인한다. 오류를 안전 판정으로 처리하지 않는다. |
| 무효화 실패 또는 변경 이벤트 누락 의심 | 이전 결과가 남아 있을 수 있다. GET 제공을 중지하고 규칙과 캐시 동작을 복구한 뒤 영향 범위를 다시 게시한다. |

다음 승인된 변경을 받으면 승인 목록의 누락되거나 형식이 잘못된 토큰을 새로 발급한다. 게시 작업은 결과가 없거나 손상된 루트를 다시 분석한다. 대기 표식을 받은 작업은 승인된 루트의 헤더 버전과 현재 정책 버전·규칙도 대조한다. 이 값이 달라진 경우에도 재분석하므로 헤더 또는 정책 변경 알림을 놓쳤을 때 복구할 수 있다. 정상 루트는 단계·스크립트를 다시 읽지 않는다. 이전 결과를 새 키로 복사하지 않는다. 캐시 전체가 비었다면 첫 승인 이벤트에서 승인 대상 전체를 다시 만들 수 있다.

변경이 없을 때 복구가 급하면 원인을 해결한 뒤 **4절의 수동 호출**로 게시를 요청한다. 영향 범위를 모르면 정책 속성명으로 모두 요청한다. GET 재조회, 미승인 변경, 시간 경과만으로는 분석을 시작하지 않는다. 수정 번호에 반영되지 않는 내부 정의의 이벤트까지 누락된 경우는 자동으로 감지할 수 없으므로 해당 루트를 명시해 다시 게시한다.

승인 목록, 참조 관계, 게시자, 작업, 코드가 바뀌면 `generation`을 올려 관련 파일을 함께 다시 빌드한다. 설치한 GET과 POST, 규칙, 작업을 중지하고 기존 실행 종료를 확인한 뒤 전용 캐시를 비우고 파일과 설정을 교체한다. 긴급 권한 회수 시에도 REST 리소스를 먼저 중지하고 캐시를 비운다. 롤백할 때는 보관한 설정·정책·코드를 새 세대와 새 정책 버전으로 맞춘 뒤 최초 게시와 역할별 검증을 반복한다.
