import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { REPOSITORY, guardDemo, guardOutput, readJson, sha, stable, strictJson, collect, plan, render, validateCatalog, report, debugReport, jsonWrite } from './core.mjs';
import { canonicalGitContent } from '../model-watch/git-content.mjs';

const root = process.cwd();
const args = process.argv.slice(2);
const command = args.shift();
const option = (key, fallback) => { const i = args.indexOf(`--${key}`); return i < 0 ? fallback : args[i + 1]; };
const dir = path.resolve(option('dir', '.catalog-watch/run'));
function inputs() {
  const bundle = readJson(path.join(dir, 'bundle.json'));
  const observations = strictJson(fs.readFileSync(path.join(dir, 'observations.json'), 'utf8')).parsed;
  const proposal = plan(root, bundle, observations);
  return { bundle, observations, proposal, files: render(bundle, proposal) };
}
function manifest(proposal, files) {
  return { schema_version: 1, repository: REPOSITORY, base_sha: proposal.base_sha, fingerprint: proposal.fingerprint, proposal_hash: sha(stable(proposal)), files: Object.fromEntries(Object.entries(files).map(([f, v]) => [f, { before_hash: v.before_hash, after_hash: v.after_hash }])) };
}
function checkManifest(proposal, files) {
  if (stable(manifest(proposal, files)) !== stable(readJson(path.join(dir, 'validated-manifest.json')))) throw new Error('Validated manifest differs from independently reconstructed result');
}

async function github(route, method = 'GET', body) {
  const token = process.env.GH_TOKEN;
  if (!token) throw new Error('GH_TOKEN is required only for PR publication');
  const res = await fetch(`https://api.github.com/repos/${REPOSITORY}${route}`, {
    method, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`GitHub ${method} ${route}: ${res.status} ${data.message ?? 'failed'}`);
  return data;
}

async function publish() {
  guardDemo(root);
  const { bundle, proposal, files } = inputs(); checkManifest(proposal, files);
  const modelOnly = option('model-only', 'false') === 'true';
  if (modelOnly) {
    if (bundle.mode !== 'live' || proposal.operations.some(op => op.op !== 'set_number' || !op.file.startsWith('catalog/models/'))) throw new Error('Model-only publication requires live Model numeric operations');
    if (!proposal.operations.length) { jsonWrite(path.join(dir, 'publish-result.json'), { status: 'no_change' }); return; }
  }
  if (!Object.keys(files).length) { jsonWrite(path.join(dir, 'publish-result.json'), { status: 'no_change' }); console.log('No eligible changes; no PR'); return; }
  if (bundle.mode === 'replay' && option('allow-replay', 'false') !== 'true') throw new Error('Replay publication needs explicit --allow-replay true');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (head !== bundle.base_sha) throw new Error('Checkout does not match proposal base');
  const repo = await github('');
  if (repo.full_name !== REPOSITORY) throw new Error('GitHub response is not demo repository');
  const baseBranch = repo.default_branch;
  const base = await github(`/git/ref/heads/${encodeURIComponent(baseBranch)}`);
  if (base.object.sha !== bundle.base_sha) throw new Error('stale_base: default branch advanced; rerun collection');
  const open = await github('/pulls?state=open&per_page=100');
  const prefix = modelOnly ? '[model-catalog]' : bundle.mode === 'replay' ? '[catalog-demo replay]' : '[catalog-demo live]';
  const existing = open.find(p => p.title.startsWith(prefix) && p.head.repo?.full_name === REPOSITORY);
  if (existing) {
    console.log(`Existing demo PR retained without overwriting: ${existing.html_url}`);
    jsonWrite(path.join(dir, 'publish-result.json'), { status: 'existing_pr', url: existing.html_url }); return;
  }
  const branch = `automation/${modelOnly ? 'model-catalog' : 'catalog-demo'}-${proposal.fingerprint.slice(0, 20)}-${bundle.base_sha.slice(0, 7)}`;
  const closed = await github(`/pulls?state=closed&head=${encodeURIComponent(REPOSITORY.split('/')[0] + ':' + branch)}&per_page=100`);
  if (closed.some(p => !p.merged_at && Date.now() - Date.parse(p.closed_at) < 30 * 86400000)) {
    jsonWrite(path.join(dir, 'publish-result.json'), { status: 'cooldown' }); console.log('Closed proposal is in cooldown'); return;
  }
  // Same-fingerprint stale branch after a failed PR call is safe to reuse only if its tree matches.
  const commit = await github(`/git/commits/${bundle.base_sha}`);
  const tree = await github('/git/trees', 'POST', { base_tree: commit.tree.sha, tree: Object.entries(files).map(([file, value]) => ({ path: file, mode: '100644', type: 'blob', content: canonicalGitContent(root, file, value.raw).content })) });
  let branchRef;
  try { branchRef = await github(`/git/ref/heads/${encodeURIComponent(branch)}`); } catch (error) { if (!error.message.includes(': 404')) throw error; }
  let commitSha;
  if (branchRef) {
    const old = await github(`/git/commits/${branchRef.object.sha}`);
    if (old.tree.sha !== tree.sha || old.parents.length !== 1 || old.parents[0].sha !== bundle.base_sha) throw new Error('Existing branch changed; refusing overwrite');
    commitSha = old.sha;
  } else {
    const created = await github('/git/commits', 'POST', { message: `${prefix} ${proposal.operations.length} verified proposal operations`, tree: tree.sha, parents: [bundle.base_sha] });
    commitSha = created.sha;
    await github('/git/refs', 'POST', { ref: `refs/heads/${branch}`, sha: commitSha });
  }
  // No auto merge, no workflow changes, no other repository endpoint is constructed.
  const pr = await github('/pulls', 'POST', { title: `${prefix} ${modelOnly ? 'Verified Model updates' : proposal.operations.length ? 'Provider / Model proposal' : 'Debug evidence report (no eligible data changes)'}`, head: branch, base: baseBranch, draft: true, body: (proposal.debug_report ? debugReport(proposal) : report(proposal)) + `\n\nHead: ${commitSha}\n<!-- catalog-demo:${proposal.fingerprint} -->\n` });
  if (!pr.draft || pr.base.repo.full_name !== REPOSITORY || pr.head.sha !== commitSha) throw new Error('Unexpected PR receipt');
  jsonWrite(path.join(dir, 'publish-result.json'), { status: 'published_pr', url: pr.html_url, head: pr.head.sha });
  console.log(pr.html_url);
}

try {
  guardDemo(root);
  guardOutput(root, dir);
  if (command === 'collect') {
    const bundle = await collect(root, option('mode', 'replay'), dir, { debugReport: option('debug-report', 'false') === 'true' });
    console.log(JSON.stringify({ mode: bundle.mode, sources: bundle.snapshots.length, issues: bundle.issues }));
  } else if (command === 'check-observations') {
    const { proposal } = inputs();
    console.log(JSON.stringify({ operations: proposal.operations.length, blocked: proposal.blocked }));
  } else if (command === 'prepare') {
    const { bundle, proposal, files } = inputs();
    jsonWrite(path.join(dir, 'proposal.json'), proposal);
    jsonWrite(path.join(dir, 'validated-manifest.json'), manifest(proposal, files));
    fs.writeFileSync(path.join(dir, 'report.md'), proposal.debug_report ? debugReport(proposal) : report(proposal));
    jsonWrite(path.join(dir, 'debug/03-parse/observations.json'), readJson(path.join(dir, 'observations.json')));
    jsonWrite(path.join(dir, 'debug/03-parse/facts.json'), proposal.facts);
    jsonWrite(path.join(dir, 'debug/03-parse/comparison.json'), proposal.comparisons);
    jsonWrite(path.join(dir, 'debug/03-parse/issues.json'), { blocked: proposal.blocked, unverified: proposal.unverified, source_issues: proposal.source_issues });
    let patch = '';
    for (const [file, value] of Object.entries(files)) {
      const before = path.join(dir, 'debug/04-diff/before', file), after = path.join(dir, 'debug/04-diff/after', file);
      fs.mkdirSync(path.dirname(before), { recursive: true }); fs.mkdirSync(path.dirname(after), { recursive: true });
      fs.writeFileSync(before, bundle.baseline[file]?.raw ?? bundle.debug_report_base ?? ''); fs.writeFileSync(after, value.raw);
      let diff;
      try { diff = execFileSync('git', ['diff', '--no-index', '--no-ext-diff', '--', before, after], { encoding: 'utf8' }); }
      catch (error) { if (error.status !== 1) throw error; diff = error.stdout; }
      patch += diff.replace(/^diff --git .*$/m, `diff --git a/${file} b/${file}`).replace(/^--- .*$/m, `--- a/${file}`).replace(/^\+\+\+ .*$/m, `+++ b/${file}`) + '\n';
    }
    fs.mkdirSync(path.join(dir, 'debug/04-diff'), { recursive: true }); fs.writeFileSync(path.join(dir, 'debug/04-diff/catalog.patch'), patch || '# No catalog or debug report file differences\n');
    console.log(JSON.stringify({ status: proposal.status, operations: proposal.operations.length, blocked: proposal.blocked.length }));
  } else if (command === 'apply') {
    const { proposal, files } = inputs(); checkManifest(proposal, files);
    // Reconstruct from observations; never consume arbitrary patch text from artifacts.
    const written = [];
    try {
      for (const [file, value] of Object.entries(files)) {
        const target = path.join(root, file);
        if (fs.existsSync(target) && (!fs.lstatSync(target).isFile() || fs.lstatSync(target).isSymbolicLink())) throw new Error('Not a regular source file');
        written.push([target, fs.existsSync(target) ? fs.readFileSync(target) : null]);
        guardOutput(root, target); fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, value.raw, 'utf8');
      }
      console.log(JSON.stringify(validateCatalog(root)));
    } catch (error) { for (const [target, bytes] of written) { if (bytes === null) fs.rmSync(target, { force: true }); else fs.writeFileSync(target, bytes); } throw error; }
  } else if (command === 'validate-catalog') console.log(JSON.stringify(validateCatalog(root)));
  else if (command === 'publish') await publish();
  else if (command === 'smoke') {
    const expectedModels = fs.readdirSync(path.join(root, 'catalog/models')).filter(f => f.endsWith('.json')).flatMap(f => readJson(path.join(root, 'catalog/models', f)));
    for (const name of ['models', 'providers']) {
      const built = readJson(path.join(root, 'dist/api/catalog', name));
      const expected = name === 'models' ? expectedModels : readJson(path.join(root, 'catalog/providers.json'));
      if (built.count !== expected.length) throw new Error(`Built ${name} count mismatch`);
      const key = name === 'models' ? 'id' : 'name';
      for (const item of expected) {
        const actual = built.items.find(x => x[key] === item[key]);
        if (!actual) throw new Error(`Built entry missing: ${item[key]}`);
        for (const field of name === 'models' ? ['pricing', 'context_window', 'max_tokens', 'modalities'] : ['endpoints']) if (stable(actual[field]) !== stable(item[field])) throw new Error(`Built field differs: ${item[key]}.${field}`);
      }
    }
    console.log('Built demo catalog API content matches source records');
  } else throw new Error('Commands: collect, check-observations, prepare, apply, validate-catalog, publish, smoke');
} catch (error) { console.error(error.message); process.exitCode = 1; }
