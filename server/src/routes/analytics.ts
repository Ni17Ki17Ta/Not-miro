import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { config } from '../config.js';
import { prisma } from '../prisma.js';
import { cleanupAnalytics, recordVisit } from '../services/analytics.js';

const router = Router();
router.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
router.post('/visit', async (req, res, next) => {
  try {
    const cookie = z.string().uuid().safeParse(req.cookies?.nmVisitor);
    const id = cookie.success ? cookie.data : crypto.randomUUID();
    await recordVisit(id);
    res.cookie('nmVisitor', id, { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax',
      path: '/api/analytics', maxAge: 180 * 86400_000 });
    await cleanupAnalytics();
    res.json({ ok: true });
  } catch (error) { next(error); }
});

const presenceSchema = z.object({ tabId: z.string().uuid() });
router.post('/presence', requireAuth, async (req, res, next) => {
  try {
    const { tabId } = presenceSchema.parse(req.body);
    await prisma.presence.upsert({ where: { userId_tabId: { userId: req.userId!, tabId } },
      create: { userId: req.userId!, tabId, lastActive: new Date() }, update: { lastActive: new Date() } });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
router.delete('/presence', requireAuth, async (req, res, next) => {
  try {
    const { tabId } = presenceSchema.parse(req.body);
    await prisma.presence.deleteMany({ where: { userId: req.userId!, tabId } });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
export default router;
