'use strict'

// Synthetic, already resolved paths only. No Flow reader or network access.
const identifier = value => typeof value === 'string' && /^[a-z][a-z0-9_.-]{0,79}$/.test(value)
const identifiers = values => Array.isArray(values) && values.length <= 64 && values.every(identifier)
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const exact = (value, keys) => record(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key))
const sinks = ['http_body', 'email_body', 'log'] // Ordinary data slots only
const dimensions = ['purpose', 'sink', 'target']

function validPolicy(policy, tenant, now) {
  if (!exact(policy, ['tenant', 'revision', 'until', 'fields', 'routes']) ||
      !identifier(tenant) || policy.tenant !== tenant ||
      !Number.isSafeInteger(policy.revision) || policy.revision < 1 ||
      typeof policy.until !== 'string' || !Number.isFinite(now) ||
      !(Date.parse(policy.until) > now) ||
      new Date(policy.until).toISOString() !== policy.until.replace(/Z$/, '.000Z') ||
      !record(policy.fields) ||
      !Array.isArray(policy.routes) || policy.routes.length > 256) return false
  if (!Object.entries(policy.fields).every(([key, labels]) =>
    identifier(key) && identifiers(labels) && labels.length > 0)) return false

  const seen = new Set()
  const ids = new Set()
  for (const row of policy.routes) {
    if (!exact(row, ['id', ...dimensions, 'raw', 'masked', 'review']) ||
        !identifier(row.id) || ids.has(row.id) || !sinks.includes(row.sink) ||
        !dimensions.every(key => identifier(row[key])) ||
        ![row.raw, row.masked, row.review].every(identifiers)) return false
    const key = dimensions.map(name => row[name]).join('|')
    if (seen.has(key)) return false
    ids.add(row.id)
    seen.add(key)
  }
  return true
}

// Context comes from the caller independently of policy data. Null means unresolved.
function check(policy, { tenant, now }, path) {
  if (!validPolicy(policy, tenant, now)) return { verdict: 'unavailable' }
  if (!exact(path, [...dimensions, 'complete', 'inputs']) ||
      typeof path.complete !== 'boolean' ||
      !dimensions.every(key => path[key] === null || identifier(path[key])) ||
      !(path.sink === null || sinks.includes(path.sink)) ||
      !Array.isArray(path.inputs) || !path.inputs.length ||
      !path.inputs.every(input => exact(input, ['field', 'labels', 'form']) &&
        identifier(input.field) && identifiers(input.labels) &&
        ['raw', 'masked', null].includes(input.form))) return { verdict: 'unknown' }

  const row = policy.routes.find(route => dimensions.every(key => route[key] === path[key]))
  const findings = new Set()
  if (!path.complete || dimensions.some(key => path[key] === null)) findings.add('unknown')
  if (!row && dimensions.every(key => path[key] !== null)) findings.add('deny')
  for (const { field, labels, form } of path.inputs) {
    const mapped = Object.hasOwn(policy.fields, field) ? policy.fields[field] : []
    const classes = new Set([...labels, ...mapped])
    if (!classes.size || form === null) findings.add('unknown')
    for (const label of classes) {
      // A company cannot authorize credentials in these ordinary content slots.
      if (label === 'credential' && path.sink !== null) findings.add('deny')
      else if (!row || form === null) continue
      else if (row.review.includes(label)) findings.add('review')
      else if (!row[form].includes(label)) findings.add('deny')
    }
  }
  const verdict = ['deny', 'unknown', 'review'].find(key => findings.has(key)) ?? 'allow'
  return { verdict, route: row?.id ?? null, findings: [...findings].sort() }
}

module.exports = { check }
