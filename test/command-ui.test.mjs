import assert from 'node:assert/strict';
import test from 'node:test';
let loaded;
globalThis.window = { __ModuleLoader__: { load: value => { loaded = value; } } };
globalThis.document = { querySelector: () => null, createElement: () => ({dataset:{}}), head:{appendChild(){}} };
await import('../client.js');

function mount(withCommands, services = {}, react = {}) {
  const rows = new Map();
  const slots = new Map();
  const cleanup = [];
  const effect = fn => { const off = fn(); if (typeof off === 'function') cleanup.push(off); };
  const commandUi = { register(row) { rows.set(row.name, row); return () => rows.delete(row.name); } };
  loaded.factory(() => ({createElement:(type,props,...children)=>({type,props,children}), ...react})).apply({
    get: key => services[key],
    inject: (keys, fn) => { if (keys.every(key => key === 'commandUi' ? withCommands : services[key] !== undefined)) fn({ ...services, commandUi, effect, get: key => services[key] }); },
    slots: { inject: (_, fn) => fn(), register: ({id}, render) => { slots.set(id, render); return () => slots.delete(id); } },
    effect,
  });
  return {rows, slots, dispose: () => { for (const off of cleanup.reverse()) off(); }};
}

test('native add command opens only its own composer and unregisters on disposal', () => {
  const {rows, slots, dispose} = mount(true);
  const row = rows.get('composer-add-context');
  assert.ok(row, 'native composer add command should be registered');
  assert.equal(typeof row.description, 'function');
  const render = slots.get('dsh-input-recall:add');
  const a = render({sessionId:'a'}).props.menu;
  const b = render({sessionId:'b'}).props.menu;
  const opened = [];
  assert.equal(row.available({sessionId:'b'}), false);
  a.subscribe(() => opened.push('a'));
  const unsubscribe = b.subscribe(() => opened.push('b'));
  assert.equal(row.available({sessionId:'b'}), true);
  assert.equal(row.available({sessionId:'missing'}), false);
  row.ui.run({sessionId:'b'});
  assert.deepEqual(opened, ['b']);
  unsubscribe();
  row.ui.run({sessionId:'b'});
  assert.deepEqual(opened, ['b']);
  assert.equal(row.available({sessionId:'b'}), false);
  assert.equal(rows.has('composer-model'), false, 'do not shadow host model commands without a real adapter');
  dispose();
  assert.equal(rows.size, 0);
  assert.equal(slots.size, 0);
});

test('optional real model services register route and effort popups without prompt submission', async () => {
  const calls = [];
  const state = {status:'ready',current:{provider:'real',model:'m'},groups:[{id:'real',name:'Real',models:[{id:'m',name:'Actual',reasoning:{defaultEffort:'hi',efforts:[{id:'hi',name:'High'}]}}]}]};
  const directory = {load:async()=>state,store:{getSnapshot:()=>state},select:async value=>{calls.push(value);return {ok:true};}};
  const binding = {session:{projections:{faceOf:()=>({getSnapshot:()=>undefined})}}};
  const {rows,slots,dispose} = mount(true,{sessions:{binding:()=>binding,subagentAddress:()=>undefined},modelDirectories:{directoryFor:()=>directory}});
  const render = slots.get('dsh-input-recall:add'); render({sessionId:'s'}).props.menu.subscribe(()=>{});
  const model = rows.get('composer-model'); assert.ok(model); assert.equal(model.available({sessionId:'s'}),true);
  assert.equal(model.ui.kind,'popupSelect');
  const options = await model.ui.options({sessionId:'s'},new AbortController().signal);
  assert.equal(options[0].label,'Actual');
  await model.ui.onSelect(options[0],{sessionId:'s'});
  const reasoning = rows.get('composer-reasoning');
  await reasoning.ui.onSelect((await reasoning.ui.options({sessionId:'s'}))[0],{sessionId:'s'});
  assert.deepEqual(calls,[{provider:'real',model:'m',reasoningEffort:'hi'},{provider:'real',model:'m',reasoningEffort:'hi'}]);
  dispose(); assert.equal(rows.size,0);
});

test('independent add surface still registers without commandUi', () => {
  const {rows, slots} = mount(false);
  assert.equal(rows.size, 0);
  assert.ok(slots.has('dsh-input-recall:add'));
});

test('add menu hands a zero-width revision-guarded span to the native picker', () => {
  const scope = {};
  const calls = [];
  let open = false;
  let stateIndex = 0;
  let refIndex = 0;
  const refs = [];
  const { slots, dispose } = mount(false, {
    sessions: { scope(id) { assert.equal(id, 'a'); return scope; } },
    inputTriggers: { sessionOf(actual) { assert.equal(actual, scope); return {toggleSource(...args) { calls.push(args); }}; } },
  }, {
    useState: initial => stateIndex++ === 0 ? [open, next => { open = next; }] : [initial, () => {}],
    useRef: () => { const i = refIndex++; return refs[i] ??= {current:null}; }, useEffect: () => {},
  });
  let selection = {start:1, end:4, draftRev:7};
  const node = slots.get('dsh-input-recall:add')({sessionId:'a',
    useInput: select => select({draft:'keep this draft', phase:'plain'}),
    inputActions: {captureInsertion: () => { if (selection instanceof Error) throw selection; return selection; } },
  });
  const walk = value => Array.isArray(value) ? value.flatMap(walk) : value?.type ? [value, ...walk(value.children)] : [];
  const textOf = value => [value?.children].flat(Infinity).map(child => typeof child === 'string' ? child : (child?.children ? textOf(child) : '')).join(' ');
  const render = () => { stateIndex = refIndex = 0; return walk(node.type(node.props)); };
  const trigger = render().find(row => row.type === 'button');
  trigger.props.onMouseDown({button:0, preventDefault() {}});
  trigger.props.onClick({detail:1});
  selection = {start:0,end:0,draftRev:7};
  const button = render().find(row => row.type === 'button' && (textOf(row).includes('Reference file or session') || textOf(row).includes('引用文件或会话')));
  assert.ok(button);
  assert.equal(button.props.disabled, false);
  button.props.onClick({currentTarget:{closest: () => null}});
  assert.deepEqual(calls, [['reference', {trigger:'@', query:'', quoted:false, position:'inline', span:{start:4,end:4,draftRev:7}}]]);
  trigger.props.onMouseDown({button:0, preventDefault() {}});
  trigger.props.onClick({detail:1});
  selection = {start:0,end:0,draftRev:8};
  button.props.onClick({currentTarget:{closest: () => null}});
  assert.equal(calls.length, 1, 'a menu opened on an older revision must not call the picker');
  render().find(row => row.type === 'button').props.onClick({detail:1});
  selection = new Error('editor selection unavailable');
  const closedTrigger = render().find(row => row.type === 'button');
  assert.doesNotThrow(() => closedTrigger.props.onMouseDown({button:0, preventDefault() {}}));
  closedTrigger.props.onClick({detail:1});
  assert.ok(render().some(row => row.props?.role === 'dialog'));
  selection = {start:2,end:2,draftRev:8};
  button.props.onClick({currentTarget:{closest: () => null}});
  assert.equal(calls.length, 1, 'failed opening capture must reject reference instead of silently changing insertion position');
  dispose();
});
