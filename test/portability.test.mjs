import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('render tests resolve React from the source checkout, not an installed DSH profile', () => {
  const testSource = readFileSync(new URL('./render.test.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(testSource, /[A-Z]:[/\\]|profiles[/\\]desktop/i);
  assert.ok(manifest.devDependencies?.react);
  assert.ok(manifest.devDependencies?.['react-dom']);
  assert.equal(manifest.dependencies?.react, undefined);
});
