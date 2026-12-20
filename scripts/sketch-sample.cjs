// Read projected public preview rows on stdin. No URLs, image fields,
// requirements, scripts or annotation text are written to the output.
const sketch=require('./sketch2flow.cjs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const meta=require('../tests/sketch-structure.json');
const batch=JSON.parse(require('node:fs').readFileSync(0,'utf8').replace(/^\uFEFF/,''));
assert.equal(batch.sha,meta.sha);
let count=0;
const digest=createHash('sha256');
for(const item of batch.rows) {
  if(item.truncated_cells.includes('annotations')) continue;
  const flow=sketch(item.row),gold=meta.samples[flow.identifier];
  assert.ok(gold);
  assert.equal(flow.type,gold.type);
  assert.deepEqual(flow.nodes.map(n=>n.type),gold.types);
  assert.equal(flow.edges.length,gold.links);
  assert.deepEqual(flow.nodes.map(n=>n.parentId),gold.parents.map(i=>i==null?null:'sketch-'+i));
  digest.update(JSON.stringify(flow));
  count++;
}
assert.equal(count,Object.keys(meta.samples).length);
console.log(JSON.stringify({preview:batch.rows.length,verified:count,sha256:digest.digest('hex')}));
