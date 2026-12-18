// Packaged MV3 worker. No network, DOM access or model calls.
importScripts('verification-contract.js','review-paths.js','verification-engine.js');
const cache={};
self.onmessage=({data:{id,flow,ir}})=>{
  try {
    const out=globalThis.flokyVerification.verify(flow,ir,cache,progress=>self.postMessage({id,progress}));
    self.postMessage({id,out});
  } catch(e) {
    self.postMessage({id,error:e.message==='verifyBudget'?'verifyBudget':'verifyError'});
  }
};
