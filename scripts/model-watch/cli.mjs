import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import dns from 'node:dns/promises';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { guardDemo, guardOutput, publicAddress, checkUrl, documentBlocks, collect, plan, render, readJson, sha, stable, jsonWrite, validateCatalog, proxyAgent } from '../catalog-watch/core.mjs';

const DEFAULT_DIR = '.catalog-watch/model-agent';
export const python = () => process.env.MODEL_WATCH_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
export function runPython(root, script, args) {
  return execFileSync(python(), ['-B', path.join(root, 'scripts/model-watch', script), ...args], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
}
export function boundedJson(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('Invalid/oversized candidate file');
  return readJson(file);
}

export function inspect(root, dir) {
  const policy = guardDemo(root); guardOutput(root, dir);
  const registry = readJson(path.join(root, '.github/model-watch/sources.json'));
  const models = fs.readdirSync(path.join(root, 'catalog/models')).filter(n => n.endsWith('.json')).sort().flatMap(name => {
    const file = `catalog/models/${name}`;
    return readJson(path.join(root, file)).map(row => ({ file, id: row.id, vendor: row.vendor,
      write_file_allowed: policy.allowed_model_files.includes(file), context_window: row.context_window,
      max_tokens: row.max_tokens, modalities: row.modalities, pricing: row.pricing }));
  });
  const protectedFiles = ['catalog/providers.json', 'catalog/vendors.json', 'catalog/sources.json',
    '.github/catalog-watch/policy.json', '.github/catalog-watch/observations.schema.json',
    '.github/model-watch/sources.json', 'scripts/catalog-watch/core.mjs', 'scripts/catalog-watch/cli.mjs',
    ...fs.readdirSync(path.join(root, 'scripts/model-watch')).filter(n => /\.(mjs|py)$/.test(n)).map(n => `scripts/model-watch/${n}`),
    ...fs.readdirSync(path.join(root, 'catalog/models')).filter(n => n.endsWith('.json')).map(n => `catalog/models/${n}`)];
  const baseline = Object.fromEntries(protectedFiles.map(file => [file, sha(fs.readFileSync(path.join(root, file)))]));
  const task = { schema_version: 1, repository: policy.repository,
    base_sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    policy, write_sources: readJson(path.join(root, 'catalog/sources.json')).sources,
    discovery_sources: registry.vendors, models, baseline,
    constraints: ['Models only; no Provider edits', 'List/regular time-of-use prices only; no promotions',
      'At least one evidenced currency; no FX', 'Preserve nulls, keys, tiers, CRLF and untouched bytes',
      'Existing policy and validators are authoritative; unsupported operations are report-only'] };
  jsonWrite(path.join(dir, 'task.json'), task);
  return task;
}

// Public official pages only. Pin a validated DNS result to avoid rebinding;
// validate every redirect, cap compressed AND decoded data, enforce wall timeout.
export async function fetchOfficial(input, hosts, hops = 0, deadline = Date.now() + 30000) {
  if (hops > 4) throw new Error('Redirect limit exceeded');
  const url = checkUrl(input, hosts);
  const agent = proxyAgent(url.hostname);
  let lookup;
  if (!agent) {
    let timer;
    const addresses = await Promise.race([dns.lookup(url.hostname, { all: true }), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('DNS deadline exceeded')), Math.max(1, deadline - Date.now()));
    })]).finally(() => clearTimeout(timer));
    if (!addresses.length || !addresses.every(a => publicAddress(a.address))) throw new Error('Non-public DNS');
    const address = addresses.find(a => a.family === 4) || addresses[0];
    lookup = (_host, options, done) => options.all ? done(null, [address]) : done(null, address.address, address.family);
  }
  const response = await new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Octafuse-Model-Watch/1.0', 'Accept-Encoding': 'identity' },
      ...(agent ? { agent } : { lookup }) }, res => {
      const chunks = []; let bytes = 0;
      res.on('data', chunk => { bytes += chunk.length; if (bytes > 8 * 1024 * 1024) req.destroy(new Error('Response limit')); else chunks.push(chunk); });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) }));
    });
    const timer = setTimeout(() => { req.destroy(new Error('Fetch deadline exceeded')); agent?.destroy(); }, Math.max(1, deadline - Date.now()));
    req.on('close', () => clearTimeout(timer)); req.on('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    if (!response.headers.location) throw new Error('Missing redirect location');
    const next = new URL(response.headers.location, url);
    if (!hosts.includes(next.hostname)) throw new Error('Unapproved redirect host: '+next.hostname);
    return fetchOfficial(next.href, hosts, hops + 1, deadline);
  }
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  if (!/text\/|application\/(json|xhtml\+xml)/i.test(response.headers['content-type'] || '')) throw new Error('Unsupported content type');
  let decoded = response.bytes;
  if (decoded[0] === 31 && decoded[1] === 139) decoded = zlib.gunzipSync(decoded, { maxOutputLength: 16 * 1024 * 1024 });
  if (decoded.length > 16 * 1024 * 1024) throw new Error('Decoded response limit');
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(decoded);
  if (/verify you are human|captcha challenge|app-unavailable-in-region/i.test(raw)) throw new Error('Access-blocked page');
  return { raw, original: response.bytes, final_url: url.href, fetched_at: new Date().toISOString(),
    content_type: response.headers['content-type'], body_hash: sha(response.bytes), decoded_hash: sha(raw) };
}

export async function research(root, dir, vendor, url) {
  guardDemo(root); guardOutput(root, dir);
  const config = readJson(path.join(root, '.github/model-watch/sources.json')).vendors[vendor];
  if (!config) throw new Error('Unknown Model vendor');
  const id = `${vendor}-${sha(url).slice(0, 16)}`;
  const folder = path.join(dir, 'debug/01-evidence', id); guardOutput(root, folder);
  fs.mkdirSync(folder, { recursive: true });
  try {
    const result = await fetchOfficial(url, config.hosts);
    fs.writeFileSync(path.join(folder, 'response.raw'), result.original);
    fs.writeFileSync(path.join(folder, 'response.txt'), result.raw);
    jsonWrite(path.join(folder, 'blocks.json'), documentBlocks(result.raw));
    const { raw, original, ...metadata } = result;
    jsonWrite(path.join(folder, 'metadata.json'), { ...metadata, vendor, url,
      purpose: 'discovery/report only; write authority remains catalog/sources.json plus existing policy' });
    return { id, status: 'fetched', final_url: result.final_url };
  } catch (error) {
    jsonWrite(path.join(folder, 'metadata.json'), { vendor, url, status: 'fetch_failed', reason: error.message });
    throw error;
  }
}

export async function prepare(root, dir, candidateFile, { mode = 'live' } = {}) {
  guardDemo(root); guardOutput(root, dir); guardOutput(root, candidateFile);
  boundedJson(candidateFile);
  const approved = path.join(dir, 'approved');
  // Fresh trusted collection, not the agent-provided body, source map or patch.
  const bundle = await collect(root, mode, approved, { debugReport: true });
  runPython(root, 'verify.py', ['--root', root, '--candidate', candidateFile,
    '--bundle', path.join(approved, 'bundle.json'), '--out', approved]);
  const observations = boundedJson(path.join(approved, 'observations.json'));
  const proposal = plan(root, bundle, observations);
  if (proposal.operations.some(op => !op.file.startsWith('catalog/models/') || op.op !== 'set_number')) {
    throw new Error('Model-only workflow cannot publish Provider/structure operations');
  }
  const files = render(bundle, proposal);
  const output = path.join(dir, 'debug/04-diff'); fs.mkdirSync(output, { recursive: true });
  // Reuse the original trusted prepare/manifest and renderer, unchanged.
  execFileSync(process.execPath, ['scripts/catalog-watch/cli.mjs', 'prepare', '--dir', approved], { cwd: root, encoding: 'utf8' });
  for (const file of Object.keys(bundle.baseline).filter(f => f.startsWith('catalog/models/'))) {
    const target = path.join(output, 'complete-files', file); fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, files[file]?.raw ?? bundle.baseline[file].raw);
  }
  const filter = boundedJson(path.join(approved, 'filter-report.json'));
  const hasGaps = filter.rejected.length || proposal.blocked.length || proposal.unverified.length || proposal.source_issues.length ||
    proposal.comparisons.some(item => ['not_comparable', 'blocked'].includes(item.status));
  const result = { schema_version: 1, status: proposal.operations.length ? 'changes_ready' : hasGaps ? 'blocked' : 'no_change',
    operations: proposal.operations.length, blocked: proposal.blocked, rejected: filter.rejected,
    base_sha: proposal.base_sha, fingerprint: proposal.fingerprint,
    limitations: ['live Model discovery remains report-only', 'Existing policy and billing-mode restrictions preserved',
      'Fresh approved sources are independently fetched before publishing; other research pages are not write authority'] };
  jsonWrite(path.join(dir, 'result.json'), result);
  const scope = `# Model Watch: ${result.status}\n\nEligible Model operations: ${result.operations}. ` +
    `Filtered/rejected observations: ${filter.rejected.length}. Discovery candidates (report only): ${filter.discovery_count}.\n\n` +
    'Unsupported billing/schedule conditions and unverified fields remain blocked; the legacy planner status below is not a claim of full coverage.\n\n';
  fs.writeFileSync(path.join(dir, 'report.md'), scope + fs.readFileSync(path.join(approved, 'report.md'), 'utf8'));
  return result;
}

async function main() {
  const root = process.cwd(), args = process.argv.slice(2), command = args.shift();
  const option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
  const dir = path.resolve(option('dir', DEFAULT_DIR));
  guardDemo(root); guardOutput(root, dir);
  if (command?.startsWith('v2-')) {
    const v2 = await import('./v2.mjs');
    const candidatePath=path.resolve(option('candidate',path.join(dir,'candidate.json')));
    guardOutput(root,candidatePath);
    if(command==='v2-inspect') { console.log(JSON.stringify({models:v2.inspectV2(root,dir).models.length})); return; }
    if(command==='v2-check-baseline') {
      const task=boundedJson(path.join(dir,'task.json'));
      for(const [file,hash]of Object.entries(task.baseline))if(sha(fs.readFileSync(path.join(root,file)))!==hash)throw Error('Protected baseline changed: '+file);
      console.log('V2 protected files unchanged');return;
    }
    if(command==='v2-collect') {
      const candidate=fs.existsSync(candidatePath)?v2.validateCandidate(boundedJson(candidatePath)):undefined;
      if(!candidate)jsonWrite(candidatePath,{schema_version:2,requests:[]});
      const b=await v2.collectV2(root,path.join(dir,'research'),candidate);v2.extractV2(root,path.join(dir,'research'));
      console.log(JSON.stringify({sources:b.snapshots.length,failed:b.issues.length}));return;
    }
    if(command==='v2-prepare'||command==='v2-publish') {
      const candidate=v2.validateCandidate(boundedJson(candidatePath));
      const result=await v2.prepareV2(root,dir,candidate);
      if(command==='v2-publish'){const {validateV2}=await import('./validate.mjs');validateV2(root,dir);const {publishV2}=await import('./publish.mjs');console.log(JSON.stringify(await publishV2(root,dir,result)));}
      else console.log(JSON.stringify({status:result.proposal.status,operations:result.proposal.operations.length,blocked:result.proposal.blocked.length}));
      return;
    }
    if(command==='v2-validate'){const {validateV2}=await import('./validate.mjs');console.log(JSON.stringify(validateV2(root,dir)));return;}
    if(command==='v2-ci'){const {verifyCI}=await import('./ci.mjs');console.log(JSON.stringify(await verifyCI(root,dir)));return;}
    throw Error('Unknown V2 command');
  }
  if (command === 'inspect') console.log(JSON.stringify({ models: inspect(root, dir).models.length }));
  else if (command === 'fetch') console.log(JSON.stringify(await research(root, dir, option('vendor'), option('url'))));
  else if (command === 'collect') {
    const bundle = await collect(root, 'live', path.join(dir, 'approved'), { debugReport: true });
    console.log(JSON.stringify({ sources: bundle.snapshots.length, issues: bundle.issues }));
  } else if (command === 'parse') {
    console.log(runPython(root, 'parse.py', ['--bundle', path.join(dir, 'approved/bundle.json'), '--output', path.join(dir, 'candidate.json')]));
  } else if (command === 'prepare') console.log(JSON.stringify(await prepare(root, dir, path.resolve(option('candidate', path.join(dir, 'candidate.json'))))));
  else if (command === 'publish') {
    // Caller must be the trusted publisher job; this repeats fresh verification.
    const result = await prepare(root, dir, path.resolve(option('candidate', path.join(dir, 'candidate.json'))));
    if (!result.operations) { console.log('Report-only run; no data PR'); return; }
    execFileSync(process.execPath, ['scripts/catalog-watch/cli.mjs', 'publish', '--model-only', 'true', '--dir', path.join(dir, 'approved')], { cwd: root, stdio: 'inherit' });
  } else if (command === 'check-baseline') {
    const task = boundedJson(path.join(dir, 'task.json'));
    for (const [file, hash] of Object.entries(task.baseline)) if (sha(fs.readFileSync(path.join(root, file))) !== hash) throw new Error(`Agent modified protected catalog: ${file}`);
    console.log('Protected catalog, source configuration, policy and validators unchanged');
  } else if (command === 'validate') console.log(JSON.stringify(validateCatalog(root)));
  else throw new Error('Commands: inspect, fetch, collect, parse, prepare, publish, check-baseline, validate');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
