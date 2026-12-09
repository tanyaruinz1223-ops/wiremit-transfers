// Fee rules: 3% of the amount, with a minimum fee of USD 2.00.
//
// All the maths is done in whole cents (integers). JavaScript numbers are
// floating point, so 66.67 * 0.03 is not exactly 2.0001. Integers avoid that.

const FEE_PERCENT = 3;
const MIN_FEE_CENTS = 200;

// Turns a dollar amount like 66.67 into cents like 6667.
export function toCents(amount) {
  return Math.round(amount * 100);
}

// Turns cents like 6667 back into dollars like 66.67.
export function toDollars(cents) {
  return cents / 100;
}

// Returns true when the amount has no more than 2 decimal places.
export function hasAtMostTwoDecimals(amount) {
  return Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;
}

// Works out the fee in cents. Half a cent or more rounds up.
// Adding 50 before dividing by 100 is how you round to the nearest whole
// number using only integers.
export function calculateFeeCents(amountCents) {
  const percentFeeCents = Math.floor((amountCents * FEE_PERCENT + 50) / 100);
  return Math.max(percentFeeCents, MIN_FEE_CENTS);
}

// Works out the fee in dollars for a dollar amount.
export function calculateFee(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new TypeError('amount must be a number');
  }
  if (amount <= 0) {
    throw new RangeError('amount must be greater than 0');
  }
  return toDollars(calculateFeeCents(toCents(amount)));
}
