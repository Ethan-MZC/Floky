// Build-time only. Regenerate with node mcp/sdk/review-schema.mjs after an SDK upgrade.
import {Project, SyntaxKind} from 'ts-morph';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=new URL('node_modules/@servicenow/',import.meta.url);
const read=file=>readFileSync(new URL(file,root),'utf8');
const version=JSON.parse(read('sdk-core/package.json')).version;
const folder=new URL('sdk-core/src/external/flow/built-ins/actions/core/',root);
const actions={};
const effects={};
const effectByName=new Map([['log','log'],['sendEmail','mail'],['lookUpRecord','lookup'],['lookUpRecords','lookup'],
  ['askForApproval','approval'],['createRecord','create'],['updateRecord','update']]);
const project=new Project({skipAddingFilesFromTsConfig:true,skipFileDependencyResolution:true});
const prop=(node,key)=>node?.getProperty(key)?.getInitializer();
const unquote=s=>s.replace(/^['"]|['"]$/g,'');
for(const file of readdirSync(folder).sort().filter(f=>f.endsWith('.now.ts'))) {
  const source=project.addSourceFileAtPath(fileURLToPath(new URL(file,folder)));
  const call=source.getDescendantsOfKind(SyntaxKind.CallExpression).find(n=>n.getExpression().getText()==='Action');
  const action=call?.getArguments()[0],id=prop(action,'$id')?.getLiteralValue();
  assert.match(id,/^[a-f0-9]{32}$/,file);
  const outputs={};
  const result=prop(action,'outputs');
  const declared=result?.isKind(SyntaxKind.AsExpression)?result.getExpression():result;
  for(const field of declared?.getProperties() || []) {
    const column=field.getInitializer();
    const type=column.getExpression().getText().replace(/Column$/,'').toLowerCase();
    const choices=prop(column.getArguments()[0],'choices')?.getProperties().map(n=>unquote(n.getName()));
    outputs[unquote(field.getName())]={type,...choices?.length?{choices}:{}};
  }
  actions[id]=outputs;
  const effect=effectByName.get(file.replace('.now.ts',''));
  if(effect) effects[id]=effect;
}
const plugin=read('sdk-api/dist/external-plugins/flow.js');
const logic=Object.fromEntries([...plugin.matchAll(/\[FLOW_LOGIC\.([A-Z_]+)\]: "([a-f0-9]{32})"/g)].map(m=>[m[1],m[2]]));
assert.equal(Object.keys(effects).length,effectByName.size);
assert.ok(logic.SET_FLOW_VARIABLES && Object.keys(actions).length>0);
const license=read('sdk-core/license').trim();
const output='/* Generated from @servicenow/sdk-core and sdk-api by mcp/sdk/review-schema.mjs\n'+license+
  '\n*/\nglobalThis.flokyReviewSchema='+JSON.stringify({version,logic,effects,actions},null,2)+';\n';
const target=new URL('../../extension/review-schema.js',import.meta.url);
if(process.argv.includes('--check')) assert.equal(readFileSync(target,'utf8').replace(/\r\n/g,'\n'),output);
else writeFileSync(target,output);
console.log(version,Object.keys(actions).length,'core actions',Object.keys(logic).length,'logic definitions');
