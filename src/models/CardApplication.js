import mongoose from 'mongoose';

const cardApplicationSchema = new mongoose.Schema({
  applicationReference: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  accountId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Account',
    required: true,
    index: true
  },
  network: {
    type: String,
    enum: ['VISA'],
    default: 'VISA',
    immutable: true
  },
  cardType: {
    type: String,
    enum: ['VIRTUAL', 'PHYSICAL'],
    required: true
  },
  status: {
    type: String,
    enum: [
      'REQUESTED',
      'UNDER_REVIEW',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
      'ISSUED'
    ],
    default: 'REQUESTED',
    index: true
  },
  providerStatus: {
    type: String,
    enum: ['NOT_CONFIGURED', 'CONNECTED'],
    default: 'NOT_CONFIGURED'
  },
  activeApplication: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true,
  collection: 'card_applications'
});

cardApplicationSchema.index(
  { accountId: 1, cardType: 1 },
  {
    unique: true,
    partialFilterExpression: { activeApplication: true }
  }
);

export const CardApplication = mongoose.model(
  'CardApplication',
  cardApplicationSchema
);
