import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { User } from '../models/User.js';

const [fullName, phone, email, password] = [process.env.FOUNDER_NAME, process.env.FOUNDER_PHONE, process.env.FOUNDER_EMAIL, process.env.FOUNDER_PASSWORD];
if (!fullName || !phone || !password || password.length < 12) throw new Error('Set FOUNDER_NAME, FOUNDER_PHONE and a FOUNDER_PASSWORD of at least 12 characters');
await connectDatabase();
try {
  const existing = await User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] });
  if (existing) throw new Error('A user with that phone or email already exists');
  const user = await User.create({ fullName, phone, email: email || undefined, passwordHash: await bcrypt.hash(password, 12), role: 'FOUNDER', termsAcceptedAt: new Date() });
  console.log(`Created founder ${user._id}`);
} finally { await disconnectDatabase(); }