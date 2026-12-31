'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { check } = require('./check.cjs')
const { trace } = require('./trace.cjs')
const companies = require('./companies.json')

const now = Date.parse('2026-12-29T00:00:00Z')
const order = { field: 'order.number', form: 'raw', labels: [] }
const phone = { field: 'recipient.phone', form: 'raw', labels: [] }
const masked = { ...phone, form: 'masked' }
const delivery = {
  purpose: 'delivery', sink: 'http_body', target: 'carrier.contract01',
  complete: true, inputs: [order]
}
const withField = input => ({ inputs: [order, input] })

// Both organizations receive identical path facts. Only the policy changes.
const examples = [
  ['요청 번호만 전달', {}, 'allow', 'allow'],
  ['원문 연락처 추가', withField(phone), 'deny', 'deny'],
  ['검증된 마스킹 연락처 추가', withField(masked), 'deny', 'allow'],
  ['마스킹 근거 없음', withField({ ...phone, form: null }), 'unknown', 'unknown'],
  ['자유 입력 메모', withField({ ...order, field: 'order.note' }), 'review', 'review'],
  ['같은 업체의 다른 테넌트', { target: 'carrier.contract02' }, 'deny', 'deny'],
  ['계약과 다른 목적', { purpose: 'marketing' }, 'deny', 'deny'],
  ['허용하지 않은 메일 경로', { sink: 'email_body' }, 'deny', 'deny'],
  ['오류 기록에 연락처 포함', { ...withField(phone), sink: 'log', target: 'support' }, 'deny', 'deny'],
  ['동적 수신처', { target: null }, 'unknown', 'unknown'],
  ['아직 분류되지 않은 필드', withField({ ...order, field: 'order.extra' }), 'unknown', 'unknown'],
  ['스크립트 내부 확인 불가', { complete: false }, 'unknown', 'unknown'],
  ['동일 입력에 여러 분류', withField({ ...masked, labels: ['internal'] }), 'deny', 'deny'],
  ['필수 입력 근거 누락', { inputs: [] }, 'unknown', 'unknown'],
  ['지원하지 않는 동작', { sink: 'custom' }, 'unknown', 'unknown']
]
for (const [name, changes, ...expected] of examples) {
  test(name, () => {
    const results = companies.map(p => check(p, { tenant: p.tenant, now }, { ...delivery, ...changes }))
    assert.deepEqual(results.map(r => r.verdict), expected)
  })
}

const [parcel] = companies
const context = { tenant: 'parcel', now }
test('기업이 새 필드 분류를 추가하면 같은 엔진으로 재판정', () => {
  const path = { ...delivery, ...withField({ ...order, field: 'order.extra' }) }
  const next = structuredClone(parcel)
  next.revision++
  next.fields['order.extra'] = ['request_id']
  assert.equal(check(parcel, context, path).verdict, 'unknown')
  assert.equal(check(next, context, path).verdict, 'allow')
})
test('허용표가 인증정보 보호 기준을 완화할 수 없음', () => {
  const next = structuredClone(parcel)
  next.routes[0].raw.push('credential')
  const path = { ...delivery, inputs: [{ ...order, labels: ['credential'] }] }
  assert.equal(check(next, context, path).verdict, 'deny')
})
test('미확인과 검토 필요가 있어도 확인된 위반은 유지', () => {
  const path = { ...delivery, complete: false, inputs: [phone, { ...order, field: 'order.note' }] }
  const result = check(parcel, context, path)
  assert.equal(result.verdict, 'deny')
  assert.deepEqual(result.findings, ['deny', 'review', 'unknown'])
})
test('다른 회사 정책과 만료 시각 이후 정책 사용 불가', () => {
  for (const other of [{ ...context, tenant: 'express' }, { ...context, now: Date.parse(parcel.until) }]) {
    assert.equal(check(parcel, other, delivery).verdict, 'unavailable')
  }
})
test('중복 목적지, 잘못된 날짜와 임의 정책 속성 거부', () => {
  const duplicate = { ...parcel.routes[0], id: 'other' }
  for (const changes of [{ routes: [...parcel.routes, duplicate] }, { until: '2027-02-30T00:00:00Z' },
    { script: 'unsupported' }, { revision: '1' }]) {
    assert.equal(check({ ...parcel, ...changes }, context, delivery).verdict, 'unavailable')
  }
})
test('원문 등 지원하지 않는 입력은 결과에 반영하지 않음', () => {
  assert.deepEqual(check(parcel, context, { ...delivery, value: 'synthetic' }), { verdict: 'unknown' })
})

// "conditions" are kept for independent inference-risk review.
const derive = (values, conditions = []) => ({ kind: 'derive', values, conditions })
function example(output) {
  return trace(new Map([
    ['number', { kind: 'field', field: 'order.number', labels: [] }],
    ['contact', { kind: 'field', field: 'recipient.phone', labels: [] }],
    ['lookup', derive(['number'], ['contact'])],
    ['redacted', { kind: 'verified_mask', values: ['contact'], conditions: [] }],
    ['script', { kind: 'opaque' }],
    ['out', output]
  ]), 'out')
}
test('조인 조건에만 쓰인 연락처는 전송 값과 분리', () => {
  const { path, conditions } = example(derive(['lookup']))
  assert.deepEqual(conditions, [phone])
  assert.deepEqual(path.inputs, [order])
  assert.equal(check(parcel, context, { ...delivery, ...path }).verdict, 'allow')
})
test('조인 후 같은 필드를 본문에도 넣으면 전송 위반', () => {
  const { path, conditions } = example(derive(['lookup', 'contact']))
  assert.deepEqual(conditions, [phone])
  assert.deepEqual(path.inputs, [order, phone])
  assert.equal(check(parcel, context, { ...delivery, ...path }).verdict, 'deny')
})
test('마스킹 경로가 원문 별도 전달을 숨기지 않음', () => {
  const [, express] = companies
  const local = { tenant: express.tenant, now }
  const maskedOnly = example(derive(['lookup', 'redacted']))
  const both = example(derive(['lookup', 'redacted', 'contact']))
  assert.equal(check(express, local, { ...delivery, ...maskedOnly.path }).verdict, 'allow')
  assert.equal(check(express, local, { ...delivery, ...both.path }).verdict, 'deny')
})
test('알 수 없는 스크립트, 누락된 연결, 순환 참조는 모두 불완전', () => {
  for (const id of ['script', 'missing', 'out']) {
    const { path } = example(derive(['number', id]))
    assert.equal(check(parcel, context, { ...delivery, ...path }).verdict, 'unknown')
  }
})

test('선택한 여섯 축의 540개 조합에서 명시한 세 경우만 허용', () => {
  const axes = [
    companies,
    ['delivery', 'marketing', null],
    ['carrier.contract01', 'carrier.contract02', null],
    ['http_body', 'email_body', 'log'],
    [true, false],
    [[order], [order, phone], [order, masked], [order, { ...phone, form: null }],
      [order, { ...order, field: 'order.extra' }]]
  ]
  const cases = axes.reduce((rows, options) =>
    rows.flatMap(row => options.map(option => [...row, option])), [[]])
  const permitted = []
  for (const [policy, purpose, target, sink, complete, inputs] of cases) {
    const path = { purpose, target, sink, complete, inputs }
    const { verdict } = check(policy, { tenant: policy.tenant, now }, path)
    assert.ok(['allow', 'deny', 'unknown'].includes(verdict))
    if (verdict === 'allow') permitted.push([policy.tenant, path])
  }
  assert.equal(cases.length, 540)
  assert.deepEqual(permitted, [
    ['parcel', delivery],
    ['express', delivery],
    ['express', { ...delivery, inputs: [order, masked] }]
  ])
})
