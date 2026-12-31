'use strict'

// One feasible path of a synthetic graph, normalized by a trusted reader.
// A control edge may disclose a fact, but does not copy its value into a payload.
function trace(nodes, output) {
  const values = []
  const conditions = []
  const active = new Set()
  const visited = new Set()
  let complete = true

  function visit(id, control, masked) {
    if (typeof id !== 'string' || active.has(id) || active.size >= 64 || visited.size >= 512) {
      complete = false
      return
    }
    const key = JSON.stringify([id, control, masked])
    if (visited.has(key)) return
    visited.add(key)
    const node = nodes.get(id)
    if (node?.kind === 'field') {
      const result = { field: node.field, labels: node.labels, form: masked ? 'masked' : 'raw' }
      if (control) conditions.push(result)
      else values.push(result)
      return
    }
    if (!['derive', 'verified_mask'].includes(node?.kind) ||
        !Array.isArray(node.values) || !node.values.length || !Array.isArray(node.conditions)) {
      complete = false
      return
    }
    active.add(id)
    for (const source of node.values) visit(source, control, masked || node.kind === 'verified_mask')
    for (const source of node.conditions) visit(source, true, false)
    active.delete(id)
  }

  visit(output, false, false)
  return { path: { inputs: values, complete }, conditions }
}

module.exports = { trace }
