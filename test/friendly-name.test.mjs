import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyName } from '../index.js';

test('friendlyName strips the scope and dsh- prefix', () => {
  assert.equal(friendlyName('@copylee/dsh-office', {}), 'Office');
  assert.equal(friendlyName('@changfenhuang/dsh-genui', {}), 'Genui');
  assert.equal(friendlyName('dsh-better-sidebar', {}), 'Better Sidebar');
  assert.equal(friendlyName('@dightendless/dsh-bridge-browser', {}), 'Bridge Browser');
});

test('friendlyName prefers real manifest titles and keeps Chinese', () => {
  assert.equal(friendlyName('dsh-input-recall', { dsh: { title: '输入助手' } }), '输入助手');
  assert.equal(friendlyName('@local/dsh-composer-context', { displayName: 'Composer Context' }), 'Composer Context');
});
