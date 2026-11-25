import { sendMobileCode, checkMobileCode } from './mobile.service.js';
import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { User } from '../../models.js';
import { auth, sessionCookie, publicUser } from '../../middlewares/auth.middleware.js';
import { loginLimit } from '../../middlewares/rate-limit.middleware.js';
import { email } from '../../shared/utils/validation.js';
import { requestReset, resetPassword, requestVerification, verifyEmail, requestGuestAccess, consumeGuestAccess } from './recovery.service.js';
const router = Router();
router.post('/api/auth/forgot-password', loginLimit, async (req, res) => {
  await requestReset(z.object({
    email
  }).parse(req.body).email);
  res.json({
    message: 'If this email has an account, a reset link has been sent.'
  });
});
router.post('/api/auth/reset-password', loginLimit, async (req, res) => {
  const d = z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    password: z.string().min(8).max(128)
  }).parse(req.body);
  await resetPassword(d.token, d.password);
  res.json({
    message: 'Password reset. Sign in with your new password.'
  });
});
router.post('/api/auth/verification', loginLimit, auth, async (req, res) => {
  await requestVerification(req.user);
  res.json({
    message: 'A verification code has been sent to your email.'
  });
});
router.post('/api/auth/verify-email', loginLimit, auth, async (req, res) => {
  const d = z.object({
    code: z.string().regex(/^\d{6}$/)
  }).parse(req.body);
  res.json(publicUser(await verifyEmail(req.user, d.code)));
});
router.post('/api/auth/guest', loginLimit, async (req, res) => {
  const d = z.object({
    name: z.string().trim().min(2).max(100),
    email
  }).parse(req.body);
  const user = await User.create({
    name: d.name,
    email: crypto.randomUUID() + '@guest.invalid',
    contactEmail: d.email,
    guest: true,
    passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12)
  });
  sessionCookie(res, user);
  res.status(201).json(publicUser(user));
});
router.post('/api/auth/mobile/verification', loginLimit, auth, async (req, res) => {
  await sendMobileCode(req.user);
  res.json({
    message: 'A mobile verification code has been sent.'
  });
});
router.post('/api/auth/verify-mobile', loginLimit, auth, async (req, res) => {
  const d = z.object({
    code: z.string().regex(/^\d{6}$/)
  }).parse(req.body);
  res.json(publicUser(await checkMobileCode(req.user, d.code)));
});
router.post('/api/auth/guest-access/request', loginLimit, async (req, res) => {
  const d = z.object({
    email,
    number: z.string().trim().min(5).max(100)
  }).parse(req.body);
  await requestGuestAccess(d.email, d.number);
  res.json({
    message: 'If these details match a guest order, an access link has been emailed.'
  });
});
router.post('/api/auth/guest-access', loginLimit, async (req, res) => {
  const d = z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/)
  }).parse(req.body);
  const user = await consumeGuestAccess(d.token);
  sessionCookie(res, user);
  res.json(publicUser(user));
});
export default router;
