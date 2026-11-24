import rateLimit from 'express-rate-limit';
export const apiLimit = rateLimit({
  windowMs: 60000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});
export const loginLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  message: {
    error: 'Too many sign-in attempts. Try again in 15 minutes.'
  }
});
