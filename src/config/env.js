import 'dotenv/config';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import crypto from 'node:crypto';
export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const parentRoot = path.dirname(BACKEND_ROOT);
export const ROOT = fs.existsSync(path.join(parentRoot, 'frontend', 'package.json')) ? parentRoot : BACKEND_ROOT;
dotenv.config({
  path: path.join(ROOT, '.env'),
  quiet: true
});
dotenv.config({
  path: path.join(ROOT, 'backend', '.env'),
  quiet: true
});
export const production = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
fs.mkdirSync(path.join(ROOT, '.local'), {
  recursive: true
});
const secretPath = path.join(ROOT, '.local', 'jwt-secret');
if (!process.env.JWT_SECRET && !production && !fs.existsSync(secretPath)) fs.writeFileSync(secretPath, crypto.randomBytes(48).toString('hex'), {
  mode: 0o600
});
if (production && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) throw new Error('Production requires JWT_SECRET with at least 32 characters.');
export const config = {
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || 'http://127.0.0.1:5174',
  jwtSecret: process.env.JWT_SECRET || fs.readFileSync(secretPath, 'utf8'),
  mongoUri: process.env.MONGODB_URI,
  adminEmail: process.env.ADMIN_EMAIL || 'admin@noore.local',
  adminPassword: process.env.ADMIN_PASSWORD || (!production ? 'NooreStudio!2026' : undefined)
};
