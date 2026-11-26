import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { BACKEND_ROOT, ROOT, config, production } from './config/env.js';
import { webhook } from './modules/payments/payments.service.js';
import routes from './routes/index.js';
import errorHandler from './middlewares/error.middleware.js';
import { apiLimit } from './middlewares/rate-limit.middleware.js';
import { corsOptions, isAllowedOrigin } from './config/cors.js';
import { installStorefrontRoutes } from './modules/storefront/storefront-seo.js';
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
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isAllowedOrigin(req.headers.origin)) return res.status(403).json({
    error: 'Origin not allowed.'
  });
  next();
});
app.use('/api', apiLimit);
app.use(routes);
app.use('/api', (req, res) => res.status(404).json({
  error: 'API route not found.'
}));
const assetOptions = {
  setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  maxAge: production ? '7d' : 0
};
app.use('/assets', express.static(path.join(ROOT, 'assets'), assetOptions));
if (ROOT !== BACKEND_ROOT) app.use('/assets', express.static(path.join(BACKEND_ROOT, 'assets'), assetOptions));
app.use('/uploads', express.static(path.join(ROOT, 'uploads'), {
  setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  maxAge: production ? '7d' : 0
}));
if (fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) {
  const dist = path.join(ROOT, 'frontend/dist');
  app.use(express.static(dist, { index: false, redirect: false }));
  installStorefrontRoutes(app, dist);
}
app.use(errorHandler);
