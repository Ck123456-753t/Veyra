import { Router } from 'express';
import { processMpesaWebhook, signMpesaWebhook } from '../integrations/mpesa.js';

const router = Router();
router.post('/mpesa', async (req, res) => {
  const result = await processMpesaWebhook({ rawBody: req.rawBody, body: req.body, signature: req.get('X-MPESA-Signature') || req.get('X-Mpesa-Signature') });
  res.status(result.duplicate ? 200 : 202).json({ accepted: true, ...result });
});
router.post('/mpesa/b2c/result', async (req, res) => {
  const result = await processMpesaWebhook({ rawBody: req.rawBody, body: req.body });
  res.status(result.duplicate ? 200 : 202).json({ accepted: true, ...result });
});
router.post('/mpesa/b2c/timeout', async (req, res) => {
  const body = { ...req.body, status: 'FAILED', eventId: req.body?.eventId || req.body?.Result?.ConversationID || req.body?.Result?.OriginatorConversationID, providerReference: req.body?.providerReference || req.body?.Result?.ConversationID, resourceType: 'WITHDRAWAL', failureCode: 'QUEUE_TIMEOUT', failureReason: 'Safaricom B2C queue timeout' };
  const result = await processMpesaWebhook({ rawBody: Buffer.from(JSON.stringify(body)), body, signature: signMpesaWebhook(Buffer.from(JSON.stringify(body))) });
  res.status(result.duplicate ? 200 : 202).json({ accepted: true, ...result });
});
export default router;