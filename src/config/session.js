import { production } from './env.js';

export function getSessionCookieOptions({
  productionMode = production,
  sameSite = process.env.SESSION_SAME_SITE || (productionMode ? 'none' : 'lax')
} = {}) {
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    throw new Error('SESSION_SAME_SITE must be lax, strict, or none.');
  }
  return {
    httpOnly: true,
    secure: productionMode || sameSite === 'none',
    sameSite,
    path: '/'
  };
}

export const sessionCookieOptions = getSessionCookieOptions();
