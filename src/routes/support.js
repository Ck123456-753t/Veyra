import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/require-auth.js';
import { validate } from '../middleware/validate.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { reference } from '../utils/ids.js';

const router = Router();
router.use(requireAuth);
const ticketSchema = z.object({
  category: z.enum(['COMPLAINT', 'INCORRECT_PAYMENT', 'UNAUTHORIZED_ACTIVITY', 'MISSING_DEPOSIT', 'GENERAL']),
  subject: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(4000)
});
router.post('/tickets', validate(ticketSchema), async (req, res) => {
  const ticket = await SupportTicket.create({ ...req.body, userId: req.user._id, reference: reference('VYR-SUP') });
  res.status(201).json({ ticket });
});
router.get('/tickets', async (req, res) => res.json({ tickets: await SupportTicket.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100) }));
router.get('/tickets/:id', async (req, res) => {
  const ticket = await SupportTicket.findOne({ _id: req.params.id, userId: req.user._id });
  if (!ticket) return res.status(404).json({ error: { code: 'TICKET_NOT_FOUND', message: 'Support ticket not found' } });
  res.json({ ticket });
});
export default router;