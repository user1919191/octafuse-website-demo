import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
export function canonicalGitContent(root,file,raw){
 assert.ok(/^catalog\/models\/[a-z0-9-]+\.json$/.test(file)||file==='debug/catalog-watch/latest.md'||file==='catalog/providers.json','Invalid Git output path');
 const oid=execFileSync('git',['hash-object','-w','--path='+file,'--stdin'],{cwd:root,input:raw,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
 const content=execFileSync('git',['cat-file','blob',oid],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
 if(file.endsWith('.json'))assert.deepEqual(JSON.parse(content),JSON.parse(raw),'Git clean changed JSON semantics');
 return{oid,content};
}
