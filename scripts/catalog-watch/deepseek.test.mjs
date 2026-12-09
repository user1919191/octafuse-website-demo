import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, readJson, plan, render, DEBUG_REPORT_PATH } from './core.mjs';
import { buildExtractionRequest, extract, DEEPSEEK_BASE } from './deepseek.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function output(t) {
  const parent = path.join(root, '.catalog-watch'); fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, 'deepseek-test-'));
  t.after(() => { assert.ok(dir.startsWith(parent + path.sep)); fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

test('DeepSeek request reads Markdown and supplied evidence without execution tools', async t => {
  const dir = output(t); await collect(root, 'replay', dir);
  const body = buildExtractionRequest(root, dir, 'deepseek-flash');
  assert.equal(body.model, 'deepseek-flash'); assert.equal(body.response_format.type, 'json_object');
  assert.ok(body.messages[0].content.includes('no shell'));
  assert.ok(body.messages[1].content.includes('fixture://'));
  assert.equal(body.tools, undefined);
});

test('DeepSeek extraction keeps the key in Authorization only, preserves output and excludes hidden reasoning', async t => {
  const dir = output(t); await collect(root, 'replay', dir);
  const expected = readJson(path.join(dir, 'observations.json'));
  const request = async (url, options) => {
    assert.equal(url, DEEPSEEK_BASE + '/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-inference-secret');
    assert.equal(options.body.includes('test-inference-secret'), false);
    return { ok: true, json: async () => ({ id: 'test', model: 'deepseek-flash', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(expected), reasoning_content: 'private hidden reasoning fixture' } }], usage: { prompt_tokens: 20, completion_tokens: 30 } }) };
  };
  const result = await extract(root, dir, { apiKey: 'test-inference-secret', request });
  assert.equal(result.observations, 3);
  assert.deepEqual(readJson(path.join(dir, 'observations.json')), expected);
  for (const file of fs.readdirSync(path.join(dir, 'debug/02-agent'))) {
    const content = fs.readFileSync(path.join(dir, 'debug/02-agent', file), 'utf8');
    assert.equal(content.includes('test-inference-secret'), false);
    assert.equal(content.includes('private hidden reasoning fixture'), false);
  }
});

test('API errors preserve only safe status and code', async t => {
  const dir = output(t); await collect(root, 'replay', dir);
  await assert.rejects(extract(root, dir, { apiKey: 'test-secret', request: async () => ({ ok: false, status: 401, json: async () => ({ error: { code: 'invalid_api_key', message: 'contains test-secret' } }) }) }), /401/);
  const error = fs.readFileSync(path.join(dir, 'debug/02-agent/error.json'), 'utf8');
  assert.equal(error.includes('test-secret'), false);
});

test('debug-only PR materializes a report without inventing catalog edits', async t => {
  const dir = output(t), bundle = await collect(root, 'replay', dir, { debugReport: true });
  const p = plan(root, bundle, { schema_version: 1, mode: 'replay', observations: [], unverified: ['No independently supported data differences'] });
  assert.equal(p.operations.length, 0);
  const files = render(bundle, p);
  assert.deepEqual(Object.keys(files), [DEBUG_REPORT_PATH]);
  assert.ok(files[DEBUG_REPORT_PATH].raw.includes('Report-only PR'));
});
