import { AppError } from './errors.js';

export const CURRENCIES = Object.freeze({ KES: { decimals: 2, symbol: 'KSh' } });

export function parseMinorAmount(value, currency = 'KES') {
  const config = CURRENCIES[currency];
  if (!config || typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be a positive decimal string with at most two decimal places');
  }
  const [whole, fraction = ''] = value.trim().split('.');
  const minorBigInt = BigInt(`${whole}${fraction.padEnd(config.decimals, '0')}`);
  if (minorBigInt <= 0n || minorBigInt > BigInt(Number.MAX_SAFE_INTEGER)) throw new AppError(400, 'INVALID_AMOUNT', 'Amount is outside the supported range');
  return Number(minorBigInt);
}

export function formatMinorAmount(minor, currency = 'KES') {
  const config = CURRENCIES[currency];
  if (!config || !Number.isSafeInteger(minor)) throw new AppError(500, 'INVALID_MONEY_STATE', 'Invalid minor-unit amount');
  const absolute = Math.abs(minor).toString().padStart(config.decimals + 1, '0');
  const whole = absolute.slice(0, -config.decimals) || '0';
  const fraction = absolute.slice(-config.decimals);
  return `${minor < 0 ? '-' : ''}${whole}.${fraction}`;
}

export function assertNonNegativeMinorAmount(minor) {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new AppError(400, 'INVALID_AMOUNT', 'Minor amount must be a non-negative integer');
  return minor;
}