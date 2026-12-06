import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const start = source.indexOf('// #region host-adapter');
const end = source.indexOf('// #endregion host-adapter');
function factory(services) {
  assert.ok(start >= 0 && end > start, 'missing real host-adapter region');
  return new Function(source.slice(start, end) + '\nreturn createHostAdapter;')()(services);
}
function fixture() {
  let state = { current: { provider: 'p/a', model: 'm', reasoningEffort: 'deep' }, status: 'ready', groups: [
    { id: 'p/a', name: 'Provider', models: [{ id: 'm', name: 'Model', reasoning: { efforts: [{ id: 'deep', name: 'Deep' }, { id: 'brief', name: 'Brief' }], defaultEffort: 'brief' } }, { id: 'plain', name: 'Plain' }] },
    { id: 'p', name: 'Other', models: [{ id: 'a/m', name: 'Other Model' }] },
  ] };
  const calls = [];
  const binding = { session: { projections: { faceOf: key => ({ getSnapshot: () => key === 'permissions' ? { currentValue: 'read-only' } : undefined }) } } };
  let live = binding;
  const directory = { store: { getSnapshot: () => state }, load: async () => state, select: async selection => { calls.push(selection); return { ok: true, value: undefined }; } };
  const services = { sessions: { binding: id => id === 's' ? live : undefined, subagentAddress: () => undefined, list: { getSnapshot: () => ({ byId: { s: { cwd: 'D:/project' } } }) }, prompt: () => assert.fail('must not send prompt') }, workspaces: { list: { getSnapshot: () => ({ items: [{ workspaceId: 'w', title: 'Project', path: 'D:/project', sessionIds: ['s'] }] }) } }, modelDirectories: { directoryFor: id => { assert.equal(id, 's'); return directory; } } };
  return { adapter: factory(services), services, directory, calls, get state() { return state; }, set state(v) { state = v; }, release() { live = undefined; } };
}
test('real groups and effort records become native popup rows with collision-free IDs', async () => {
  const f = fixture();
  const models = await f.adapter.modelOptions('s');
  assert.equal(models[0].label, 'Model'); assert.equal(models[0].group.label, 'Provider');
  assert.equal(models[0].active, true); assert.notEqual(models[0].id, models[2].id);
  const efforts = await f.adapter.reasoningOptions('s');
  assert.deepEqual(efforts.map(x => [x.label, x.active]), [['Deep', true], ['Brief', false]]);
});
test('model select validates latest catalog, resets new route effort and preserves same-route effort', async () => {
  const f = fixture(), rows = await f.adapter.modelOptions('s');
  await f.adapter.selectModel('s', rows[0]);
  await f.adapter.selectModel('s', rows[1].id);
  assert.deepEqual(f.calls, [{ provider: 'p/a', model: 'm', reasoningEffort: 'deep' }, { provider: 'p/a', model: 'plain' }]);
  f.state = { ...f.state, groups: [] };
  await assert.rejects(f.adapter.selectModel('s', rows[0]), /unavailable/);
  assert.equal(f.calls.length, 2);
});
test('effort choice is route-bound and revalidated after async load', async () => {
  const f = fixture(), rows = await f.adapter.reasoningOptions('s');
  await f.adapter.selectReasoning('s', rows[1]);
  assert.deepEqual(f.calls[0], { provider: 'p/a', model: 'm', reasoningEffort: 'brief' });
  f.state.current = { provider: 'p/a', model: 'plain' };
  await assert.rejects(f.adapter.selectReasoning('s', rows[0]), /unavailable/);
  assert.equal((await f.adapter.reasoningOptions('s')).length, 0);
});
test('selection failures propagate and do not silently succeed', async () => {
  const f = fixture(), row = (await f.adapter.modelOptions('s'))[0];
  f.directory.select = async () => ({ ok: false, error: { code: 'denied', message: 'No permission' } });
  await assert.rejects(f.adapter.selectModel('s', row), /denied: No permission/);
});
test('missing, subagent, disposed or aborted session cannot select', async () => {
  const f = fixture();
  assert.equal(f.adapter.available('missing'), false);
  f.services.sessions.subagentAddress = () => ({});
  assert.equal(f.adapter.available('s'), false);
  await assert.rejects(f.adapter.modelOptions('s'), /unavailable/);
  f.services.sessions.subagentAddress = () => undefined;
  const row = (await f.adapter.modelOptions('s'))[0];
  f.directory.load = async () => { f.release(); return f.state; };
  await assert.rejects(f.adapter.selectModel('s', row), /unavailable/);
  assert.equal(f.calls.length, 0);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.adapter.modelOptions('s', controller.signal));
});
test('status reads current directory plus exact session cwd, workspace membership and permission', async () => {
  const f = fixture(), state = await f.adapter.readStatus('s');
  assert.equal(state.sessionId, 's'); assert.equal(state.cwd, 'D:/project');
  assert.equal(state.workspace, 'D:/project'); assert.equal(state.workspaceTitle, 'Project');
  assert.equal(state.permission, 'read-only'); assert.equal(state.modelLabel, 'Model');
  assert.equal(state.reasoningEffort, 'Deep'); assert.deepEqual(state.current, f.state.current);
  assert.equal(f.calls.length, 0);
});
test('no reasoning metadata means no invented efforts and no fake context percentage', async () => {
  const f = fixture(); f.state.current = { provider: 'p/a', model: 'plain' };
  assert.deepEqual(await f.adapter.reasoningOptions('s'), []);
  const status = await f.adapter.readStatus('s');
  assert.equal(status.reasoningEffort, undefined); assert.equal(status.contextPercent, undefined);
});
test('default effort uses the exact models advertised default and name', async () => {
  const f = fixture(); f.state.current = { provider: 'p/a', model: 'm' };
  const rows = await f.adapter.reasoningOptions('s');
  assert.equal(rows[1].active, true);
  assert.equal((await f.adapter.readStatus('s')).reasoningEffort, 'Brief');
  await f.adapter.selectModel('s', (await f.adapter.modelOptions('s'))[0]);
  assert.equal(f.calls[0].reasoningEffort, 'brief');
});
test('removed effort and forged row are rejected without host mutation', async () => {
  const f = fixture(), rows = await f.adapter.reasoningOptions('s');
  f.state.groups[0].models[0].reasoning.efforts = [];
  await assert.rejects(f.adapter.selectReasoning('s', rows[0]), /unavailable/);
  await assert.rejects(f.adapter.selectModel('s', { id: 'forged' }), /unavailable/);
  assert.equal(f.calls.length, 0);
});
test('selection reads store after load rather than trusting stale load return', async () => {
  const f = fixture(), rows = await f.adapter.modelOptions('s'), old = f.state;
  f.directory.load = async () => { f.state = { ...old, groups: [] }; return old; };
  await assert.rejects(f.adapter.selectModel('s', rows[0]), /unavailable/);
  assert.equal(f.calls.length, 0);
});
test('status retains non-model facts when model capability is absent', async () => {
  const f = fixture(); f.services.modelDirectories = undefined;
  assert.equal(f.adapter.available('s'), false);
  const status = await f.adapter.readStatus('s');
  assert.equal(status.cwd, 'D:/project'); assert.equal(status.permission, 'read-only');
  assert.equal(status.modelLabel, undefined);
});
