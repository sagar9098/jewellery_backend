import { config } from './env.js';
export const corsOptions = {
  origin: config.clientUrl,
  credentials: true
};
