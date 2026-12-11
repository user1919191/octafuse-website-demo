import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
import {guardDemo,guardOutput,readJson,sha,jsonWrite} from '../catalog-watch/core.mjs';
import {validateModel} from './contracts.mjs';
// Build an isolated candidate checkout from source, never overwrite main or
// execute candidate parsers. Dependencies resolve from this checkout's parent.
export function validateV2(root,dir,{site=true}={}){
 guardDemo(root);guardOutput(root,dir);const manifest=readJson(path.join(dir,'approved/validated-manifest.json'));
 const tmp=fs.mkdtempSync(path.join(root,'.catalog-watch/v2-validate-'));
 try{
  for(const name of ['src','public','catalog','scripts','sync','docs','.github','astro.config.mjs','tsconfig.json','package.json','package-lock.json','.gitattributes','AGENTS.md','.nvmrc'])if(fs.existsSync(path.join(root,name)))fs.cpSync(path.join(root,name),path.join(tmp,name),{recursive:true});
  for(const [file,hashes]of Object.entries(manifest.files)){
   assert.ok(/^catalog\/models\/[a-z0-9-]+\.json$/.test(file));assert.equal(sha(fs.readFileSync(path.join(root,file))),hashes.before_hash,'Stale candidate baseline');
   const content=fs.readFileSync(path.join(dir,'approved/debug/04-diff/after',file));assert.equal(sha(content),hashes.after_hash);fs.writeFileSync(path.join(tmp,file),content);
  }
  const vendors=new Set(readJson(path.join(tmp,'catalog/vendors.json')).map(v=>v.key));const ids=new Set();let n=0;
  for(const file of fs.readdirSync(path.join(tmp,'catalog/models')).filter(n=>n.endsWith('.json')))for(const row of readJson(path.join(tmp,'catalog/models',file))){validateModel(row,vendors);assert.ok(!ids.has(row.id),'Duplicate model ID');ids.add(row.id);n++;}
  const logs=[];
  if(site){
   execFileSync('git',['init','--quiet'],{cwd:tmp});execFileSync('git',['remote','add','origin','https://github.com/user1919191/octafuse-website-demo.git'],{cwd:tmp});
   for(const args of [[path.join(root,'node_modules/astro/bin/astro.mjs'),'build'],['scripts/check-site.mjs'],['scripts/catalog-watch/cli.mjs','smoke']]){
    try{logs.push(execFileSync(process.execPath,args,{cwd:tmp,env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1'},encoding:'utf8',maxBuffer:10*1024*1024,timeout:240000}));}
    catch(e){logs.push(String(e.stdout??'')+String(e.stderr??''));fs.writeFileSync(path.join(dir,'candidate-validation.log'),logs.join('\n'));throw e;}
   }
  }
  fs.writeFileSync(path.join(dir,'candidate-validation.log'),logs.join('\n'));const result={status:'passed',models:n,site_checks:site,validated_files:manifest.files};jsonWrite(path.join(dir,'candidate-validation.json'),result);return result;
 }finally{
  // tmp is a freshly allocated child with no user files or nested repositories.
  assert.ok(path.resolve(tmp).startsWith(path.resolve(root,'.catalog-watch')+path.sep));fs.rmSync(tmp,{recursive:true,force:true});
 }
}
