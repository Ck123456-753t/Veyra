import { randomNumericCode } from '../utils/ids.js';
import { Merchant } from '../models/Merchant.js';

const MAX_ATTEMPTS = 30;

export async function generateMerchantPaymentNumber() {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const paymentNumber = randomNumericCode(6);

    const exists = await Merchant.exists({ paymentNumber });

    if (!exists) return paymentNumber;
  }

  throw new Error('Unable to generate a unique merchant payment number');
}

export async function ensureMerchantPaymentNumber(merchant, options = {}) {
  if (!merchant) {
    throw new Error('Merchant record is required');
  }

  if (merchant.paymentNumber) {
    return merchant.paymentNumber;
  }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const paymentNumber = randomNumericCode(6);

    try {
      const query = Merchant.updateOne(
        {
          _id: merchant._id,
          $or: [
            { paymentNumber: { $exists: false } },
            { paymentNumber: null },
            { paymentNumber: '' }
          ]
        },
        { $set: { paymentNumber } },
        options.session ? { session: options.session } : {}
      );

      const result = await query;

      if (result.modifiedCount === 1) {
        merchant.paymentNumber = paymentNumber;
        return paymentNumber;
      }

      const current = await Merchant.findById(merchant._id)
        .select('paymentNumber')
        .session(options.session || null);

      if (current?.paymentNumber) {
        merchant.paymentNumber = current.paymentNumber;
        return current.paymentNumber;
      }

      throw new Error('Merchant payment number assignment failed');
    } catch (error) {
      if (error?.code === 11000) continue;
      throw error;
    }
  }

  throw new Error('Unable to assign a unique merchant payment number');
}
