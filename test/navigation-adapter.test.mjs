import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
function factory(services) {
  const start = source.indexOf('// #region navigation-adapter');
  const end = source.indexOf('// #endregion navigation-adapter');
  assert.ok(start >= 0 && end > start, 'missing navigation-adapter region');
  return new Function(source.slice(start, end) + '\nreturn createNavigationAdapter;')()(services);
}
function fixture() {
  const calls = [], initial = {};
  let binding = initial, address;
  const services = {
    sessions: { binding: id => id === 's' ? binding : undefined, subagentAddress: () => address,
      prompt: () => assert.fail('never send'), submit: () => assert.fail('never submit'), setDraft: () => assert.fail('never replace drafts') },
    workspaces: { list: { getSnapshot: () => ({ items: [{ workspaceId: 'w', sessionIds: ['s'] }] }) } },
    uiWorkspace: {
      startSession(...args) { calls.push(['new', ...args]); },
      async forkSession(...args) { calls.push(['fork', ...args]); return 'child'; },
      async archiveSession(...args) { calls.push(['archive', ...args]); },
      openSession() { assert.fail('never auto-open fork'); },
    },
  };
  return { services, calls, adapter: factory(services), release() { binding = undefined; }, replace() { binding = {}; }, address() { address = {}; } };
}
test('capabilities require bound normal session and individual navigation methods', () => {
  const f = fixture();
  assert.deepEqual(f.adapter.capabilities('s'), { newSession: true, forkSession: true, archiveSession: true });
  assert.deepEqual(f.adapter.capabilities('missing'), { newSession: false, forkSession: false, archiveSession: false });
  f.services.uiWorkspace.forkSession = undefined;
  assert.deepEqual(f.adapter.capabilities('s'), { newSession: true, forkSession: false, archiveSession: true });
  f.address();
  assert.deepEqual(f.adapter.capabilities('s'), { newSession: false, forkSession: false, archiveSession: false });
});
test('new session passes only exact current membership workspace, preserving existing drafts', async () => {
  const f = fixture();
  assert.equal(await f.adapter.run('newSession', 's'), undefined);
  assert.deepEqual(f.calls, [['new', 'w']]);
});
test('missing workspace membership disables new without falling back to recent workspace', async () => {
  const f = fixture(); f.services.workspaces.list.getSnapshot = () => ({ items: [{ workspaceId: 'other', sessionIds: ['other'] }] });
  assert.equal(f.adapter.capabilities('s').newSession, false);
  assert.equal(f.adapter.capabilities('s').forkSession, true);
  await assert.rejects(f.adapter.run('newSession', 's'), /unavailable/);
  assert.deepEqual(f.calls, []);
});
test('fork returns child without navigating and explicitly refuses migration', async () => {
  const f = fixture();
  assert.equal(await f.adapter.run('forkSession', 's'), 'child');
  assert.deepEqual(f.calls, [['fork', 's', undefined, { allowMigration: false }]]);
});
test('archive calls ordinary archive without stopActivity or other options', async () => {
  const f = fixture();
  assert.equal(await f.adapter.run('archiveSession', 's'), undefined);
  assert.deepEqual(f.calls, [['archive', 's']]);
});
test('host failures propagate unchanged including running archive refusal', async () => {
  const f = fixture(), failure = new Error('running work cannot archive');
  f.services.uiWorkspace.archiveSession = async () => { throw failure; };
  await assert.rejects(f.adapter.run('archiveSession', 's'), error => error === failure);
  f.services.uiWorkspace.startSession = () => { throw failure; };
  await assert.rejects(f.adapter.run('newSession', 's'), error => error === failure);
});
test('binding release or replacement while fork pending rejects stale completion', async () => {
  for (const invalidate of ['release', 'replace', 'address']) {
    const f = fixture();
    f.services.uiWorkspace.forkSession = async () => { f[invalidate](); return 'child'; };
    await assert.rejects(f.adapter.run('forkSession', 's'), /session unavailable/);
  }
});
test('successful archive may release its binding without reporting failure or retrying', async () => {
  const f = fixture();
  f.services.uiWorkspace.archiveSession = async (...args) => { f.calls.push(['archive', ...args]); f.release(); };
  assert.equal(await f.adapter.run('archiveSession', 's'), undefined);
  assert.deepEqual(f.calls, [['archive', 's']]);
});
test('missing services, null bindings, invalid IDs and unknown actions never mutate', async () => {
  const absent = factory({});
  assert.deepEqual(absent.capabilities('s'), { newSession: false, forkSession: false, archiveSession: false });
  const f = fixture(); f.services.sessions.binding = () => null;
  assert.equal(f.adapter.capabilities('s').archiveSession, false);
  for (const id of ['', null, undefined, 2]) await assert.rejects(f.adapter.run('archiveSession', id), /unavailable/);
  await assert.rejects(f.adapter.run('openSession', 's'), /unavailable/);
  assert.deepEqual(f.calls, []);
});
test('capabilities and execution observe live membership and service availability', async () => {
  const f = fixture();
  assert.equal(f.adapter.capabilities('s').newSession, true);
  f.services.workspaces.list.getSnapshot = () => ({ items: [] });
  await assert.rejects(f.adapter.run('newSession', 's'), /unavailable/);
  f.services.uiWorkspace = undefined;
  await assert.rejects(f.adapter.run('forkSession', 's'), /unavailable/);
  assert.deepEqual(f.calls, []);
});
