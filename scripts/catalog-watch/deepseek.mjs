import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv';
import { guardDemo, guardOutput, readJson, strictJson, jsonWrite, sha } from './core.mjs';

export const DEEPSEEK_BASE = 'https://api.deepseek.com';
export function buildExtractionRequest(root, dir, model) {
  const bundle = readJson(path.join(dir, 'bundle.json'));
  const schema = readJson(path.join(root, '.github/catalog-watch/observations.schema.json'));
  const system = fs.readFileSync(path.join(root, '.github/agents/catalog-extractor.md'), 'utf8');
  const user = JSON.stringify({
    task: 'Extract observations as JSON from these official evidence snapshots.',
    mode: bundle.mode, schema,
    sources: bundle.snapshots.map(({ raw, ...source }) => source),
    known_model_ids: Object.fromEntries(Object.entries(bundle.baseline).filter(([file]) => file.startsWith('catalog/models/')).map(([file, base]) => [file, JSON.parse(base.raw).map(r => r.id)])),
    ...(bundle.mode === 'replay' ? { replay_contract: readJson(path.join(root, 'scripts/catalog-watch/fixtures/observations.json')) } : {}),
  }, null, 2);
  if (system.length + user.length > 180000) throw new Error('Extraction input too large');
  return { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' }, stream: false, max_tokens: 12000, temperature: 0, thinking: { type: 'disabled' } };
}

export async function extract(root, dir, { apiKey, model = 'deepseek-flash', request = fetch } = {}) {
  guardDemo(root); guardOutput(root, dir);
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY is missing');
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model)) throw new Error('Invalid model ID');
  const body = buildExtractionRequest(root, dir, model);
  const debug = path.join(dir, 'debug/02-agent'); fs.mkdirSync(debug, { recursive: true });
  fs.writeFileSync(path.join(debug, 'system-prompt.md'), body.messages[0].content);
  fs.writeFileSync(path.join(debug, 'user-input.json'), body.messages[1].content);
  jsonWrite(path.join(debug, 'request.json'), body); // Authorization is deliberately absent.
  jsonWrite(path.join(debug, 'request-meta.json'), { endpoint: `${DEEPSEEK_BASE}/chat/completions`, model, prompt_hash: sha(JSON.stringify(body.messages)), started_at: new Date().toISOString() });
  const started = Date.now();
  let response;
  try {
    response = await request(`${DEEPSEEK_BASE}/chat/completions`, {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(240000),
    });
  } catch (error) {
    jsonWrite(path.join(debug, 'error.json'), { category: 'request_failed', message: error.name, elapsed_ms: Date.now() - started });
    throw new Error(`DeepSeek request failed (${error.name})`);
  }
  const payload = await response.json();
  if (!response.ok) {
    const code = String(payload.error?.code ?? response.status).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    jsonWrite(path.join(debug, 'error.json'), { status: response.status, code, elapsed_ms: Date.now() - started });
    throw new Error(`DeepSeek HTTP ${response.status}, code ${code}`);
  }
  const choice = payload.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || content.length > 250000 || content.includes(apiKey)) throw new Error('Missing/oversized/unsafe DeepSeek content');
  // Persist response content and public usage only; never headers, credentials or hidden reasoning.
  fs.writeFileSync(path.join(debug, 'response-content.json'), content);
  jsonWrite(path.join(debug, 'response-meta.json'), { id: payload.id, model: payload.model, finish_reason: choice.finish_reason, usage: payload.usage, elapsed_ms: Date.now() - started });
  if (choice.finish_reason !== 'stop') throw new Error(`DeepSeek response incomplete: ${choice.finish_reason}`);
  const observations = strictJson(content).parsed;
  const validate = new Ajv({ allErrors: true }).compile(readJson(path.join(root, '.github/catalog-watch/observations.schema.json')));
  if (!validate(observations)) {
    jsonWrite(path.join(debug, 'schema-errors.json'), validate.errors);
    throw new Error('DeepSeek response does not match observations schema; inspect debug artifact');
  }
  if (observations.mode !== readJson(path.join(dir, 'bundle.json')).mode) throw new Error('DeepSeek returned wrong run mode');
  jsonWrite(path.join(dir, 'observations.json'), observations);
  return { model: payload.model, observations: observations.observations.length, unverified: observations.unverified.length, usage: payload.usage };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const root = process.cwd();
  const i = process.argv.indexOf('--dir');
  const dir = path.resolve(i >= 0 ? process.argv[i + 1] : '.catalog-watch/run');
  let apiKey = process.env.DEEPSEEK_API_KEY;
  if (process.argv.includes('--key-stdin')) {
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.resume();
    console.log('Waiting for inference credential on stdin (input hidden)');
    apiKey = await new Promise(resolve => { let text = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', chunk => { text += chunk; if (/[\r\n]/.test(text)) resolve(text.trim()); }); });
  }
  try { console.log(JSON.stringify(await extract(root, dir, { apiKey, model: process.env.DEEPSEEK_MODEL || 'deepseek-flash' }))); process.exit(0); }
  catch (error) { console.error(error.message); process.exit(1); }
}
