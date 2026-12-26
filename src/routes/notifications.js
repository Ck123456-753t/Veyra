import { Router } from 'express';
import { requireAuth } from '../middleware/require-auth.js';
import { Notification } from '../models/Notification.js';

const router = Router();
router.use(requireAuth);
router.get('/', async (req, res) => res.json({ notifications: await Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50) }));
router.patch('/:id/read', async (req, res) => {
  const notification = await Notification.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, { readAt: new Date() }, { new: true });
  if (!notification) return res.status(404).json({ error: { code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' } });
  res.json({ notification });
});
export default router;