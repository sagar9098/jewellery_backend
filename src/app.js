import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, production } from './config/env.js';
import { webhook } from './modules/payments/payments.service.js';
import routes from './routes/index.js';
import errorHandler from './middlewares/error.middleware.js';
import { apiLimit } from './middlewares/rate-limit.middleware.js';
import { corsOptions } from './config/cors.js';
export const app = express();
if (production) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(cors(corsOptions));
app.post('/api/webhooks/:provider', express.raw({
  type: 'application/json',
  limit: '1mb'
}), webhook);
app.use(express.json({
  limit: '1mb'
}), cookieParser());
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin && req.headers.origin !== config.clientUrl) return res.status(403).json({
    error: 'Origin not allowed.'
  });
  next();
});
app.use('/api', apiLimit);
app.use(routes);
app.use('/api', (req, res) => res.status(404).json({
  error: 'API route not found.'
}));
app.use('/assets', express.static(path.join(ROOT, 'assets'), {
  setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  maxAge: production ? '7d' : 0
}));
app.use('/uploads', express.static(path.join(ROOT, 'uploads'), {
  setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  maxAge: production ? '7d' : 0
}));
if (fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) {
  app.use(express.static(path.join(ROOT, 'frontend/dist')));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(ROOT, 'frontend/dist/index.html')));
}
app.use(errorHandler);
