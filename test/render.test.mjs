// Real React rendering, without requiring an installed DSH profile.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// --- fake browser ---------------------------------------------------------
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key),
  },
  requestAnimationFrame: (fn) => {
    fn();
    return 0;
  },
  setTimeout: () => 0,
  __ModuleLoader__: { load: (plugin) => void (loaded = plugin) },
};
globalThis.document = {
  createElement: () => ({ dataset: {}, textContent: '' }),
  querySelector: () => null,
  head: { appendChild() {} },
};

let loaded = null;
await import('../client.js');

function mountHost() {
  const registered = [];
  const ctx = {
    get: () => undefined,
    slots: {
      inject: (_name, factory) => {
        const dispose = factory();
        return () => {
          if (typeof dispose === 'function') dispose();
        };
      },
      register: (options, render) => {
        registered.push({ ...options, render });
        return () => {};
      },
    },
    on: () => {},
    effect: (fn) => fn(),
  };
  const plugin = loaded.factory((name) => {
    if (name === 'react') return React;
    throw new Error('unexpected require: ' + name);
  });
  plugin.apply(ctx);
  return registered;
}

function renderDock(row, { draft = '', phase = 'plain', entries = [] } = {}) {
  store.clear();
  const nodes = entries.map((text, i) => ({ kind: 'user', messageId: String(i), source: { kind: 'user' }, content: [{ type: 'text', text }] }));
  const markup = renderToStaticMarkup(
    row.render({
      sessionId: 's-1',
      useChat: selector => selector({ legacy: { nodes } }),
      useInput: (selector) =>
        typeof selector === 'function' ? selector({ draft, phase, attachmentIds: [], occurrences: [], draftRev: 1 }) : { draft, phase },
      inputActions: {
        captureInsertion: () => ({ start: 0, end: 0 }),
        insertText: () => true,
        setDraft: () => {},
      },
    }),
  );
  return markup;
}

test('the paperclip control renders with its label and hint', () => {
  const rows = mountHost();
  const left = rows.find((row) => row.id === 'dsh-input-assistant:context');
  const markup = renderToStaticMarkup(left.render({ inputActions: { insertText() {} } }));
  assert.match(markup, /添加上上下文|添加上下文/);
  assert.match(markup, /<svg/);
  assert.match(markup, /aria-label=/);
});

test('the dock shows the completion hint with the suffix, the keys and the counter', () => {
  const rows = mountHost();
  const dock = rows.find((row) => row.id === 'dsh-input-assistant:assist');
  const markup = renderDock(dock, { draft: '写一个', entries: ['写一个测试并运行'] });
  assert.match(markup, /→ 测试并运行/, 'the exact suffix must be previewed');
  assert.match(markup, /<kbd[^>]*>Tab<\/kbd>/, 'Tab must be shown as a key');
  assert.match(markup, /Alt\+↑\/↓/);
  assert.match(markup, /1\/1/, 'the candidate counter must reflect the pool size');
  assert.match(markup, /忽略/);
});

test('an empty composer with history shows the shortcut tip instead', () => {
  const rows = mountHost();
  const dock = rows.find((row) => row.id === 'dsh-input-assistant:assist');
  const markup = renderDock(dock, { draft: '', entries: ['早先发过的一句'] });
  assert.match(markup, /↑ 调出历史输入/);
  assert.match(markup, /@ 引用文件 \/ 会话/);
  assert.match(markup, /\/ 命令与面板/);
  assert.match(markup, /不再提示/);
});

test('a fresh conversation renders an inert dock that takes no space', () => {
  const rows = mountHost();
  const dock = rows.find((row) => row.id === 'dsh-input-assistant:assist');
  const markup = renderDock(dock, { draft: '', entries: [] });
  assert.equal(markup, '<div class="dsh-input-assistant-dock" data-dsh-input-assistant=""></div>');
});

test('the dock never renders the literal string undefined', () => {
  const rows = mountHost();
  const dock = rows.find((row) => row.id === 'dsh-input-assistant:assist');
  for (const options of [{ draft: '写一个', entries: ['写一个测试并运行'] }, { draft: '', entries: ['x'] }]) {
    assert.doesNotMatch(renderDock(dock, options), /undefined/);
  }
});
