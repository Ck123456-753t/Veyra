import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { Wallet } from '../models/Wallet.js';
import { LedgerAccount } from '../models/LedgerAccount.js';
import { LedgerTransaction } from '../models/LedgerTransaction.js';
import { LedgerEntry } from '../models/LedgerEntry.js';
import { LedgerSequence } from '../models/LedgerSequence.js';
import { WalletReservation } from '../models/WalletReservation.js';
import { assertBalancedEntries, assertJournalAmount, projectedBalanceAfterEntry } from '../utils/ledger.js';
import { reference } from '../utils/ids.js';
import { AppError, notFound } from '../utils/errors.js';

function hashPostingRequest({ type, amountMinor, currency, entries, idempotencyKey, metadata }) {
  return crypto.createHash('sha256').update(JSON.stringify({ type, amountMinor, currency, entries, idempotencyKey, metadata: metadata || {} })).digest('hex');
}

async function nextSequences(count, session) {
  const sequence = await LedgerSequence.findOneAndUpdate(
    { _id: 'global' },
    { $inc: { nextSequence: count } },
    { upsert: true, new: true, session, setDefaultsOnInsert: true }
  );
  return Array.from({ length: count }, (_, index) => sequence.nextSequence - count + index + 1);
}

async function loadPostingAccounts(entries, currency, session) {
  const walletEntries = entries.filter((entry) => entry.walletId);
  const accountEntries = entries.filter((entry) => entry.ledgerAccountId);
  const walletIds = walletEntries.map((entry) => entry.walletId);
  const wallets = await Wallet.find({ _id: { $in: walletIds }, currency, status: 'ACTIVE' }).session(session);
  if (wallets.length !== new Set(walletIds.map(String)).size) throw new AppError(409, 'WALLET_UNAVAILABLE', 'Every posting wallet must be active and use the same currency');
  const walletsById = new Map(wallets.map((wallet) => [String(wallet._id), wallet]));
  const accountsByKey = new Map();
  for (const entry of walletEntries) {
    const key = `wallet:${entry.walletId}`;
    if (accountsByKey.has(key)) continue;
    let ledgerAccount = await LedgerAccount.findOne({ walletId: entry.walletId, currency, status: 'ACTIVE' }).session(session);
    if (!ledgerAccount) {
      [ledgerAccount] = await LedgerAccount.create([{ walletId: entry.walletId, accountReference: reference('VYR-LDG'), currency, accountType: 'WALLET' }], { session });
    }
    accountsByKey.set(key, ledgerAccount);
  }
  for (const entry of accountEntries) {
    const key = `account:${entry.ledgerAccountId}`;
    if (accountsByKey.has(key)) continue;
    const ledgerAccount = await LedgerAccount.findOne({ _id: entry.ledgerAccountId, currency, status: 'ACTIVE' }).session(session);
    if (!ledgerAccount) throw new AppError(409, 'LEDGER_ACCOUNT_UNAVAILABLE', 'Every posting ledger account must be active and use the same currency');
    accountsByKey.set(key, ledgerAccount);
  }
  return { walletsById, accountsByKey };
}

export async function ensureWalletLedgerAccount(walletId, currency = 'KES', session) {
  const wallet = await Wallet.findOne({ _id: walletId, currency }).session(session);
  if (!wallet) throw notFound('Wallet not found');
  let ledgerAccount = await LedgerAccount.findOne({ walletId: wallet._id }).session(session);
  if (!ledgerAccount) {
    [ledgerAccount] = await LedgerAccount.create([{ walletId: wallet._id, accountReference: reference('VYR-LDG'), currency, accountType: 'WALLET' }], { session });
  }
  return ledgerAccount;
}

export async function ensureProviderLedgerAccount({ provider, purpose, currency = 'KES', accountReference }, session) {
  if (!provider || !purpose) throw new AppError(500, 'LEDGER_ACCOUNT_CONFIGURATION', 'Provider ledger account requires a provider and purpose');
  let account = await LedgerAccount.findOne({ provider, purpose, currency, accountType: { $ne: 'WALLET' }, status: 'ACTIVE' }).session(session);
  if (!account) {
    [account] = await LedgerAccount.create([{
      accountReference: accountReference || reference('VYR-EXT'),
      currency,
      accountType: purpose === 'PAYOUT' ? 'PROVIDER_PAYOUT' : 'PROVIDER_SETTLEMENT',
      provider,
      purpose
    }], { session });
  }
  return account;
}

export async function postBalancedJournal({ type, amountMinor, currency = 'KES', entries, idempotencyKey, metadata = {} }, session) {
  assertBalancedEntries(entries);
  assertJournalAmount(amountMinor, entries);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AppError(400, 'INVALID_POSTING_AMOUNT', 'Journal amount must be a positive safe integer');
  if (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120) throw new AppError(400, 'IDEMPOTENCY_REQUIRED', 'A posting idempotency key is required');
  const requestHash = hashPostingRequest({ type, amountMinor, currency, entries, idempotencyKey, metadata });
  const existing = await LedgerTransaction.findOne({ idempotencyKey }).session(session);
  if (existing) {
    if (existing.requestHash !== requestHash) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'The posting key was already used for a different journal');
    return { ledgerTransaction: existing, idempotent: true };
  }

  const { walletsById, accountsByKey } = await loadPostingAccounts(entries, currency, session);
  const projected = new Map();
  for (const entry of entries) {
    if (!entry.walletId) continue;
    const wallet = walletsById.get(String(entry.walletId));
    const bucket = entry.bucket || 'available';
    const key = `${wallet._id}:${bucket}`;
    const field = `${bucket}Minor`;
    const current = projected.has(key) ? projected.get(key) : wallet[field];
    projected.set(key, projectedBalanceAfterEntry(current, entry));
  }
  const sequences = await nextSequences(entries.length, session);
  const [ledgerTransaction] = await LedgerTransaction.create([{
    reference: reference('VYR-LDG'), type, status: 'POSTED', amountMinor, debitMinor: entries.filter((entry) => entry.side === 'DEBIT').reduce((sum, entry) => sum + entry.amountMinor, 0), creditMinor: entries.filter((entry) => entry.side === 'CREDIT').reduce((sum, entry) => sum + entry.amountMinor, 0), currency, idempotencyKey, requestHash, reversalOf: metadata.reversalOf, metadata
  }], { session });
  await LedgerEntry.insertMany(entries.map((entry, index) => {
    const accountKey = entry.walletId ? `wallet:${entry.walletId}` : `account:${entry.ledgerAccountId}`;
    return { ...entry, ledgerTransactionId: ledgerTransaction._id, ledgerAccountId: accountsByKey.get(accountKey)._id, sequence: sequences[index], currency, bucket: entry.bucket || 'available' };
  }), { session });
  for (const [key, value] of projected) {
    const [walletId, bucket] = key.split(':');
    await Wallet.updateOne({ _id: walletId, status: 'ACTIVE' }, { $set: { [`${bucket}Minor`]: value } }, { session });
  }
  return { ledgerTransaction, idempotent: false };
}

export async function reserveWalletFunds({ walletId, amountMinor, purpose = 'OPERATION', idempotencyKey }, session) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AppError(400, 'INVALID_RESERVATION_AMOUNT', 'Reservation amount must be positive');
  if (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120) throw new AppError(400, 'IDEMPOTENCY_REQUIRED', 'A reservation idempotency key is required');
  const existing = await WalletReservation.findOne({ walletId, idempotencyKey }).session(session);
  if (existing) {
    if (existing.amountMinor !== amountMinor || existing.purpose !== purpose) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'The reservation key was already used for a different reservation');
    return existing;
  }
  const wallet = await Wallet.findOneAndUpdate({ _id: walletId, status: 'ACTIVE', availableMinor: { $gte: amountMinor } }, { $inc: { availableMinor: -amountMinor, reservedMinor: amountMinor } }, { new: true, session });
  if (!wallet) throw new AppError(409, 'INSUFFICIENT_AVAILABLE_FUNDS', 'Available wallet balance is too low');
  const [reservation] = await WalletReservation.create([{ reference: reference('VYR-RES'), walletId, amountMinor, currency: wallet.currency, purpose, idempotencyKey }], { session });
  return reservation;
}

export async function releaseWalletReservation({ reservationId }, session) {
  const reservation = await WalletReservation.findOne({ _id: reservationId, status: 'RESERVED' }).session(session);
  if (!reservation) throw new AppError(409, 'RESERVATION_NOT_FOUND', 'Wallet reservation could not be released');
  const wallet = await Wallet.findOneAndUpdate({ _id: reservation.walletId, status: 'ACTIVE', reservedMinor: { $gte: reservation.amountMinor } }, { $inc: { availableMinor: reservation.amountMinor, reservedMinor: -reservation.amountMinor } }, { new: true, session });
  if (!wallet) throw new AppError(409, 'RESERVATION_NOT_FOUND', 'Wallet reservation could not be released');
  reservation.status = 'RELEASED'; reservation.releasedAt = new Date(); await reservation.save({ session });
  return { reservation, wallet };
}

export async function consumeWalletReservation({ reservationId, alreadyPosted = false }, session) {
  const reservation = await WalletReservation.findOne({ _id: reservationId, status: 'RESERVED' }).session(session);
  if (!reservation) throw new AppError(409, 'RESERVATION_NOT_FOUND', 'Wallet reservation could not be consumed');
  const wallet = alreadyPosted
    ? await Wallet.findById(reservation.walletId).session(session)
    : await Wallet.findOneAndUpdate({ _id: reservation.walletId, status: 'ACTIVE', reservedMinor: { $gte: reservation.amountMinor } }, { $inc: { reservedMinor: -reservation.amountMinor } }, { new: true, session });
  if (!wallet || wallet.status !== 'ACTIVE') throw new AppError(409, 'RESERVATION_NOT_FOUND', 'Wallet reservation could not be consumed');
  reservation.status = 'CONSUMED'; reservation.consumedAt = new Date(); await reservation.save({ session });
  return { reservation, wallet };
}

export async function getWalletStatement(walletId, { limit = 100, before } = {}) {
  const query = { walletId };
  if (before) query.createdAt = { $lt: new Date(before) };
  return LedgerEntry.find(query).sort({ sequence: -1 }).limit(Math.min(Number(limit) || 100, 200)).populate('ledgerTransactionId', 'reference type status amountMinor debitMinor creditMinor currency postedAt metadata');
}

export async function getWalletLedgerBalance(walletId) {
  const entries = await LedgerEntry.find({ walletId }).lean();
  return entries.reduce((balance, entry) => entry.side === 'CREDIT' ? balance + entry.amountMinor : balance - entry.amountMinor, 0);
}

export async function withLedgerTransaction(callback) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await callback(session); });
    return result;
  } finally { await session.endSession(); }
}