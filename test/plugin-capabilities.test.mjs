import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply, inject } from '../index.js';

async function harness(t, { agent = { id: 'session-one' }, executable } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'input-capabilities-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bundles = ['dsh-ffmpeg', 'dsh-input-recall', 'some-unknown-plugin', 'dsh-remotion', 'dsh-image-gen', '@copylee/dsh-office', 'dsh-config-manager', 'dsh-undo-savepoint', 'dsh-design-studio', 'eac-design-world', 'eac-design-world-local'];
  await writeFile(join(dir, 'package.json'), JSON.stringify({ dsh: { profile: { bundles } } }));
  for (const id of bundles) {
    await mkdir(join(dir, 'node_modules', id), { recursive: true });
    await writeFile(join(dir, 'node_modules', id, 'package.json'), JSON.stringify({ name: id, description: id }));
  }
  const routes = new Map(); const lookups = [];
  const ctx = {
    profileContext: { dir }, sessionSkillCatalog: {},
    agents: { get(id) { lookups.push(id); return agent; } },
    tools: { executable: executable ?? ((name, scope) => name === 'ffmpeg_probe' && scope === agent ? { name, description: 'Inspect media', execute() { throw Error('must not execute'); } } : undefined) },
    effect(fn) { fn(); }, webServer: { register(route) { routes.set(route.path, route); return () => {}; } },
  };
  apply(ctx);
  async function get(query) {
    let status; let body;
    await routes.get('/dsh-input-recall/plugins').handler({ method: 'GET', url: '/dsh-input-recall/plugins' + query, headers: { host: 'localhost', 'sec-fetch-site': 'same-origin' } }, {
      writeHead(code) { status = code; }, end(value) { body = value && JSON.parse(value); },
    });
    return { status, body };
  }
  return { get, lookups, ctx, agent };
}

test('host declares real tools and agents dependencies', () => {
  assert.ok(inject.includes('tools'));
  assert.ok(inject.includes('agents'));
});

test('plugin catalog requires a session instead of exposing a global capability view', async t => {
  const h = await harness(t); const result = await h.get('');
  assert.equal(result.status, 400);
  assert.deepEqual(h.lookups, []);
});

test('no live Agent fails closed without inspecting executable tools', async t => {
  const h = await harness(t, { agent: null, executable() { throw Error('must not inspect globally'); } });
  const result = await h.get('?sessionId=missing');
  assert.equal(result.status, 503);
  assert.ok(!JSON.stringify(result.body).includes('must not'));
});

test('a replaced Agent generation fails closed after asynchronous profile reads', async t => {
  const h = await harness(t);
  let reads = 0;
  h.ctx.agents.get = () => ++reads === 1 ? h.agent : { id: 'session-one' };
  h.ctx.tools.executable = () => { throw Error('stale scope must never be queried'); };
  const result = await h.get('?sessionId=session-one');
  assert.equal(result.status, 503);
});

test('registry failure returns no capabilities or internal error details', async t => {
  const h = await harness(t, { executable() { throw Error('C:/private/registry-secret'); } });
  const result = await h.get('?sessionId=session-one');
  assert.equal(result.status, 503);
  assert.ok(!JSON.stringify(result.body).includes('registry-secret'));
});

test('explicit adapter exposes only executable exact tool names for the exact Agent', async t => {
  const h = await harness(t); const result = await h.get('?sessionId=session-one');
  assert.equal(result.status, 200);
  assert.deepEqual(h.lookups, ['session-one', 'session-one']);
  const ffmpeg = result.body.plugins.find(row => row.id === 'dsh-ffmpeg');
  assert.equal(ffmpeg.status, 'callable'); assert.equal(ffmpeg.callable, true);
  assert.deepEqual(ffmpeg.tools, [{ name: 'ffmpeg_probe', description: 'Inspect media' }]);
  for (const id of ['dsh-input-recall', 'some-unknown-plugin']) {
    const item = result.body.plugins.find(row => row.id === id);
    assert.equal(item.status, 'unmapped'); assert.equal(item.callable, false); assert.deepEqual(item.tools, []);
  }
});

test('mapped plugin with no executable tools is unavailable, never callable', async t => {
  const h = await harness(t, { executable: () => undefined });
  const { body } = await h.get('?sessionId=session-one');
  const item = body.plugins.find(row => row.id === 'dsh-ffmpeg');
  assert.equal(item.status, 'unavailable'); assert.equal(item.callable, false); assert.deepEqual(item.tools, []);
});

test('verified common plugin adapters resolve only their exact documented tool names', async t => {
  const expected = new Map([
    ['dsh-remotion', 'remotion_health'], ['dsh-image-gen', 'edit_image'],
    ['@copylee/dsh-office', 'office_read'], ['dsh-config-manager', 'config_backup'],
    ['dsh-undo-savepoint', 'undo_list'], ['dsh-design-studio', 'preview_page'],
  ]);
  const admitted = new Set(expected.values());
  const h = await harness(t, { executable: name => admitted.has(name) ? { name, description: name } : undefined });
  const { body } = await h.get('?sessionId=session-one');
  for (const [id, name] of expected) {
    const item = body.plugins.find(row => row.id === id);
    assert.equal(item.status, 'callable', id);
    assert.deepEqual(item.tools, [{ name, description: name }]);
  }
});

test('EAC adapter exposes only verified read-only tools, not a same-backend carrier alias', async t => {
  const expected = ['eac_status', 'eac_library_list', 'eac_library_read'];
  const lookups = [];
  const h = await harness(t, { executable(name) {
    lookups.push(name);
    return name.startsWith('eac_') ? { name, description: `live ${name}` } : undefined;
  } });
  const { status, body } = await h.get('?sessionId=session-one');
  assert.equal(status, 200);
  const item = body.plugins.find(row => row.id === 'eac-design-world');
  assert.equal(item.status, 'callable');
  assert.deepEqual(item.tools, expected.map(name => ({ name, description: `live ${name}` })));
  assert.deepEqual(lookups.filter(name => name.startsWith('eac_')), expected);
  const carrier = body.plugins.find(row => row.id === 'eac-design-world-local');
  assert.equal(carrier.status, 'unmapped');
  assert.equal(carrier.callable, false);
});

test('EAC becomes unavailable when its verified tools are not executable in this Agent', async t => {
  const h = await harness(t, { executable: () => undefined });
  const { body } = await h.get('?sessionId=session-one');
  const item = body.plugins.find(row => row.id === 'eac-design-world');
  assert.equal(item.status, 'unavailable');
  assert.equal(item.callable, false);
  assert.deepEqual(item.tools, []);
});

test('a registry definition with a mismatched name cannot forge a mapped capability', async t => {
  const h = await harness(t, { executable: () => ({ name: 'unrelated_tool', description: 'Not ffmpeg' }) });
  const { body } = await h.get('?sessionId=session-one');
  assert.equal(body.plugins.find(row => row.id === 'dsh-ffmpeg').status, 'unavailable');
});
