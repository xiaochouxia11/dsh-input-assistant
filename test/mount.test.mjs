import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import test from 'node:test';

// The client module is a browser script: it talks to the host's
// `window.__ModuleLoader__` and to React, and nothing else at load time. This
// test mounts it against a fake host so the wiring that the real GUI depends
// on (slot names, ids, orders, the session-id injection, the disposer) is
// checked before the desktop app is restarted.
const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, '..', 'client.js');

const registered = [];
let loaded = null;

globalThis.window = {
  __ModuleLoader__: {
    load(options) {
      loaded = options;
    },
  },
  localStorage: {
    store: new Map(),
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null;
    },
    setItem(key, value) {
      this.store.set(key, String(value));
    },
  },
  getSelection: () => null,
  getComputedStyle: () => ({ lineHeight: '20px' }),
  requestAnimationFrame: (fn) => {
    fn();
    return 0;
  },
  setTimeout: (fn) => {
    fn();
    return 0;
  },
};

// Node exposes `navigator` as a getter-only global; the fake host locale above
// is what the module reads first, so no navigator stub is needed.
globalThis.document = {
  createElement: () => ({ dataset: {}, textContent: '' }),
  querySelector: () => null,
  head: { appendChild() {} },
};

await import(pathToFileURL(entry).href);

test('the client module registers itself with the host loader', () => {
  assert.ok(loaded !== null, 'window.__ModuleLoader__.load must be called');
  assert.equal(loaded.id, 'dsh-input-recall');
  assert.equal(typeof loaded.factory, 'function');
});

test('both surfaces register on the documented session slots', () => {
  assert.ok(loaded !== null);
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useRef: (init) => ({ current: init }),
  };
  const plugin = loaded.factory((name) => {
    if (name === 'react') return reactStub;
    throw new Error('unexpected require: ' + name);
  });

  assert.deepEqual(plugin.inject, ['slots', 'sessions', 'inputTriggers', 'conversation']);
  assert.equal(typeof plugin.apply, 'function');

  const disposers = [];
  const opened = [];
  const scope = {};
  const services = {
    locale: { getLocale: () => 'zh-CN' },
    sessions: { scope: (id) => id === 'session-1' ? scope : undefined },
    inputTriggers: {
      sessionOf(sessionScope) {
        assert.equal(sessionScope, scope);
        return { toggleSource: (...args) => opened.push(args) };
      },
    },
  };
  const fakeCtx = {
    get: (name) => services[name],
    slots: {
      inject(name, factory) {
        const dispose = factory();
        return () => {
          disposers.push(name);
          if (typeof dispose === 'function') dispose();
        };
      },
      register(options, render) {
        registered.push({ ...options, render });
        return () => {};
      },
    },
    on() {},
    effect(fn) {
      fn();
    },
  };

  plugin.apply(fakeCtx);

  const left = registered.find((row) => row.name === 'conversation.input.left');
  const dock = registered.find((row) => row.name === 'conversation.composer.dock');
  assert.ok(left, 'the context control must register on conversation.input.left');
  assert.equal(left.id, 'dsh-input-recall:context');
  assert.equal(left.order, 20);
  assert.ok(dock, 'the assist row must register on conversation.composer.dock');
  assert.equal(dock.id, 'dsh-input-recall:assist');
  assert.equal(dock.order, 10);
  assert.equal(dock.inject, undefined, 'sessionId arrives as a slot standard prop, not a registration inject');
  assert.equal(typeof dock.render, 'function');
  const element = dock.render({ sessionId: 'session-1', useInput: () => ({}), inputActions: {} });
  assert.equal(element.props.t.context, '添加上下文');
  assert.equal(typeof left.render, 'function');
  const makeButton = ({ draft, phase = 'plain', sessionId = 'session-1', span }) => {
    const control = left.render({
      sessionId,
      useInput: (select) => select({ draft, phase }),
      inputActions: {
        captureInsertion: () => span,
        insertText: () => assert.fail('opening a menu must not type into the draft'),
      },
    });
    return control.type(control.props);
  };
  let refocused = false;
  const focusEditor = { focus: ({ preventScroll }) => { refocused = preventScroll; } };
  const currentTarget = { closest: selector => selector === '[data-composer-card]'
    ? { querySelector: selector => selector === '[data-composer-input]' ? focusEditor : null }
    : null };
  const button = makeButton({ draft: '甲乙丙丁', span: { start: 1, end: 3, draftRev: 7 } });
  for (const mouseButton of [2, 0]) button.props.onMouseDown({ button: mouseButton, preventDefault() {} });
  assert.deepEqual(opened, [], 'mouse down only preserves the caret');
  button.props.onClick({ detail: 0, currentTarget });
  assert.equal(refocused, true, 'return focus so the native picker receives Escape');
  assert.deepEqual(opened, [['reference', {
    trigger: '@', query: '', quoted: false, position: 'inline',
    span: { start: 3, end: 3, draftRev: 7 },
  }]], 'keyboard activation opens the native menu without replacing selected text');

  const emptyButton = makeButton({ draft: '', span: { start: 0, end: 0, draftRev: 9 } });
  emptyButton.props.onClick({ detail: 1, currentTarget });
  assert.deepEqual(opened[1], ['reference', {
    trigger: '@', query: '', quoted: false, position: 'leading',
    span: { start: 0, end: 0, draftRev: 9 },
  }], 'pointer activation works in the empty draft without typing a marker');

  const unavailable = makeButton({ draft: '未发送', phase: 'sending' });
  assert.equal(unavailable.props.disabled, true);
  unavailable.props.onClick({ detail: 0, currentTarget });
  const stale = makeButton({ draft: '', sessionId: 'closed-session' });
  stale.props.onClick({ detail: 0, currentTarget });
  assert.equal(opened.length, 2, 'sending or unmounted sessions cannot open the picker');
});

test('every copy key used by the client exists in both locale files', async () => {
  const source = await readFile(entry, 'utf8');
  const used = new Set([...source.matchAll(/\bt\.([A-Za-z][A-Za-z0-9]*)/g)].map((match) => match[1]));
  assert.ok(used.size > 5, 'the client should read its copy through the locale table');
  for (const locale of ['zh', 'en']) {
    const table = JSON.parse(await readFile(join(here, '..', 'locale', locale + '.json'), 'utf8'));
    for (const key of used) {
      assert.ok(typeof table[key] === 'string' && table[key] !== '', 'locale/' + locale + '.json is missing ' + key);
    }
  }
});
