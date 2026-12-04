import assert from 'node:assert/strict';
import test from 'node:test';

let module;
globalThis.window = {
  __ModuleLoader__: { load: value => { module = value; } },
  localStorage: { getItem: () => '["previous"]', setItem() {} },
  getSelection: () => null,
  requestAnimationFrame() {},
  setTimeout() {},
};
globalThis.document = { querySelector: () => ({}), createElement: () => ({ dataset: {} }), head: { appendChild() {} } };
await import('../client.js');

function pressUp({ draft = '', phase = 'plain', attachments = [], occurrences = [], menu = false, composing = false, typeAfterRecall = false, key = 'ArrowUp', modifiers = {}, completion = false, insertResult = true } = {}) {
  let handler;
  let inputHandler;
  const editor = { contains: () => true };
  window.getSelection = () => completion ? { rangeCount: 1, isCollapsed: true, getRangeAt: () => ({ startContainer: editor, startOffset: 0 }) } : null;
  document.createRange = () => ({ selectNodeContents() {}, setStart() {}, toString: () => '' });
  const card = {
    querySelector: selector => selector === '[data-composer-input]' ? editor : menu ? {} : null,
    addEventListener: (name, fn) => {
      if (name === 'keydown') handler = fn;
      if (name === 'input') inputHandler = fn;
    },
  };
  const node = { closest: () => ({ parentElement: { querySelector: () => card } }) };
  const effects = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: initial => ({ current: initial === null ? node : initial }),
    useEffect: run => effects.push(run),
  };
  const rows = new Map();
  module.factory(() => react).apply({ slots: {
    inject: (_name, run) => run(),
    register: ({ name }, render) => rows.set(name, render),
  } });
  const writes = [];
  const component = rows.get('conversation.composer.dock')({
    sessionId: 'one', useInput: select => select({ draft, phase, attachmentIds: attachments, occurrences }),
    useChat: select => select({ legacy: { nodes: [{ kind: 'user', messageId: 'saved', source: { kind: 'user' }, content: [{ type: 'text', text: 'previous' }] }] } }),
    inputActions: { setDraft: text => writes.push(text), captureInsertion: () => ({}), insertText: text => {
      if (insertResult) writes.push(text);
      return insertResult;
    } },
  });
  component.type(component.props);
  effects.forEach(run => run());
  let prevented = false;
  handler({ ...modifiers, key, target: editor, isComposing: composing,
    preventDefault: () => { prevented = true; }, stopPropagation() {} });
  if (typeAfterRecall) {
    inputHandler({ target: editor, isTrusted: true });
    prevented = false;
    handler({ key: 'ArrowDown', target: editor,
      preventDefault: () => { prevented = true; }, stopPropagation() {} });
  }
  return { writes, prevented };
}

test('trusted input immediately ends recall so down cannot overwrite the edit', () => {
  assert.deepEqual(pressUp({ typeAfterRecall: true }), { writes: ['previous'], prevented: false });
});

const untouched = { writes: [], prevented: false };
test('Tab inserts only the suffix and never swallows a rejected insertion', () => {
  const input = { draft: 'pre', key: 'Tab', completion: true };
  assert.deepEqual(pressUp(input), { writes: ['vious'], prevented: true });
  assert.deepEqual(pressUp({ ...input, insertResult: false }), untouched);
  assert.deepEqual(pressUp({ ...input, occurrences: [{}] }), untouched);
  assert.deepEqual(pressUp({ ...input, attachments: ['upload'] }), untouched);
});
test('completion never consumes modified system/editor shortcuts', () => {
  for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
    assert.deepEqual(pressUp({ draft: 'pre', modifiers: { altKey: true, [modifier]: true } }), untouched);
  }
  assert.deepEqual(pressUp({ draft: 'pre', key: 'Escape', modifiers: { shiftKey: true } }), untouched);
  assert.deepEqual(pressUp({ draft: 'pre', modifiers: { altKey: true } }), { writes: [], prevented: true });
});
test('empty editable composer still recalls the previous message', () => {
  assert.deepEqual(pressUp(), { writes: ['previous'], prevented: true });
});
test('up arrow leaves a nonempty draft and its reference chips untouched', () => {
  assert.deepEqual(pressUp({ draft: '@[notes](docs/notes.md)' }), untouched);
});
test('up arrow leaves even a whitespace-only draft untouched', () => {
  assert.deepEqual(pressUp({ draft: '  ' }), untouched);
});
test('up arrow never writes to a sending composer', () => {
  assert.deepEqual(pressUp({ phase: 'sending' }), untouched);
});
test('up arrow leaves an attachment-only draft untouched', () => {
  assert.deepEqual(pressUp({ attachments: ['upload-one'] }), untouched);
});
test('native picker and active IME keep the up arrow', () => {
  assert.deepEqual(pressUp({ menu: true }), untouched);
  assert.deepEqual(pressUp({ composing: true }), untouched);
});
