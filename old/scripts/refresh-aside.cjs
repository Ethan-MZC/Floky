// Refresh the existing unpacked preview only. Preserve its ID, permissions and native host.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),ext=path.join(root,'dist','aside','extension');
const host='com.floky.aside.codex';
const input=path.join(root,'dist','preview','extension');
const read=p=>fs.readFileSync(p,'utf8');
if(fs.realpathSync(ext)!==ext || !read(path.join(ext,'mcp-panel.js')).includes(host) ||
   JSON.parse(read(path.join(ext,'manifest.json'))).name!=='Floky')throw Error('Expected an installed Floky Aside preview');
const manifest=read(path.join(input,'manifest.json'));
if(manifest!==read(path.join(ext,'manifest.json')))throw Error('Review manifest changes separately');
const hash=crypto.createHash('sha256');
for(const name of fs.readdirSync(input).filter(s=>s.endsWith('.js')||s==='sidepanel.html'||s.endsWith('.css')).concat('_locales/ko/messages.json','_locales/en/messages.json')){
  const dst=path.join(ext,name);
  if(fs.realpathSync(path.dirname(dst))!==path.dirname(dst) || (fs.existsSync(dst)&&fs.realpathSync(dst)!==dst))throw Error('Unexpected preview path');
  let text=read(path.join(input,name));
  if(name==='mcp-panel.js'){
    text=text.replace("'com.floky.codex'","'com.floky.aside.codex'");
    if(!text.includes(host))throw Error('Missing Aside host');
  }
  if(!fs.existsSync(dst)||read(dst)!==text)fs.writeFileSync(dst,text);
  if(read(dst)!==text)throw Error('Preview mismatch');
  hash.update(name).update(text);
}
console.log('Aside preview',hash.digest('hex'));
