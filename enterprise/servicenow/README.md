# ServiceNow 내부에서 실행하는 Security Check

[사내판 확장](../../docs/enterprise-build.md)이 현재 저장된 Flow의 검사 결과를 읽기 위한 **고객 설치용 Scripted REST 리소스**다. 자체 구축 A와 SaaS B 모두 같은 코드를 쓴다. 고객별 역할, 정책, 앱 범위, 메타데이터 접근 가능 여부는 각 인스턴스에서 확인한다. 개발용 PDI의 설치 및 검증 범위는 [로드맵](../../ROADMAP.md)에 기록한다.

## 데이터 경계

| 경계 | 처리하는 내용 |
|---|---|
| 브라우저에서 고객 ServiceNow로 | 현재 사용자의 인증된 세션으로 `GET /api/x_floky/security_check/security/{flow}`를 호출한다. `flow`는 현재 저장본의 소문자 32자리 16진수 ID다. |
| 고객 ServiceNow 안에서만 | 권한이 허용된 정의의 테이블명·필드 경로·입력값·수신 주소와 정책을 대조한다. 저장 입력 자체에 개인정보나 스크립트가 들어 있을 수 있다. 스크립트를 실행하지 않고, 업무 테이블이나 실행 로그를 추가 조회하지 않는다. |
| 고객 ServiceNow에서 브라우저로 | 요청한 Flow ID, 검사 버전, 역할 구분, 정책 개정 번호, 단계 순번·종류·상위 순번, 정보 분류와 경로별 판정을 반환한다. 검토자만 분류·채널·목적지 등급·마스킹 여부·결정으로 이루어진 규칙 목록을 받는다. |
| [민감 정보 설정](policy.md#flow별-민감-정보-설정)용 필드 목록 | Application 방식에 `fieldDiscovery: true`를 설정하면 내부 캐시에 실제 테이블·필드 경로, 현재 분류·잠금 여부, 단계별 출처·용도와 Script Include의 클래스·메서드 이름을 추가한다. 기존 GET에서 `X-Floky-Fields: 1`을 요청한 사용자 중 기본 역할과 직접 부여된 검토자 역할, 실제 `admin` 권한을 모두 확인한 경우에만 `result.discovery`를 반환한다. |
| [필드 분류 직접 적용](separated.md#필드-분류-적용-api) | `fieldWrites: true`를 추가하면 위 권한을 가진 사용자가 편집 가능한 게시 결과에서 `editToken`을 받는다. **정책 적용**을 누르면 같은 API의 `POST /security/{flow}/fields`로 정책 버전, 게시 토큰, 변경한 필드 경로와 분류만 보낸다. 성공 응답에는 새 정책 버전만 들어간다. |

기본 응답에는 실제 테이블·필드명이 없다. 모든 응답에서 업무 원문, URL, 사용자 ID, 단계 제목·주석·내부 ID, 스크립트와 조회 조건값을 제외한다. 단계 구조와 정보 분류 자체도 업무 단서가 될 수 있다. 각 고객은 API 경로의 Flow ID와 사용자 세션이 자체 접근 로그에 남을 수 있다는 점을 반영해 보존·열람 권한을 정한다. 이 경계는 보안 검사용 API에 적용된다. 기존 Workflow Studio와 다른 확장 기능이 이미 열람한 정보는 이 API가 통제하지 않는다.

### 메일 위반 경로

직접 분석과 이벤트 분석 모두 검사 GET에 `X-Floky-Bindings: 1`이 있으면 해당하는 위반에만 `bindings`를 추가한다. 헤더는 표시 형식을 고른다. 권한 검사는 그대로 적용하며 일반 사용자와 검토자 모두 경로를 볼 수 있다. 이전 확장이 헤더를 보내지 않으면 기존 응답 형식을 유지한다.

- 각 항목은 `[데이터 필 번호, 메일 입력 번호]`다. 예를 들어 `[[1,1]]`은 Caller → Email이 Body에 삽입됨을 뜻한다. 목적지는 별도 `destination` 분류를 쓴다. To·CC·BCC는 주소 용도로 표시한다.
- 데이터 필 번호 1~10은 순서대로 Caller → Email, Assigned to → Email, Requested for → Email, Email, Caller → Phone, Caller → Mobile phone, Phone, Mobile phone, Opened by → Email, Manager → Email이다. 입력 번호 1~5는 Body, Subject, To, CC, BCC다.
- 정책으로 연락처임을 확인한 Trigger·Lookup 출처와 목적지가 확정된 마스킹 없는 메일 위반만 지원한다. 중간에 Subflow 인자를 거칠 수 있다. 하나의 판정에 합쳐진 경로 중 모호한 연결이 있거나 중복을 제외한 쌍이 8개를 넘으면 해당 목록 전체를 생략한다.
- 번호는 필드의 의미를 드러내는 메타데이터다. `bindings`에는 실제 주소, 메시지, 고객이 지정한 필드명이나 테이블명이 없다. 이 경로는 저장된 설계를 설명하며 실행이나 수신을 입증하지 않는다.

## 1. 설치 방식 선택

- **[이벤트 분석과 결과 조회 분리](separated.md)** · 일반 사용자와 검토자가 내부 단계 테이블을 읽을 수 없는 경우에 사용한다. 승인한 Flow와 하위 버전이 변경되면 영향받은 대상을 인스턴스에서 분석한다. 사용자의 GET은 역할과 대상별 읽기 권한을 확인하고 최신 결과만 돌려준다. 아래 공통 설정의 역할·정책·REST ACL을 유지하고 빌드와 설치는 분리형 안내를 따른다.
- **조회 시 직접 분석** · 요청 사용자가 원본 단계까지 읽을 수 있는 환경에서만 아래 단일 파일을 사용한다. 두 방식은 같은 기본 응답 형식을 쓴다. [필드 목록과 승인된 Script Include](separated.md#필드-목록과-script-include), 정책 직접 적용은 분리형 Application 빌드에서만 지원한다. 같은 경로에 둘을 동시에 설치하지 않는다.

### 조회 시 직접 분석하는 단일 파일 준비

저장소 루트에서 Node.js로 실행한다. 마지막 인자는 실제 고객 앱 범위로 바꾼다. 생략하면 `x_floky`를 사용한다.

```powershell
node --test tests/security-server.test.cjs tests/security-analyzer.test.cjs
node enterprise/servicenow/build.cjs security-resource.js x_floky
```

[조립 도구](build.cjs)는 [리소스](resource.js)에 [입력 해석기](inputs.js), [공통 그래프 엔진](../analysis/README.md), [보안 분석기](analyzer.js)를 넣어 UTF-8 파일 한 개를 생성한다. 기존 파일은 덮어쓰지 않는다. 생성된 파일을 고객이 검토한 뒤 리소스의 Script에 사용한다. 빌드 과정은 인스턴스에 접속하지 않는다.

## 2. 고객 인스턴스 설정

1. 범위가 지정된 고객 앱 안에 `security_user`와 `security_reviewer` 역할을 만든다. 아래 예제의 `x_floky` 접두사는 앱 범위와 맞춘다. 검사 대상자 모두에게 `x_floky.security_user`를 부여한다. 검토자는 이 역할과 별도로 `x_floky.security_reviewer`를 사용자에게 **직접** 부여한다. 관리자 권한만으로는 검사할 수 없다. 검토자 역할을 그룹에서만 상속받은 사용자는 일반 결과만 받는다.
2. [기업별 정책](policy.md)에 따라 `x_floky.security.policy` 문자열 시스템 속성에 검토한 JSON을 저장한다. [예제](policy.example.json)의 정의 ID는 가상 값이다. 실제 앱의 정의·포트·필드와 대조해 교체한다. 분리형 빌드에서 직접 적용을 켤 때는 [분할 저장용 속성](separated.md#정책-분할-저장)을 한 번 준비한다. 속성 쓰기 권한은 정책 관리자에게 제한하고, 브라우저에서 속성 원문을 읽거나 변경할 수 있는 별도 경로를 만들지 않는다. 검토자 역할만으로는 정책을 수정할 수 없다.
3. [Scripted REST API](https://www.servicenow.com/docs/r/api-reference/rest-api-explorer/t_CreateAScriptedRESTService.html)의 API ID를 `security_check`로 설정한다. GET 리소스의 상대 경로는 `/security/{flow}`이며 응답 형식은 `application/json`이다. [리소스 보안 설정](https://www.servicenow.com/docs/r/api-reference/rest-api-explorer/t_WbSvcOpRqACL.html)에서 인증과 ACL 검사를 켜고, `security_user`를 요구하는 `REST_Endpoint` 실행 ACL을 연결한다. ACL의 관리자 자동 허용은 해제한다. 동일 출처의 기존 사용자 세션으로만 사용할 수 있도록 고객의 API 접근 정책을 확인한다.
4. 생성한 스크립트를 리소스에 적용한다. [GlideUser](https://www.servicenow.com/docs/r/api-reference/server-api-reference/c_GlideUserScopedAPI.html)의 역할 목록, 직접 부여 목록과 현재 세션 권한을 함께 확인한다. `gs.hasRoleExactly`를 제공하는 환경이면 검토자에게 추가 검사한다. 읽기 시작과 응답 직전에 사용자와 역할을 대조한다. 역할 회수가 기존 세션에 반영되는 시점은 고객의 세션 정책과 캐시에 따라 다르므로 회수 후 기존 세션과 새 세션 양쪽에서 확인한다.
5. 원본 ACL과 앱 간 접근을 다음 표의 **정의 메타데이터**에 한해 점검한다. 리소스가 `GlideRecordSecure`로 요청 사용자의 행·필드 읽기 권한을 확인한다. 권한 실패를 해결하기 위해 호출 계정을 관리자로 바꾸거나 시스템 테이블 전반을 공개하지 않는다. 고객 릴리스에서 접근이 허용되지 않으면 해당 환경의 검사는 보류한다.
6. [확장 빌드 설정](../../docs/enterprise-build.md)의 `endpoint`를 인스턴스에 표시된 실제 API 기본 경로와 맞춘다. 끝의 `/{flow}`는 제외한다.

| 원본 | 필요한 필드 |
|---|---|
| `sys_hub_flow` | `sys_id`, `sys_mod_count`, 하위 정의의 `type` |
| `sys_hub_flow_snapshot` · 게시된 하위 Flow 버전을 가리킬 때 | `sys_id`, `sys_mod_count`, `type`, `parent_flow` |
| `sys_hub_trigger_instance_v2` | `flow`, `trigger_inputs` |
| `sys_hub_flow_component` | `flow`, `sys_id`, `ui_id`, `sys_class_name` |
| `sys_hub_action_instance_v2` | `flow`, `sys_id`, `ui_id`, `order`, `parent_ui_id`, `action_type`, `action_type_parent`, `values` |
| `sys_hub_flow_logic_instance_v2` | `flow`, `sys_id`, `ui_id`, `order`, `parent_ui_id`, `logic_definition`, `values`, 선택 항목 `condition` |
| `sys_hub_sub_flow_instance_v2` | `flow`, `sys_id`, `ui_id`, `order`, `parent_ui_id`, `sys_mod_count`, `subflow`, `subflow_inputs` |
| `sys_hub_action_type_snapshot` · 선택 | `sys_id`, `parent_action` |
| `sys_hub_pill_compound` · 변환 토큰이 가리키는 단일 필 확인 | `attached_to`, `ui_id`, `prescription`, `transform_compositions`, `transform_definition_id`, `extra_info`, `source_ui_id`, 존재하면 `sys_id`, `sys_mod_count` |

분리형에서 위 표의 전체 읽기는 **분석 전용 계정**에 해당한다. 조회자는 [승인 목록과 버전 확인](separated.md)에 필요한 정의 헤더만 읽는다. 게시된 스냅샷의 원본을 지정한 경우 원본의 `active`도 검사한다.

데이터 필 토큰은 같은 저장본에 있는 단일 정의와 일치하고 변환이 없을 때만 해석한다. 중복·변경·스크립트가 있으면 출처를 확정하지 않는다. [조회 조건 포트](policy.md)에 등록한 인자 사용은 내부 조회로 표시한다. 조회한 결과가 외부로 전달되는지는 별도 경로가 있어야 판정한다.

고객 정책의 상위 정의와 스냅샷 매핑을 우선한다. 상위 정의가 비어 있고 직접 매핑도 없으면 서로 다른 스냅샷 ID를 최대 50개씩 조회한다. 부모를 확인할 수 없으면 해당 액션은 미확인으로 남긴다. [지원하는 SDK 정의와 V2 조건](policy.md#액션-매핑)은 직접 분석과 이벤트 게시에 동일하게 적용한다. 빌드에는 저장소의 `extension/review-schema.js`가 필요하다. 고객 서버에 SDK를 설치하거나 읽기 권한을 추가할 필요는 없다.

업데이트 시 `custom` 및 `loop` 경유 단계와 `literal`, `reference`, `unmapped`, `conditional`, `dlp`, `rest`, `scoped` 사유를 인식하는 사내 확장과 결과 검증기를 먼저 갱신한다. [Custom Action 내부 검사](../analysis/custom-actions.md)는 선택 사항이며 승인된 고정 버전과 그 내부 단계만 추가로 읽는다. 분리형의 게시기와 조회기는 같은 새 `generation`으로 조립하고 승인 루트를 다시 게시해 이전 캐시와 구분한다. 분리형 GET에는 그래프 분석기가 포함되지 않는다.

### 하위 Flow의 입력과 내부 단계

- 예를 들어 배송 요청의 연락처가 하위 Flow의 `email`로 전달되고, 해당 Flow가 `{{subflow.email}}`을 업체 요청 본문에 연결하면 출처 → 호출 단계 → 하위 전송 단계가 한 경로로 표시된다. 같은 하위 Flow를 두 번 호출해도 첫 번째 호출의 연락처와 두 번째 호출의 요청 번호를 독립적으로 검사한다.
- 원본에서 읽을 수 있는 `subflow` ID만 따라간다. 하위 정의의 유형은 `subflow`여야 하며 별도 트리거가 있으면 열지 않는다. 게시된 버전이 지정되면 해당 스냅샷과 그 상위 정의의 읽기 권한을 모두 확인한다. 스냅샷에서 단계를 찾지 못하면 미확인으로 둔다. 현재 편집 중인 다른 버전의 단계는 섞지 않는다.
- 하위 Flow의 모든 V2 단계에서는 추가로 `sys_mod_count`를 읽는다. 하위 정의와 각 단계의 수정 횟수, 순서, 상위 단계, 호출 대상을 다시 확인한다. 조회 중 변경되거나 권한이 사라진 하위 Flow의 경로는 제외하고, 원본 호출 단계 자체가 바뀌면 조회를 중단한다.
- 호출 인자를 읽지 못해도 하위 Flow 자체의 접근 권한이 있으면 내부에서 독립적으로 조회한 필드의 로그·전송 연결은 확인한다. 이 경우 상위 입력을 써야만 설명할 수 있는 경로는 미확인이다. 하위 출력이 하나의 데이터 필로 직접 연결되고 반환 전에 할당을 건너뛸 여지가 없으면 상위 단계의 사용처까지 추적한다.

## 3. 설치 전후 대조

- 먼저 두 역할로 Studio에서 보이는 단계와 원본 정의를 읽을 수 있는 범위를 각각 확인한다. 개발용 PDI에서 직접 분석은 `sys_hub_flow_component` 읽기 제한으로 양쪽 모두 `403 {}`을 반환했다. 분리형으로 변경한 뒤 승인된 새 초안에서 두 역할 모두 `200`을 받았다. 거부 응답은 하위 경로 확인이나 원문 비노출 검증으로 집계하지 않는다.

- 비운영 환경에 합성 데이터로 새 비활성 Flow를 만든다. 번호와 연락처를 모의 업체에 연결한 저장본을 준비하되 실행하거나 발송하지 않는다. 두 경로의 판정이 예제 정책과 일치하는지, 연락처 연결을 제거하고 저장하면 해당 경고만 사라지는지 대조한다.
- 같은 하위 Flow에 서로 다른 입력을 연결한 두 호출, 한 번 더 중첩한 호출, 하위 원본 접근이 거절되는 계정을 대조한다. 하위 버전이 바뀌었을 때 이전 경로가 남거나 원본의 다른 위반이 사라지지 않는지 확인한다.
- 직접 부여한 검토자와 일반 사용자의 응답을 비교한다. 일반 사용자의 `rules`는 빈 배열이다. 관리자만 있는 계정, 원본 읽기 거절, 역할 회수, 정책 개정 중 조회를 별도로 시험한다.
- 성공 응답은 `200`, `application/json`, `X-Floky-Projection: 1`, `Cache-Control: no-store`와 `{"result": ...}` 한 겹을 사용한다. [응답 스트림](https://www.servicenow.com/docs/r/api-reference/server-api-reference/c_ScriptableServiceRespStreamWriter.html)을 사용하므로 고객 프록시가 헤더를 제거하거나 응답을 감싸지 않는지 확인한다. 리소스 내부 실패 시 본문은 `{}`이며 원본 오류를 내보내지 않는다. 인증 단계에서 인스턴스가 먼저 거절하면 해당 플랫폼 응답이 적용된다.
- 리소스는 경로 오류에 400, 권한 부족·원본 미확인에 403, 조회 중 개정 충돌에 409, 미지원 구조·한도 초과에 422, 정책 형식 오류 등 처리 불가에 503을 사용한다. 중단할 때는 API 접근을 비활성화하고 기존 검토 세션을 종료한다. Flow를 변경하거나 복구할 작업은 없다.

## 지원 한계

- 원본은 저장된 V2 트리거 한 개와 1개 이상의 단계가 있어야 한다. 각 Flow 안에서 중복 없는 양의 정수 순서와 앞선 상위 단계만 지원한다. 하위 호출은 원본에서 최대 세 번 중첩하며 한 검사에서 최대 12회까지 조회한다. 전체 단계 한도는 원본 트리거를 포함해 500개다. 순환·한도 초과·미지원 하위 구조는 해당 호출에 미확인으로 남긴다. 복합 순번과 일부 구형 구조, 실행 여부, 수신 확인, 실제 발신 차단은 범위 밖이다.
- 트리거 입력에 활성 스크립트나 동적 값이 있거나 분기 조건에 스크립트 표기가 있으면 해당 단계를 미확인으로 표시한다. 분기 조건을 읽지 못했을 때도 같은 표시를 사용한다. 이때 확인 가능한 다른 단계의 위반은 유지한다. 조건의 실제 실행 여부와 스크립트 내용을 판독하지 않는다.
- 입력 목록은 JSON, Base64 JSON, 표준 헤더의 단일 Base64 GZIP을 지원한다. 압축 해제는 [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951.html)과 [RFC 1952](https://www.rfc-editor.org/rfc/rfc1952.html)의 제한된 형식으로 구현했다. 입력당 원문 131,072자, 압축 해제 131,072바이트, 압축 블록 64개, 매개변수 256개를 상한으로 둔다. 요청당 입력 원문 길이와 압축 해제 바이트 합계는 1,048,576까지 처리한다. 해석 실패나 초과는 미확인으로 남긴다.
- 원본과 세부 단계의 개수·ID를 대조하고 Flow 수정 횟수와 정책을 재확인한다. ACL이 양쪽 목록에서 같은 행을 숨기거나 하위 단계의 변경이 Flow 수정 횟수에 반영되지 않으면 누락을 검출하지 못할 수 있다. 설치 전 고객 릴리스와 역할별로 저장본 전체를 대조한다. 검사 결과는 보이는 매핑에 대한 판단이며 Flow 전체의 안전을 보증하지 않는다.
