# Requirement IR 1.0

verification-contract.js가 실행 시 사용하는 JSON Schema와 기능 목록의 원본이다. 필수 키만 허용한다. 예를 들어 다음 규칙은 P1의 담당자가 있을 때 메일을 요구한다.

```json
{"schemaVersion":"1.0","context":{"table":"incident"},"status":"ready",
 "requirements":[{"id":"REQ-001","when":{"all":[
   {"field":"priority","operator":"eq","value":"1"},
   {"field":"assigned_to","operator":"isNotEmpty","value":null}]},
   "expect":{"type":"action","action":"send_email","occurrence":"atLeastOnce","recipient":"assigned_to.email"}}],
 "clarifications":[],"unsupported":[]}
```

빈 all은 항상 참이다. 수신자 제약이 없으면 recipient는 null이다. 'P1일 때만'은 P1 외 메일 금지 규칙을 별도로 둔다. 'P1이면'에는 금지를 추가하지 않는다. 관리자 대체 시 담당자가 없는 조건을 별도 규칙으로 표현한다. 참조가 비어 실제 수신을 확정할 수 없는 사례는 구별한다.

needs_clarification과 unsupported는 규칙 실행을 차단한다. 중복 ID, 충돌하는 조건이나 금지 규칙, 알 수 없는 필드·연산자·수신자, 누락된 키와 여분 키를 거부한다. 사용자 확인 이후에만 정적 검증에 넘긴다.

## 확장된 규칙

- 테이블은 incident, change_request, sc_req_item이다. 제안 테이블이 현재 트리거와 다르면 다시 입력해야 한다.
- `action`은 send_email, log, look_up_record, ask_for_approval, create_record, update_record를 구분한다. `sequence`는 실행된 각 대상에 앞서 `after`에 적힌 동작이 완료돼야 한다. `within`은 Flow 시작부터 첫 일치 동작 완료까지 정수 분 단위의 한도를 적용한다.
- 승인 요청은 승인자 역할과 수신자 필드를 구별한다. 단일 승인 결과는 `approval_state`로 검사한다. 미승인 시 금지 의무는 별도 규칙이다. 정족수와 영업일, 임의 결제 동작 매핑은 지원하지 않는다.
- `u_amount_krw`는 명시적으로 선언한 0부터 999,999,999원까지의 정수 필드로 가정한다. 사용자 정의 필드의 존재, 통화와 사전 정의를 인스턴스에서 별도로 확인해야 한다. 등호와 부등호, 경계 직전·정확한 경계·직후의 동작을 검사한다.
- 예를 들어 기한을 둔 기대값은 `{"type":"within","action":"send_email","recipient":null,"occurrence":"atLeastOnce","minutes":30}`이다. 정적 분석만으로 소요 시간을 확정할 수 없다.
