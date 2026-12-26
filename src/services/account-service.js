import { Account } from '../models/Account.js';
import { Wallet } from '../models/Wallet.js';
import { LedgerAccount } from '../models/LedgerAccount.js';
import { reference } from '../utils/ids.js';

export async function createAccountAndWallet({ userId, kind }, session) {
  const account = await Account.create([{ userId, kind, reference: reference(kind === 'CUSTOMER' ? 'VYR-CUS' : 'VYR-MER') }], { session });
  const wallet = await Wallet.create([{ accountId: account[0]._id, currency: 'KES' }], { session });
  const [ledgerAccount] = await LedgerAccount.create([{ walletId: wallet[0]._id, accountReference: reference('VYR-LDG'), currency: 'KES' }], { session });
  return { account: account[0], wallet: wallet[0], ledgerAccount };
}

export async function getWalletForUser(userId, kind = 'CUSTOMER') {
  const account = await Account.findOne({ userId, kind });
  if (!account) return null;
  const wallet = await Wallet.findOne({ accountId: account._id });
  return { account, wallet };
}