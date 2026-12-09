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

function pressUp({ draft = '', phase = 'plain', attachments = [], occurrences = [], menu = false, composing = false, typeAfterRecall = false, key = 'ArrowUp', modifiers = {}, completion = false, insertResult = true, tail = '', selected = false, afterRecallKey, caretTop = 0, cleanupAsync = false, portal = false, portalHidden = false, triggerOpen, menuSession = 'one' } = {}) {
  let handler;
  let inputHandler;
  let focusCalls = 0;
  let triggerReads = 0;
  let currentTail = '';
  let currentSelected = false;
  let currentTop = 0;
  const editor = { contains: () => true, getBoundingClientRect: () => ({top:0}), focus: () => { focusCalls++; } };
  const range = () => ({ startContainer: editor, startOffset: 0, cloneRange: range, collapse() {}, getBoundingClientRect: () => ({top:currentTop,width:1,height:20}) });
  window.getSelection = () => ({ rangeCount: 1, isCollapsed: !currentSelected, getRangeAt: range, removeAllRanges() {}, addRange() {} });
  document.createRange = () => ({ selectNodeContents() {}, setStart() {}, collapse() {}, toString: () => currentTail });
  window.getComputedStyle = () => ({lineHeight:'20px',display:'block',visibility:'visible'});
  document.querySelectorAll = () => portal ? [{hidden:portalHidden,getAttribute:name=>name==='data-session-id'?menuSession:null,closest:()=>null,getClientRects:()=>[{}]}] : [];
  const frames = new Map(), timers = new Map(), queued = [];
  let nextId = 0;
  window.requestAnimationFrame = fn => { const id=++nextId; frames.set(id,fn); queued.push(fn); return id; };
  window.cancelAnimationFrame = id => frames.delete(id);
  window.setTimeout = fn => { const id=++nextId; timers.set(id,fn); queued.push(fn); return id; };
  window.clearTimeout = id => timers.delete(id);
  const card = {
    querySelector: selector => selector === '[data-composer-input]' ? editor : menu ? {} : null,
    removeEventListener() {},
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
  module.factory(() => react).apply({
    get(name) {
      if (name === 'conversation') return undefined; // No reference codec in this keyboard-only fixture.
      if (name === 'sessions') return { scope: id => triggerOpen === undefined ? undefined : {id} };
      if (name === 'inputTriggers') return { sessionOf: scope => {
        assert.equal(scope.id, 'one', 'trigger state must be read for this composer only');
        return {menu:{getSnapshot:()=>({open:triggerOpen === 'after' ? triggerReads++ > 0 : triggerOpen})}};
      } };
      if (name === 'locale') return { getLocale: () => 'en' };
      throw new Error(`Unexpected service: ${name}`);
    },
    slots: {
      inject: (_name, run) => run(),
      register: ({ name }, render) => rows.set(name, render),
    },
  });
  const writes = [];
  const component = rows.get('conversation.composer.dock')({
    sessionId: 'one',
    ...(triggerOpen === undefined ? {} : {
      sessions: {scope: id => { assert.equal(id,'one'); return {id}; }},
      inputTriggers: {sessionOf: scope => { assert.equal(scope.id,'one'); return {menu:{getSnapshot:()=>({open:triggerOpen === 'after' ? triggerReads++ > 0 : triggerOpen})}}; }},
    }),
    useInput: select => select({ draft, phase, attachmentIds: attachments, occurrences }),
    useChat: select => select({ legacy: { nodes: [{ kind: 'user', messageId: 'saved', source: { kind: 'user' }, content: [{ type: 'text', text: 'previous' }] }] } }),
    inputActions: { setDraft: text => writes.push(text), captureInsertion: () => ({}), insertText: text => {
      if (insertResult) writes.push(text);
      return insertResult;
    } },
  });
  component.type(component.props);
  const cleanups = effects.map(run => run()).filter(fn => typeof fn === 'function');
  if (!afterRecallKey) { currentTail=tail; currentSelected=selected; currentTop=caretTop; }
  let prevented = false;
  handler({ ...modifiers, key, target: editor, isComposing: composing,
    preventDefault: () => { prevented = true; }, stopPropagation() {} });
  if (typeAfterRecall) {
    inputHandler({ target: editor, isTrusted: true });
    prevented = false;
    handler({ key: 'ArrowDown', target: editor,
      preventDefault: () => { prevented = true; }, stopPropagation() {} });
  }
  if (afterRecallKey) {
    currentTail=tail; currentSelected=selected; currentTop=caretTop;
    prevented=false;
    handler({key:afterRecallKey,target:editor,preventDefault:()=>{prevented=true;},stopPropagation(){}});
  }
  if (cleanupAsync) {
    cleanups.reverse().forEach(fn => fn());
    assert.equal(frames.size, 0, 'cleanup cancels pending animation frames');
    assert.equal(timers.size, 0, 'cleanup cancels pending guard timers');
    queued.forEach(fn => fn());
    assert.equal(focusCalls, 0, 'even already-queued callbacks cannot focus a disposed composer');
  }
  return { writes, prevented };
}

test('trusted input immediately ends recall so down cannot overwrite the edit', () => {
  assert.deepEqual(pressUp({ typeAfterRecall: true }), { writes: ['previous'], prevented: false });
});

const untouched = { writes: [], prevented: false };
test('session trigger store owns keys even with its menu portaled outside the card', () => {
  for (const key of ['ArrowUp','ArrowDown','Tab','Escape']) {
    assert.deepEqual(pressUp({key,draft:key==='ArrowUp'?'':'pre',triggerOpen:true}), untouched);
  }
});
test('trigger opened after recall immediately retains down-arrow ownership', () => {
  assert.deepEqual(pressUp({triggerOpen:'after',afterRecallKey:'ArrowDown'}), {writes:['previous'],prevented:false});
});
test('visible portal menu fallback is session-scoped and does not disable ordinary keys', () => {
  for (const key of ['ArrowUp','ArrowDown','Tab','Escape']) {
    assert.deepEqual(pressUp({key,draft:key==='ArrowUp'?'':'pre',portal:true}), untouched);
  }
  assert.deepEqual(pressUp({portal:true,menuSession:'other'}), {writes:['previous'],prevented:true});
  assert.deepEqual(pressUp({portal:true,portalHidden:true}), {writes:['previous'],prevented:true});
  assert.deepEqual(pressUp({portal:true,menuSession:null}), untouched);
  assert.deepEqual(pressUp({triggerOpen:false,portal:true}), {writes:['previous'],prevented:true});
});
test('Tab requires exact text end, including trailing whitespace and newlines', () => {
  for (const tail of [' ', '\n', '\t']) assert.deepEqual(pressUp({draft:'pre',key:'Tab',completion:true,tail}), untouched);
  assert.deepEqual(pressUp({draft:'pre',key:'Tab',completion:true,selected:true}), untouched);
});
test('history browsing leaves middle lines and selected text to the editor', () => {
  for (const key of ['ArrowUp','ArrowDown']) {
    for (const caretTop of [20,40]) assert.deepEqual(pressUp({afterRecallKey:key,caretTop,tail:'next line'}), {writes:['previous'],prevented:false});
    assert.deepEqual(pressUp({afterRecallKey:key,selected:true}), {writes:['previous'],prevented:false});
  }
});
test('history browsing retains boundary navigation', () => {
  assert.deepEqual(pressUp({afterRecallKey:'ArrowUp'}), {writes:['previous'],prevented:true});
  assert.deepEqual(pressUp({afterRecallKey:'ArrowDown'}), {writes:['previous',''],prevented:true});
});
test('composer cleanup cancels pending recall work and invalidates queued callbacks', () => {
  pressUp({cleanupAsync:true});
});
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
test('native picker and active IME retain editor shortcuts', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'Tab', 'Escape']) {
    const input = { key, draft: key === 'ArrowUp' ? '' : 'pre', completion: true };
    assert.deepEqual(pressUp({ ...input, menu: true }), untouched);
    assert.deepEqual(pressUp({ ...input, composing: true }), untouched);
    assert.deepEqual(pressUp({ ...input, modifiers: { keyCode: 229 } }), untouched);
  }
});
