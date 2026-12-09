import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collect, plan, render, readJson, sha, strictJson, decimalNormalize, publicAddress, checkUrl, validateCatalog, guardOutput, verifyDeepSeekTable, documentBlocks } from './core.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function sandbox(t) {
  const parent = path.join(repo, '.catalog-watch'); fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'test-'));
  for (const name of ['catalog', '.github/catalog-watch', 'scripts/catalog-watch/fixtures']) fs.cpSync(path.join(repo, name), path.join(root, name), { recursive: true });
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/user1919191/octafuse-website-demo.git'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=Demo Test', '-c', 'user.email=demo-test@example.invalid', 'commit', '--allow-empty', '-m', 'test baseline', '--quiet'], { cwd: root });
  // Remove only the exact directory returned by mkdtemp, resolved under demo scratch.
  t.after(() => { assert.ok(path.resolve(root).startsWith(path.resolve(parent) + path.sep)); fs.rmSync(root, { recursive: true, force: true }); });
  return root;
}
async function fixture(t) {
  const root = sandbox(t), dir = path.join(root, 'run');
  const bundle = await collect(root, 'replay', dir);
  return { root, bundle, observations: readJson(path.join(dir, 'observations.json')) };
}

test('replay proposes update, Model append and Provider append, preserving existing bytes', async t => {
  const { root, bundle, observations } = await fixture(t);
  const proposal = plan(root, bundle, observations);
  assert.equal(proposal.operations.length, 3);
  assert.equal(proposal.blocked.length, 0);
  assert.equal(proposal.unverified.length, 1);
  const files = render(bundle, proposal);
  for (const [file, value] of Object.entries(files)) {
    const before = JSON.parse(bundle.baseline[file].raw), after = JSON.parse(value.raw);
    assert.equal(after.length, before.length + 1);
    if (file.includes('anthropic')) {
      assert.equal(after.find(r => r.id === 'claude-haiku-4.5').context_window, 201000);
      assert.equal(after.at(-1).id, 'demo-catalog-watch-model');
    } else assert.equal(after.at(-1).name, 'DEMO Catalog Watch Provider');
    assert.equal(value.raw.replace(/\r\n/g, '').includes('\n'), false);
    assert.equal(sha(value.raw), value.after_hash);
    fs.writeFileSync(path.join(root, file), value.raw);
  }
  validateCatalog(root);
  const fresh = await collect(root, 'replay', path.join(root, 'second'));
  assert.equal(plan(root, fresh, observations).operations.length, 0, 'second run must be a semantic no-op');
});

test('per-thousand normalization uses exact decimal arithmetic', () => {
  assert.equal(decimalNormalize('0.003', 'USD/1K_tokens', 'input_price', 'usd'), 3);
  assert.equal(decimalNormalize('0.3', 'CNY/1M_tokens', 'input_price', 'cny'), 0.3);
  assert.throws(() => decimalNormalize('128K', 'tokens', 'context_window'));
  assert.throws(() => decimalNormalize('3', 'CNY/1M_tokens', 'input_price', 'usd'));
  assert.throws(() => decimalNormalize('0', 'tokens', 'max_tokens'));
});

test('transposed HTML proof handles shared cells and refuses another model column', () => {
  const raw = '<table><tr><td colspan="3">MODEL</td><td>deepseek-flash<sup>(1)</sup></td><td>deepseek-v4-pro</td></tr><tr><td colspan="3">CONTEXT LENGTH</td><td colspan="2">1M</td></tr><tr><td rowspan="2">PRICING</td><td rowspan="2">1M INPUT TOKENS<br>(CACHE MISS)</td><td>OFF-PEAK</td><td>$0.15</td><td>$0.66</td></tr><tr><td>PEAK</td><td>$0.3</td><td>$1.32</td></tr></table>';
  const blocks = documentBlocks(raw);
  const context = blocks.find(b => b.text.startsWith('CONTEXT LENGTH'));
  assert.equal(verifyDeepSeekTable({ raw }, { data: { field: 'context_window', raw_decimal: '1', unit: 'M_tokens' }, dimensions: { mode: 'standard' } }, 'deepseek-v4-pro', context).column, 4);
  const block = blocks.find(b => b.text.startsWith('PEAK'));
  const obs = { data: { field: 'input_price', currency: 'usd', tier_upto: null, raw_decimal: '1.32', unit: 'USD/1M_tokens' }, dimensions: { mode: 'peak' } };
  assert.equal(verifyDeepSeekTable({ raw }, obs, 'deepseek-v4-pro', block).cell_text, '$1.32');
  obs.data.raw_decimal = '0.3';
  assert.throws(() => verifyDeepSeekTable({ raw }, obs, 'deepseek-v4-pro', block), /column\/value\/unit/);
});

test('strict JSON rejects duplicate keys and JSONC syntax', () => {
  assert.throws(() => strictJson('{"a":1,"a":2}'), /Duplicate/);
  assert.throws(() => strictJson('{"a":1,}'));
  assert.throws(() => strictJson('{/* x */"a":1}'));
});

test('network guard rejects private IPs and unapproved redirects', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '172.16.0.2', '::1', '::ffff:127.0.0.1', 'fc00::1']) assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress('8.8.8.8'), true);
  assert.throws(() => checkUrl('https://evil.example/', ['api-docs.deepseek.com']));
  assert.throws(() => checkUrl('https://user:password@api-docs.deepseek.com/', ['api-docs.deepseek.com']));
  assert.throws(() => checkUrl('https://api-docs.deepseek.com:8443/', ['api-docs.deepseek.com']));
  assert.throws(() => guardOutput(repo, path.resolve(repo, '../octafuse-website')), /inside demo/);
});

test('forged excerpts cannot authorize a change', async t => {
  const { root, bundle, observations } = await fixture(t);
  observations.observations[0].excerpt = 'forged text';
  const p = plan(root, bundle, observations);
  assert.ok(p.blocked.some(x => /Excerpt/.test(x.reason)));
  assert.equal(p.operations.some(x => x.op === 'set_number'), false);
});

test('a mutated baseline file makes the proposal stale', async t => {
  const { root, bundle, observations } = await fixture(t);
  fs.appendFileSync(path.join(root, 'catalog/models/anthropic.json'), ' ');
  assert.throws(() => plan(root, bundle, observations), /Stale baseline/);
});

test('unknown fields and arbitrary file paths never become operations', async t => {
  const { root, bundle, observations } = await fixture(t);
  observations.observations[0].data.field = 'id';
  observations.observations[0].data.file = '../../production.json';
  const p = plan(root, bundle, observations);
  assert.equal(p.operations.some(o => o.op === 'set_number'), false);
  assert.ok(p.blocked.length);
});

test('new entry payload cannot smuggle endpoints or unsupported modality', async t => {
  const { root, bundle, observations } = await fixture(t);
  observations.observations[1].data.modalities.output = ['image'];
  observations.observations[2].data.endpoints.openai.base = 'https://evil.example/v1';
  const p = plan(root, bundle, observations);
  assert.equal(p.operations.length, 1);
  assert.equal(p.blocked.length, 2);
});

test('identical operations deduplicate; conflicting operations do not apply twice', async t => {
  const { root, bundle, observations } = await fixture(t);
  observations.observations.push(structuredClone(observations.observations[0]));
  const p = plan(root, bundle, observations);
  assert.equal(p.operations.filter(o => o.op === 'set_number').length, 1);
});

test('null, missing values and changed boundaries do not use routine writer', async t => {
  const { root, bundle, observations } = await fixture(t);
  const file = 'catalog/models/anthropic.json';
  const rows = JSON.parse(bundle.baseline[file].raw);
  rows.find(r => r.id === 'claude-haiku-4.5').context_window = null;
  const raw = JSON.stringify(rows, null, '\t') + '\n';
  fs.writeFileSync(path.join(root, file), raw); bundle.baseline[file] = { raw, hash: sha(raw) };
  assert.ok(plan(root, bundle, observations).blocked.some(x => /missing\/null/.test(x.reason)));
});

test('snapshot modification is rejected even if JSON remains valid', async t => {
  const { root, bundle, observations } = await fixture(t);
  bundle.snapshots[0].blocks[0].text += ' injected';
  assert.throws(() => plan(root, bundle, observations), /hash mismatch/);
});

test('price branches with schedules and unmatched tier boundaries are blocked', async t => {
  const { root, bundle, observations } = await fixture(t);
  const file = 'catalog/models/anthropic.json';
  const rows = JSON.parse(bundle.baseline[file].raw);
  const target = rows.find(r => r.id === 'claude-haiku-4.5');
  target.pricing.usd.schedule = [{ start: '09:00', end: '10:00', factor: 2, days: [1] }];
  let raw = JSON.stringify(rows, null, '\t') + '\n';
  fs.writeFileSync(path.join(root, file), raw); bundle.baseline[file] = { raw, hash: sha(raw) };
  const obs = observations.observations[0];
  obs.data = { model_id: 'claude-haiku-4.5', field: 'input_price', currency: 'usd', tier_upto: null, raw_decimal: '201000', unit: 'USD/1M_tokens' };
  assert.ok(plan(root, bundle, observations).blocked.some(x => /schedule/.test(x.reason)));
  delete target.pricing.usd.schedule;
  raw = JSON.stringify(rows, null, '\t') + '\n';
  fs.writeFileSync(path.join(root, file), raw); bundle.baseline[file] = { raw, hash: sha(raw) };
  obs.data.tier_upto = 12345;
  assert.ok(plan(root, bundle, observations).blocked.some(x => /tier boundary/.test(x.reason)));
});

test('repository guard refuses the production website remote', async t => {
  const { root, bundle, observations } = await fixture(t);
  execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/OctaFuse/octafuse-website.git'], { cwd: root });
  assert.throws(() => plan(root, bundle, observations), /non-demo origin/);
});

test('UTF-16 node offsets preserve non-ASCII text and inline arrays', async t => {
  const { root, bundle, observations } = await fixture(t);
  const file = 'catalog/models/anthropic.json';
  const raw = bundle.baseline[file].raw.replace('"description": "', '"description": "测试😀 ');
  bundle.baseline[file] = { raw, hash: sha(raw) }; fs.writeFileSync(path.join(root, file), raw);
  const p = plan(root, bundle, observations); const after = render(bundle, p)[file].raw;
  const original = JSON.parse(raw); original.find(r => r.id === 'claude-haiku-4.5').context_window = 201000; original.push(observations.observations[1].data);
  assert.deepEqual(JSON.parse(after), original);
  assert.ok(after.includes('测试😀 '));
});

test('official aliases, token multipliers and peak prices preserve distinct comparison semantics', async t => {
  const root = sandbox(t);
  const file = path.join(root, 'scripts/catalog-watch/fixtures/evidence.json');
  const source = readJson(file);
  source.model_aliases = { 'fixture-official-alias': 'claude-haiku-4.5' };
  source.unit_multipliers = { K_tokens: 1000, M_tokens: 1000000 };
  source.allowed_modes = ['standard', 'off-peak', 'peak']; source.catalog_base_mode = 'off-peak';
  source.blocks = [{ id: 'block-0', text: 'fixture-official-alias CONTEXT LENGTH | 201K | INPUT PEAK | 0.4 USD/1M_tokens |' }];
  fs.writeFileSync(file, JSON.stringify(source));
  const bundle = await collect(root, 'replay', path.join(root, 'run'));
  const common = { type: 'number', source_id: source.source_id, locator: 'block-0', excerpt: 'CONTEXT LENGTH | 201K |' };
  const observations = { schema_version: 1, mode: 'replay', unverified: [], observations: [
    { ...common, dimensions: { region: 'global', plan: 'standard', mode: 'standard' }, data: { model_id: 'fixture-official-alias', field: 'context_window', raw_decimal: '201', unit: 'K_tokens' } },
    { ...common, excerpt: 'INPUT PEAK | 0.4 USD/1M_tokens |', dimensions: { region: 'global', plan: 'standard', mode: 'peak' }, data: { model_id: 'fixture-official-alias', field: 'input_price', currency: 'usd', tier_upto: null, raw_decimal: '0.4', unit: 'USD/1M_tokens' } },
  ] };
  const p = plan(root, bundle, observations);
  assert.equal(p.facts.length, 2); assert.equal(p.operations.length, 1);
  assert.equal(p.facts[0].value, 201000);
  assert.equal(p.comparisons[1].status, 'not_comparable');
  assert.equal(p.comparisons[1].mode, 'peak'); assert.equal(p.comparisons[1].before, null);
});

test('publisher reconstructs the patch, creates only a demo draft PR and keeps write credentials out of artifacts', async t => {
  const { root, bundle } = await fixture(t);
  const dir = path.join(root, 'run');
  const cli = path.join(repo, 'scripts/catalog-watch/cli.mjs');
  execFileSync(process.execPath, [cli, 'prepare', '--dir', dir], { cwd: root });
  const mock = path.join(root, 'mock-github.mjs');
  fs.writeFileSync(mock, `
import assert from 'node:assert/strict';
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  assert.equal(url.origin, 'https://api.github.com');
  assert.ok(url.pathname.startsWith('/repos/user1919191/octafuse-website-demo'));
  const route = url.pathname.slice('/repos/user1919191/octafuse-website-demo'.length);
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : undefined;
  let data, status = 200;
  if (route === '') data = { full_name: 'user1919191/octafuse-website-demo', default_branch: 'main' };
  else if (route === '/git/ref/heads/main') data = { object: { sha: '${bundle.base_sha}' } };
  else if (route === '/pulls' && method === 'GET') data = [];
  else if (route === '/git/commits/${bundle.base_sha}') data = { tree: { sha: 'baseline-tree' } };
  else if (route === '/git/trees') {
    assert.deepEqual(body.tree.map(t=>t.path).sort(), ['catalog/models/anthropic.json','catalog/providers.json']);
    assert.ok(body.tree.every(t=>t.mode === '100644' && t.type === 'blob'));
    data = { sha: 'proposal-tree' };
  } else if (route.startsWith('/git/ref/heads/automation')) { status = 404; data = { message: 'Not Found' }; }
  else if (route === '/git/commits' && method === 'POST') { assert.deepEqual(body.parents, ['${bundle.base_sha}']); data = { sha: 'proposal-commit' }; }
  else if (route === '/git/refs') { assert.ok(body.ref.startsWith('refs/heads/automation/catalog-demo-')); data = {}; }
  else if (route === '/pulls' && method === 'POST') {
    assert.equal(body.draft, true); assert.equal(body.base, 'main');
    assert.ok(body.title.includes('replay')); assert.ok(body.body.includes('fixture://'));
    data = { draft: true, html_url: 'https://github.com/user1919191/octafuse-website-demo/pull/1', base: { repo: { full_name: 'user1919191/octafuse-website-demo' } }, head: { sha: 'proposal-commit' } };
  } else throw new Error('Unexpected request ' + method + ' ' + route);
  return { ok: status < 400, status, json: async()=>data };
};`);
  execFileSync(process.execPath, ['--import', pathToFileURL(mock).href, cli, 'publish', '--dir', dir, '--allow-replay', 'true'], { cwd: root, env: { ...process.env, GH_TOKEN: 'mock-token-not-a-real-secret' } });
  const receipt = readJson(path.join(dir, 'publish-result.json'));
  assert.equal(receipt.status, 'published_pr');
  assert.equal(fs.readFileSync(path.join(dir, 'publish-result.json'), 'utf8').includes('mock-token'), false);
  assert.equal(fs.readFileSync(path.join(root, 'catalog/providers.json'), 'utf8'), bundle.baseline['catalog/providers.json'].raw);
});
