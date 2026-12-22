// Explicit, sequential loopback benchmark. No model installation, endpoint
// overrides, API keys, conversation history, gold answers or PDI inputs.
require('../extension/verification-contract.js');
require('../extension/ai-provider.js');
const rows=require('../tests/requirements-ko.cjs'),score=require('./compiler-benchmark.cjs');
async function benchmark(id,model,limit=rows.length) {
  if(!['lmstudio','ollama'].includes(id) || !model || !Number.isInteger(limit) || limit<1 || limit>rows.length)
    throw Error('Choose ollama or lmstudio, a listed local model and optionally a sample count');
  const api=globalThis.flokyProvider;
  const listed=await api.listModels(api.configure(id,'','','',true),AbortSignal.timeout(5000));
  if(!listed.includes(model)) throw Error('Model must be listed by the local server');
  const config=api.configure(id,'',model,''),records=[];
  for(const row of rows.slice(0,limit)) {
    const record={id:row.id},start=performance.now();
    const content=globalThis.flokyContract.prompt(row.text);
    record.raw=await api.send(config,'check',[{role:'user',content}],AbortSignal.timeout(60000),n=>{record.tokens=n;});
    record.ms=performance.now()-start;
    records.push(record);
  }
  return {provider:id,model,...score(records)};
}
if(require.main===module) {
  const [id,model,limit]=process.argv.slice(2);
  benchmark(id,model,limit===undefined?undefined:Number(limit)).then(result=>console.log(JSON.stringify(result,null,2)))
    .catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports=benchmark;
