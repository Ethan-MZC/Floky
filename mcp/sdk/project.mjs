import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir,lstat,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {check,id,digest} from './log.mjs';
const modules=fileURLToPath(new URL('./node_modules/',import.meta.url));
const cli=join(modules,'@servicenow','sdk','bin','index.js');
const config=JSON.stringify({type:'configuration',name:'Global',scope:'global',scopeId:'global'});
const pkg=JSON.stringify({name:'floky-admin-draft',version:'0.1.0',private:true,devDependencies:{'@servicenow/sdk':'4.15.0'}});
const run=async(cwd,args)=>{
  await promisify(execFile)(process.execPath,[cli,...args,'--no-update-check'],{cwd,
    env:{...process.env,NO_TELEMETRY:'1',SN_SDK_NO_UPDATE_CHECK:'1'},timeout:90000,windowsHide:true,maxBuffer:512000});
};
export async function build(flow,payload) {
  check(id(flow) && JSON.parse(await readFile(join(modules,'@servicenow/sdk/package.json'))).version==='4.15.0','version');
  const dir=await mkdtemp(join(tmpdir(),'floky-log-'));
  const dispose=()=>rm(dir,{recursive:true,force:true});
  const name='sys_hub_flow_'+flow+'.xml';
  const hash=digest(payload);
  async function verify(){
    for(const [file,expected] of [['package.json',pkg],['now.config.json',config],['metadata/'+name,payload],['dist/app/'+name,payload]]){
      const p=join(dir,file);
      check((await lstat(p)).isFile() && digest(await readFile(p))===digest(expected),'package');
    }
    for(const [path,only] of [['dist','app'],['dist/app',name],['metadata',name]]){
      check((await lstat(join(dir,path))).isDirectory() && (await readdir(join(dir,path))).join()===only,'package');
    }
  }
  try {
    await symlink(modules,join(dir,'node_modules'),process.platform==='win32'?'junction':'dir');
    await mkdir(join(dir,'metadata'));
    await writeFile(join(dir,'metadata',name),payload);
    await writeFile(join(dir,'now.config.json'),config);
    await writeFile(join(dir,'package.json'),pkg);
    await run(dir,['build']);
    await verify();
    return {hash,verify,dispose,async install(alias,set){
      check(/^floky-[a-f0-9]{32}$/.test(alias) && id(set),'target');
      await verify();
      await run(dir,['install','--auth',alias,'--targetUpdateSet',set,'--skip-flow-activation','true',
        '--reinstall','false','--open-browser','false']);
    }};
  } catch(error){await dispose();throw error;}
}

// Generate only the new children. Never deploy this temporary Fluent project.
export async function compileDraft(flow,source) {
  check(id(flow),'target');
  const dir=await mkdtemp(join(tmpdir(),'floky-fluent-'));
  try {
    await symlink(modules,join(dir,'node_modules'),process.platform==='win32'?'junction':'dir');
    await mkdir(join(dir,'src/fluent'),{recursive:true});
    await writeFile(join(dir,'src/fluent/draft.now.ts'),source);
    await writeFile(join(dir,'now.config.json'),config);
    await writeFile(join(dir,'package.json'),pkg);
    await run(dir,['build']);
    const name='sys_hub_flow_'+flow+'.xml';
    check((await readdir(join(dir,'dist/app'))).join()===name,'package');
    return await readFile(join(dir,'dist/app',name),'utf8');
  } finally {await rm(dir,{recursive:true,force:true});}
}
