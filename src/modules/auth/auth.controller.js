import { registerCustomer, authenticate } from './auth.service.js';
import { registerSchema, loginSchema } from './auth.validation.js';
import { sessionCookie, publicUser } from '../../middlewares/auth.middleware.js';
import { production } from '../../config/env.js';
export async function register(req, res) {
  const user = await registerCustomer(registerSchema.parse(req.body));
  sessionCookie(res, user);
  res.status(201).json(publicUser(user));
}
export async function login(req, res) {
  const user = await authenticate(loginSchema.parse(req.body));
  sessionCookie(res, user);
  res.json(publicUser(user));
}
export function logout(req, res) {
  res.clearCookie('noore_session', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: production
  });
  res.json({
    ok: true
  });
}
export function me(req, res) {
  res.json(publicUser(req.user));
}
