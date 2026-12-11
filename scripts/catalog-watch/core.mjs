import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import Ajv from 'ajv';
import { parseTree, findNodeAtLocation, applyEdits } from 'jsonc-parser';

export const REPOSITORY = 'user1919191/octafuse-website-demo';
export const DEBUG_REPORT_PATH = 'debug/catalog-watch/latest.md';
export const sha = value => crypto.createHash('sha256').update(value).digest('hex');
export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export const stable = value => JSON.stringify(value, (_key, val) => val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.keys(val).sort().map(k => [k, val[k]])) : val);
const fail = message => { throw new Error(message); };
const assert = (ok, message) => { if (!ok) fail(message); };
const equal = (a, b) => stable(a) === stable(b);
const jsonWrite = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n'); };
export { jsonWrite };

export function guardOutput(root, target) {
  const resolvedRoot = fs.realpathSync(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(path.resolve(root), resolvedTarget);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Output must stay inside demo checkout');
  let existing = resolvedTarget;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const realRelative = path.relative(resolvedRoot, fs.realpathSync(existing));
  assert(!realRelative.startsWith('..') && !path.isAbsolute(realRelative), 'Output symlink escapes demo checkout');
}

export function guardDemo(root) {
  const policy = readJson(path.join(root, '.github/catalog-watch/policy.json'));
  assert(policy.repository === REPOSITORY, 'Repository policy must be the demo repository');
  assert(!process.env.GITHUB_REPOSITORY || process.env.GITHUB_REPOSITORY === REPOSITORY, 'Refusing non-demo GITHUB_REPOSITORY');
  const remote = execFileSync('git', ['config', '--get', 'remote.origin.url'], { cwd: root, encoding: 'utf8' }).trim()
    // gh-aw and setup-node rewrite the remote with an embedded token; compare the repository, not the credentials.
    .replace(/^(https:\/\/)[^@/]+@/i, '$1');
  assert([`https://github.com/${REPOSITORY}.git`, `https://github.com/${REPOSITORY}`, `git@github.com:${REPOSITORY}.git`].includes(remote), 'Refusing non-demo origin');
  return policy;
}

// Reject duplicate keys as well as JSONC features. parseTree offsets are UTF-16 offsets.
export function strictJson(raw) {
  const parsed = JSON.parse(raw);
  const errors = [];
  const tree = parseTree(raw, errors, { disallowComments: true, allowTrailingComma: false });
  assert(tree && errors.length === 0, 'Invalid strict JSON');
  function visit(node) {
    if (node.type === 'object') {
      const keys = node.children.map(p => p.children[0].value);
      assert(new Set(keys).size === keys.length, 'Duplicate JSON key');
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  return { parsed, tree };
}

export function publicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || a === 198 || a === 203);
  }
  // Deliberately narrow: IPv4-mapped, local and non-global IPv6 are rejected.
  return family === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !address.toLowerCase().startsWith('2001:db8:');
}

export function checkUrl(input, hosts) {
  const url = new URL(input);
  assert(url.protocol === 'https:' && !url.username && !url.password && !url.port, 'Only credential-free default-port HTTPS is allowed');
  assert(hosts.includes(url.hostname) && !net.isIP(url.hostname), 'Unapproved URL host');
  return url;
}

// Confined runners (GitHub Actions + awf) expose an HTTP CONNECT proxy and block
// every direct egress, so honour HTTPS_PROXY when present. Without a proxy the
// hardened direct path (pinned DNS, public-address check) is unchanged.
export class TunnelAgent extends https.Agent {
  constructor(hostname, endpoint, deadlineMs = 10000) {
    super({ keepAlive: false });
    this.targetHost = hostname;
    this.endpoint = endpoint;
    this.deadlineMs = deadlineMs;
    this.pending = new Set();
  }

  createConnection(_options, callback) {
    const socket = net.connect(Number(this.endpoint.port) || 3128, this.endpoint.hostname, () => {
      socket.write(`CONNECT ${this.targetHost}:443 HTTP/1.1\r\nHost: ${this.targetHost}:443\r\n\r\n`);
    });
    this.pending.add(socket);
    let completed = false;
    const finish = (error, connection) => {
      if (completed) return;
      completed = true; clearTimeout(timer); this.pending.delete(socket);
      socket.removeListener('close', onClose);
      socket.removeListener('data', handshake);
      if (error) socket.destroy();
      callback(error, connection);
    };
    const onClose = () => finish(new Error('Proxy closed before TLS handshake'));
    const timer = setTimeout(() => finish(new Error('Proxy CONNECT/TLS deadline exceeded')), this.deadlineMs);
    socket.on('close', onClose);
    let buffer = '';
    const handshake = chunk => {
      buffer += chunk.toString('latin1');
      const boundary = buffer.indexOf('\r\n\r\n');
      if (boundary === -1) {
        if (buffer.length > 16384) finish(new Error('Proxy handshake too large'));
        return;
      }
      socket.removeListener('data', handshake);
      const status = buffer.slice(0, buffer.indexOf('\r\n'));
      if (!/^HTTP\/1\.[01] 200/i.test(status)) { finish(new Error('Proxy CONNECT rejected')); return; }
      const rest = buffer.slice(boundary + 4);
      if (rest) socket.unshift(Buffer.from(rest, 'latin1'));
      const connection = tls.connect({ socket, servername: this.targetHost });
      connection.once('secureConnect', () => finish(null, connection));
      connection.on('error', error => finish(error));
    };
    socket.on('data', handshake);
    socket.on('error', error => finish(error));
  }

  destroy() { for (const socket of this.pending) socket.destroy(); this.pending.clear(); super.destroy(); }
}

export function proxyAgent(hostname) {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!proxy) return null;
  return new TunnelAgent(hostname, new URL(proxy));
}

async function fetchPage(input, source, policy, hops = 0, deadline = Date.now() + policy.timeout_ms) {
  assert(hops <= 4, 'Too many redirects');
  const url = checkUrl(input, source.allowed_hosts);
  const agent = proxyAgent(url.hostname);
  let lookup;
  if (!agent) {
    let dnsTimer;
    const addresses = await Promise.race([dns.lookup(url.hostname, { all: true }), new Promise((_, reject) => {
      dnsTimer = setTimeout(() => reject(new Error('DNS deadline exceeded')), Math.max(1, deadline - Date.now()));
    })]).finally(() => clearTimeout(dnsTimer));
    assert(addresses.length && addresses.every(a => publicAddress(a.address)), 'Non-public DNS result');
    const chosen = addresses.find(a => a.family === 4) ?? addresses[0];
    lookup = (_host, options, callback) => options.all ? callback(null, [chosen]) : callback(null, chosen.address, chosen.family);
  }
  assert(Date.now() < deadline, 'Fetch deadline exceeded');
  const result = await new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { 'User-Agent': 'Octafuse-Demo-Catalog-Watch/1.0', Accept: 'text/html, application/json, text/plain', 'Accept-Encoding': 'identity' },
      ...(agent ? { agent } : { lookup }),
    }, response => {
      const chunks = []; let bytes = 0;
      response.on('data', chunk => { bytes += chunk.length; if (bytes > policy.max_response_bytes) request.destroy(new Error('Response too large')); else chunks.push(chunk); });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    const timer = setTimeout(() => { request.destroy(new Error('Fetch deadline exceeded')); agent?.destroy(); }, Math.max(1, deadline - Date.now()));
    request.on('close', () => clearTimeout(timer));
    request.on('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(result.status)) {
    assert(result.headers.location, 'Redirect without Location');
    return fetchPage(new URL(result.headers.location, url).href, source, policy, hops + 1, deadline);
  }
  assert(result.status === 200, `HTTP ${result.status}`);
  assert(/text\/|application\/(json|xhtml\+xml)/i.test(result.headers['content-type'] ?? ''), 'Unsupported content type');
  assert(!result.headers['content-encoding'] || result.headers['content-encoding'] === 'identity', 'Unexpected content encoding');
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(result.body);
  assert(raw.includes(source.marker) && !/verify you are human|captcha challenge|just a moment\.\.\./i.test(raw), 'Missing page marker or blocked page');
  return { raw, final_url: url.href, status: result.status, body_hash: sha(result.body) };
}

function decodeHtml(text) {
  return text.replace(/&#(x[0-9a-f]+|\d+);/gi, (_m, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n)))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
export function documentBlocks(raw) {
  const textOf = html => decodeHtml(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(td|th)>/gi, ' | ').replace(/<\/(tr|p|h[1-6]|li|section|table)>/gi, '\n').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n').map(t => t.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const blocks = textOf(raw).map((text, i) => ({ id: `block-${i}`, text }));
  // A whole-table block preserves column identities for transposed pricing tables.
  for (const match of raw.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) blocks.push({ id: `block-${blocks.length}`, text: textOf(match[0]).join('\n') });
  return blocks;
}

// Fixed-source proof for the official transposed table, including rowspan/colspan.
// A model must still provide an exact quote. The script independently checks its column and value.
export function verifyDeepSeekTable(source, obs, officialId, block) {
  const tables = [...source.raw.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m => m[0]);
  for (const table of tables) {
    const tableText = documentBlocks(table).at(-1)?.text;
    if (!tableText?.includes(block.text)) continue;
    const grid = [];
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    assert(rows.length <= 200, 'Table too large');
    for (const [r, match] of rows.entries()) {
      grid[r] ??= []; let column = 0;
      for (const cell of match[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
        while (grid[r][column]) column++;
        const rowspan = Number(cell[1].match(/rowspan=["']?(\d+)/i)?.[1] ?? 1);
        const colspan = Number(cell[1].match(/colspan=["']?(\d+)/i)?.[1] ?? 1);
        assert(rowspan > 0 && rowspan <= 50 && colspan > 0 && column + colspan <= 20, 'Unsupported table span');
        const text = decodeHtml(cell[2].replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '').replace(/<br\s*\/?\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
        for (let dr = 0; dr < rowspan; dr++) for (let dc = 0; dc < colspan; dc++) {
          grid[r + dr] ??= [];
          assert(!grid[r + dr][column + dc], 'Overlapping table spans');
          grid[r + dr][column + dc] = { text, row: r, column };
        }
        column += colspan;
      }
    }
    const header = grid.find(row => row[0]?.text === 'MODEL');
    if (!header) continue;
    const column = header.findIndex(cell => cell?.text === officialId);
    if (column < 0) continue;
    const d = obs.data;
    const spec = ['context_window', 'max_tokens'].includes(d.field);
    const targetRows = grid.map((cells, row) => ({ cells, row })).filter(({ cells }) => {
      if (spec) return cells[0]?.text === (d.field === 'context_window' ? 'CONTEXT LENGTH' : 'MAX OUTPUT');
      const label = cells[1]?.text ?? '';
      const matchField = d.field === 'input_price' ? label.includes('CACHE MISS') : d.field === 'cache_read_price' ? label.includes('CACHE HIT') : d.field === 'output_price' ? label.includes('OUTPUT TOKENS') : false;
      return matchField && cells[2]?.text.toLowerCase() === obs.dimensions.mode;
    });
    assert(targetRows.length === 1, 'Cannot uniquely resolve official table field/mode');
    const { cells, row } = targetRows[0], cell = cells[column];
    assert(cell, 'Missing official model column');
    let amount, unit;
    if (spec) {
      const match = cell.text.match(/^(?:MAXIMUM:\s*)?(\d+(?:\.\d+)?)([KM])?$/i);
      assert(match, 'Unsupported official token specification');
      amount = match[1]; unit = match[2]?.toUpperCase() === 'K' ? 'K_tokens' : match[2]?.toUpperCase() === 'M' ? 'M_tokens' : 'tokens';
    } else {
      const match = cell.text.match(/^\$(\d+(?:\.\d+)?)$/);
      assert(match && d.currency === 'usd' && d.tier_upto === null && cells[1].text.startsWith('1M '), 'Unsupported official currency/tier/unit');
      amount = match[1]; unit = 'USD/1M_tokens';
    }
    assert(d.raw_decimal === amount && d.unit === unit, 'Model column/value/unit differs from official HTML table');
    return { table_header: officialId, row, column, cell_text: cell.text, scope: spec ? 'shared specification cell' : obs.dimensions.mode };
  }
  fail('No uniquely supported official table context for citation');
}

export async function collect(root, mode, out, { debugReport = false } = {}) {
  const policy = guardDemo(root);
  guardOutput(root, out);
  assert(['replay', 'live'].includes(mode), 'Unknown mode');
  const files = ['catalog/providers.json', 'catalog/vendors.json', ...policy.allowed_model_files];
  const baseline = Object.fromEntries(files.map(file => {
    const raw = fs.readFileSync(path.join(root, file), 'utf8'); strictJson(raw);
    return [file, { raw, hash: sha(raw) }];
  }));
  const base_sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const reportFile = path.join(root, DEBUG_REPORT_PATH);
  const reportRaw = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8') : null;
  const bundle = { schema_version: 1, repository: REPOSITORY, base_sha, mode, fetched_at: new Date().toISOString(), policy_hash: sha(stable(policy)), baseline, snapshots: [], issues: [], debug_report: debugReport, debug_report_base: reportRaw, run_url: process.env.GITHUB_RUN_ID ? `https://github.com/${REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null };
  const sources = mode === 'replay' ? [readJson(path.join(root, 'scripts/catalog-watch/fixtures/evidence.json'))] : readJson(path.join(root, 'catalog/sources.json')).sources;
  for (const source of sources) {
    try {
      let page;
      if (mode === 'replay') page = { raw: JSON.stringify(source), blocks: source.blocks, final_url: source.url, status: 200 };
      else {
        for (let attempt = 0; attempt < 2; attempt++) {
          try { page = await fetchPage(source.url, source, policy); break; } catch (error) { if (attempt || !/timed out|HTTP (429|5\d\d)|ECONNRESET/.test(error.message)) throw error; }
        }
        page.blocks = documentBlocks(page.raw);
        assert(page.blocks.length >= 5, 'Insufficient document content');
      }
      bundle.snapshots.push({ source_id: source.source_id, url: source.url, final_url: page.final_url, vendor: source.vendor, fields: source.fields, model_aliases: source.model_aliases ?? {}, unit_multipliers: source.unit_multipliers ?? {}, allowed_modes: source.allowed_modes ?? [source.mode], catalog_base_mode: source.catalog_base_mode ?? source.mode, dimensions: { region: source.region, plan: source.plan, mode: source.mode }, raw: page.raw, body_hash: sha(page.raw), blocks: page.blocks, document_hash: sha(stable(page.blocks)), fetched_at: bundle.fetched_at });
    } catch (error) { bundle.issues.push({ source_id: source.source_id, reason: error.message }); }
  }
  assert(bundle.snapshots.length, `No usable evidence: ${JSON.stringify(bundle.issues)}`);
  jsonWrite(path.join(out, 'bundle.json'), bundle);
  fs.writeFileSync(path.join(out, 'evidence.md'), bundle.snapshots.map(s => `# ${s.source_id}\nURL: ${s.final_url}\nMODE: ${mode}\n` + s.blocks.map(b => `\n[${b.id}] ${b.text}`).join('\n')).join('\n\n'));
  if (mode === 'replay') jsonWrite(path.join(out, 'observations.json'), readJson(path.join(root, 'scripts/catalog-watch/fixtures/observations.json')));
  for (const source of bundle.snapshots) {
    assert(/^[a-z0-9-]+$/.test(source.source_id), 'Invalid snapshot identifier');
    const debug = path.join(out, 'debug/01-evidence', source.source_id);
    fs.mkdirSync(debug, { recursive: true });
    fs.writeFileSync(path.join(debug, mode === 'live' ? 'response.html' : 'response-fixture.json'), source.raw);
    jsonWrite(path.join(debug, 'blocks.json'), source.blocks);
    const { raw, blocks, ...meta } = source; jsonWrite(path.join(debug, 'metadata.json'), meta);
  }
  fs.copyFileSync(path.join(out, 'evidence.md'), path.join(out, 'debug/01-evidence/evidence.md'));
  return bundle;
}

export function decimalNormalize(input, unit, field, currency) {
  assert(typeof input === 'string' && /^(0|[1-9]\d*)(\.\d{1,12})?$/.test(input), 'Invalid decimal');
  const [whole, frac = ''] = input.split('.');
  let n = BigInt(whole + frac), scale = frac.length;
  if (['context_window', 'max_tokens'].includes(field)) {
    assert(['tokens', 'K_tokens', 'M_tokens'].includes(unit), 'Specification must use tokens');
    if (unit === 'K_tokens') n *= 1000n;
    if (unit === 'M_tokens') n *= 1000000n;
  }
  else {
    assert(['usd', 'cny'].includes(currency), 'Invalid price currency');
    const prefix = currency.toUpperCase();
    assert([`${prefix}/1M_tokens`, `${prefix}/1K_tokens`].includes(unit), 'Unsupported price unit');
    if (unit.endsWith('/1K_tokens')) n *= 1000n;
  }
  let text = n.toString().padStart(scale + 1, '0');
  if (scale) text = text.slice(0, -scale) + '.' + text.slice(-scale);
  text = text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  const value = Number(text);
  assert(Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER, 'Unsafe numeric value');
  assert(String(value) === text, 'Decimal cannot be represented safely without changing literal');
  if (['context_window', 'max_tokens'].includes(field)) assert(Number.isSafeInteger(value) && value > 0, 'Invalid specification');
  return value;
}

const exactKeys = (object, keys) => assert(object && typeof object === 'object' && !Array.isArray(object) && Object.keys(object).every(k => keys.includes(k)), 'Unexpected object field');
const LOCALES = ['zh', 'en', 'ja', 'ko'];
export function validateNewModel(row, vendors) {
  exactKeys(row, ['id', 'display_name', 'description', 'i18n', 'vendor', 'context_window', 'max_tokens', 'pricing', 'modalities']);
  assert(/^[a-z0-9][a-z0-9._-]{2,100}$/.test(row.id) && vendors.has(row.vendor), 'Invalid new model identity/vendor');
  assert(typeof row.display_name === 'string' && row.display_name.trim() && typeof row.description === 'string' && row.description.trim(), 'Missing model copy');
  exactKeys(row.i18n, LOCALES); LOCALES.forEach(l => assert(typeof row.i18n[l] === 'string' && row.i18n[l].trim(), 'Missing model locale'));
  assert(Number.isSafeInteger(row.context_window) && row.context_window > 0 && Number.isSafeInteger(row.max_tokens) && row.max_tokens > 0, 'Missing model specification');
  assert(equal(row.modalities, { input: ['text'], output: ['text'] }), 'Demo supports new text models only');
  exactKeys(row.pricing, ['usd', 'cny']); assert(Object.keys(row.pricing).length, 'Missing pricing');
  for (const profile of Object.values(row.pricing)) {
    exactKeys(profile, ['tiers']); assert(Array.isArray(profile.tiers) && profile.tiers.length === 1, 'Demo new model requires single tier');
    const tier = profile.tiers[0]; exactKeys(tier, ['upto', 'input_price', 'output_price']);
    assert(tier.upto === null && ['input_price', 'output_price'].every(k => typeof tier[k] === 'number' && Number.isFinite(tier[k]) && tier[k] >= 0), 'Invalid new model prices');
  }
}

export function validateNewProvider(row, vendors) {
  exactKeys(row, ['name', 'vendor_key', 'endpoints', 'description', 'catalog']);
  assert(typeof row.name === 'string' && row.name.trim() && row.name.length <= 100 && vendors.has(row.vendor_key), 'Invalid provider identity/vendor');
  assert(typeof row.description === 'string' && row.description.trim(), 'Missing provider description');
  exactKeys(row.endpoints, ['openai']); exactKeys(row.endpoints.openai, ['base']);
  const url = new URL(row.endpoints.openai.base); assert(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !url.port, 'Unsafe endpoint URL');
  exactKeys(row.catalog, ['i18n', 'links']); exactKeys(row.catalog.i18n, LOCALES);
  LOCALES.forEach(l => { exactKeys(row.catalog.i18n[l], ['name', 'description']); assert(['name', 'description'].every(k => typeof row.catalog.i18n[l][k] === 'string' && row.catalog.i18n[l][k].trim()), 'Missing provider locale'); });
  exactKeys(row.catalog.links, ['platform']); const platform = new URL(row.catalog.links.platform);
  assert(platform.protocol === 'https:' && !platform.username && !platform.password, 'Unsafe platform URL');
}

function evidenceCheck(root, bundle, policy) {
  assert(bundle.schema_version === 1 && bundle.repository === REPOSITORY && /^[0-9a-f]{40}$/.test(bundle.base_sha), 'Invalid bundle identity');
  assert(['replay', 'live'].includes(bundle.mode) && bundle.policy_hash === sha(stable(policy)), 'Bundle policy/mode mismatch');
  const expectedFiles = ['catalog/providers.json', 'catalog/vendors.json', ...policy.allowed_model_files].sort();
  if (bundle.debug_report) {
    const file = path.join(root, DEBUG_REPORT_PATH);
    assert((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null) === bundle.debug_report_base, 'Stale debug report baseline');
  }
  assert(equal(Object.keys(bundle.baseline).sort(), expectedFiles), 'Unexpected baseline paths');
  for (const [file, base] of Object.entries(bundle.baseline)) {
    assert(typeof base.raw === 'string' && sha(base.raw) === base.hash, 'Baseline hash mismatch');
    strictJson(base.raw);
    assert(fs.readFileSync(path.join(root, file), 'utf8') === base.raw, `Stale baseline: ${file}`);
  }
  assert(bundle.snapshots.length > 0 && new Set(bundle.snapshots.map(s => s.source_id)).size === bundle.snapshots.length, 'Invalid snapshot list');
  for (const s of bundle.snapshots) {
    assert(sha(s.raw) === s.body_hash && sha(stable(s.blocks)) === s.document_hash, 'Snapshot hash mismatch');
    assert(new Set(s.blocks.map(b => b.id)).size === s.blocks.length, 'Duplicate evidence block');
    if (bundle.mode === 'live') {
      const age = (Date.now() - Date.parse(s.fetched_at)) / 3600000;
      assert(age >= -0.1 && age <= policy.max_evidence_age_hours, 'Stale evidence');
      const source = readJson(path.join(root, 'catalog/sources.json')).sources.find(x => x.source_id === s.source_id);
      assert(source && source.url === s.url && source.vendor === s.vendor && equal(source.fields, s.fields), 'Source configuration mismatch');
      assert(equal(source.model_aliases ?? {}, s.model_aliases ?? {}) && equal(source.unit_multipliers ?? {}, s.unit_multipliers ?? {}), 'Source identity/unit mapping mismatch');
      assert(equal(source.allowed_modes ?? [source.mode], s.allowed_modes ?? [source.mode]) && (source.catalog_base_mode ?? source.mode) === s.catalog_base_mode, 'Source pricing-mode mapping mismatch');
      checkUrl(s.final_url, source.allowed_hosts);
      assert(equal(s.dimensions, { region: source.region, plan: source.plan, mode: source.mode }), 'Source dimension mismatch');
      assert(equal(documentBlocks(s.raw), s.blocks), 'Document does not match response');
    } else {
      const fixture = readJson(path.join(root, 'scripts/catalog-watch/fixtures/evidence.json'));
      assert(s.source_id === fixture.source_id && s.raw === JSON.stringify(fixture) && equal(s.blocks, fixture.blocks), 'Replay evidence differs from fixture');
    }
  }
}

export function plan(root, bundle, observations) {
  const policy = guardDemo(root); evidenceCheck(root, bundle, policy);
  const validate = new Ajv({ allErrors: true }).compile(readJson(path.join(root, '.github/catalog-watch/observations.schema.json')));
  assert(validate(observations), `Observation schema: ${JSON.stringify(validate.errors)}`);
  assert(observations.mode === bundle.mode, 'Observation mode mismatch');
  const parsed = Object.fromEntries(Object.entries(bundle.baseline).map(([f, b]) => [f, strictJson(b.raw).parsed]));
  const vendors = new Set(parsed['catalog/vendors.json'].map(x => x.key));
  const allModelIds = new Set(fs.readdirSync(path.join(root, 'catalog/models')).filter(f => f.endsWith('.json')).flatMap(f => readJson(path.join(root, 'catalog/models', f)).map(r => r.id)));
  const ops = [], blocked = [], facts = [], comparisons = [], seen = new Map(), conflicts = new Set();
  for (const obs of observations.observations) {
    let comparison;
    try {
      const source = bundle.snapshots.find(s => s.source_id === obs.source_id);
      assert(source, 'Unknown evidence source');
      const block = source.blocks.find(b => b.id === obs.locator);
      assert(block && block.text.includes(obs.excerpt), 'Excerpt not found in evidence block');
      assert(source.dimensions.region === obs.dimensions.region && source.dimensions.plan === obs.dimensions.plan && (source.allowed_modes ?? [source.dimensions.mode]).includes(obs.dimensions.mode), 'Unsupported source dimensions');
      let op;
      if (obs.type === 'number') {
        const d = obs.data; exactKeys(d, ['model_id', 'field', 'currency', 'tier_upto', 'raw_decimal', 'unit']);
        assert(policy.numeric_fields.includes(d.field) && source.fields.includes(d.field), 'Field is not authorized by source and policy');
        const officialId = source.model_aliases?.[d.model_id] ? d.model_id : Object.entries(source.model_aliases ?? {}).find(([, local]) => local === d.model_id)?.[0] ?? d.model_id;
        const tableProof = source.source_id === 'deepseek-pricing' ? verifyDeepSeekTable(source, obs, officialId, block) : null;
        assert((tableProof || block.text.includes(officialId)) && new RegExp(`(?<![\\d.])${d.raw_decimal?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d.])`).test(block.text), 'Number/model identity not supported by cited block');
        const localId = source.model_aliases?.[officialId] ?? d.model_id;
        const found = policy.allowed_model_files.flatMap(file => parsed[file].map((row, i) => ({ file, row, i }))).filter(x => x.row.id === localId);
        assert(found.length === 1 && found[0].row.vendor === source.vendor, 'Ambiguous/unknown model identity');
        const { row, file, i } = found[0]; let targetPath;
        if (['K_tokens', 'M_tokens'].includes(d.unit)) assert(source.unit_multipliers?.[d.unit] === (d.unit === 'K_tokens' ? 1000 : 1000000), 'Unit multiplier not declared by approved source');
        const value = decimalNormalize(d.raw_decimal, d.unit, d.field, d.currency);
        facts.push({ identity: localId, official_id: officialId, field: d.field, mode: obs.dimensions.mode, currency: d.currency, tier_upto: d.tier_upto, raw_decimal: d.raw_decimal, raw_unit: d.unit, value, normalized_unit: ['context_window', 'max_tokens'].includes(d.field) ? 'tokens' : `${d.currency?.toUpperCase()}/1M_tokens`, evidence: { source_id: obs.source_id, locator: obs.locator, excerpt: obs.excerpt, table_proof: tableProof } });
        const preliminary = ['context_window', 'max_tokens'].includes(d.field) ? row[d.field] : row.pricing?.[d.currency]?.tiers?.find(t => t.upto === d.tier_upto)?.[d.field];
        comparison = { identity: localId, official_id: officialId, field: d.field, mode: obs.dimensions.mode, currency: d.currency, tier_upto: d.tier_upto, before: preliminary ?? null, after: value, status: preliminary === value ? 'unchanged' : 'changed' };
        comparisons.push(comparison);
        if (!['context_window', 'max_tokens'].includes(d.field) && obs.dimensions.mode !== (source.catalog_base_mode ?? source.dimensions.mode)) {
          comparison.before = null; comparison.status = 'not_comparable'; comparison.reason = 'Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter'; continue;
        }
        if (typeof preliminary === 'number' && preliminary === value) continue;
        if (['context_window', 'max_tokens'].includes(d.field)) targetPath = [i, d.field];
        else {
          const profile = row.pricing?.[d.currency];
          assert(profile && !profile.schedule && !profile.audio_billing_mode && !profile.image_billing_mode, 'Price branch schedule/billing-mode requires a structural adapter');
          assert(profile.tiers?.length && Object.hasOwn(d, 'tier_upto'), 'Missing target tier');
          const tiers = profile.tiers.map((t, index) => ({ t, index })).filter(x => x.t.upto === d.tier_upto);
          assert(tiers.length === 1, 'Ambiguous or changed tier boundary');
          assert(!/×\s*7|\*\s*7|x\s*7|换算占位|converted.*7/i.test(JSON.stringify([row.description, row.i18n])), 'Derived-price copy requires linked structural proposal');
          targetPath = [i, 'pricing', d.currency, 'tiers', tiers[0].index, d.field];
        }
        let old = parsed[file]; for (const key of targetPath) old = old?.[key];
        assert(typeof old === 'number' && Number.isFinite(old), 'Routine changes cannot fill missing/null fields');
        if (old === value) continue;
        assert(value !== 0 && old > 0 && value / old <= 2 && value / old >= 0.5, 'Large/zero change needs additional review adapter');
        op = { op: 'set_number', file, path: targetPath, expected: old, value, identity: localId, risk: 'routine' };
      } else {
        assert(bundle.mode === 'replay' && policy.replay_structure_enabled, 'Live structural changes remain candidates until a full evidence adapter is enabled');
        // Replay structure is deliberately exact, not a general arbitrary-object writer.
        const fixtureObs = readJson(path.join(root, 'scripts/catalog-watch/fixtures/observations.json')).observations.find(x => x.type === obs.type);
        assert(fixtureObs && equal(obs.data, fixtureObs.data), 'Replay entry must exactly match the declared fixture');
        if (obs.type === 'new_model') {
          validateNewModel(obs.data, vendors);
          if (allModelIds.has(obs.data.id)) {
            assert(parsed['catalog/models/anthropic.json'].some(r => equal(r, obs.data)), 'Model ID already exists with different data'); continue;
          }
          op = { op: 'append_model', file: 'catalog/models/anthropic.json', value: obs.data, identity: obs.data.id, risk: 'structure' };
        } else {
          validateNewProvider(obs.data, vendors);
          const existing = parsed['catalog/providers.json'].find(r => r.name === obs.data.name);
          if (existing) { assert(equal(existing, obs.data), 'Provider name already exists with different data'); continue; }
          LOCALES.forEach(l => assert(!parsed['catalog/providers.json'].some(r => r.catalog?.i18n?.[l]?.name === obs.data.catalog.i18n[l].name), 'Duplicate localized provider name'));
          op = { op: 'append_provider', file: 'catalog/providers.json', value: obs.data, identity: obs.data.name, risk: 'structure' };
        }
      }
      const key = `${op.file}:${op.op}:${op.path ? JSON.stringify(op.path) : op.identity}`;
      assert(!conflicts.has(key), 'Conflicting target remains blocked');
      if (seen.has(key)) {
        if (!equal(seen.get(key).value, op.value)) {
          const earlier = seen.get(key);
          ops.splice(ops.indexOf(earlier), 1);
          seen.delete(key); conflicts.add(key);
          fail('Conflicting duplicate operation; all writes to this target blocked');
        }
        continue;
      }
      op.evidence = { source_id: obs.source_id, url: source.final_url, fetched_at: source.fetched_at, locator: obs.locator, excerpt: obs.excerpt, body_hash: source.body_hash };
      seen.set(key, op); ops.push(op);
    } catch (error) { if (comparison) { comparison.status = 'blocked'; comparison.reason = error.message; } blocked.push({ type: obs.type, identity: obs.data?.model_id ?? obs.data?.id ?? obs.data?.name ?? 'unknown', reason: error.message }); }
  }
  assert(ops.length <= policy.max_operations, 'Operation budget exceeded');
  const fingerprint = sha(stable({ mode: bundle.mode, operations: ops.map(({ evidence, ...rest }) => rest), ...(bundle.debug_report ? { evidence: bundle.snapshots.map(s => s.body_hash), blocked, unverified: observations.unverified } : {}) }));
  return { schema_version: 1, repository: REPOSITORY, mode: bundle.mode, base_sha: bundle.base_sha, run_url: bundle.run_url, debug_report: bundle.debug_report, fingerprint, operations: ops, facts, comparisons, blocked, unverified: observations.unverified, source_issues: bundle.issues, status: ops.length ? 'proposed' : blocked.length || bundle.issues.length ? 'partial' : 'no_change' };
}

function appendArray(raw, row) {
  const { tree } = strictJson(raw); assert(tree.type === 'array', 'Expected JSON array');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const item = JSON.stringify(row, null, '\t').split('\n').map(line => '\t' + line).join(eol);
  if (tree.children.length) {
    const last = tree.children.at(-1); const offset = last.offset + last.length;
    return raw.slice(0, offset) + ',' + eol + item + raw.slice(offset);
  }
  const offset = tree.offset + 1;
  return raw.slice(0, offset) + eol + item + eol + raw.slice(offset);
}

export function render(bundle, proposal) {
  const files = {};
  for (const file of new Set(proposal.operations.map(op => op.file))) {
    assert(Object.hasOwn(bundle.baseline, file), 'Operation outside baseline');
    const before = bundle.baseline[file].raw;
    const { parsed, tree } = strictJson(before);
    const edits = [];
    const expected = structuredClone(parsed);
    for (const op of proposal.operations.filter(x => x.file === file)) {
      if (op.op === 'set_number') {
        const node = findNodeAtLocation(tree, op.path);
        assert(node?.type === 'number' && node.value === op.expected, 'Expected value mismatch');
        edits.push({ offset: node.offset, length: node.length, content: String(op.value) });
        let obj = expected; for (const key of op.path.slice(0, -1)) obj = obj[key]; obj[op.path.at(-1)] = op.value;
      }
    }
    edits.sort((a, b) => a.offset - b.offset);
    assert(edits.every((e, i) => !i || edits[i - 1].offset + edits[i - 1].length <= e.offset), 'Overlapping edits');
    let after = applyEdits(before, edits);
    for (const op of proposal.operations.filter(x => x.file === file && x.op !== 'set_number')) {
      assert(['append_model', 'append_provider'].includes(op.op), 'Unsupported operation');
      after = appendArray(after, op.value); expected.push(op.value);
    }
    assert(equal(strictJson(after).parsed, expected), 'Actual semantic diff differs from operations');
    assert(before.endsWith('\r\n') === after.endsWith('\r\n') && before.endsWith('\n') === after.endsWith('\n'), 'Final newline changed');
    if (!before.replace(/\r\n/g, '').includes('\n')) assert(!after.replace(/\r\n/g, '').includes('\n'), 'Introduced LF into CRLF file');
    files[file] = { before_hash: sha(before), after_hash: sha(after), raw: after };
  }
  if (bundle.debug_report) {
    const raw = debugReport(proposal);
    files[DEBUG_REPORT_PATH] = { before_hash: bundle.debug_report_base === null ? null : sha(bundle.debug_report_base), after_hash: sha(raw), raw };
  }
  return files;
}

export function validateCatalog(root) {
  const vendors = new Set(readJson(path.join(root, 'catalog/vendors.json')).map(r => r.key));
  const ids = new Set();
  const providers = strictJson(fs.readFileSync(path.join(root, 'catalog/providers.json'), 'utf8')).parsed;
  assert(new Set(providers.map(r => r.name)).size === providers.length, 'Duplicate provider name');
  for (const row of providers) assert(row.name && vendors.has(row.vendor_key) && row.endpoints && Object.keys(row.endpoints).length, 'Invalid provider catalog');
  for (const file of fs.readdirSync(path.join(root, 'catalog/models')).filter(f => f.endsWith('.json'))) {
    const rows = strictJson(fs.readFileSync(path.join(root, 'catalog/models', file), 'utf8')).parsed;
    assert(Array.isArray(rows) && new Set(rows.map(r => r.vendor)).size <= 1, 'Mixed-vendor model file');
    for (const row of rows) {
      assert(row.id && !ids.has(row.id) && vendors.has(row.vendor), 'Duplicate/invalid model identity'); ids.add(row.id);
      for (const profile of Object.values(row.pricing ?? {})) {
        if (!profile.tiers) continue;
        assert(profile.tiers.length > 0, 'Empty tiers'); let last = 0;
        profile.tiers.forEach((tier, i) => {
          assert(tier.upto === null ? i === profile.tiers.length - 1 : Number.isSafeInteger(tier.upto) && tier.upto > last, 'Invalid tier boundary');
          if (tier.upto !== null) last = tier.upto;
          for (const [key, value] of Object.entries(tier)) if (key.endsWith('_price') && value !== null) assert(typeof value === 'number' && Number.isFinite(value) && value >= 0, 'Invalid price');
          assert(typeof tier.input_price === 'number' && typeof tier.output_price === 'number', 'Missing mandatory tier price');
        });
      }
    }
  }
  return { providers: providers.length, models: ids.size };
}

export function report(proposal) {
  const clean = value => String(value).replace(/[\r\n|<>@]/g, ' ').slice(0, 600);
  return `# ${proposal.mode === 'replay' ? 'DEMO REPLAY — synthetic test data' : 'Live official-source inspection'}\n\nRepository: ${REPOSITORY}\nBase: ${proposal.base_sha}\nFingerprint: ${proposal.fingerprint}\nStatus: ${proposal.status}\n\n## Proposed changes\n\n| Object | Operation | Old | New | Evidence |\n| --- | --- | --- | --- | --- |\n${proposal.operations.map(o => `| ${clean(o.identity)} | ${o.op} (${o.risk}) | ${clean(o.expected ?? 'absent')} | ${clean(typeof o.value === 'object' ? 'complete fixture entry' : o.value)} | ${clean(o.evidence.source_id + '/' + o.evidence.locator)} |`).join('\n')}\n\n## Evidence\n\n${proposal.operations.map(o => '- ' + clean(`${o.identity}: ${o.evidence.url} | ${o.evidence.fetched_at} | ${o.evidence.body_hash} | ${o.evidence.excerpt}`)).join('\n') || '- No changes'}\n\n## Blocked / unverified\n\n${[...proposal.blocked.map(x => `${x.identity}: ${x.reason}`), ...proposal.unverified, ...proposal.source_issues.map(x => `${x.source_id}: ${x.reason}`)].map(x => '- ' + clean(x)).join('\n') || '- None'}\n\n## Validation\n\nSee the exact-head workflow checks. This report does not claim CI or deployment succeeded. No automatic merge or production deployment.\n`;
}

export function debugReport(proposal) {
  const clean = v => String(v ?? '—').replace(/[\r\n|<>@]/g, ' ').slice(0, 500);
  const comparison = (proposal.comparisons ?? []).map(c => `| ${clean(c.identity)} | ${clean((c.currency ? c.currency + '.' + c.field : c.field) + (c.mode ? ' [' + c.mode + ']' : ''))} | ${clean(c.before)} | ${clean(c.after)} | ${clean(c.status)} | ${clean(c.reason ?? '')} |`).join('\n');
  return report(proposal) + `\n## Debug run\n\n${proposal.run_url ? `[Open this Actions run and its artifacts](${proposal.run_url})` : 'Local debug run'}\n\n${proposal.operations.length ? `${proposal.operations.length} eligible catalog operations accompany this report.` : 'Report-only PR: zero eligible catalog operations. Catalog data is unchanged.'}\n\n## Normalized facts and comparison\n\nFacts: ${proposal.facts.length}; comparisons: ${(proposal.comparisons ?? []).length}; blocked: ${proposal.blocked.length}.\n\n| Model | Field | Catalog before | Official normalized | Decision | Reason |\n| --- | --- | --- | --- | --- | --- |\n${comparison || '| — | — | — | — | No comparable facts | See unverified entries |'}\n\n## Inspect each stage\n\nDownload the run artifacts and open these paths:\n\n1. catalog-evidence: debug/01-evidence/*/response.html, metadata.json, blocks.json, evidence.md.\n2. catalog-observations: debug/02-agent/system-prompt.md, user-input.json, request.json, response-content.json, response-meta.json. Authorization and hidden reasoning are excluded.\n3. catalog-validation: debug/03-parse/observations.json, facts.json, comparison.json, issues.json.\n4. catalog-validation: debug/04-diff/catalog.patch plus before/after files; debug/05-validation/ checks.\n5. catalog-publish-result: actual PR URL and head SHA.\n\nThis report describes this run only. A source fetch, LLM extraction, data validation, PR CI and external deployment have separate outcomes.\n`;
}
