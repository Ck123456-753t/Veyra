import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/require-auth.js';
import { validate } from '../middleware/validate.js';
import { CardApplication } from '../models/CardApplication.js';

const router = Router();

const applicationSchema = z.object({
  cardType: z.literal('VIRTUAL')
}).strict();

router.use(requireAuth);

function requireCustomerAccount(req, res, next) {
  if (
    req.user?.role !== 'CUSTOMER' ||
    req.account?.kind !== 'CUSTOMER'
  ) {
    return res.status(403).json({
      error: {
        code: 'CUSTOMER_ACCOUNT_REQUIRED',
        message: 'A personal customer account is required.'
      }
    });
  }

  next();
}

router.use(requireCustomerAccount);

router.get('/', async (req, res) => {
  const applications = await CardApplication.find({
    userId: req.user._id,
    accountId: req.account._id
  })
    .select(
      'applicationReference network cardType status providerStatus createdAt updatedAt'
    )
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    issuanceAvailable: false,
    applicationsEnabled: true,
    providerConfigured: false,
    applications,
    message: 'Virtual card requests are open. Actual Visa card issuance will become available after an authorised issuer is connected.'
  });
});

router.post(
  '/applications',
  validate(applicationSchema),
  async (req, res) => {
    const existing = await CardApplication.findOne({
      accountId: req.account._id,
      cardType: req.body.cardType,
      activeApplication: true
    }).lean();

    if (existing) {
      return res.status(409).json({
        error: {
          code: 'APPLICATION_ALREADY_EXISTS',
          message: 'An active application for this card type already exists.'
        }
      });
    }

    try {
      const application = await CardApplication.create({
        applicationReference: `VCA-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
        userId: req.user._id,
        accountId: req.account._id,
        network: 'VISA',
        cardType: req.body.cardType,
        status: 'REQUESTED',
        providerStatus: 'NOT_CONFIGURED'
      });

      return res.status(201).json({
        application: {
          applicationReference: application.applicationReference,
          network: application.network,
          cardType: application.cardType,
          status: application.status,
          providerStatus: application.providerStatus,
          createdAt: application.createdAt
        },
        issuanceAvailable: false,
        applicationsEnabled: true,
        message: 'Your virtual card request has been recorded. This is not a card approval or issuance.'
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({
          error: {
            code: 'APPLICATION_ALREADY_EXISTS',
            message: 'An active application for this card type already exists.'
          }
        });
      }

      throw error;
    }
  }
);

export default router;
