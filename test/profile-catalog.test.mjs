import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');

async function fixture(t, layout = 'source') {
  const root = await mkdtemp(join(tmpdir(), 'dsh-profile-catalog-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const current = join(root, 'profiles', 'current');
  const other = join(root, 'profiles', 'other');
  const moduleDir = layout === 'source' ? join(root, 'plugin-sources', 'recall')
    : layout === 'scoped' ? join(other, 'node_modules', '@local', 'recall')
      : layout === 'pnpm' ? join(other, 'node_modules', '.pnpm', 'recall@1', 'node_modules', 'recall')
        : join(other, 'node_modules', 'recall');
  async function manifest(dir, value) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify(value));
  }
  async function profile(dir, bundles) {
    await manifest(dir, { dsh: { profile: { bundles } } });
  }
  async function pkg(dir, id, title = id) {
    await manifest(join(dir, 'node_modules', ...id.split('/')), { name: id, displayName: title, description: 'installed bundle' });
  }
  await profile(current, ['@example/current-bundle']);
  await pkg(current, '@example/current-bundle', '当前插件');
  await profile(other, ['dsh-input-recall', 'other-bundle']);
  await pkg(other, 'other-bundle', '其他配置插件');
  const saved = Object.fromEntries(['DSH_PROFILE_DIR', 'DSH_PROFILE', 'DSH_HOME'].map(key => [key, process.env[key]]));
  t.after(() => { for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });
  process.env.DSH_HOME = root;
  // Shell overlays/process environment are not the host's profile identity.
  process.env.DSH_PROFILE = 'other';
  process.env.DSH_PROFILE_DIR = other;
  const code = source.replaceAll('import.meta.url', JSON.stringify(pathToFileURL(join(moduleDir, 'index.js')).href));
  const mod = await import('data:text/javascript;base64,' + Buffer.from(code + '\n// ' + root).toString('base64'));
  const routes = [];
  const agent = { id: 'catalog-session' };
  const ctx = {
    profileContext: { dir: current },
    agents: { get: id => id === 'catalog-session' ? agent : undefined },
    tools: { executable: () => undefined },
    effect: fn => fn(),
    webServer: { register: route => { routes.push(route); return () => {}; } },
  };
  mod.apply(ctx);
  async function request() {
    let status, body;
    await routes.find(route => route.path.endsWith('/plugins')).handler(
      { method: 'GET', headers: { host: 'localhost' }, url: '/dsh-input-recall/plugins?sessionId=catalog-session' },
      { writeHead: code => { status = code; }, end: text => { body = JSON.parse(text); } },
    );
    return { status, body };
  }
  return { root, current, other, profile, pkg, manifest, request, ctx, inject: mod.inject };
}

for (const layout of ['source', 'flat', 'scoped', 'pnpm']) {
  test(`authoritative current profile wins over ${layout} module location`, async t => {
    const f = await fixture(t, layout);
    const result = await f.request();
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.plugins.map(row => row.id), ['@example/current-bundle']);
    assert.deepEqual(Object.keys(result.body.plugins[0]).sort(), ['callable', 'description', 'id', 'label', 'status', 'tools']);
  });
}

test('explicit invalid current directory fails instead of selecting another profile', async t => {
  const f = await fixture(t, 'flat');
  f.ctx.profileContext.dir = join(f.root, 'missing-private-credential-location');
  const result = await f.request();
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { error: 'Current profile catalog unavailable' });
  assert.equal(JSON.stringify(result.body).includes(f.root), false);
});

test('host profileContext is an explicit dependency', async t => {
  const f = await fixture(t);
  assert.deepEqual(f.inject, ['webServer', 'sessionSkillCatalog', 'profileContext', 'tools', 'agents']);
});

test('host current profile works without any profile environment variables', async t => {
  const f = await fixture(t);
  delete process.env.DSH_PROFILE_DIR;
  delete process.env.DSH_PROFILE;
  delete process.env.DSH_HOME;
  assert.deepEqual((await f.request()).body.plugins.map(row => row.id), ['@example/current-bundle']);
});

test('missing profileContext fails even with valid profile environment and nearby installation', async t => {
  const f = await fixture(t, 'flat');
  delete f.ctx.profileContext;
  assert.deepEqual(await f.request(), { status: 503, body: { error: 'Current profile catalog unavailable' } });
});

test('invalid host profile directory never falls back to valid environment or module location', async t => {
  const f = await fixture(t, 'flat');
  for (const profileContext of [undefined, null, {}, { dir: undefined }, { dir: null }, { dir: 123 }, { dir: '' }, { dir: '   ' }, { dir: '../other' }]) {
    f.ctx.profileContext = profileContext;
    assert.deepEqual(await f.request(), { status: 503, body: { error: 'Current profile catalog unavailable' } });
  }
});

test('malformed current profile is an error, valid empty current profile is an empty catalog', async t => {
  const f = await fixture(t, 'flat');
  await f.manifest(f.current, { dsh: { profile: {} } });
  assert.equal((await f.request()).status, 503);
  await f.profile(f.current, []);
  assert.deepEqual(await f.request(), { status: 200, body: { plugins: [] } });
});

test('catalog includes only installed current bundle packages, deduplicates and rejects path IDs', async t => {
  const f = await fixture(t);
  await f.profile(f.current, ['@example/current-bundle', '@example/current-bundle', 'missing', '../private', '@scope/../private', 'not-bundle']);
  await f.pkg(f.current, 'transitive-only');
  // A declared but absent package is not installed; malformed IDs must never read outside node_modules.
  await f.manifest(join(f.current, 'private'), { displayName: 'private path', description: 'secret' });
  const result = await f.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.plugins.map(row => row.id), ['@example/current-bundle']);
});

test('current profile node_modules package links support source and pnpm storage without scanning', async t => {
  const f = await fixture(t);
  for (const [id, target] of [['linked', join(f.root, 'source-bundle')], ['@scope/pnpm', join(f.current, 'node_modules', '.pnpm', 'pkg@1', 'node_modules', 'pkg')]]) {
    await f.manifest(target, { name: id, displayName: id });
    const location = join(f.current, 'node_modules', ...id.split('/'));
    await mkdir(dirname(location), { recursive: true });
    await symlink(target, location, process.platform === 'win32' ? 'junction' : 'dir');
  }
  await f.profile(f.current, ['linked', '@scope/pnpm']);
  assert.deepEqual(new Set((await f.request()).body.plugins.map(row => row.id)), new Set(['linked', '@scope/pnpm']));
});
