import { config, production } from './env.js';
export function isAllowedOrigin(origin) {
  if (!origin || origin === config.clientUrl) return true;
  if (!production && origin === 'http://127.0.0.1:' + config.port) return true;
  try {
    const storefront = new URL(process.env.SEO_PUBLIC_ORIGIN || '');
    return storefront.protocol === 'https:' && origin === storefront.origin;
  } catch { return false; }
}
export const corsOptions = {
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  credentials: true
};
