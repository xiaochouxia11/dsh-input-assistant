import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '..', 'client.js'), 'utf8');
const start = source.indexOf('// #region composer-commands');
const end = source.indexOf('// #endregion composer-commands');
assert.ok(start > 0 && end > start, 'client.js must keep the composer-commands region');

const commands = new Function(
  source.slice(start, end) + '\nreturn { addGroups, filterAddItems, modelOptions, reasoningOptions, statusLines, commandContributions, menuKey };',
)();

const copy = {
  add: '添加', addSearch: '搜索添加内容', groupContext: '上下文', groupCapability: '能力',
  groupStatus: '状态', groupSession: '会话', unavailable: '宿主未提供该面板',
  reference: '引用文件或会话', upload: '上传附件', uploadHint: '使用输入框原生附件入口',
  skills: '技能', plugins: '插件', mcp: 'MCP', goals: '目标', plans: '计划',
  model: '模型', reasoning: '推理', status: '状态', newSession: '新会话',
  forkSession: '派生会话', archiveSession: '归档会话', noValue: '—',
  workspace: '工作区', context: '上下文', session: '会话',
};

const catalog = {
  providers: [{
    id: 'provider-a', label: 'Provider A',
    models: [
      { id: 'model-a', label: 'Model A', reasoningEfforts: ['low', 'high'] },
      { id: 'model-b', label: 'Model B', reasoningEfforts: ['medium'] },
    ],
  }],
};
const current = { provider: 'provider-a', model: 'model-b', reasoningEffort: 'medium' };

test('addGroups keeps four DSH groups and omits Codex cloud/billing/fast entries', () => {
  const groups = commands.addGroups(copy, { hasUpload: true, hasSessions: true });
  assert.deepEqual(groups.map(group => group.id), ['context', 'capability', 'status', 'session']);
  const ids = groups.flatMap(group => group.items.map(item => item.id));
  assert.ok(ids.includes('reference'));
  assert.ok(ids.includes('skills'));
  assert.ok(!ids.includes('fast'));
  assert.ok(!ids.includes('billing'));
  assert.ok(!ids.includes('cloudProject'));
});

test('filterAddItems matches localized and English text case-insensitively', () => {
  const groups = commands.addGroups(copy, { hasUpload: true, hasSessions: true });
  assert.deepEqual(commands.filterAddItems(groups, 'MODEL').map(item => item.id), ['model']);
  assert.deepEqual(commands.filterAddItems(groups, '引用').map(item => item.id), ['reference']);
  assert.deepEqual(commands.filterAddItems(groups, '  ').length, groups.flatMap(group => group.items).length);
});

test('unavailable host panels are visible but disabled with a reason', () => {
  const groups = commands.addGroups(copy, { hasUpload: false, hasSessions: false, panels: {} });
  const upload = groups[0].items.find(item => item.id === 'upload');
  const plugins = groups[1].items.find(item => item.id === 'plugins');
  const fork = groups[3].items.find(item => item.id === 'forkSession');
  assert.equal(upload.available, false);
  assert.equal(upload.reason, copy.uploadHint);
  assert.equal(plugins.available, false);
  assert.equal(plugins.reason, copy.unavailable);
  assert.equal(fork.available, false);
});

test('modelOptions reads the real catalog and marks the current model', () => {
  const options = commands.modelOptions(catalog, current);
  assert.deepEqual(options.map(option => option.id), ['provider-a/model-a', 'provider-a/model-b']);
  assert.deepEqual(options.map(option => option.active), [false, true]);
  assert.equal(options.some(option => /GPT-6\.2 Sol/.test(option.label)), false);
});

test('reasoningOptions reads the selected model efforts only', () => {
  const options = commands.reasoningOptions(catalog, current);
  assert.deepEqual(options.map(option => option.id), ['medium']);
  assert.equal(options[0].active, true);
  assert.equal(options.some(option => /Max|Ultra/.test(option.label)), false);
});

test('statusLines never invents absent host values', () => {
  assert.deepEqual(commands.statusLines(copy, { sessionId: 's-1', workspace: 'D:/repo' }), [
    { key: copy.session, value: 's-1' },
    { key: copy.workspace, value: 'D:/repo' },
    { key: copy.model, value: '—' },
    { key: copy.reasoning, value: '—' },
    { key: copy.context, value: '—' },
  ]);
});

test('commandContributions use functions for descriptions and never send a prompt', () => {
  const registrations = commands.commandContributions({
    copy,
    catalog,
    current,
    panels: { plugins: true, schedules: true },
    openAddMenu: () => {},
    openPanel: () => {},
    openModelPicker: () => {},
  });
  assert.deepEqual(registrations.map(row => row.name), [
    'composer-add-context', 'composer-model', 'composer-reasoning',
    'composer-status', 'composer-plugins', 'composer-schedules',
  ]);
  for (const row of registrations) {
    assert.equal(typeof row.description, 'function');
    assert.equal(typeof row.available, 'function');
    assert.equal(typeof row.label, 'function');
    assert.equal(/prompt\s*\(/.test(JSON.stringify(row.ui)), false);
  }
  assert.equal(registrations.find(row => row.name === 'composer-model').ui.kind, 'popupSelect');
  assert.equal(registrations.find(row => row.name === 'composer-status').ui.kind, 'action');
});

test('schedule capability never impersonates goals or plan mode', () => {
  const groups = commands.addGroups(copy, { panels: { schedules: true } });
  const items = groups.flatMap(group => group.items);
  assert.equal(items.find(item => item.id === 'goals').available, false);
  assert.equal(items.find(item => item.id === 'plans').available, false);
  assert.equal(items.find(item => item.id === 'schedules').available, true);
});

test('menuKey is inert during IME, native menus and modified shortcuts', () => {
  const close = () => { throw new Error('must not close IME'); };
  const run = () => { throw new Error('must not run an action'); };
  const base = { items: [{ id: 'one', available: true }], index: 0, close, run };
  for (const key of ['ArrowUp', 'ArrowDown', 'Tab', 'Escape', 'Enter']) {
    assert.equal(commands.menuKey(base, { key, isComposing: true }), 'ignored');
    assert.equal(commands.menuKey(base, { key, keyCode: 229 }), 'ignored');
    assert.equal(commands.menuKey(base, { key, nativeMenu: true }), 'ignored');
    assert.equal(commands.menuKey(base, { key, ctrlKey: true }), 'ignored');
  }
  let closed = 0;
  let chosen;
  const active = { ...base, close: () => { closed += 1; }, run: item => { chosen = item; } };
  assert.equal(commands.menuKey(active, { key: 'Escape' }), 'closed');
  assert.equal(closed, 1);
  assert.equal(commands.menuKey(active, { key: 'Enter' }), 'ran');
  assert.equal(chosen, base.items[0]);
  assert.equal(commands.menuKey(base, { key: 'Tab' }), 'ignored');
});
