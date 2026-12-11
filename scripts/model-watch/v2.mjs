import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {parseTree,findNodeAtLocation,applyEdits} from 'jsonc-parser';
import {guardDemo,guardOutput,strictJson,readJson,sha,stable,jsonWrite,checkUrl} from '../catalog-watch/core.mjs';
import {fetchOfficial,runPython} from './cli.mjs';
import {validateModel,validateProfile,locales} from './contracts.mjs';

export function registry(root){return readJson(path.join(root,'.github/model-watch/registry.json'));}
export function inventory(root){return fs.readdirSync(path.join(root,'catalog/models')).filter(n=>n.endsWith('.json')).sort().flatMap(n=>{
 const file='catalog/models/'+n;return readJson(path.join(root,file)).map(row=>({file,...row}));});}
export function protectedFiles(root){
 const walk=d=>fs.readdirSync(path.join(root,d),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(d+'/'+e.name):[d+'/'+e.name]);
 return [...walk('catalog'),...walk('scripts/model-watch'),...walk('scripts/catalog-watch'),...walk('.github/model-watch'),...walk('.github/catalog-watch'),
 ...walk('.github/workflows'),'docs/model-watch-v2.md','AGENTS.md','.gitattributes','package.json','package-lock.json'];
}
export function inspectV2(root,dir){
 guardDemo(root);guardOutput(root,dir);
 const files=protectedFiles(root);const task={schema_version:2,repository:'user1919191/octafuse-website-demo',base_sha:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
 registry:registry(root),models:inventory(root),baseline:Object.fromEntries(files.map(f=>[f,sha(fs.readFileSync(path.join(root,f)))])),
 constraints:['Model-only; do not modify trusted rules','Pricing pages first, language/currency/region views independently evidenced','No FX or promotions','Fill existing null with evidence; preserve missing keys','Append complete supported Models, no deletion','Never execute incoming parsers in independent verification']};
 jsonWrite(path.join(dir,'task.json'),task);return task;
}
export function validateCandidate(c){
 assert.equal(c.schema_version,2,'V2 candidate required');
 assert.ok(Array.isArray(c.requests)&&c.requests.length<=80,'Request budget exceeded');
 for(const r of c.requests)assert.ok(r&&typeof r.vendor==='string'&&typeof r.url==='string'&&Object.keys(r).every(k=>['vendor','url','locale','scope'].includes(k)),'Invalid source request');
 assert.ok(!c.selected_models || Array.isArray(c.selected_models)&&c.selected_models.length<=500&&c.selected_models.every(x=>typeof x==='string'),'Invalid selected_models');
 return c;
}
export function requestsV2(root,candidate){
 const reg=registry(root);const wanted=candidate?.requests?.length?candidate.requests:Object.entries(reg.vendors).flatMap(([vendor,v])=>v.views.map(view=>({vendor,...view})));
 const seen=new Set();return wanted.map(r=>{
  const v=reg.vendors[r.vendor];assert.ok(v,'Unknown vendor');checkUrl(r.url,v.hosts);
  const configured=v.views.find(x=>x.url===r.url);
  // Follow-up official links are allowed research, but their scope cannot be
  // self-declared by a candidate. A trusted view must establish price scope.
  const scope=configured?.scope??'research-only';const locale=configured?.locale??'unknown';
  const key=r.vendor+' '+r.url;if(seen.has(key))return null;seen.add(key);return{vendor:r.vendor,url:r.url,scope,locale,...(configured?.page_model_id?{page_model_id:configured.page_model_id}:{})};
 }).filter(Boolean);
}
export function priceViewLinks(source,raw,hosts){
 if(source.scope==='research-only')return[];
 const family=u=>{const p=new URL(u);p.pathname=p.pathname.replace(/\/(?:zh(?:-cn)?|en(?:-us)?)\//ig,'/').replace(/\.md$/,'').replace(/\/$/,'');
  for(const key of ['lang','locale','currency'])p.searchParams.delete(key);return p.origin+p.pathname+p.search;};
 const result=[];
 for(const match of raw.matchAll(/href=["']([^"']+)["']/g)){
  let u;try{u=new URL(match[1].replaceAll('&amp;','&'),source.url);checkUrl(u.href,hosts);}catch{continue;}
  if(!/\/(?:zh(?:-cn)?|en(?:-us)?)\/|[?&](?:lang|locale|currency)=/i.test(u.href))continue;
  u.hash='';if(family(u.href)!==family(source.url)||u.href===source.url)continue;
  result.push({...source,url:u.href,locale:u.searchParams.get('locale')||u.searchParams.get('lang')||(/\/zh(?:-cn)?\//i.test(u.pathname)?'zh':'en'),discovered_from:source.url});
 }
 return result.slice(0,8);
}
export async function collectV2(root,dir,candidate,{fetcher=fetchOfficial}={}){
 guardDemo(root);guardOutput(root,dir);const reg=registry(root),models=inventory(root);
 const baseline=Object.fromEntries([...new Set(models.map(m=>m.file)),...fs.readdirSync(path.join(root,'catalog/models')).filter(n=>n.endsWith('.json')).map(n=>'catalog/models/'+n)].map(f=>{const raw=fs.readFileSync(path.join(root,f),'utf8');strictJson(raw);return[f,{raw,hash:sha(raw)}];}));
 const bundle={schema_version:2,repository:'user1919191/octafuse-website-demo',base_sha:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),registry_hash:sha(stable(reg)),baseline,snapshots:[],issues:[]};
 const requests=requestsV2(root,candidate);
 const seenRequests=new Set(requests.map(r=>r.vendor+' '+r.url));
 // Bounded concurrency, not one unbounded Promise per vendor/page.
 let index=0;await Promise.all(Array.from({length:Math.min(3,requests.length)},async()=>{
  while(index<requests.length){const r=requests[index++],v=reg.vendors[r.vendor],id=r.vendor+'-'+sha(r.url).slice(0,16),folder=path.join(dir,'debug/01-evidence',id);fs.mkdirSync(folder,{recursive:true});
   try{const p=await fetcher(r.url,v.hosts);
    for(const alt of priceViewLinks(r,p.raw,v.hosts)){const key=alt.vendor+' '+alt.url;if(requests.length<80&&!seenRequests.has(key)){seenRequests.add(key);requests.push(alt);}}
    const source={...r,source_id:id,raw:p.raw,body_hash:sha(p.raw),fetched_at:p.fetched_at,final_url:p.final_url,
    aliases:v.aliases??{},billing_timezone:v.billing_timezone??null,models:Object.fromEntries(models.filter(m=>m.vendor===r.vendor).map(({file,...m})=>[m.id,m]))};
    checkUrl(p.final_url,v.hosts);fs.writeFileSync(path.join(folder,'response.raw'),p.original??p.raw);fs.writeFileSync(path.join(folder,'response.txt'),p.raw);
    const {raw,...meta}=source;jsonWrite(path.join(folder,'metadata.json'),meta);bundle.snapshots.push(source);
   }catch(e){const issue={...r,source_id:id,status:'fetch_failed',reason:e.message};bundle.issues.push(issue);jsonWrite(path.join(folder,'metadata.json'),issue);}
  }
 }));
 bundle.snapshots.sort((a,b)=>a.source_id.localeCompare(b.source_id));jsonWrite(path.join(dir,'bundle.json'),bundle);return bundle;
}
export function extractV2(root,dir){
 runPython(root,'tables.py',['--bundle',path.join(dir,'bundle.json'),'--output',path.join(dir,'facts.json')]);return readJson(path.join(dir,'facts.json'));
}
const equal=(a,b)=>stable(a)===stable(b);
function unique(facts,field,filter=()=>true){
 const found=facts.filter(f=>f.field===field&&filter(f));if(!found.length)return null;
 assert.ok(new Set(found.map(f=>stable(f.value))).size===1,'Conflicting official facts: '+field);return found[0];
}
function prices(facts,currency){
 const scoped=facts.filter(f=>f.currency===currency&&f.scope!=='research-only');const profiles=new Set(scoped.map(f=>f.scope));assert.ok(profiles.size<=1,'Different regional price scopes cannot be merged');
 assert.ok(!scoped.some(f=>f.calendar_unrepresentable),'schedule/calendar excludes holidays not representable by current JSON');
 const offpeak=scoped.some(f=>f.mode==='off-peak');
 const base=scoped.filter(f=>f.mode===(offpeak?'off-peak':'standard'));
 const receipt=[];const tierFields=['input_price','output_price','cache_read_price','cache_write_price','image_input_price','image_input_cache_price','image_output_price'];
 const input=base.some(f=>f.field==='input_price'),output=base.some(f=>f.field==='output_price');
 if(input||output){assert.ok(input&&output,'Incomplete input/output price group');
  const boundaries=[...new Set(base.filter(f=>tierFields.includes(f.field)).map(f=>f.tier_upto))].sort((a,b)=>a===null?1:b===null?-1:a-b);
  const tiers=boundaries.map(bound=>{const subset=base.filter(f=>f.tier_upto===bound),t={upto:bound};
   for(const key of tierFields){const f=unique(subset,key);if(f){t[key]=f.value;receipt.push(f);}}
   assert.ok(Object.hasOwn(t,'input_price')&&Object.hasOwn(t,'output_price'),'Incomplete tier');return t;});
  const profile={tiers};
  if(base.some(f=>f.token_kind==='image'||f.field.startsWith('image_')))profile.image_billing_mode='token';
  else if(base.some(f=>f.token_kind==='audio'))profile.audio_billing_mode='token';
  if(offpeak){
   const calendars=[...new Set(base.map(f=>f.calendar_text).filter(Boolean))];assert.equal(calendars.length,1,'Ambiguous schedule terms');
   assert.ok(base.every(f=>f.billing_timezone==='UTC'),'Consumer timezone has not been verified');
   const cal=calendars[0];assert.ok(/Monday through Friday/i.test(cal)&&/UTC/.test(cal),'Unsupported calendar days/timezone');
   const periods=[...cal.matchAll(/(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})/g)];assert.ok(periods.length&&periods.length<=8,'Missing peak periods');
   const factors=[];for(const f of receipt){const peak=unique(scoped,f.field,p=>p.mode==='peak'&&p.tier_upto===f.tier_upto);assert.ok(peak&&f.value>0,'Missing peak price');factors.push(peak.value/f.value);}
   assert.equal(new Set(factors).size,1,'Fees have incompatible schedule factors');
   profile.schedule=periods.map(m=>({start:m[1],end:m[2],days:[1,2,3,4,5],factor:factors[0]}));
  }
  return {profile,receipt};
 }
 for(const [mode,rate,min]of [['per_second','price_per_second','minimum_seconds'],['per_character','price_per_character','minimum_characters']]){
  const f=unique(scoped,rate),minimum=unique(scoped,min);if(f){assert.ok(minimum,'Minimum billing quantity requires evidence');return {profile:{audio_billing_mode:mode,audio:{[rate]:f.value,[min]:minimum.value}},receipt:[f,minimum]};}
 }
 const image=unique(scoped,'default');if(image){
  // requested is the reviewed existing image template's consumption policy,
  // never an inferred vendor charge. Dimensions still need their own evidence.
  const shape={default:image.value,uncertain_result_policy:'requested'},proof=[image];
  for(const field of new Set(scoped.filter(f=>/^image\.(by_size|by_quality|by_quality_size|input)\.[A-Za-z0-9.:×x_-]+$/.test(f.field)).map(f=>f.field))){const f=unique(scoped,field),[,branch,key]=field.split('.');
   // Preserve decimal dimension keys such as 1.5k; do not split the tail.
   const tail=field.slice(('image.'+branch+'.').length);shape[branch]??={};shape[branch][tail]=f.value;proof.push(f);
  }
  return {profile:{image_billing_mode:'per_image',image:shape},receipt:proof};
 }
 throw Error('No complete evidenced price group');
}
export function planV2(root,bundle,extracted,candidate){
 guardDemo(root);assert.equal(bundle.registry_hash,sha(stable(registry(root))),'Registry changed');assert.equal(bundle.repository,'user1919191/octafuse-website-demo');
 const reg=registry(root);const all=inventory(root),vendors=new Set(readJson(path.join(root,'catalog/vendors.json')).map(v=>v.key));
 for(const [f,b]of Object.entries(bundle.baseline)){assert.ok(/^catalog\/models\/[a-z0-9-]+\.json$/.test(f));assert.equal(sha(b.raw),b.hash);assert.equal(fs.readFileSync(path.join(root,f),'utf8'),b.raw,'Stale baseline');}
 for(const s of bundle.snapshots){assert.equal(s.body_hash,sha(s.raw));const v=reg.vendors[s.vendor];assert.ok(v);checkUrl(s.url,v.hosts);checkUrl(s.final_url,v.hosts);assert.ok(Date.now()-Date.parse(s.fetched_at)<48*3600000&&Date.now()-Date.parse(s.fetched_at)>-60000,'Stale evidence');}
 const operations=[],blocked=[],comparisons=[];
 const selected=candidate?.selected_models;const groups=new Map();
 for(const f of extracted.facts){if(selected&&!selected.includes(f.model_id))continue;
  const key=f.vendor+'\0'+f.model_id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);
 }
 for(const facts of groups.values()){
   const vendor=facts[0].vendor,id=facts[0].model_id,existing=all.find(m=>m.id===id),modelOpStart=operations.length;
  try{
   assert.ok(!existing||existing.vendor===vendor,'Identity/vendor conflict');
   const validPrices={};let priceEvidence=[];
   for(const currency of ['usd','cny'])try{const p=prices(facts,currency);validPrices[currency]=p.profile;priceEvidence.push(...p.receipt);}catch(e){if(facts.some(f=>f.currency===currency))blocked.push({model_id:id,currency,reason:e.message});}
   // Specs may use a verified schedule price cell as evidence of an actual
   // priced model, while the incompatible price group remains blocked.
   const hasPrice=facts.some(f=>f.field==='input_price'||f.field==='price_per_second'||f.field==='price_per_character'||f.field==='default');
   assert.ok(hasPrice,'No official price evidence for model');
   if(!existing){
    assert.ok(reg.vendors[vendor].capabilities.includes('append_complete_model'),'Model append is not enabled for this vendor');
    assert.ok(Object.keys(validPrices).length,'New model lacks complete representable pricing');
    const modalities={};for(const d of ['input','output']){const f=unique(facts,'modalities',f=>f.direction===d);assert.ok(f,'New model needs evidenced '+d+' modalities');modalities[d]=f.value;}
    const suffix=modalities.output.includes('embedding')?'-embedding':modalities.output.includes('image')?'-image':Object.values(validPrices).some(p=>p.audio_billing_mode==='per_character')?'-audio-tts':Object.values(validPrices).some(p=>p.audio_billing_mode)?'-audio-asr':'';
    const file=`catalog/models/${vendor}${suffix}.json`;assert.ok(Object.hasOwn(bundle.baseline,file),'No existing target type file');
    const copy={en:`Official ${id} model.`,zh:`${id} 官方模型。`,ja:`${id} 公式モデル。`,ko:`${id} 공식 모델.`};
    const row={id,display_name:id,description:copy.en,i18n:copy,vendor,pricing:validPrices,modalities};
    for(const key of ['context_window','max_tokens']){const f=unique(facts,key);if(f)row[key]=f.value;}
    validateModel(row,vendors,{newEntry:true});
    operations.push({op:'append_model',file,identity:id,value:row,evidence:facts.map(f=>f.receipt),risk:'new_model',generated_copy:true});continue;
   }
   const file=existing.file,index=JSON.parse(bundle.baseline[file].raw).findIndex(m=>m.id===id);
   const add=(p,value,receipt)=>{let old=JSON.parse(bundle.baseline[file].raw);for(const k of p){assert.ok(old!==null&&Object.hasOwn(old,k),'Missing key remains outside write scope');old=old[k];}
    comparisons.push({identity:id,file,path:p,before:old,after:value,status:equal(old,value)?'unchanged':'changed'});if(equal(old,value))return;
    assert.ok(reg.vendors[vendor].capabilities.includes(old===null?'fill_existing_null':'update_existing'),'Vendor capability does not permit this edit');
    assert.ok(old===null||typeof old===typeof value,'Type migration forbidden');
    operations.push({op:typeof value==='number'?'replace_scalar':'replace_value',file,path:p,expected:old,value,identity:id,evidence:receipt,risk:typeof old==='number'&&(old===0||value===0||value/old>2||value/old<0.5)?'high':'routine'});
   };
   for(const key of ['context_window','max_tokens']){const f=unique(facts,key);if(f&&Object.hasOwn(existing,key))add([index,key],f.value,[f.receipt]);}
   for(const direction of ['input','output']){const f=unique(facts,'modalities',f=>f.direction===direction);if(f&&Object.hasOwn(existing.modalities??{},direction)){
    const kind=a=>a.includes('embedding')?'embedding':a.includes('image')?'image':a.includes('audio')?'audio':'text';
    if(direction==='output'&&kind(f.value)!==kind(existing.modalities.output)){blocked.push({model_id:id,field:'modalities.output',reason:'Output kind migration requires linked billing structure'});continue;}
    add([index,'modalities',direction],f.value,[f.receipt]);}}
   for(const [cur,profile]of Object.entries(validPrices)){
     const old=existing.pricing?.[cur];if(!old){blocked.push({model_id:id,currency:cur,reason:'Missing currency branch retained; no structure expansion'});continue;}const currencyOpStart=operations.length;
    try{
     if(old.schedule||profile.schedule){assert.ok(old.schedule&&profile.schedule&&old.schedule.length===profile.schedule.length,'schedule shape changed or conditions not independently evidenced');
      for(let si=0;si<profile.schedule.length;si++)for(const k of ['start','end','days','factor'])add([index,'pricing',cur,'schedule',si,k],profile.schedule[si][k],priceEvidence.map(f=>f.receipt));}
     if(profile.tiers){assert.ok(old.tiers?.length===profile.tiers.length,'Changed/unverified tier boundary');
      assert.equal(old.audio_billing_mode,profile.audio_billing_mode,'Audio token modality not independently evidenced');
      assert.equal(old.image_billing_mode,profile.image_billing_mode,'Image token modality not independently evidenced');
      for(let ti=0;ti<profile.tiers.length;ti++){assert.equal(old.tiers[ti].upto,profile.tiers[ti].upto,'Tier boundary mismatch');
       for(const [k,v]of Object.entries(profile.tiers[ti]))if(k!=='upto'&&Object.hasOwn(old.tiers[ti],k))add([index,'pricing',cur,'tiers',ti,k],v,facts.filter(f=>f.currency===cur&&f.field===k&&f.tier_upto===old.tiers[ti].upto).map(f=>f.receipt));}
     }else if(profile.audio){assert.equal(old.audio_billing_mode,profile.audio_billing_mode,'Audio mode mismatch');for(const [k,v]of Object.entries(profile.audio))if(Object.hasOwn(old.audio??{},k))add([index,'pricing',cur,'audio',k],v,priceEvidence.map(f=>f.receipt));
     }else if(profile.image){assert.equal(old.image_billing_mode,'per_image');add([index,'pricing',cur,'image','default'],profile.image.default,priceEvidence.map(f=>f.receipt));
      for(const branch of ['by_size','by_quality','by_quality_size','input'])for(const [key,value]of Object.entries(profile.image[branch]??{})){
       if(Object.hasOwn(old.image[branch]??{},key))add([index,'pricing',cur,'image',branch,key],value,priceEvidence.map(f=>f.receipt));
       else blocked.push({model_id:id,currency:cur,field:'image.'+branch+'.'+key,reason:'New size/quality key filtered; existing structure retained'});
      }
     }
    }catch(e){operations.splice(currencyOpStart);blocked.push({model_id:id,currency:cur,reason:e.message});}
   }
  }catch(e){operations.splice(modelOpStart);blocked.push({model_id:id,reason:e.message});}
 }
 // Reject all conflicting target writes rather than selecting whichever source
 // happened to be read last. Operations are generated only from trusted facts.
 const keys=new Set();for(const op of operations){const k=op.file+':'+stable(op.path??op.identity);assert.ok(!keys.has(k),'Conflicting operation target');keys.add(k);}
 const fingerprint=sha(stable({base:bundle.base_sha,operations:operations.map(({evidence,...op})=>op)}));
 const coveredVendors=new Set(extracted.coverage.map(c=>c.vendor));
 const coverage=[...extracted.coverage,...bundle.issues,...Object.keys(reg.vendors).filter(v=>!coveredVendors.has(v)&&!bundle.issues.some(i=>i.vendor===v)).map(v=>({vendor:v,status:'not_visited'}))];
 const modelCoverage=all.map(m=>{
  const found=extracted.facts.filter(f=>f.vendor===m.vendor&&f.model_id===m.id);const fields=['context_window','max_tokens'].filter(k=>Object.hasOwn(m,k)).map(k=>({field:k,status:found.some(f=>f.field===k)?'observed':m[k]===null?'retained_null_unverified':'no_evidence'}));
  for(const [currency,p]of Object.entries(m.pricing??{}))for(const key of ['input_price','output_price','cache_read_price','cache_write_price','price_per_second','price_per_character','default']){
   const exists=p.tiers?.some(t=>Object.hasOwn(t,key))||Object.hasOwn(p.audio??{},key)||Object.hasOwn(p.image??{},key);if(exists)fields.push({field:key,currency,status:found.some(f=>f.field===key&&f.currency===currency)?'observed':'no_evidence'});
  }
  return{vendor:m.vendor,model_id:m.id,file:m.file,selected:!selected||selected.includes(m.id),fields,operations:operations.filter(o=>o.identity===m.id).length,blocked:blocked.filter(b=>b.model_id===m.id)};
 });
 const complete=coverage.every(c=>c.status==='parsed')&&modelCoverage.every(m=>m.selected&&m.fields.every(f=>f.status==='observed'));
 return{schema_version:2,base_sha:bundle.base_sha,operations,blocked,comparisons,coverage,model_coverage:modelCoverage,coverage_complete:complete,fingerprint,status:operations.length?'changes_ready':blocked.length||!complete?'blocked':'no_change'};
}
export function renderV2(bundle,proposal){
 const files={};for(const file of new Set(proposal.operations.map(o=>o.file))){const before=bundle.baseline[file].raw,{parsed,tree}=strictJson(before),expected=structuredClone(parsed);const edits=[];
  for(const op of proposal.operations.filter(o=>o.file===file&&['replace_scalar','replace_value'].includes(o.op))){const node=findNodeAtLocation(tree,op.path);assert.ok(node&&equal(JSON.parse(before.slice(node.offset,node.offset+node.length)),op.expected),'Expected node differs');
   if(op.op==='replace_scalar')assert.ok(['number','null'].includes(node.type)&&typeof op.value==='number'&&Number.isFinite(op.value),'Unsupported scalar edit');
   else assert.ok((op.path[1]==='modalities'&&Array.isArray(op.value))||(op.path.includes('schedule')&&(Array.isArray(op.value)||typeof op.value==='string')),'Unsupported value edit');
   edits.push({offset:node.offset,length:node.length,content:JSON.stringify(op.value)});
   let obj=expected;for(const k of op.path.slice(0,-1))obj=obj[k];obj[op.path.at(-1)]=op.value;
  }
  edits.sort((a,b)=>a.offset-b.offset);assert.ok(edits.every((e,i)=>!i||edits[i-1].offset+edits[i-1].length<=e.offset),'Overlapping edits');let raw=applyEdits(before,edits);
  for(const op of proposal.operations.filter(o=>o.file===file&&o.op==='append_model')){const t=parseTree(raw),eol=before.includes('\r\n')?'\r\n':'\n';const first=t.children[0];
   const indent=first?raw.slice(raw.lastIndexOf('\n',first.offset)+1,first.offset):'\t';const width=indent||'\t';
   const item=JSON.stringify(op.value,null,width).replaceAll('\n',eol+width);const pos=t.children.length?t.children.at(-1).offset+t.children.at(-1).length:t.offset+1;
   raw=raw.slice(0,pos)+(t.children.length?',':'')+eol+width+item+(t.children.length?'':eol)+raw.slice(pos);expected.push(op.value);
  }
  assert.ok(equal(strictJson(raw).parsed,expected),'Semantic diff does not match plan');assert.equal(raw.endsWith('\n'),before.endsWith('\n'));assert.equal(raw.endsWith('\r\n'),before.endsWith('\r\n'));
  assert.equal(raw.replaceAll('\r\n','').includes('\n'),before.replaceAll('\r\n','').includes('\n'),'Changed EOL');files[file]={raw,before_hash:sha(before),after_hash:sha(raw)};
 }return files;
}
export async function prepareV2(root,dir,candidate){
 validateCandidate(candidate);const approved=path.join(dir,'approved');const bundle=await collectV2(root,approved,candidate);const facts=extractV2(root,approved);const proposal=planV2(root,bundle,facts,candidate),files=renderV2(bundle,proposal);
 const vendors=new Set(readJson(path.join(root,'catalog/vendors.json')).map(v=>v.key));
 for(const [file,v]of Object.entries(files))for(const row of JSON.parse(v.raw))validateModel(row,vendors);
 let patch='';for(const [file,v]of Object.entries(files)){
  const before=path.join(approved,'debug/04-diff/before',file),after=path.join(approved,'debug/04-diff/after',file),complete=path.join(dir,'debug/04-diff/complete-files',file);
  for(const p of [before,after,complete])fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(before,bundle.baseline[file].raw);fs.writeFileSync(after,v.raw);fs.writeFileSync(complete,v.raw);
  const d=spawnSync('git',['diff','--no-index','--no-ext-diff','--',before,after],{encoding:'utf8'});assert.ok([0,1].includes(d.status));patch+=d.stdout;
 }
 const changed=new Set(Object.keys(files));for(const [file,b]of Object.entries(bundle.baseline))if(!changed.has(file)){const p=path.join(dir,'debug/04-diff/complete-files',file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b.raw);}
 jsonWrite(path.join(approved,'proposal.json'),proposal);jsonWrite(path.join(approved,'validated-manifest.json'),{schema_version:2,base_sha:proposal.base_sha,fingerprint:proposal.fingerprint,files:Object.fromEntries(Object.entries(files).map(([f,v])=>[f,{before_hash:v.before_hash,after_hash:v.after_hash}]))});
 jsonWrite(path.join(dir,'coverage.json'),proposal.coverage);jsonWrite(path.join(dir,'model-coverage.json'),proposal.model_coverage);jsonWrite(path.join(dir,'result.json'),{status:proposal.status,operations:proposal.operations.length,blocked:proposal.blocked,coverage_complete:proposal.coverage_complete,base_sha:proposal.base_sha,fingerprint:proposal.fingerprint});
 fs.mkdirSync(path.join(approved,'debug/04-diff'),{recursive:true});fs.writeFileSync(path.join(approved,'debug/04-diff/catalog.patch'),patch||'# No eligible changes\n');
 const report=`# Model V2: ${proposal.status}\n\nEligible operations: ${proposal.operations.length}. Blocked groups: ${proposal.blocked.length}.\n\n## Verified changes\n\n${proposal.operations.map(o=>'- '+o.identity+' '+o.op+' '+JSON.stringify(o.path??[])+' '+JSON.stringify(o.expected)+' → '+(o.op==='append_model'?'complete model':o.value)+'\n'+o.evidence.map(e=>'  - '+e.url+' | '+e.header+' | '+e.cell+' | '+e.body_hash).join('\n')).join('\n')}\n\n## Coverage and gaps\n\n${proposal.blocked.map(b=>'- '+JSON.stringify(b)).join('\n')}\n\n${proposal.coverage.map(c=>'- '+c.vendor+': '+c.status+' '+(c.url??'')+' '+(c.reason??'')).join('\n')}\n`;
 fs.writeFileSync(path.join(dir,'report.md'),report);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 fs.writeFileSync(path.join(dir,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Model V2 调试报告</title><style>body{font:16px/1.6 system-ui;max-width:1200px;margin:32px auto;padding:0 24px;color:#203342}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:10px;text-align:left}a{color:#08657d}</style><h1>Model V2 独立验收</h1><p>状态：${esc(proposal.status)}；操作 ${proposal.operations.length}；阻断 ${proposal.blocked.length}。覆盖完整：${proposal.coverage_complete?'是':'否'}。</p><p>币种由官方标识确认，中英文视图独立取证；活动价不写入。</p><p><a href="report.md">说明</a> · <a href="approved/facts.json">独立事实</a> · <a href="approved/proposal.json">操作与比较</a> · <a href="model-coverage.json">逐模型字段覆盖</a> · <a href="approved/debug/04-diff/catalog.patch">文本 diff</a> · <a href="debug/04-diff/complete-files/catalog/models/">完整 JSON</a></p><table><tr><th>厂商</th><th>来源</th><th>状态</th><th>事实/原因</th></tr>${proposal.coverage.map(c=>`<tr><td>${esc(c.vendor)}</td><td>${c.source_id?`<a href="approved/debug/01-evidence/${esc(c.source_id)}/metadata.json">收据</a> · `:''}${esc(c.url)}</td><td>${esc(c.status)}</td><td>${esc(c.facts??c.reason)}</td></tr>`).join('')}</table><h2>阻断组</h2><pre>${esc(JSON.stringify(proposal.blocked,null,2))}</pre></html>`);
 return{bundle,proposal,files};
}
