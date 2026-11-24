import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { User } from '../models.js';
import { config, production } from '../config/env.js';
import { sessionCookieOptions } from '../config/session.js';
export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}
export function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    addresses: user.addresses,
    wishlist: user.wishlist,
    cart: user.cart
  };
}
export function sessionCookie(res, user) {
  res.cookie('noore_session', jwt.sign({
    sub: String(user._id)
  }, config.jwtSecret, {
    expiresIn: '7d',
    algorithm: 'HS256'
  }), {
    ...sessionCookieOptions,
    maxAge: 7 * 86400000,
    path: '/'
  });
}
export async function auth(req, res, next) {
  try {
    const token = req.cookies.noore_session;
    if (!token) return next(Object.assign(new Error('Please sign in to continue.'), {
      status: 401
    }));
    const claims = jwt.verify(token, config.jwtSecret, {
      algorithms: ['HS256']
    });
    req.user = await User.findById(claims.sub);
    if (!req.user) return next(Object.assign(new Error('Account not found.'), {
      status: 401
    }));
    next();
  } catch {
    next(Object.assign(new Error('Your session has expired. Please sign in again.'), {
      status: 401
    }));
  }
}
export function admin(req, res, next) {
  if (req.user.role !== 'admin') return next(Object.assign(new Error('Administrator access required.'), {
    status: 403
  }));
  next();
}
const encryptionKey = crypto.createHash('sha256').update(process.env.INTEGRATION_ENCRYPTION_KEY || config.jwtSecret).digest();
export function encrypt(value) {
  if (!value) return '';
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('hex'), cipher.getAuthTag().toString('hex'), data.toString('hex')].join(':');
}
export function decrypt(value) {
  if (!value) return '';
  const [iv, tag, data] = value.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
}
export function equalHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a.length || a.length !== b.length || !/^[a-f\d]+$/i.test(a + b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
export function cleanSvg(svg) {
  if (!svg) return '';
  if (svg.length > 30000 || !/^\s*<svg[\s>]/i.test(svg) || /<\s*(script|foreignObject|iframe|object|embed|image|style|a)\b|\bon\w+\s*=|javascript:|data:|url\s*\(|(?:href|src)\s*=\s*["'](?!#)/i.test(svg)) fail(400, 'Use a self-contained SVG with paths and shapes only, without scripts or external resources.');
  return svg;
}
