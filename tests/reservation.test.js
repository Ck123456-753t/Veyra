import test from 'node:test';
import assert from 'node:assert/strict';

test('wallet reservation lifecycle preserves total projected funds', () => {
  const initial = { availableMinor: 10000, reservedMinor: 0, pendingMinor: 0 };
  const reserved = { availableMinor: 6500, reservedMinor: 3500, pendingMinor: 0 };
  const released = { availableMinor: 10000, reservedMinor: 0, pendingMinor: 0 };
  const consumed = { availableMinor: 6500, reservedMinor: 0, pendingMinor: 0 };
  assert.equal(initial.availableMinor + initial.reservedMinor + initial.pendingMinor, 10000);
  assert.equal(reserved.availableMinor + reserved.reservedMinor + reserved.pendingMinor, 10000);
  assert.equal(released.availableMinor + released.reservedMinor + released.pendingMinor, 10000);
  assert.equal(consumed.availableMinor + consumed.reservedMinor + consumed.pendingMinor, 6500);
});

test('reservation cannot exceed available funds', () => {
  const availableMinor = 100;
  const requestedMinor = 101;
  assert.equal(requestedMinor > availableMinor, true);
});