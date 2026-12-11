import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {guardDemo,jsonWrite} from '../catalog-watch/core.mjs';
export async function verifyCI(root,dir){
 guardDemo(root);const receiptFile=path.join(dir,'publish-result.json');if(!fs.existsSync(receiptFile))return {status:'no_publication'};
 const receipt=JSON.parse(fs.readFileSync(receiptFile));if(!receipt.head)return receipt;
 assert.ok(/^[0-9a-f]{40}$/.test(receipt.head));const until=Date.now()+18*60*1000;const token=process.env.GH_CI_TOKEN||process.env.GH_TOKEN;assert.ok(token,'Trusted CI token required');
 while(Date.now()<until){const response=await fetch(`https://api.github.com/repos/user1919191/octafuse-website-demo/actions/workflows/site-ci.yml/runs?head_sha=${receipt.head}&per_page=20`,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});assert.ok(response.ok,'Unable to read CI');
  const data=await response.json();const run=data.workflow_runs.filter(r=>r.head_sha===receipt.head).sort((a,b)=>b.id-a.id)[0];
  if(run){receipt.ci_run_url=run.html_url;receipt.ci_run_id=run.id;receipt.ci_status=run.status==='completed'?run.conclusion:run.status;jsonWrite(receiptFile,receipt);
   if(run.status==='completed'){assert.equal(run.conclusion,'success','Latest-head Site CI failed');return receipt;}}
  await new Promise(r=>setTimeout(r,15000));
 }
 receipt.ci_status='timeout';jsonWrite(receiptFile,receipt);throw Error('Latest-head CI did not complete within budget');
}
