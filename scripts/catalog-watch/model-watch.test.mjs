import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { inspect, runPython } from '../model-watch/cli.mjs';
import { sha, stable, readJson, documentBlocks, plan, render, collect } from './core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
test('Model Python filters enforce source/currency/promotion/extra-field contract', () => {
  const output = runPython(root, 'test_verify.py', []);
  assert.equal(typeof output, 'string');
});
test('Model parser preserves transposed table columns, modes and evidence locators', () => {
  runPython(root, 'test_parse.py', []);
});
test('Model inventory reports every catalog model without changing policy or catalog', t => {
  const base = path.join(root, '.catalog-watch'); fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'model-inventory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const before = sha(fs.readFileSync(path.join(root, '.github/catalog-watch/policy.json')));
  const task = inspect(root, dir);
  assert.ok(task.models.length > 100);
  assert.ok(task.models.some(m => !m.write_file_allowed));
  assert.equal(task.policy.live_structure_enabled, false);
  assert.equal(sha(fs.readFileSync(path.join(root, '.github/catalog-watch/policy.json'))), before);
  assert.ok(task.models.find(m => m.id === 'deepseek-v4.1-flash').pricing.usd.tiers[0].cache_write_price === null);
  for (const [file, hash] of Object.entries(task.baseline)) assert.equal(sha(fs.readFileSync(path.join(root, file))), hash);
});

test('Python parser/filter and original planner preserve null/CNY/CRLF while editing only an evidenced existing number', t => {
  const base = path.join(root, '.catalog-watch'); fs.mkdirSync(base, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(base, 'model-pipeline-'));
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  for (const folder of ['catalog', '.github/catalog-watch', 'scripts/model-watch']) {
    fs.cpSync(path.join(root, folder), path.join(fixture, folder), { recursive: true });
  }
  execFileSync('git', ['init', '--quiet'], { cwd: fixture });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/user1919191/octafuse-website-demo.git'], { cwd: fixture });
  const file = 'catalog/models/deepseek.json';
  const original = fs.readFileSync(path.join(root, 'scripts/model-watch/fixtures/deepseek-baseline.json'), 'utf8').replace(/\r?\n/g, '\r\n');
  const before = original.replace('"context_window": 1000000', '"context_window": 900000');
  assert.notEqual(before, original);
  fs.writeFileSync(path.join(fixture, file), before);
  const policy = readJson(path.join(fixture, '.github/catalog-watch/policy.json'));
  const config = readJson(path.join(fixture, 'catalog/sources.json')).sources[0];
  const raw = '<table><tr><th colspan="3">MODEL</th><th>deepseek-flash<sup>(1)</sup></th><th>deepseek-v4-pro</th></tr>' +
    '<tr><td colspan="3">CONTEXT LENGTH</td><td colspan="2">1M</td></tr>' +
    '<tr><td colspan="3">MAX OUTPUT</td><td colspan="2">MAXIMUM: 384K</td></tr>' +
    '<tr><td rowspan="2">PRICING</td><td rowspan="2">1M INPUT TOKENS (CACHE MISS)</td><td>OFF-PEAK</td><td>$0.15</td><td>$0.66</td></tr>' +
    '<tr><td>PEAK</td><td>$0.30</td><td>$1.32</td></tr></table>';
  const blocks = documentBlocks(raw), now = new Date().toISOString();
  const baseline = Object.fromEntries(['catalog/providers.json', 'catalog/vendors.json', ...policy.allowed_model_files].map(f => {
    const text = fs.readFileSync(path.join(fixture, f), 'utf8'); return [f, { raw: text, hash: sha(text) }];
  }));
  const bundle = { schema_version: 1, repository: policy.repository, mode: 'live', base_sha: '1'.repeat(40),
    policy_hash: sha(stable(policy)), baseline, snapshots: [{ ...config, url: config.url, final_url: config.url,
      dimensions: { region: config.region, plan: config.plan, mode: config.mode }, raw, blocks,
      body_hash: sha(raw), document_hash: sha(stable(blocks)), fetched_at: now }], issues: [] };
  const dir = path.join(fixture, 'run'); fs.mkdirSync(dir);
  const bundleFile = path.join(dir, 'bundle.json'), candidateFile = path.join(dir, 'candidate.json');
  fs.writeFileSync(bundleFile, JSON.stringify(bundle));
  runPython(fixture, 'parse.py', ['--bundle', bundleFile, '--output', candidateFile]);
  const candidate = readJson(candidateFile);
  candidate.observations[0].data.unsupported_search_price = 99;
  fs.writeFileSync(candidateFile, JSON.stringify(candidate));
  runPython(fixture, 'verify.py', ['--root', fixture, '--candidate', candidateFile, '--bundle', bundleFile, '--out', dir]);
  const observations = readJson(path.join(dir, 'observations.json'));
  assert.equal(observations.observations.some(o => o.data.currency === 'cny'), false);
  const proposal = plan(fixture, bundle, observations);
  assert.equal(proposal.operations.length, 1, JSON.stringify({ blocked: proposal.blocked, observations, filter: readJson(path.join(dir, 'filter-report.json')) }));
  assert.equal(proposal.operations[0].path.at(-1), 'context_window');
  const files = render(bundle, proposal);
  assert.deepEqual(Object.keys(files), [file]);
  assert.equal(files[file].raw, original, 'only the one existing numeric token is restored');
  assert.equal(files[file].raw.replaceAll('\r\n', '').includes('\n'), false);
  assert.equal(JSON.parse(files[file].raw)[0].pricing.usd.tiers[0].cache_write_price, null);
  assert.equal(JSON.stringify(JSON.parse(files[file].raw)[0].pricing.cny), JSON.stringify(JSON.parse(before)[0].pricing.cny));
  assert.ok(readJson(path.join(dir, 'filter-report.json')).filtered.length);
});

test('Model-only publisher rejects replay Provider/structure operations before requesting credentials or network', async t => {
  const parent = path.join(root, '.catalog-watch'); fs.mkdirSync(parent, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(parent, 'model-publish-'));
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  for (const folder of ['catalog', '.github/catalog-watch', 'scripts/catalog-watch/fixtures']) {
    fs.cpSync(path.join(root, folder), path.join(fixture, folder), { recursive: true });
  }
  execFileSync('git', ['init', '--quiet'], { cwd: fixture });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/user1919191/octafuse-website-demo.git'], { cwd: fixture });
  execFileSync('git', ['-c', 'user.name=Model Test', '-c', 'user.email=model-test@example.invalid', 'commit', '--allow-empty', '-m', 'baseline', '--quiet'], { cwd: fixture });
  const dir = path.join(fixture, 'run'); await collect(fixture, 'replay', dir);
  const cli = path.join(root, 'scripts/catalog-watch/cli.mjs');
  execFileSync(process.execPath, [cli, 'prepare', '--dir', dir], { cwd: fixture, encoding: 'utf8' });
  assert.throws(() => execFileSync(process.execPath, [cli, 'publish', '--model-only', 'true', '--allow-replay', 'true', '--dir', dir],
    { cwd: fixture, encoding: 'utf8', env: { ...process.env, GH_TOKEN: '' }, stdio: 'pipe' }),
    error => /Model-only publication requires live Model numeric operations/.test(error.stderr));
});
