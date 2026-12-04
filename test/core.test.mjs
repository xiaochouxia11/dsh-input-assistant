import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

// The pure helpers live between the `core` markers in client.js, which is a
// browser script and cannot be imported. Evaluate exactly that slice so the
// history and completion rules are tested, not a copy of them.
const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '..', 'client.js'), 'utf8');
const start = source.indexOf('// #region core');
const end = source.indexOf('// #endregion core');
assert.ok(start > 0 && end > start, 'client.js must keep the core region markers');

const core = new Function(
  source.slice(start, end) + '\nreturn { pushHistory, suggestFor, confirmedHistory: typeof confirmedHistory === "function" ? confirmedHistory : undefined };',
)();

test('pushHistory appends newest last and moves a repeated entry to the end', () => {
  let list = core.pushHistory([], 'first', 100);
  assert.deepEqual(list, ['first']);
  list = core.pushHistory(list, 'second', 100);
  assert.deepEqual(list, ['first', 'second']);
  list = core.pushHistory(list, 'first', 100);
  assert.deepEqual(list, ['second', 'first']);
});

test('pushHistory trims, skips blank and oversized drafts, and caps the list', () => {
  assert.deepEqual(core.pushHistory(['a'], '   ', 10), ['a']);
  assert.deepEqual(core.pushHistory(['a'], 'b'.repeat(4001), 10), ['a']);
  const list = core.pushHistory(['keep'], '  spaced  ', 10);
  assert.deepEqual(list, ['keep', 'spaced']);
  const capped = core.pushHistory(['1', '2'], '3', 2);
  assert.deepEqual(capped, ['2', '3']);
});

test('pushHistory tolerates a broken or missing history array', () => {
  assert.deepEqual(core.pushHistory(null, 'x', 5), ['x']);
  assert.deepEqual(core.pushHistory(undefined, '', 5), []);
});

test('suggestFor returns only longer continuations, most recent first', () => {
  const entries = ['写一个测试', '写一个 README', '写一个测试并运行'];
  assert.deepEqual(core.suggestFor(entries, '写一个'), ['测试并运行', ' README', '测试']);
  assert.deepEqual(core.suggestFor(entries, '写一个 README'), []);
});

test('suggestFor ignores blank drafts, non-prefixes and caps its result', () => {
  assert.deepEqual(core.suggestFor(['alpha'], '   '), []);
  assert.deepEqual(core.suggestFor(['alpha'], 'beta'), []);
  const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
  assert.deepEqual(core.suggestFor(many, 'a'), ['6', '5', '4', '3', '2']);
  assert.deepEqual(core.suggestFor(many, 'a', 2), ['6', '5']);
  assert.deepEqual(core.suggestFor(null, 'a'), []);
});

test('suggestFor keeps multi-line drafts compilable (no dangling suffix)', () => {
  const entries = ['line one\nline two'];
  assert.deepEqual(core.suggestFor(entries, 'line one'), ['\nline two']);
  assert.deepEqual(core.suggestFor(entries, 'line one\nline two'), []);
});

test('history uses only committed human text from the loaded chat', () => {
  const node = (text, patch = {}) => ({ kind: 'user', messageId: 'saved', source: { kind: 'user' }, content: [{ type: 'text', text }], ...patch });
  assert.deepEqual(core.confirmedHistory([
    node('first'), node('pending', { messageId: undefined }),
    node('auto', { source: { kind: 'schedule' } }),
    node('reply', { kind: 'assistant' }),
    node('', { content: [{ type: 'image' }] }),
    node('mixed', { content: [{ type: 'text', text: 'mixed' }, { type: 'file' }] }),
    node('admitted', { kind: 'steering' }), node('last'),
  ]), ['first', 'admitted', 'last']);
  assert.deepEqual(core.confirmedHistory(undefined), []);
});

test('history preserves indentation and trailing newlines verbatim', () => {
  const nodes = ['\n ', '    const x = 1;\n', 'const x = 1;', '    const x = 1;\n'].map((text, i) => ({
    kind: 'user', messageId: String(i), source: { kind: 'user' }, content: [{ type: 'text', text }],
  }));
  assert.deepEqual(core.confirmedHistory(nodes), ['const x = 1;', '    const x = 1;\n']);
});
