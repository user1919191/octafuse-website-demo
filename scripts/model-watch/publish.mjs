import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
import {guardDemo,jsonWrite,sha} from '../catalog-watch/core.mjs';import {canonicalGitContent} from './git-content.mjs';
export async function publishV2(root,dir,{bundle,proposal,files},{api}={}){
 guardDemo(root);assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),bundle.base_sha,'Stale checkout');
 if(!proposal.operations.length){const r={status:'no_eligible_changes',blocked:proposal.blocked};jsonWrite(path.join(dir,'publish-result.json'),r);return r;}
 const request=api??(async(route,method='GET',body)=>{
  assert.ok(process.env.GH_TOKEN,'GH_TOKEN required only in publisher');const res=await fetch('https://api.github.com/repos/user1919191/octafuse-website-demo'+route,{method,
   headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  const raw=await res.text();const data=raw?JSON.parse(raw):{};if(!res.ok)throw Error(`GitHub ${res.status} ${data.message??'request failed'}`);return data;
 });
 const repository=await request('');assert.equal(repository.full_name,'user1919191/octafuse-website-demo');
 // Acceptance has a separate recorded session, created by trusted code. No
 // candidate field can select a base branch or authorize publication.
 let base=repository.default_branch;const sessionFile=process.env.MODEL_ACCEPTANCE_SESSION;
 if(sessionFile){const s=JSON.parse(fs.readFileSync(sessionFile));assert.equal(s.repository,repository.full_name);assert.equal(s.base_sha,bundle.base_sha);assert.ok(/^test\/model-v2-[a-z0-9-]+$/.test(s.base));assert.notEqual(s.base,repository.default_branch);base=s.base;}
 const remote=await request('/git/ref/heads/'+encodeURIComponent(base));assert.equal(remote.object.sha,bundle.base_sha,'Stale remote base');
 const branch='automation/model-v2-'+proposal.fingerprint.slice(0,20),headQuery=encodeURIComponent('user1919191:'+branch);
 const existing=await request('/pulls?state=open&head='+headQuery);
 const parent=await request('/git/commits/'+bundle.base_sha);const canonical=Object.entries(files).map(([file,v])=>{
  assert.ok(/^catalog\/models\/[a-z0-9-]+\.json$/.test(file),'Model-only publisher');assert.equal(sha(v.raw),v.after_hash);return{file,...canonicalGitContent(root,file,v.raw)};
 });
 const tree=await request('/git/trees','POST',{base_tree:parent.tree.sha,tree:canonical.map(x=>({path:x.file,mode:'100644',type:'blob',content:x.content}))});
 const proof=await request('/git/trees/'+tree.sha+'?recursive=1');for(const f of canonical)assert.equal(proof.tree.find(x=>x.path===f.file)?.sha,f.oid,'Remote blob differs from validated Git clean output');
 if(existing.length){const pr=existing[0];assert.equal(pr.base.ref,base,'Existing PR base differs');assert.equal(pr.head.repo.full_name,repository.full_name);
  const prior=await request('/git/commits/'+pr.head.sha);assert.equal(prior.tree.sha,tree.sha,'Existing PR has manual or unverified modifications');assert.deepEqual(prior.parents.map(x=>x.sha),[bundle.base_sha]);
  const r={status:'existing_pr',url:pr.html_url,head:pr.head.sha,branch,base,ci_status:'pending'};jsonWrite(path.join(dir,'publish-result.json'),r);return r;}
 const urls=[...new Set(proposal.operations.flatMap(o=>o.evidence.map(e=>e.url)))];
 const commit=await request('/git/commits','POST',{message:`[model-catalog v2] ${proposal.operations.length} verified Model operations\n\n${urls.join('\n')}`,tree:tree.sha,parents:[bundle.base_sha]});
 // Ref retries are idempotent only for this exact immutable commit/tree.
 let ref;try{ref=await request('/git/ref/heads/'+encodeURIComponent(branch));}catch(e){if(!e.message.includes('404'))throw e;}
 if(ref){const prior=await request('/git/commits/'+ref.object.sha);assert.equal(prior.tree.sha,tree.sha,'Existing branch modified');assert.deepEqual(prior.parents.map(x=>x.sha),[bundle.base_sha]);commit.sha=ref.object.sha;}
 else await request('/git/refs','POST',{ref:'refs/heads/'+branch,sha:commit.sha});
 const report=fs.readFileSync(path.join(dir,'report.md'),'utf8');const pr=await request('/pulls','POST',{title:`[model-catalog v2] ${proposal.operations.length} verified Model operations`,head:branch,base,draft:true,body:report.slice(0,55000)+'\n\nHead: '+commit.sha+'\nBlocked groups are not repaired; no auto merge or deployment.'});
 assert.ok(pr.draft&&pr.base.repo.full_name===repository.full_name&&pr.head.sha===commit.sha,'Unexpected PR receipt');
 const result={status:'published_pr',url:pr.html_url,head:pr.head.sha,branch,base,git_blobs:canonical.map(({file,oid})=>({file,oid})),ci_status:'pending'};jsonWrite(path.join(dir,'publish-result.json'),result);
 // GITHUB_TOKEN-created PRs do not necessarily trigger pull_request CI.
 // Explicit workflow_dispatch uses a separate trusted Actions token if needed.
 if(!api){
  try{const token=process.env.GH_CI_TOKEN||process.env.GH_TOKEN;const response=await fetch('https://api.github.com/repos/user1919191/octafuse-website-demo/actions/workflows/site-ci.yml/dispatches',{
   method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'},body:JSON.stringify({ref:branch}),signal:AbortSignal.timeout(30000)});
   assert.equal(response.status,204,'CI dispatch failed');result.ci_status='dispatched';
  }catch(e){result.ci_status='dispatch_failed';result.ci_error=e.message;}
  jsonWrite(path.join(dir,'publish-result.json'),result);
 }
 return result;
}
