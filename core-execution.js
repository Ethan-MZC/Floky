(core=>{
  const {check,same}=core;
  // In-memory history is deliberately separate from Studio's own undo stack.
  function history(initial,limit=20) {
    let current=structuredClone(initial);
    const past=[],future=[];
    function swap(source,dest,expected) {
      check(same(expected,current),'stale');check(source.length,'empty');
      dest.push(current);
      current={...source.pop(),revision:current.revision+1};
      return structuredClone(current);
    }
    return {
      commit({before,after}) {
        check(same(before,current) && after.revision===before.revision+1,'stale');
        past.push(current);if(past.length>limit) past.shift();
        future.length=0;current=structuredClone(after);
        return structuredClone(current);
      },
      undo:expected=>swap(past,future,expected),redo:expected=>swap(future,past,expected)
    };
  }
  function executor() {
    const log=new Map();
    let busy=false;
    async function execute(key,commands,adapter,approved=false) {
      check(approved===true,'approval');
      check(Array.isArray(commands) && commands.length<=16,'limit');
      // Keep only a fixed-size fingerprint, never whole drafts in the request journal.
      const bytes=new TextEncoder().encode(JSON.stringify(commands));
      const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('-');
      if(log.has(key)) {
        const prior=log.get(key);check(prior.signature===signature,'conflict');
        return prior.result;
      }
      check(!busy,'busy');check(log.size<128,'limit');
      check(commands.length,'empty');
      const result={state:'APPROVED',completed:0,journal:[]};
      log.set(key,{signature,result});
      busy=true;
      try {
        for(const command of commands) {
          const entry={index:result.completed,ref:command.id || command.target || command.ref,
            states:['PLANNED','VALIDATED','APPROVED']};
          const mark=state=>{entry.states.push(state);result.state=state;};
          result.journal.push(entry);
          if(!await adapter.matches(command)) {mark(result.completed?'PARTIAL':'CONFLICT');break;}
          mark('EXECUTING');
          const status=await adapter.apply(command);
          if(status!=='created') {
            mark(result.completed || status==='partial' ? 'PARTIAL' :
              status==='stale'?'CONFLICT':status==='unavailable'?'FAILED':'UNKNOWN');
            break;
          }
          mark('WAITING_FOR_SAVE');
          const saved=await adapter.read(command);
          mark('VERIFYING');
          if(!await adapter.verify(command,saved)) {mark(result.completed?'PARTIAL':'UNKNOWN');break;}
          result.completed++;mark('COMPLETED');
        }
      } catch {
        result.state=result.completed?'PARTIAL':'UNKNOWN';
        result.journal.at(-1)?.states.push(result.state);
      } finally {busy=false;}
      return result;
    }
    function recover(key) {
      const result=log.get(key)?.result;
      check(result,'missing');
      return {...structuredClone(result),requiresInspection:['PARTIAL','UNKNOWN','CONFLICT'].includes(result.state)};
    }
    return {execute,recover};
  }
  Object.assign(core,{history,executor});
})(globalThis.flokyCore);
