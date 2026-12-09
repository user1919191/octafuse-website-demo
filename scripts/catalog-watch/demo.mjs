// Full local replay with real site build. Restores the exact original catalog bytes.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { guardDemo, collect, plan, render, readJson, sha, jsonWrite } from './core.mjs';

const root = process.cwd(); guardDemo(root);
const dir = path.join(root, '.catalog-watch/local-e2e');
const run = (file, args) => {
  const result = spawnSync(process.execPath, [file, ...args], { cwd: root, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${file} failed: ${result.status ?? result.error?.message}`);
};
const bundle = await collect(root, 'replay', dir);
const proposal = plan(root, bundle, readJson(path.join(dir, 'observations.json')));
const files = render(bundle, proposal);
const backups = Object.fromEntries(Object.keys(files).map(file => [file, fs.readFileSync(path.join(root, file))]));
let applied = false, succeeded = false;
try {
  run('scripts/catalog-watch/cli.mjs', ['prepare', '--dir', dir]);
  run('scripts/catalog-watch/cli.mjs', ['apply', '--dir', dir]); applied = true;
  run(path.join('node_modules/astro', readJson(path.join(root, 'node_modules/astro/package.json')).bin.astro), ['build']);
  run('scripts/check-site.mjs', []);
  run('scripts/catalog-watch/cli.mjs', ['smoke']);
  succeeded = true;
} finally {
  if (applied) for (const [file, bytes] of Object.entries(backups)) {
    const actual = fs.readFileSync(path.join(root, file));
    if (sha(actual) !== files[file].after_hash) throw new Error(`Concurrent catalog modification detected: ${file}; original bytes retained in local-e2e bundle for manual recovery`);
    fs.writeFileSync(path.join(root, file), bytes);
  }
  jsonWrite(path.join(dir, 'local-result.json'), { succeeded, repository: bundle.repository, mode: 'replay', operations: proposal.operations.length, catalog_restored: applied, github_pr_created: false, remote_deployment_performed: false });
}
console.log('Local replay passed; original catalog bytes restored. No GitHub PR or remote deployment was performed.');
