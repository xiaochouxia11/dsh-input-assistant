import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function adapter(dependencies) {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const start = source.indexOf('// #region panel-adapter');
  const end = source.indexOf('// #endregion panel-adapter', start);
  assert.ok(start >= 0 && end > start, 'panel adapter region is missing');
  return new Function('dependencies', source.slice(start, end) + '\nreturn createPanelAdapter(dependencies);')(dependencies);
}

const entry = key => ({ options: { key } });

 test('only enables verified IDs registered in the main slot', () => {
  const panels = adapter({
    slots: { entries: slot => slot === 'main' ? ['plugins', 'skills', 'mcp', 'goals', 'plans'].map(entry) : [] },
    layout: { selectPanel() {} },
  });
  assert.deepEqual(panels.capabilities(), { plugins: true, schedules: false });
  assert.throws(() => panels.run('mcp'), /unavailable/i);
});

 test('missing slots or navigation leave capabilities disabled', () => {
  assert.deepEqual(adapter().capabilities(), { plugins: false, schedules: false });
  assert.deepEqual(adapter({ slots: { entries: () => ['plugins', 'schedules'].map(entry) } }).capabilities(),
    { plugins: false, schedules: false });
});

 test('rechecks live registration before opening a panel', () => {
  let rows = [entry('schedules')];
  const opened = [];
  const panels = adapter({ slots: { entries: () => rows }, layout: { selectPanel(id) { opened.push(id); } } });
  assert.equal(panels.capabilities().schedules, true);
  rows = [];
  assert.throws(() => panels.run('schedules'), /unavailable/i);
  assert.deepEqual(opened, []);
  rows = [entry('schedules')];
  panels.run('schedules');
  assert.deepEqual(opened, ['schedules']);
});

 test('uses pluginNavigation.openList when present and never falls back after failure', () => {
  const opened = [];
  const failure = new Error('plugin navigation failed');
  const pluginNavigation = { openList() { assert.equal(this, pluginNavigation); opened.push('installed'); throw failure; } };
  const dependencies = { slots: { entries: () => [entry('plugins')] }, layout: { selectPanel(id) { opened.push(id); } } };
  const panels = adapter({ ...dependencies, pluginNavigation });
  assert.throws(() => panels.run('plugins'), err => err === failure);
  assert.deepEqual(opened, ['installed']);
  adapter(dependencies).run('plugins');
  assert.deepEqual(opened, ['installed', 'plugins']);
});
