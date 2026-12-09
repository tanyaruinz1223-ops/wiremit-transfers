import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateFee } from '../src/fee.js';

// The expected results table from the brief.
const cases = [
  { amount: 10.0, expectedFee: 2.0 },
  { amount: 50.0, expectedFee: 2.0 },
  { amount: 66.67, expectedFee: 2.0 },
  { amount: 100.0, expectedFee: 3.0 },
  { amount: 1000.0, expectedFee: 30.0 },
];

for (const { amount, expectedFee } of cases) {
  test(`fee for ${amount.toFixed(2)} is ${expectedFee.toFixed(2)}`, () => {
    assert.equal(calculateFee(amount), expectedFee);
  });
}

test('the minimum fee applies up to the point where 3% reaches 2.00', () => {
  assert.equal(calculateFee(66.66), 2.0);
  assert.equal(calculateFee(66.67), 2.0);
  assert.equal(calculateFee(67.0), 2.01);
});

test('the fee keeps its cents instead of rounding to whole dollars', () => {
  assert.equal(calculateFee(250), 7.5);
  assert.equal(calculateFee(333.33), 10.0);
});

test('half a cent rounds up', () => {
  // 3% of 75.50 is 2.265
  assert.equal(calculateFee(75.5), 2.27);
});

test('rejects values that are not usable amounts', () => {
  assert.throws(() => calculateFee('100'), TypeError);
  assert.throws(() => calculateFee(NaN), TypeError);
  assert.throws(() => calculateFee(undefined), TypeError);
  assert.throws(() => calculateFee(0), RangeError);
  assert.throws(() => calculateFee(-5), RangeError);
});
