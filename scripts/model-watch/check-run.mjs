import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { guardDemo } from '../catalog-watch/core.mjs';
import { boundedJson } from './cli.mjs';
import {validateCandidate} from './v2.mjs';

guardDemo(process.cwd());
if (process.argv.includes('--result')) {
  const result = boundedJson('.catalog-watch/model-agent/result.json');
  if (!['changes_ready', 'blocked', 'no_change'].includes(result.status)) throw new Error('Invalid terminal outcome');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `has_changes=${result.operations > 0}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `Model outcome: **${result.status}**. Eligible operations: ${result.operations}.\n\n` +
    'See coverage.json for verified, unsupported and missing evidence groups.\n');
  console.log(JSON.stringify(result));
} else {
  const expected = process.env.EXPECTED_MODEL_BASE;
  const actual = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!expected || !/^[0-9a-f]{40}$/.test(expected) || actual !== expected) throw new Error('stale_base: rerun Agent against current default branch');
  // candidate.json is data only; ignore agent-generated code/bundles/patches.
  const incoming = '.catalog-watch/model-incoming/candidate.json';
  const candidate = boundedJson(incoming);
  validateCandidate(candidate);
  const directory = '.catalog-watch/model-agent';
  // Incoming artifacts are never used as output directories or executable code.
  // The normal fresh checkout has no directory here. Fail closed on collision.
  if (fs.existsSync(directory)) throw new Error('Trusted output scratch must be absent before staging');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'candidate.json'), JSON.stringify(candidate, null, 2) + '\n');
  console.log('Trusted default-branch base matches the originating Agent run');
}
