import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boolParam, intParam, maxLengthParam, ParamError } from '../src/params.mjs';

const lim = { name: 'limit', min: 1, max: 10, fallback: 5 };

test('intParam accepts numbers and numeric strings (llama.cpp UI sends strings), default when absent', () => {
  assert.equal(intParam(undefined, lim), 5);
  assert.equal(intParam('', lim), 5);
  assert.equal(intParam('7', lim), 7);
  assert.equal(intParam(10, lim), 10);
});

test('intParam rejects out-of-range, fractional, junk', () => {
  for (const bad of [0, 11, -1, 2.5, 'abc', '3x', {}, []]) assert.throws(() => intParam(bad, lim), ParamError, String(bad));
});

test('boolParam accepts booleans and "true"/"false" strings only', () => {
  assert.equal(boolParam('FALSE', true), false);
  assert.equal(boolParam(true, false), true);
  assert.equal(boolParam(undefined, true), true);
  assert.throws(() => boolParam('maybe', true), ParamError);
  assert.throws(() => boolParam(1, true), ParamError);
});

test('maxLengthParam: 0 means unlimited, negative rejected, default applied', () => {
  assert.equal(maxLengthParam(0, 2000), undefined);
  assert.equal(maxLengthParam('0', 2000), undefined);
  assert.equal(maxLengthParam(undefined, 2000), 2000);
  assert.equal(maxLengthParam('500', 2000), 500);
  assert.throws(() => maxLengthParam(-5, 2000), ParamError);
});
