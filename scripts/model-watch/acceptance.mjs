// Runs only in a trusted manual workflow. Test branch differs solely in catalog
// data; downloaded agent code is never executed. Same V2 verifier/publisher.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import assert from 'node:assert/strict';
import {guardDemo,jsonWrite,sha} from '../catalog-watch/core.mjs';import {prepareV2} from './v2.mjs';import {validateV2} from './validate.mjs';import {publishV2} from './publish.mjs';import {verifyCI} from './ci.mjs';
const root=process.cwd();guardDemo(root);assert.equal(process.env.GITHUB_REPOSITORY,'user1919191/octafuse-website-demo');assert.equal(process.env.GITHUB_REF,'refs/heads/main','Acceptance must start on trusted main');
const id=process.env.GITHUB_RUN_ID;assert.ok(/^\d+$/.test(id));const mode=process.env.MODEL_ACCEPTANCE_CASE;assert.ok(['numeric-update','null-price','missing-model'].includes(mode));
const dir=path.join(root,'.catalog-watch/acceptance-v2');fs.mkdirSync(dir,{recursive:true});let seq=0;
const git=(args,opts={})=>execFileSync('git',args,{cwd:root,encoding:'utf8',...opts}).trim();
function api(route,method='GET',body){const args=['api','repos/user1919191/octafuse-website-demo'+route,'--method',method];
 if(body!==undefined){const f=path.join(dir,'api-'+(++seq)+'.json');jsonWrite(f,body);args.push('--input',f);}
 const raw=execFileSync('gh',args,{cwd:root,encoding:'utf8',stdio:['pipe','pipe','pipe']});return raw?JSON.parse(raw):null;
}
const codeSha=git(['rev-parse','HEAD']),base='test/model-v2-'+id;
const file='catalog/models/zhipu.json',before=fs.readFileSync(file),rows=JSON.parse(before),index=rows.findIndex(m=>m.id==='glm-ocr');assert.ok(index>=0,'Fixed acceptance identity missing');
const truth=rows[index];if(mode==='missing-model')rows.splice(index,1);else rows[index].pricing.usd.tiers[0].input_price=mode==='null-price'?null:999;
git(['switch','-c',base]);fs.writeFileSync(file,JSON.stringify(rows,null,'\t').replaceAll('\n','\r\n')+'\r\n');git(['add','--',file]);git(['-c','user.name=Model Acceptance','-c','user.email=model-acceptance@example.invalid','commit','-m','test: isolated '+mode+' '+id]);
const dataSha=git(['rev-parse','HEAD']);assert.deepEqual(git(['diff','--name-only',codeSha,dataSha]).split('\n'),[file]);git(['push','origin','HEAD:refs/heads/'+base]);
const session={repository:'user1919191/octafuse-website-demo',base,base_sha:dataSha,code_sha:codeSha,case:mode,baseline_hash:sha(before)};const sessionFile=path.join(dir,'session.json');jsonWrite(sessionFile,session);
api('/actions/workflows/model-catalog.lock.yml/dispatches','POST',{ref:base});
let run;const until=Date.now()+50*60000;
while(Date.now()<until){const list=api('/actions/workflows/model-catalog.lock.yml/runs?branch='+encodeURIComponent(base)+'&event=workflow_dispatch&per_page=10');run=list.workflow_runs.find(r=>r.head_sha===dataSha);
 if(run?.status==='completed')break;await new Promise(r=>setTimeout(r,15000));}
assert.ok(run?.status==='completed'&&run.conclusion==='success','Autonomous acceptance run failed or timed out');jsonWrite(path.join(dir,'agent-run.json'),run);
const incoming=path.join(dir,'incoming');execFileSync('gh',['run','download',String(run.id),'--repo','user1919191/octafuse-website-demo','--name','model-agent-proposals','--dir',incoming],{cwd:root,stdio:'pipe'});
const candidateFile=path.join(incoming,'candidate.json');assert.ok(fs.lstatSync(candidateFile).isFile()&&!fs.lstatSync(candidateFile).isSymbolicLink()&&fs.statSync(candidateFile).size<1024*1024);const candidate=JSON.parse(fs.readFileSync(candidateFile));
const result=await prepareV2(root,path.join(dir,'verified'),candidate);validateV2(root,path.join(dir,'verified'));
const op=result.proposal.operations.find(o=>o.identity===truth.id&&(mode==='missing-model'?o.op==='append_model':o.op==='replace_scalar'&&o.path.at(-1)==='input_price'));
jsonWrite(path.join(dir,'outcome.json'),{mode,target:truth.id,repaired:!!op,operations:result.proposal.operations.length,blocked:result.proposal.blocked,agent_run:run.html_url});
assert.ok(op,'Business target not repaired; report is not a successful acceptance');
process.env.MODEL_ACCEPTANCE_SESSION=sessionFile;const receipt=await publishV2(root,path.join(dir,'verified'),result);assert.ok(['published_pr','existing_pr'].includes(receipt.status));await verifyCI(root,path.join(dir,'verified'));
jsonWrite(path.join(dir,'complete.json'),{status:'passed',mode,agent_run:run.html_url,pr:receipt.url,base,code_sha:codeSha,data_sha:dataSha});
