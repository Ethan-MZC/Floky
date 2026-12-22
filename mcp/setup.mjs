// Distributed beside an unmodified Node runtime. No npm, compiler, admin or
// source checkout is required on the destination machine.
import {accessSync,constants,copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,chmodSync,readdirSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';
import {homedir,tmpdir} from 'node:os';
import {join,dirname,delimiter,basename} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {fileURLToPath} from 'node:url';

const source=dirname(fileURLToPath(import.meta.url));
const win=process.platform==='win32';
const target=process.platform+'-'+process.arch;
const versions={
  'win32-x64':['x86_64-pc-windows-msvc.exe','be62d4c098c05634c74abaf9acfee16f053d97814fab4b212b01aa348a7de359'],
  'darwin-arm64':['aarch64-apple-darwin','fa0640e9c260af6d9165c773e521c1644d62b9a922eed4c3d4604ba97b9dbc7c'],
  'darwin-x64':['x86_64-apple-darwin','322e7f28d9578c0157a680584d4b0b0d6d53985159e85126a901121d2878f3ff']
};
const executable=win?'codex.exe':'codex';
const base=win?process.env.LOCALAPPDATA:join(homedir(),'Library','Application Support');
const root=join(base,'Floky');
const node=win?'node.exe':'node';
const reg=win?join(process.env.SystemRoot,'System32','reg.exe'):null;
const tar=win?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
const ask=createInterface({input:process.stdin,output:process.stdout});
const confirm=async question=>/^y(es)?$/i.test((await ask.question(question+' [y/N] ')).trim());

function findCodex() {
  const paths=(process.env.PATH || '').split(delimiter).filter(Boolean)
    .map(dir=>join(dir,executable));
  if(win) {
    const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const location=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',
      '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
      {encoding:'utf8',windowsHide:true,timeout:12000}).stdout?.trim();
    if(location) paths.unshift(join(location,'app','resources','codex.exe'));
  } else paths.unshift('/Applications/Codex.app/Contents/Resources/codex',
    join(homedir(),'Applications/Codex.app/Contents/Resources/codex'),'/opt/homebrew/bin/codex','/usr/local/bin/codex');
  return paths.find(file=>{
    try {accessSync(file,constants.X_OK);return true;} catch {return false;}
  });
}

async function downloadCodex(dir) {
  const [platform,digest]=versions[target];
  const name='codex-'+platform;
  const url='https://github.com/openai/codex/releases/download/rust-v0.177.1/'+name+'.tar.gz';
  console.log(url);
  if(!await confirm('Codex CLI 0.177.1 다운로드 및 설치 / Download and install Codex CLI (~130 MB)?'))
    return null;
  const result=await fetch(url,{signal:AbortSignal.timeout(240000)});
  if(!result.ok) throw Error('Codex download failed ('+result.status+')');
  const bytes=Buffer.from(await result.arrayBuffer());
  if(createHash('sha256').update(bytes).digest('hex')!==digest) throw Error('Codex SHA-256 mismatch');
  const folder=join(dir,'codex');
  mkdirSync(folder,{mode:0o700});
  execFileSync(tar,['-xzf','-','-C',folder],{input:bytes,windowsHide:true});
  const binary=readdirSync(folder,{recursive:true}).find(f=>[name,executable].includes(basename(f)));
  if(!binary) throw Error('Codex executable missing');
  const program=join(folder,binary);
  if(!win) chmodSync(program,0o755);
  return program;
}

async function install() {
  if(!versions[target] || readFileSync(join(source,'platform.txt'),'utf8').trim()!==target)
    throw Error('Choose the matching Windows or macOS package.');
  const checkDownload=win && process.argv[2]==='--check-download';
  const check=checkDownload || process.argv[2]==='--check';
  const id=check?'a'.repeat(32):(await ask.question('Chrome → chrome://extensions → Floky ID (32 letters): ')).trim();
  if(!/^[a-p]{32}$/.test(id)) throw Error('Invalid Chrome extension ID');
  if(!check) {
    console.log('Floky · Chrome Native Messaging · MCP + ServiceNow SDK + Codex + Claude Code / Gemini CLI · '+target+'\n'+root+'\n'+id);
    if(!await confirm('현재 사용자에게 설치 / Install for the current user?')) return;
  }
  const installRoot=check?tmpdir():root;
  mkdirSync(installRoot,{recursive:true,mode:0o700});
  const dir=mkdtempSync(join(installRoot,'floky-'));
  let codex=checkDownload?null:findCodex();
  if(!codex && (!check || checkDownload)) codex=await downloadCodex(dir);
  if(checkDownload && !codex) throw Error('Download check canceled');
  if(codex && !check) {
    console.log('Codex · '+codex);
    if(!await confirm('이 Codex 실행 파일 사용 / Use this Codex executable?')) codex=null;
  }
  if(!codex && !check && !await confirm('Codex 없이 MCP, SDK 및 CLI 연결 설치 / Install MCP, SDK and CLI support without Codex?')) return;
  if(codex && (!check || checkDownload)) {
    const result=spawnSync(codex,['--version'],{cwd:dir,windowsHide:true,encoding:'utf8',timeout:15000});
    const version=result.stdout?.match(/^codex-cli (\d+\.\d+\.\d+)/);
    if(result.status!==0 || !version) throw Error('Codex 실행 실패 / Unable to start Codex CLI.');
    console.log('Codex CLI '+version[1]);
  }
  const runtime=join(dir,node);
  copyFileSync(join(source,'runtime',node),runtime);
  if(!win) chmodSync(runtime,0o755);
  cpSync(join(source,'app'),dir,{recursive:true});
  // Keep the SDK's deeply nested dependencies out of the user's ZIP extraction path.
  console.log('ServiceNow SDK 설치 중 / Extracting ServiceNow SDK…');
  execFileSync(tar,['-xf',join(source,'sdk.tar'),'-C',dir],{windowsHide:true});
  const write=(file,text,mode=0o600)=>writeFileSync(join(dir,file),text,{mode,encoding:'utf8'});
  write('bridge.txt',id+'\n'+randomUUID().replaceAll('-','')+'\n');
  if(codex) write('agent.txt',[id,runtime,join(dir,'agent-host.mjs'),codex].join('\n')+'\n');
  const registrations=[];
  write('cli.txt',[id,runtime,join(dir,'cli-host.mjs'),'1'].join('\n')+'\n');
  const roles=['bridge','sdk','cli'];
  if(codex) roles.push('codex');
  if(win) {
    copyFileSync(join(dir,'FlokyCodex.exe'),join(dir,'FlokySdk.exe'));
    copyFileSync(join(dir,'FlokyCodex.exe'),join(dir,'FlokyCli.exe'));
    write('sdk.txt',[id,runtime,join(dir,'sdk','host.mjs'),join(dir,'bridge.txt')].join('\n')+'\n');
  }
  execFileSync(runtime,['--input-type=module','-e',"await import('./sdk/session.mjs')"],
    {cwd:dir,windowsHide:true,timeout:60000});
  for(const role of roles) {
    const name='com.floky.'+role;
    const filename=name+'.json';
    const program=win?({bridge:'FlokyBridge.exe',codex:'FlokyCodex.exe',sdk:'FlokySdk.exe',cli:'FlokyCli.exe'})[role]:name;
    if(!win) {
      const script=({bridge:'mac-bridge.mjs',codex:'agent-host.mjs',sdk:'sdk/host.mjs',cli:'cli-host.mjs'})[role];
      write(program,'#!/bin/sh\ncd -P "$(dirname "$0")" || exit 1\nexec ./node ./'+script+' "$1"\n',0o755);
    }
    accessSync(join(dir,program),constants.X_OK);
    write(filename,JSON.stringify({name,description:'Floky '+role,path:join(dir,program),
      type:'stdio',allowed_origins:['chrome-extension://'+id+'/']},null,2));
    const file=join(dir,filename);
    const key='HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+name;
    const dest=join(base,'Google','Chrome','NativeMessagingHosts',filename);
    if(!check) {
      const exists=win?spawnSync(reg,['query',key,'/ve'],{windowsHide:true}).status===0:existsSync(dest);
      if(exists && !await confirm('기존 등록 변경 / Replace existing '+name+' registration?')) return;
    }
    registrations.push(()=>{
      if(win) execFileSync(reg,['add',key,'/ve','/t','REG_SZ','/d',file,'/f'],{windowsHide:true});
      else {mkdirSync(dirname(dest),{recursive:true});copyFileSync(file,dest);}
    });
  }
  execFileSync(runtime,['--input-type=module','-e',
    `import {panelTools} from './codex.mjs';
     const tools=await panelTools(()=>{});
     const names=new Set(tools.definitions.map(t=>t.name));
     await tools.close();
     for(const name of ['get_flow','get_step','get_capabilities','search_actions','get_action_schema',
          'search_data_pills','validate_plan','propose_changes','propose_flow','propose_edit','get_edit_result']) {
       if(!names.has('floky_'+name)) throw Error('Missing Floky tool: '+name);
     }`],
    {cwd:dir,windowsHide:true,timeout:20000});
  write('mcp-config.json',JSON.stringify({mcpServers:{floky:{command:runtime,args:[join(dir,'server.mjs'),join(dir,'bridge.txt')]}}},null,2));
  if(check) {console.log('Verified package without registration: '+dir);return;}
  for(const register of registrations) register();
  console.log('설치 완료 / Installed · '+dir);
  console.log('Chrome · '+roles.map(role=>'com.floky.'+role).join(', '));
  console.log('Workflow Studio → Floky → AI 연결 / Connect AI → Claude Code · Gemini CLI');
  if(codex) console.log('Workflow Studio → Floky → AI 연결 / Connect AI → ChatGPT로 로그인 / Sign in with ChatGPT');
  console.log('External agent settings · '+join(dir,'mcp-config.json'));
}

try {await install();} catch(e) {console.error(e.message);process.exitCode=1;} finally {ask.close();}
